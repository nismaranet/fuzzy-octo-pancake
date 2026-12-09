"use server";

import clientPromise from "@/lib/mongodb";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { ObjectId } from "mongodb";
import { revalidatePath } from "next/cache";
import { deleteFileFromR2 } from "@/lib/r2";
import Notification from "@/lib/models/Notification";
import dbConnect from "@/lib/mongoose";
import { getWebConfig } from "@/lib/webConfig";
import { parseWIBDate } from "@/lib/utils";
import {
  type CouponQuestConfig,
  type CouponRewardPoolItem,
  type CouponType,
  type CouponVoucherConfig,
  COUPON_TYPE_LABELS,
  buildBaseCouponSlug,
  getCouponRewardSummary,
  formatPoolItemSummary,
} from "@/lib/couponShared";

async function generateUniqueCouponSlug(
  db: any,
  nameCoupon: string,
  fallbackCode: string,
  excludeId?: ObjectId
): Promise<string> {
  const base = buildBaseCouponSlug(nameCoupon, fallbackCode);
  let candidate = base;
  let counter = 2;

  while (true) {
    const query: Record<string, unknown> = { slug: candidate };
    if (excludeId) {
      query._id = { $ne: excludeId };
    }
    const taken = await db.collection("coupons").findOne(query, { projection: { _id: 1 } });
    if (!taken) return candidate;
    candidate = `${base}-${counter}`;
    counter += 1;
  }
}

export interface CouponMutationInput {
  nameCoupon: string;
  codeCoupon: string;
  description?: string;
  type: CouponType;
  minAmount?: number;
  maxAmount?: number;
  voucherConfig?: CouponVoucherConfig | null;
  rewardPool?: CouponRewardPoolItem[];
  enableQuests?: boolean;
  quests?: CouponQuestConfig[];
  maxClaims?: number;
  isScheduled?: boolean;
  startDate?: string;
  endDate: string;
  imageUrl?: string;
}

function sanitizeVoucherConfig(raw?: CouponVoucherConfig | null): CouponVoucherConfig {
  const category = raw?.category || "NC_BOOSTER";
  const discountType =
    category === "NC_BOOSTER"
      ? "percentage"
      : raw?.discountType === "fixed"
        ? "fixed"
        : "percentage";
  const minValue = Math.max(1, Number(raw?.minValue || 10));
  const maxValue = Math.max(minValue, Number(raw?.maxValue ?? minValue));
  const valueStep = Math.max(
    1,
    Math.floor(Number(raw?.valueStep || (discountType === "percentage" ? 5 : 1000)))
  );
  const minDurationHours =
    category === "NC_BOOSTER"
      ? Math.max(1, Math.floor(Number(raw?.minDurationHours || 2)))
      : 0;
  const maxDurationHours =
    category === "NC_BOOSTER"
      ? Math.max(minDurationHours, Math.floor(Number(raw?.maxDurationHours || minDurationHours)))
      : 0;
  const maxDiscountOptions =
    discountType === "percentage" && category !== "NC_BOOSTER" && Array.isArray(raw?.maxDiscountOptions)
      ? raw!.maxDiscountOptions
          .map((o) => ({
            value: Math.max(0, Math.floor(Number(o.value || 0))),
            weight: Math.max(0, Number(o.weight || 0)),
          }))
          .filter((o) => o.weight > 0)
      : [];

  return {
    category,
    title: String(raw?.title || "").trim(),
    description: String(raw?.description || "").trim(),
    discountType,
    minValue,
    maxValue,
    valueStep,
    minDurationHours,
    maxDurationHours,
    maxDiscountOptions,
    expiresInDays: Math.max(1, Math.floor(Number(raw?.expiresInDays || 30))),
  };
}

function sanitizeRewardPool(raw?: CouponRewardPoolItem[]): CouponRewardPoolItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item, idx) => {
      const rewardType: CouponRewardPoolItem["rewardType"] =
        item.rewardType === "FUEL" ||
        item.rewardType === "PENALTY_TICKET" ||
        item.rewardType === "VOUCHER"
          ? item.rewardType
          : "NC";
      const weight = Math.max(0, Number(item.weight || 0));
      const minAmount = Math.max(0, Number(item.minAmount || 0));
      const maxAmount = Math.max(minAmount, Number(item.maxAmount ?? minAmount));

      return {
        id: String(item.id || `item_${idx + 1}`).trim(),
        label: String(item.label || "").trim(),
        weight,
        rewardType,
        minAmount: rewardType === "VOUCHER" ? 0 : minAmount,
        maxAmount: rewardType === "VOUCHER" ? 0 : maxAmount,
        voucher:
          rewardType === "VOUCHER" ? sanitizeVoucherConfig(item.voucher) : undefined,
      };
    })
    .filter((item) => item.weight > 0);
}

function sanitizeQuests(raw?: CouponQuestConfig[]): CouponQuestConfig[] {
  if (!Array.isArray(raw)) return [];
  const validTypes = new Set([
    "TOTAL_JOBS",
    "TOTAL_KM",
    "LONG_HAUL",
    "HEAVY_CARGO",
    "PERFECT_DELIVERY",
    "TRUCKERSMP_JOB",
    "HAULMP_JOB",
    "COACH_JOBS",
  ]);

  return raw
    .filter((q) => q && validTypes.has(q.type))
    .map((q, idx) => ({
      questId: String(q.questId || `quest_${idx + 1}`).trim(),
      title: String(q.title || `Misi ${idx + 1}`).trim(),
      description: String(q.description || "").trim(),
      type: q.type,
      target: Math.max(1, Math.floor(Number(q.target || 1))),
      minDistanceKm:
        q.type === "LONG_HAUL"
          ? Math.max(50, Math.floor(Number(q.minDistanceKm || 500)))
          : undefined,
      minCargoMass:
        q.type === "HEAVY_CARGO"
          ? Math.max(1, Math.floor(Number(q.minCargoMass || 20)))
          : undefined,
    }));
}

async function sendDiscordCouponMessage(coupon: any) {
  const webConfig = await getWebConfig();
  const botToken = process.env.DISCORD_BOT_TOKEN;
  const couponChannelId = webConfig.discordChannels.generalDriverChannelId;
  if (!botToken || !couponChannelId) {
    return;
  }

  const rewardSummary = getCouponRewardSummary(coupon);
  const typeLabel =
    COUPON_TYPE_LABELS[(coupon.type as CouponType) || "NC"] || "Hadiah Event";
  const colorMap: Record<string, number> = {
    NC: 0xfacc15,
    PENALTY_TICKET: 0xef4444,
    VOUCHER: 0x10b981,
    REWARD_POOL: 0x38bdf8,
  };

  const detailLines: string[] = [
    `Kupon baru telah diterbitkan! Segera klaim sebelum periode berakhir.`,
    "",
    `**Nama Kupon:** ${coupon.nameCoupon}`,
    `**Kode Kupon:** \`${coupon.codeCoupon}\``,
    `**Tipe Hadiah:** ${typeLabel}`,
    `**Ringkasan Hadiah:** ${rewardSummary}`,
  ];

  if (coupon.type === "REWARD_POOL" && Array.isArray(coupon.rewardPool) && coupon.rewardPool.length > 0) {
    const preview = coupon.rewardPool
      .slice(0, 5)
      .map((item: CouponRewardPoolItem) => `• ${formatPoolItemSummary(item)}`)
      .join("\n");
    detailLines.push(`**Isi Pool Hadiah:**\n${preview}`);
  }

  if (coupon.enableQuests && Array.isArray(coupon.quests) && coupon.quests.length > 0) {
    detailLines.push(
      `**Misi Syarat:** ${coupon.quests.length} misi wajib diselesaikan sebelum klaim`
    );
  }

  if (Number(coupon.maxClaims || 0) > 0) {
    detailLines.push(`**Kuota Klaim:** ${coupon.maxClaims} driver pertama`);
  }

  const endUnix = Math.floor(new Date(coupon.endDate).getTime() / 1000);
  const couponUrlSegment = coupon.slug || coupon.codeCoupon;
  detailLines.push(`**Berakhir:** <t:${endUnix}:F> (<t:${endUnix}:R>)`);
  detailLines.push(
    `\n[Klik di sini untuk melihat & klaim kupon](https://transport.nismara.web.id/coupons/${couponUrlSegment})`
  );

  const embed = {
    title: "Kupon Event Baru Tersedia",
    description: detailLines.join("\n"),
    color: colorMap[coupon.type] || 0xfacc15,
    image: coupon.imageUrl ? { url: coupon.imageUrl } : undefined,
    timestamp: new Date().toISOString(),
    footer: {
      text: "Nismara Transport - Event System",
    },
  };

  const driverRoleId = webConfig.discordRoles.driverRoleId;
  const internRoleId = webConfig.discordRoles.internRoleId;

  const mentions = [
    driverRoleId ? `<@&${driverRoleId}>` : "",
    internRoleId ? `<@&${internRoleId}>` : "",
  ]
    .filter(Boolean)
    .join(" ");

  try {
    await fetch(
      `https://discord.com/api/v10/channels/${couponChannelId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bot ${botToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          content: mentions || undefined,
          embeds: [embed],
        }),
      }
    );
  } catch (error) {
    console.error("Discord Coupon API error:", error);
  }
}

export async function createCouponAction(data: CouponMutationInput) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.role || session.user.role === "user") {
    return { success: false, error: "Unauthorized access" };
  }

  const client = await clientPromise;
  const db = client.db();

  const nameCoupon = String(data.nameCoupon || "").trim();
  const cleanCode = String(data.codeCoupon || "").trim().toUpperCase().replace(/\s+/g, "");
  const type: CouponType =
    data.type === "PENALTY_TICKET" ||
    data.type === "VOUCHER" ||
    data.type === "REWARD_POOL"
      ? data.type
      : "NC";

  if (!nameCoupon || !cleanCode || !data.endDate || (data.isScheduled && !data.startDate)) {
    return { success: false, error: "Data kupon wajib belum lengkap." };
  }

  const existing = await db.collection("coupons").findOne({
    codeCoupon: { $regex: new RegExp(`^${cleanCode.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
  });
  if (existing) {
    return { success: false, error: "Kode kupon sudah digunakan, gunakan kode lain." };
  }

  const minAmount = Math.max(0, Number(data.minAmount || 0));
  const maxAmount = Math.max(minAmount, Number(data.maxAmount ?? minAmount));
  const voucherConfig = type === "VOUCHER" ? sanitizeVoucherConfig(data.voucherConfig) : null;
  const rewardPool = type === "REWARD_POOL" ? sanitizeRewardPool(data.rewardPool) : [];
  const quests = data.enableQuests ? sanitizeQuests(data.quests) : [];
  const enableQuests = Boolean(data.enableQuests) && quests.length > 0;
  const maxClaims = Math.max(0, Math.floor(Number(data.maxClaims || 0)));

  if (type === "REWARD_POOL" && rewardPool.length === 0) {
    return { success: false, error: "Tambahkan minimal 1 item hadiah di dalam Loot Pool." };
  }
  if (data.enableQuests && quests.length === 0) {
    return { success: false, error: "Tambahkan minimal 1 misi jika mode misi diaktifkan." };
  }

  const now = new Date();
  const startDt = data.isScheduled && data.startDate ? parseWIBDate(data.startDate) : now;
  const endDt = parseWIBDate(data.endDate, true);

  if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime()) || endDt <= startDt) {
    return { success: false, error: "Tanggal berakhir harus lebih besar dari waktu mulai." };
  }

  const isCurrentlyActive = !data.isScheduled || startDt <= now;
  const isTrulyScheduled = Boolean(data.isScheduled) && startDt > now;
  const durationDays = Math.max(
    1,
    Math.ceil((endDt.getTime() - startDt.getTime()) / (1000 * 3600 * 24))
  );

  const slug = await generateUniqueCouponSlug(db, nameCoupon, cleanCode);

  const newDoc = {
    guildId: process.env.DISCORD_GUILD_ID || process.env.GUILD_ID || "863959415702028318",
    nameCoupon,
    slug,
    codeCoupon: cleanCode,
    description: String(data.description || "").trim(),
    type,
    minAmount: type === "NC" || type === "PENALTY_TICKET" ? minAmount : 0,
    maxAmount: type === "NC" || type === "PENALTY_TICKET" ? maxAmount : 0,
    voucherConfig,
    rewardPool,
    enableQuests,
    quests,
    maxClaims,
    totalNcClaimed: 0,
    imageUrl: data.imageUrl || null,
    setBy: session.user.name || "Manager",
    startDate: startDt,
    endDate: endDt,
    durationDays,
    driverClaims: [],
    isActive: isCurrentlyActive,
    isScheduled: isTrulyScheduled,
    createdAt: now,
    updatedAt: now,
  };

  await db.collection("coupons").insertOne(newDoc);

  if (isCurrentlyActive) {
    await sendDiscordCouponMessage(newDoc);

    try {
      await dbConnect();
      const summary = getCouponRewardSummary(newDoc);
      await Notification.create({
        recipient: "global",
        title: "Kupon Event Baru Tersedia",
        message: `Kupon ${nameCoupon} (${cleanCode}) telah terbit dengan hadiah ${summary}.${
          enableQuests ? " Selesaikan misi yang tersedia untuk mengeklaim." : ""
        }`,
        type: "info",
        link: `/coupons/${slug}`,
        isRead: false,
      });
    } catch (err) {
      console.error("Global notification error:", err);
    }
  }

  revalidatePath("/dashboard/manage/events/coupon");
  revalidatePath("/coupons");
  revalidatePath(`/coupons/${slug}`);
  revalidatePath("/calendar");
  revalidatePath("/");
  return { success: true };
}

export async function updateCouponAction(
  couponId: string,
  data: CouponMutationInput
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.role || session.user.role === "user") {
    return { success: false, error: "Unauthorized access" };
  }

  const client = await clientPromise;
  const db = client.db();

  const nameCoupon = String(data.nameCoupon || "").trim();
  const cleanCode = String(data.codeCoupon || "").trim().toUpperCase().replace(/\s+/g, "");
  const type: CouponType =
    data.type === "PENALTY_TICKET" ||
    data.type === "VOUCHER" ||
    data.type === "REWARD_POOL"
      ? data.type
      : "NC";

  if (!nameCoupon || !cleanCode || !data.endDate) {
    return { success: false, error: "Data kupon belum lengkap." };
  }

  const existingSameCode = await db.collection("coupons").findOne({
    _id: { $ne: new ObjectId(couponId) },
    codeCoupon: { $regex: new RegExp(`^${cleanCode.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
  });
  if (existingSameCode) {
    return { success: false, error: "Kode kupon sudah digunakan oleh kupon lain." };
  }

  const currentCoupon = await db
    .collection("coupons")
    .findOne({ _id: new ObjectId(couponId) });
  if (!currentCoupon) {
    return { success: false, error: "Kupon tidak ditemukan." };
  }

  const minAmount = Math.max(0, Number(data.minAmount || 0));
  const maxAmount = Math.max(minAmount, Number(data.maxAmount ?? minAmount));
  const voucherConfig = type === "VOUCHER" ? sanitizeVoucherConfig(data.voucherConfig) : null;
  const rewardPool = type === "REWARD_POOL" ? sanitizeRewardPool(data.rewardPool) : [];
  const quests = data.enableQuests ? sanitizeQuests(data.quests) : [];
  const enableQuests = Boolean(data.enableQuests) && quests.length > 0;
  const maxClaims = Math.max(0, Math.floor(Number(data.maxClaims || 0)));

  if (type === "REWARD_POOL" && rewardPool.length === 0) {
    return { success: false, error: "Tambahkan minimal 1 item hadiah di dalam Loot Pool." };
  }
  if (data.enableQuests && quests.length === 0) {
    return { success: false, error: "Tambahkan minimal 1 misi jika mode misi diaktifkan." };
  }

  const now = new Date();
  const startDt =
    data.isScheduled && data.startDate
      ? parseWIBDate(data.startDate)
      : currentCoupon.startDate
        ? new Date(currentCoupon.startDate)
        : now;
  const endDt = parseWIBDate(data.endDate, true);

  if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime()) || endDt <= startDt) {
    return { success: false, error: "Tanggal berakhir harus lebih besar dari waktu mulai." };
  }

  const isCurrentlyActive = !data.isScheduled || startDt <= now;
  const isTrulyScheduled = Boolean(data.isScheduled) && startDt > now;
  const durationDays = Math.max(
    1,
    Math.ceil((endDt.getTime() - startDt.getTime()) / (1000 * 3600 * 24))
  );

  const slug =
    typeof currentCoupon.slug === "string" && currentCoupon.slug.trim()
      ? currentCoupon.slug.trim()
      : await generateUniqueCouponSlug(db, nameCoupon, cleanCode, new ObjectId(couponId));

  const nextImageUrl = data.imageUrl || null;

  await db.collection("coupons").updateOne(
    { _id: new ObjectId(couponId) },
    {
      $set: {
        nameCoupon,
        slug,
        codeCoupon: cleanCode,
        description: String(data.description || "").trim(),
        type,
        minAmount: type === "NC" || type === "PENALTY_TICKET" ? minAmount : 0,
        maxAmount: type === "NC" || type === "PENALTY_TICKET" ? maxAmount : 0,
        voucherConfig,
        rewardPool,
        enableQuests,
        quests,
        maxClaims,
        startDate: startDt,
        endDate: endDt,
        durationDays,
        imageUrl: nextImageUrl,
        isActive: isCurrentlyActive,
        isScheduled: isTrulyScheduled,
        updatedAt: now,
      },
    }
  );

  if (currentCoupon.imageUrl && currentCoupon.imageUrl !== nextImageUrl) {
    await deleteFileFromR2(currentCoupon.imageUrl);
  }

  revalidatePath("/dashboard/manage/events/coupon");
  revalidatePath("/coupons");
  revalidatePath(`/coupons/${slug}`);
  revalidatePath(`/coupons/${cleanCode}`);
  revalidatePath("/calendar");
  revalidatePath("/");
  return { success: true };
}

export async function closeCouponAction(couponId: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.role || session.user.role === "user") {
    return { success: false, error: "Unauthorized access" };
  }

  const client = await clientPromise;
  const db = client.db();

  const existing = await db
    .collection("coupons")
    .findOne({ _id: new ObjectId(couponId) }, { projection: { slug: 1, codeCoupon: 1 } });

  await db.collection("coupons").updateOne(
    { _id: new ObjectId(couponId) },
    {
      $set: {
        isActive: false,
        isScheduled: false,
        endDate: new Date(),
        updatedAt: new Date(),
      },
    }
  );

  revalidatePath("/dashboard/manage/events/coupon");
  revalidatePath("/coupons");
  if (existing?.slug) {
    revalidatePath(`/coupons/${existing.slug}`);
  }
  if (existing?.codeCoupon) {
    revalidatePath(`/coupons/${existing.codeCoupon}`);
  }
  revalidatePath("/calendar");
  revalidatePath("/");
  return { success: true };
}

export async function deleteCouponAction(couponId: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.role || session.user.role === "user") {
    return { success: false, error: "Unauthorized access" };
  }

  const client = await clientPromise;
  const db = client.db();

  const existing = await db
    .collection("coupons")
    .findOne({ _id: new ObjectId(couponId) });

  if (existing?.imageUrl) {
    await deleteFileFromR2(existing.imageUrl);
  }

  await db.collection("coupons").deleteOne({ _id: new ObjectId(couponId) });

  revalidatePath("/dashboard/manage/events/coupon");
  revalidatePath("/coupons");
  if (existing?.slug) {
    revalidatePath(`/coupons/${existing.slug}`);
  }
  revalidatePath("/calendar");
  revalidatePath("/");
  return { success: true };
}
