import crypto from "crypto";
import type { Db } from "mongodb";
import {
  type CouponQuestConfig,
  type CouponQuestEvaluation,
  type CouponRewardPoolItem,
  type CouponType,
  type CouponVoucherConfig,
  VOUCHER_CATEGORY_LABELS,
  describeQuestRequirement,
  getQuestUnitLabel,
} from "@/lib/couponShared";

export interface RolledCouponReward {
  kind: "NC" | "FUEL" | "PENALTY_TICKET" | "VOUCHER";
  amount: number;
  label: string;
  detail: string;
  destinationHref: string;
  destinationLabel: string;
  voucher?: {
    title: string;
    description: string;
    category: CouponVoucherConfig["category"];
    discountType: "percentage" | "fixed";
    discountValue: number;
    maxDiscount: number;
    durationHours: number;
    expiresInDays: number;
  };
}

function randomIntInclusive(min: number, max: number): number {
  const lo = Math.floor(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  if (lo === hi) return lo;
  return crypto.randomInt(lo, hi + 1);
}

function rollSteppedValue(min: number, max: number, step = 1): number {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  const safeStep = Math.max(1, Math.floor(step || 1));
  if (lo === hi) return lo;
  const stepsCount = Math.floor((hi - lo) / safeStep);
  if (stepsCount <= 0) return randomIntInclusive(lo, hi);
  return lo + crypto.randomInt(0, stepsCount + 1) * safeStep;
}

function pickWeighted<T extends { weight: number }>(items: T[]): T {
  const valid = items.filter((item) => Number(item.weight) > 0);
  if (valid.length === 0) return items[0];

  // Skala integer x100 agar mendukung bobot desimal (misal 2.5)
  const scaled = valid.map((item) => Math.max(1, Math.round(Number(item.weight) * 100)));
  const total = scaled.reduce((sum, w) => sum + w, 0);
  let cursor = crypto.randomInt(0, total);
  for (let i = 0; i < valid.length; i++) {
    if (cursor < scaled[i]) return valid[i];
    cursor -= scaled[i];
  }
  return valid[valid.length - 1];
}

function rollVoucherReward(
  voucherCfg: CouponVoucherConfig,
  couponName: string
): RolledCouponReward {
  const cat = voucherCfg.category || "NC_BOOSTER";
  const catLabel = VOUCHER_CATEGORY_LABELS[cat] || cat;
  const discountType = voucherCfg.discountType === "fixed" ? "fixed" : "percentage";
  const defaultStep = discountType === "percentage" ? 5 : 1000;
  const discountValue = rollSteppedValue(
    Number(voucherCfg.minValue || 10),
    Number(voucherCfg.maxValue ?? voucherCfg.minValue ?? 10),
    Number(voucherCfg.valueStep || defaultStep)
  );

  let durationHours = 0;
  if (cat === "NC_BOOSTER") {
    const minH = Math.max(1, Number(voucherCfg.minDurationHours || 1));
    const maxH = Math.max(minH, Number(voucherCfg.maxDurationHours || minH));
    durationHours = randomIntInclusive(minH, maxH);
  }

  let maxDiscount = 0;
  const maxOpts = Array.isArray(voucherCfg.maxDiscountOptions)
    ? voucherCfg.maxDiscountOptions.filter((o) => Number(o.weight) > 0)
    : [];
  if (discountType === "percentage" && cat !== "NC_BOOSTER" && maxOpts.length > 0) {
    const pickedOpt = pickWeighted(maxOpts);
    maxDiscount = Math.max(0, Math.floor(Number(pickedOpt.value || 0)));
  }

  const expiresInDays = Math.max(1, Math.floor(Number(voucherCfg.expiresInDays || 30)));
  const valueLabel =
    discountType === "fixed"
      ? `${discountValue.toLocaleString("id-ID")} NC`
      : cat === "NC_BOOSTER"
        ? `+${discountValue}%`
        : `${discountValue}%`;

  const suffixParts: string[] = [];
  if (cat === "NC_BOOSTER" && durationHours > 0) {
    suffixParts.push(`${durationHours} Jam`);
  }
  if (discountType === "percentage" && cat !== "NC_BOOSTER") {
    if (maxDiscount > 0) {
      suffixParts.push(`Maks. ${maxDiscount.toLocaleString("id-ID")} NC`);
    } else if (maxOpts.length > 0) {
      suffixParts.push("Tanpa Batas");
    }
  }

  const suffixText = suffixParts.length > 0 ? ` (${suffixParts.join(", ")})` : "";
  const generatedTitle = voucherCfg.title?.trim()
    ? `${voucherCfg.title.trim()} ${valueLabel}${suffixText}`
    : `Voucher ${catLabel} ${valueLabel}${suffixText}`;

  const detail =
    voucherCfg.description?.trim() ||
    (cat === "NC_BOOSTER"
      ? `Aktifkan dari menu My Vouchers untuk tambahan +${discountValue}% pendapatan NC selama ${durationHours} jam. Masa berlaku ${expiresInDays} hari.`
      : maxDiscount > 0
        ? `Voucher ${catLabel} sebesar ${valueLabel} dengan batas maksimal potongan ${maxDiscount.toLocaleString("id-ID")} NC. Masa berlaku ${expiresInDays} hari.`
        : `Voucher ${catLabel} sebesar ${valueLabel}${discountType === "percentage" ? " tanpa batas maksimal potongan" : ""}. Masa berlaku ${expiresInDays} hari.`);

  return {
    kind: "VOUCHER",
    amount: discountValue,
    label: generatedTitle,
    detail,
    destinationHref: "/dashboard/vouchers",
    destinationLabel: "Buka My Vouchers",
    voucher: {
      title: `${couponName}: ${catLabel} ${valueLabel}${suffixText}`,
      description: detail,
      category: cat,
      discountType,
      discountValue,
      maxDiscount,
      durationHours,
      expiresInDays,
    },
  };
}

function rollNumericReward(
  kind: "NC" | "FUEL" | "PENALTY_TICKET",
  minAmount: number,
  maxAmount: number
): RolledCouponReward {
  const lo = Math.max(0, Number(minAmount || 0));
  const hi = Math.max(lo, Number(maxAmount || lo));

  if (kind === "NC") {
    let amount = randomIntInclusive(lo, hi);
    if (hi - lo >= 1000 && lo % 1000 === 0 && hi % 1000 === 0) {
      amount = rollSteppedValue(lo, hi, 1000);
    } else if (hi - lo >= 500 && lo % 500 === 0 && hi % 500 === 0) {
      amount = rollSteppedValue(lo, hi, 500);
    }
    return {
      kind: "NC",
      amount,
      label: `${amount.toLocaleString("id-ID", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })} NC`,
      detail: "Saldo Nismara Coin langsung masuk ke dompet akunmu.",
      destinationHref: "/dashboard/currency",
      destinationLabel: "Lihat Dompet NC",
    };
  }

  if (kind === "FUEL") {
    const step = hi - lo >= 50 && lo % 50 === 0 && hi % 50 === 0 ? 50 : 10;
    const amount = hi === lo ? Math.floor(lo) : rollSteppedValue(lo, hi, step);
    return {
      kind: "FUEL",
      amount,
      label: `${Math.floor(amount).toLocaleString("id-ID")} L Bahan Bakar`,
      detail: "Stok solar tambahan langsung masuk ke tangki garasimu.",
      destinationHref: "/dashboard/garage",
      destinationLabel: "Lihat Garasi",
    };
  }

  const amount = Math.max(1, randomIntInclusive(Math.max(1, lo), Math.max(1, hi)));
  return {
    kind: "PENALTY_TICKET",
    amount,
    label: `${amount} Tiket Safebox`,
    detail: "Tiket penghapus penalti langsung ditambahkan ke Safebox garasimu.",
    destinationHref: "/dashboard/garage",
    destinationLabel: "Lihat Safebox Garasi",
  };
}

export function rollCouponReward(coupon: any): RolledCouponReward {
  const type = (coupon?.type || "NC") as CouponType;
  const couponName = String(coupon?.nameCoupon || "Kupon Event");

  if (type === "NC") {
    return rollNumericReward("NC", Number(coupon.minAmount || 0), Number(coupon.maxAmount || 0));
  }

  if (type === "PENALTY_TICKET") {
    return rollNumericReward(
      "PENALTY_TICKET",
      Number(coupon.minAmount || 1),
      Number(coupon.maxAmount || 1)
    );
  }

  if (type === "VOUCHER") {
    const voucherCfg: CouponVoucherConfig = coupon.voucherConfig || {
      category: "NC_BOOSTER",
      discountType: "percentage",
      minValue: 10,
      maxValue: 30,
      valueStep: 5,
      minDurationHours: 2,
      maxDurationHours: 2,
      expiresInDays: 30,
    };
    return rollVoucherReward(voucherCfg, couponName);
  }

  // REWARD_POOL
  const pool: CouponRewardPoolItem[] = Array.isArray(coupon.rewardPool)
    ? coupon.rewardPool
    : [];
  if (pool.length === 0) {
    throw new Error("Pool hadiah kupon belum dikonfigurasi.");
  }

  const picked = pickWeighted(pool);
  if (picked.rewardType === "VOUCHER" && picked.voucher) {
    return rollVoucherReward(picked.voucher, couponName);
  }

  return rollNumericReward(
    picked.rewardType === "VOUCHER" ? "NC" : picked.rewardType,
    Number(picked.minAmount || 0),
    Number(picked.maxAmount ?? picked.minAmount ?? 0)
  );
}

/**
 * Mengevaluasi progres misi kupon seorang driver langsung dari `jobhistories`
 * selama periode kupon (`startDate` s/d `endDate`).
 */
export async function evaluateCouponQuests(
  db: Db,
  coupon: any,
  discordId: string
): Promise<CouponQuestEvaluation> {
  const quests: CouponQuestConfig[] = Array.isArray(coupon?.quests)
    ? coupon.quests
    : [];
  const enabled = Boolean(coupon?.enableQuests) && quests.length > 0;

  if (!enabled) {
    return { enabled: false, allCompleted: true, items: [] };
  }

  const startDt = coupon.startDate
    ? new Date(coupon.startDate)
    : coupon.createdAt
      ? new Date(coupon.createdAt)
      : new Date(0);
  const endDt = coupon.endDate ? new Date(coupon.endDate) : new Date();

  // Ambil hanya field ringan yang dibutuhkan misi (otomatis mengecualikan routePath & telemetri besar)
  const jobs = await db
    .collection("jobhistories")
    .find(
      {
        driverId: String(discordId),
        jobStatus: "COMPLETED",
        completedAt: { $gte: startDt, $lte: endDt },
      },
      {
        projection: {
          distanceKm: 1,
          cargoMass: 1,
          damage: 1,
          gameMode: 1,
          jobCategory: 1,
          completedAt: 1,
        },
      }
    )
    .toArray();

  const items = quests.map((q) => {
    let current = 0;

    switch (q.type) {
      case "TOTAL_JOBS":
        current = jobs.length;
        break;
      case "TOTAL_KM":
        current = Math.round(
          jobs.reduce((sum, j) => sum + Number(j.distanceKm || 0), 0)
        );
        break;
      case "LONG_HAUL": {
        const minKm = Number(q.minDistanceKm || 500);
        current = jobs.filter((j) => Number(j.distanceKm || 0) >= minKm).length;
        break;
      }
      case "HEAVY_CARGO": {
        const minMass = Number(q.minCargoMass || 20);
        current = jobs.filter((j) => Number(j.cargoMass || 0) >= minMass).length;
        break;
      }
      case "PERFECT_DELIVERY":
        current = jobs.filter(
          (j) =>
            Number(j.damage?.vehicle || 0) === 0 &&
            Number(j.damage?.trailer || 0) === 0 &&
            Number(j.damage?.cargo || 0) === 0
        ).length;
        break;
      case "TRUCKERSMP_JOB":
        current = jobs.filter((j) => {
          const gm = String(j.gameMode || "").toLowerCase().trim();
          return gm === "truckersmp" || gm === "tmp";
        }).length;
        break;
      case "HAULMP_JOB":
        current = jobs.filter(
          (j) => String(j.gameMode || "").toLowerCase().trim() === "haulmp"
        ).length;
        break;
      case "COACH_JOBS":
        current = jobs.filter((j) => j.jobCategory === "coach").length;
        break;
    }

    const target = Math.max(1, Number(q.target || 1));
    return {
      questId: q.questId,
      title: q.title,
      description: describeQuestRequirement(q),
      type: q.type,
      current,
      target,
      completed: current >= target,
      unitLabel: getQuestUnitLabel(q.type),
    };
  });

  return {
    enabled: true,
    allCompleted: items.every((i) => i.completed),
    items,
  };
}
