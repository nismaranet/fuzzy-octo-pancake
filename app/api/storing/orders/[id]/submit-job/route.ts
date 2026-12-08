import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { ObjectId } from "mongodb";
import clientPromise from "@/lib/mongodb";
import dbConnect from "@/lib/mongoose";
import FleetMaintenanceOrder from "@/lib/models/FleetMaintenanceOrder";
import Fleet from "@/lib/models/Fleet";
import "@/lib/models/FleetStore";
import { isValidStoringJobId, resolveStoringJob } from "@/lib/storingJobLookup";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import {
  citiesMatch,
  estimateRealTimeEtaMinutes,
  normalizeGameIdDigit,
} from "@/lib/storingDistance";
import { postStoringDiscordMessage } from "@/lib/storingDiscord";
import { generateStoringOrderPdf } from "@/lib/storingPdf";
import { sendPersonalNotification } from "@/lib/services/NotificationService";
import { checkRateLimit } from "@/lib/rateLimit";
import { jsonNoCache } from "@/lib/antiCache";
import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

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
    if (!checkRateLimit(discordId, "storing-submit-job", 3000)) {
      return jsonNoCache(
        { error: "Terlalu banyak permintaan. Mohon tunggu sesaat." },
        { status: 429 }
      );
    }

    if (!ObjectId.isValid(id)) {
      return jsonNoCache({ error: "ID order tidak valid." }, { status: 400 });
    }

    const body = await request.json();
    const rawJobId = String(body?.jobId || "").trim().replace(/^#/, "");
    const replacePrevious = Boolean(body?.replacePrevious);

    if (!isValidStoringJobId(rawJobId)) {
      return jsonNoCache(
        { error: "Masukkan Job ID yang valid (Nismara Companion atau Trucky)." },
        { status: 400 }
      );
    }

    await dbConnect();
    const [access, client] = await Promise.all([
      getStoringAccessForUser(discordId, session.user.role),
      clientPromise,
    ]);
    const db = client.db();

    const order: any = await FleetMaintenanceOrder.findById(id);
    if (!order) {
      return jsonNoCache({ error: "Order Storing tidak ditemukan." }, { status: 404 });
    }

    const isAssignedCrew = String(order.storing?.claimedByDiscordId || "") === discordId;
    if (!isAssignedCrew && !access.canModerateOrders) {
      return jsonNoCache(
        { error: "Hanya kru yang bertugas atau Staff/Head of Storing yang dapat memasukkan Job ID." },
        { status: 403 }
      );
    }

    // If order already has a jobId (storing_in_transit), allow replacement ONLY if
    // previous job is canceled in Trucky API OR actor is Staff/Head/Manager
    let previousJobId: string | null = null;
    if (order.status === "storing_in_transit" && order.storing?.truckyJobId) {
      if (!replacePrevious && !access.canModerateOrders) {
        return jsonNoCache(
          { error: "Job ID sudah terverifikasi. Gunakan tombol Ganti Job ID jika pengiriman sebelumnya dibatalkan." },
          { status: 400 }
        );
      }
      if (!access.canModerateOrders) {
        const oldJob = await resolveStoringJob(db, order.storing.truckyJobId);
        if (oldJob && oldJob.status !== "canceled") {
          return jsonNoCache(
            {
              error: `Job #${order.storing.truckyJobId} masih berstatus "${oldJob.rawStatus}". Ganti Job ID hanya dapat dilakukan jika job sebelumnya dibatalkan di game, atau hubungi Staff/Head of Storing.`,
            },
            { status: 400 }
          );
        }
      }
      previousJobId = String(order.storing.truckyJobId);
    } else if (order.status !== "storing_claimed") {
      return jsonNoCache(
        { error: "Status order tidak valid untuk penginputan Job ID." },
        { status: 400 }
      );
    }

    // Check anti-reuse: jobId must not be used in another order
    const existingWithJob = await db.collection("fleetmaintenanceorders").findOne({
      "storing.truckyJobId": rawJobId,
      _id: { $ne: new ObjectId(String(order._id)) },
    });
    if (existingWithJob) {
      return jsonNoCache(
        { error: `Job ID #${rawJobId} sudah pernah digunakan pada order Storing lain.` },
        { status: 400 }
      );
    }

    // Fetch crew's identity
    const assignedDiscordId = String(order.storing?.claimedByDiscordId || discordId);
    const crewDoc = await db
      .collection("users")
      .findOne({ discordId: assignedDiscordId }, { projection: { truckyId: 1, name: 1 } });

    // Lookup 100% dari MongoDB jobhistories (Nismara Companion & Trucky)
    const resolvedJob = await resolveStoringJob(db, rawJobId);
    if (!resolvedJob) {
      return jsonNoCache(
        {
          error: `Job ID #${rawJobId} belum ditemukan di riwayat perjalanan. Pastikan nomor Job ID benar dan perjalanan sudah tercatat.`,
        },
        { status: 404 }
      );
    }

    // 1. Validate driver ownership (Discord ID untuk Nismara Companion/DB, atau Trucky ID)
    const ownerMatchesDiscord =
      resolvedJob.driverDiscordId !== null &&
      String(resolvedJob.driverDiscordId) === assignedDiscordId;
    const ownerMatchesTrucky =
      resolvedJob.driverTruckyId !== null &&
      Boolean(crewDoc?.truckyId) &&
      Number(resolvedJob.driverTruckyId) === Number(crewDoc?.truckyId);

    if (!ownerMatchesDiscord && !ownerMatchesTrucky) {
      if (!resolvedJob.driverDiscordId && !crewDoc?.truckyId) {
        return jsonNoCache(
          { error: "Trucky ID kru belum terhubung di profil website." },
          { status: 400 }
        );
      }
      return jsonNoCache(
        {
          error: `Job #${rawJobId} bukan milik kru yang bertugas${resolvedJob.driverName ? ` (pemilik job: ${resolvedJob.driverName})` : ""}.`,
        },
        { status: 400 }
      );
    }

    // 2. Validate game match
    const jobGameId = normalizeGameIdDigit(resolvedJob.gameId);
    const orderGameId = normalizeGameIdDigit(order.gameId);
    if (jobGameId !== orderGameId) {
      return jsonNoCache(
        {
          error: `Game tidak sesuai. Order ini untuk ${orderGameId === "2" ? "ATS" : "ETS2"}, sedangkan Job #${rawJobId} berasal dari ${jobGameId === "2" ? "ATS" : "ETS2"}.`,
        },
        { status: 400 }
      );
    }

    // 3. Validate status (must not be canceled)
    if (resolvedJob.status === "canceled") {
      return jsonNoCache(
        { error: `Job #${rawJobId} berstatus dibatalkan (${resolvedJob.rawStatus}).` },
        { status: 400 }
      );
    }

    // 4. Validate source & destination cities match dispatch route
    const expectedFrom = order.storing?.dispatchFromCity;
    const expectedFromId = order.storing?.dispatchFromInGameId;
    const expectedTo = order.storing?.dispatchToCity;
    const expectedToId = order.storing?.dispatchToInGameId;

    const srcOk = citiesMatch(
      resolvedJob.sourceCityName,
      resolvedJob.sourceCityId,
      expectedFrom,
      expectedFromId
    );
    const dstOk = citiesMatch(
      resolvedJob.destinationCityName,
      resolvedJob.destinationCityId,
      expectedTo,
      expectedToId
    );

    if (!srcOk || !dstOk) {
      return jsonNoCache(
        {
          error: `Rute tidak cocok! Wajib: ${expectedFrom} -> ${expectedTo}. Rute di Job #${rawJobId}: ${resolvedJob.sourceCityName || "-"} -> ${resolvedJob.destinationCityName || "-"}.`,
        },
        { status: 400 }
      );
    }

    // 5. Anti-backdated job check (started_at >= claimedAt - 5 min)
    const now = new Date();
    const jobStartedAt = resolvedJob.startedAt || now;
    const claimedAt = order.storing?.claimedAt ? new Date(order.storing.claimedAt) : now;
    const fiveMinBeforeClaim = new Date(claimedAt.getTime() - 5 * 60 * 1000);

    if (
      !Number.isNaN(jobStartedAt.getTime()) &&
      jobStartedAt < fiveMinBeforeClaim &&
      !access.canModerateOrders
    ) {
      return jsonNoCache(
        {
          error: `Job #${rawJobId} dimulai sebelum Anda mengambil order Storing ini. Buat dispatch baru setelah mengambil order.`,
        },
        { status: 400 }
      );
    }

    const actualDistanceKm = Math.round(
      Number(
        resolvedJob.plannedDistanceKm ||
          resolvedJob.drivenDistanceKm ||
          order.storing?.estimatedDistanceKm ||
          0
      )
    );
    const etaMinutes = estimateRealTimeEtaMinutes(
      actualDistanceKm || order.storing?.estimatedDistanceKm || 0
    );
    const estimatedArrivalAt = new Date(now.getTime() + etaMinutes * 60 * 1000);
    const prepTimeMinutes = Math.max(
      0,
      Math.round((jobStartedAt.getTime() - claimedAt.getTime()) / 60000)
    );

    // Update order
    order.status = "storing_in_transit";
    order.storing.truckyJobId = rawJobId;
    order.storing.actualDistanceKm = actualDistanceKm;
    order.storing.jobVerifiedAt = now;
    order.storing.jobStartedAt = jobStartedAt;
    order.storing.estimatedEtaMinutes = etaMinutes;
    order.storing.estimatedArrivalAt = estimatedArrivalAt;
    order.storing.prepTimeMinutes = prepTimeMinutes;

    if (previousJobId && previousJobId !== rawJobId) {
      order.storing.replacedJobIds = Array.from(
        new Set([...(order.storing.replacedJobIds || []), previousJobId])
      );
    }

    // Record jobId in latest assignmentHistory entry
    if (Array.isArray(order.storing.assignmentHistory) && order.storing.assignmentHistory.length > 0) {
      const lastAssign = order.storing.assignmentHistory[order.storing.assignmentHistory.length - 1];
      if (lastAssign && String(lastAssign.crewDiscordId) === assignedDiscordId) {
        const tried = new Set([...(lastAssign.truckyJobIdsTried || []), rawJobId]);
        lastAssign.truckyJobIdsTried = Array.from(tried);
      }
    }

    order.storing.historyLog = [
      ...(order.storing.historyLog || []),
      {
        action: previousJobId ? "job_replaced" : "job_submitted",
        actorDiscordId: discordId,
        actorName: session.user.name || crewDoc?.name || "Kru Storing",
        note: previousJobId
          ? `Job ID diganti dari #${previousJobId} ke #${rawJobId} (${resolvedJob.sourceCityName} -> ${resolvedJob.destinationCityName}, ${actualDistanceKm} km)`
          : `Resi diterbitkan dengan Job ID #${rawJobId} (${resolvedJob.sourceCityName} -> ${resolvedJob.destinationCityName}, ${actualDistanceKm} km, ETA ±${etaMinutes} mnt)`,
        at: now,
      },
    ];

    try {
      await order.save();
    } catch (saveErr: any) {
      if (saveErr?.code === 11000) {
        return jsonNoCache(
          { error: `Job ID #${rawJobId} sudah digunakan pada order Storing lain.` },
          { status: 400 }
        );
      }
      throw saveErr;
    }

    // Generate SPK PDF & broadcast to Discord Ticket Channel
    const [fleet, driverDoc] = await Promise.all([
      Fleet.findById(order.fleetId).populate("model").lean(),
      db.collection("users").findOne({ discordId: order.discordId }),
    ]);

    let pdfBuffer: Buffer | null = null;
    try {
      pdfBuffer = await generateStoringOrderPdf({
        order: order.toObject(),
        fleet,
        driver: driverDoc,
        crew: crewDoc,
      });
    } catch (pdfErr) {
      console.error("[submit-job] SPK PDF error:", pdfErr);
    }

    const etaWIB =
      estimatedArrivalAt.toLocaleString("id-ID", {
        timeZone: "Asia/Jakarta",
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }) + " WIB";

    if (order.discordChannelId) {
      await postStoringDiscordMessage(
        order.discordChannelId,
        {
          content: `<@${order.discordId}> <@${assignedDiscordId}> telah menerbitkan resi pengiriman **${order.storing.spkNumber}** dengan **Job ID \`#${rawJobId}\`**. Estimasi tiba pada **${etaWIB}** (±${etaMinutes} menit).`,
          embeds: [
            {
              title: previousJobId
                ? `Resi Pengiriman Diperbarui (${order.storing.spkNumber})`
                : `Resi Pengiriman Diterbitkan (${order.storing.spkNumber})`,
              color: 0x0ea5e9,
              fields: [
                {
                  name: resolvedJob.tracker === "Nismara" ? "Job ID (Nismara Companion)" : "Job ID (Trucky)",
                  value: `#${rawJobId}`,
                  inline: true,
                },
                {
                  name: "Jarak Aktual",
                  value: `${actualDistanceKm.toLocaleString("id-ID")} km`,
                  inline: true,
                },
                { name: "Estimasi Tiba", value: etaWIB, inline: true },
                {
                  name: "Rute Terverifikasi",
                  value: `${resolvedJob.sourceCityName} -> ${resolvedJob.destinationCityName}`,
                  inline: false,
                },
                ...(previousJobId
                  ? [
                      {
                        name: "Penggantian Job",
                        value: `Menggantikan Job #${previousJobId} yang dibatalkan`,
                        inline: false,
                      },
                    ]
                  : []),
              ],
              footer: { text: "Nismara Transport • Lampiran PDF SPK resmi terlampir" },
            },
          ],
        },
        pdfBuffer
          ? {
              filename: `SPK-${order.storing.spkNumber || rawJobId}.pdf`,
              buffer: pdfBuffer,
            }
          : undefined
      );
    }

    if (String(order.discordId) !== assignedDiscordId) {
      sendPersonalNotification(
        order.discordId,
        "Kru Storing Dalam Perjalanan",
        `Resi ${order.storing.spkNumber} (Job #${rawJobId}) telah diterbitkan. Estimasi tiba pada ${etaWIB}.`,
        "info",
        `/dashboard/garage/fleet/${(fleet as any)?.id || order.fleetId}`
      ).catch(console.error);
    }

    revalidatePath("/dashboard/storing");
    revalidatePath(`/dashboard/garage/fleet/${(fleet as any)?.id || ""}`);

    return jsonNoCache({
      success: true,
      order,
      truckyStatus: resolvedJob.status,
      tracker: resolvedJob.tracker,
      source: resolvedJob.source,
      estimatedArrivalAt: estimatedArrivalAt.toISOString(),
    });
  } catch (err: any) {
    console.error("[POST /api/storing/orders/[id]/submit-job] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal memverifikasi Job ID." },
      { status: 500 }
    );
  }
}
