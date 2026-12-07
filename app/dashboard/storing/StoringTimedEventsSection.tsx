"use client";

import React, { useMemo, useState } from "react";
import {
  CalendarClock,
  Plus,
  Pencil,
  Trash2,
  Power,
  Sparkles,
  Loader2,
  X,
  TrendingUp,
  Percent,
} from "lucide-react";
import { NO_CACHE_FETCH_OPTIONS } from "@/lib/antiCache";
import { showAlert, showConfirm } from "@/lib/dialog";
import { formatWIBDateTimeLocal } from "@/lib/utils";
import type { StoringBillingMode, StoringTimedEvent, StoringUnitConfig } from "@/lib/webConfig";
import {
  getTimedEventStatus,
  resolveEffectiveStoringConfig,
  type StoringTimedEventPricingMode,
} from "@/lib/storingEventsShared";

function fmtWIB(d?: string | null) {
  if (!d) return "-";
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return "-";
  return (
    dt.toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }) + " WIB"
  );
}

interface EventFormState {
  id?: string;
  title: string;
  description: string;
  enabled: boolean;
  startsAt: string;
  endsAt: string;
  priority: number;
  overrideBilling: boolean;
  billingMode: StoringBillingMode;
  driverSharePercent: number;
  overridePricing: boolean;
  pricingMode: StoringTimedEventPricingMode;
  priceMultiplier: number;
  maintenanceBaseFee: string;
  maintenanceRatePerKm: string;
  maintenanceMaxFee: string;
  towingBaseFee: string;
  towingRatePerKm: string;
  towingMaxFee: string;
}

function buildInitialForm(ev?: StoringTimedEvent | null): EventFormState {
  if (ev) {
    return {
      id: ev.id,
      title: ev.title,
      description: ev.description || "",
      enabled: ev.enabled,
      startsAt: formatWIBDateTimeLocal(ev.startsAt),
      endsAt: formatWIBDateTimeLocal(ev.endsAt),
      priority: ev.priority ?? 10,
      overrideBilling: Boolean(ev.overrideBilling),
      billingMode: ev.billingMode || "split",
      driverSharePercent: ev.driverSharePercent ?? 50,
      overridePricing: Boolean(ev.overridePricing),
      pricingMode: ev.pricingMode || "multiplier",
      priceMultiplier: ev.priceMultiplier ?? 1.25,
      maintenanceBaseFee: ev.maintenanceBaseFee != null ? String(ev.maintenanceBaseFee) : "",
      maintenanceRatePerKm: ev.maintenanceRatePerKm != null ? String(ev.maintenanceRatePerKm) : "",
      maintenanceMaxFee: ev.maintenanceMaxFee != null ? String(ev.maintenanceMaxFee) : "",
      towingBaseFee: ev.towingBaseFee != null ? String(ev.towingBaseFee) : "",
      towingRatePerKm: ev.towingRatePerKm != null ? String(ev.towingRatePerKm) : "",
      towingMaxFee: ev.towingMaxFee != null ? String(ev.towingMaxFee) : "",
    };
  }
  const now = new Date();
  const in3Days = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
  return {
    title: "",
    description: "",
    enabled: true,
    startsAt: formatWIBDateTimeLocal(now),
    endsAt: formatWIBDateTimeLocal(in3Days),
    priority: 10,
    overrideBilling: true,
    billingMode: "split",
    driverSharePercent: 50,
    overridePricing: false,
    pricingMode: "multiplier",
    priceMultiplier: 1.25,
    maintenanceBaseFee: "",
    maintenanceRatePerKm: "",
    maintenanceMaxFee: "",
    towingBaseFee: "",
    towingRatePerKm: "",
    towingMaxFee: "",
  };
}

export default function StoringTimedEventsSection({
  config,
  onRefreshBoard,
}: {
  config: StoringUnitConfig | null;
  onRefreshBoard: () => Promise<void>;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<EventFormState>(() => buildInitialForm(null));
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const events = useMemo(() => config?.timedEvents || [], [config]);
  const bounds = config?.pricingBounds;

  const effectiveNow = useMemo(() => {
    if (!config) return null;
    return resolveEffectiveStoringConfig(config, new Date());
  }, [config]);

  const openCreate = () => {
    setForm(buildInitialForm(null));
    setModalOpen(true);
  };

  const openEdit = (ev: StoringTimedEvent) => {
    setForm(buildInitialForm(ev));
    setModalOpen(true);
  };

  const parseOptNum = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return null;
    const n = Number(clean);
    return Number.isFinite(n) ? n : null;
  };

  // Sample simulation for 1,000 km maintenance trip under current form settings
  const samplePreview = useMemo(() => {
    if (!config) return null;
    const basePricing = config.pricing;
    let baseFee = basePricing.maintenanceBaseFee;
    let rate = basePricing.maintenanceRatePerKm;
    let maxFee = basePricing.maintenanceMaxFee;

    if (form.overridePricing) {
      if (form.pricingMode === "multiplier") {
        const mult = Math.max(0.5, Math.min(2.5, Number(form.priceMultiplier) || 1));
        baseFee = Math.round(baseFee * mult);
        rate = Number((rate * mult).toFixed(2));
        const customCap = parseOptNum(form.maintenanceMaxFee);
        maxFee = customCap !== null ? customCap : maxFee > 0 ? Math.round(maxFee * mult) : 0;
        if (bounds?.maxFeeCapLimit && maxFee > bounds.maxFeeCapLimit) {
          maxFee = bounds.maxFeeCapLimit;
        }
      } else {
        const b = parseOptNum(form.maintenanceBaseFee);
        const r = parseOptNum(form.maintenanceRatePerKm);
        const m = parseOptNum(form.maintenanceMaxFee);
        if (b !== null) baseFee = b;
        if (r !== null) rate = r;
        if (m !== null) maxFee = m;
      }
    }

    let total = Math.round(baseFee + 1000 * rate);
    if (maxFee > 0) total = Math.min(total, maxFee);

    const mode = form.overrideBilling ? form.billingMode : config.billingMode;
    const share = form.overrideBilling ? form.driverSharePercent : config.driverSharePercent;

    let driverPays = total;
    let companyPays = 0;
    if (mode === "company_subsidized") {
      driverPays = 0;
      companyPays = total;
    } else if (mode === "split") {
      const clamped = Math.max(0, Math.min(100, share));
      driverPays = Math.round((total * clamped) / 100);
      companyPays = Math.max(0, total - driverPays);
    }

    return { total, driverPays, companyPays };
  }, [config, form, bounds]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || form.title.trim().length < 3) {
      await showAlert("Judul event minimal 3 karakter.");
      return;
    }
    if (!form.startsAt || !form.endsAt) {
      await showAlert("Waktu mulai dan waktu selesai wajib diisi.");
      return;
    }
    if (new Date(`${form.endsAt}:00+07:00`) <= new Date(`${form.startsAt}:00+07:00`)) {
      await showAlert("Waktu selesai harus lebih akhir dari waktu mulai.");
      return;
    }
    if (!form.overrideBilling && !form.overridePricing) {
      await showAlert("Aktifkan minimal satu aturan: Mode Pembiayaan/Subsidi atau Tarif/Batas Cap.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...(form.id ? { id: form.id } : {}),
        title: form.title.trim(),
        description: form.description.trim(),
        enabled: form.enabled,
        startsAt: form.startsAt,
        endsAt: form.endsAt,
        priority: Number(form.priority) || 10,
        overrideBilling: form.overrideBilling,
        billingMode: form.billingMode,
        driverSharePercent: Number(form.driverSharePercent),
        overridePricing: form.overridePricing,
        pricingMode: form.pricingMode,
        priceMultiplier: Number(form.priceMultiplier),
        maintenanceBaseFee: parseOptNum(form.maintenanceBaseFee),
        maintenanceRatePerKm: parseOptNum(form.maintenanceRatePerKm),
        maintenanceMaxFee: parseOptNum(form.maintenanceMaxFee),
        towingBaseFee: parseOptNum(form.towingBaseFee),
        towingRatePerKm: parseOptNum(form.towingRatePerKm),
        towingMaxFee: parseOptNum(form.towingMaxFee),
      };

      const res = await fetch("/api/storing/events", {
        method: form.id ? "PATCH" : "POST",
        ...NO_CACHE_FETCH_OPTIONS,
        headers: {
          ...NO_CACHE_FETCH_OPTIONS.headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menyimpan Timed Event.");

      setModalOpen(false);
      await onRefreshBoard();
      await showAlert(
        form.id ? "Timed Event berhasil diperbarui." : "Timed Event baru berhasil dijadwalkan."
      );
    } catch (err: any) {
      await showAlert(err?.message || "Gagal menyimpan Timed Event.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (ev: StoringTimedEvent) => {
    setBusyId(ev.id);
    try {
      const res = await fetch("/api/storing/events", {
        method: "PATCH",
        ...NO_CACHE_FETCH_OPTIONS,
        headers: {
          ...NO_CACHE_FETCH_OPTIONS.headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id: ev.id, toggleOnly: true, enabled: !ev.enabled }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal mengubah status event.");
      await onRefreshBoard();
    } catch (err: any) {
      await showAlert(err?.message || "Gagal mengubah status event.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (ev: StoringTimedEvent) => {
    const ok = await showConfirm(
      `Hapus jadwal event "${ev.title}"? Jika sedang berjalan, tarif dan subsidi akan otomatis kembali ke nilai default.`,
      "Hapus Timed Event"
    );
    if (!ok) return;
    setBusyId(ev.id);
    try {
      const res = await fetch(`/api/storing/events?id=${encodeURIComponent(ev.id)}`, {
        method: "DELETE",
        ...NO_CACHE_FETCH_OPTIONS,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menghapus event.");
      await onRefreshBoard();
      await showAlert("Timed Event berhasil dihapus.");
    } catch (err: any) {
      await showAlert(err?.message || "Gagal menghapus event.");
    } finally {
      setBusyId(null);
    }
  };

  const subsidyPercent = Math.max(0, Math.min(100, 100 - Number(form.driverSharePercent || 0)));

  return (
    <div className="space-y-4">
      {/* Effective Live Status Card */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <CalendarClock size={16} className="text-primary" />
              Event Terjadwal Tarif &amp; Subsidi Storing
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Staff &amp; Head of Storing dapat menjadwalkan kenaikan tarif, penyesuaian batas cap, atau promo subsidi perusahaan pada rentang tanggal WIB tertentu. Setelah jadwal berakhir, sistem otomatis kembali ke aturan default.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 shrink-0 cursor-pointer"
          >
            <Plus size={14} /> Buat Event Baru
          </button>
        </div>

        {effectiveNow && (
          <div className="rounded-xl border border-border/70 bg-background/60 p-3.5 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <p className="text-[11px] text-muted-foreground">Pembiayaan Berlaku Saat Ini</p>
              <p className="font-bold text-foreground mt-0.5">
                {effectiveNow.billingMode === "company_subsidized"
                  ? "Subsidi Perusahaan (100%)"
                  : effectiveNow.billingMode === "split"
                    ? `Bagi Biaya (Driver ${effectiveNow.driverSharePercent}% • Subsidi ${100 - effectiveNow.driverSharePercent}%)`
                    : "Ditanggung Driver (100%)"}
              </p>
              {effectiveNow.activeBillingEvent ? (
                <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400 font-semibold mt-0.5">
                  <Sparkles size={10} /> Event: {effectiveNow.activeBillingEvent.title}
                </span>
              ) : (
                <span className="text-[10px] text-muted-foreground">Mengikuti nilai default</span>
              )}
            </div>

            <div>
              <p className="text-[11px] text-muted-foreground">Tarif Servis Efektif</p>
              <p className="font-bold text-foreground mt-0.5">
                {effectiveNow.pricing.maintenanceBaseFee.toLocaleString("id-ID")} NC +{" "}
                {effectiveNow.pricing.maintenanceRatePerKm} NC/km
                {effectiveNow.pricing.maintenanceMaxFee > 0
                  ? ` (Cap ${effectiveNow.pricing.maintenanceMaxFee.toLocaleString("id-ID")})`
                  : " (Tanpa Cap)"}
              </p>
              {effectiveNow.activePricingEvent ? (
                <span className="inline-flex items-center gap-1 text-[10px] text-amber-400 font-semibold mt-0.5">
                  <TrendingUp size={10} /> Event: {effectiveNow.activePricingEvent.title}
                </span>
              ) : (
                <span className="text-[10px] text-muted-foreground">Mengikuti nilai default</span>
              )}
            </div>

            <div>
              <p className="text-[11px] text-muted-foreground">Tarif Towing Efektif</p>
              <p className="font-bold text-foreground mt-0.5">
                {effectiveNow.pricing.towingBaseFee.toLocaleString("id-ID")} NC +{" "}
                {effectiveNow.pricing.towingRatePerKm} NC/km
                {effectiveNow.pricing.towingMaxFee > 0
                  ? ` (Cap ${effectiveNow.pricing.towingMaxFee.toLocaleString("id-ID")})`
                  : " (Tanpa Cap)"}
              </p>
              <span className="text-[10px] text-muted-foreground">
                {effectiveNow.activeEvents.length > 0
                  ? `${effectiveNow.activeEvents.length} event sedang aktif`
                  : "Tidak ada event aktif saat ini"}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Events List */}
      <div className="space-y-2.5">
        {events.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/50 p-8 text-center space-y-2">
            <CalendarClock size={26} className="mx-auto text-muted-foreground" />
            <p className="text-sm font-semibold text-foreground">
              Belum ada jadwal Timed Event Storing
            </p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              Buat event pertama Anda untuk mengatur promo subsidi perusahaan atau penyesuaian tarif dan batas cap Storing pada periode tertentu.
            </p>
          </div>
        ) : (
          events.map((ev) => {
            const status = getTimedEventStatus(ev);
            const statusStyle =
              status === "active"
                ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                : status === "upcoming"
                  ? "bg-sky-500/15 text-sky-400 border-sky-500/30"
                  : status === "ended"
                    ? "bg-muted text-muted-foreground border-border"
                    : "bg-amber-500/15 text-amber-400 border-amber-500/30";
            const statusLabel =
              status === "active"
                ? "Sedang Aktif"
                : status === "upcoming"
                  ? "Terjadwal"
                  : status === "ended"
                    ? "Berakhir"
                    : "Nonaktif";

            return (
              <div
                key={ev.id}
                className="rounded-2xl border border-border bg-card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${statusStyle}`}
                    >
                      {statusLabel}
                    </span>
                    <h4 className="text-sm font-bold text-foreground truncate">{ev.title}</h4>
                    <span className="text-[10px] px-2 py-0.5 rounded-md bg-muted text-muted-foreground font-mono">
                      Prioritas {ev.priority}
                    </span>
                  </div>

                  {ev.description && (
                    <p className="text-xs text-muted-foreground">{ev.description}</p>
                  )}

                  <p className="text-[11px] text-muted-foreground">
                    Periode: <strong className="text-foreground">{fmtWIB(ev.startsAt)}</strong> s/d{" "}
                    <strong className="text-foreground">{fmtWIB(ev.endsAt)}</strong> • Oleh{" "}
                    <span className="text-foreground">{ev.createdByName}</span>
                  </p>

                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {ev.overrideBilling && (
                      <span className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 font-medium">
                        <Percent size={11} />
                        {ev.billingMode === "company_subsidized"
                          ? "Subsidi Perusahaan 100%"
                          : ev.billingMode === "split"
                            ? `Subsidi ${100 - (ev.driverSharePercent ?? 50)}% (Driver ${ev.driverSharePercent ?? 50}%)`
                            : "Ditanggung Driver 100%"}
                      </span>
                    )}
                    {ev.overridePricing && (
                      <span className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-300 font-medium">
                        <TrendingUp size={11} />
                        {ev.pricingMode === "multiplier"
                          ? `Tarif ${Number(ev.priceMultiplier ?? 1).toFixed(2)}x (${Math.round((Number(ev.priceMultiplier ?? 1) - 1) * 100) >= 0 ? "+" : ""}${Math.round((Number(ev.priceMultiplier ?? 1) - 1) * 100)}%)`
                          : "Tarif & Cap Khusus"}
                        {ev.maintenanceMaxFee != null &&
                          ` • Cap Servis ${ev.maintenanceMaxFee.toLocaleString("id-ID")}`}
                        {ev.towingMaxFee != null &&
                          ` • Cap Towing ${ev.towingMaxFee.toLocaleString("id-ID")}`}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === ev.id}
                    onClick={() => handleToggle(ev)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                      ev.enabled
                        ? "border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
                        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                    }`}
                  >
                    <Power size={13} />
                    {ev.enabled ? "Nonaktifkan" : "Aktifkan"}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === ev.id}
                    onClick={() => openEdit(ev)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground cursor-pointer"
                  >
                    <Pencil size={13} /> Edit
                  </button>
                  <button
                    type="button"
                    disabled={busyId === ev.id}
                    onClick={() => handleDelete(ev)}
                    className="inline-flex items-center justify-center p-2 rounded-xl border border-red-500/30 bg-red-500/10 text-red-400 hover:bg-red-500/20 cursor-pointer"
                    aria-label="Hapus event"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-border bg-card p-5 space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  {form.id ? "Edit Timed Event Storing" : "Buat Timed Event Storing"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Semua jadwal menggunakan zona waktu WIB (Asia/Jakarta).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 rounded-lg hover:bg-muted cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Basic Info */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div className="sm:col-span-3 space-y-1">
                <label className="text-muted-foreground font-semibold">Nama Event *</label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Contoh: Promo Subsidi Akhir Pekan 50% / High Season Tarif +25%"
                  className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label className="text-muted-foreground font-semibold">Prioritas (1–100)</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: Number(e.target.value) || 10 })}
                  className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground"
                />
              </div>
              <div className="sm:col-span-4 space-y-1">
                <label className="text-muted-foreground font-semibold">
                  Keterangan Singkat (Opsional, tampil ke driver saat checkout)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Contoh: Dalam rangka akhir pekan, perusahaan menanggung 50% ongkir Storing."
                  className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground"
                />
              </div>
              <div className="sm:col-span-2 space-y-1">
                <label className="text-muted-foreground font-semibold">Mulai (WIB) *</label>
                <input
                  type="datetime-local"
                  required
                  value={form.startsAt}
                  onChange={(e) => setForm({ ...form, startsAt: e.target.value })}
                  className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground [color-scheme:dark]"
                />
              </div>
              <div className="sm:col-span-2 space-y-1">
                <label className="text-muted-foreground font-semibold">Berakhir (WIB) *</label>
                <input
                  type="datetime-local"
                  required
                  value={form.endsAt}
                  onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
                  className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground [color-scheme:dark]"
                />
              </div>
            </div>

            {/* Override 1: Billing / Subsidy */}
            <div className="rounded-xl border border-border bg-background/50 p-4 space-y-3">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <p className="text-xs font-bold text-foreground">
                    Atur Mode Pembiayaan &amp; Subsidi Perusahaan
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Aktifkan jika selama event ini subsidi perusahaan berubah (mis. gratis ongkir atau split 70/30).
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={form.overrideBilling}
                  onChange={(e) => setForm({ ...form, overrideBilling: e.target.checked })}
                  className="w-5 h-5 accent-primary rounded cursor-pointer"
                />
              </label>

              {form.overrideBilling && (
                <div className="space-y-3 pt-2 border-t border-border/60">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        ["driver_pays", "Ditanggung Driver", "Driver bayar penuh"],
                        ["company_subsidized", "Subsidi Perusahaan", "Ongkir 0 NC bagi driver"],
                        ["split", "Bagi Biaya (Split)", "Driver + Perusahaan"],
                      ] as const
                    ).map(([mode, title, desc]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setForm({ ...form, billingMode: mode })}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          form.billingMode === mode
                            ? "border-primary bg-primary/10 text-foreground"
                            : "border-border bg-card text-muted-foreground hover:border-foreground/30"
                        }`}
                      >
                        <p className="text-xs font-bold text-foreground">{title}</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">{desc}</p>
                      </button>
                    ))}
                  </div>

                  {form.billingMode === "split" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="space-y-1">
                        <label className="text-emerald-400 font-semibold">
                          Subsidi Perusahaan (%)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={subsidyPercent}
                          onChange={(e) => {
                            const sub = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                            setForm({ ...form, driverSharePercent: 100 - sub });
                          }}
                          className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground font-bold"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-muted-foreground font-semibold">
                          Porsi Dibayar Driver (%)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={form.driverSharePercent}
                          onChange={(e) => {
                            const drv = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                            setForm({ ...form, driverSharePercent: drv });
                          }}
                          className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground font-bold"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Override 2: Pricing / Cap */}
            <div className="rounded-xl border border-border bg-background/50 p-4 space-y-3">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <p className="text-xs font-bold text-foreground">
                    Atur Kenaikan/Penurunan Tarif &amp; Batas Cap
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Aktifkan jika selama event ini tarif Storing atau batas maksimal (cap) berubah. Tetap mengikuti plafon Manajemen.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={form.overridePricing}
                  onChange={(e) => setForm({ ...form, overridePricing: e.target.checked })}
                  className="w-5 h-5 accent-primary rounded cursor-pointer"
                />
              </label>

              {form.overridePricing && (
                <div className="space-y-3 pt-2 border-t border-border/60 text-xs">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, pricingMode: "multiplier" })}
                      className={`flex-1 py-2 px-3 rounded-xl border font-semibold cursor-pointer ${
                        form.pricingMode === "multiplier"
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card text-muted-foreground"
                      }`}
                    >
                      Pengali Tarif (%)
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, pricingMode: "custom" })}
                      className={`flex-1 py-2 px-3 rounded-xl border font-semibold cursor-pointer ${
                        form.pricingMode === "custom"
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card text-muted-foreground"
                      }`}
                    >
                      Tarif &amp; Cap Khusus
                    </button>
                  </div>

                  {form.pricingMode === "multiplier" ? (
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <label className="text-muted-foreground font-semibold">
                          Pengali Tarif (0.50x s/d 2.50x), contoh: 1.25 = naik +25%
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="number"
                            step="0.05"
                            min={0.5}
                            max={2.5}
                            value={form.priceMultiplier}
                            onChange={(e) =>
                              setForm({ ...form, priceMultiplier: Number(e.target.value) || 1 })
                            }
                            className="w-28 min-h-[38px] rounded-xl border border-input bg-background px-3 text-foreground font-bold"
                          />
                          {[0.8, 1.15, 1.25, 1.5, 2.0].map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setForm({ ...form, priceMultiplier: m })}
                              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                                Number(form.priceMultiplier) === m
                                  ? "border-primary bg-primary/15 text-primary"
                                  : "border-border bg-card text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              {m < 1 ? `${Math.round((m - 1) * 100)}%` : `+${Math.round((m - 1) * 100)}%`} ({m}x)
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-muted-foreground">
                            Override Cap Servis (opsional, maks {bounds?.maxFeeCapLimit ?? 25000})
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={bounds?.maxFeeCapLimit ?? 25000}
                            value={form.maintenanceMaxFee}
                            onChange={(e) => setForm({ ...form, maintenanceMaxFee: e.target.value })}
                            placeholder="Kosong = cap default x pengali"
                            className="w-full min-h-[38px] rounded-xl border border-input bg-background px-3 text-foreground"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-muted-foreground">
                            Override Cap Towing (opsional, maks {bounds?.maxFeeCapLimit ?? 25000})
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={bounds?.maxFeeCapLimit ?? 25000}
                            value={form.towingMaxFee}
                            onChange={(e) => setForm({ ...form, towingMaxFee: e.target.value })}
                            placeholder="Kosong = cap default x pengali"
                            className="w-full min-h-[38px] rounded-xl border border-input bg-background px-3 text-foreground"
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="space-y-1">
                        <label className="text-muted-foreground">
                          Base Servis ({bounds?.maintenanceBaseMin ?? 0}–{bounds?.maintenanceBaseMax ?? 3000})
                        </label>
                        <input
                          type="number"
                          value={form.maintenanceBaseFee}
                          onChange={(e) => setForm({ ...form, maintenanceBaseFee: e.target.value })}
                          placeholder={`Default (${config?.pricing.maintenanceBaseFee ?? 500})`}
                          className="w-full min-h-[38px] rounded-xl border border-input bg-background px-3 text-foreground"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-muted-foreground">
                          Rate Servis ({bounds?.maintenanceRateMin ?? 0}–{bounds?.maintenanceRateMax ?? 10}/km)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          value={form.maintenanceRatePerKm}
                          onChange={(e) => setForm({ ...form, maintenanceRatePerKm: e.target.value })}
                          placeholder={`Default (${config?.pricing.maintenanceRatePerKm ?? 2})`}
                          className="w-full min-h-[38px] rounded-xl border border-input bg-background px-3 text-foreground"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-muted-foreground">
                          Cap Servis (0–{bounds?.maxFeeCapLimit ?? 25000})
                        </label>
                        <input
                          type="number"
                          value={form.maintenanceMaxFee}
                          onChange={(e) => setForm({ ...form, maintenanceMaxFee: e.target.value })}
                          placeholder={`Default (${config?.pricing.maintenanceMaxFee ?? 8000})`}
                          className="w-full min-h-[38px] rounded-xl border border-input bg-background px-3 text-foreground"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-muted-foreground">
                          Base Towing ({bounds?.towingBaseMin ?? 0}–{bounds?.towingBaseMax ?? 5000})
                        </label>
                        <input
                          type="number"
                          value={form.towingBaseFee}
                          onChange={(e) => setForm({ ...form, towingBaseFee: e.target.value })}
                          placeholder={`Default (${config?.pricing.towingBaseFee ?? 1000})`}
                          className="w-full min-h-[38px] rounded-xl border border-input bg-background px-3 text-foreground"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-muted-foreground">
                          Rate Towing ({bounds?.towingRateMin ?? 0}–{bounds?.towingRateMax ?? 15}/km)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          value={form.towingRatePerKm}
                          onChange={(e) => setForm({ ...form, towingRatePerKm: e.target.value })}
                          placeholder={`Default (${config?.pricing.towingRatePerKm ?? 3})`}
                          className="w-full min-h-[38px] rounded-xl border border-input bg-background px-3 text-foreground"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-muted-foreground">
                          Cap Towing (0–{bounds?.maxFeeCapLimit ?? 25000})
                        </label>
                        <input
                          type="number"
                          value={form.towingMaxFee}
                          onChange={(e) => setForm({ ...form, towingMaxFee: e.target.value })}
                          placeholder={`Default (${config?.pricing.towingMaxFee ?? 12000})`}
                          className="w-full min-h-[38px] rounded-xl border border-input bg-background px-3 text-foreground"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Live Simulation Strip */}
            {samplePreview && (
              <div className="rounded-xl border border-primary/25 bg-primary/5 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="text-muted-foreground">
                  Simulasi Servis jarak <strong className="text-foreground">1.000 km</strong> saat event aktif:
                </span>
                <div className="flex flex-wrap items-center gap-3 font-semibold">
                  <span className="text-foreground">
                    Upah Kru: {samplePreview.total.toLocaleString("id-ID")} NC
                  </span>
                  <span className="text-amber-400">
                    Driver: {samplePreview.driverPays.toLocaleString("id-ID")} NC
                  </span>
                  <span className="text-emerald-400">
                    Subsidi: {samplePreview.companyPays.toLocaleString("id-ID")} NC
                  </span>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-border">
              <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                  className="w-4 h-4 accent-primary rounded"
                />
                Event aktif sesuai jadwal
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-border text-xs font-semibold text-muted-foreground cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {saving && <Loader2 size={14} className="animate-spin" />}
                  {form.id ? "Simpan Perubahan" : "Jadwalkan Event"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
