import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import clientPromise from "@/lib/mongodb";
import {
  WEB_CONFIG_DB_KEY,
  getWebConfig,
  invalidateWebConfigCache,
  type StoringBillingMode,
} from "@/lib/webConfig";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import { checkRateLimit } from "@/lib/rateLimit";
import { jsonNoCache } from "@/lib/antiCache";
import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

/**
 * Pengaturan operasional Divisi Storing Unit oleh Head of Storing (serta Manager/Owner):
 * - Tarif aktif (wajib berada dalam plafon Min-Max `pricingBounds` dari WebConfig!)
 * - Kebijakan Self-Storing (`allowed`, `payoutPercent`, `policyNote`)
 * - Kuota harian kru (`dailyOrderLimitPerCrew`), SLA Reminder Hours, Stale Alert Hours
 * Setiap perubahan dicatat ke `settingsAuditLog`.
 */
export async function PATCH(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const actorId = String(session.user.discordId);
    if (!checkRateLimit(actorId, "storing-settings", 2000)) {
      return jsonNoCache(
        { error: "Terlalu banyak permintaan. Mohon tunggu sesaat." },
        { status: 429 }
      );
    }

    const access = await getStoringAccessForUser(actorId, session.user.role);
    if (!access.canEditOperationalSettings) {
      return jsonNoCache(
        { error: "Hanya Head of Storing atau Owner yang dapat mengubah pengaturan operasional divisi." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const note = String(body?.note || "").trim().slice(0, 250);

    const cfg = await getWebConfig(true);
    const prev = cfg.storingUnit;
    const bounds = prev.pricingBounds;
    const errors: string[] = [];
    const changes: string[] = [];

    // 0. Default Billing / Subsidy Mode (Head of Storing authority)
    let nextBillingMode: StoringBillingMode = prev.billingMode;
    let nextDriverSharePercent = prev.driverSharePercent;
    const BILLING_LABELS: Record<StoringBillingMode, string> = {
      driver_pays: "Ditanggung Driver",
      company_subsidized: "Subsidi Perusahaan (100%)",
      split: "Bagi Biaya (Split)",
    };

    if (body?.billingMode !== undefined) {
      if (
        body.billingMode !== "driver_pays" &&
        body.billingMode !== "company_subsidized" &&
        body.billingMode !== "split"
      ) {
        errors.push("Mode pembiayaan default tidak valid.");
      } else {
        nextBillingMode = body.billingMode;
        if (nextBillingMode !== prev.billingMode) {
          changes.push(
            `Mode Pembiayaan ${BILLING_LABELS[prev.billingMode]} -> ${BILLING_LABELS[nextBillingMode]}`
          );
        }
      }
    }

    if (body?.driverSharePercent !== undefined) {
      const share = Math.round(Number(body.driverSharePercent));
      if (!Number.isFinite(share) || share < 0 || share > 100) {
        errors.push("Porsi dibayar driver harus antara 0 sampai 100%.");
      } else {
        nextDriverSharePercent = share;
        if (share !== prev.driverSharePercent) {
          changes.push(
            `Porsi Driver (Split) ${prev.driverSharePercent}% -> ${share}% (Subsidi ${100 - share}%)`
          );
        }
      }
    }

    // 1. Pricing within Owner/Manager Min-Max guardrails
    const nextPricing = { ...prev.pricing };
    if (body?.pricing && typeof body.pricing === "object") {
      const checkBound = (
        val: unknown,
        min: number,
        max: number,
        label: string,
        isInt = true
      ): number | null => {
        if (val === undefined) return null;
        const n = Number(val);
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

      const mb = checkBound(
        body.pricing.maintenanceBaseFee,
        bounds.maintenanceBaseMin,
        bounds.maintenanceBaseMax,
        "Base Fee Servis"
      );
      if (mb !== null && mb !== prev.pricing.maintenanceBaseFee) {
        changes.push(`Base Servis ${prev.pricing.maintenanceBaseFee} -> ${mb} NC`);
        nextPricing.maintenanceBaseFee = mb;
      }

      const mr = checkBound(
        body.pricing.maintenanceRatePerKm,
        bounds.maintenanceRateMin,
        bounds.maintenanceRateMax,
        "Tarif/km Servis",
        false
      );
      if (mr !== null && mr !== prev.pricing.maintenanceRatePerKm) {
        changes.push(`Rate Servis ${prev.pricing.maintenanceRatePerKm} -> ${mr} NC/km`);
        nextPricing.maintenanceRatePerKm = mr;
      }

      const mm = checkBound(
        body.pricing.maintenanceMaxFee,
        0,
        bounds.maxFeeCapLimit,
        "Batas Maksimal Servis"
      );
      if (mm !== null && mm !== prev.pricing.maintenanceMaxFee) {
        changes.push(`Maks Servis ${prev.pricing.maintenanceMaxFee} -> ${mm} NC`);
        nextPricing.maintenanceMaxFee = mm;
      }

      const tb = checkBound(
        body.pricing.towingBaseFee,
        bounds.towingBaseMin,
        bounds.towingBaseMax,
        "Base Fee Towing"
      );
      if (tb !== null && tb !== prev.pricing.towingBaseFee) {
        changes.push(`Base Towing ${prev.pricing.towingBaseFee} -> ${tb} NC`);
        nextPricing.towingBaseFee = tb;
      }

      const tr = checkBound(
        body.pricing.towingRatePerKm,
        bounds.towingRateMin,
        bounds.towingRateMax,
        "Tarif/km Towing",
        false
      );
      if (tr !== null && tr !== prev.pricing.towingRatePerKm) {
        changes.push(`Rate Towing ${prev.pricing.towingRatePerKm} -> ${tr} NC/km`);
        nextPricing.towingRatePerKm = tr;
      }

      const tm = checkBound(
        body.pricing.towingMaxFee,
        0,
        bounds.maxFeeCapLimit,
        "Batas Maksimal Towing"
      );
      if (tm !== null && tm !== prev.pricing.towingMaxFee) {
        changes.push(`Maks Towing ${prev.pricing.towingMaxFee} -> ${tm} NC`);
        nextPricing.towingMaxFee = tm;
      }
    }

    // 2. Self-Storing Policy (100% Head of Storing authority)
    const now = new Date();
    const nextSelf = { ...prev.selfStoring };
    if (body?.selfStoring && typeof body.selfStoring === "object") {
      if (typeof body.selfStoring.allowed === "boolean") {
        if (body.selfStoring.allowed !== prev.selfStoring.allowed) {
          changes.push(
            `Self-Storing ${body.selfStoring.allowed ? "Diizinkan" : "Dilarang"}`
          );
        }
        nextSelf.allowed = body.selfStoring.allowed;
      }
      if (body.selfStoring.payoutPercent !== undefined) {
        const pct = Math.round(Number(body.selfStoring.payoutPercent));
        if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
          errors.push("Persentase pendapatan Self-Storing harus 0 - 100%.");
        } else {
          if (pct !== prev.selfStoring.payoutPercent) {
            changes.push(
              `Upah Self-Storing ${prev.selfStoring.payoutPercent}% -> ${pct}%`
            );
          }
          nextSelf.payoutPercent = pct;
        }
      }
      if (typeof body.selfStoring.policyNote === "string") {
        const cleanNote = body.selfStoring.policyNote.trim().slice(0, 300);
        if (cleanNote !== prev.selfStoring.policyNote) {
          changes.push("Catatan kebijakan Self-Storing diperbarui");
        }
        nextSelf.policyNote = cleanNote;
      }
      nextSelf.updatedByDiscordId = actorId;
      nextSelf.updatedAt = now.toISOString();
    }

    // 3. Rules (Daily quota, SLA reminder, stale claim alert)
    const nextRules = { ...prev.rules };
    if (body?.rules && typeof body.rules === "object") {
      if (body.rules.dailyOrderLimitPerCrew !== undefined) {
        const dl = Math.round(Number(body.rules.dailyOrderLimitPerCrew));
        if (!Number.isFinite(dl) || dl < 0 || dl > 50) {
          errors.push("Batas harian kru harus antara 0 (tanpa batas) sampai 50.");
        } else {
          if (dl !== prev.rules.dailyOrderLimitPerCrew) {
            changes.push(
              `Batas harian kru ${prev.rules.dailyOrderLimitPerCrew} -> ${dl}`
            );
          }
          nextRules.dailyOrderLimitPerCrew = dl;
        }
      }
      if (body.rules.slaReminderHours !== undefined) {
        const sla = Math.round(Number(body.rules.slaReminderHours));
        if (!Number.isFinite(sla) || sla < 1 || sla > 168) {
          errors.push("Batas pengingat SLA harus antara 1 sampai 168 jam.");
        } else {
          if (sla !== prev.rules.slaReminderHours) {
            changes.push(`SLA Reminder ${prev.rules.slaReminderHours}j -> ${sla}j`);
          }
          nextRules.slaReminderHours = sla;
        }
      }
      if (body.rules.staleClaimAlertHours !== undefined) {
        const stale = Math.round(Number(body.rules.staleClaimAlertHours));
        if (!Number.isFinite(stale) || stale < 1 || stale > 168) {
          errors.push("Batas flag Perlu Perhatian harus antara 1 sampai 168 jam.");
        } else {
          if (stale !== prev.rules.staleClaimAlertHours) {
            changes.push(
              `Alert Klaim Lama ${prev.rules.staleClaimAlertHours}j -> ${stale}j`
            );
          }
          nextRules.staleClaimAlertHours = stale;
        }
      }
    }

    if (errors.length > 0) {
      return jsonNoCache({ error: errors.join(" "), details: errors }, { status: 400 });
    }

    const auditEntry = {
      actorDiscordId: actorId,
      actorName: session.user.name || "Head of Storing",
      summary: changes.length > 0 ? changes.join("; ") : "Pengaturan disimpan ulang",
      note: note || undefined,
      at: now.toISOString(),
    };

    const nextConfig = {
      ...cfg,
      storingUnit: {
        ...prev,
        billingMode: nextBillingMode,
        driverSharePercent: nextDriverSharePercent,
        pricing: nextPricing,
        selfStoring: nextSelf,
        rules: nextRules,
        settingsAuditLog: [auditEntry, ...(prev.settingsAuditLog || [])].slice(0, 50),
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
    revalidatePath("/dashboard/manage/data/web-config");
    revalidatePath("/dashboard/garage/fleet");

    return jsonNoCache({
      success: true,
      storingUnit: nextConfig.storingUnit,
    });
  } catch (err: any) {
    console.error("[PATCH /api/storing/settings] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal menyimpan pengaturan Divisi Storing." },
      { status: 500 }
    );
  }
}
