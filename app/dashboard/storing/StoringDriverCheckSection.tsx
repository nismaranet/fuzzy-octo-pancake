"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  UserSearch,
  Search,
  RefreshCw,
  Loader2,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  Flame,
  Gauge,
  Activity,
  Truck,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Clock,
  Star,
} from "lucide-react";
import UserBadges from "@/components/icons/UserBadges";
import { NO_CACHE_FETCH_OPTIONS } from "@/lib/antiCache";
import { showAlert } from "@/lib/dialog";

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

function fmtMonthLabel(ym: string) {
  const [y, m] = ym.split("-");
  const names = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const idx = Number(m) - 1;
  return `${names[idx] || m} ${y?.slice(2) || ""}`;
}

function gradeBadgeClasses(grade: string) {
  switch (grade) {
    case "S":
      return "bg-amber-500/15 text-amber-400 border-amber-500/40";
    case "A":
      return "bg-emerald-500/15 text-emerald-400 border-emerald-500/40";
    case "B":
      return "bg-sky-500/15 text-sky-400 border-sky-500/40";
    case "C":
      return "bg-orange-500/15 text-orange-400 border-orange-500/40";
    case "D":
      return "bg-red-500/15 text-red-400 border-red-500/40";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
}

function signalClasses(level: string) {
  if (level === "good") return "bg-emerald-500/10 border-emerald-500/30 text-emerald-300";
  if (level === "warn") return "bg-amber-500/10 border-amber-500/30 text-amber-300";
  return "bg-red-500/10 border-red-500/30 text-red-300";
}

function SignalIcon({ level }: { level: string }) {
  if (level === "good") return <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />;
  if (level === "warn") return <AlertTriangle size={14} className="text-amber-400 shrink-0" />;
  return <XCircle size={14} className="text-red-400 shrink-0" />;
}

export default function StoringDriverCheckSection({
  initialDiscordId,
}: {
  initialDiscordId?: string | null;
}) {
  const [query, setQuery] = useState("");
  const [candidates, setCandidates] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);

  const [selectedDiscordId, setSelectedDiscordId] = useState<string>(initialDiscordId || "");
  const [dossier, setDossier] = useState<any>(null);
  const [loadingDossier, setLoadingDossier] = useState(false);
  const [refreshingScore, setRefreshingScore] = useState(false);

  const searchDrivers = useCallback(async (q: string) => {
    setSearching(true);
    try {
      const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
      const res = await fetch(`/api/storing/driver-check${qs}`, {
        ...NO_CACHE_FETCH_OPTIONS,
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setCandidates(json.results || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setSearching(false);
    }
  }, []);

  const loadDossier = useCallback(async (discordId: string, refreshScore = false) => {
    if (!discordId) return;
    if (refreshScore) setRefreshingScore(true);
    else setLoadingDossier(true);

    try {
      const qs = new URLSearchParams({
        discordId,
        ...(refreshScore ? { refreshScore: "1" } : {}),
      });
      const res = await fetch(`/api/storing/driver-check?${qs.toString()}`, {
        ...NO_CACHE_FETCH_OPTIONS,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memuat data driver.");
      setDossier(json);
    } catch (err: any) {
      await showAlert(err?.message || "Gagal memuat data keaktifan driver.");
    } finally {
      setLoadingDossier(false);
      setRefreshingScore(false);
    }
  }, []);

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      searchDrivers(query);
    }, 250);
    return () => clearTimeout(timer);
  }, [query, searchDrivers]);

  // Sync external initialDiscordId shortcut
  useEffect(() => {
    if (initialDiscordId) {
      setSelectedDiscordId(initialDiscordId);
      loadDossier(initialDiscordId, false);
    }
  }, [initialDiscordId, loadDossier]);

  const handleSelectCandidate = (discordId: string) => {
    setSelectedDiscordId(discordId);
    loadDossier(discordId, false);
  };

  const maxMonthlyJobs = Math.max(
    1,
    ...(dossier?.activity?.monthlyTrend || []).map((m: any) => Number(m.jobs || 0))
  );

  return (
    <div className="space-y-5">
      {/* Search Bar & Candidate Selector */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
            <UserSearch size={16} className="text-primary" />
            Cek Keaktifan, Driving Score &amp; Hardcore Driver
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Cari pendaftar atau anggota berdasarkan Nama, Discord ID, atau Trucky ID untuk meninjau konsistensi aktivitas, kualitas mengemudi, mode Hardcore, serta catatan penalti di Nismara Transport.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-5 relative">
            <Search
              size={14}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ketik nama driver, Discord ID, atau Trucky ID..."
              className="w-full min-h-[42px] rounded-xl border border-input bg-background pl-9 pr-9 text-xs text-foreground"
            />
            {searching && (
              <Loader2
                size={14}
                className="animate-spin absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
            )}
          </div>

          <div className="lg:col-span-7">
            <div className="max-h-44 overflow-y-auto rounded-xl border border-border bg-background divide-y divide-border/50">
              {candidates.length === 0 ? (
                <p className="px-3.5 py-4 text-xs text-muted-foreground text-center">
                  {searching ? "Mencari driver..." : "Tidak ada driver yang cocok."}
                </p>
              ) : (
                candidates.map((c) => {
                  const isSelected = selectedDiscordId === c.discordId;
                  return (
                    <button
                      key={c.discordId}
                      type="button"
                      onClick={() => handleSelectCandidate(c.discordId)}
                      className={`w-full px-3.5 py-2.5 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-primary/15 text-foreground"
                          : "hover:bg-muted/60 text-foreground"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {c.avatar ? (
                          <img
                            src={c.avatar}
                            alt={c.name}
                            className="w-7 h-7 rounded-full object-cover border border-border shrink-0"
                          />
                        ) : (
                          <div className="w-7 h-7 rounded-full bg-muted flex items-center justify-center text-[11px] font-bold shrink-0">
                            {c.name?.[0]?.toUpperCase() || "D"}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="font-semibold truncate">
                            {c.name}{" "}
                            {c.truckyId && (
                              <span className="font-mono text-[10px] text-muted-foreground">
                                #{c.truckyId}
                              </span>
                            )}
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            Lv.{c.level} • {c.drivingScore?.recent30dJobs || 0} job (30h)
                            {c.storingRole && c.storingRole !== "none"
                              ? ` • Storing: ${String(c.storingRole).toUpperCase()}`
                              : ""}
                            {c.isOnLeave ? " • Sedang Cuti" : ""}
                            {c.isOnHold ? " • Account Hold" : ""}
                          </p>
                        </div>
                      </div>

                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${gradeBadgeClasses(
                          c.drivingScore?.grade || "UNRANKED"
                        )}`}
                      >
                        {c.drivingScore?.grade === "UNRANKED"
                          ? "Unranked"
                          : `Grade ${c.drivingScore?.grade}${c.drivingScore?.score != null ? ` (${c.drivingScore.score})` : ""}`}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Loading Dossier */}
      {loadingDossier && (
        <div className="rounded-2xl border border-border bg-card p-10 flex flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
          <Loader2 size={22} className="animate-spin text-primary" />
          <span>Mengambil riwayat aktivitas dan menghitung Driving Score driver...</span>
        </div>
      )}

      {/* Empty State */}
      {!loadingDossier && !dossier && (
        <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center space-y-2">
          <UserSearch size={28} className="mx-auto text-muted-foreground" />
          <p className="text-sm font-semibold text-foreground">Pilih driver untuk diperiksa</p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Klik salah satu driver dari daftar pencarian di atas untuk melihat laporan lengkap keaktifan, Driving Score, performa Hardcore, dan catatan penalti.
          </p>
        </div>
      )}

      {/* Full Vetting Dossier */}
      {!loadingDossier && dossier && (
        <div className="space-y-5">
          {/* Candidate Identity Card */}
          <div className="relative z-20 rounded-2xl border border-border bg-card p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                {dossier.profile.avatar ? (
                  <img
                    src={dossier.profile.avatar}
                    alt={dossier.profile.name}
                    className="w-14 h-14 rounded-2xl object-cover border border-border shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-2xl bg-muted flex items-center justify-center text-lg font-bold shrink-0">
                    {dossier.profile.name?.[0]?.toUpperCase() || "D"}
                  </div>
                )}
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {dossier.profile.truckyId ? (
                      <Link
                        href={`/profile/${dossier.profile.truckyId}`}
                        className="text-base font-bold text-foreground hover:underline truncate"
                      >
                        {dossier.profile.name}
                      </Link>
                    ) : (
                      <h4 className="text-base font-bold text-foreground truncate">
                        {dossier.profile.name}
                      </h4>
                    )}
                    <UserBadges
                      role={dossier.profile.discordRole || dossier.profile.role}
                      isBooster={dossier.profile.isBooster === true}
                      isNismaraPlus={dossier.profile.isNismaraPlus === true}
                      nismaraPlusStartedAt={dossier.profile.nismaraPlusStartedAt}
                      topManager={dossier.profile.topManager}
                      truckyRank={dossier.profile.truckyRank}
                    />
                    {dossier.profile.storingRole !== "none" && (
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/30">
                        Storing: {dossier.profile.storingRole}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                    <span>Level {dossier.profile.level}</span>
                    <span>•</span>
                    <span className="font-mono">Discord: {dossier.profile.discordId}</span>
                    {dossier.profile.truckyId && (
                      <>
                        <span>•</span>
                        <Link
                          href={`/profile/${dossier.profile.truckyId}`}
                          className="text-primary hover:underline inline-flex items-center gap-1 font-medium"
                        >
                          Profil Publik (#{dossier.profile.truckyId}) <ExternalLink size={11} />
                        </Link>
                      </>
                    )}
                  </p>
                  <p className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                    <span>Bergabung: {fmtWIB(dossier.profile.joinedAt)}</span>
                    <span>•</span>
                    <span>
                      Job terakhir:{" "}
                      <strong className="text-foreground">
                        {dossier.activity.lastCompletedAt
                          ? `${fmtWIB(dossier.activity.lastCompletedAt)} (${dossier.activity.daysSinceLastJob === 0 ? "hari ini" : `${dossier.activity.daysSinceLastJob} hari lalu`})`
                          : "Belum pernah selesai job"}
                      </strong>
                    </span>
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={refreshingScore}
                onClick={() => loadDossier(dossier.profile.discordId, true)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw size={13} className={refreshingScore ? "animate-spin" : ""} />
                Hitung Ulang Score
              </button>
            </div>

            {/* 5 Quick Screening Signals */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 pt-2 border-t border-border/60">
              {Object.entries(dossier.signals || {}).map(([key, sig]: [string, any]) => (
                <div
                  key={key}
                  className={`rounded-xl border px-3 py-2 flex items-center gap-2 text-[11px] font-semibold ${signalClasses(
                    sig.level
                  )}`}
                >
                  <SignalIcon level={sig.level} />
                  <span className="leading-snug">{sig.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Activity Windows KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-border bg-card p-4 space-y-1">
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <Clock size={12} className="text-primary" /> 7 Hari Terakhir
              </p>
              <p className="text-xl font-bold text-foreground">
                {dossier.activity.jobs7d} <span className="text-xs font-normal text-muted-foreground">job</span>
              </p>
              <p className="text-[11px] text-muted-foreground">
                {dossier.activity.km7d.toLocaleString("id-ID")} km • {dossier.activity.activeDays7d} hari aktif
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4 space-y-1">
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <Activity size={12} className="text-emerald-400" /> 30 Hari Terakhir
              </p>
              <p className="text-xl font-bold text-foreground">
                {dossier.activity.jobs30d} <span className="text-xs font-normal text-muted-foreground">job</span>
              </p>
              <p className="text-[11px] text-muted-foreground">
                {dossier.activity.km30d.toLocaleString("id-ID")} km • {dossier.activity.activeDays30d} hari aktif
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4 space-y-1">
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <Truck size={12} className="text-sky-400" /> 90 Hari Terakhir
              </p>
              <p className="text-xl font-bold text-foreground">
                {dossier.activity.jobs90d} <span className="text-xs font-normal text-muted-foreground">job</span>
              </p>
              <p className="text-[11px] text-muted-foreground">
                {dossier.activity.km90d.toLocaleString("id-ID")} km
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4 space-y-1">
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <ShieldCheck size={12} className="text-amber-400" /> Total &amp; Penyelesaian
              </p>
              <p className="text-xl font-bold text-foreground">
                {dossier.activity.totalCompleted.toLocaleString("id-ID")}{" "}
                <span className="text-xs font-normal text-muted-foreground">selesai</span>
              </p>
              <p className="text-[11px] text-muted-foreground">
                {dossier.activity.completionRate}% sukses ({dossier.activity.totalCanceled} batal) •{" "}
                {dossier.activity.totalKmAll.toLocaleString("id-ID")} km
              </p>
            </div>
          </div>

          {/* Driving Score + Hardcore + 6-Month Trend */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Driving Score Breakdown */}
            <div className="lg:col-span-6 rounded-2xl border border-border bg-card p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                    <Gauge size={15} className="text-primary" /> Driving Score
                  </h4>
                  <p className="text-[11px] text-muted-foreground">
                    Sampel {dossier.drivingScore.sampleSize} job terakhir • Status:{" "}
                    <strong className="text-foreground uppercase">{dossier.drivingScore.status}</strong>
                  </p>
                </div>
                <div
                  className={`px-3.5 py-2 rounded-xl border text-center ${gradeBadgeClasses(
                    dossier.drivingScore.grade
                  )}`}
                >
                  <p className="text-lg font-black leading-none">{dossier.drivingScore.grade}</p>
                  <p className="text-[11px] font-bold mt-0.5">
                    {dossier.drivingScore.score != null ? `${dossier.drivingScore.score}/100` : "Kalibrasi"}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                {[
                  ["Safety & Kendali Kerusakan", dossier.drivingScore.breakdown.safety, "bg-emerald-500"],
                  ["Disiplin Kecepatan", dossier.drivingScore.breakdown.speed, "bg-sky-500"],
                  ["Kebersihan & Ketepatan", dossier.drivingScore.breakdown.clean, "bg-indigo-500"],
                  ["Kepatuhan Lalu Lintas", dossier.drivingScore.breakdown.traffic, "bg-amber-500"],
                ].map(([label, val, barColor]) => {
                  const pct = Math.max(0, Math.min(100, Number(val || 0)));
                  return (
                    <div key={String(label)} className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-muted-foreground">{label}</span>
                        <span className="font-bold text-foreground">{pct.toFixed(1)}</span>
                      </div>
                      <div className="h-2 rounded-full bg-muted overflow-hidden">
                        <div
                          className={`h-full rounded-full ${barColor}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-border/60 text-[11px]">
                <div className="rounded-xl bg-background/60 border border-border/60 p-2.5">
                  <p className="text-muted-foreground">Real Miles Rate</p>
                  <p className="font-bold text-foreground mt-0.5">
                    {dossier.drivingScore.breakdown.realMilesRate}%
                  </p>
                </div>
                <div className="rounded-xl bg-background/60 border border-border/60 p-2.5">
                  <p className="text-muted-foreground">Rata-rata Damage</p>
                  <p className="font-bold text-foreground mt-0.5">
                    Truk {dossier.drivingScore.breakdown.avgDamageVehicle}% • Muatan{" "}
                    {dossier.drivingScore.breakdown.avgDamageCargo}%
                  </p>
                </div>
                <div className="rounded-xl bg-background/60 border border-border/60 p-2.5">
                  <p className="text-muted-foreground">On-Time &amp; Denda</p>
                  <p className="font-bold text-foreground mt-0.5">
                    {dossier.drivingScore.breakdown.onTimeRate}% • {dossier.drivingScore.breakdown.finesPer1000Km}/1k km
                  </p>
                </div>
              </div>
            </div>

            {/* Hardcore & Game Split + 6-Month Chart */}
            <div className="lg:col-span-6 space-y-4">
              <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                  <Flame size={15} className="text-orange-400" /> Statistik Mode Hardcore &amp; Game
                </h4>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="rounded-xl bg-background/60 border border-border/60 p-3">
                    <p className="text-[11px] text-muted-foreground">Hardcore (30 Hari)</p>
                    <p className="text-base font-bold text-orange-400 mt-0.5">
                      {dossier.hardcore.count30d} job ({dossier.hardcore.rate30d}%)
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      Rating rata-rata: {dossier.hardcore.avgRating30d}/5
                    </p>
                  </div>

                  <div className="rounded-xl bg-background/60 border border-border/60 p-3">
                    <p className="text-[11px] text-muted-foreground">Hardcore (Total)</p>
                    <p className="text-base font-bold text-foreground mt-0.5">
                      {dossier.hardcore.countAll} job ({dossier.hardcore.rateAll}%)
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      Rating rata-rata: {dossier.hardcore.avgRatingAll}/5
                    </p>
                  </div>

                  <div className="rounded-xl bg-background/60 border border-border/60 p-3">
                    <p className="text-[11px] text-muted-foreground">0% Damage (30 Hari)</p>
                    <p className="text-base font-bold text-emerald-400 mt-0.5">
                      {dossier.hardcore.zeroDamageRate30d}%
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {dossier.hardcore.zeroDamage30d} dari {dossier.activity.jobs30d} job
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl bg-background/60 border border-border/60 p-3 flex items-center justify-between">
                    <span className="text-muted-foreground font-semibold">ETS2</span>
                    <span className="font-bold text-foreground">
                      {dossier.activity.ets2Jobs} job ({dossier.activity.ets2Km.toLocaleString("id-ID")} km)
                    </span>
                  </div>
                  <div className="rounded-xl bg-background/60 border border-border/60 p-3 flex items-center justify-between">
                    <span className="text-muted-foreground font-semibold">ATS</span>
                    <span className="font-bold text-foreground">
                      {dossier.activity.atsJobs} job ({dossier.activity.atsKm.toLocaleString("id-ID")} km)
                    </span>
                  </div>
                </div>
              </div>

              {/* 6-Month Activity Bar Trend */}
              <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-foreground">
                    Tren Keaktifan 6 Bulan Terakhir (Total Job vs Hardcore)
                  </h4>
                  <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 rounded-sm bg-primary/70 inline-block" /> Total
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 rounded-sm bg-orange-400 inline-block" /> Hardcore
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-6 gap-2 items-end h-28 pt-2">
                  {(dossier.activity.monthlyTrend || []).map((m: any) => {
                    const totalH = Math.max(4, Math.round((Number(m.jobs || 0) / maxMonthlyJobs) * 100));
                    const hcH =
                      m.jobs > 0
                        ? Math.round((Number(m.hardcoreJobs || 0) / Number(m.jobs || 1)) * 100)
                        : 0;
                    return (
                      <div key={m.month} className="flex flex-col items-center gap-1 h-full justify-end">
                        <span className="text-[10px] font-bold text-foreground">{m.jobs}</span>
                        <div
                          className="w-full max-w-[34px] rounded-t-lg bg-primary/30 border border-primary/40 relative overflow-hidden flex items-end"
                          style={{ height: `${totalH}%` }}
                          title={`${fmtMonthLabel(m.month)}: ${m.jobs} job (${m.hardcoreJobs} Hardcore, ${m.km.toLocaleString("id-ID")} km)`}
                        >
                          {m.hardcoreJobs > 0 && (
                            <div
                              className="w-full bg-orange-400/80"
                              style={{ height: `${hcH}%` }}
                            />
                          )}
                        </div>
                        <span className="text-[10px] text-muted-foreground">{fmtMonthLabel(m.month)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Discipline, Penalties, Storing History & Fleets */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                  <ShieldAlert size={15} className="text-red-400" /> Catatan Penalti
                </h4>
                <span
                  className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${
                    dossier.discipline.totalPoints === 0
                      ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                      : "bg-red-500/15 text-red-400 border-red-500/30"
                  }`}
                >
                  {dossier.discipline.totalPoints} Poin Aktif
                </span>
              </div>

              {dossier.discipline.recentPenalties.length === 0 ? (
                <p className="text-xs text-muted-foreground py-3">
                  Tidak ada riwayat catatan penalti.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-44 overflow-y-auto text-xs">
                  {dossier.discipline.recentPenalties.map((p: any, i: number) => (
                    <div
                      key={i}
                      className="rounded-xl border border-border/60 bg-background/60 px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-foreground font-medium truncate">{p.reason}</p>
                        <p className="text-[10px] text-muted-foreground">{fmtWIB(p.createdAt)}</p>
                      </div>
                      <span
                        className={`font-mono font-bold shrink-0 ${
                          p.type === "remove" || p.type === "redeem"
                            ? "text-emerald-400"
                            : "text-red-400"
                        }`}
                      >
                        {p.type === "remove" || p.type === "redeem" ? "-" : "+"}
                        {Math.abs(p.points)} pt
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
              <h4 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                <Truck size={15} className="text-primary" /> Riwayat Storing &amp; Armada Pribadi
              </h4>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-xl bg-background/60 border border-border/60 p-2.5">
                  <p className="text-[10px] text-muted-foreground">Order Selesai</p>
                  <p className="font-bold text-foreground mt-0.5">
                    {dossier.discipline.storingHistory.completedOrders}
                  </p>
                </div>
                <div className="rounded-xl bg-background/60 border border-border/60 p-2.5">
                  <p className="text-[10px] text-muted-foreground">Order Dilepas</p>
                  <p className="font-bold text-amber-400 mt-0.5">
                    {dossier.discipline.storingHistory.releasedOrders}
                  </p>
                </div>
                <div className="rounded-xl bg-background/60 border border-border/60 p-2.5">
                  <p className="text-[10px] text-muted-foreground">Rating Kru</p>
                  <p className="font-bold text-foreground mt-0.5 flex items-center gap-1">
                    {dossier.discipline.storingHistory.avgRating != null ? (
                      <>
                        <Star size={11} className="text-amber-400 fill-amber-400" />
                        {dossier.discipline.storingHistory.avgRating}/5
                      </>
                    ) : (
                      "-"
                    )}
                  </p>
                </div>
              </div>

              {dossier.discipline.storingHistory.isOnCooldown && (
                <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-3 py-2">
                  Sedang dalam cooldown Storing hingga {fmtWIB(dossier.discipline.storingHistory.cooldownUntil)}
                  {dossier.discipline.storingHistory.cooldownReason
                    ? ` (${dossier.discipline.storingHistory.cooldownReason})`
                    : ""}
                </p>
              )}

              <div className="space-y-1">
                <p className="text-[11px] font-semibold text-muted-foreground">
                  Armada Dimiliki ({dossier.fleets.length} unit)
                </p>
                {dossier.fleets.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Belum memiliki armada pribadi.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {dossier.fleets.slice(0, 8).map((f: any) => (
                      <span
                        key={f.id}
                        className="text-[11px] px-2.5 py-1 rounded-lg bg-background border border-border text-foreground"
                      >
                        #{f.fleetNumber} {f.fleetName}
                        {f.lastCity ? ` (${f.lastCity})` : ""}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Recent 10 Completed Jobs */}
          <div className="rounded-2xl border border-border bg-card overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
              <h4 className="text-sm font-bold text-foreground">10 Pengiriman Terakhir</h4>
              <span className="text-[11px] text-muted-foreground">Klik Job ID untuk detail lengkap</span>
            </div>
            <table className="w-full text-xs">
              <thead className="bg-muted/40 border-b border-border text-muted-foreground">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Job</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Rute &amp; Muatan</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Jarak</th>
                  <th className="text-center px-4 py-2.5 font-semibold">Hardcore</th>
                  <th className="text-center px-4 py-2.5 font-semibold">Miles</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Damage</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Selesai (WIB)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {dossier.recentJobs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                      Belum ada riwayat pengiriman selesai.
                    </td>
                  </tr>
                ) : (
                  dossier.recentJobs.map((j: any) => (
                    <tr key={j.jobId} className="hover:bg-muted/20">
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <Link
                          href={`/jobs/${j.jobId}`}
                          className="font-mono font-bold text-primary hover:underline inline-flex items-center gap-1"
                        >
                          #{j.jobId} <ExternalLink size={10} />
                        </Link>
                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-semibold">
                          {j.game}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-foreground">
                          {j.sourceCity} &rarr; {j.destinationCity}
                        </p>
                        <p className="text-[10px] text-muted-foreground">{j.cargoName}</p>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono">
                        {j.distanceKm.toLocaleString("id-ID")} km
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        {j.isHardcore ? (
                          <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-400 border border-orange-500/30 font-bold text-[10px]">
                            <Flame size={10} /> {j.hardcoreRating}/5
                          </span>
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            j.isRealMiles
                              ? "bg-emerald-500/15 text-emerald-400"
                              : "bg-red-500/15 text-red-400"
                          }`}
                        >
                          {j.isRealMiles ? "Real" : "Race"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono">
                        <span
                          className={
                            j.damageVehicle === 0 && j.damageCargo === 0
                              ? "text-emerald-400"
                              : "text-amber-400"
                          }
                        >
                          {j.damageVehicle}% / {j.damageCargo}%
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right text-muted-foreground whitespace-nowrap">
                        {fmtWIB(j.completedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
