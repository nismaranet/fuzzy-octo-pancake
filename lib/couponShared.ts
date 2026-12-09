export type CouponType = "NC" | "PENALTY_TICKET" | "VOUCHER" | "REWARD_POOL";

export type CouponVoucherCategory =
  | "NC_BOOSTER"
  | "FLEET_BUY"
  | "FLEET_MAINTENANCE"
  | "STORING_DELIVERY"
  | "MARKET_MOD"
  | "GARAGE_RENT"
  | "GARAGE_UPGRADE";

export type CouponQuestType =
  | "TOTAL_JOBS"
  | "TOTAL_KM"
  | "LONG_HAUL"
  | "HEAVY_CARGO"
  | "PERFECT_DELIVERY"
  | "TRUCKERSMP_JOB"
  | "HAULMP_JOB"
  | "COACH_JOBS";

export interface CouponQuestConfig {
  questId: string;
  title: string;
  description?: string;
  type: CouponQuestType;
  target: number;
  minDistanceKm?: number;
  minCargoMass?: number;
}

export interface CouponMaxDiscountOption {
  value: number; // 0 = Tanpa Batas (Unlimited)
  weight: number;
}

export interface CouponVoucherConfig {
  category: CouponVoucherCategory;
  title?: string;
  description?: string;
  discountType: "percentage" | "fixed";
  minValue: number;
  maxValue: number;
  valueStep?: number;
  minDurationHours?: number;
  maxDurationHours?: number;
  maxDiscountOptions?: CouponMaxDiscountOption[];
  expiresInDays: number;
}

export interface CouponRewardPoolItem {
  id: string;
  label?: string;
  weight: number;
  rewardType: "NC" | "FUEL" | "PENALTY_TICKET" | "VOUCHER";
  minAmount?: number;
  maxAmount?: number;
  voucher?: CouponVoucherConfig;
}

export interface CouponQuestProgressItem {
  questId: string;
  title: string;
  description: string;
  type: CouponQuestType;
  current: number;
  target: number;
  completed: boolean;
  unitLabel: string;
}

export interface CouponQuestEvaluation {
  enabled: boolean;
  allCompleted: boolean;
  items: CouponQuestProgressItem[];
}

export const COUPON_TYPE_LABELS: Record<CouponType, string> = {
  NC: "Nismara Coin (NC)",
  PENALTY_TICKET: "Tiket Safebox (Hapus Penalti)",
  VOUCHER: "Voucher Acak",
  REWARD_POOL: "Multi-Hadiah (Loot Pool)",
};

export const VOUCHER_CATEGORY_LABELS: Record<CouponVoucherCategory, string> = {
  NC_BOOSTER: "Booster NC",
  FLEET_BUY: "Diskon Beli Fleet",
  FLEET_MAINTENANCE: "Diskon Servis Armada",
  STORING_DELIVERY: "Diskon Ongkir Storing Unit",
  MARKET_MOD: "Diskon Mod Market",
  GARAGE_RENT: "Diskon Sewa Garasi",
  GARAGE_UPGRADE: "Diskon Upgrade Garasi",
};

export const COUPON_QUEST_TYPE_LABELS: Record<CouponQuestType, string> = {
  TOTAL_JOBS: "Total Pengiriman Selesai",
  TOTAL_KM: "Total Jarak Tempuh (km)",
  LONG_HAUL: "Pengiriman Jarak Jauh",
  HEAVY_CARGO: "Pengiriman Muatan Berat",
  PERFECT_DELIVERY: "Pengiriman 0% Kerusakan",
  TRUCKERSMP_JOB: "Pengiriman di TruckersMP",
  HAULMP_JOB: "Pengiriman di HaulMP",
  COACH_JOBS: "Perjalanan Bus Coaches",
};

export function getQuestUnitLabel(type: CouponQuestType): string {
  if (type === "TOTAL_KM") return "km";
  if (type === "COACH_JOBS") return "trip bus";
  return "job";
}

export function describeQuestRequirement(quest: CouponQuestConfig): string {
  if (quest.description?.trim()) return quest.description.trim();
  const target = Number(quest.target || 1).toLocaleString("id-ID");
  switch (quest.type) {
    case "TOTAL_JOBS":
      return `Selesaikan minimal ${target} pengiriman selama periode kupon.`;
    case "TOTAL_KM":
      return `Tempuh total jarak minimal ${target} km selama periode kupon.`;
    case "LONG_HAUL":
      return `Selesaikan ${target} pengiriman dengan jarak minimal ${(quest.minDistanceKm || 500).toLocaleString("id-ID")} km per trip.`;
    case "HEAVY_CARGO":
      return `Selesaikan ${target} pengiriman muatan berat minimal ${quest.minCargoMass || 20} ton.`;
    case "PERFECT_DELIVERY":
      return `Selesaikan ${target} pengiriman dengan 0% kerusakan kendaraan dan kargo.`;
    case "TRUCKERSMP_JOB":
      return `Selesaikan ${target} pengiriman di server TruckersMP.`;
    case "HAULMP_JOB":
      return `Selesaikan ${target} pengiriman di server HaulMP.`;
    case "COACH_JOBS":
      return `Selesaikan ${target} perjalanan bus di divisi Coaches.`;
  }
}

export function formatVoucherConfigSummary(v?: CouponVoucherConfig | null): string {
  if (!v) return "Voucher Hadiah";
  const catLabel = VOUCHER_CATEGORY_LABELS[v.category] || v.category;
  const minVal = Number(v.minValue || 0);
  const maxVal = Number(v.maxValue || minVal);
  const valuePart =
    v.discountType === "fixed"
      ? minVal === maxVal
        ? `${minVal.toLocaleString("id-ID")} NC`
        : `${minVal.toLocaleString("id-ID")}-${maxVal.toLocaleString("id-ID")} NC`
      : minVal === maxVal
        ? `${minVal}%`
        : `${minVal}%-${maxVal}%`;

  const extras: string[] = [];
  if (v.category === "NC_BOOSTER") {
    const minH = Number(v.minDurationHours || 1);
    const maxH = Number(v.maxDurationHours || minH);
    extras.push(minH === maxH ? `${minH} jam` : `${minH}-${maxH} jam`);
  }

  const maxOpts = Array.isArray(v.maxDiscountOptions)
    ? v.maxDiscountOptions.filter((o) => Number(o.weight) > 0)
    : [];
  if (v.discountType === "percentage" && v.category !== "NC_BOOSTER" && maxOpts.length > 0) {
    const labels = maxOpts.map((o) =>
      Number(o.value) <= 0
        ? "Tanpa Batas"
        : `Maks. ${Number(o.value).toLocaleString("id-ID")} NC`
    );
    extras.push(labels.length === 1 ? labels[0] : `Acak: ${labels.join(" / ")}`);
  }

  return `${catLabel} ${valuePart}${extras.length > 0 ? ` (${extras.join(", ")})` : ""}`;
}

export function formatPoolItemSummary(item: CouponRewardPoolItem): string {
  if (item.label?.trim()) return item.label.trim();
  const min = Number(item.minAmount || 0);
  const max = Number(item.maxAmount || min);
  if (item.rewardType === "NC") {
    return min === max
      ? `${min.toLocaleString("id-ID")} NC`
      : `${min.toLocaleString("id-ID")} - ${max.toLocaleString("id-ID")} NC`;
  }
  if (item.rewardType === "FUEL") {
    return min === max
      ? `${Math.floor(min).toLocaleString("id-ID")} L BBM`
      : `${Math.floor(min).toLocaleString("id-ID")} - ${Math.floor(max).toLocaleString("id-ID")} L BBM`;
  }
  if (item.rewardType === "PENALTY_TICKET") {
    return min === max
      ? `${min} Tiket Safebox`
      : `${min} - ${max} Tiket Safebox`;
  }
  return formatVoucherConfigSummary(item.voucher);
}

export type CouponEffectiveStatus = "active" | "scheduled" | "history";

export function getCouponEffectiveStatus(
  coupon: {
    isActive?: boolean | null;
    isScheduled?: boolean | null;
    startDate?: string | Date | null;
    endDate?: string | Date | null;
    [key: string]: unknown;
  },
  now: Date = new Date()
): CouponEffectiveStatus {
  const nowMs = now.getTime();
  const startMs = coupon.startDate ? new Date(coupon.startDate).getTime() : 0;
  const endMs = coupon.endDate ? new Date(coupon.endDate).getTime() : 0;

  if (endMs > 0 && nowMs >= endMs) {
    return "history";
  }

  if (coupon.isScheduled) {
    if (startMs > 0 && nowMs < startMs) {
      return "scheduled";
    }
    return "active";
  }

  if (coupon.isActive === true) {
    return "active";
  }

  return "history";
}

export function buildBaseCouponSlug(
  nameCoupon?: string | null,
  fallbackCode?: string | null
): string {
  const raw = String(nameCoupon || "").trim() || String(fallbackCode || "").trim() || "kupon";
  const cleaned = raw
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/--+/g, "-");

  if (cleaned) return cleaned;

  const fallback = String(fallbackCode || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return fallback || `kupon-${Date.now()}`;
}

export function getCouponRewardSummary(coupon: any): string {
  const type = (coupon?.type || "NC") as CouponType;
  if (type === "NC") {
    const min = Number(coupon?.minAmount || 0);
    const max = Number(coupon?.maxAmount || min);
    return min === max
      ? `${min.toLocaleString("id-ID")} NC`
      : `${min.toLocaleString("id-ID")} - ${max.toLocaleString("id-ID")} NC`;
  }
  if (type === "PENALTY_TICKET") {
    const min = Number(coupon?.minAmount || 1);
    const max = Number(coupon?.maxAmount || min);
    return min === max ? `${min} Tiket Safebox` : `${min} - ${max} Tiket Safebox`;
  }
  if (type === "VOUCHER") {
    return formatVoucherConfigSummary(coupon?.voucherConfig);
  }
  const pool: CouponRewardPoolItem[] = Array.isArray(coupon?.rewardPool)
    ? coupon.rewardPool
    : [];
  if (pool.length === 0) return "Hadiah Acak";
  return `${pool.length} Jenis Hadiah Acak`;
}
