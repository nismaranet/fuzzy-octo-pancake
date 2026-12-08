"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  BarChart3,
  Users,
  Sliders,
  ShieldAlert,
  Download,
  FileText,
  Search,
  Clock,
  CheckCircle2,
  XCircle,
  Wrench,
  Loader2,
  AlertTriangle,
  UserPlus,
  TimerOff,
  ExternalLink,
  X,
  CalendarClock,
  UserSearch,
} from "lucide-react";
import { NO_CACHE_FETCH_OPTIONS } from "@/lib/antiCache";
import { showAlert, showConfirm } from "@/lib/dialog";
import type { StoringAccessInfo, StoringDivisionRole } from "@/lib/storingAuth";
import type { StoringBillingMode, StoringUnitConfig } from "@/lib/webConfig";
import StoringTimedEventsSection from "./StoringTimedEventsSection";
import StoringDriverCheckSection from "./StoringDriverCheckSection";
import {
  computeServiceProgress,
  formatDurationHuman,
  getOrderServicePartTags,
  STORING_STATUS_LABELS,
} from "@/lib/storingProgress";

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

export default function StoringManagementPanel({
  access,
  config,
  moderationOrders,
  onRefreshBoard,
}: {
  access: StoringAccessInfo;
  config: StoringUnitConfig | null;
  moderationOrders: any[];
  onRefreshBoard: () => Promise<void>;
}) {
  const [subTab, setSubTab] = useState<
    "analytics" | "moderation" | "driver_check" | "events" | "crew" | "settings"
  >("analytics");
  const [inspectDriverId, setInspectDriverId] = useState<string | null>(null);

  // Analytics states
  const [period, setPeriod] = useState("30d");
  const [month, setMonth] = useState(() => {
    const wib = new Date(Date.now() + 7 * 60 * 60 * 1000);
    return `${wib.getUTCFullYear()}-${String(wib.getUTCMonth() + 1).padStart(2, "0")}`;
  });
  const [gameFilter, setGameFilter] = useState("all");
  const [modeFilter, setModeFilter] = useState("all");
  const [analytics, setAnalytics] = useState<any>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [selectedCrewDetail, setSelectedCrewDetail] = useState<any | null>(null);

  // Crew management states
  const [crewData, setCrewData] = useState<{ crew: any[]; candidates: any[] }>({
    crew: [],
    candidates: [],
  });
  const [candidateSearch, setCandidateSearch] = useState("");
  const [selectedCandidateId, setSelectedCandidateId] = useState("");
  const [selectedRole, setSelectedRole] = useState<StoringDivisionRole>("member");
  const [syncDiscord, setSyncDiscord] = useState(true);
  const [savingCrew, setSavingCrew] = useState(false);

  // Cooldown modal states
  const [cooldownTarget, setCooldownTarget] = useState<{
    discordId: string;
    name: string;
    isOnCooldown?: boolean;
  } | null>(null);
  const [cdHours, setCdHours] = useState("12");
  const [cdReason, setCdReason] = useState("");
  const [savingCd, setSavingCd] = useState(false);

  // Moderation action states
  const [modModal, setModModal] = useState<{
    kind: "release" | "cancel" | "force_complete" | "complete_service";
    order: any;
  } | null>(null);
  const [modReason, setModReason] = useState("");
  const [busyModId, setBusyModId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  // Head Operational Settings state
  const [settingsForm, setSettingsForm] = useState({
    billingMode: (config?.billingMode ?? "driver_pays") as StoringBillingMode,
    driverSharePercent: config?.driverSharePercent ?? 50,
    maintenanceBaseFee: config?.pricing.maintenanceBaseFee ?? 500,
    maintenanceRatePerKm: config?.pricing.maintenanceRatePerKm ?? 2,
    maintenanceMaxFee: config?.pricing.maintenanceMaxFee ?? 8000,
    towingBaseFee: config?.pricing.towingBaseFee ?? 1000,
    towingRatePerKm: config?.pricing.towingRatePerKm ?? 3,
    towingMaxFee: config?.pricing.towingMaxFee ?? 12000,
    selfAllowed: config?.selfStoring.allowed ?? false,
    selfPayoutPercent: config?.selfStoring.payoutPercent ?? 50,
    selfPolicyNote: config?.selfStoring.policyNote ?? "",
    dailyOrderLimitPerCrew: config?.rules.dailyOrderLimitPerCrew ?? 0,
    slaReminderHours: config?.rules.slaReminderHours ?? 6,
    staleClaimAlertHours: config?.rules.staleClaimAlertHours ?? 6,
    auditNote: "",
  });
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    if (!config) return;
    setSettingsForm((prev) => ({
      ...prev,
      billingMode: config.billingMode,
      driverSharePercent: config.driverSharePercent,
      maintenanceBaseFee: config.pricing.maintenanceBaseFee,
      maintenanceRatePerKm: config.pricing.maintenanceRatePerKm,
      maintenanceMaxFee: config.pricing.maintenanceMaxFee,
      towingBaseFee: config.pricing.towingBaseFee,
      towingRatePerKm: config.pricing.towingRatePerKm,
      towingMaxFee: config.pricing.towingMaxFee,
      selfAllowed: config.selfStoring.allowed,
      selfPayoutPercent: config.selfStoring.payoutPercent,
      selfPolicyNote: config.selfStoring.policyNote,
      dailyOrderLimitPerCrew: config.rules.dailyOrderLimitPerCrew,
      slaReminderHours: config.rules.slaReminderHours,
      staleClaimAlertHours: config.rules.staleClaimAlertHours,
    }));
  }, [config]);

  const fetchAnalytics = useCallback(async () => {
    setLoadingAnalytics(true);
    try {
      const qs = new URLSearchParams({
        period,
        game: gameFilter,
        mode: modeFilter,
        ...(period === "month" ? { month } : {}),
      });
      const res = await fetch(`/api/storing/analytics?${qs.toString()}`, {
        ...NO_CACHE_FETCH_OPTIONS,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memuat analitik.");
      setAnalytics(json);
    } catch (err: any) {
      await showAlert(err?.message || "Gagal memuat analitik.");
    } finally {
      setLoadingAnalytics(false);
    }
  }, [period, month, gameFilter, modeFilter]);

  const fetchCrew = useCallback(async () => {
    try {
      const res = await fetch("/api/storing/crew", { ...NO_CACHE_FETCH_OPTIONS });
      const json = await res.json();
      if (res.ok && json.success) {
        setCrewData({ crew: json.crew || [], candidates: json.candidates || [] });
      }
    } catch (err) {
      console.error(err);
    }
  }, []);

  useEffect(() => {
    if (subTab === "analytics") fetchAnalytics();
    if (subTab === "crew") fetchCrew();
  }, [subTab, fetchAnalytics, fetchCrew]);

  const filteredCandidates = useMemo(() => {
    const q = candidateSearch.trim().toLowerCase();
    if (!q) return crewData.candidates.slice(0, 30);
    return crewData.candidates
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.discordId.includes(q) ||
          (c.truckyId && c.truckyId.includes(q))
      )
      .slice(0, 30);
  }, [crewData.candidates, candidateSearch]);

  const handleAssignCrew = async (discordId: string, role: StoringDivisionRole) => {
    if (!discordId) {
      await showAlert("Pilih driver terlebih dahulu.");
      return;
    }
    setSavingCrew(true);
    try {
      const res = await fetch("/api/storing/crew", {
        method: "POST",
        ...NO_CACHE_FETCH_OPTIONS,
        headers: {
          ...NO_CACHE_FETCH_OPTIONS.headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ discordId, role, syncDiscord }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memperbarui roster.");
      setSelectedCandidateId("");
      setCandidateSearch("");
      await fetchCrew();
      await showAlert("Roster Divisi Storing Unit berhasil diperbarui.");
    } catch (err: any) {
      await showAlert(err?.message || "Gagal memperbarui roster.");
    } finally {
      setSavingCrew(false);
    }
  };

  const handleCooldownSubmit = async (action: "set" | "lift") => {
    if (!cooldownTarget) return;
    setSavingCd(true);
    try {
      const res = await fetch(`/api/storing/crew/${cooldownTarget.discordId}/cooldown`, {
        method: "POST",
        ...NO_CACHE_FETCH_OPTIONS,
        headers: {
          ...NO_CACHE_FETCH_OPTIONS.headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          action === "lift"
            ? { action: "lift" }
            : { action: "set", durationHours: Number(cdHours), reason: cdReason.trim() }
        ),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memperbarui cooldown.");
      setCooldownTarget(null);
      setCdReason("");
      await Promise.all([fetchAnalytics(), fetchCrew()]);
      await showAlert(
        action === "lift"
          ? "Cooldown kru berhasil dicabut."
          : "Cooldown disipliner telah diterapkan."
      );
    } catch (err: any) {
      await showAlert(err?.message || "Gagal memperbarui cooldown.");
    } finally {
      setSavingCd(false);
    }
  };

  const handleModAction = async () => {
    if (!modModal) return;
    if (!modReason.trim()) {
      await showAlert("Alasan wajib diisi untuk catatan audit.");
      return;
    }
    setBusyModId(modModal.order._id);
    try {
      const endpoint =
        modModal.kind === "release"
          ? `/api/storing/orders/${modModal.order._id}/release`
          : modModal.kind === "cancel"
            ? `/api/storing/orders/${modModal.order._id}/cancel`
            : modModal.kind === "complete_service"
              ? `/api/storing/orders/${modModal.order._id}/complete-service`
              : `/api/storing/orders/${modModal.order._id}/force-complete`;
      const res = await fetch(endpoint, {
        method: "POST",
        ...NO_CACHE_FETCH_OPTIONS,
        headers: {
          ...NO_CACHE_FETCH_OPTIONS.headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ reason: modReason.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memproses aksi moderasi.");
      setModModal(null);
      setModReason("");
      await onRefreshBoard();
      await showAlert("Aksi moderasi berhasil dijalankan.");
    } catch (err: any) {
      await showAlert(err?.message || "Gagal memproses aksi moderasi.");
    } finally {
      setBusyModId(null);
    }
  };

  const handleModStartService = async (order: any) => {
    const ok = await showConfirm(
      `Mulai pengerjaan servis untuk ${order.storing?.spkNumber}?`,
      "Mulai Servis"
    );
    if (!ok) return;
    setBusyModId(order._id);
    try {
      const res = await fetch(`/api/storing/orders/${order._id}/start-service`, {
        method: "POST",
        ...NO_CACHE_FETCH_OPTIONS,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memulai servis.");
      await onRefreshBoard();
      await showAlert("Servis berhasil dimulai.");
    } catch (err: any) {
      await showAlert(err?.message || "Gagal memulai servis.");
    } finally {
      setBusyModId(null);
    }
  };

  const handleSaveHeadSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await fetch("/api/storing/settings", {
        method: "PATCH",
        ...NO_CACHE_FETCH_OPTIONS,
        headers: {
          ...NO_CACHE_FETCH_OPTIONS.headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          billingMode: settingsForm.billingMode,
          driverSharePercent: Number(settingsForm.driverSharePercent),
          pricing: {
            maintenanceBaseFee: Number(settingsForm.maintenanceBaseFee),
            maintenanceRatePerKm: Number(settingsForm.maintenanceRatePerKm),
            maintenanceMaxFee: Number(settingsForm.maintenanceMaxFee),
            towingBaseFee: Number(settingsForm.towingBaseFee),
            towingRatePerKm: Number(settingsForm.towingRatePerKm),
            towingMaxFee: Number(settingsForm.towingMaxFee),
          },
          selfStoring: {
            allowed: settingsForm.selfAllowed,
            payoutPercent: Number(settingsForm.selfPayoutPercent),
            policyNote: settingsForm.selfPolicyNote,
          },
          rules: {
            dailyOrderLimitPerCrew: Number(settingsForm.dailyOrderLimitPerCrew),
            slaReminderHours: Number(settingsForm.slaReminderHours),
            staleClaimAlertHours: Number(settingsForm.staleClaimAlertHours),
          },
          note: settingsForm.auditNote,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menyimpan pengaturan.");
      setSettingsForm((p) => ({ ...p, auditNote: "" }));
      await onRefreshBoard();
      await showAlert("Pengaturan operasional Divisi Storing berhasil disimpan.");
    } catch (err: any) {
      await showAlert(err?.message || "Gagal menyimpan pengaturan.");
    } finally {
      setSavingSettings(false);
    }
  };

  const exportQuery = new URLSearchParams({
    period,
    game: gameFilter,
    mode: modeFilter,
    ...(period === "month" ? { month } : {}),
  }).toString();

  const bounds = config?.pricingBounds;
  const staleHours = Number(config?.rules?.staleClaimAlertHours || 6);

  const { inServiceOrders, pipelineOrders, stuckCount } = useMemo(() => {
    const inSvc: any[] = [];
    const pipe: any[] = [];
    let stuck = 0;

    for (const o of moderationOrders) {
      if (o.status === "in_service") {
        const prog = computeServiceProgress(o.maintenanceStartAt, o.maintenanceEndAt, nowMs);
        if (prog.isOverdue || prog.isMissingSchedule) stuck += 1;
        inSvc.push({ order: o, prog });
      } else {
        const st = o.storing || {};
        const claimedMs = st.claimedAt ? nowMs - new Date(st.claimedAt).getTime() : 0;
        const transitOverdueMs =
          o.status === "storing_in_transit" && st.estimatedArrivalAt
            ? nowMs - new Date(st.estimatedArrivalAt).getTime()
            : 0;
        const readyWaitMs =
          o.status === "ready_to_service" && st.arrivedAt
            ? nowMs - new Date(st.arrivedAt).getTime()
            : 0;

        const isStaleClaim =
          o.status === "storing_claimed" && claimedMs > staleHours * 60 * 60 * 1000;
        const isTransitLate = transitOverdueMs > 30 * 60 * 1000;
        const isReadyStuck = readyWaitMs > 2 * 60 * 60 * 1000;

        if (isStaleClaim || isTransitLate || isReadyStuck) stuck += 1;
        pipe.push({
          order: o,
          isStaleClaim,
          isTransitLate,
          transitOverdueMs,
          isReadyStuck,
          readyWaitMs,
        });
      }
    }

    inSvc.sort((a, b) => {
      const aUrgent = a.prog.isOverdue || a.prog.isMissingSchedule ? 0 : 1;
      const bUrgent = b.prog.isOverdue || b.prog.isMissingSchedule ? 0 : 1;
      if (aUrgent !== bUrgent) return aUrgent - bUrgent;
      return (a.prog.endMs ?? Number.MAX_SAFE_INTEGER) - (b.prog.endMs ?? Number.MAX_SAFE_INTEGER);
    });

    return { inServiceOrders: inSvc, pipelineOrders: pipe, stuckCount: stuck };
  }, [moderationOrders, nowMs, staleHours]);

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["analytics", "Laporan & Raport Kru", BarChart3],
            ["moderation", `Moderasi & Servis (${moderationOrders.length})`, ShieldAlert],
            ["driver_check", "Cek Keaktifan Driver", UserSearch],
            ...(access.canManageTimedEvents
              ? [["events", `Event & Promo Tarif (${config?.timedEvents?.length || 0})`, CalendarClock]]
              : []),
            ...(access.canManageCrew ? [["crew", "Kelola Roster Kru", Users]] : []),
            ...(access.canEditOperationalSettings
              ? [["settings", "Pengaturan Head of Storing", Sliders]]
              : []),
          ] as [typeof subTab, string, any][]
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
              subTab === id
                ? "bg-primary/15 text-primary border-primary/40"
                : "bg-card text-muted-foreground border-border hover:text-foreground"
            }`}
          >
            <Icon size={14} /> {label}
            {id === "moderation" && stuckCount > 0 && (
              <span className="ml-1 px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/40 text-[10px] font-bold">
                {stuckCount} tertahan
              </span>
            )}
          </button>
        ))}
      </div>

      {/* SUBTAB 1: ANALYTICS & CREW REPORT */}
      {subTab === "analytics" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                className="min-h-[38px] rounded-lg border border-input bg-background px-3 text-xs text-foreground"
              >
                <option value="7d">7 Hari Terakhir</option>
                <option value="30d">30 Hari Terakhir</option>
                <option value="month">Pilih Bulan</option>
                <option value="all">Semua Waktu</option>
              </select>
              {period === "month" && (
                <input
                  type="month"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                  className="min-h-[38px] rounded-lg border border-input bg-background px-3 text-xs text-foreground [color-scheme:dark]"
                />
              )}
              <select
                value={gameFilter}
                onChange={(e) => setGameFilter(e.target.value)}
                className="min-h-[38px] rounded-lg border border-input bg-background px-3 text-xs text-foreground"
              >
                <option value="all">Semua Game</option>
                <option value="1">ETS2</option>
                <option value="2">ATS</option>
              </select>
              <select
                value={modeFilter}
                onChange={(e) => setModeFilter(e.target.value)}
                className="min-h-[38px] rounded-lg border border-input bg-background px-3 text-xs text-foreground"
              >
                <option value="all">Semua Layanan</option>
                <option value="storing_parts">Antar Sparepart</option>
                <option value="storing_towing">Towing Ganti Part</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`/api/storing/analytics/pdf?${exportQuery}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90"
              >
                <FileText size={14} /> Unduh Laporan PDF
              </a>
              <a
                href={`/api/storing/analytics?${exportQuery}&format=csv`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground"
              >
                <Download size={14} /> Ekspor CSV
              </a>
            </div>
          </div>

          {loadingAnalytics || !analytics ? (
            <div className="py-12 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
              <Loader2 size={16} className="animate-spin" /> Menghitung laporan operasional...
            </div>
          ) : (
            <>
              {/* KPI Grid */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-border bg-card p-4">
                  <p className="text-xs text-muted-foreground">Total Order ({analytics.periodLabel})</p>
                  <p className="text-2xl font-bold text-foreground mt-1">
                    {analytics.summary.totalOrders}
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    {analytics.summary.completedOrders} selesai • {analytics.summary.activeOrders} aktif •{" "}
                    {analytics.summary.cancelledOrders} batal
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-4">
                  <p className="text-xs text-muted-foreground">SLA On-Time &amp; Respon Awal</p>
                  <p className="text-2xl font-bold text-emerald-400 mt-1">
                    {analytics.summary.slaOnTimeRate}%
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Rata-rata respon:{" "}
                    {analytics.summary.avgResponseMinutes != null
                      ? `${Math.round(analytics.summary.avgResponseMinutes)} mnt`
                      : "-"}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-4">
                  <p className="text-xs text-muted-foreground">Durasi Kirim &amp; Jarak</p>
                  <p className="text-2xl font-bold text-foreground mt-1">
                    {analytics.summary.totalDistanceKm.toLocaleString("id-ID")} km
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Rata-rata kirim:{" "}
                    {analytics.summary.avgDeliveryMinutes != null
                      ? `${Math.round(analytics.summary.avgDeliveryMinutes)} mnt`
                      : "-"}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-4">
                  <p className="text-xs text-muted-foreground">Keuangan &amp; Subsidi</p>
                  <p className="text-2xl font-bold text-amber-400 mt-1">
                    {analytics.summary.totalCrewPayout.toLocaleString("id-ID")} NC
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Driver: {analytics.summary.totalDriverStoringFee.toLocaleString("id-ID")} • Subsidi:{" "}
                    {analytics.summary.totalCompanySubsidy.toLocaleString("id-ID")} NC
                  </p>
                </div>
              </div>

              {/* Crew Performance Table */}
              <div className="rounded-2xl border border-border bg-card overflow-x-auto">
                <div className="p-4 border-b border-border flex items-center justify-between">
                  <h3 className="text-sm font-bold text-foreground">
                    Raport Kinerja Kru Divisi Storing (Klik nama kru untuk riwayat lengkap)
                  </h3>
                </div>
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 border-b border-border text-muted-foreground">
                    <tr>
                      <th className="text-left px-4 py-3 font-semibold">Kru &amp; Jabatan</th>
                      <th className="text-right px-3 py-3 font-semibold">Selesai</th>
                      <th className="text-right px-3 py-3 font-semibold">Lepas</th>
                      <th className="text-right px-3 py-3 font-semibold">Comp%</th>
                      <th className="text-right px-3 py-3 font-semibold">Total KM</th>
                      <th className="text-right px-3 py-3 font-semibold">Respon</th>
                      <th className="text-right px-3 py-3 font-semibold">Rating</th>
                      <th className="text-right px-3 py-3 font-semibold">Upah NC</th>
                      <th className="text-right px-4 py-3 font-semibold">Disiplin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {analytics.crewReport.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground">
                          Belum ada data kinerja kru pada periode ini.
                        </td>
                      </tr>
                    ) : (
                      analytics.crewReport.map((c: any) => (
                        <tr key={c.discordId} className="hover:bg-muted/20">
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => setSelectedCrewDetail(c)}
                              className="text-left hover:underline font-semibold text-foreground cursor-pointer"
                            >
                              {c.name}
                            </button>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="text-[10px] uppercase text-muted-foreground">
                                {c.role}
                              </span>
                              {c.isOnCooldown && (
                                <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 text-[10px] font-semibold">
                                  Cooldown
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-semibold tabular-nums">
                            {c.completed}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">
                            {c.released}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {c.completionRate}%
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {c.totalKm.toLocaleString("id-ID")}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {c.avgResponseMin != null ? `${Math.round(c.avgResponseMin)}m` : "-"}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums text-amber-400">
                            {c.avgRating != null ? `${c.avgRating}/5` : "-"}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums text-emerald-400 font-semibold">
                            {c.totalPayout.toLocaleString("id-ID")}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setCooldownTarget({
                                  discordId: c.discordId,
                                  name: c.name,
                                  isOnCooldown: c.isOnCooldown,
                                });
                                setCdReason("");
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border hover:bg-muted text-xs cursor-pointer"
                            >
                              <TimerOff size={12} />
                              {c.isOnCooldown ? "Kelola CD" : "Cooldown"}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* SUBTAB 2: MODERATION & ACTIVE SERVICE MONITOR */}
      {subTab === "moderation" && (
        <div className="space-y-5">
          {/* Quick Status Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-border bg-card p-3.5">
              <p className="text-[11px] text-muted-foreground">Truk Sedang Diservis</p>
              <p className="text-xl font-bold text-amber-400 tabular-nums mt-0.5">
                {inServiceOrders.length}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3.5">
              <p className="text-[11px] text-muted-foreground">Antrean &amp; Pengiriman Aktif</p>
              <p className="text-xl font-bold text-foreground tabular-nums mt-0.5">
                {pipelineOrders.length}
              </p>
            </div>
            <div
              className={`rounded-xl border p-3.5 ${
                stuckCount > 0
                  ? "border-red-500/40 bg-red-500/10"
                  : "border-border bg-card"
              }`}
            >
              <p className="text-[11px] text-muted-foreground">Perlu Perhatian / Tertahan</p>
              <p
                className={`text-xl font-bold tabular-nums mt-0.5 ${
                  stuckCount > 0 ? "text-red-400" : "text-emerald-400"
                }`}
              >
                {stuckCount}
              </p>
            </div>
          </div>

          {moderationOrders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center text-xs text-muted-foreground">
              Tidak ada order Storing aktif saat ini.
            </div>
          ) : (
            <>
              {/* SECTION A: TRUCKS CURRENTLY IN SERVICE */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                    <Wrench size={15} className="text-amber-400" />
                    Truk Sedang Diservis ({inServiceOrders.length})
                  </h3>
                  <span className="text-[11px] text-muted-foreground">
                    Diperbarui otomatis setiap 30 detik
                  </span>
                </div>

                {inServiceOrders.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border bg-card/40 p-5 text-center text-xs text-muted-foreground">
                    Tidak ada armada Storing yang sedang menjalani pengerjaan servis saat ini.
                  </div>
                ) : (
                  inServiceOrders.map(({ order: o, prog }) => {
                    const st = o.storing || {};
                    const partTags = getOrderServicePartTags(o);
                    const isUrgent = prog.isOverdue || prog.isMissingSchedule;

                    return (
                      <div
                        key={o._id}
                        className={`rounded-2xl border p-4 space-y-3 ${
                          isUrgent
                            ? "border-red-500/45 bg-red-500/5"
                            : "border-border bg-card"
                        }`}
                      >
                        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                          <div className="space-y-1 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-foreground">
                                {st.spkNumber || o._id}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/35 font-semibold">
                                Sedang Diservis
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-muted text-muted-foreground font-medium">
                                {o.serviceMode === "storing_towing"
                                  ? "Towing Ganti Part"
                                  : "Antar Sparepart"}
                              </span>
                              {isUrgent && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/45 font-semibold">
                                  <AlertTriangle size={11} />
                                  {prog.isMissingSchedule
                                    ? "Jadwal tidak terbaca (tertahan)"
                                    : `Melewati jadwal ${formatDurationHuman(prog.overdueMs)}`}
                                </span>
                              )}
                            </div>

                            <p className="text-foreground font-semibold">
                              {o.fleetInfo?.fleet_number || "-"}
                              {o.modelInfo?.name ? ` (${o.modelInfo.name})` : ""} •{" "}
                              {st.dispatchFromCity || "-"} &rarr; {st.dispatchToCity || "-"} (
                              {Math.round(
                                st.actualDistanceKm || st.estimatedDistanceKm || 0
                              ).toLocaleString("id-ID")}{" "}
                              km)
                            </p>

                            <p className="text-muted-foreground">
                              Pemilik: {o.driverInfo?.name || o.discordId} • Kru:{" "}
                              {st.claimedByName || "-"}
                              {st.truckyJobId ? (
                                <>
                                  {" "}•{" "}
                                  <Link
                                    href={`/jobs/${st.truckyJobId}`}
                                    className="text-primary hover:underline font-mono inline-flex items-center gap-0.5"
                                  >
                                    Job #{st.truckyJobId} <ExternalLink size={10} />
                                  </Link>
                                </>
                              ) : null}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <a
                              href={`/api/storing/orders/${o._id}/pdf`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 rounded-lg border border-border text-xs hover:bg-muted"
                            >
                              PDF
                            </a>
                            <button
                              type="button"
                              disabled={busyModId === o._id}
                              onClick={() => {
                                setModModal({ kind: "complete_service", order: o });
                                setModReason(
                                  prog.isOverdue
                                    ? "Penyelesaian manual karena jadwal servis sudah terlewati"
                                    : ""
                                );
                              }}
                              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                                isUrgent
                                  ? "bg-red-600 text-white hover:bg-red-500"
                                  : "border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                              }`}
                            >
                              <CheckCircle2 size={12} /> Selesaikan Servis Manual
                            </button>
                          </div>
                        </div>

                        {/* Service Progress Bar & Schedule */}
                        <div className="rounded-xl bg-background/60 border border-border/60 p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="text-muted-foreground flex items-center gap-1.5">
                              <Clock size={12} />
                              Durasi {o.serviceDuration || 1} hari
                              {st.serviceStartedByName
                                ? ` • Dimulai oleh ${st.serviceStartedByName}`
                                : ""}
                            </span>
                            <span
                              className={`font-bold tabular-nums ${
                                isUrgent ? "text-red-400" : "text-amber-400"
                              }`}
                            >
                              {prog.isMissingSchedule
                                ? "Jadwal kosong"
                                : `${prog.percent}% • ${prog.statusText}`}
                            </span>
                          </div>

                          <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
                                isUrgent ? "bg-red-500" : "bg-amber-400"
                              }`}
                              style={{
                                width: `${prog.isMissingSchedule ? 100 : prog.percent}%`,
                              }}
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                            <span>Mulai: {fmtWIB(o.maintenanceStartAt)}</span>
                            <span>Target Selesai: {fmtWIB(o.maintenanceEndAt)}</span>
                          </div>

                          {partTags.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              {partTags.map((pt) => (
                                <span
                                  key={pt.key}
                                  className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                    pt.isReplace
                                      ? "bg-purple-500/10 text-purple-300 border-purple-500/30"
                                      : "bg-card text-foreground border-border"
                                  }`}
                                >
                                  {pt.label} ({pt.isReplace ? "Ganti Baru" : "Servis Rutin"})
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* SECTION B: QUEUE & ACTIVE DELIVERIES */}
              <div className="space-y-3 pt-2">
                <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <ShieldAlert size={15} className="text-primary" />
                  Antrean &amp; Pengiriman Aktif ({pipelineOrders.length})
                </h3>

                {pipelineOrders.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border bg-card/40 p-5 text-center text-xs text-muted-foreground">
                    Tidak ada order yang sedang menunggu kru atau dalam pengiriman.
                  </div>
                ) : (
                  pipelineOrders.map(
                    ({
                      order: o,
                      isStaleClaim,
                      isTransitLate,
                      transitOverdueMs,
                      isReadyStuck,
                      readyWaitMs,
                    }) => {
                      const st = o.storing || {};
                      const statusLabel = STORING_STATUS_LABELS[o.status] || o.status;

                      return (
                        <div
                          key={o._id}
                          className="rounded-2xl border border-border bg-card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                        >
                          <div className="space-y-1 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-foreground">
                                {st.spkNumber || o._id}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-muted text-foreground font-semibold">
                                {statusLabel}
                              </span>
                              {isStaleClaim && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold">
                                  <AlertTriangle size={11} /> Perlu Perhatian (&gt;{staleHours}j belum input Job ID)
                                </span>
                              )}
                              {isTransitLate && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold">
                                  <AlertTriangle size={11} /> Melewati estimasi tiba ({formatDurationHuman(transitOverdueMs)})
                                </span>
                              )}
                              {isReadyStuck && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/40 font-semibold">
                                  <AlertTriangle size={11} /> Belum mulai servis ({formatDurationHuman(readyWaitMs)} sejak tiba)
                                </span>
                              )}
                            </div>
                            <p className="text-foreground font-semibold">
                              {o.fleetInfo?.fleet_number} • {st.dispatchFromCity} &rarr; {st.dispatchToCity} (
                              {Math.round(st.actualDistanceKm || st.estimatedDistanceKm || 0).toLocaleString(
                                "id-ID"
                              )}{" "}
                              km)
                            </p>
                            <p className="text-muted-foreground">
                              Pemilik: {o.driverInfo?.name || o.discordId} • Kru:{" "}
                              {st.claimedByName || "Belum diambil"}
                              {st.truckyJobId ? ` • Job #${st.truckyJobId}` : ""}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <a
                              href={`/api/storing/orders/${o._id}/pdf`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 rounded-lg border border-border text-xs hover:bg-muted"
                            >
                              PDF
                            </a>
                            {o.status === "ready_to_service" && (
                              <button
                                type="button"
                                disabled={busyModId === o._id}
                                onClick={() => handleModStartService(o)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 cursor-pointer"
                              >
                                <Wrench size={12} /> Servis Sekarang
                              </button>
                            )}
                            {["storing_claimed", "storing_in_transit"].includes(o.status) && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setModModal({ kind: "release", order: o });
                                    setModReason("");
                                  }}
                                  className="px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-300 text-xs font-semibold hover:bg-amber-500/20 cursor-pointer"
                                >
                                  Lepas Klaim
                                </button>
                                {access.canManageCrew && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setModModal({ kind: "force_complete", order: o });
                                      setModReason("");
                                    }}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 text-sky-300 text-xs font-semibold hover:bg-sky-500/20 cursor-pointer"
                                  >
                                    <CheckCircle2 size={12} /> Force Complete
                                  </button>
                                )}
                              </>
                            )}
                            {["open_for_storing", "storing_claimed", "storing_in_transit"].includes(
                              o.status
                            ) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setModModal({ kind: "cancel", order: o });
                                  setModReason("");
                                }}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-500/40 bg-red-500/10 text-red-400 text-xs font-semibold hover:bg-red-500/20 cursor-pointer"
                              >
                                <XCircle size={12} /> Batal + Refund
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    }
                  )
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* SUBTAB 3: CREW ROSTER MANAGEMENT */}
      {subTab === "crew" && access.canManageCrew && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <UserPlus size={16} className="text-primary" /> Tambah atau Ubah Jabatan Kru Divisi
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-6 space-y-2">
                <div className="relative">
                  <Search
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                  <input
                    type="text"
                    value={candidateSearch}
                    onChange={(e) => setCandidateSearch(e.target.value)}
                    placeholder="Cari nama driver / Trucky ID / Discord ID..."
                    className="w-full min-h-[40px] rounded-xl border border-input bg-background pl-9 pr-3 text-xs text-foreground"
                  />
                </div>
                <div className="max-h-40 overflow-y-auto rounded-xl border border-border bg-background divide-y divide-border/50">
                  {filteredCandidates.map((c) => (
                    <button
                      key={c.discordId}
                      type="button"
                      onClick={() => {
                        setSelectedCandidateId(c.discordId);
                        setCandidateSearch(c.name);
                      }}
                      className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between cursor-pointer ${
                        selectedCandidateId === c.discordId
                          ? "bg-primary/15 text-primary font-semibold"
                          : "hover:bg-muted text-foreground"
                      }`}
                    >
                      <span>
                        {c.name} {c.truckyId ? `(#${c.truckyId})` : ""}
                      </span>
                      <span className="text-[10px] uppercase text-muted-foreground">
                        {c.currentRole}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="md:col-span-6 space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Jabatan Divisi</label>
                  <select
                    value={selectedRole}
                    onChange={(e) => setSelectedRole(e.target.value as StoringDivisionRole)}
                    className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-xs text-foreground"
                  >
                    {access.canAssignHead && (
                      <option value="head">Head of Storing (Leader Divisi)</option>
                    )}
                    <option value="staff">Staff of Storing</option>
                    <option value="member">Member Divisi Storing</option>
                    <option value="none">Copot dari Divisi Storing</option>
                  </select>
                </div>

                <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncDiscord}
                    onChange={(e) => setSyncDiscord(e.target.checked)}
                    className="w-4 h-4 accent-primary rounded"
                  />
                  <span>Sinkronkan Role Discord secara otomatis (jika ID role diisi di WebConfig)</span>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={savingCrew || !selectedCandidateId}
                    onClick={() => handleAssignCrew(selectedCandidateId, selectedRole)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer"
                  >
                    {savingCrew && <Loader2 size={14} className="animate-spin" />}
                    Simpan Jabatan Kru
                  </button>
                  <button
                    type="button"
                    disabled={!selectedCandidateId}
                    onClick={() => {
                      setInspectDriverId(selectedCandidateId);
                      setSubTab("driver_check");
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground disabled:opacity-40 cursor-pointer"
                  >
                    <UserSearch size={14} />
                    Cek Keaktifan
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 border-b border-border text-muted-foreground">
                <tr>
                  <th className="text-left px-4 py-3 font-semibold">Nama Anggota</th>
                  <th className="text-left px-4 py-3 font-semibold">Jabatan</th>
                  <th className="text-left px-4 py-3 font-semibold">Status Cooldown</th>
                  <th className="text-right px-4 py-3 font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {crewData.crew.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
                      Belum ada anggota yang ditunjuk di Divisi Storing Unit.
                    </td>
                  </tr>
                ) : (
                  crewData.crew.map((u) => {
                    const role = u.storingDivision?.role as StoringDivisionRole;
                    const canModify = role !== "head" || access.canAssignHead;
                    const cdDate = u.storingDivision?.cooldownUntil
                      ? new Date(u.storingDivision.cooldownUntil)
                      : null;
                    const onCd = Boolean(cdDate && cdDate > new Date());
                    return (
                      <tr key={u.discordId}>
                        <td className="px-4 py-3 font-semibold text-foreground">
                          {u.name} {u.truckyId ? `(#${u.truckyId})` : ""}
                        </td>
                        <td className="px-4 py-3 uppercase font-semibold text-primary">
                          {role}
                        </td>
                        <td className="px-4 py-3">
                          {onCd ? (
                            <span className="text-red-400">
                              Aktif s/d {fmtWIB(u.storingDivision.cooldownUntil)}
                            </span>
                          ) : (
                            <span className="text-emerald-400">Aktif Bertugas</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() => {
                              setInspectDriverId(u.discordId);
                              setSubTab("driver_check");
                            }}
                            className="px-2.5 py-1 rounded-lg border border-border hover:bg-muted cursor-pointer"
                          >
                            Cek Keaktifan
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCooldownTarget({
                                discordId: u.discordId,
                                name: u.name,
                                isOnCooldown: onCd,
                              });
                              setCdReason("");
                            }}
                            className="px-2.5 py-1 rounded-lg border border-border hover:bg-muted cursor-pointer"
                          >
                            {onCd ? "Cabut / Ubah CD" : "Beri Cooldown"}
                          </button>
                          {canModify && (
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await showConfirm(
                                  `Keluarkan ${u.name} dari Divisi Storing Unit?`,
                                  "Copot Anggota"
                                );
                                if (ok) handleAssignCrew(u.discordId, "none");
                              }}
                              className="px-2.5 py-1 rounded-lg border border-red-500/40 text-red-400 hover:bg-red-500/10 cursor-pointer"
                            >
                              Copot
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 2B: DRIVER ACTIVITY & VETTING CHECK (STAFF & HEAD OF STORING) */}
      {subTab === "driver_check" && (
        <StoringDriverCheckSection initialDiscordId={inspectDriverId} />
      )}

      {/* SUBTAB 3B: TIMED EVENTS (STAFF & HEAD OF STORING) */}
      {subTab === "events" && access.canManageTimedEvents && (
        <StoringTimedEventsSection config={config} onRefreshBoard={onRefreshBoard} />
      )}

      {/* SUBTAB 4: HEAD OF STORING OPERATIONAL SETTINGS */}
      {subTab === "settings" && access.canEditOperationalSettings && (
        <form onSubmit={handleSaveHeadSettings} className="space-y-5">
          {/* Default Billing / Subsidy Mode */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Mode Pembiayaan &amp; Subsidi Default
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Berlaku sebagai aturan bawaan saat tidak ada Timed Event pembiayaan yang sedang aktif. Upah kru Storing tetap utuh 100% di semua mode.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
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
                  onClick={() => setSettingsForm({ ...settingsForm, billingMode: mode })}
                  className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                    settingsForm.billingMode === mode
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-background/60 text-muted-foreground hover:border-foreground/30"
                  }`}
                >
                  <p className="text-xs font-bold text-foreground">{title}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">{desc}</p>
                </button>
              ))}
            </div>

            {settingsForm.billingMode === "split" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
                <div className="space-y-1">
                  <label className="text-muted-foreground font-semibold">
                    Porsi Dibayar Driver (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={settingsForm.driverSharePercent}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        driverSharePercent: Math.max(
                          0,
                          Math.min(100, Number(e.target.value) || 0)
                        ),
                      })
                    }
                    className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground font-semibold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-emerald-400 font-semibold">
                    Subsidi Perusahaan (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={Math.max(0, Math.min(100, 100 - Number(settingsForm.driverSharePercent || 0)))}
                    onChange={(e) => {
                      const sub = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                      setSettingsForm({
                        ...settingsForm,
                        driverSharePercent: 100 - sub,
                      });
                    }}
                    className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground font-semibold"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Tarif Pembayaran Kru Default (Dalam Plafon Manajemen)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Head of Storing dapat menyetel tarif aktif selama masih berada di dalam batas plafon Min–Max yang ditentukan Owner di Web Config.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="space-y-1">
                <label className="text-muted-foreground">
                  Base Servis ({bounds?.maintenanceBaseMin ?? 0}–{bounds?.maintenanceBaseMax ?? 3000} NC)
                </label>
                <input
                  type="number"
                  value={settingsForm.maintenanceBaseFee}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, maintenanceBaseFee: Number(e.target.value) })
                  }
                  className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label className="text-muted-foreground">
                  Rate Servis ({bounds?.maintenanceRateMin ?? 0}–{bounds?.maintenanceRateMax ?? 10} NC/km)
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={settingsForm.maintenanceRatePerKm}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, maintenanceRatePerKm: Number(e.target.value) })
                  }
                  className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label className="text-muted-foreground">
                  Maks Servis (0 = bebas, cap {bounds?.maxFeeCapLimit ?? 25000})
                </label>
                <input
                  type="number"
                  value={settingsForm.maintenanceMaxFee}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, maintenanceMaxFee: Number(e.target.value) })
                  }
                  className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label className="text-muted-foreground">
                  Base Towing ({bounds?.towingBaseMin ?? 0}–{bounds?.towingBaseMax ?? 5000} NC)
                </label>
                <input
                  type="number"
                  value={settingsForm.towingBaseFee}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, towingBaseFee: Number(e.target.value) })
                  }
                  className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label className="text-muted-foreground">
                  Rate Towing ({bounds?.towingRateMin ?? 0}–{bounds?.towingRateMax ?? 15} NC/km)
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={settingsForm.towingRatePerKm}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, towingRatePerKm: Number(e.target.value) })
                  }
                  className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label className="text-muted-foreground">
                  Maks Towing (0 = bebas, cap {bounds?.maxFeeCapLimit ?? 25000})
                </label>
                <input
                  type="number"
                  value={settingsForm.towingMaxFee}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, towingMaxFee: Number(e.target.value) })
                  }
                  className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground"
                />
              </div>
            </div>
          </div>

          {/* Self-Storing Governance */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-foreground">
                  Kebijakan Self-Storing (Kru Ambil Order Armadanya Sendiri)
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Atur apakah kru Storing diperbolehkan menangani order armadanya sendiri, beserta persentase upah / penalti pendapatannya. Rating diri sendiri selalu dikunci otomatis.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settingsForm.selfAllowed}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, selfAllowed: e.target.checked })
                }
                className="w-5 h-5 accent-primary rounded cursor-pointer"
              />
            </div>

            {settingsForm.selfAllowed && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-border/60">
                <div className="space-y-1">
                  <label className="text-muted-foreground">
                    Pendapatan Diterima (0–100%, mis. 50 = penalti 50%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={settingsForm.selfPayoutPercent}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        selfPayoutPercent: Math.max(0, Math.min(100, Number(e.target.value))),
                      })
                    }
                    className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground"
                  />
                </div>
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-muted-foreground">
                    Catatan Kebijakan Head of Storing (Tampil ke Kru &amp; Tiket)
                  </label>
                  <input
                    type="text"
                    value={settingsForm.selfPolicyNote}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, selfPolicyNote: e.target.value })
                    }
                    maxLength={300}
                    placeholder="Contoh: Diizinkan sementara saat kru sepi dengan potongan upah 50%."
                    className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Daily Limit & SLA */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
            <h3 className="text-sm font-bold text-foreground">
              Kuota Harian Kru &amp; Indikator SLA
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="space-y-1">
                <label className="text-muted-foreground">
                  Batas Order Harian/Kru (0 = Tanpa Batas, reset 00:00 WIB)
                </label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={settingsForm.dailyOrderLimitPerCrew}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      dailyOrderLimitPerCrew: Number(e.target.value),
                    })
                  }
                  className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label className="text-muted-foreground">Pengingat SLA Order Menganggur (Jam)</label>
                <input
                  type="number"
                  min={1}
                  max={168}
                  value={settingsForm.slaReminderHours}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, slaReminderHours: Number(e.target.value) })
                  }
                  className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label className="text-muted-foreground">Flag Perlu Perhatian Klaim Lama (Jam)</label>
                <input
                  type="number"
                  min={1}
                  max={168}
                  value={settingsForm.staleClaimAlertHours}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      staleClaimAlertHours: Number(e.target.value),
                    })
                  }
                  className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
              <input
                type="text"
                value={settingsForm.auditNote}
                onChange={(e) => setSettingsForm({ ...settingsForm, auditNote: e.target.value })}
                placeholder="Catatan singkat alasan perubahan kebijakan (opsional, masuk audit log)..."
                className="flex-1 min-h-[42px] rounded-xl border border-input bg-background px-3 text-xs text-foreground"
              />
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {savingSettings && <Loader2 size={14} className="animate-spin" />}
                Simpan Pengaturan Divisi
              </button>
            </div>

            {Array.isArray(config?.settingsAuditLog) && config.settingsAuditLog.length > 0 && (
              <div className="pt-3 border-t border-border/60 space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">
                  Riwayat Perubahan Kebijakan Terakhir
                </p>
                <div className="space-y-1 max-h-40 overflow-y-auto text-[11px] text-muted-foreground">
                  {config.settingsAuditLog.slice(0, 10).map((log, i) => (
                    <p key={i}>
                      <strong className="text-foreground">{log.actorName}</strong> ({fmtWIB(log.at)}):{" "}
                      {log.summary}
                      {log.note ? ` — "${log.note}"` : ""}
                    </p>
                  ))}
                </div>
              </div>
            )}
          </div>
        </form>
      )}

      {/* Crew Work History Drawer/Modal */}
      {selectedCrewDetail && (
        <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  Riwayat Kerja: {selectedCrewDetail.name}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {selectedCrewDetail.completed} selesai • {selectedCrewDetail.released} lepas •{" "}
                  {selectedCrewDetail.totalKm.toLocaleString("id-ID")} km • Completion Rate{" "}
                  {selectedCrewDetail.completionRate}%
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCrewDetail(null)}
                className="p-2 rounded-lg hover:bg-muted cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2">
              {selectedCrewDetail.jobs.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-6">
                  Belum ada catatan tugas pada periode ini.
                </p>
              ) : (
                selectedCrewDetail.jobs.map((j: any, i: number) => (
                  <div
                    key={i}
                    className="rounded-xl border border-border bg-background/60 p-3 text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold text-foreground">
                        {j.spkNumber} •{" "}
                        <span
                          className={
                            j.outcome === "completed" ? "text-emerald-400" : "text-amber-400"
                          }
                        >
                          {j.outcome === "completed" ? "Selesai" : "Dilepas"}
                        </span>
                      </span>
                      <span className="text-muted-foreground">{fmtWIB(j.date)}</span>
                    </div>
                    <p className="text-foreground">
                      {j.route} ({j.distanceKm} km)
                      {j.truckyJobId && (
                        <>
                          {" "}•{" "}
                          <Link
                            href={`/jobs/${j.truckyJobId}`}
                            className="text-primary hover:underline inline-flex items-center gap-0.5 font-mono"
                          >
                            Job #{j.truckyJobId} <ExternalLink size={10} />
                          </Link>
                        </>
                      )}
                    </p>
                    {j.outcome === "completed" ? (
                      <p className="text-muted-foreground">
                        Upah: <strong className="text-emerald-400">{j.payout.toLocaleString("id-ID")} NC</strong>
                        {j.deliveryMin != null ? ` • Kirim ${j.deliveryMin} mnt` : ""}
                        {j.rating ? ` • Rating ${j.rating}/5` : ""}
                        {j.ratingComment ? ` ("${j.ratingComment}")` : ""}
                      </p>
                    ) : (
                      <p className="text-amber-300">Alasan lepas: {j.releaseReason || "-"}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Cooldown Modal */}
      {cooldownTarget && (
        <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-foreground">
              Kelola Cooldown: {cooldownTarget.name}
            </h3>
            {cooldownTarget.isOnCooldown && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 flex items-center justify-between gap-2 text-xs">
                <span className="text-amber-300">Kru saat ini sedang dalam masa cooldown.</span>
                <button
                  type="button"
                  disabled={savingCd}
                  onClick={() => handleCooldownSubmit("lift")}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                >
                  Cabut Cooldown
                </button>
              </div>
            )}
            <div className="space-y-2 text-xs">
              <label className="text-muted-foreground block">Durasi Cooldown Baru (Jam)</label>
              <input
                type="number"
                min={1}
                max={720}
                value={cdHours}
                onChange={(e) => setCdHours(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3 text-foreground"
              />
              <label className="text-muted-foreground block">Alasan Disipliner (Wajib)</label>
              <textarea
                rows={2}
                value={cdReason}
                onChange={(e) => setCdReason(e.target.value)}
                maxLength={300}
                placeholder="Contoh: Melepas order berulang kali tanpa kabar..."
                className="w-full rounded-xl border border-input bg-background p-3 text-foreground"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCooldownTarget(null)}
                className="px-4 py-2 rounded-xl border border-border text-xs font-semibold text-muted-foreground cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={savingCd || !cdReason.trim()}
                onClick={() => handleCooldownSubmit("set")}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-500 disabled:opacity-40 cursor-pointer"
              >
                {savingCd && <Loader2 size={13} className="animate-spin" />}
                Terapkan Cooldown
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Moderation Reason Modal */}
      {modModal && (
        <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-foreground">
              {modModal.kind === "release"
                ? `Lepas Klaim (${modModal.order.storing?.spkNumber})`
                : modModal.kind === "cancel"
                  ? `Batalkan & Refund (${modModal.order.storing?.spkNumber})`
                  : modModal.kind === "complete_service"
                    ? `Selesaikan Servis Manual (${modModal.order.storing?.spkNumber})`
                    : `Verifikasi Manual / Force Complete (${modModal.order.storing?.spkNumber})`}
            </h3>
            <p className="text-xs text-muted-foreground">
              {modModal.kind === "force_complete"
                ? "Gunakan hanya untuk kasus force majeure (mis. job canceled akibat update versi game / crash mendekati tujuan). Upah kru akan langsung dicairkan."
                : modModal.kind === "complete_service"
                  ? "Status armada akan langsung dikembalikan ke aktif, interval servis dan komponen diperbarui, arsip BAST dikirim, serta channel tiket Discord ditutup."
                  : modModal.kind === "cancel"
                    ? "Order akan dibatalkan, seluruh dana NC & voucher dikembalikan ke driver, dan channel tiket Discord akan diarsipkan lalu dihapus."
                    : "Klaim kru akan dilepas dan order kembali ke antrean terbuka."}
            </p>
            <textarea
              rows={3}
              value={modReason}
              onChange={(e) => setModReason(e.target.value)}
              maxLength={300}
              placeholder="Tuliskan alasan resmi untuk catatan audit log..."
              className="w-full rounded-xl border border-input bg-background p-3 text-xs text-foreground"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModModal(null)}
                className="px-4 py-2 rounded-xl border border-border text-xs font-semibold text-muted-foreground cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busyModId === modModal.order._id || !modReason.trim()}
                onClick={handleModAction}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                {busyModId === modModal.order._id && (
                  <Loader2 size={13} className="animate-spin" />
                )}
                Konfirmasi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
