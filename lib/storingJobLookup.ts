import type { Db } from "mongodb";
import { normalizeGameIdDigit } from "@/lib/storingDistance";

export type NormalizedStoringJobStatus = "in_progress" | "completed" | "canceled";

export interface ResolvedStoringJob {
  jobId: string;
  source: "jobhistories";
  tracker: "Nismara" | "Trucky";
  driverDiscordId: string | null;
  driverTruckyId: string | null;
  driverName: string | null;
  gameId: "1" | "2";
  status: NormalizedStoringJobStatus;
  rawStatus: string;
  sourceCityName: string;
  sourceCityId: string | null;
  destinationCityName: string;
  destinationCityId: string | null;
  plannedDistanceKm: number;
  drivenDistanceKm: number;
  startedAt: Date | null;
  completedAt: Date | null;
  realDrivingSeconds: number;
  statsType: string | null;
}

export function isValidStoringJobId(rawJobId: string): boolean {
  return /^[a-zA-Z0-9_-]{1,32}$/.test(rawJobId);
}

function normalizeLocalJobStatus(localJob: any): {
  status: NormalizedStoringJobStatus;
  rawStatus: string;
} {
  const js = String(localJob?.jobStatus || "").trim().toUpperCase();
  if (js === "COMPLETED") return { status: "completed", rawStatus: "COMPLETED" };
  if (js === "CANCELED" || js === "CANCELLED" || js === "TIMEOUT") {
    return { status: "canceled", rawStatus: js };
  }
  if (js === "ONGOING" || js === "IN_PROGRESS") {
    return { status: "in_progress", rawStatus: js };
  }

  // Fallback untuk dokumen lama yang belum memiliki field jobStatus
  const st = String(localJob?.status || "").trim().toLowerCase();
  if (st === "completed") return { status: "completed", rawStatus: "completed" };
  if (st === "failed" || st === "canceled" || st === "cancelled") {
    return { status: "canceled", rawStatus: st };
  }
  return { status: "in_progress", rawStatus: st || "ongoing" };
}

/**
 * Lookup Job Storing 100% dari koleksi MongoDB `jobhistories`
 * (mendukung penuh job dari Nismara Companion maupun Trucky tanpa memanggil API eksternal).
 */
export async function resolveStoringJob(
  db: Db,
  rawJobId: string
): Promise<ResolvedStoringJob | null> {
  const cleanId = String(rawJobId || "").trim().replace(/^#/, "");
  if (!cleanId) return null;

  const isAllDigits = /^\d+$/.test(cleanId);
  const asNum = isAllDigits ? Number(cleanId) : NaN;

  const filter = Number.isFinite(asNum)
    ? { $or: [{ jobId: cleanId }, { jobId: asNum }] }
    : { jobId: cleanId };

  const localJob = await db
    .collection("jobhistories")
    .findOne(filter, { projection: { routePath: 0, stops: 0 } });

  if (!localJob) return null;

  const jobIdStr = String(localJob.jobId);
  const idNum = /^\d+$/.test(jobIdStr) ? Number(jobIdStr) : NaN;
  const isNismaraTracker =
    localJob.tracker === "Nismara" ||
    (Number.isFinite(idNum) && idNum < 1_000_000) ||
    !/^\d+$/.test(jobIdStr);

  const { status, rawStatus } = normalizeLocalJobStatus(localJob);
  const startedRaw = localJob.startedAt || localJob.createdAt || null;
  const completedRaw = localJob.completedAt || null;

  return {
    jobId: jobIdStr,
    source: "jobhistories",
    tracker: isNismaraTracker ? "Nismara" : "Trucky",
    driverDiscordId: localJob.driverId ? String(localJob.driverId) : null,
    driverTruckyId: localJob.truckyId ? String(localJob.truckyId) : null,
    driverName: null,
    gameId: normalizeGameIdDigit(localJob.gameId ?? localJob.game),
    status,
    rawStatus,
    sourceCityName: String(localJob.sourceCity || "").trim(),
    sourceCityId: null,
    destinationCityName: String(localJob.destinationCity || "").trim(),
    destinationCityId: null,
    plannedDistanceKm: Math.round(Number(localJob.plannedDistanceKm || 0)),
    drivenDistanceKm: Math.round(
      Number(localJob.distanceKm ?? localJob.plannedDistanceKm ?? 0)
    ),
    startedAt: startedRaw ? new Date(startedRaw) : null,
    completedAt: completedRaw ? new Date(completedRaw) : null,
    realDrivingSeconds: Math.max(0, Math.round(Number(localJob.durationSeconds || 0))),
    statsType: localJob.statsType ? String(localJob.statsType).trim().toLowerCase() : null,
  };
}
