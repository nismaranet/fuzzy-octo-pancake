export type StoringTimedEventPricingMode = "multiplier" | "custom";

export interface StoringTimedEvent {
  id: string;
  title: string;
  description?: string;
  enabled: boolean;
  startsAt: string; // ISO timestamp (parsed from WIB)
  endsAt: string; // ISO timestamp (parsed from WIB)
  priority: number; // Higher priority wins on overlapping events of same override type
  // Billing / Subsidy override
  overrideBilling: boolean;
  billingMode?: "driver_pays" | "company_subsidized" | "split";
  driverSharePercent?: number; // 0..100 (company subsidy = 100 - driverSharePercent)
  // Pricing / Cap override
  overridePricing: boolean;
  pricingMode?: StoringTimedEventPricingMode;
  priceMultiplier?: number; // e.g. 1.25 (+25%), 1.5 (+50%), 0.8 (-20%)
  maintenanceBaseFee?: number | null;
  maintenanceRatePerKm?: number | null;
  maintenanceMaxFee?: number | null;
  towingBaseFee?: number | null;
  towingRatePerKm?: number | null;
  towingMaxFee?: number | null;
  // Audit metadata
  createdByDiscordId: string;
  createdByName: string;
  updatedByDiscordId?: string;
  updatedByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoringActiveEventSummary {
  id: string;
  title: string;
  description?: string;
  startsAt: string;
  endsAt: string;
  overrideBilling: boolean;
  overridePricing: boolean;
  billingMode?: "driver_pays" | "company_subsidized" | "split";
  driverSharePercent?: number;
  pricingMode?: StoringTimedEventPricingMode;
  priceMultiplier?: number;
}

export interface StoringPricingLike {
  maintenanceBaseFee: number;
  maintenanceRatePerKm: number;
  maintenanceMaxFee: number;
  towingBaseFee: number;
  towingRatePerKm: number;
  towingMaxFee: number;
}

export interface StoringPricingBoundsLike {
  maintenanceBaseMin: number;
  maintenanceBaseMax: number;
  maintenanceRateMin: number;
  maintenanceRateMax: number;
  towingBaseMin: number;
  towingBaseMax: number;
  towingRateMin: number;
  towingRateMax: number;
  maxFeeCapLimit: number;
}

export interface StoringConfigForResolution {
  billingMode: "driver_pays" | "company_subsidized" | "split";
  driverSharePercent: number;
  pricing: StoringPricingLike;
  pricingBounds: StoringPricingBoundsLike;
  timedEvents?: StoringTimedEvent[];
}

export interface EffectiveStoringPolicy {
  billingMode: "driver_pays" | "company_subsidized" | "split";
  driverSharePercent: number;
  pricing: StoringPricingLike;
  activeBillingEvent: StoringActiveEventSummary | null;
  activePricingEvent: StoringActiveEventSummary | null;
  activeEvents: StoringActiveEventSummary[];
}

export function getTimedEventStatus(
  ev: Pick<StoringTimedEvent, "enabled" | "startsAt" | "endsAt">,
  nowMs = Date.now()
): "disabled" | "upcoming" | "active" | "ended" {
  if (!ev.enabled) return "disabled";
  const startMs = new Date(ev.startsAt).getTime();
  const endMs = new Date(ev.endsAt).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return "disabled";
  if (nowMs < startMs) return "upcoming";
  if (nowMs > endMs) return "ended";
  return "active";
}

function toSummary(ev: StoringTimedEvent): StoringActiveEventSummary {
  return {
    id: ev.id,
    title: ev.title,
    description: ev.description || undefined,
    startsAt: ev.startsAt,
    endsAt: ev.endsAt,
    overrideBilling: Boolean(ev.overrideBilling),
    overridePricing: Boolean(ev.overridePricing),
    billingMode: ev.overrideBilling ? ev.billingMode : undefined,
    driverSharePercent: ev.overrideBilling ? ev.driverSharePercent : undefined,
    pricingMode: ev.overridePricing ? ev.pricingMode : undefined,
    priceMultiplier: ev.overridePricing ? ev.priceMultiplier : undefined,
  };
}

/**
 * Menghitung tarif & mode pembiayaan efektif Storing Unit pada waktu tertentu (`now`),
 * dengan menimpa nilai default berdasarkan Timed Event yang sedang aktif.
 *
 * - Event yang mengatur tarif (`overridePricing`) dan event yang mengatur subsidi (`overrideBilling`)
 *   bisa berjalan bersamaan (overlap) secara independen.
 * - Jika ada lebih dari satu event aktif dengan tipe override yang sama, priority tertinggi menang.
 */
export function resolveEffectiveStoringConfig(
  config: StoringConfigForResolution,
  now: Date = new Date()
): EffectiveStoringPolicy {
  const nowMs = now.getTime();
  const events = Array.isArray(config.timedEvents) ? config.timedEvents : [];

  const active = events
    .filter((ev) => getTimedEventStatus(ev, nowMs) === "active")
    .sort((a, b) => {
      const pDiff = Number(b.priority || 0) - Number(a.priority || 0);
      if (pDiff !== 0) return pDiff;
      return (
        new Date(b.updatedAt || b.createdAt || 0).getTime() -
        new Date(a.updatedAt || a.createdAt || 0).getTime()
      );
    });

  let billingMode = config.billingMode;
  let driverSharePercent = config.driverSharePercent;
  let activeBillingEvent: StoringActiveEventSummary | null = null;

  const billingWinner = active.find((ev) => ev.overrideBilling && ev.billingMode);
  if (billingWinner && billingWinner.billingMode) {
    billingMode = billingWinner.billingMode;
    if (billingMode === "split") {
      driverSharePercent = Math.max(
        0,
        Math.min(100, Math.round(Number(billingWinner.driverSharePercent ?? 50)))
      );
    } else if (billingMode === "company_subsidized") {
      driverSharePercent = 0;
    } else {
      driverSharePercent = 100;
    }
    activeBillingEvent = toSummary(billingWinner);
  }

  let pricing: StoringPricingLike = { ...config.pricing };
  let activePricingEvent: StoringActiveEventSummary | null = null;

  const pricingWinner = active.find((ev) => ev.overridePricing);
  if (pricingWinner) {
    const capLimit = Number(config.pricingBounds?.maxFeeCapLimit || 25000);
    if (pricingWinner.pricingMode === "multiplier") {
      const mult = Math.max(
        0.25,
        Math.min(3.0, Number(pricingWinner.priceMultiplier ?? 1))
      );
      const calcCap = (customCap: number | null | undefined, baseCap: number) => {
        if (customCap !== null && customCap !== undefined && Number.isFinite(Number(customCap))) {
          const clean = Math.max(0, Math.round(Number(customCap)));
          return capLimit > 0 ? Math.min(clean, capLimit) : clean;
        }
        if (baseCap <= 0) return 0;
        const scaled = Math.round(baseCap * mult);
        return capLimit > 0 ? Math.min(scaled, capLimit) : scaled;
      };

      pricing = {
        maintenanceBaseFee: Math.max(0, Math.round(config.pricing.maintenanceBaseFee * mult)),
        maintenanceRatePerKm: Math.max(
          0,
          Number((config.pricing.maintenanceRatePerKm * mult).toFixed(2))
        ),
        maintenanceMaxFee: calcCap(pricingWinner.maintenanceMaxFee, config.pricing.maintenanceMaxFee),
        towingBaseFee: Math.max(0, Math.round(config.pricing.towingBaseFee * mult)),
        towingRatePerKm: Math.max(
          0,
          Number((config.pricing.towingRatePerKm * mult).toFixed(2))
        ),
        towingMaxFee: calcCap(pricingWinner.towingMaxFee, config.pricing.towingMaxFee),
      };
    } else {
      const pickInt = (v: number | null | undefined, fb: number) =>
        v !== null && v !== undefined && Number.isFinite(Number(v))
          ? Math.max(0, Math.round(Number(v)))
          : fb;
      const pickFloat = (v: number | null | undefined, fb: number) =>
        v !== null && v !== undefined && Number.isFinite(Number(v))
          ? Math.max(0, Number(Number(v).toFixed(2)))
          : fb;

      pricing = {
        maintenanceBaseFee: pickInt(pricingWinner.maintenanceBaseFee, config.pricing.maintenanceBaseFee),
        maintenanceRatePerKm: pickFloat(
          pricingWinner.maintenanceRatePerKm,
          config.pricing.maintenanceRatePerKm
        ),
        maintenanceMaxFee: pickInt(pricingWinner.maintenanceMaxFee, config.pricing.maintenanceMaxFee),
        towingBaseFee: pickInt(pricingWinner.towingBaseFee, config.pricing.towingBaseFee),
        towingRatePerKm: pickFloat(pricingWinner.towingRatePerKm, config.pricing.towingRatePerKm),
        towingMaxFee: pickInt(pricingWinner.towingMaxFee, config.pricing.towingMaxFee),
      };
    }
    activePricingEvent = toSummary(pricingWinner);
  }

  // Deduplicate effective active events
  const activeEventsMap = new Map<string, StoringActiveEventSummary>();
  if (activeBillingEvent) activeEventsMap.set(activeBillingEvent.id, activeBillingEvent);
  if (activePricingEvent) activeEventsMap.set(activePricingEvent.id, activePricingEvent);

  return {
    billingMode,
    driverSharePercent,
    pricing,
    activeBillingEvent,
    activePricingEvent,
    activeEvents: Array.from(activeEventsMap.values()),
  };
}
