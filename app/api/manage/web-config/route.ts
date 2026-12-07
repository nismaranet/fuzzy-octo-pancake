import { getServerSession } from "next-auth/next";
import { revalidatePath } from "next/cache";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import clientPromise from "@/lib/mongodb";
import { jsonNoCache } from "@/lib/antiCache";
import {
  DEFAULT_REWIND_2026_RELEASE_AT,
  DEFAULT_STORING_HUBS,
  DEFAULT_STORING_UNIT_CONFIG,
  WEB_CONFIG_DB_KEY,
  getWebConfig,
  invalidateWebConfigCache,
  isWebOwner,
  type SeasonThemeMode,
  type StoringBillingMode,
  type StoringHubConfig,
  type StoringUnitConfig,
  type WebConfig,
} from "@/lib/webConfig";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const SNOWFLAKE_RE = /^\d{15,22}$/;

function cleanSnowflake(val: any, fieldName: string, required = false): { value: string; error?: string } {
  const s = typeof val === "string" ? val.trim() : "";
  if (!s) {
    return required ? { value: "", error: `${fieldName} wajib diisi.` } : { value: "" };
  }
  if (!SNOWFLAKE_RE.test(s)) {
    return { value: s, error: `${fieldName} harus berupa Discord ID angka 15–22 digit.` };
  }
  return { value: s };
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId || !(await isWebOwner(session.user.discordId))) {
      return jsonNoCache({ error: "Akses ditolak: khusus Developer dan Owner Nismara." }, { status: 403 });
    }

    const client = await clientPromise;
    const doc = await client
      .db()
      .collection("systemsettings")
      .findOne({ key: WEB_CONFIG_DB_KEY });

    const config = await getWebConfig(true);
    return jsonNoCache({
      success: true,
      config,
      meta: {
        hasDbRecord: Boolean(doc),
        updatedAt: doc?.updatedAt || null,
        updatedBy: doc?.updatedBy || null,
      },
    });
  } catch (error: any) {
    console.error("[GET /api/manage/web-config] Error:", error);
    return jsonNoCache({ error: "Gagal memuat konfigurasi web." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    const actorId = session?.user?.discordId;
    if (!actorId || !(await isWebOwner(actorId))) {
      return jsonNoCache({ error: "Akses ditolak: khusus Developer dan Owner Nismara." }, { status: 403 });
    }

    const body = await request.json();
    const errors: string[] = [];

    const existingConfig = await getWebConfig(true);

    const check = (val: any, label: string, required = false) => {
      const res = cleanSnowflake(val, label, required);
      if (res.error) errors.push(res.error);
      return res.value;
    };

    const parseStoringUnit = (): StoringUnitConfig => {
      const raw = body?.storingUnit;
      if (!raw || typeof raw !== "object") {
        return existingConfig.storingUnit;
      }

      const clampNum = (v: unknown, fb: number, min: number, max: number) => {
        const n = Number(v);
        if (!Number.isFinite(n)) return fb;
        return Math.max(min, Math.min(max, n));
      };

      const prev = existingConfig.storingUnit;
      const billingMode: StoringBillingMode =
        raw.billingMode === "company_subsidized" ||
        raw.billingMode === "split" ||
        raw.billingMode === "driver_pays"
          ? raw.billingMode
          : prev.billingMode;

      const rawBounds = raw.pricingBounds || prev.pricingBounds;
      const pricingBounds = {
        maintenanceBaseMin: Math.round(clampNum(rawBounds.maintenanceBaseMin, prev.pricingBounds.maintenanceBaseMin, 0, 100000)),
        maintenanceBaseMax: Math.round(clampNum(rawBounds.maintenanceBaseMax, prev.pricingBounds.maintenanceBaseMax, 0, 100000)),
        maintenanceRateMin: Number(clampNum(rawBounds.maintenanceRateMin, prev.pricingBounds.maintenanceRateMin, 0, 500).toFixed(2)),
        maintenanceRateMax: Number(clampNum(rawBounds.maintenanceRateMax, prev.pricingBounds.maintenanceRateMax, 0, 500).toFixed(2)),
        towingBaseMin: Math.round(clampNum(rawBounds.towingBaseMin, prev.pricingBounds.towingBaseMin, 0, 100000)),
        towingBaseMax: Math.round(clampNum(rawBounds.towingBaseMax, prev.pricingBounds.towingBaseMax, 0, 100000)),
        towingRateMin: Number(clampNum(rawBounds.towingRateMin, prev.pricingBounds.towingRateMin, 0, 500).toFixed(2)),
        towingRateMax: Number(clampNum(rawBounds.towingRateMax, prev.pricingBounds.towingRateMax, 0, 500).toFixed(2)),
        maxFeeCapLimit: Math.round(clampNum(rawBounds.maxFeeCapLimit, prev.pricingBounds.maxFeeCapLimit, 0, 200000)),
      };

      if (pricingBounds.maintenanceBaseMin > pricingBounds.maintenanceBaseMax) {
        errors.push("Plafon minimum base fee servis tidak boleh lebih besar dari maksimum.");
      }
      if (pricingBounds.maintenanceRateMin > pricingBounds.maintenanceRateMax) {
        errors.push("Plafon minimum tarif per km servis tidak boleh lebih besar dari maksimum.");
      }
      if (pricingBounds.towingBaseMin > pricingBounds.towingBaseMax) {
        errors.push("Plafon minimum base fee towing tidak boleh lebih besar dari maksimum.");
      }
      if (pricingBounds.towingRateMin > pricingBounds.towingRateMax) {
        errors.push("Plafon minimum tarif per km towing tidak boleh lebih besar dari maksimum.");
      }

      const rawPricing = raw.pricing || prev.pricing;
      const pricing = {
        maintenanceBaseFee: Math.round(clampNum(rawPricing.maintenanceBaseFee, prev.pricing.maintenanceBaseFee, 0, 100000)),
        maintenanceRatePerKm: Number(clampNum(rawPricing.maintenanceRatePerKm, prev.pricing.maintenanceRatePerKm, 0, 500).toFixed(2)),
        maintenanceMaxFee: Math.round(clampNum(rawPricing.maintenanceMaxFee, prev.pricing.maintenanceMaxFee, 0, 200000)),
        towingBaseFee: Math.round(clampNum(rawPricing.towingBaseFee, prev.pricing.towingBaseFee, 0, 100000)),
        towingRatePerKm: Number(clampNum(rawPricing.towingRatePerKm, prev.pricing.towingRatePerKm, 0, 500).toFixed(2)),
        towingMaxFee: Math.round(clampNum(rawPricing.towingMaxFee, prev.pricing.towingMaxFee, 0, 200000)),
      };

      const rawHubs = Array.isArray(raw.hubs) ? raw.hubs : prev.hubs;
      const hubs: StoringHubConfig[] = rawHubs
        .filter((h: any) => h && typeof h === "object" && String(h.cityName || "").trim())
        .slice(0, 30)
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
        });

      const finalHubs = hubs.length > 0 ? hubs : DEFAULT_STORING_HUBS.map((h) => ({ ...h }));

      const rawSelf = raw.selfStoring || prev.selfStoring;
      const selfStoring = {
        allowed: typeof rawSelf.allowed === "boolean" ? rawSelf.allowed : prev.selfStoring.allowed,
        payoutPercent: Math.round(clampNum(rawSelf.payoutPercent, prev.selfStoring.payoutPercent, 0, 100)),
        policyNote:
          typeof rawSelf.policyNote === "string"
            ? rawSelf.policyNote.trim().slice(0, 300)
            : prev.selfStoring.policyNote,
        updatedByDiscordId: prev.selfStoring.updatedByDiscordId || String(actorId),
        updatedAt: prev.selfStoring.updatedAt || new Date().toISOString(),
      };

      const rawRules = raw.rules || prev.rules;
      const rules = {
        slaReminderHours: Math.round(clampNum(rawRules.slaReminderHours, prev.rules.slaReminderHours, 1, 168)),
        staleClaimAlertHours: Math.round(clampNum(rawRules.staleClaimAlertHours, prev.rules.staleClaimAlertHours, 1, 168)),
        dailyOrderLimitPerCrew: Math.round(clampNum(rawRules.dailyOrderLimitPerCrew, prev.rules.dailyOrderLimitPerCrew, 0, 50)),
        requireRealMiles:
          typeof rawRules.requireRealMiles === "boolean"
            ? rawRules.requireRealMiles
            : prev.rules.requireRealMiles,
      };

      return {
        enabled: typeof raw.enabled === "boolean" ? raw.enabled : prev.enabled,
        enabledGames: {
          ets2:
            typeof raw.enabledGames?.ets2 === "boolean"
              ? raw.enabledGames.ets2
              : prev.enabledGames.ets2,
          ats:
            typeof raw.enabledGames?.ats === "boolean"
              ? raw.enabledGames.ats
              : prev.enabledGames.ats,
        },
        billingMode,
        driverSharePercent: Math.round(clampNum(raw.driverSharePercent, prev.driverSharePercent, 0, 100)),
        pricing,
        pricingBounds,
        selfStoring,
        rules,
        hubs: finalHubs,
        timedEvents: prev.timedEvents || DEFAULT_STORING_UNIT_CONFIG.timedEvents,
        settingsAuditLog: prev.settingsAuditLog || DEFAULT_STORING_UNIT_CONFIG.settingsAuditLog,
      };
    };

    const nextConfig: WebConfig = {
      owners: {
        developerDiscordId: check(body?.owners?.developerDiscordId, "Developer Discord ID", true),
        nismaraOwnerDiscordId: check(body?.owners?.nismaraOwnerDiscordId, "Nismara Owner Discord ID", true),
      },
      discordChannels: {
        generalDriverChannelId: check(body?.discordChannels?.generalDriverChannelId, "General Driver Channel ID"),
        interviewChannelId: check(body?.discordChannels?.interviewChannelId, "Interview Channel ID"),
        plusCategoryId: check(body?.discordChannels?.plusCategoryId, "Nismara+ Category ID"),
        ticketCategoryId: check(body?.discordChannels?.ticketCategoryId, "Ticket Category ID"),
        registrationCategoryId: check(body?.discordChannels?.registrationCategoryId, "Registration Category ID"),
        serviceFleetCategoryId: check(body?.discordChannels?.serviceFleetCategoryId, "Service Fleet Category ID"),
        storingTicketCategoryId: check(body?.discordChannels?.storingTicketCategoryId, "Storing Ticket Category ID"),
        storingOrderChannelId: check(body?.discordChannels?.storingOrderChannelId, "Storing Order / Log Channel ID"),
        fleetOrderCategoryId: check(body?.discordChannels?.fleetOrderCategoryId, "Fleet Order Category ID"),
        communityGoalsCategoryId: check(body?.discordChannels?.communityGoalsCategoryId, "Community Goals Category ID"),
        marketChannelId: check(body?.discordChannels?.marketChannelId, "Market Channel ID"),
      },
      discordRoles: {
        driverRoleId: check(body?.discordRoles?.driverRoleId, "Driver Role ID"),
        internRoleId: check(body?.discordRoles?.internRoleId, "Intern Role ID"),
        managerRoleId: check(body?.discordRoles?.managerRoleId, "Manager Role ID"),
        nismaraPlusRoleId: check(body?.discordRoles?.nismaraPlusRoleId, "Nismara+ Role ID"),
        lottoRoleId: check(body?.discordRoles?.lottoRoleId, "Lotto Role ID"),
        marketPingRoleId: check(body?.discordRoles?.marketPingRoleId, "Market Ping Role ID"),
        staffHrRoleId: check(body?.discordRoles?.staffHrRoleId, "Staff HR Role ID"),
        staffOperationalRoleId: check(body?.discordRoles?.staffOperationalRoleId, "Staff Operational Role ID"),
        staffGeneralManagerRoleId: check(body?.discordRoles?.staffGeneralManagerRoleId, "Staff General Manager Role ID"),
        staffDeputyRoleId: check(body?.discordRoles?.staffDeputyRoleId, "Staff Deputy Role ID"),
        staffDirectorRoleId: check(body?.discordRoles?.staffDirectorRoleId, "Staff Director Role ID"),
        storingHeadRoleId: check(body?.discordRoles?.storingHeadRoleId, "Head of Storing Role ID"),
        storingStaffRoleId: check(body?.discordRoles?.storingStaffRoleId, "Staff of Storing Role ID"),
        storingMemberRoleId: check(body?.discordRoles?.storingMemberRoleId, "Member Divisi Storing Role ID"),
      },
      features: (() => {
        const rawMode = body?.features?.seasonTheme;
        const seasonTheme: SeasonThemeMode =
          rawMode === "none" || rawMode === "halloween" || rawMode === "christmas_new_year"
            ? rawMode
            : body?.features?.halloweenTheme
              ? "halloween"
              : "none";

        const rawRewind = body?.features?.rewind2026 || {};
        const rewindEnabled =
          typeof rawRewind.enabled === "boolean" ? rawRewind.enabled : true;

        let rewindReleaseAt = DEFAULT_REWIND_2026_RELEASE_AT;
        if (typeof rawRewind.releaseAt === "string" && rawRewind.releaseAt.trim()) {
          const parsed = new Date(rawRewind.releaseAt.trim());
          if (Number.isNaN(parsed.getTime())) {
            errors.push("Jadwal rilis Rewind 2026 tidak valid.");
          } else {
            rewindReleaseAt = rawRewind.releaseAt.trim();
          }
        }

        let rewindMusicUrl = "";
        if (typeof rawRewind.musicUrl === "string" && rawRewind.musicUrl.trim()) {
          const m = rawRewind.musicUrl.trim();
          if (m.startsWith("/") || m.startsWith("https://") || m.startsWith("http://")) {
            rewindMusicUrl = m;
          } else {
            errors.push("URL musik Rewind 2026 harus diawali https:// atau /audio/...");
          }
        }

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
      storingUnit: parseStoringUnit(),
    };

    if (errors.length > 0) {
      return jsonNoCache({ error: errors.join(" "), details: errors }, { status: 400 });
    }

    const client = await clientPromise;
    const now = new Date();
    await client.db().collection("systemsettings").updateOne(
      { key: WEB_CONFIG_DB_KEY },
      {
        $set: {
          key: WEB_CONFIG_DB_KEY,
          value: nextConfig,
          description: "Konfigurasi dinamis website Nismara Transport (Discord Channel/Role ID, Owner IDs, Feature Flags)",
          updatedBy: String(actorId),
          updatedAt: now,
        },
        $setOnInsert: {
          createdAt: now,
        },
      },
      { upsert: true }
    );

    await invalidateWebConfigCache();
    revalidatePath("/", "layout");
    revalidatePath("/");
    revalidatePath("/dashboard");
    revalidatePath("/rewind/2026");
    revalidatePath("/dashboard/manage/data/web-config");
    revalidatePath("/dashboard/storing");
    revalidatePath("/dashboard/manage/fleet/service");
    revalidatePath("/dashboard/garage/fleet");

    return jsonNoCache({
      success: true,
      config: nextConfig,
      updatedAt: now.toISOString(),
    });
  } catch (error: any) {
    console.error("[PUT /api/manage/web-config] Error:", error);
    return jsonNoCache({ error: "Gagal menyimpan konfigurasi web." }, { status: 500 });
  }
}
