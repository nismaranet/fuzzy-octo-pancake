import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { ObjectId } from "mongodb";
import crypto from "crypto";
import clientPromise from "@/lib/mongodb";
import dbConnect from "@/lib/mongoose";
import FleetMaintenanceOrder from "@/lib/models/FleetMaintenanceOrder";
import Fleet from "@/lib/models/Fleet";
import Transaction from "@/lib/models/Transaction";
import "@/lib/models/FleetStore";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import { lookupCityMeta, normalizeGameIdDigit } from "@/lib/storingDistance";
import { postStoringDiscordMessage } from "@/lib/storingDiscord";
import { sendPersonalNotification } from "@/lib/services/NotificationService";
import { checkRateLimit } from "@/lib/rateLimit";
import { jsonNoCache } from "@/lib/antiCache";
import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const GUILD_ID = process.env.DISCORD_GUILD_ID || process.env.GUILD_ID || "863959415702028318";

/**
 * Verifikasi Manual (Force Complete) khusus Head of Storing, Manager, atau Owner
 * untuk kasus force majeure (mis. job canceled akibat update versi game / bug Trucky di 90%+ perjalanan).
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const discordId = String(session.user.discordId);
    if (!checkRateLimit(discordId, "storing-force-complete", 3000)) {
      return jsonNoCache(
        { error: "Terlalu banyak permintaan. Mohon tunggu sesaat." },
        { status: 429 }
      );
    }

    if (!ObjectId.isValid(id)) {
      return jsonNoCache({ error: "ID order tidak valid." }, { status: 400 });
    }

    const access = await getStoringAccessForUser(discordId, session.user.role);
    // Strictly Head of Storing or Web Owner only!
    if (!access.canManageCrew) {
      return jsonNoCache(
        { error: "Hanya Head of Storing atau Owner yang berhak melakukan Verifikasi Manual." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const reason = String(body?.reason || "").trim().slice(0, 300);
    if (reason.length < 5) {
      return jsonNoCache(
        { error: "Alasan force majeure wajib diisi (minimal 5 karakter) untuk audit log." },
        { status: 400 }
      );
    }

    await dbConnect();
    const client = await clientPromise;
    const db = client.db();

    const existing: any = await FleetMaintenanceOrder.findById(id).lean();
    if (!existing) {
      return jsonNoCache({ error: "Order Storing tidak ditemukan." }, { status: 404 });
    }

    if (
      !["storing_claimed", "storing_in_transit"].includes(existing.status) ||
      !existing.storing?.claimedByDiscordId
    ) {
      return jsonNoCache(
        { error: "Verifikasi Manual hanya berlaku pada order yang sedang diklaim / dalam perjalanan." },
        { status: 400 }
      );
    }

    if (existing.storing?.paidAt) {
      return jsonNoCache(
        { error: "Upah untuk order ini sudah dicairkan sebelumnya." },
        { status: 400 }
      );
    }

    const now = new Date();
    const actorName = session.user.name || "Head of Storing";
    const assignedCrewId = String(existing.storing.claimedByDiscordId);
    const createdAt = new Date(existing.createdAt || now);
    const jobStartedAt = existing.storing.jobStartedAt
      ? new Date(existing.storing.jobStartedAt)
      : existing.storing.claimedAt
        ? new Date(existing.storing.claimedAt)
        : now;
    const elapsedDeliveryMinutes = Math.max(
      1,
      Math.round((now.getTime() - jobStartedAt.getTime()) / 60000)
    );
    const totalOrderToArrivalMinutes = Math.max(
      1,
      Math.round((now.getTime() - createdAt.getTime()) / 60000)
    );
    const payoutAmount = Number(
      existing.storing.effectiveCrewPayout ?? existing.storing.crewPayoutAmount ?? 0
    );

    const updatedOrder: any = await FleetMaintenanceOrder.findOneAndUpdate(
      {
        _id: id,
        status: { $in: ["storing_claimed", "storing_in_transit"] },
        "storing.paidAt": null,
      },
      {
        $set: {
          status: "ready_to_service",
          "storing.arrivedAt": now,
          "storing.paidAt": now,
          "storing.jobCompletedAt": now,
          "storing.elapsedDeliveryMinutes": elapsedDeliveryMinutes,
          "storing.totalOrderToArrivalMinutes": totalOrderToArrivalMinutes,
          "storing.forceCompletedByDiscordId": discordId,
          "storing.forceCompletedByName": actorName,
          "storing.forceCompletedReason": reason,
        },
        $push: {
          "storing.historyLog": {
            action: "force_completed",
            actorDiscordId: discordId,
            actorName,
            note: `Verifikasi Manual (Force Complete) oleh ${actorName}. Alasan: ${reason}. Upah ${payoutAmount.toLocaleString("id-ID")} NC dicairkan.`,
            at: now,
          },
        },
      },
      { returnDocument: "after" }
    );

    if (!updatedOrder) {
      return jsonNoCache(
        { error: "Order sudah diproses oleh request lain." },
        { status: 409 }
      );
    }

    if (
      Array.isArray(updatedOrder.storing?.assignmentHistory) &&
      updatedOrder.storing.assignmentHistory.length > 0
    ) {
      const last =
        updatedOrder.storing.assignmentHistory[
          updatedOrder.storing.assignmentHistory.length - 1
        ];
      if (last && String(last.crewDiscordId) === assignedCrewId) {
        last.completedAt = now;
        last.releaseCategory = "completed";
        await updatedOrder.save();
      }
    }

    if (payoutAmount > 0 && assignedCrewId) {
      await db.collection("currencies").updateOne(
        { userId: assignedCrewId, guildId: GUILD_ID },
        {
          $inc: { totalNC: payoutAmount },
          $setOnInsert: { createdAt: now },
          $set: { updatedAt: now },
        },
        { upsert: true }
      );

      await db.collection("currencyhistories").insertOne({
        userId: assignedCrewId,
        guildId: GUILD_ID,
        amount: payoutAmount,
        type: "earn",
        reason: `Upah Storing Unit (Verifikasi Manual Head/Owner) - ${existing.storing.spkNumber}`,
        createdAt: now,
      });

      const crewDoc = await db
        .collection("users")
        .findOne({ discordId: assignedCrewId }, { projection: { _id: 1 } });

      if (crewDoc) {
        try {
          await Transaction.create({
            trxId: `TRX-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
            discordId: assignedCrewId,
            userId: crewDoc._id,
            title: `Upah Storing Unit - Verifikasi Manual (${existing.storing.spkNumber})`,
            category: "storing_payout",
            amount: payoutAmount,
            currency: "NC",
            status: "success",
            metadata: {
              orderId: updatedOrder._id,
              fleetId: updatedOrder.fleetId,
              spkNumber: existing.storing.spkNumber,
              forceCompletedBy: discordId,
              forceCompletedReason: reason,
            },
          });
        } catch (trxErr) {
          console.error("[force-complete] Non-fatal Transaction log error:", trxErr);
        }
      }
    }

    const fleet = await Fleet.findById(existing.fleetId).populate("model");
    if (fleet && existing.serviceMode === "storing_towing" && existing.storing.hubCityName) {
      const gameId = normalizeGameIdDigit(existing.gameId);
      const hubMeta = await lookupCityMeta(db, gameId, existing.storing.hubCityName);
      fleet.lastLocation = {
        cityName: hubMeta?.cityName || existing.storing.hubCityName,
        cityInGameId: hubMeta?.cityInGameId || existing.storing.hubCityInGameId || null,
        country: hubMeta?.country || null,
        dlc: hubMeta?.dlc || "Base Map",
        jobId: existing.storing.truckyJobId || null,
        updatedAt: now,
        source: "storing_towing",
      };
      await fleet.save();
    }

    if (updatedOrder.discordChannelId) {
      await postStoringDiscordMessage(updatedOrder.discordChannelId, {
        content: `<@${updatedOrder.discordId}> <@${assignedCrewId}> Pengiriman **${existing.storing.spkNumber}** telah diverifikasi secara manual oleh <@${discordId}> (Force Majeure). Tombol **Servis Sekarang** sudah aktif.`,
        embeds: [
          {
            title: `Verifikasi Manual Disetujui (${existing.storing.spkNumber})`,
            color: 0x0ea5e9,
            fields: [
              { name: "Disetujui Oleh", value: actorName, inline: true },
              {
                name: "Upah Dicairkan",
                value: `${payoutAmount.toLocaleString("id-ID")} NC`,
                inline: true,
              },
              { name: "Alasan", value: reason, inline: false },
            ],
          },
        ],
      });
    }

    sendPersonalNotification(
      assignedCrewId,
      "Verifikasi Manual Storing Disetujui",
      `Order ${existing.storing.spkNumber} telah diverifikasi manual oleh ${actorName}. Upah ${payoutAmount.toLocaleString("id-ID")} NC telah cair.`,
      "success",
      "/dashboard/storing"
    ).catch(console.error);

    revalidatePath("/dashboard/storing");
    revalidatePath(`/dashboard/garage/fleet/${fleet?.get("id") || ""}`);

    return jsonNoCache({
      success: true,
      order: updatedOrder,
      payoutAmount,
    });
  } catch (err: any) {
    console.error("[POST /api/storing/orders/[id]/force-complete] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal melakukan verifikasi manual." },
      { status: 500 }
    );
  }
}
