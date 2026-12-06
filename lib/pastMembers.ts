import clientPromise from "@/lib/mongodb";
import { getDriverStats } from "@/lib/trucky";
import { ObjectId, type Db } from "mongodb";
import type {
  PastMemberExitReason,
  PastMemberStatus,
} from "@/lib/models/PastMember";

const GUILD_ID =
  process.env.DISCORD_GUILD_ID ||
  process.env.GUILD_ID ||
  "863959415702028318";

let indexesEnsured = false;

export async function ensurePastMemberIndexes(db: Db) {
  if (indexesEnsured) return;
  try {
    const col = db.collection("pastmembers");
    await Promise.all([
      col.createIndex({ discordId: 1 }),
      col.createIndex({ previousDiscordIds: 1 }),
      col.createIndex({ truckyId: 1 }, { sparse: true }),
      col.createIndex({ steamId: 1 }, { sparse: true }),
      col.createIndex({ truckersmpId: 1 }, { sparse: true }),
      col.createIndex({ status: 1, lastLeftAt: -1 }),
      col.createIndex({ hrFlag: 1, lastLeftAt: -1 }),
    ]);
    indexesEnsured = true;
  } catch (err) {
    console.warn("[PastMembers] Index creation warning:", err);
  }
}

function round2(n: number) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function cleanId(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s.length > 0 && s !== "null" && s !== "undefined" ? s : null;
}

export interface CapturePastMemberParams {
  discordId: string;
  status: PastMemberStatus;
  reason: PastMemberExitReason;
  occurredAt?: Date;
  actorDiscordId?: string | null;
  actorName?: string | null;
  method?: string | null;
  note?: string | null;
  dbOverride?: Db;
}

/**
 * Mengambil snapshot lengkap identitas (discordId, truckyId, steamId, truckersmpId)
 * serta ringkasan riwayat operasional, penalti, cuti, dan saldo user SEBELUM akun
 * di-hold atau dihapus permanen (purge), lalu menyimpannya secara permanen di koleksi `pastmembers`.
 *
 * Jika user yang sama pernah keluar sebelumnya (cocok via discordId / truckyId / steamId),
 * dokumen yang ada akan diperbarui dan peristiwa baru ditambahkan ke array `events`.
 */
export async function capturePastMemberSnapshot(
  params: CapturePastMemberParams
) {
  const {
    discordId,
    status,
    reason,
    occurredAt = new Date(),
    actorDiscordId = "SYSTEM",
    actorName = "Sistem Otomatis",
    method = null,
    note = null,
    dbOverride,
  } = params;

  const db = dbOverride || (await clientPromise).db();
  await ensurePastMemberIndexes(db);

  const [user, driverLink] = await Promise.all([
    db.collection("users").findOne({ $or: [{ discordId }, { id: discordId }] }),
    db.collection("driverlinks").findOne({
      guildId: GUILD_ID,
      $or: [{ userId: discordId }, { previousUserIds: discordId }],
    }),
  ]);

  const userIdObj = user?._id ? new ObjectId(String(user._id)) : null;
  const truckyId = cleanId(user?.truckyId ?? driverLink?.truckyId);
  let steamId = cleanId(user?.steamId);
  const truckersmpId = cleanId(user?.truckersmpId);
  const truckyName = cleanId(driverLink?.truckyName);

  // Fallback ambil steamId dari Trucky API jika belum tersimpan di koleksi users
  if (!steamId && truckyId && /^\d+$/.test(truckyId)) {
    try {
      const profile = await getDriverStats(Number(truckyId));
      if (profile?.steam_profile?.steam_id) {
        steamId = cleanId(profile.steam_profile.steam_id);
      }
    } catch {
      // Abaikan jika Trucky API sementara tidak merespons
    }
  }

  // Kumpulkan seluruh riwayat operasional & kedisiplinan secara paralel (kecualikan routePath!)
  const jobMatchOr: Record<string, any>[] = [
    { driverId: discordId },
    { userId: discordId },
  ];
  if (truckyId) {
    jobMatchOr.push({ truckyId }, { truckyId: Number(truckyId) });
  }

  const fleetOwnerOr: Record<string, any>[] = [{ owner: discordId }];
  if (userIdObj) {
    fleetOwnerOr.push({ owner: userIdObj }, { owner: userIdObj.toString() });
  }

  const [
    jobStatsArr,
    currencyDoc,
    pointDoc,
    pointHistoryAgg,
    leaveCount,
    ownedFleetsCount,
  ] = await Promise.all([
    db
      .collection("jobhistories")
      .aggregate([
        { $match: { $or: jobMatchOr } },
        {
          $project: {
            jobStatus: 1,
            distanceKm: 1,
            "nc.total": 1,
            "penalty.speed": 1,
            "penalty.vehicle": 1,
            "penalty.trailer": 1,
            "penalty.cargo": 1,
            completedAt: 1,
            createdAt: 1,
          },
        },
        {
          $group: {
            _id: null,
            totalJobs: { $sum: 1 },
            completedJobs: {
              $sum: {
                $cond: [
                  { $eq: [{ $toUpper: { $ifNull: ["$jobStatus", ""] } }, "COMPLETED"] },
                  1,
                  0,
                ],
              },
            },
            canceledJobs: {
              $sum: {
                $cond: [
                  {
                    $in: [
                      { $toUpper: { $ifNull: ["$jobStatus", ""] } },
                      ["CANCELED", "CANCELLED"],
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            totalDistanceKm: {
              $sum: {
                $cond: [
                  { $eq: [{ $toUpper: { $ifNull: ["$jobStatus", ""] } }, "COMPLETED"] },
                  { $ifNull: ["$distanceKm", 0] },
                  0,
                ],
              },
            },
            totalDeliveryNC: {
              $sum: {
                $cond: [
                  { $eq: [{ $toUpper: { $ifNull: ["$jobStatus", ""] } }, "COMPLETED"] },
                  { $ifNull: ["$nc.total", 0] },
                  0,
                ],
              },
            },
            speedingPenaltyPoints: { $sum: { $ifNull: ["$penalty.speed", 0] } },
            damagePenaltyPoints: {
              $sum: {
                $add: [
                  { $ifNull: ["$penalty.vehicle", 0] },
                  { $ifNull: ["$penalty.trailer", 0] },
                  { $ifNull: ["$penalty.cargo", 0] },
                ],
              },
            },
            lastJobAt: { $max: { $ifNull: ["$completedAt", "$createdAt"] } },
          },
        },
      ])
      .toArray(),
    db.collection("currencies").findOne({ userId: discordId, guildId: GUILD_ID }),
    db.collection("points").findOne({ userId: discordId, guildId: GUILD_ID }),
    db
      .collection("pointhistories")
      .aggregate([
        { $match: { userId: discordId, guildId: GUILD_ID } },
        {
          $group: {
            _id: "$type",
            total: { $sum: { $ifNull: ["$points", 0] } },
          },
        },
      ])
      .toArray(),
    db.collection("leavehistories").countDocuments({
      $or: [
        { userId: discordId },
        ...(truckyId ? [{ truckyId }, { truckyId: Number(truckyId) }] : []),
      ],
    }),
    db.collection("fleets").countDocuments({ $or: fleetOwnerOr }),
  ]);

  const jobStats = jobStatsArr[0] || {};
  let totalPenaltyAdded = 0;
  let totalPenaltyRemoved = 0;
  for (const row of pointHistoryAgg) {
    if (row._id === "add") totalPenaltyAdded = Number(row.total || 0);
    if (row._id === "remove") totalPenaltyRemoved = Number(row.total || 0);
  }

  const lastBalanceNC = round2(Number(currencyDoc?.totalNC || 0));
  const lastPenaltyPoints = round2(Number(pointDoc?.totalPoints || 0));
  const totalDistanceKm = round2(Number(jobStats.totalDistanceKm || 0));
  const totalDeliveryNC = round2(Number(jobStats.totalDeliveryNC || 0));

  const joinedAt: Date | null =
    driverLink?.createdAt
      ? new Date(driverLink.createdAt)
      : user?.createdAt
        ? new Date(user.createdAt)
        : userIdObj
          ? userIdObj.getTimestamp()
          : null;

  const prevDiscordSet = new Set<string>();
  if (Array.isArray(driverLink?.previousUserIds)) {
    for (const pid of driverLink.previousUserIds) {
      const cleaned = cleanId(pid);
      if (cleaned && cleaned !== discordId) prevDiscordSet.add(cleaned);
    }
  }

  // Cari dokumen arsip eks-member yang sudah ada (cocok via discordId / previousDiscordIds / truckyId / steamId)
  const matchOr: Record<string, any>[] = [
    { discordId },
    { previousDiscordIds: discordId },
  ];
  if (truckyId) matchOr.push({ truckyId });
  if (steamId) matchOr.push({ steamId });
  if (truckersmpId) matchOr.push({ truckersmpId });

  const existing = await db
    .collection("pastmembers")
    .findOne({ $or: matchOr });

  // Jangan dobel menaikkan timesLeft jika transisi langsung dari ON_HOLD -> PURGED (siklus keluar yang sama)
  const isTransitionHoldToPurge =
    existing?.status === "ON_HOLD" && status === "PURGED";

  const eventEntry = {
    type: status === "PURGED" ? "PURGE" : "HOLD",
    reason,
    occurredAt,
    actorDiscordId: actorDiscordId || "SYSTEM",
    actorName: actorName || "Sistem Otomatis",
    method,
    note,
    snapshotPenaltyPoints: lastPenaltyPoints,
    snapshotDistanceKm: totalDistanceKm,
    snapshotBalanceNC: lastBalanceNC,
  };

  const summaryPayload = {
    totalJobs: Number(jobStats.totalJobs || 0),
    completedJobs: Number(jobStats.completedJobs || 0),
    canceledJobs: Number(jobStats.canceledJobs || 0),
    totalDistanceKm,
    totalDeliveryNC,
    lastJobAt: jobStats.lastJobAt ? new Date(jobStats.lastJobAt) : null,
    lastBalanceNC,
    lastPenaltyPoints,
    totalPenaltyAdded: round2(totalPenaltyAdded),
    totalPenaltyRemoved: round2(totalPenaltyRemoved),
    speedingPenaltyPoints: round2(Number(jobStats.speedingPenaltyPoints || 0)),
    damagePenaltyPoints: round2(Number(jobStats.damagePenaltyPoints || 0)),
    totalLeaveCount: Number(leaveCount || 0),
    ownedFleetsCount: Number(ownedFleetsCount || 0),
    level: Number(user?.level || 1),
    xp: Number(user?.xp || 0),
    wasNismaraPlus: Boolean(user?.nismaraplus?.startedAt || user?.nismaraplus?.status),
    galleryBanned: Boolean(user?.galleryBan?.status),
  };

  // Jika sebelumnya sudah ada data summary yang lebih lengkap (misal purge dipanggil setelah user terlanjur sebagian kosong), pertahankan nilai terbesar agar tidak kehilangan riwayat
  const mergedSummary = existing?.summary
    ? {
        totalJobs: Math.max(summaryPayload.totalJobs, Number(existing.summary.totalJobs || 0)),
        completedJobs: Math.max(summaryPayload.completedJobs, Number(existing.summary.completedJobs || 0)),
        canceledJobs: Math.max(summaryPayload.canceledJobs, Number(existing.summary.canceledJobs || 0)),
        totalDistanceKm: Math.max(summaryPayload.totalDistanceKm, Number(existing.summary.totalDistanceKm || 0)),
        totalDeliveryNC: Math.max(summaryPayload.totalDeliveryNC, Number(existing.summary.totalDeliveryNC || 0)),
        lastJobAt: summaryPayload.lastJobAt || existing.summary.lastJobAt || null,
        lastBalanceNC: user ? summaryPayload.lastBalanceNC : Number(existing.summary.lastBalanceNC || 0),
        lastPenaltyPoints: user || pointDoc ? summaryPayload.lastPenaltyPoints : Number(existing.summary.lastPenaltyPoints || 0),
        totalPenaltyAdded: Math.max(summaryPayload.totalPenaltyAdded, Number(existing.summary.totalPenaltyAdded || 0)),
        totalPenaltyRemoved: Math.max(summaryPayload.totalPenaltyRemoved, Number(existing.summary.totalPenaltyRemoved || 0)),
        speedingPenaltyPoints: Math.max(summaryPayload.speedingPenaltyPoints, Number(existing.summary.speedingPenaltyPoints || 0)),
        damagePenaltyPoints: Math.max(summaryPayload.damagePenaltyPoints, Number(existing.summary.damagePenaltyPoints || 0)),
        totalLeaveCount: Math.max(summaryPayload.totalLeaveCount, Number(existing.summary.totalLeaveCount || 0)),
        ownedFleetsCount: Math.max(summaryPayload.ownedFleetsCount, Number(existing.summary.ownedFleetsCount || 0)),
        level: Math.max(summaryPayload.level, Number(existing.summary.level || 1)),
        xp: Math.max(summaryPayload.xp, Number(existing.summary.xp || 0)),
        wasNismaraPlus: summaryPayload.wasNismaraPlus || Boolean(existing.summary.wasNismaraPlus),
        galleryBanned: summaryPayload.galleryBanned || Boolean(existing.summary.galleryBanned),
      }
    : summaryPayload;

  const displayName =
    cleanId(user?.name) ||
    truckyName ||
    cleanId(existing?.name) ||
    `Driver ${discordId}`;

  if (existing) {
    if (existing.discordId && existing.discordId !== discordId) {
      prevDiscordSet.add(String(existing.discordId));
    }
    if (Array.isArray(existing.previousDiscordIds)) {
      for (const pid of existing.previousDiscordIds) {
        const cleaned = cleanId(pid);
        if (cleaned && cleaned !== discordId) prevDiscordSet.add(cleaned);
      }
    }

    const updateSet: Record<string, any> = {
      discordId,
      previousDiscordIds: Array.from(prevDiscordSet),
      truckyId: truckyId || existing.truckyId || null,
      steamId: steamId || existing.steamId || null,
      truckersmpId: truckersmpId || existing.truckersmpId || null,
      name: displayName,
      truckyName: truckyName || existing.truckyName || null,
      email: cleanId(user?.email) || existing.email || null,
      truckyRole: cleanId(user?.truckyRole) || existing.truckyRole || null,
      truckyRank: cleanId(user?.truckyRank) || existing.truckyRank || null,
      discordRole: cleanId(user?.discordRole) || existing.discordRole || null,
      status,
      joinedAt: existing.joinedAt || joinedAt,
      lastLeftAt: isTransitionHoldToPurge
        ? existing.lastLeftAt || occurredAt
        : occurredAt,
      lastExitReason:
        isTransitionHoldToPurge && reason === "HOLD_EXPIRED_PURGE"
          ? existing.lastExitReason || reason
          : reason,
      summary: mergedSummary,
      updatedAt: occurredAt,
    };
    if (status === "PURGED") {
      updateSet.purgedAt = occurredAt;
    }

    await db.collection("pastmembers").updateOne(
      { _id: existing._id },
      {
        $set: updateSet,
        ...(isTransitionHoldToPurge ? {} : { $inc: { timesLeft: 1 } }),
        $push: { events: eventEntry as any },
      }
    );

    return {
      archived: true,
      updatedExisting: true,
      pastMemberId: String(existing._id),
      discordId,
      truckyId: updateSet.truckyId,
      steamId: updateSet.steamId,
    };
  }

  const insertDoc = {
    discordId,
    previousDiscordIds: Array.from(prevDiscordSet),
    truckyId,
    steamId,
    truckersmpId,
    name: displayName,
    truckyName,
    email: cleanId(user?.email),
    truckyRole: cleanId(user?.truckyRole),
    truckyRank: cleanId(user?.truckyRank),
    discordRole: cleanId(user?.discordRole),
    status,
    joinedAt,
    lastLeftAt: occurredAt,
    lastRestoredAt: null,
    purgedAt: status === "PURGED" ? occurredAt : null,
    lastExitReason: reason,
    timesLeft: 1,
    timesRestored: 0,
    summary: mergedSummary,
    events: [eventEntry],
    hrFlag: "NONE",
    hrNote: null,
    hrUpdatedByDiscordId: null,
    hrUpdatedByName: null,
    hrUpdatedAt: null,
    createdAt: occurredAt,
    updatedAt: occurredAt,
  };

  const insertRes = await db.collection("pastmembers").insertOne(insertDoc);
  return {
    archived: true,
    updatedExisting: false,
    pastMemberId: String(insertRes.insertedId),
    discordId,
    truckyId,
    steamId,
  };
}

/**
 * Mencatat pemulihan akun dari Hold 90 Hari ke arsip `pastmembers` agar riwayat keluar-masuk tetap utuh.
 */
export async function markPastMemberRestored(params: {
  discordId: string;
  restoredAt?: Date;
  actorDiscordId?: string | null;
  actorName?: string | null;
  method?: string | null;
  note?: string | null;
  dbOverride?: Db;
}) {
  const {
    discordId,
    restoredAt = new Date(),
    actorDiscordId = null,
    actorName = "Manajer",
    method = "MANUAL_MANAGER",
    note = null,
    dbOverride,
  } = params;

  const db = dbOverride || (await clientPromise).db();
  await ensurePastMemberIndexes(db);

  const existing = await db.collection("pastmembers").findOne({
    $or: [{ discordId }, { previousDiscordIds: discordId }],
  });
  if (!existing) return { updated: false };

  await db.collection("pastmembers").updateOne(
    { _id: existing._id },
    {
      $set: {
        status: "RESTORED",
        lastRestoredAt: restoredAt,
        updatedAt: restoredAt,
      },
      $inc: { timesRestored: 1 },
      $push: {
        events: {
          type: "RESTORE",
          reason: existing.lastExitReason || null,
          occurredAt: restoredAt,
          actorDiscordId,
          actorName,
          method,
          note,
          snapshotPenaltyPoints: Number(existing.summary?.lastPenaltyPoints || 0),
          snapshotDistanceKm: Number(existing.summary?.totalDistanceKm || 0),
          snapshotBalanceNC: Number(existing.summary?.lastBalanceNC || 0),
        } as any,
      },
    }
  );

  return { updated: true, pastMemberId: String(existing._id) };
}

export interface PastMemberMatchResult {
  record: Record<string, any>;
  matchedBy: ("discordId" | "truckyId" | "steamId" | "truckersmpId")[];
}

/**
 * Mencari kecocokan pelamar / user di arsip `pastmembers` berdasarkan
 * discordId, truckyId, steamId, atau truckersmpId.
 */
export async function findPastMemberMatches(params: {
  discordId?: string | null;
  truckyId?: string | null;
  steamId?: string | null;
  truckersmpId?: string | null;
  dbOverride?: Db;
}): Promise<PastMemberMatchResult[]> {
  const discordId = cleanId(params.discordId);
  const truckyId = cleanId(params.truckyId);
  const steamId = cleanId(params.steamId);
  const truckersmpId = cleanId(params.truckersmpId);

  const orClauses: Record<string, any>[] = [];
  if (discordId) {
    orClauses.push({ discordId }, { previousDiscordIds: discordId });
  }
  if (truckyId) orClauses.push({ truckyId });
  if (steamId) orClauses.push({ steamId });
  if (truckersmpId) orClauses.push({ truckersmpId });

  if (orClauses.length === 0) return [];

  const db = params.dbOverride || (await clientPromise).db();
  await ensurePastMemberIndexes(db);

  const docs = await db
    .collection("pastmembers")
    .find({ $or: orClauses })
    .sort({ lastLeftAt: -1 })
    .limit(10)
    .toArray();

  return docs.map((doc) => {
    const matchedBy: ("discordId" | "truckyId" | "steamId" | "truckersmpId")[] = [];
    if (
      discordId &&
      (doc.discordId === discordId ||
        (Array.isArray(doc.previousDiscordIds) &&
          doc.previousDiscordIds.includes(discordId)))
    ) {
      matchedBy.push("discordId");
    }
    if (truckyId && doc.truckyId === truckyId) matchedBy.push("truckyId");
    if (steamId && doc.steamId === steamId) matchedBy.push("steamId");
    if (truckersmpId && doc.truckersmpId === truckersmpId) {
      matchedBy.push("truckersmpId");
    }
    return {
      record: {
        ...doc,
        _id: String(doc._id),
      },
      matchedBy,
    };
  });
}
