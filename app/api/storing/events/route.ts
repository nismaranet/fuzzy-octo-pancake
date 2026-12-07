import crypto from "crypto";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import clientPromise from "@/lib/mongodb";
import {
  WEB_CONFIG_DB_KEY,
  getWebConfig,
  invalidateWebConfigCache,
  type StoringBillingMode,
  type StoringPricingBounds,
  type StoringTimedEvent,
} from "@/lib/webConfig";
import { resolveEffectiveStoringConfig } from "@/lib/storingEventsShared";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import { checkRateLimit } from "@/lib/rateLimit";
import { jsonNoCache } from "@/lib/antiCache";
import { parseWIBDate } from "@/lib/utils";
import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const MAX_TIMED_EVENTS = 50;

function validateEventPayload(
  body: any,
  bounds: StoringPricingBounds,
  existing?: StoringTimedEvent
): { event?: Omit<StoringTimedEvent, "id" | "createdByDiscordId" | "createdByName" | "createdAt" | "updatedAt">; errors: string[] } {
  const errors: string[] = [];

  const title = String(body?.title ?? existing?.title ?? "").trim().slice(0, 120);
  if (!title || title.length < 3) {
    errors.push("Judul event wajib diisi (minimal 3 karakter).");
  }

  const description = String(body?.description ?? existing?.description ?? "")
    .trim()
    .slice(0, 300);

  const enabled =
    typeof body?.enabled === "boolean"
      ? body.enabled
      : existing
        ? existing.enabled
        : true;

  let startsAtIso = existing?.startsAt || "";
  let endsAtIso = existing?.endsAt || "";
  let startDt: Date | null = null;
  let endDt: Date | null = null;

  try {
    const rawStart = body?.startsAt ?? existing?.startsAt;
    startDt = parseWIBDate(rawStart, false);
    startsAtIso = startDt.toISOString();
  } catch {
    errors.push("Tanggal mulai event tidak valid.");
  }

  try {
    const rawEnd = body?.endsAt ?? existing?.endsAt;
    endDt = parseWIBDate(rawEnd, true);
    endsAtIso = endDt.toISOString();
  } catch {
    errors.push("Tanggal selesai event tidak valid.");
  }

  if (startDt && endDt && endDt <= startDt) {
    errors.push("Waktu selesai event harus lebih akhir dari waktu mulai.");
  }

  const priorityRaw = Number(body?.priority ?? existing?.priority ?? 10);
  const priority = Number.isFinite(priorityRaw)
    ? Math.max(1, Math.min(100, Math.round(priorityRaw)))
    : 10;

  const overrideBilling = Boolean(
    body?.overrideBilling !== undefined ? body.overrideBilling : existing?.overrideBilling
  );
  const overridePricing = Boolean(
    body?.overridePricing !== undefined ? body.overridePricing : existing?.overridePricing
  );

  if (!overrideBilling && !overridePricing) {
    errors.push("Aktifkan minimal satu aturan: Mode Pembiayaan/Subsidi atau Tarif/Batas Cap.");
  }

  // Billing override
  let billingMode: StoringBillingMode = existing?.billingMode || "split";
  let driverSharePercent = existing?.driverSharePercent ?? 50;
  if (overrideBilling) {
    const bm = body?.billingMode ?? existing?.billingMode;
    if (bm !== "driver_pays" && bm !== "company_subsidized" && bm !== "split") {
      errors.push("Mode pembiayaan event tidak valid.");
    } else {
      billingMode = bm;
    }

    if (billingMode === "split") {
      const shareRaw = Number(body?.driverSharePercent ?? existing?.driverSharePercent ?? 50);
      if (!Number.isFinite(shareRaw) || shareRaw < 0 || shareRaw > 100) {
        errors.push("Porsi dibayar driver harus 0 sampai 100%.");
      } else {
        driverSharePercent = Math.round(shareRaw);
      }
    } else if (billingMode === "company_subsidized") {
      driverSharePercent = 0;
    } else {
      driverSharePercent = 100;
    }
  }

  // Pricing override
  const pricingMode: "multiplier" | "custom" =
    (body?.pricingMode ?? existing?.pricingMode) === "multiplier" ? "multiplier" : "custom";

  let priceMultiplier = existing?.priceMultiplier ?? 1;
  let maintenanceBaseFee: number | null = existing?.maintenanceBaseFee ?? null;
  let maintenanceRatePerKm: number | null = existing?.maintenanceRatePerKm ?? null;
  let maintenanceMaxFee: number | null = existing?.maintenanceMaxFee ?? null;
  let towingBaseFee: number | null = existing?.towingBaseFee ?? null;
  let towingRatePerKm: number | null = existing?.towingRatePerKm ?? null;
  let towingMaxFee: number | null = existing?.towingMaxFee ?? null;

  const checkOptionalBound = (
    rawVal: unknown,
    min: number,
    max: number,
    label: string,
    isInt = true
  ): number | null => {
    if (rawVal === null || rawVal === undefined || rawVal === "") return null;
    const n = Number(rawVal);
    if (!Number.isFinite(n)) {
      errors.push(`${label} harus berupa angka.`);
      return null;
    }
    const clean = isInt ? Math.round(n) : Number(n.toFixed(2));
    if (clean < min || clean > max) {
      errors.push(`${label} harus berada dalam plafon Manajemen (${min} - ${max}).`);
      return null;
    }
    return clean;
  };

  if (overridePricing) {
    if (pricingMode === "multiplier") {
      const multRaw = Number(body?.priceMultiplier ?? existing?.priceMultiplier ?? 1.25);
      if (!Number.isFinite(multRaw) || multRaw < 0.5 || multRaw > 2.5) {
        errors.push("Pengali tarif harus antara 0.50x (-50%) sampai 2.50x (+150%).");
      } else {
        priceMultiplier = Number(multRaw.toFixed(2));
      }
      // Optional custom caps when multiplier mode is active
      maintenanceBaseFee = null;
      maintenanceRatePerKm = null;
      towingBaseFee = null;
      towingRatePerKm = null;
      maintenanceMaxFee = checkOptionalBound(
        body?.maintenanceMaxFee,
        0,
        bounds.maxFeeCapLimit,
        "Batas Maksimal Servis"
      );
      towingMaxFee = checkOptionalBound(
        body?.towingMaxFee,
        0,
        bounds.maxFeeCapLimit,
        "Batas Maksimal Towing"
      );
    } else {
      priceMultiplier = 1;
      maintenanceBaseFee = checkOptionalBound(
        body?.maintenanceBaseFee,
        bounds.maintenanceBaseMin,
        bounds.maintenanceBaseMax,
        "Base Fee Servis"
      );
      maintenanceRatePerKm = checkOptionalBound(
        body?.maintenanceRatePerKm,
        bounds.maintenanceRateMin,
        bounds.maintenanceRateMax,
        "Tarif/km Servis",
        false
      );
      maintenanceMaxFee = checkOptionalBound(
        body?.maintenanceMaxFee,
        0,
        bounds.maxFeeCapLimit,
        "Batas Maksimal Servis"
      );
      towingBaseFee = checkOptionalBound(
        body?.towingBaseFee,
        bounds.towingBaseMin,
        bounds.towingBaseMax,
        "Base Fee Towing"
      );
      towingRatePerKm = checkOptionalBound(
        body?.towingRatePerKm,
        bounds.towingRateMin,
        bounds.towingRateMax,
        "Tarif/km Towing",
        false
      );
      towingMaxFee = checkOptionalBound(
        body?.towingMaxFee,
        0,
        bounds.maxFeeCapLimit,
        "Batas Maksimal Towing"
      );

      if (
        maintenanceBaseFee === null &&
        maintenanceRatePerKm === null &&
        maintenanceMaxFee === null &&
        towingBaseFee === null &&
        towingRatePerKm === null &&
        towingMaxFee === null
      ) {
        errors.push("Isi minimal satu nilai tarif atau batas cap pada mode Tarif Khusus.");
      }
    }
  } else {
    priceMultiplier = 1;
    maintenanceBaseFee = null;
    maintenanceRatePerKm = null;
    maintenanceMaxFee = null;
    towingBaseFee = null;
    towingRatePerKm = null;
    towingMaxFee = null;
  }

  if (errors.length > 0) return { errors };

  return {
    errors: [],
    event: {
      title,
      description,
      enabled,
      startsAt: startsAtIso,
      endsAt: endsAtIso,
      priority,
      overrideBilling,
      billingMode,
      driverSharePercent,
      overridePricing,
      pricingMode,
      priceMultiplier,
      maintenanceBaseFee,
      maintenanceRatePerKm,
      maintenanceMaxFee,
      towingBaseFee,
      towingRatePerKm,
      towingMaxFee,
    },
  };
}

async function saveTimedEvents(
  actorId: string,
  actorName: string,
  nextEvents: StoringTimedEvent[],
  auditSummary: string
) {
  const cfg = await getWebConfig(true);
  const now = new Date();
  const auditEntry = {
    actorDiscordId: actorId,
    actorName,
    summary: auditSummary,
    at: now.toISOString(),
  };

  const nextConfig = {
    ...cfg,
    storingUnit: {
      ...cfg.storingUnit,
      timedEvents: nextEvents.slice(0, MAX_TIMED_EVENTS),
      settingsAuditLog: [auditEntry, ...(cfg.storingUnit.settingsAuditLog || [])].slice(0, 50),
    },
  };

  const client = await clientPromise;
  await client.db().collection("systemsettings").updateOne(
    { key: WEB_CONFIG_DB_KEY },
    {
      $set: {
        key: WEB_CONFIG_DB_KEY,
        value: nextConfig,
        updatedBy: actorId,
        updatedAt: now,
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true }
  );

  await invalidateWebConfigCache();
  revalidatePath("/dashboard/storing");
  revalidatePath("/dashboard/garage/fleet");
  revalidatePath("/dashboard/manage/data/web-config");

  return nextConfig.storingUnit;
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const access = await getStoringAccessForUser(
      String(session.user.discordId),
      session.user.role
    );
    if (!access.canAccessPortal) {
      return jsonNoCache({ error: "Akses khusus anggota Divisi Storing Unit." }, { status: 403 });
    }

    const cfg = await getWebConfig(true);
    const effective = resolveEffectiveStoringConfig(cfg.storingUnit, new Date());

    return jsonNoCache({
      success: true,
      timedEvents: cfg.storingUnit.timedEvents || [],
      effective,
    });
  } catch (err: any) {
    console.error("[GET /api/storing/events] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal memuat daftar event Storing." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const actorId = String(session.user.discordId);
    if (!checkRateLimit(actorId, "storing-events", 1500)) {
      return jsonNoCache({ error: "Terlalu banyak permintaan. Mohon tunggu sesaat." }, { status: 429 });
    }

    const access = await getStoringAccessForUser(actorId, session.user.role);
    if (!access.canManageTimedEvents) {
      return jsonNoCache(
        { error: "Hanya Staff of Storing, Head of Storing, atau Owner yang dapat membuat Timed Event." },
        { status: 403 }
      );
    }

    const cfg = await getWebConfig(true);
    const prevEvents = cfg.storingUnit.timedEvents || [];
    if (prevEvents.length >= MAX_TIMED_EVENTS) {
      return jsonNoCache(
        { error: `Maksimal ${MAX_TIMED_EVENTS} jadwal event tersimpan. Hapus event lama terlebih dahulu.` },
        { status: 400 }
      );
    }

    const body = await request.json();
    const { event, errors } = validateEventPayload(body, cfg.storingUnit.pricingBounds);
    if (errors.length > 0 || !event) {
      return jsonNoCache({ error: errors.join(" "), details: errors }, { status: 400 });
    }

    const nowIso = new Date().toISOString();
    const actorName = session.user.name || "Staff Storing";
    const created: StoringTimedEvent = {
      id: `ste_${crypto.randomBytes(6).toString("hex")}`,
      ...event,
      createdByDiscordId: actorId,
      createdByName: actorName,
      updatedByDiscordId: actorId,
      updatedByName: actorName,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const nextStoringUnit = await saveTimedEvents(
      actorId,
      actorName,
      [created, ...prevEvents],
      `Timed Event dibuat: "${created.title}"`
    );

    return jsonNoCache({
      success: true,
      event: created,
      timedEvents: nextStoringUnit.timedEvents,
    });
  } catch (err: any) {
    console.error("[POST /api/storing/events] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal membuat Timed Event Storing." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const actorId = String(session.user.discordId);
    if (!checkRateLimit(actorId, "storing-events", 1500)) {
      return jsonNoCache({ error: "Terlalu banyak permintaan. Mohon tunggu sesaat." }, { status: 429 });
    }

    const access = await getStoringAccessForUser(actorId, session.user.role);
    if (!access.canManageTimedEvents) {
      return jsonNoCache(
        { error: "Hanya Staff of Storing, Head of Storing, atau Owner yang dapat mengubah Timed Event." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const eventId = String(body?.id || "").trim();
    if (!eventId) {
      return jsonNoCache({ error: "ID event wajib diisi." }, { status: 400 });
    }

    const cfg = await getWebConfig(true);
    const prevEvents = cfg.storingUnit.timedEvents || [];
    const idx = prevEvents.findIndex((e) => e.id === eventId);
    if (idx === -1) {
      return jsonNoCache({ error: "Timed Event tidak ditemukan." }, { status: 404 });
    }

    const existing = prevEvents[idx];
    const nowIso = new Date().toISOString();
    const actorName = session.user.name || "Staff Storing";

    // Fast toggle path
    if (body?.toggleOnly === true && typeof body?.enabled === "boolean") {
      const updated: StoringTimedEvent = {
        ...existing,
        enabled: body.enabled,
        updatedByDiscordId: actorId,
        updatedByName: actorName,
        updatedAt: nowIso,
      };
      const nextEvents = [...prevEvents];
      nextEvents[idx] = updated;
      const nextStoringUnit = await saveTimedEvents(
        actorId,
        actorName,
        nextEvents,
        `Timed Event "${updated.title}" ${updated.enabled ? "diaktifkan" : "dinonaktifkan"}`
      );
      return jsonNoCache({
        success: true,
        event: updated,
        timedEvents: nextStoringUnit.timedEvents,
      });
    }

    const { event, errors } = validateEventPayload(body, cfg.storingUnit.pricingBounds, existing);
    if (errors.length > 0 || !event) {
      return jsonNoCache({ error: errors.join(" "), details: errors }, { status: 400 });
    }

    const updated: StoringTimedEvent = {
      ...existing,
      ...event,
      id: existing.id,
      createdByDiscordId: existing.createdByDiscordId,
      createdByName: existing.createdByName,
      createdAt: existing.createdAt,
      updatedByDiscordId: actorId,
      updatedByName: actorName,
      updatedAt: nowIso,
    };

    const nextEvents = [...prevEvents];
    nextEvents[idx] = updated;
    const nextStoringUnit = await saveTimedEvents(
      actorId,
      actorName,
      nextEvents,
      `Timed Event diperbarui: "${updated.title}"`
    );

    return jsonNoCache({
      success: true,
      event: updated,
      timedEvents: nextStoringUnit.timedEvents,
    });
  } catch (err: any) {
    console.error("[PATCH /api/storing/events] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal memperbarui Timed Event Storing." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const actorId = String(session.user.discordId);
    if (!checkRateLimit(actorId, "storing-events", 1500)) {
      return jsonNoCache({ error: "Terlalu banyak permintaan. Mohon tunggu sesaat." }, { status: 429 });
    }

    const access = await getStoringAccessForUser(actorId, session.user.role);
    if (!access.canManageTimedEvents) {
      return jsonNoCache(
        { error: "Hanya Staff of Storing, Head of Storing, atau Owner yang dapat menghapus Timed Event." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const eventId = String(searchParams.get("id") || "").trim();
    if (!eventId) {
      return jsonNoCache({ error: "Parameter id event wajib diisi." }, { status: 400 });
    }

    const cfg = await getWebConfig(true);
    const prevEvents = cfg.storingUnit.timedEvents || [];
    const target = prevEvents.find((e) => e.id === eventId);
    if (!target) {
      return jsonNoCache({ error: "Timed Event tidak ditemukan." }, { status: 404 });
    }

    const actorName = session.user.name || "Staff Storing";
    const nextEvents = prevEvents.filter((e) => e.id !== eventId);
    const nextStoringUnit = await saveTimedEvents(
      actorId,
      actorName,
      nextEvents,
      `Timed Event dihapus: "${target.title}"`
    );

    return jsonNoCache({
      success: true,
      timedEvents: nextStoringUnit.timedEvents,
    });
  } catch (err: any) {
    console.error("[DELETE /api/storing/events] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal menghapus Timed Event Storing." },
      { status: 500 }
    );
  }
}
