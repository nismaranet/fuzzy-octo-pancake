import clientPromise from "@/lib/mongodb";
import { redis } from "@/lib/redis";
import type { StoringTimedEvent } from "@/lib/storingEventsShared";

export type { StoringTimedEvent } from "@/lib/storingEventsShared";

export type SeasonThemeMode = "none" | "halloween" | "christmas_new_year";
export type StoringBillingMode = "driver_pays" | "company_subsidized" | "split";

export interface StoringHubConfig {
  id: string;
  gameId: "1" | "2";
  cityName: string;
  cityInGameId: string;
  label: string;
  isMainHq: boolean;
  supportsMaintenance: boolean;
  supportsReplace: boolean;
  enabled: boolean;
}

export interface StoringPricingConfig {
  maintenanceBaseFee: number;
  maintenanceRatePerKm: number;
  maintenanceMaxFee: number;
  towingBaseFee: number;
  towingRatePerKm: number;
  towingMaxFee: number;
}

export interface StoringPricingBounds {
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

export interface StoringSelfStoringPolicy {
  allowed: boolean;
  payoutPercent: number;
  policyNote: string;
  updatedByDiscordId?: string | null;
  updatedAt?: string | null;
}

export interface StoringRulesConfig {
  slaReminderHours: number;
  staleClaimAlertHours: number;
  dailyOrderLimitPerCrew: number;
  requireRealMiles: boolean;
}

export interface StoringSettingsAuditEntry {
  actorDiscordId: string;
  actorName: string;
  summary: string;
  note?: string;
  at: string;
}

export interface StoringUnitConfig {
  enabled: boolean;
  enabledGames: {
    ets2: boolean;
    ats: boolean;
  };
  billingMode: StoringBillingMode;
  driverSharePercent: number;
  pricing: StoringPricingConfig;
  pricingBounds: StoringPricingBounds;
  selfStoring: StoringSelfStoringPolicy;
  rules: StoringRulesConfig;
  hubs: StoringHubConfig[];
  timedEvents: StoringTimedEvent[];
  settingsAuditLog: StoringSettingsAuditEntry[];
}

export const DEFAULT_STORING_HUBS: StoringHubConfig[] = [
  {
    id: "ets2-hannover-hq",
    gameId: "1",
    cityName: "Hannover",
    cityInGameId: "hannover",
    label: "Kantor Pusat Hannover",
    isMainHq: true,
    supportsMaintenance: true,
    supportsReplace: true,
    enabled: true,
  },
  {
    id: "ets2-alta-hub",
    gameId: "1",
    cityName: "Alta",
    cityInGameId: "alta",
    label: "Hub Utara Alta",
    isMainHq: false,
    supportsMaintenance: true,
    supportsReplace: true,
    enabled: true,
  },
  {
    id: "ats-los-angeles-hq",
    gameId: "2",
    cityName: "Los Angeles",
    cityInGameId: "los_angeles",
    label: "Kantor Pusat Los Angeles",
    isMainHq: true,
    supportsMaintenance: true,
    supportsReplace: true,
    enabled: true,
  },
];

export const DEFAULT_STORING_UNIT_CONFIG: StoringUnitConfig = {
  enabled: false,
  enabledGames: {
    ets2: true,
    ats: true,
  },
  billingMode: "driver_pays",
  driverSharePercent: 50,
  pricing: {
    maintenanceBaseFee: 500,
    maintenanceRatePerKm: 2,
    maintenanceMaxFee: 8000,
    towingBaseFee: 1000,
    towingRatePerKm: 3,
    towingMaxFee: 12000,
  },
  pricingBounds: {
    maintenanceBaseMin: 0,
    maintenanceBaseMax: 3000,
    maintenanceRateMin: 0,
    maintenanceRateMax: 10,
    towingBaseMin: 0,
    towingBaseMax: 5000,
    towingRateMin: 0,
    towingRateMax: 15,
    maxFeeCapLimit: 25000,
  },
  selfStoring: {
    allowed: false,
    payoutPercent: 50,
    policyNote: "",
    updatedByDiscordId: null,
    updatedAt: null,
  },
  rules: {
    slaReminderHours: 6,
    staleClaimAlertHours: 6,
    dailyOrderLimitPerCrew: 0,
    requireRealMiles: false,
  },
  hubs: DEFAULT_STORING_HUBS,
  timedEvents: [],
  settingsAuditLog: [],
};

export interface WebConfig {
  owners: {
    developerDiscordId: string;
    nismaraOwnerDiscordId: string;
  };
  discordChannels: {
    generalDriverChannelId: string;
    interviewChannelId: string;
    plusCategoryId: string;
    ticketCategoryId: string;
    registrationCategoryId: string;
    serviceFleetCategoryId: string;
    storingTicketCategoryId: string;
    storingOrderChannelId: string;
    fleetOrderCategoryId: string;
    communityGoalsCategoryId: string;
    marketChannelId: string;
  };
  discordRoles: {
    driverRoleId: string;
    internRoleId: string;
    managerRoleId: string;
    nismaraPlusRoleId: string;
    lottoRoleId: string;
    marketPingRoleId: string;
    staffHrRoleId: string;
    staffOperationalRoleId: string;
    staffGeneralManagerRoleId: string;
    staffDeputyRoleId: string;
    staffDirectorRoleId: string;
    storingHeadRoleId: string;
    storingStaffRoleId: string;
    storingMemberRoleId: string;
  };
  features: {
    seasonTheme: SeasonThemeMode;
    halloweenTheme: boolean;
    rewind2026: {
      enabled: boolean;
      releaseAt: string;
      musicUrl: string;
    };
  };
  storingUnit: StoringUnitConfig;
}

export const DEFAULT_REWIND_2026_RELEASE_AT = "2026-12-20T00:00:00+07:00";

export const WEB_CONFIG_DB_KEY = "web_config";
const REDIS_KEY = "config:web:v1";
const REDIS_TTL_SECONDS = 300; // 5 menit
const MEM_TTL_MS = 15_000; // 15 detik in-process cache

let memCache: { value: WebConfig; expiresAt: number } | null = null;

function strEnv(key: string, fallback = ""): string {
  return (process.env[key] || fallback).trim();
}

export function getEnvWebConfigDefaults(): WebConfig {
  return {
    owners: {
      developerDiscordId: strEnv("OWNER_DISCORD_ID", "338418945620967434"),
      nismaraOwnerDiscordId: strEnv("NISMARA_OWNER_DISCORD_ID", "560419724249530369"),
    },
    discordChannels: {
      generalDriverChannelId: strEnv("DISCORD_GENERAL_DRIVER_ID_CHANNEL"),
      interviewChannelId: strEnv("DISCORD_INTERVIEW_CHANNEL_ID"),
      plusCategoryId: strEnv("DISCORD_PLUS_CATEGORY_ID"),
      ticketCategoryId: strEnv("DISCORD_TICKET_CATEGORY_ID"),
      registrationCategoryId: strEnv("DISCORD_REGISTRATION_CATEGORY_ID"),
      serviceFleetCategoryId: strEnv("DISCORD_SERVICE_FLEET_CATEGORY_ID"),
      storingTicketCategoryId: strEnv("DISCORD_STORING_TICKET_CATEGORY_ID"),
      storingOrderChannelId: strEnv("DISCORD_STORING_ORDER_CHANNEL_ID"),
      fleetOrderCategoryId: strEnv("DISCORD_FLEET_ORDER_CATEGORY_ID"),
      communityGoalsCategoryId: strEnv("DISCORD_COMMUNITY_GOALS_CATEGORY_ID"),
      marketChannelId: strEnv("DISCORD_MARKET_CHANNEL_ID", "1575451186499289169"),
    },
    discordRoles: {
      driverRoleId: strEnv("DISCORD_DRIVER_ROLE_ID", "1405532668472590437"),
      internRoleId: strEnv("DISCORD_INTERN_ROLE_ID", "1405533443651272804"),
      managerRoleId: strEnv("DISCORD_MANAGER_ROLE_ID", "1406574228794507354"),
      nismaraPlusRoleId: strEnv("DISCORD_NISMARAPLUS_ROLE_ID"),
      lottoRoleId: strEnv("DISCORD_LOTTO_ROLE_ID"),
      marketPingRoleId: strEnv("DISCORD_MARKET_PING_ROLE_ID"),
      staffHrRoleId: strEnv("DISCORD_STAFF_HR_ROLE_ID"),
      staffOperationalRoleId: strEnv("DISCORD_STAFF_OPERATIONAL_ROLE_ID"),
      staffGeneralManagerRoleId: strEnv("DISCORD_STAFF_GENERAL_MANAGER_ROLE_ID"),
      staffDeputyRoleId: strEnv("DISCORD_STAFF_DEPUTY_ROLE_ID"),
      staffDirectorRoleId: strEnv("DISCORD_STAFF_DIRECTOR_ROLE_ID"),
      storingHeadRoleId: strEnv("DISCORD_STORING_HEAD_ROLE_ID"),
      storingStaffRoleId: strEnv("DISCORD_STORING_STAFF_ROLE_ID"),
      storingMemberRoleId: strEnv("DISCORD_STORING_MEMBER_ROLE_ID"),
    },
    features: {
      seasonTheme:
        process.env.NEXT_PUBLIC_HALLOWEEN_THEME === "true" ? "halloween" : "none",
      halloweenTheme: process.env.NEXT_PUBLIC_HALLOWEEN_THEME === "true",
      rewind2026: {
        enabled: true,
        releaseAt: DEFAULT_REWIND_2026_RELEASE_AT,
        musicUrl: "",
      },
    },
    storingUnit: {
      ...DEFAULT_STORING_UNIT_CONFIG,
      enabledGames: { ...DEFAULT_STORING_UNIT_CONFIG.enabledGames },
      pricing: { ...DEFAULT_STORING_UNIT_CONFIG.pricing },
      pricingBounds: { ...DEFAULT_STORING_UNIT_CONFIG.pricingBounds },
      selfStoring: { ...DEFAULT_STORING_UNIT_CONFIG.selfStoring },
      rules: { ...DEFAULT_STORING_UNIT_CONFIG.rules },
      hubs: DEFAULT_STORING_HUBS.map((h) => ({ ...h })),
      timedEvents: [],
      settingsAuditLog: [],
    },
  };
}

function numOr(val: unknown, fallback: number, min = 0, max = 1_000_000): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function mergeStoringUnitConfig(raw: any): StoringUnitConfig {
  const def = DEFAULT_STORING_UNIT_CONFIG;
  if (!raw || typeof raw !== "object") {
    return {
      ...def,
      enabledGames: { ...def.enabledGames },
      pricing: { ...def.pricing },
      pricingBounds: { ...def.pricingBounds },
      selfStoring: { ...def.selfStoring },
      rules: { ...def.rules },
      hubs: DEFAULT_STORING_HUBS.map((h) => ({ ...h })),
      timedEvents: [],
      settingsAuditLog: [],
    };
  }

  const billingMode: StoringBillingMode =
    raw.billingMode === "company_subsidized" ||
    raw.billingMode === "split" ||
    raw.billingMode === "driver_pays"
      ? raw.billingMode
      : def.billingMode;

  const rawHubs = Array.isArray(raw.hubs) ? raw.hubs : null;
  const hubs: StoringHubConfig[] =
    rawHubs && rawHubs.length > 0
      ? rawHubs
          .filter((h: any) => h && typeof h === "object" && String(h.cityName || "").trim())
          .map((h: any, idx: number) => {
            const gameId: "1" | "2" = String(h.gameId) === "2" ? "2" : "1";
            const cityName = String(h.cityName).trim();
            const cityInGameId =
              String(h.cityInGameId || "")
                .trim()
                .toLowerCase() ||
              cityName
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "_")
                .replace(/^_+|_+$/g, "");
            return {
              id:
                String(h.id || "").trim() ||
                `${gameId === "2" ? "ats" : "ets2"}-${cityInGameId}-${idx}`,
              gameId,
              cityName,
              cityInGameId,
              label: String(h.label || "").trim() || `Hub ${cityName}`,
              isMainHq: Boolean(h.isMainHq),
              supportsMaintenance:
                typeof h.supportsMaintenance === "boolean" ? h.supportsMaintenance : true,
              supportsReplace:
                typeof h.supportsReplace === "boolean" ? h.supportsReplace : true,
              enabled: typeof h.enabled === "boolean" ? h.enabled : true,
            };
          })
      : DEFAULT_STORING_HUBS.map((h) => ({ ...h }));

  const timedEvents: StoringTimedEvent[] = Array.isArray(raw.timedEvents)
    ? raw.timedEvents
        .filter((e: any) => e && typeof e === "object" && String(e.title || "").trim() && e.startsAt && e.endsAt)
        .slice(0, 50)
        .map((e: any, idx: number): StoringTimedEvent => {
          const optNum = (v: unknown, min: number, max: number, isFloat = false): number | null => {
            if (v === null || v === undefined || v === "") return null;
            const n = Number(v);
            if (!Number.isFinite(n)) return null;
            const clamped = Math.max(min, Math.min(max, n));
            return isFloat ? Number(clamped.toFixed(2)) : Math.round(clamped);
          };
          const evBillingMode: StoringBillingMode =
            e.billingMode === "company_subsidized" ||
            e.billingMode === "split" ||
            e.billingMode === "driver_pays"
              ? e.billingMode
              : "split";
          return {
            id: String(e.id || `evt_${idx + 1}`).trim(),
            title: String(e.title || "").trim().slice(0, 120),
            description: typeof e.description === "string" ? e.description.trim().slice(0, 300) : "",
            enabled: typeof e.enabled === "boolean" ? e.enabled : true,
            startsAt: String(e.startsAt),
            endsAt: String(e.endsAt),
            priority: Math.round(numOr(e.priority, 10, 1, 100)),
            overrideBilling: Boolean(e.overrideBilling),
            billingMode: evBillingMode,
            driverSharePercent: Math.round(numOr(e.driverSharePercent, 50, 0, 100)),
            overridePricing: Boolean(e.overridePricing),
            pricingMode: e.pricingMode === "multiplier" ? "multiplier" : "custom",
            priceMultiplier: Number(numOr(e.priceMultiplier, 1, 0.25, 3).toFixed(2)),
            maintenanceBaseFee: optNum(e.maintenanceBaseFee, 0, 100000),
            maintenanceRatePerKm: optNum(e.maintenanceRatePerKm, 0, 500, true),
            maintenanceMaxFee: optNum(e.maintenanceMaxFee, 0, 200000),
            towingBaseFee: optNum(e.towingBaseFee, 0, 100000),
            towingRatePerKm: optNum(e.towingRatePerKm, 0, 500, true),
            towingMaxFee: optNum(e.towingMaxFee, 0, 200000),
            createdByDiscordId: String(e.createdByDiscordId || ""),
            createdByName: String(e.createdByName || "Staff"),
            updatedByDiscordId: e.updatedByDiscordId ? String(e.updatedByDiscordId) : undefined,
            updatedByName: e.updatedByName ? String(e.updatedByName) : undefined,
            createdAt: String(e.createdAt || new Date().toISOString()),
            updatedAt: String(e.updatedAt || new Date().toISOString()),
          };
        })
    : [];

  const auditLog: StoringSettingsAuditEntry[] = Array.isArray(raw.settingsAuditLog)
    ? raw.settingsAuditLog
        .filter((e: any) => e && typeof e === "object" && e.summary)
        .slice(0, 50)
        .map((e: any) => ({
          actorDiscordId: String(e.actorDiscordId || ""),
          actorName: String(e.actorName || "Staff"),
          summary: String(e.summary || ""),
          note: e.note ? String(e.note) : undefined,
          at: String(e.at || new Date().toISOString()),
        }))
    : [];

  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : def.enabled,
    enabledGames: {
      ets2:
        typeof raw.enabledGames?.ets2 === "boolean"
          ? raw.enabledGames.ets2
          : def.enabledGames.ets2,
      ats:
        typeof raw.enabledGames?.ats === "boolean"
          ? raw.enabledGames.ats
          : def.enabledGames.ats,
    },
    billingMode,
    driverSharePercent: Math.round(
      numOr(raw.driverSharePercent, def.driverSharePercent, 0, 100)
    ),
    pricing: {
      maintenanceBaseFee: Math.round(
        numOr(raw.pricing?.maintenanceBaseFee, def.pricing.maintenanceBaseFee, 0, 100000)
      ),
      maintenanceRatePerKm: Number(
        numOr(raw.pricing?.maintenanceRatePerKm, def.pricing.maintenanceRatePerKm, 0, 500).toFixed(2)
      ),
      maintenanceMaxFee: Math.round(
        numOr(raw.pricing?.maintenanceMaxFee, def.pricing.maintenanceMaxFee, 0, 200000)
      ),
      towingBaseFee: Math.round(
        numOr(raw.pricing?.towingBaseFee, def.pricing.towingBaseFee, 0, 100000)
      ),
      towingRatePerKm: Number(
        numOr(raw.pricing?.towingRatePerKm, def.pricing.towingRatePerKm, 0, 500).toFixed(2)
      ),
      towingMaxFee: Math.round(
        numOr(raw.pricing?.towingMaxFee, def.pricing.towingMaxFee, 0, 200000)
      ),
    },
    pricingBounds: {
      maintenanceBaseMin: Math.round(
        numOr(raw.pricingBounds?.maintenanceBaseMin, def.pricingBounds.maintenanceBaseMin, 0, 100000)
      ),
      maintenanceBaseMax: Math.round(
        numOr(raw.pricingBounds?.maintenanceBaseMax, def.pricingBounds.maintenanceBaseMax, 0, 100000)
      ),
      maintenanceRateMin: Number(
        numOr(raw.pricingBounds?.maintenanceRateMin, def.pricingBounds.maintenanceRateMin, 0, 500).toFixed(2)
      ),
      maintenanceRateMax: Number(
        numOr(raw.pricingBounds?.maintenanceRateMax, def.pricingBounds.maintenanceRateMax, 0, 500).toFixed(2)
      ),
      towingBaseMin: Math.round(
        numOr(raw.pricingBounds?.towingBaseMin, def.pricingBounds.towingBaseMin, 0, 100000)
      ),
      towingBaseMax: Math.round(
        numOr(raw.pricingBounds?.towingBaseMax, def.pricingBounds.towingBaseMax, 0, 100000)
      ),
      towingRateMin: Number(
        numOr(raw.pricingBounds?.towingRateMin, def.pricingBounds.towingRateMin, 0, 500).toFixed(2)
      ),
      towingRateMax: Number(
        numOr(raw.pricingBounds?.towingRateMax, def.pricingBounds.towingRateMax, 0, 500).toFixed(2)
      ),
      maxFeeCapLimit: Math.round(
        numOr(raw.pricingBounds?.maxFeeCapLimit, def.pricingBounds.maxFeeCapLimit, 0, 200000)
      ),
    },
    selfStoring: {
      allowed:
        typeof raw.selfStoring?.allowed === "boolean"
          ? raw.selfStoring.allowed
          : def.selfStoring.allowed,
      payoutPercent: Math.round(
        numOr(raw.selfStoring?.payoutPercent, def.selfStoring.payoutPercent, 0, 100)
      ),
      policyNote:
        typeof raw.selfStoring?.policyNote === "string"
          ? raw.selfStoring.policyNote.trim().slice(0, 300)
          : "",
      updatedByDiscordId: raw.selfStoring?.updatedByDiscordId
        ? String(raw.selfStoring.updatedByDiscordId)
        : null,
      updatedAt: raw.selfStoring?.updatedAt ? String(raw.selfStoring.updatedAt) : null,
    },
    rules: {
      slaReminderHours: Math.round(
        numOr(raw.rules?.slaReminderHours, def.rules.slaReminderHours, 1, 168)
      ),
      staleClaimAlertHours: Math.round(
        numOr(raw.rules?.staleClaimAlertHours, def.rules.staleClaimAlertHours, 1, 168)
      ),
      dailyOrderLimitPerCrew: Math.round(
        numOr(raw.rules?.dailyOrderLimitPerCrew, def.rules.dailyOrderLimitPerCrew, 0, 50)
      ),
      requireRealMiles:
        typeof raw.rules?.requireRealMiles === "boolean"
          ? raw.rules.requireRealMiles
          : def.rules.requireRealMiles,
    },
    hubs,
    timedEvents,
    settingsAuditLog: auditLog,
  };
}

function mergeConfig(stored: any): WebConfig {
  const def = getEnvWebConfigDefaults();
  if (!stored || typeof stored !== "object") return def;

  const pickStr = (val: any, fallback: string) =>
    typeof val === "string" && val.trim().length > 0 ? val.trim() : fallback;

  return {
    owners: {
      developerDiscordId: pickStr(stored.owners?.developerDiscordId, def.owners.developerDiscordId),
      nismaraOwnerDiscordId: pickStr(
        stored.owners?.nismaraOwnerDiscordId,
        def.owners.nismaraOwnerDiscordId
      ),
    },
    discordChannels: {
      generalDriverChannelId: pickStr(
        stored.discordChannels?.generalDriverChannelId,
        def.discordChannels.generalDriverChannelId
      ),
      interviewChannelId: pickStr(
        stored.discordChannels?.interviewChannelId,
        def.discordChannels.interviewChannelId
      ),
      plusCategoryId: pickStr(
        stored.discordChannels?.plusCategoryId,
        def.discordChannels.plusCategoryId
      ),
      ticketCategoryId: pickStr(
        stored.discordChannels?.ticketCategoryId,
        def.discordChannels.ticketCategoryId
      ),
      registrationCategoryId: pickStr(
        stored.discordChannels?.registrationCategoryId,
        def.discordChannels.registrationCategoryId
      ),
      serviceFleetCategoryId: pickStr(
        stored.discordChannels?.serviceFleetCategoryId,
        def.discordChannels.serviceFleetCategoryId
      ),
      storingTicketCategoryId: pickStr(
        stored.discordChannels?.storingTicketCategoryId,
        def.discordChannels.storingTicketCategoryId
      ),
      storingOrderChannelId: pickStr(
        stored.discordChannels?.storingOrderChannelId,
        def.discordChannels.storingOrderChannelId
      ),
      fleetOrderCategoryId: pickStr(
        stored.discordChannels?.fleetOrderCategoryId,
        def.discordChannels.fleetOrderCategoryId
      ),
      communityGoalsCategoryId: pickStr(
        stored.discordChannels?.communityGoalsCategoryId,
        def.discordChannels.communityGoalsCategoryId
      ),
      marketChannelId: pickStr(
        stored.discordChannels?.marketChannelId,
        def.discordChannels.marketChannelId
      ),
    },
    discordRoles: {
      driverRoleId: pickStr(stored.discordRoles?.driverRoleId, def.discordRoles.driverRoleId),
      internRoleId: pickStr(stored.discordRoles?.internRoleId, def.discordRoles.internRoleId),
      managerRoleId: pickStr(stored.discordRoles?.managerRoleId, def.discordRoles.managerRoleId),
      nismaraPlusRoleId: pickStr(
        stored.discordRoles?.nismaraPlusRoleId,
        def.discordRoles.nismaraPlusRoleId
      ),
      lottoRoleId: pickStr(stored.discordRoles?.lottoRoleId, def.discordRoles.lottoRoleId),
      marketPingRoleId: pickStr(
        stored.discordRoles?.marketPingRoleId,
        def.discordRoles.marketPingRoleId
      ),
      staffHrRoleId: pickStr(stored.discordRoles?.staffHrRoleId, def.discordRoles.staffHrRoleId),
      staffOperationalRoleId: pickStr(
        stored.discordRoles?.staffOperationalRoleId,
        def.discordRoles.staffOperationalRoleId
      ),
      staffGeneralManagerRoleId: pickStr(
        stored.discordRoles?.staffGeneralManagerRoleId,
        def.discordRoles.staffGeneralManagerRoleId
      ),
      staffDeputyRoleId: pickStr(
        stored.discordRoles?.staffDeputyRoleId,
        def.discordRoles.staffDeputyRoleId
      ),
      staffDirectorRoleId: pickStr(
        stored.discordRoles?.staffDirectorRoleId,
        def.discordRoles.staffDirectorRoleId
      ),
      storingHeadRoleId: pickStr(
        stored.discordRoles?.storingHeadRoleId,
        def.discordRoles.storingHeadRoleId
      ),
      storingStaffRoleId: pickStr(
        stored.discordRoles?.storingStaffRoleId,
        def.discordRoles.storingStaffRoleId
      ),
      storingMemberRoleId: pickStr(
        stored.discordRoles?.storingMemberRoleId,
        def.discordRoles.storingMemberRoleId
      ),
    },
    features: (() => {
      const rawMode = stored.features?.seasonTheme;
      const validMode: SeasonThemeMode | null =
        rawMode === "none" || rawMode === "halloween" || rawMode === "christmas_new_year"
          ? rawMode
          : null;
      const legacyHalloween =
        typeof stored.features?.halloweenTheme === "boolean"
          ? stored.features.halloweenTheme
          : def.features.halloweenTheme;
      const seasonTheme: SeasonThemeMode =
        validMode ?? (legacyHalloween ? "halloween" : "none");
      const rawRewind = stored.features?.rewind2026;
      const rewindEnabled =
        typeof rawRewind?.enabled === "boolean"
          ? rawRewind.enabled
          : def.features.rewind2026.enabled;
      const rewindReleaseAt =
        typeof rawRewind?.releaseAt === "string" &&
        !Number.isNaN(new Date(rawRewind.releaseAt).getTime())
          ? rawRewind.releaseAt.trim()
          : def.features.rewind2026.releaseAt;
      const rewindMusicUrl =
        typeof rawRewind?.musicUrl === "string" ? rawRewind.musicUrl.trim() : "";

      return {
        seasonTheme,
        halloweenTheme: seasonTheme === "halloween",
        rewind2026: {
          enabled: rewindEnabled,
          releaseAt: rewindReleaseAt,
          musicUrl: rewindMusicUrl,
        },
      };
    })(),
    storingUnit: mergeStoringUnitConfig(stored.storingUnit),
  };
}

/**
 * Mengambil konfigurasi non-rahasia website (Channel ID, Role ID, Owner IDs, Feature Flags).
 * Urutan baca: In-memory (15d) -> Redis (5m) -> MongoDB `systemsettings` -> fallback `process.env`.
 */
export async function getWebConfig(forceRefresh = false): Promise<WebConfig> {
  const now = Date.now();
  if (!forceRefresh && memCache && memCache.expiresAt > now) {
    return memCache.value;
  }

  const hasRedis = Boolean(process.env.REDIS_URL?.trim());
  const hasMongo = Boolean(process.env.MONGODB_URI?.trim());

  // Build-time (Docker/CI) tanpa koneksi DB/Redis: langsung kembalikan default env dalam 0ms
  if (!hasRedis && !hasMongo) {
    return getEnvWebConfigDefaults();
  }

  if (!forceRefresh && hasRedis) {
    try {
      const cached = await redis.get(REDIS_KEY);
      if (cached) {
        const parsed = mergeConfig(JSON.parse(cached));
        memCache = { value: parsed, expiresAt: now + MEM_TTL_MS };
        return parsed;
      }
    } catch {
      // Fallback ke MongoDB jika Redis unavailable
    }
  }

  if (!hasMongo) {
    return getEnvWebConfigDefaults();
  }

  try {
    const client = await clientPromise;
    const doc = await client
      .db()
      .collection("systemsettings")
      .findOne({ key: WEB_CONFIG_DB_KEY });

    const merged = mergeConfig(doc?.value);
    memCache = { value: merged, expiresAt: now + MEM_TTL_MS };
    if (hasRedis) {
      await redis.set(REDIS_KEY, JSON.stringify(merged), "EX", REDIS_TTL_SECONDS).catch(() => null);
    }
    return merged;
  } catch {
    return getEnvWebConfigDefaults();
  }
}

export async function invalidateWebConfigCache(): Promise<void> {
  memCache = null;
  if (process.env.REDIS_URL?.trim()) {
    await redis.del(REDIS_KEY).catch(() => null);
  }
}

/**
 * Mengecek apakah Discord ID adalah Developer Owner ATAU Nismara Owner.
 * Selalu menyertakan fallback `.env` agar Owner tidak mungkin terkunci keluar jika salah ketik di UI.
 */
export async function isWebOwner(discordId?: string | number | null): Promise<boolean> {
  if (!discordId) return false;
  const id = String(discordId).trim();
  if (!id) return false;

  // Bootstrap fallback dari .env (anti-lockout)
  const envDev = process.env.OWNER_DISCORD_ID?.trim();
  const envOwner = process.env.NISMARA_OWNER_DISCORD_ID?.trim();
  if (id === envDev || id === envOwner) return true;

  const cfg = await getWebConfig();
  return id === cfg.owners.developerDiscordId || id === cfg.owners.nismaraOwnerDiscordId;
}

export async function getOwnerDiscordIds(): Promise<string[]> {
  const cfg = await getWebConfig();
  return Array.from(
    new Set(
      [cfg.owners.developerDiscordId, cfg.owners.nismaraOwnerDiscordId].filter(
        (id): id is string => Boolean(id && id.trim())
      )
    )
  );
}

/**
 * Mengecek apakah Miles of Memories (Rewind 2026) sudah resmi terbuka untuk publik (WIB).
 */
export function isRewind2026PubliclyLive(cfg: WebConfig, now = new Date()): boolean {
  if (!cfg.features.rewind2026?.enabled) return false;
  const releaseTime = new Date(
    cfg.features.rewind2026.releaseAt || DEFAULT_REWIND_2026_RELEASE_AT
  ).getTime();
  if (Number.isNaN(releaseTime)) return false;
  return now.getTime() >= releaseTime;
}

/**
 * Mengecek apakah mode Divisi Storing Unit aktif untuk game tertentu ("1"/ETS2 atau "2"/ATS).
 */
export function isStoringEnabledForGame(
  cfg: Pick<WebConfig, "storingUnit"> | StoringUnitConfig | null | undefined,
  gameId: string | number | null | undefined
): boolean {
  const su: StoringUnitConfig | undefined =
    cfg && "storingUnit" in cfg ? cfg.storingUnit : (cfg as StoringUnitConfig | undefined);
  if (!su || !su.enabled) return false;
  const g = String(gameId ?? "").trim().toLowerCase();
  if (g === "2" || g.includes("ats")) {
    return Boolean(su.enabledGames?.ats);
  }
  return Boolean(su.enabledGames?.ets2);
}
