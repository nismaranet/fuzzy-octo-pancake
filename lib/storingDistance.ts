import type { Db } from "mongodb";
import {
  DEFAULT_STORING_HUBS,
  isStoringEnabledForGame,
  type StoringBillingMode,
  type StoringHubConfig,
  type StoringUnitConfig,
  type WebConfig,
} from "@/lib/webConfig";
import {
  resolveEffectiveStoringConfig,
  type StoringActiveEventSummary,
} from "@/lib/storingEventsShared";

export type StoringServiceMode =
  | "drop_in"
  | "storing_parts"
  | "storing_towing"
  | "legacy";

export type DistanceEstimateSource =
  | "drop_in"
  | "history_median"
  | "scs_coords"
  | "fallback";

export interface CityLookupMeta {
  cityName: string;
  cityInGameId: string;
  country: string | null;
  dlc: string | null;
  x: number | null;
  z: number | null;
}

export interface DistanceEstimateResult {
  distanceKm: number;
  source: DistanceEstimateSource;
  fromMeta: CityLookupMeta | null;
  toMeta: CityLookupMeta | null;
  sampleCount?: number;
}

export interface HubCandidateDistance {
  hub: StoringHubConfig;
  distanceKm: number;
  source: DistanceEstimateSource;
  isSameCity: boolean;
}

export interface StoringQuoteResult {
  storingEnabled: boolean;
  gameId: "1" | "2";
  serviceMode: StoringServiceMode;
  orderType: "maintenance" | "replace";
  fleetLocation: {
    cityName: string;
    cityInGameId: string;
    country: string | null;
    dlc: string | null;
    source: string;
  };
  selectedHub: StoringHubConfig | null;
  eligibleHubs: HubCandidateDistance[];
  dispatchFromCity: string | null;
  dispatchFromInGameId: string | null;
  dispatchFromCountry: string | null;
  dispatchFromDlc: string | null;
  dispatchToCity: string | null;
  dispatchToInGameId: string | null;
  dispatchToCountry: string | null;
  dispatchToDlc: string | null;
  estimatedDistanceKm: number;
  distanceSource: DistanceEstimateSource;
  estimatedEtaMinutes: number;
  billingMode: StoringBillingMode;
  driverSharePercent: number;
  storingTotalFee: number;
  driverStoringFee: number;
  companySubsidyFee: number;
  crewPayoutAmount: number;
  activeEvents: StoringActiveEventSummary[];
}

/**
 * Empirically calibrated from 250+ real Nismara Transport completed jobs:
 * - ETS2 (1:19 scale * highway tortuosity) -> 0.02456 km / SCS unit
 * - ATS  (1:20 scale * highway tortuosity) -> 0.02483 km / SCS unit
 */
export const SCS_DISTANCE_FACTOR: Record<"1" | "2", number> = {
  "1": 0.02456,
  "2": 0.02483,
};

export const FALLBACK_DISTANCE_KM = 500;

export function normalizeGameIdDigit(raw: unknown): "1" | "2" {
  const g = String(raw ?? "").trim().toLowerCase();
  if (g === "2" || g.includes("ats")) return "2";
  return "1";
}

export function normalizeCityKey(raw: string | null | undefined): string {
  return String(raw || "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function citiesMatch(
  cityNameA?: string | null,
  cityIdA?: string | null,
  cityNameB?: string | null,
  cityIdB?: string | null
): boolean {
  const idA = normalizeCityKey(cityIdA);
  const idB = normalizeCityKey(cityIdB);
  if (idA && idB && idA === idB) return true;

  const nameA = normalizeCityKey(cityNameA);
  const nameB = normalizeCityKey(cityNameB);
  if (nameA && nameB && nameA === nameB) return true;

  if (nameA && idB && nameA === idB) return true;
  if (idA && nameB && idA === nameB) return true;

  // Common alias: Hanover <-> Hannover
  const alias = (s: string) => (s === "hanover" ? "hannover" : s);
  if (nameA && nameB && alias(nameA) === alias(nameB)) return true;

  return false;
}

/**
 * Real-time ETA estimate in minutes for ETS2/ATS (~18 in-game km per real-time minute).
 */
export function estimateRealTimeEtaMinutes(distanceKm: number): number {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) return 0;
  return Math.max(10, Math.round(distanceKm / 18));
}

export async function lookupCityMeta(
  db: Db,
  gameId: "1" | "2",
  cityNameOrId: string
): Promise<CityLookupMeta | null> {
  const clean = String(cityNameOrId || "").trim();
  if (!clean) return null;

  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const aliasSearch =
    clean.toLowerCase() === "hanover" ? "Hannover" : clean;
  const escapedAlias = aliasSearch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const candidates = await db
    .collection("cities")
    .find({
      game: gameId,
      $or: [
        { real_name: { $regex: `^${escaped}$`, $options: "i" } },
        { real_name: { $regex: `^${escapedAlias}$`, $options: "i" } },
        { in_game_id: { $regex: `^${escaped}$`, $options: "i" } },
        { in_game_id: { $regex: `^${escapedAlias}$`, $options: "i" } },
      ],
    })
    .limit(10)
    .toArray();

  if (candidates.length === 0) {
    // Fallback accent-insensitive scan for special characters (e.g. A Coruña, Bodø)
    const targetNorm = normalizeCityKey(aliasSearch);
    const allGameCities = await db
      .collection("cities")
      .find(
        { game: gameId },
        { projection: { real_name: 1, in_game_id: 1, country: 1, dlc: 1, mod: 1, x: 1, z: 1 } }
      )
      .toArray();

    const matched = allGameCities.filter(
      (c) =>
        normalizeCityKey(c.real_name) === targetNorm ||
        normalizeCityKey(c.in_game_id) === targetNorm
    );
    if (matched.length === 0) return null;
    candidates.push(...matched);
  }

  // Prefer official Base Map / official DLC (mod === "" or null) over mod maps
  candidates.sort((a, b) => {
    const aMod = a.mod && String(a.mod).trim() ? 1 : 0;
    const bMod = b.mod && String(b.mod).trim() ? 1 : 0;
    return aMod - bMod;
  });

  const best = candidates[0];
  return {
    cityName: String(best.real_name || clean),
    cityInGameId:
      String(best.in_game_id || "").trim().toLowerCase() ||
      normalizeCityKey(best.real_name || clean).replace(/\s+/g, "_"),
    country: best.country ? String(best.country) : null,
    dlc: best.dlc && String(best.dlc).trim() ? String(best.dlc).trim() : "Base Map",
    x: Number.isFinite(Number(best.x)) ? Number(best.x) : null,
    z: Number.isFinite(Number(best.z)) ? Number(best.z) : null,
  };
}

/**
 * Hybrid 3-Layer Distance Estimation:
 * - Same city -> 0 km (drop_in)
 * - Layer 1: Historical median plannedDistanceKm from completed jobhistories (either direction)
 * - Layer 2: SCS (x, z) Euclidean distance from cities collection * empirical factor
 * - Fallback: 500 km safe default
 */
export async function estimateDistanceBetweenCities(
  db: Db,
  gameId: "1" | "2",
  cityAName: string,
  cityBName: string,
  cityAId?: string | null,
  cityBId?: string | null
): Promise<DistanceEstimateResult> {
  const [fromMeta, toMeta] = await Promise.all([
    lookupCityMeta(db, gameId, cityAName || cityAId || ""),
    lookupCityMeta(db, gameId, cityBName || cityBId || ""),
  ]);

  if (
    citiesMatch(
      fromMeta?.cityName || cityAName,
      fromMeta?.cityInGameId || cityAId,
      toMeta?.cityName || cityBName,
      toMeta?.cityInGameId || cityBId
    )
  ) {
    return {
      distanceKm: 0,
      source: "drop_in",
      fromMeta,
      toMeta,
    };
  }

  const nameA = fromMeta?.cityName || cityAName;
  const nameB = toMeta?.cityName || cityBName;

  // Layer 1: Real jobhistories median (both directions)
  if (nameA && nameB) {
    const escA = nameA.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const escB = nameB.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const histJobs = await db
      .collection("jobhistories")
      .find(
        {
          status: "completed",
          gameId: String(gameId),
          plannedDistanceKm: { $gt: 20 },
          $or: [
            {
              sourceCity: { $regex: `^${escA}$`, $options: "i" },
              destinationCity: { $regex: `^${escB}$`, $options: "i" },
            },
            {
              sourceCity: { $regex: `^${escB}$`, $options: "i" },
              destinationCity: { $regex: `^${escA}$`, $options: "i" },
            },
          ],
        },
        {
          projection: { plannedDistanceKm: 1 },
          sort: { completedAt: -1 },
          limit: 25,
        }
      )
      .toArray();

    const validDistances = histJobs
      .map((j) => Number(j.plannedDistanceKm))
      .filter((d) => Number.isFinite(d) && d > 20)
      .sort((a, b) => a - b);

    if (validDistances.length > 0) {
      const median = validDistances[Math.floor(validDistances.length / 2)];
      return {
        distanceKm: Math.max(10, Math.round(median)),
        source: "history_median",
        fromMeta,
        toMeta,
        sampleCount: validDistances.length,
      };
    }
  }

  // Layer 2: SCS (x, z) coordinates from cities collection
  if (
    fromMeta &&
    toMeta &&
    fromMeta.x !== null &&
    fromMeta.z !== null &&
    toMeta.x !== null &&
    toMeta.z !== null
  ) {
    const euclid = Math.hypot(toMeta.x - fromMeta.x, toMeta.z - fromMeta.z);
    const factor = SCS_DISTANCE_FACTOR[gameId];
    const estKm = Math.max(30, Math.round(euclid * factor));
    return {
      distanceKm: estKm,
      source: "scs_coords",
      fromMeta,
      toMeta,
    };
  }

  // Fallback for brand new / unknown mod cities
  return {
    distanceKm: FALLBACK_DISTANCE_KM,
    source: "fallback",
    fromMeta,
    toMeta,
  };
}

export function getMainHqHubForGame(
  config: StoringUnitConfig,
  gameId: "1" | "2"
): StoringHubConfig {
  const hubs = (config.hubs?.length ? config.hubs : DEFAULT_STORING_HUBS).filter(
    (h) => h.gameId === gameId && h.enabled
  );
  const main = hubs.find((h) => h.isMainHq) || hubs[0];
  if (main) return main;
  return (
    DEFAULT_STORING_HUBS.find((h) => h.gameId === gameId) ||
    DEFAULT_STORING_HUBS[0]
  );
}

export function calculateStoringFees(
  config: StoringUnitConfig,
  orderType: "maintenance" | "replace",
  distanceKm: number,
  isDropIn: boolean,
  now: Date = new Date()
): {
  billingMode: StoringBillingMode;
  driverSharePercent: number;
  storingTotalFee: number;
  driverStoringFee: number;
  companySubsidyFee: number;
  crewPayoutAmount: number;
  activeEvents: StoringActiveEventSummary[];
} {
  const effective = resolveEffectiveStoringConfig(config, now);

  if (isDropIn || distanceKm <= 0) {
    return {
      billingMode: effective.billingMode,
      driverSharePercent: effective.driverSharePercent,
      storingTotalFee: 0,
      driverStoringFee: 0,
      companySubsidyFee: 0,
      crewPayoutAmount: 0,
      activeEvents: effective.activeEvents,
    };
  }

  const isTowing = orderType === "replace";
  const baseFee = isTowing
    ? Number(effective.pricing.towingBaseFee || 0)
    : Number(effective.pricing.maintenanceBaseFee || 0);
  const ratePerKm = isTowing
    ? Number(effective.pricing.towingRatePerKm || 0)
    : Number(effective.pricing.maintenanceRatePerKm || 0);
  const maxFee = isTowing
    ? Number(effective.pricing.towingMaxFee || 0)
    : Number(effective.pricing.maintenanceMaxFee || 0);

  let total = Math.round(baseFee + distanceKm * ratePerKm);
  if (maxFee > 0) {
    total = Math.min(total, maxFee);
  }
  total = Math.max(0, total);

  let driverStoringFee = total;
  let companySubsidyFee = 0;

  if (effective.billingMode === "company_subsidized") {
    driverStoringFee = 0;
    companySubsidyFee = total;
  } else if (effective.billingMode === "split") {
    const share = Math.max(0, Math.min(100, Number(effective.driverSharePercent ?? 50)));
    driverStoringFee = Math.round((total * share) / 100);
    companySubsidyFee = Math.max(0, total - driverStoringFee);
  }

  return {
    billingMode: effective.billingMode,
    driverSharePercent: effective.driverSharePercent,
    storingTotalFee: total,
    driverStoringFee,
    companySubsidyFee,
    crewPayoutAmount: total,
    activeEvents: effective.activeEvents,
  };
}

/**
 * Resolves full Storing Unit quote for a fleet and selected order type:
 * - Respects Dual-Mode Master & Per-Game switch (`isStoringEnabledForGame`)
 * - Picks nearest eligible Hub for that game & service type
 * - Detects 0 km Drop-in when fleet is already at an eligible Hub
 * - Computes distance & fee/subsidy split
 */
export async function resolveStoringQuote(
  db: Db,
  fleet: any,
  orderType: "maintenance" | "replace",
  webConfig: WebConfig
): Promise<StoringQuoteResult> {
  const rawGameId = fleet?.model?.game_id ?? fleet?.modelInfo?.game_id ?? fleet?.game_id;
  const gameId = normalizeGameIdDigit(rawGameId);
  const suConfig = webConfig.storingUnit;
  const mainHq = getMainHqHubForGame(suConfig, gameId);

  // Determine fleet's current city (fallback to Main HQ if never tracked)
  const rawCityName = fleet?.lastLocation?.cityName || mainHq.cityName;
  const rawCityId = fleet?.lastLocation?.cityInGameId || mainHq.cityInGameId;
  const fleetCityMeta = await lookupCityMeta(db, gameId, rawCityName);

  const fleetLocation = {
    cityName: fleetCityMeta?.cityName || rawCityName,
    cityInGameId:
      fleetCityMeta?.cityInGameId ||
      rawCityId ||
      normalizeCityKey(rawCityName).replace(/\s+/g, "_"),
    country: fleet?.lastLocation?.country || fleetCityMeta?.country || null,
    dlc: fleet?.lastLocation?.dlc || fleetCityMeta?.dlc || null,
    source: fleet?.lastLocation?.source || "garage_default",
  };

  const storingEnabled = isStoringEnabledForGame(suConfig, gameId);
  if (!storingEnabled) {
    return {
      storingEnabled: false,
      gameId,
      serviceMode: "legacy",
      orderType,
      fleetLocation,
      selectedHub: null,
      eligibleHubs: [],
      dispatchFromCity: null,
      dispatchFromInGameId: null,
      dispatchFromCountry: null,
      dispatchFromDlc: null,
      dispatchToCity: null,
      dispatchToInGameId: null,
      dispatchToCountry: null,
      dispatchToDlc: null,
      estimatedDistanceKm: 0,
      distanceSource: "drop_in",
      estimatedEtaMinutes: 0,
      billingMode: suConfig.billingMode,
      driverSharePercent: suConfig.driverSharePercent,
      storingTotalFee: 0,
      driverStoringFee: 0,
      companySubsidyFee: 0,
      crewPayoutAmount: 0,
      activeEvents: [],
    };
  }

  // Filter enabled hubs supporting the requested service type
  const configuredHubs = (suConfig.hubs?.length ? suConfig.hubs : DEFAULT_STORING_HUBS).filter(
    (h) =>
      h.enabled &&
      h.gameId === gameId &&
      (orderType === "replace" ? h.supportsReplace : h.supportsMaintenance)
  );
  const hubsToCheck = configuredHubs.length > 0 ? configuredHubs : [mainHq];

  const candidates: (HubCandidateDistance & { hubMeta: CityLookupMeta | null })[] = [];

  for (const hub of hubsToCheck) {
    const est = await estimateDistanceBetweenCities(
      db,
      gameId,
      hub.cityName,
      fleetLocation.cityName,
      hub.cityInGameId,
      fleetLocation.cityInGameId
    );
    candidates.push({
      hub,
      distanceKm: est.distanceKm,
      source: est.source,
      isSameCity: est.source === "drop_in" || est.distanceKm === 0,
      hubMeta: est.fromMeta,
    });
  }

  // Sort by nearest distance (tie-break: prefer Main HQ)
  candidates.sort((a, b) => {
    if (a.distanceKm !== b.distanceKm) return a.distanceKm - b.distanceKm;
    return (b.hub.isMainHq ? 1 : 0) - (a.hub.isMainHq ? 1 : 0);
  });

  const best = candidates[0];
  const isDropIn = best.isSameCity;
  const serviceMode: StoringServiceMode = isDropIn
    ? "drop_in"
    : orderType === "replace"
      ? "storing_towing"
      : "storing_parts";

  const fees = calculateStoringFees(suConfig, orderType, best.distanceKm, isDropIn);

  // Direction:
  // - storing_parts (maintenance): Hub -> Fleet City
  // - storing_towing (replace): Fleet City -> Hub
  const hubCityName = best.hubMeta?.cityName || best.hub.cityName;
  const hubCityId = best.hubMeta?.cityInGameId || best.hub.cityInGameId;
  const hubCountry = best.hubMeta?.country || null;
  const hubDlc = best.hubMeta?.dlc || null;

  const isTowing = serviceMode === "storing_towing";
  const dispatchFromCity = isDropIn ? null : isTowing ? fleetLocation.cityName : hubCityName;
  const dispatchFromInGameId = isDropIn ? null : isTowing ? fleetLocation.cityInGameId : hubCityId;
  const dispatchFromCountry = isDropIn ? null : isTowing ? fleetLocation.country : hubCountry;
  const dispatchFromDlc = isDropIn ? null : isTowing ? fleetLocation.dlc : hubDlc;

  const dispatchToCity = isDropIn ? null : isTowing ? hubCityName : fleetLocation.cityName;
  const dispatchToInGameId = isDropIn ? null : isTowing ? hubCityId : fleetLocation.cityInGameId;
  const dispatchToCountry = isDropIn ? null : isTowing ? hubCountry : fleetLocation.country;
  const dispatchToDlc = isDropIn ? null : isTowing ? hubDlc : fleetLocation.dlc;

  return {
    storingEnabled: true,
    gameId,
    serviceMode,
    orderType,
    fleetLocation,
    selectedHub: best.hub,
    eligibleHubs: candidates.map(({ hubMeta: _m, ...rest }) => rest),
    dispatchFromCity,
    dispatchFromInGameId,
    dispatchFromCountry,
    dispatchFromDlc,
    dispatchToCity,
    dispatchToInGameId,
    dispatchToCountry,
    dispatchToDlc,
    estimatedDistanceKm: best.distanceKm,
    distanceSource: best.source,
    estimatedEtaMinutes: isDropIn ? 0 : estimateRealTimeEtaMinutes(best.distanceKm),
    ...fees,
  };
}
