import { getServerSession } from "next-auth/next";
import { revalidatePath } from "next/cache";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import clientPromise from "@/lib/mongodb";
import { jsonNoCache } from "@/lib/antiCache";
import { checkRateLimit } from "@/lib/rateLimit";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { grantVoucher } from "@/lib/voucher";
import {
  evaluateCouponQuests,
  rollCouponReward,
  type RolledCouponReward,
} from "@/lib/couponEngine";
import { getCouponEffectiveStatus } from "@/lib/couponShared";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function POST(request: Request) {
  let isGateLocked = false;
  let lockedCouponId: unknown = null;
  let lockedDiscordId = "";
  let lockedNcDelta = 0;
  let walletCredited = false;
  let creditedGuildId = "";

  try {
    const body = await request.json().catch(() => ({}));
    const { codeCoupon, turnstileToken } = body as {
      codeCoupon?: unknown;
      turnstileToken?: string | null;
    };

    // 1. Verifikasi Cloudflare Turnstile PALING AWAL sebelum auth/DB
    const forwardedFor = request.headers.get("x-forwarded-for");
    const remoteIp = forwardedFor ? forwardedFor.split(",")[0].trim() : undefined;
    const turnstileRes = await verifyTurnstileToken(turnstileToken, remoteIp);
    if (!turnstileRes.success) {
      return jsonNoCache(
        { error: "Verifikasi keamanan gagal. Selesaikan verifikasi lalu coba lagi." },
        { status: 400 }
      );
    }

    // 2. Autentikasi & Validasi Driver
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache(
        { error: "Silakan login terlebih dahulu untuk mengeklaim kupon." },
        { status: 401 }
      );
    }

    const discordId = String(session.user.discordId);
    if (!session.user.isDriver || !session.user.driverData) {
      return jsonNoCache(
        { error: "Hanya driver resmi Nismara Transport yang dapat mengeklaim kupon." },
        { status: 403 }
      );
    }

    // 3. Rate Limiting (Anti burst spam)
    if (!checkRateLimit(discordId, "coupon-claim", 3000)) {
      return jsonNoCache(
        { error: "Terlalu cepat. Tunggu sebentar sebelum mencoba lagi." },
        { status: 429 }
      );
    }

    if (typeof codeCoupon !== "string" || !codeCoupon.trim()) {
      return jsonNoCache({ error: "Kode kupon tidak valid." }, { status: 400 });
    }

    const driverId = session.user.driverData.truckyId
      ? String(session.user.driverData.truckyId)
      : discordId;

    const client = await clientPromise;
    const db = client.db();
    const guildId =
      process.env.DISCORD_GUILD_ID || process.env.GUILD_ID || "863959415702028318";
    const now = new Date();

    const userDoc = await db.collection("users").findOne(
      { discordId },
      { projection: { _id: 1, isDriver: 1, accountHold: 1 } }
    );
    if (!userDoc || !userDoc.isDriver || userDoc.accountHold?.status === true) {
      return jsonNoCache(
        { error: "Akun kamu belum memenuhi syarat sebagai driver aktif." },
        { status: 403 }
      );
    }

    // 4. Ambil kupon & cek periode
    const cleanCode = codeCoupon.trim();
    const coupon = await db.collection("coupons").findOne({
      codeCoupon: { $regex: new RegExp(`^${escapeRegex(cleanCode)}$`, "i") },
    });

    if (!coupon) {
      return jsonNoCache(
        { error: "Kupon tidak ditemukan." },
        { status: 404 }
      );
    }

    const effectiveStatus = getCouponEffectiveStatus(coupon, now);

    if (effectiveStatus === "scheduled") {
      return jsonNoCache(
        { error: "Kupon ini belum dimulai. Kembali lagi saat jadwal pembukaan tiba." },
        { status: 400 }
      );
    }

    if (effectiveStatus !== "active") {
      return jsonNoCache(
        { error: "Kupon sudah berakhir atau tidak aktif." },
        { status: 400 }
      );
    }

    // Cek klaim ganda cepat sebelum evaluasi misi
    const alreadyClaimed = Array.isArray(coupon.driverClaims)
      ? coupon.driverClaims.some((c: { discordId?: string }) => c.discordId === discordId)
      : false;
    if (alreadyClaimed) {
      return jsonNoCache(
        { error: "Kamu sudah mengeklaim kupon ini sebelumnya." },
        { status: 400 }
      );
    }

    const maxClaims = Math.max(0, Number(coupon.maxClaims || 0));
    if (maxClaims > 0 && (coupon.driverClaims?.length || 0) >= maxClaims) {
      return jsonNoCache(
        { error: "Kuota klaim untuk kupon ini sudah habis." },
        { status: 400 }
      );
    }

    // 5. Evaluasi Misi Kupon (jika diaktifkan)
    const questEval = await evaluateCouponQuests(db, coupon, discordId);
    if (questEval.enabled && !questEval.allCompleted) {
      const remaining = questEval.items.filter((q) => !q.completed);
      return jsonNoCache(
        {
          error: `Selesaikan seluruh misi kupon terlebih dahulu (${remaining.length} misi belum selesai).`,
          quests: questEval.items,
        },
        { status: 400 }
      );
    }

    // 6. Undi Hadiah secara Kriptografis
    let rolled: RolledCouponReward;
    try {
      rolled = rollCouponReward(coupon);
    } catch (rollErr) {
      console.error("[POST /api/coupons/claim] Roll reward error:", rollErr);
      return jsonNoCache(
        { error: "Konfigurasi hadiah kupon belum lengkap. Hubungi manajemen." },
        { status: 500 }
      );
    }

    // 7. ATOMIC GATE: kunci klaim 1x per driver + kuota maxClaims secara atomik
    const claimRecord = {
      discordId,
      driverId,
      amount: rolled.amount,
      rewardType: rolled.kind,
      rewardLabel: rolled.label,
      voucherCode: null as string | null,
      claimedAt: now,
    };

    const gateFilter: Record<string, unknown> = {
      _id: coupon._id,
      $and: [
        {
          $or: [
            { isActive: true },
            { isScheduled: true, startDate: { $lte: now } },
          ],
        },
        {
          $or: [
            { endDate: null },
            { endDate: { $exists: false } },
            { endDate: { $gt: now } },
          ],
        },
      ],
      "driverClaims.discordId": { $ne: discordId },
    };

    if (maxClaims > 0) {
      gateFilter.$expr = {
        $lt: [{ $size: { $ifNull: ["$driverClaims", []] } }, maxClaims],
      };
    }

    const gateUpdate: Record<string, unknown> = {
      $push: { driverClaims: claimRecord },
    };
    if (rolled.kind === "NC" && rolled.amount > 0) {
      gateUpdate.$inc = { totalNcClaimed: rolled.amount };
    }

    const gateRes = await db.collection("coupons").updateOne(gateFilter, gateUpdate);

    if (gateRes.modifiedCount === 0) {
      const fresh = await db.collection("coupons").findOne(
        { _id: coupon._id },
        { projection: { driverClaims: 1, maxClaims: 1, isActive: 1 } }
      );
      const isQuotaFull =
        maxClaims > 0 && (fresh?.driverClaims?.length || 0) >= maxClaims;
      return jsonNoCache(
        {
          error: isQuotaFull
            ? "Maaf, kuota klaim kupon baru saja penuh."
            : "Kamu sudah mengeklaim kupon ini atau kupon sudah tidak aktif.",
        },
        { status: 400 }
      );
    }

    // Gate terkunci — tandai agar catch block melakukan rollback penuh bila step di bawah gagal
    isGateLocked = true;
    lockedCouponId = coupon._id;
    lockedDiscordId = discordId;
    lockedNcDelta = rolled.kind === "NC" ? rolled.amount : 0;
    creditedGuildId = guildId;

    // 8. Distribusikan Hadiah ke Akun Driver
    let voucherCode: string | null = null;

    if (rolled.kind === "NC") {
      await db.collection("currencies").updateOne(
        { userId: discordId, guildId },
        {
          $inc: { totalNC: rolled.amount },
          $setOnInsert: {
            userId: discordId,
            guildId,
            createdAt: now,
          },
        },
        { upsert: true }
      );
      walletCredited = true;

      await db.collection("currencyhistories").insertOne({
        guildId,
        userId: discordId,
        amount: rolled.amount,
        type: "earn",
        reason: `Klaim Kupon: ${coupon.nameCoupon} (${coupon.codeCoupon})`,
        createdAt: now,
        updatedAt: now,
        __v: 0,
      });
    } else if (rolled.kind === "FUEL") {
      const nextPaymentDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      await db.collection("garages").updateOne(
        { discordId },
        {
          $inc: { fuelStock: rolled.amount },
          $setOnInsert: {
            userId: userDoc._id,
            discordId,
            fleetSlot: 1,
            fleetSlotUsed: 0,
            fleetSlotLevel: 1,
            safeboxLevel: 1,
            safeboxStock: 0,
            fuelCapacity: 2000,
            fuelTankLevel: 1,
            operational_cost: 0,
            fleet_operational_cost: 0,
            fuel_operational_cost: 0,
            safebox_operational_cost: 0,
            next_payment_date: nextPaymentDate,
            mechanics: { umum: null, ban: null, mesin: null },
            status: "operational",
            createdAt: now,
          },
        },
        { upsert: true }
      );
    } else if (rolled.kind === "PENALTY_TICKET") {
      const nextPaymentDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      await db.collection("garages").updateOne(
        { discordId },
        {
          $inc: { safeboxStock: rolled.amount },
          $setOnInsert: {
            userId: userDoc._id,
            discordId,
            fleetSlot: 1,
            fleetSlotUsed: 0,
            fleetSlotLevel: 1,
            safeboxLevel: 1,
            fuelCapacity: 2000,
            fuelTankLevel: 1,
            fuelStock: 0,
            operational_cost: 0,
            fleet_operational_cost: 0,
            fuel_operational_cost: 0,
            safebox_operational_cost: 0,
            next_payment_date: nextPaymentDate,
            mechanics: { umum: null, ban: null, mesin: null },
            status: "operational",
            createdAt: now,
          },
        },
        { upsert: true }
      );
    } else if (rolled.kind === "VOUCHER" && rolled.voucher) {
      const created = await grantVoucher({
        userId: userDoc._id.toString(),
        discordId,
        guildId,
        title: rolled.voucher.title,
        description: rolled.voucher.description,
        category: rolled.voucher.category,
        discountType: rolled.voucher.discountType,
        discountValue: rolled.voucher.discountValue,
        maxDiscount: rolled.voucher.maxDiscount,
        durationHours: rolled.voucher.durationHours,
        source: "COUPON_EVENT",
        expiresInDays: rolled.voucher.expiresInDays,
        customCodePrefix: "CPN",
      });
      voucherCode = created?.code ? String(created.code) : null;

      if (voucherCode) {
        try {
          await db.collection("coupons").updateOne(
            { _id: coupon._id, "driverClaims.discordId": discordId },
            { $set: { "driverClaims.$.voucherCode": voucherCode } }
          );
        } catch (metaErr) {
          // Non-fatal: voucher sudah berhasil diterbitkan ke akun driver,
          // jangan trigger rollback agar tidak terjadi duplikasi voucher.
          console.error(
            "[POST /api/coupons/claim] Non-fatal voucherCode metadata sync error:",
            metaErr
          );
        }
      }
    }

    try {
      revalidatePath("/coupons");
      if (coupon.slug) {
        revalidatePath(`/coupons/${coupon.slug}`);
      }
      revalidatePath(`/coupons/${coupon.codeCoupon}`);
      revalidatePath("/dashboard/currency");
      revalidatePath("/dashboard/garage");
      revalidatePath("/dashboard/vouchers");
    } catch {
      // Non-fatal
    }

    return jsonNoCache({
      success: true,
      rewardText: rolled.label,
      type: rolled.kind,
      reward: {
        kind: rolled.kind,
        amount: rolled.amount,
        label: rolled.label,
        detail: rolled.detail,
        voucherCode,
        destinationHref: rolled.destinationHref,
        destinationLabel: rolled.destinationLabel,
      },
    });
  } catch (error) {
    console.error("[POST /api/coupons/claim] Error:", error);

    // AUTOMATIC ROLLBACK: kembalikan slot klaim agar driver tidak pernah terkunci bila gagal
    if (isGateLocked && lockedCouponId && lockedDiscordId) {
      try {
        const client = await clientPromise;
        const db = client.db();

        const rollbackUpdate: Record<string, unknown> = {
          $pull: { driverClaims: { discordId: lockedDiscordId } },
        };
        if (lockedNcDelta > 0) {
          rollbackUpdate.$inc = { totalNcClaimed: -lockedNcDelta };
        }

        await db
          .collection("coupons")
          .updateOne({ _id: lockedCouponId as any }, rollbackUpdate);

        if (walletCredited && lockedNcDelta > 0 && creditedGuildId) {
          await db.collection("currencies").updateOne(
            { userId: lockedDiscordId, guildId: creditedGuildId },
            { $inc: { totalNC: -lockedNcDelta } }
          );
        }
        console.warn(
          `[POST /api/coupons/claim] Rollback berhasil untuk driver ${lockedDiscordId}`
        );
      } catch (rollbackErr) {
        console.error(
          "[POST /api/coupons/claim] CRITICAL Rollback failed:",
          rollbackErr
        );
      }
    }

    return jsonNoCache(
      {
        error:
          "Terjadi gangguan saat memproses hadiah kupon. Slot klaim kamu aman dikembalikan, silakan coba lagi.",
      },
      { status: 500 }
    );
  }
}
