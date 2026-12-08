export const STORING_STATUS_LABELS: Record<string, string> = {
  open_for_storing: "Menunggu Kru",
  storing_claimed: "Diambil Kru",
  storing_in_transit: "Dalam Perjalanan",
  ready_to_service: "Kru Tiba, Siap Servis",
  in_service: "Sedang Diservis",
  completed: "Selesai",
  cancelled: "Dibatalkan",
  rejected: "Ditolak",
};

export const PART_LABELS_ID: Record<string, string> = {
  engine: "Mesin",
  tires: "Ban",
  transmission: "Transmisi",
  brakes: "Rem",
};

export interface ServiceProgressInfo {
  percent: number;
  startMs: number | null;
  endMs: number | null;
  remainingMs: number;
  overdueMs: number;
  isOverdue: boolean;
  isMissingSchedule: boolean;
  statusText: string;
}

export function formatDurationHuman(ms: number): string {
  const absMin = Math.max(1, Math.floor(Math.abs(ms) / 60000));
  const days = Math.floor(absMin / (60 * 24));
  const hours = Math.floor((absMin % (60 * 24)) / 60);
  const mins = absMin % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days} hari`);
  if (hours > 0) parts.push(`${hours} jam`);
  if (mins > 0 && days === 0) parts.push(`${mins} mnt`);
  return parts.join(" ") || "kurang dari 1 mnt";
}

export function computeServiceProgress(
  startInput?: string | Date | null,
  endInput?: string | Date | null,
  nowMs: number = Date.now()
): ServiceProgressInfo {
  const startDt = startInput ? new Date(startInput) : null;
  const endDt = endInput ? new Date(endInput) : null;
  const startMs = startDt && !Number.isNaN(startDt.getTime()) ? startDt.getTime() : null;
  const endMs = endDt && !Number.isNaN(endDt.getTime()) ? endDt.getTime() : null;

  if (!startMs || !endMs || endMs <= startMs) {
    return {
      percent: 0,
      startMs,
      endMs,
      remainingMs: 0,
      overdueMs: 0,
      isOverdue: false,
      isMissingSchedule: true,
      statusText: "Jadwal servis tidak terbaca",
    };
  }

  const totalMs = endMs - startMs;
  const elapsedMs = nowMs - startMs;
  const remainingMs = endMs - nowMs;

  if (remainingMs <= 0) {
    const overdueMs = Math.abs(remainingMs);
    return {
      percent: 100,
      startMs,
      endMs,
      remainingMs: 0,
      overdueMs,
      isOverdue: true,
      isMissingSchedule: false,
      statusText: `Melewati jadwal ${formatDurationHuman(overdueMs)}`,
    };
  }

  const percent = Math.max(0, Math.min(99, Math.round((elapsedMs / totalMs) * 100)));
  return {
    percent,
    startMs,
    endMs,
    remainingMs,
    overdueMs: 0,
    isOverdue: false,
    isMissingSchedule: false,
    statusText: `Sisa ${formatDurationHuman(remainingMs)}`,
  };
}

export function getOrderServicePartTags(order: any): Array<{
  key: string;
  label: string;
  isReplace: boolean;
}> {
  const keys = ["engine", "tires", "transmission", "brakes"] as const;
  const components = order?.components || {};
  const replaceMap = order?.replaceComponents || {};
  const hasExplicitReplace = keys.some((k) => Boolean(replaceMap[k]));
  const fallbackReplace = order?.type === "replace";

  return keys
    .filter((k) => Boolean(components[k]))
    .map((k) => ({
      key: k,
      label: PART_LABELS_ID[k],
      isReplace: hasExplicitReplace ? Boolean(replaceMap[k]) : fallbackReplace,
    }));
}
