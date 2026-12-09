import { getServerSession } from "next-auth/next";
import { revalidatePath } from "next/cache";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import clientPromise from "@/lib/mongodb";
import Notification from "@/lib/models/Notification";
import dbConnect from "@/lib/mongoose";
import { getWebConfig } from "@/lib/webConfig";
import { jsonNoCache } from "@/lib/antiCache";
import { buildBaseCouponSlug } from "@/lib/couponShared";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

async function generateUniqueCouponSlug(
  db: any,
  nameCoupon: string,
  fallbackCode: string
): Promise<string> {
  const base = buildBaseCouponSlug(nameCoupon, fallbackCode);
  let candidate = base;
  let counter = 2;
  while (true) {
    const taken = await db.collection("coupons").findOne(
      { slug: candidate },
      { projection: { _id: 1 } }
    );
    if (!taken) return candidate;
    candidate = `${base}-${counter}`;
    counter += 1;
  }
}

async function sendDiscordCouponMessage(coupon: any) {
  const webConfig = await getWebConfig();
  const botToken = process.env.DISCORD_BOT_TOKEN;
  const couponChannelId = webConfig.discordChannels.generalDriverChannelId;
  if (!botToken || !couponChannelId) {
    console.error("DISCORD_BOT_TOKEN or generalDriverChannelId is missing.");
    return;
  }

  const isNC = coupon.type === "NC";
  const rewardText = isNC
    ? `${coupon.minAmount.toLocaleString("id-ID")} - ${coupon.maxAmount.toLocaleString("id-ID")} NC`
    : `${coupon.minAmount} - ${coupon.maxAmount} Tiket`;

  const couponUrlSegment = coupon.slug || coupon.codeCoupon;
  const embed = {
    title: "Kupon Baru Tersedia",
    description: `Kupon baru telah diterbitkan! Segera klaim sebelum kedaluwarsa.\n\n**Kode Kupon:** \`${coupon.codeCoupon}\`\n**Tipe Hadiah:** ${isNC ? "Nismara Coin" : "Tiket Hapus Penalti"}\n**Total Hadiah:** ${rewardText}\n**Durasi:** ${coupon.durationDays} Hari\n\n[Klik di sini untuk Klaim Kupon](https://transport.nismara.web.id/coupons/${couponUrlSegment})`,
    color: isNC ? 0xfacc15 : 0xef4444, // Yellow for NC, Red for Penalty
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
    internRoleId ? `<@&${internRoleId}>` : ""
  ].filter(Boolean).join(" ");

  try {
    const res = await fetch(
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
      },
    );

    if (!res.ok) {
      const err = await res.text();
      console.error("Failed to send discord message:", res.status, err);
    }
  } catch (error) {
    console.error("Discord API error:", error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);

    // Only managers/admins can create coupons
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    // Role check (assuming role includes 'manager' or we just check if they are trying to access this route, but better to be safe)
    const userRole = session.user.role?.toLowerCase() || "";
    if (
      !userRole.includes("management") &&
      !userRole.includes("admin") &&
      !userRole.includes("founder") &&
      !userRole.includes("manager")
    ) {
      return jsonNoCache(
        { error: "Forbidden: Management only" },
        { status: 403 },
      );
    }

    const body = await request.json();
    const {
      nameCoupon,
      codeCoupon,
      type,
      minAmount,
      maxAmount,
      isScheduled,
      startDate: startDateString,
      endDate: endDateString,
      imageUrl,
    } = body;

    if (
      !nameCoupon ||
      !codeCoupon ||
      !type ||
      typeof minAmount !== "number" ||
      typeof maxAmount !== "number" ||
      !endDateString ||
      (isScheduled && !startDateString)
    ) {
      return jsonNoCache({ error: "Invalid data" }, { status: 400 });
    }

    const client = await clientPromise;
    const db = client.db();

    // Check unique codeCoupon (case-insensitive)
    const escapedCode = String(codeCoupon).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const existingCoupon = await db.collection("coupons").findOne({
      codeCoupon: { $regex: new RegExp(`^${escapedCode}$`, "i") },
    });

    if (existingCoupon) {
      return jsonNoCache(
        { error: "Kode Kupon sudah digunakan, harap gunakan kode lain." },
        { status: 400 }
      );
    }

    const startDate = isScheduled && startDateString ? new Date(startDateString) : new Date();
    const endDate = new Date(endDateString);
    
    // Calculate durationDays for the Discord embed
    const durationDays = Math.max(1, Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 3600 * 24)));
    const slug = await generateUniqueCouponSlug(db, nameCoupon, codeCoupon);

    const newCoupon = {
      guildId: process.env.DISCORD_GUILD_ID || process.env.GUILD_ID || "863959415702028318",
      nameCoupon,
      slug,
      codeCoupon, // Use exact casing provided by user
      type, // 'NC' | 'PENALTY_TICKET'
      minAmount,
      maxAmount,
      totalNcClaimed: 0,
      imageUrl: imageUrl || null,
      setBy: session.user.name || "Manager",
      startDate,
      endDate,
      durationDays,
      driverClaims: [], // Array of { discordId, driverId, amount, claimedAt }
      isActive: !isScheduled,
      isScheduled: !!isScheduled,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // Save to DB
    const result = await db.collection("coupons").insertOne(newCoupon);

    if (result.acknowledged) {
      if (!isScheduled) {
        // Send Discord Message
        await sendDiscordCouponMessage(newCoupon);

        // Create Global Website Notification
        await dbConnect();

        const isNC = type === "NC";
        await Notification.create({
          recipient: "global",
          title: "Kupon Baru Tersedia",
          message: `Kupon ${nameCoupon} telah terbit. Hadiah berupa ${isNC ? "Nismara Coin" : "Tiket Penghapusan Penalti"}. Segera klaim sebelum kehabisan!`,
          type: "info",
          link: `/coupons/${slug}`,
          isRead: false,
        });
      }

      revalidatePath("/dashboard/manage/events/coupon");
      revalidatePath("/coupons");
      revalidatePath(`/coupons/${slug}`);
      revalidatePath("/calendar");
      revalidatePath("/");

      return jsonNoCache({ success: true, couponId: result.insertedId, slug });
    } else {
      throw new Error("Failed to insert coupon into database");
    }
  } catch (error: any) {
    console.error("Create Coupon Error:", error);
    return jsonNoCache(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
