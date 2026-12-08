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
import { getWebConfig } from "@/lib/webConfig";
import { resolveStoringJob } from "@/lib/storingJobLookup";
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
    if (!checkRateLimit(discordId, "storing-confirm-arrival", 3000)) {
      return jsonNoCache(
        { error: "Terlalu banyak permintaan. Mohon tunggu sesaat." },
        { status: 429 }
      );
    }

    if (!ObjectId.isValid(id)) {
      return jsonNoCache({ error: "ID order tidak valid." }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const arrivalNote =
      typeof body?.note === "string" ? body.note.trim().slice(0, 300) : "";
    const photoUrl =
      typeof body?.photoUrl === "string" &&
      (body.photoUrl.startsWith("https://") || body.photoUrl.startsWith("http://"))
        ? body.photoUrl.trim().slice(0, 500)
        : null;

    await dbConnect();
    const [access, webConfig, client] = await Promise.all([
      getStoringAccessForUser(discordId, session.user.role),
      getWebConfig(),
      clientPromise,
    ]);
    const db = client.db();

    const order: any = await FleetMaintenanceOrder.findById(id).lean();
    if (!order) {
      return jsonNoCache({ error: "Order Storing tidak ditemukan." }, { status: 404 });
    }

    const assignedCrewId = String(order.storing?.claimedByDiscordId || "");
    const isAssignedCrew = assignedCrewId === discordId;
    if (!isAssignedCrew && !access.canModerateOrders) {
      return jsonNoCache(
        { error: "Hanya kru yang bertugas atau Staff/Head of Storing yang dapat mengonfirmasi kedatangan." },
        { status: 403 }
      );
    }

    if (order.status !== "storing_in_transit" || !order.storing?.truckyJobId) {
      return jsonNoCache(
        { error: "Order belum dalam status perjalanan atau Job ID belum terverifikasi." },
        { status: 400 }
      );
    }

    if (order.storing?.paidAt) {
      return jsonNoCache(
        { error: "Kedatangan & upah untuk order ini sudah dikonfirmasi sebelumnya." },
        { status: 400 }
      );
    }

    // Cek 100% dari MongoDB jobhistories (Nismara Companion & Trucky)
    const resolvedJob = await resolveStoringJob(db, order.storing.truckyJobId);
    if (!resolvedJob) {
      return jsonNoCache(
        { error: "Data pengiriman untuk Job ID ini belum ditemukan di riwayat perjalanan. Coba beberapa saat lagi." },
        { status: 404 }
      );
    }

    if (resolvedJob.status === "canceled") {
      return jsonNoCache(
        {
          error: `Job #${order.storing.truckyJobId} tercatat dibatalkan (${resolvedJob.rawStatus}). Gunakan tombol "Ganti Job ID", lepas klaim, atau hubungi Head of Storing jika terjadi kendala update versi game.`,
          truckyStatus: "canceled",
        },
        { status: 400 }
      );
    }

    if (resolvedJob.status !== "completed") {
      return jsonNoCache(
        {
          error: `Pengiriman Job #${order.storing.truckyJobId} belum selesai (status saat ini: ${resolvedJob.rawStatus}). Selesaikan pengiriman di game terlebih dahulu.`,
          truckyStatus: resolvedJob.rawStatus,
        },
        { status: 400 }
      );
    }

    // Optional requireRealMiles check
    if (
      webConfig.storingUnit.rules.requireRealMiles &&
      resolvedJob.statsType &&
      (resolvedJob.statsType.includes("race") || resolvedJob.statsType.includes("invalid"))
    ) {
      return jsonNoCache(
        {
          error: `Pengiriman Job #${order.storing.truckyJobId} tercatat sebagai "${resolvedJob.statsType}". Aturan Storing saat ini mewajibkan Real Miles.`,
        },
        { status: 400 }
      );
    }

    const now = new Date();
    const jobStartedAt =
      resolvedJob.startedAt ||
      (order.storing.jobStartedAt ? new Date(order.storing.jobStartedAt) : now);
    const jobCompletedAt = resolvedJob.completedAt || now;
    const createdAt = new Date(order.createdAt || now);

    const realDrivingSeconds = Math.max(0, Math.round(Number(resolvedJob.realDrivingSeconds || 0)));
    const elapsedDeliveryMinutes = Math.max(
      1,
      Math.round((jobCompletedAt.getTime() - jobStartedAt.getTime()) / 60000)
    );
    const totalOrderToArrivalMinutes = Math.max(
      1,
      Math.round((now.getTime() - createdAt.getTime()) / 60000)
    );
    const drivenDistanceKm = Math.round(
      Number(
        resolvedJob.drivenDistanceKm ||
          resolvedJob.plannedDistanceKm ||
          order.storing.actualDistanceKm ||
          order.storing.estimatedDistanceKm ||
          0
      )
    );

    const payoutAmount = Number(
      order.storing.effectiveCrewPayout ?? order.storing.crewPayoutAmount ?? 0
    );
    const actorName = session.user.name || order.storing.claimedByName || "Kru Storing";

    // Atomic anti-double-pay state transition
    const updatedOrder: any = await FleetMaintenanceOrder.findOneAndUpdate(
      {
        _id: id,
        status: "storing_in_transit",
        "storing.paidAt": null,
      },
      {
        $set: {
          status: "ready_to_service",
          "storing.arrivedAt": now,
          "storing.paidAt": now,
          "storing.jobStartedAt": jobStartedAt,
          "storing.jobCompletedAt": jobCompletedAt,
          "storing.realDrivingSeconds": realDrivingSeconds,
          "storing.elapsedDeliveryMinutes": elapsedDeliveryMinutes,
          "storing.totalOrderToArrivalMinutes": totalOrderToArrivalMinutes,
          "storing.actualDistanceKm": drivenDistanceKm,
        },
        $push: {
          ...(arrivalNote || photoUrl
            ? {
                "storing.progressNotes": {
                  authorDiscordId: discordId,
                  authorName: actorName,
                  authorRole: access.tier !== "none" ? access.tier : "member",
                  currentCity: order.storing.dispatchToCity || null,
                  message: arrivalNote || "Kru telah tiba di lokasi tujuan.",
                  photoUrl,
                  at: now,
                },
              }
            : {}),
          "storing.historyLog": {
            action: "arrival_confirmed",
            actorDiscordId: discordId,
            actorName,
            note: `Tiba di ${order.storing.dispatchToCity} (Job #${order.storing.truckyJobId} selesai, durasi nyata ${elapsedDeliveryMinutes} mnt). Upah ${payoutAmount.toLocaleString("id-ID")} NC dicairkan.`,
            at: now,
          },
        },
      },
      { returnDocument: "after" }
    );

    if (!updatedOrder) {
      return jsonNoCache(
        { error: "Konfirmasi kedatangan sudah diproses oleh request lain." },
        { status: 409 }
      );
    }

    // Mark latest assignmentHistory entry as completed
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

    // Pay Storing Crew (currencies + currencyhistories + transactions)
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

      const isSubsidized = order.storing.billingModeSnapshot === "company_subsidized";
      const reason = `Upah Storing Unit (${order.serviceMode === "storing_towing" ? "Towing" : "Antar Sparepart"}${isSubsidized ? " - Subsidi Perusahaan" : ""}${order.storing.isSelfStoring ? ` - Self-Storing ${order.storing.selfStoringPayoutPercent}%` : ""}) - ${order.storing.spkNumber}`;

      await db.collection("currencyhistories").insertOne({
        userId: assignedCrewId,
        guildId: GUILD_ID,
        amount: payoutAmount,
        type: "earn",
        reason,
        createdAt: now,
      });

      const crewUserDoc = await db
        .collection("users")
        .findOne({ discordId: assignedCrewId }, { projection: { _id: 1 } });

      if (crewUserDoc) {
        try {
          await Transaction.create({
            trxId: `TRX-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
            discordId: assignedCrewId,
            userId: crewUserDoc._id,
            title: `Upah Storing Unit (${order.storing.spkNumber})`,
            category: "storing_payout",
            amount: payoutAmount,
            currency: "NC",
            status: "success",
            metadata: {
              orderId: updatedOrder._id,
              fleetId: updatedOrder.fleetId,
              spkNumber: order.storing.spkNumber,
              truckyJobId: order.storing.truckyJobId,
              distanceKm: drivenDistanceKm,
            },
          });
        } catch (trxErr) {
          console.error("[confirm-arrival] Non-fatal Transaction log error:", trxErr);
        }
      }
    }

    // If Towing (replace), relocate fleet's lastLocation to the destination Hub!
    const fleet = await Fleet.findById(order.fleetId).populate("model");
    if (fleet && order.serviceMode === "storing_towing" && order.storing.hubCityName) {
      const gameId = normalizeGameIdDigit(order.gameId);
      const hubMeta = await lookupCityMeta(db, gameId, order.storing.hubCityName);
      fleet.lastLocation = {
        cityName: hubMeta?.cityName || order.storing.hubCityName,
        cityInGameId: hubMeta?.cityInGameId || order.storing.hubCityInGameId || null,
        country: hubMeta?.country || null,
        dlc: hubMeta?.dlc || "Base Map",
        jobId: String(order.storing.truckyJobId),
        updatedAt: now,
        source: "storing_towing",
      };
      await fleet.save();
    }

    // Broadcast arrival embed to Discord ticket
    if (updatedOrder.discordChannelId) {
      await postStoringDiscordMessage(updatedOrder.discordChannelId, {
        content: `<@${updatedOrder.discordId}> <@${assignedCrewId}> telah tiba di **${order.storing.dispatchToCity}**! Pengiriman **${order.storing.spkNumber}** (Job \`#${order.storing.truckyJobId}\`) selesai. Silakan tekan tombol **Servis Sekarang** di Portal Storing untuk memulai pengerjaan.`,
        embeds: [
          {
            title: `Pengiriman Storing Tiba (${order.storing.spkNumber})`,
            color: 0x16a34a,
            description: arrivalNote || undefined,
            image: photoUrl ? { url: photoUrl } : undefined,
            fields: [
              { name: "Tujuan Tiba", value: order.storing.dispatchToCity || "-", inline: true },
              {
                name: "Durasi Pengiriman Nyata",
                value: `${elapsedDeliveryMinutes} menit (Setir: ${Math.round(realDrivingSeconds / 60)} mnt)`,
                inline: true,
              },
              {
                name: "Upah Dicairkan",
                value: `**${payoutAmount.toLocaleString("id-ID")} NC**`,
                inline: true,
              },
            ],
            footer: { text: "Menunggu kru/staff menekan tombol Servis Sekarang" },
          },
        ],
      });
    }

    sendPersonalNotification(
      updatedOrder.discordId,
      "Kru Storing Telah Tiba",
      `Kru Storing telah tiba di ${order.storing.dispatchToCity} untuk pesanan ${order.storing.spkNumber}. Pengerjaan servis siap dimulai oleh kru/staff.`,
      "success",
      `/dashboard/garage/fleet/${fleet?.get("id") || updatedOrder.fleetId}`
    ).catch(console.error);

    revalidatePath("/dashboard/storing");
    revalidatePath(`/dashboard/garage/fleet/${fleet?.get("id") || ""}`);
    revalidatePath("/dashboard/transactions");

    return jsonNoCache({
      success: true,
      order: updatedOrder,
      payoutAmount,
      elapsedDeliveryMinutes,
    });
  } catch (err: any) {
    console.error("[POST /api/storing/orders/[id]/confirm-arrival] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal mengonfirmasi kedatangan." },
      { status: 500 }
    );
  }
}
