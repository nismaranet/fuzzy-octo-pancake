import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { ObjectId } from "mongodb";
import clientPromise from "@/lib/mongodb";
import dbConnect from "@/lib/mongoose";
import FleetMaintenanceOrder from "@/lib/models/FleetMaintenanceOrder";
import Fleet from "@/lib/models/Fleet";
import "@/lib/models/FleetStore";
import { getWebConfig } from "@/lib/webConfig";
import {
  getActiveOngoingJobForUser,
  getCrewDailyStoringCount,
  getStoringAccessForUser,
} from "@/lib/storingAuth";
import { postStoringDiscordMessage } from "@/lib/storingDiscord";
import { sendPersonalNotification } from "@/lib/services/NotificationService";
import { checkRateLimit } from "@/lib/rateLimit";
import { jsonNoCache } from "@/lib/antiCache";
import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const discordId = String(session.user.discordId);
    if (!checkRateLimit(discordId, "storing-claim", 2500)) {
      return jsonNoCache(
        { error: "Terlalu banyak permintaan. Mohon tunggu sesaat." },
        { status: 429 }
      );
    }

    if (!ObjectId.isValid(id)) {
      return jsonNoCache({ error: "ID order tidak valid." }, { status: 400 });
    }

    const [access, webConfig, client] = await Promise.all([
      getStoringAccessForUser(discordId, session.user.role),
      getWebConfig(),
      clientPromise,
    ]);

    if (!access.canTakeOrder) {
      return jsonNoCache(
        { error: "Akses ditolak. Hanya anggota Divisi Storing Unit yang dapat mengambil order." },
        { status: 403 }
      );
    }

    // 1. Check disciplinary cooldown
    if (access.isOnCooldown && access.cooldownUntil) {
      const untilStr = new Date(access.cooldownUntil).toLocaleString("id-ID", {
        timeZone: "Asia/Jakarta",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
      return jsonNoCache(
        {
          error: `Akun Anda sedang dalam masa cooldown Storing hingga ${untilStr} WIB.${access.cooldownReason ? ` Alasan: ${access.cooldownReason}` : ""}`,
        },
        { status: 403 }
      );
    }

    const db = client.db();
    const crewUser = await db
      .collection("users")
      .findOne({ discordId }, { projection: { name: 1, truckyId: 1 } });

    if (!crewUser?.truckyId) {
      return jsonNoCache(
        { error: "Akun Trucky Anda belum tertaut di profil. Tautkan akun Trucky terlebih dahulu." },
        { status: 400 }
      );
    }

    // 2. Check ongoing Trucky job
    const ongoingJob = await getActiveOngoingJobForUser(discordId, crewUser.truckyId);
    if (ongoingJob) {
      return jsonNoCache(
        {
          error: `Anda masih memiliki pengiriman aktif (Job #${ongoingJob.jobId}: ${ongoingJob.sourceCity} -> ${ongoingJob.destinationCity}). Selesaikan terlebih dahulu sebelum mengambil order Storing.`,
        },
        { status: 400 }
      );
    }

    // 3. Check active Storing delivery (max 1 active delivery per crew)
    const activeStoring = await db.collection("fleetmaintenanceorders").findOne({
      "storing.claimedByDiscordId": discordId,
      status: { $in: ["storing_claimed", "storing_in_transit"] },
    });
    if (activeStoring) {
      return jsonNoCache(
        {
          error: `Anda masih memiliki misi Storing aktif (${activeStoring.storing?.spkNumber || activeStoring._id}). Selesaikan misi tersebut terlebih dahulu.`,
        },
        { status: 400 }
      );
    }

    // 4. Check daily order limit (configured by Head of Storing)
    const dailyLimit = Number(webConfig.storingUnit.rules.dailyOrderLimitPerCrew || 0);
    if (dailyLimit > 0) {
      const todayUsed = await getCrewDailyStoringCount(discordId);
      if (todayUsed >= dailyLimit) {
        return jsonNoCache(
          {
            error: `Anda telah mencapai batas maksimal ${dailyLimit} misi Storing hari ini (reset pukul 00:00 WIB).`,
          },
          { status: 400 }
        );
      }
    }

    await dbConnect();
    const targetOrder = await FleetMaintenanceOrder.findById(id).lean();
    if (!targetOrder) {
      return jsonNoCache({ error: "Order Storing tidak ditemukan." }, { status: 404 });
    }
    if ((targetOrder as any).status !== "open_for_storing") {
      return jsonNoCache(
        { error: "Order ini sudah diambil oleh kru lain atau tidak lagi terbuka." },
        { status: 400 }
      );
    }

    // 5. Check Self-Storing policy (managed by Head of Storing)
    const isSelfStoring = String((targetOrder as any).discordId) === discordId;
    const selfPolicy = webConfig.storingUnit.selfStoring;
    if (isSelfStoring && !selfPolicy.allowed) {
      return jsonNoCache(
        {
          error:
            "Anda tidak dapat mengambil order servis milik armada Anda sendiri. Silakan tunggu kru Storing lain menangani pesanan ini.",
        },
        { status: 403 }
      );
    }

    const basePayout = Number((targetOrder as any).storing?.crewPayoutAmount || 0);
    const selfPct = isSelfStoring
      ? Math.max(0, Math.min(100, Number(selfPolicy.payoutPercent ?? 0)))
      : 100;
    const effectiveCrewPayout = isSelfStoring
      ? Math.round((basePayout * selfPct) / 100)
      : basePayout;

    const now = new Date();
    const createdAt = new Date((targetOrder as any).createdAt || now);
    const waitMinutes = Math.max(
      0,
      Math.round((now.getTime() - createdAt.getTime()) / 60000)
    );
    const crewName = crewUser.name || session.user.name || "Kru Storing";
    const crewRole =
      access.tier !== "none"
        ? access.tier
        : access.isOwner
          ? "owner"
          : "member";

    const isFirstClaim = !(targetOrder as any).storing?.firstClaimedAt;

    // 6. Atomic 1-to-1 Lock Gate
    let claimedOrder: any = null;
    try {
      claimedOrder = await FleetMaintenanceOrder.findOneAndUpdate(
        {
          _id: id,
          status: "open_for_storing",
          "storing.claimedByDiscordId": null,
        },
        {
          $set: {
            status: "storing_claimed",
            "storing.claimedByDiscordId": discordId,
            "storing.claimedByName": crewName,
            "storing.claimedByRole": crewRole,
            "storing.claimedAt": now,
            ...(isFirstClaim
              ? {
                  "storing.firstClaimedAt": now,
                  "storing.timeToFirstClaimMinutes": waitMinutes,
                }
              : {}),
            "storing.timeToFinalClaimMinutes": waitMinutes,
            "storing.isSelfStoring": isSelfStoring,
            "storing.selfStoringPayoutPercent": selfPct,
            "storing.selfStoringPolicyNote": isSelfStoring
              ? selfPolicy.policyNote || null
              : null,
            "storing.effectiveCrewPayout": effectiveCrewPayout,
          },
          $push: {
            "storing.assignmentHistory": {
              crewDiscordId: discordId,
              crewName,
              crewRole,
              claimedAt: now,
              waitBeforeClaimMinutes: waitMinutes,
              releasedAt: null,
              releaseReason: null,
              releaseCategory: null,
              releasedByDiscordId: null,
              truckyJobIdsTried: [],
              completedAt: null,
            },
            "storing.historyLog": {
              action: "order_claimed",
              actorDiscordId: discordId,
              actorName: crewName,
              note: isSelfStoring
                ? `Kru mengambil order sendiri (Self-Storing, upah ${selfPct}% = ${effectiveCrewPayout.toLocaleString("id-ID")} NC${selfPolicy.policyNote ? ` • ${selfPolicy.policyNote}` : ""})`
                : `Order diambil oleh ${crewName} (waktu respon ${waitMinutes} menit)`,
              at: now,
            },
          },
        },
        { returnDocument: "after" }
      );
    } catch (dupErr: any) {
      if (dupErr?.code === 11000) {
        return jsonNoCache(
          { error: "Anda sudah memiliki misi Storing aktif lain yang berjalan." },
          { status: 400 }
        );
      }
      throw dupErr;
    }

    if (!claimedOrder) {
      return jsonNoCache(
        { error: "Order ini baru saja diambil oleh kru lain." },
        { status: 409 }
      );
    }

    // 7. Broadcast to Discord Ticket Channel & Notify Owner
    const fleet = await Fleet.findById(claimedOrder.fleetId).populate("model").lean();
    const fleetNumber = (fleet as any)?.fleet_number || "-";
    const fleetModel = (fleet as any)?.model?.name || (fleet as any)?.fleet_name || "Armada";
    const fleetDesc = `**${fleetNumber} - ${fleetModel}**`;
    const st = claimedOrder.storing || {};
    const isTowing = claimedOrder.serviceMode === "storing_towing";

    const claimMsg = isTowing
      ? `<@${discordId}> telah mengambil order **${st.spkNumber}** dan bersiap menuju **${st.fleetCityName}** untuk melakukan towing armada ${fleetDesc} ke **${st.hubLabel || st.hubCityName}**.`
      : `<@${discordId}> telah mengambil order **${st.spkNumber}** dan bersiap membawa sparepart ke **${st.fleetCityName}** tempat armada ${fleetDesc} berada.`;

    if (claimedOrder.discordChannelId) {
      await postStoringDiscordMessage(claimedOrder.discordChannelId, {
        content: `<@${claimedOrder.discordId}> ${claimMsg}`,
        embeds: [
          {
            title: `Kru Storing Menuju Persiapan (${st.spkNumber})`,
            color: 0x3b82f6,
            description: claimMsg,
            fields: [
              {
                name: "Rute Dispatch",
                value: `${st.dispatchFromCity} -> ${st.dispatchToCity} (Est. ${Math.round(st.estimatedDistanceKm || 0).toLocaleString("id-ID")} km)`,
                inline: false,
              },
              ...(isSelfStoring
                ? [
                    {
                      name: "Catatan Kebijakan Self-Storing",
                      value: `Upah efektif ${selfPct}% (${effectiveCrewPayout.toLocaleString("id-ID")} NC)${selfPolicy.policyNote ? `\n${selfPolicy.policyNote}` : ""}`,
                      inline: false,
                    },
                  ]
                : []),
            ],
            footer: { text: "Nismara Transport • Divisi Storing Unit" },
          },
        ],
      });
    }

    if (!isSelfStoring) {
      sendPersonalNotification(
        claimedOrder.discordId,
        "Kru Storing Mengambil Pesanan Anda",
        `${crewName} telah mengambil pesanan ${st.spkNumber} untuk armada ${fleetNumber} (${st.dispatchFromCity} -> ${st.dispatchToCity}).`,
        "info",
        `/dashboard/garage/fleet/${(fleet as any)?.id || claimedOrder.fleetId}`
      ).catch(console.error);
    }

    revalidatePath("/dashboard/storing");
    revalidatePath(`/dashboard/garage/fleet/${(fleet as any)?.id || ""}`);

    return jsonNoCache({
      success: true,
      order: claimedOrder,
    });
  } catch (err: any) {
    console.error("[POST /api/storing/orders/[id]/claim] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal mengambil order Storing." },
      { status: 500 }
    );
  }
}
