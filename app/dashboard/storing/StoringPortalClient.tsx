"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  Wrench,
  Truck,
  MapPin,
  Clock,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  FileText,
  Send,
  Camera,
  ShieldAlert,
  Coins,
  Star,
  ClipboardList,
  BarChart3,
  Loader2,
  XCircle,
  ExternalLink,
  Sparkles,
} from "lucide-react";
import UserBadges from "@/components/icons/UserBadges";
import { NO_CACHE_FETCH_OPTIONS } from "@/lib/antiCache";
import { showAlert, showConfirm } from "@/lib/dialog";
import { compressImageToWebP } from "@/lib/imageUtils";
import type { StoringAccessInfo } from "@/lib/storingAuth";
import { resolveEffectiveStoringConfig } from "@/lib/storingEventsShared";
import {
  computeServiceProgress,
  formatDurationHuman,
  getOrderServicePartTags,
  STORING_STATUS_LABELS,
} from "@/lib/storingProgress";
import StoringManagementPanel from "./StoringManagementPanel";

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

const RP_NOTE_PRESETS = [
  "Baru berangkat membawa sparepart / unit towing dari Hub.",
  "Sedang melintas di jalur tol, kondisi lalu lintas lancar.",
  "Istirahat sebentar di Rest Area, lanjut perjalanan segera.",
  "Sudah memasuki wilayah kota tujuan, segera tiba di lokasi armada.",
];

export default function StoringPortalClient({
  currentDiscordId,
  initialAccess,
}: {
  currentDiscordId: string;
  initialAccess: StoringAccessInfo;
}) {
  const router = useRouter();
  const { data: session } = useSession();

  const [tab, setTab] = useState<"board" | "active" | "in_service" | "history" | "manage">("board");
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [completeModalOrder, setCompleteModalOrder] = useState<any | null>(null);
  const [completeReason, setCompleteReason] = useState("");
  const [gameFilter, setGameFilter] = useState<"all" | "1" | "2">("all");
  const [modeFilter, setModeFilter] = useState<"all" | "storing_parts" | "storing_towing">("all");

  // Active mission form states
  const [busyId, setBusyId] = useState<string | null>(null);
  const [jobIdInput, setJobIdInput] = useState("");
  const [replaceJobMode, setReplaceJobMode] = useState(false);

  // RP Note states (deferred upload!)
  const [noteMessage, setNoteMessage] = useState("");
  const [noteCity, setNoteCity] = useState("");
  const [notePhotoFile, setNotePhotoFile] = useState<File | null>(null);
  const [notePhotoPreview, setNotePhotoPreview] = useState<string | null>(null);
  const [sendingNote, setSendingNote] = useState(false);

  // Arrival confirmation modal states
  const [arrivalOrder, setArrivalOrder] = useState<any | null>(null);
  const [arrivalNote, setArrivalNote] = useState("");
  const [arrivalPhotoFile, setArrivalPhotoFile] = useState<File | null>(null);
  const [arrivalPhotoPreview, setArrivalPhotoPreview] = useState<string | null>(null);

  // Release modal states
  const [releaseOrder, setReleaseOrder] = useState<any | null>(null);
  const [releasePreset, setReleasePreset] = useState<"self_release" | "game_update_or_canceled">(
    "self_release"
  );
  const [releaseReason, setReleaseReason] = useState("");

  const fetchBoard = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ game: gameFilter, mode: modeFilter });
      const res = await fetch(`/api/storing/orders?${qs.toString()}`, {
        ...NO_CACHE_FETCH_OPTIONS,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memuat data Storing.");
      setData(json);
    } catch (err: any) {
      await showAlert(err?.message || "Gagal memuat data Storing.");
    } finally {
      setLoading(false);
    }
  }, [gameFilter, modeFilter]);

  useEffect(() => {
    fetchBoard();
  }, [fetchBoard]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const access: StoringAccessInfo = data?.access || initialAccess;
  const config = data?.config;
  const ongoingJob = data?.ongoingJob;
  const dailyQuota = data?.dailyQuota || { used: 0, limit: 0 };
  const myStats = data?.myStats || {
    completedDeliveries: 0,
    totalEarnings: 0,
    totalDistanceKm: 0,
    avgRating: null,
  };
  const openOrders: any[] = data?.openOrders || [];
  const myActiveOrders: any[] = data?.myActiveOrders || [];
  const inServiceOrders: any[] = data?.inServiceOrders || [];
  const myHistory: any[] = data?.myHistory || [];
  const moderationOrders: any[] = data?.moderationOrders || [];

  const overdueServiceCount = inServiceOrders.filter((o) => {
    const p = computeServiceProgress(o.maintenanceStartAt, o.maintenanceEndAt, nowMs);
    return p.isOverdue || p.isMissingSchedule;
  }).length;

  const hasActiveDelivery = myActiveOrders.some((o) =>
    ["storing_claimed", "storing_in_transit"].includes(o.status)
  );
  const quotaReached = dailyQuota.limit > 0 && dailyQuota.used >= dailyQuota.limit;
  const claimBlockedReason = access.isOnCooldown
    ? `Akun sedang cooldown hingga ${fmtWIB(access.cooldownUntil)}${access.cooldownReason ? ` (${access.cooldownReason})` : ""}`
    : ongoingJob
      ? `Anda sedang menjalankan pengiriman aktif (Job #${ongoingJob.jobId}: ${ongoingJob.sourceCity} -> ${ongoingJob.destinationCity}). Selesaikan dulu sebelum mengambil order.`
      : hasActiveDelivery
        ? "Anda sudah memiliki 1 misi Storing aktif. Selesaikan misi di tab Misi Aktif Saya terlebih dahulu."
        : quotaReached
          ? `Kuota harian tercapai (${dailyQuota.used}/${dailyQuota.limit} misi hari ini).`
          : null;

  const uploadStoringPhoto = async (file: File): Promise<string> => {
    const isNismaraPlus = Boolean((session?.user as any)?.nismaraplus?.status);
    const maxMB = isNismaraPlus ? 5 : 3;
    const compressed = await compressImageToWebP(file, maxMB, 1600);
    const presignRes = await fetch("/api/upload", {
      method: "POST",
      ...NO_CACHE_FETCH_OPTIONS,
      headers: {
        ...NO_CACHE_FETCH_OPTIONS.headers,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fileName: compressed.name,
        fileType: compressed.type,
        fileSize: compressed.size,
        folder: "storing/notes",
      }),
    });
    const presign = await presignRes.json();
    if (!presignRes.ok) throw new Error(presign.error || "Gagal menyiapkan unggahan foto.");
    const putRes = await fetch(presign.signedUrl, {
      method: "PUT",
      headers: { "Content-Type": compressed.type },
      body: compressed,
    });
    if (!putRes.ok) throw new Error("Gagal mengunggah foto ke penyimpanan.");
    return presign.publicUrl;
  };

  const handleSelectPhoto = (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (f: File | null) => void,
    previewSetter: (u: string | null) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showAlert("Harap pilih file gambar yang valid.");
      return;
    }
    const isNismaraPlus = Boolean((session?.user as any)?.nismaraplus?.status);
    if (!isNismaraPlus && file.type === "image/gif") {
      showAlert("Hanya member Nismara+ yang dapat mengunggah GIF.");
      return;
    }
    const maxMB = isNismaraPlus ? 5 : 3;
    if (file.size > maxMB * 1024 * 1024) {
      showAlert(`Ukuran gambar maksimal ${maxMB} MB.`);
      return;
    }
    setter(file);
    previewSetter(URL.createObjectURL(file));
  };

  const handleClaim = async (order: any) => {
    const st = order.storing || {};
    const isSelf = String(order.discordId) === String(currentDiscordId);
    const confirmText = isSelf
      ? `Ini adalah armada Anda sendiri (${st.spkNumber}). Sesuai kebijakan Head of Storing, upah Self-Storing sebesar ${config?.selfStoring?.payoutPercent ?? 0}%${config?.selfStoring?.policyNote ? ` (${config.selfStoring.policyNote})` : ""}. Lanjutkan ambil order?`
      : `Ambil misi ${st.spkNumber} (${st.dispatchFromCity} -> ${st.dispatchToCity}, estimasi ${Math.round(st.estimatedDistanceKm || 0).toLocaleString("id-ID")} km)?`;

    const ok = await showConfirm(confirmText, "Ambil Order Storing");
    if (!ok) return;

    setBusyId(order._id);
    try {
      const res = await fetch(`/api/storing/orders/${order._id}/claim`, {
        method: "POST",
        ...NO_CACHE_FETCH_OPTIONS,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal mengambil order.");
      await showAlert("Order berhasil diambil! Lanjutkan buat dispatch di Trucky pada tab Misi Aktif Saya.");
      setTab("active");
      await fetchBoard();
      router.refresh();
    } catch (err: any) {
      await showAlert(err?.message || "Gagal mengambil order.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitJobId = async (order: any, replacePrevious = false) => {
    const clean = jobIdInput.trim().replace(/^#/, "");
    if (!clean) {
      await showAlert("Masukkan nomor Job ID terlebih dahulu.");
      return;
    }
    setBusyId(order._id);
    try {
      const res = await fetch(`/api/storing/orders/${order._id}/submit-job`, {
        method: "POST",
        ...NO_CACHE_FETCH_OPTIONS,
        headers: {
          ...NO_CACHE_FETCH_OPTIONS.headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jobId: clean, replacePrevious }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Verifikasi Job ID gagal.");
      setJobIdInput("");
      setReplaceJobMode(false);
      await showAlert(
        `Resi pengiriman berhasil diterbitkan (Job #${clean}) dan PDF SPK telah dikirim ke tiket Discord.`
      );
      await fetchBoard();
      router.refresh();
    } catch (err: any) {
      await showAlert(err?.message || "Gagal memverifikasi Job ID.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSendNote = async (orderId: string) => {
    if (!noteMessage.trim()) {
      await showAlert("Tulis pesan catatan perjalanan terlebih dahulu.");
      return;
    }
    setSendingNote(true);
    try {
      let photoUrl: string | null = null;
      if (notePhotoFile) {
        photoUrl = await uploadStoringPhoto(notePhotoFile);
      }
      const res = await fetch(`/api/storing/orders/${orderId}/note`, {
        method: "POST",
        ...NO_CACHE_FETCH_OPTIONS,
        headers: {
          ...NO_CACHE_FETCH_OPTIONS.headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: noteMessage.trim(),
          currentCity: noteCity.trim() || undefined,
          photoUrl,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal mengirim catatan.");
      setNoteMessage("");
      setNoteCity("");
      setNotePhotoFile(null);
      setNotePhotoPreview(null);
      await fetchBoard();
    } catch (err: any) {
      await showAlert(err?.message || "Gagal mengirim catatan perjalanan.");
    } finally {
      setSendingNote(false);
    }
  };

  const handleConfirmArrival = async () => {
    if (!arrivalOrder) return;
    setBusyId(arrivalOrder._id);
    try {
      let photoUrl: string | null = null;
      if (arrivalPhotoFile) {
        photoUrl = await uploadStoringPhoto(arrivalPhotoFile);
      }
      const res = await fetch(`/api/storing/orders/${arrivalOrder._id}/confirm-arrival`, {
        method: "POST",
        ...NO_CACHE_FETCH_OPTIONS,
        headers: {
          ...NO_CACHE_FETCH_OPTIONS.headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          note: arrivalNote.trim() || undefined,
          photoUrl,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.truckyStatus === "canceled") {
          setArrivalOrder(null);
          setReplaceJobMode(true);
        }
        throw new Error(json.error || "Gagal mengonfirmasi kedatangan.");
      }
      setArrivalOrder(null);
      setArrivalNote("");
      setArrivalPhotoFile(null);
      setArrivalPhotoPreview(null);
      await showAlert(
        `Pengiriman terverifikasi selesai! Upah sebesar ${Number(json.payoutAmount || 0).toLocaleString("id-ID")} NC telah masuk ke saldo Anda. Klik "Servis Sekarang" untuk memulai servis armada.`
      );
      await fetchBoard();
      router.refresh();
    } catch (err: any) {
      await showAlert(err?.message || "Gagal mengonfirmasi kedatangan.");
    } finally {
      setBusyId(null);
    }
  };

  const handleStartService = async (order: any) => {
    const ok = await showConfirm(
      `Mulai pengerjaan servis untuk armada ${order.fleetInfo?.fleet_number || ""} (${order.storing?.spkNumber}) sekarang?`,
      "Mulai Servis Armada"
    );
    if (!ok) return;

    setBusyId(order._id);
    try {
      const res = await fetch(`/api/storing/orders/${order._id}/start-service`, {
        method: "POST",
        ...NO_CACHE_FETCH_OPTIONS,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memulai servis.");
      await showAlert("Pengerjaan servis dimulai dan notifikasi telah dikirim ke pemilik armada.");
      await fetchBoard();
      router.refresh();
    } catch (err: any) {
      await showAlert(err?.message || "Gagal memulai servis.");
    } finally {
      setBusyId(null);
    }
  };

  const handleReleaseSubmit = async () => {
    if (!releaseOrder) return;
    const finalReason =
      releaseReason.trim() ||
      (releasePreset === "game_update_or_canceled"
        ? "Job dibatalkan di Trucky karena pembaruan versi game / kendala teknis"
        : "");
    if (!finalReason) {
      await showAlert("Tuliskan alasan pelepasan misi.");
      return;
    }

    setBusyId(releaseOrder._id);
    try {
      const res = await fetch(`/api/storing/orders/${releaseOrder._id}/release`, {
        method: "POST",
        ...NO_CACHE_FETCH_OPTIONS,
        headers: {
          ...NO_CACHE_FETCH_OPTIONS.headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ reason: finalReason, category: releasePreset }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal melepas misi.");
      setReleaseOrder(null);
      setReleaseReason("");
      await showAlert("Misi berhasil dilepas kembali ke antrean terbuka.");
      await fetchBoard();
      router.refresh();
    } catch (err: any) {
      await showAlert(err?.message || "Gagal melepas misi.");
    } finally {
      setBusyId(null);
    }
  };

  const handleManualCompleteService = async () => {
    if (!completeModalOrder) return;
    if (!completeReason.trim()) {
      await showAlert("Alasan penyelesaian servis manual wajib diisi.");
      return;
    }
    setBusyId(completeModalOrder._id);
    try {
      const res = await fetch(
        `/api/storing/orders/${completeModalOrder._id}/complete-service`,
        {
          method: "POST",
          ...NO_CACHE_FETCH_OPTIONS,
          headers: {
            ...NO_CACHE_FETCH_OPTIONS.headers,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ reason: completeReason.trim() }),
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menyelesaikan servis manual.");
      setCompleteModalOrder(null);
      setCompleteReason("");
      await showAlert("Servis armada berhasil diselesaikan dan status armada telah aktif kembali.");
      await fetchBoard();
      router.refresh();
    } catch (err: any) {
      await showAlert(err?.message || "Gagal menyelesaikan servis manual.");
    } finally {
      setBusyId(null);
    }
  };

  const tierLabel =
    access.tier === "head"
      ? "Head of Storing"
      : access.tier === "staff"
        ? "Staff of Storing"
        : access.tier === "member"
          ? "Member Divisi Storing"
          : "Owner";

  const activePolicy = config ? resolveEffectiveStoringConfig(config) : null;

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-primary/15 text-primary">
              <Wrench size={22} />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                Divisi Storing Unit
              </h1>
              <p className="text-xs text-muted-foreground">
                Jabatan Anda: <strong className="text-foreground">{tierLabel}</strong>
                {dailyQuota.limit > 0 && (
                  <>
                    {" "}• Kuota Harian:{" "}
                    <strong className="text-foreground">
                      {dailyQuota.used}/{dailyQuota.limit}
                    </strong>
                  </>
                )}
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={fetchBoard}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          Muat Ulang
        </button>
      </div>

      {/* Active Timed Events Banner */}
      {activePolicy && activePolicy.activeEvents.length > 0 && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
            <Sparkles size={14} className="text-amber-400" />
            <span>Event Tarif &amp; Subsidi Storing Sedang Aktif</span>
          </div>
          <div className="space-y-1 text-xs text-foreground">
            {activePolicy.activeEvents.map((ev) => (
              <p key={ev.id}>
                <strong>{ev.title}</strong>
                {ev.description ? `: ${ev.description}` : ""} (berakhir {fmtWIB(ev.endsAt)})
              </p>
            ))}
          </div>
        </div>
      )}

      {/* Mode Status Warning if Storing Disabled in WebConfig */}
      {config && (!config.enabled || !config.enabledGames?.ets2 || !config.enabledGames?.ats) && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 flex items-start gap-3 text-xs text-amber-200">
          <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-400" />
          <div>
            <p className="font-semibold text-amber-300">
              {!config.enabled
                ? "Mode Storing Unit Sedang Nonaktif (Sistem Servis Klasik Aktif)"
                : `Mode Storing Unit Nonaktif untuk ${!config.enabledGames?.ets2 ? "ETS2" : "ATS"}`}
            </p>
            <p className="opacity-85 mt-0.5">
              Order baru untuk game yang dinonaktifkan otomatis masuk ke Sistem Garasi Klasik. Order Storing yang sudah berjalan tetap dapat diselesaikan sampai tuntas di halaman ini.
            </p>
          </div>
        </div>
      )}

      {/* Crew Readiness Alert (Ongoing Job / Cooldown / Active Mission) */}
      {claimBlockedReason && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 flex items-start gap-3 text-xs text-red-200">
          <ShieldAlert size={16} className="shrink-0 mt-0.5 text-red-400" />
          <div>
            <p className="font-semibold text-red-300">Pengambilan Order Baru Terkunci</p>
            <p className="mt-0.5">{claimBlockedReason}</p>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {(
          [
            ["board", `Antrean Order (${openOrders.length})`, ClipboardList],
            ["active", `Misi Aktif Saya (${myActiveOrders.length})`, Truck],
            ["in_service", `Sedang Diservis (${inServiceOrders.length})`, Wrench],
            ["history", `Riwayat & Upah (${myHistory.length})`, Coins],
            ...(access.canViewAnalytics
              ? [["manage", "Kelola Divisi & Laporan", BarChart3]]
              : []),
          ] as [typeof tab, string, any][]
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer border ${
              tab === id
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-card text-muted-foreground border-border hover:text-foreground hover:bg-muted"
            }`}
          >
            <Icon size={15} />
            {label}
            {id === "in_service" && overdueServiceCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold">
                {overdueServiceCount} tertahan
              </span>
            )}
          </button>
        ))}
      </div>

      {/* TAB 1: ORDER BOARD */}
      {tab === "board" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["all", "Semua Game"],
                ["1", "ETS2"],
                ["2", "ATS"],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                type="button"
                onClick={() => setGameFilter(v)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                  gameFilter === v
                    ? "bg-primary/15 text-primary border-primary/40"
                    : "bg-card text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                {l}
              </button>
            ))}
            <span className="text-border">|</span>
            {(
              [
                ["all", "Semua Layanan"],
                ["storing_parts", "Antar Sparepart"],
                ["storing_towing", "Towing Ganti Part"],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                type="button"
                onClick={() => setModeFilter(v)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                  modeFilter === v
                    ? "bg-primary/15 text-primary border-primary/40"
                    : "bg-card text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                {l}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="py-16 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
              <Loader2 size={18} className="animate-spin" /> Memuat antrean order...
            </div>
          ) : openOrders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card/50 p-12 text-center space-y-2">
              <CheckCircle2 size={32} className="mx-auto text-emerald-400 opacity-80" />
              <p className="font-semibold text-foreground">Belum Ada Order Masuk</p>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Saat ini tidak ada pesanan Storing Unit yang menunggu. Order baru akan muncul di sini ketika driver mengajukan servis di luar Hub.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {openOrders.map((order) => {
                const st = order.storing || {};
                const isTowing = order.serviceMode === "storing_towing";
                const isSelf = String(order.discordId) === String(currentDiscordId);
                const selfBlocked = isSelf && !config?.selfStoring?.allowed;
                const disabled = Boolean(claimBlockedReason) || selfBlocked || busyId === order._id;

                return (
                  <div
                    key={order._id}
                    className="relative z-10 hover:z-50 rounded-2xl border border-border bg-card p-5 space-y-4 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                              isTowing
                                ? "bg-red-500/15 text-red-400 border-red-500/30"
                                : "bg-sky-500/15 text-sky-400 border-sky-500/30"
                            }`}
                          >
                            {isTowing ? <Truck size={12} /> : <Wrench size={12} />}
                            {isTowing ? "Towing Ganti Part" : "Antar Sparepart"}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-muted text-foreground border border-border">
                            {order.gameId === "2" ? "ATS" : "ETS2"}
                          </span>
                          <span className="text-[11px] font-mono text-muted-foreground">
                            {st.spkNumber}
                          </span>
                        </div>
                        <h3 className="font-bold text-base text-foreground">
                          {order.fleetInfo?.fleet_number || "-"} —{" "}
                          {order.modelInfo?.name || order.fleetInfo?.fleet_name || "Armada"}
                        </h3>
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <span>Pemilik:</span>
                          {order.driverInfo?.truckyId ? (
                            <Link
                              href={`/profile/${order.driverInfo.truckyId}`}
                              className="font-semibold text-foreground hover:underline"
                            >
                              {order.driverInfo.name}
                            </Link>
                          ) : (
                            <span className="font-semibold text-foreground">
                              {order.driverInfo?.name || order.discordId}
                            </span>
                          )}
                          {order.driverInfo && (
                            <UserBadges
                              role={order.driverInfo.discordRole || order.driverInfo.role}
                              isBooster={order.driverInfo.isBooster === true}
                              isNismaraPlus={order.driverInfo.nismaraplus?.status === true}
                              nismaraPlusStartedAt={order.driverInfo.nismaraplus?.startedAt}
                              topManager={order.driverInfo.topManager}
                              truckyRank={order.driverInfo.truckyRank}
                            />
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-[11px] text-muted-foreground">Upah Storing</p>
                        <p className="text-base font-bold text-emerald-400 tabular-nums">
                          {Number(st.crewPayoutAmount || 0).toLocaleString("id-ID")} NC
                        </p>
                      </div>
                    </div>

                    {/* Route & DLC Meta */}
                    <div className="rounded-xl bg-muted/40 border border-border/60 p-3.5 space-y-2 text-xs">
                      <div className="flex items-start gap-2">
                        <MapPin size={14} className="text-primary shrink-0 mt-0.5" />
                        <div className="space-y-1 flex-1 min-w-0">
                          <p className="font-semibold text-foreground">
                            {st.dispatchFromCity} &rarr; {st.dispatchToCity}
                          </p>
                          <div className="flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                            <span className="px-2 py-0.5 rounded bg-background border border-border">
                              Asal: {st.dispatchFromCountry || "-"} • {st.dispatchFromDlc || "Base Map"}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-background border border-border">
                              Tujuan: {st.dispatchToCountry || "-"} • {st.dispatchToDlc || "Base Map"}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-border/50 text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <Clock size={12} /> Est.{" "}
                          <strong className="text-foreground">
                            {Math.round(st.estimatedDistanceKm || 0).toLocaleString("id-ID")} km
                          </strong>{" "}
                          (±{st.estimatedEtaMinutes || 0} mnt)
                        </span>
                        <span>Masuk: {fmtWIB(order.createdAt)}</span>
                      </div>
                    </div>

                    {selfBlocked && (
                      <p className="text-[11px] text-amber-400">
                        Armada milik Anda sendiri — Self-Storing saat ini tidak diaktifkan oleh Head of Storing.
                      </p>
                    )}

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => handleClaim(order)}
                        className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity cursor-pointer"
                      >
                        {busyId === order._id ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Truck size={14} />
                        )}
                        Ambil Order
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ACTIVE DISPATCH */}
      {tab === "active" && (
        <div className="space-y-5">
          {myActiveOrders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card/50 p-12 text-center space-y-2">
              <Truck size={32} className="mx-auto text-muted-foreground opacity-60" />
              <p className="font-semibold text-foreground">Tidak Ada Misi Aktif</p>
              <p className="text-xs text-muted-foreground">
                Ambil order dari tab Antrean Order untuk memulai tugas pengiriman Storing Unit.
              </p>
            </div>
          ) : (
            myActiveOrders.map((order) => {
              const st = order.storing || {};
              const isTowing = order.serviceMode === "storing_towing";
              const notes: any[] = Array.isArray(st.progressNotes) ? st.progressNotes : [];

              return (
                <div
                  key={order._id}
                  className="rounded-2xl border border-primary/35 bg-card p-5 sm:p-6 space-y-5 shadow-md"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-border">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-primary/15 text-primary border border-primary/30">
                          {isTowing ? "Towing Ganti Part" : "Antar Sparepart"}
                        </span>
                        <span className="text-xs font-mono text-muted-foreground">
                          SPK: {st.spkNumber}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/30">
                          {order.status === "storing_claimed"
                            ? "Langkah 1: Buat Dispatch & Input Job ID"
                            : order.status === "storing_in_transit"
                              ? "Langkah 2: Dalam Perjalanan"
                              : "Langkah 3: Tiba — Mulai Servis"}
                        </span>
                      </div>
                      <h2 className="text-lg font-bold text-foreground">
                        {order.fleetInfo?.fleet_number} —{" "}
                        {order.modelInfo?.name || order.fleetInfo?.fleet_name}
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        Rute Wajib:{" "}
                        <strong className="text-foreground">
                          {st.dispatchFromCity} &rarr; {st.dispatchToCity}
                        </strong>{" "}
                        ({order.gameId === "2" ? "ATS" : "ETS2"}) • Upah Efektif:{" "}
                        <strong className="text-emerald-400">
                          {Number(st.effectiveCrewPayout ?? st.crewPayoutAmount ?? 0).toLocaleString(
                            "id-ID"
                          )}{" "}
                          NC
                        </strong>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`/api/storing/orders/${order._id}/pdf`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground"
                      >
                        <FileText size={14} /> Unduh PDF SPK
                      </a>
                      {["storing_claimed", "storing_in_transit"].includes(order.status) && (
                        <button
                          type="button"
                          onClick={() => {
                            setReleaseOrder(order);
                            setReleasePreset("self_release");
                            setReleaseReason("");
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-xs font-semibold text-red-400 cursor-pointer"
                        >
                          <XCircle size={14} /> Lepas Misi
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Step 1: Submit / Replace Job ID */}
                  {(order.status === "storing_claimed" || replaceJobMode) && (
                    <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-4 space-y-3">
                      <p className="text-xs font-semibold text-sky-300">
                        {replaceJobMode
                          ? "Ganti Job ID (Jika Pengiriman Sebelumnya Dibatalkan)"
                          : "Panduan Pengiriman & Verifikasi Job ID"}
                      </p>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        Jalankan pengiriman lewat Nismara Companion atau Trucky dari <strong>{st.dispatchFromCity}</strong> menuju{" "}
                        <strong>{st.dispatchToCity}</strong> ({order.gameId === "2" ? "ATS" : "ETS2"}).
                        Rekomendasi kargo roleplay:{" "}
                        <strong>
                          {isTowing
                            ? "Trucks / Heavy Machinery / Trailer Angkut"
                            : "Car Parts / Truck Parts / Suku Cadang"}
                        </strong>{" "}
                        (kargo apa saja tetap sah selama rute &amp; game sesuai). Setelah mulai jalan, masukkan nomor Job ID di bawah ini:
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={jobIdInput}
                          onChange={(e) => setJobIdInput(e.target.value)}
                          placeholder="Masukkan Job ID Nismara Companion atau Trucky (contoh: 32 atau 28765432)"
                          className="flex-1 min-h-[42px] rounded-xl border border-input bg-background px-3.5 text-sm font-mono text-foreground"
                        />
                        <button
                          type="button"
                          disabled={busyId === order._id}
                          onClick={() => handleSubmitJobId(order, replaceJobMode)}
                          className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                        >
                          {busyId === order._id ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <CheckCircle2 size={14} />
                          )}
                          Verifikasi &amp; Terbitkan Resi
                        </button>
                        {replaceJobMode && (
                          <button
                            type="button"
                            onClick={() => setReplaceJobMode(false)}
                            className="min-h-[42px] px-3 rounded-xl border border-border text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            Batal
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Step 2: In Transit Actions */}
                  {order.status === "storing_in_transit" && (
                    <div className="space-y-4">
                      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1 text-xs">
                          <p className="font-semibold text-emerald-300">
                            Resi Aktif: Job #{st.truckyJobId} ({Math.round(st.actualDistanceKm || st.estimatedDistanceKm || 0).toLocaleString("id-ID")} km)
                          </p>
                          <p className="text-muted-foreground">
                            Estimasi Tiba: <strong className="text-foreground">{fmtWIB(st.estimatedArrivalAt)}</strong>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setReplaceJobMode(true)}
                            className="px-3.5 py-2 rounded-xl border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground cursor-pointer"
                          >
                            Ganti Job ID
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setArrivalOrder(order);
                              setArrivalNote("");
                              setArrivalPhotoFile(null);
                              setArrivalPhotoPreview(null);
                            }}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                          >
                            <CheckCircle2 size={14} /> Konfirmasi Sudah Sampai
                          </button>
                        </div>
                      </div>

                      {/* RP Progress Note Composer */}
                      <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
                        <p className="text-xs font-semibold text-foreground">
                          Kirim Catatan Perjalanan (Otomatis Tampil di Tiket Discord &amp; Detail Armada)
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {RP_NOTE_PRESETS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setNoteMessage(preset)}
                              className="px-2.5 py-1 rounded-lg bg-background border border-border text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={noteCity}
                            onChange={(e) => setNoteCity(e.target.value)}
                            placeholder="Kota posisi saat ini (opsional)"
                            className="min-h-[40px] rounded-xl border border-input bg-background px-3 text-xs text-foreground"
                          />
                          <input
                            type="text"
                            value={noteMessage}
                            onChange={(e) => setNoteMessage(e.target.value)}
                            maxLength={300}
                            placeholder="Tulis kabar perjalanan roleplay Anda..."
                            className="sm:col-span-2 min-h-[40px] rounded-xl border border-input bg-background px-3 text-xs text-foreground"
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs text-muted-foreground hover:text-foreground cursor-pointer">
                            <Camera size={14} />
                            <span>
                              {notePhotoFile ? notePhotoFile.name : "Lampirkan Foto Bukti (Opsional)"}
                            </span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) =>
                                handleSelectPhoto(e, setNotePhotoFile, setNotePhotoPreview)
                              }
                            />
                          </label>

                          <button
                            type="button"
                            disabled={sendingNote || !noteMessage.trim()}
                            onClick={() => handleSendNote(order._id)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer"
                          >
                            {sendingNote ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <Send size={13} />
                            )}
                            Kirim Catatan
                          </button>
                        </div>
                        {notePhotoPreview && (
                          <div className="flex items-center gap-2">
                            <img
                              src={notePhotoPreview}
                              alt="Pratinjau foto"
                              className="w-24 h-16 object-cover rounded-lg border border-border"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setNotePhotoFile(null);
                                setNotePhotoPreview(null);
                              }}
                              className="text-xs text-red-400 hover:underline cursor-pointer"
                            >
                              Hapus foto
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Step 3: Ready To Service */}
                  {order.status === "ready_to_service" && (
                    <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1 text-xs">
                        <p className="font-bold text-emerald-300">
                          Pengiriman Selesai &amp; Upah Telah Cair!
                        </p>
                        <p className="text-muted-foreground">
                          Tekan tombol di samping untuk segera memulai pengerjaan servis armada (durasi {order.serviceDuration} hari, tanpa antre slot).
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busyId === order._id}
                        onClick={() => handleStartService(order)}
                        className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {busyId === order._id ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Wrench size={14} />
                        )}
                        Servis Sekarang
                      </button>
                    </div>
                  )}

                  {/* Existing Notes */}
                  {notes.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-border/50">
                      <p className="text-xs font-semibold text-muted-foreground">
                        Riwayat Catatan Perjalanan ({notes.length})
                      </p>
                      <div className="space-y-2 max-h-48 overflow-y-auto">
                        {notes.map((n, idx) => (
                          <div
                            key={idx}
                            className="rounded-lg bg-background/60 border border-border/50 p-2.5 text-xs space-y-1"
                          >
                            <div className="flex justify-between text-muted-foreground">
                              <span className="font-semibold text-foreground">
                                {n.authorName}
                                {n.currentCity ? ` • ${n.currentCity}` : ""}
                              </span>
                              <span>{fmtWIB(n.at)}</span>
                            </div>
                            <p>{n.message}</p>
                            {n.photoUrl && (
                              <a
                                href={n.photoUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-block text-primary hover:underline text-[11px]"
                              >
                                Lihat foto bukti &rarr;
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2.5: TRUCKS CURRENTLY IN SERVICE */}
      {tab === "in_service" && (
        <div className="space-y-4">
          {overdueServiceCount > 0 && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3.5 flex items-start gap-3 text-xs text-red-200">
              <AlertTriangle size={16} className="shrink-0 mt-0.5 text-red-400" />
              <div>
                <p className="font-semibold text-red-300">
                  {overdueServiceCount} armada melewati jadwal selesai servis
                </p>
                <p className="mt-0.5 opacity-90">
                  {access.canModerateOrders
                    ? "Gunakan tombol Selesaikan Servis Manual jika armada masih tertahan setelah jadwal selesai terlewati."
                    : "Segera laporkan ke Staff atau Head of Storing jika status tidak selesai otomatis."}
                </p>
              </div>
            </div>
          )}

          {inServiceOrders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center space-y-1.5">
              <p className="text-sm font-semibold text-foreground">
                Tidak ada truk Storing yang sedang diservis
              </p>
              <p className="text-xs text-muted-foreground">
                Armada yang sudah masuk tahap pengerjaan servis akan tampil di sini beserta progress waktunya.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {inServiceOrders.map((o) => {
                const st = o.storing || {};
                const prog = computeServiceProgress(
                  o.maintenanceStartAt,
                  o.maintenanceEndAt,
                  nowMs
                );
                const partTags = getOrderServicePartTags(o);
                const isUrgent = prog.isOverdue || prog.isMissingSchedule;
                const isMyOrder = String(st.claimedByDiscordId || "") === String(currentDiscordId);

                return (
                  <div
                    key={o._id}
                    className={`rounded-2xl border p-4 sm:p-5 space-y-3.5 ${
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
                          {isMyOrder && (
                            <span className="px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/30 font-semibold">
                              Ditangani Anda
                            </span>
                          )}
                          {isUrgent && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/45 font-semibold">
                              <AlertTriangle size={11} />
                              {prog.isMissingSchedule
                                ? "Jadwal tidak terbaca"
                                : `Melewati jadwal ${formatDurationHuman(prog.overdueMs)}`}
                            </span>
                          )}
                        </div>

                        <p className="text-sm font-bold text-foreground">
                          {o.fleetInfo?.fleet_number || "-"}
                          {o.modelInfo?.name ? ` • ${o.modelInfo.name}` : ""}
                        </p>

                        <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span>
                            Pemilik: <strong className="text-foreground">{o.driverInfo?.name || o.discordId}</strong>
                          </span>
                          <span>•</span>
                          <span>
                            Kru: <strong className="text-foreground">{st.claimedByName || "-"}</strong>
                          </span>
                          <span>•</span>
                          <span>
                            {st.dispatchFromCity || "-"} &rarr; {st.dispatchToCity || "-"}
                          </span>
                          {st.truckyJobId && (
                            <>
                              <span>•</span>
                              <Link
                                href={`/jobs/${st.truckyJobId}`}
                                className="inline-flex items-center gap-0.5 text-primary hover:underline font-mono"
                              >
                                Job #{st.truckyJobId} <ExternalLink size={10} />
                              </Link>
                            </>
                          )}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <a
                          href={`/api/storing/orders/${o._id}/pdf`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border hover:bg-muted text-xs font-semibold text-foreground"
                        >
                          <FileText size={13} /> PDF SPK
                        </a>
                        {access.canModerateOrders && (
                          <button
                            type="button"
                            disabled={busyId === o._id}
                            onClick={() => {
                              setCompleteModalOrder(o);
                              setCompleteReason(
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
                            <CheckCircle2 size={13} /> Selesaikan Servis Manual
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Progress Bar */}
                    <div className="rounded-xl bg-background/60 border border-border/60 p-3.5 space-y-2">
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
                            ? "Jadwal tidak terbaca"
                            : `${prog.percent}% • ${prog.statusText}`}
                        </span>
                      </div>

                      <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden">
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
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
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
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: HISTORY & EARNINGS */}
      {tab === "history" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">Misi Selesai</p>
              <p className="text-2xl font-bold text-foreground mt-1">
                {myStats.completedDeliveries}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">Total Jarak Tempuh</p>
              <p className="text-2xl font-bold text-foreground mt-1">
                {myStats.totalDistanceKm.toLocaleString("id-ID")} km
              </p>
            </div>
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">Total Upah Diterima</p>
              <p className="text-2xl font-bold text-emerald-400 mt-1">
                {Number(myStats.totalEarnings || 0).toLocaleString("id-ID")} NC
              </p>
            </div>
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">Rata-rata Rating</p>
              <p className="text-2xl font-bold text-amber-400 mt-1 flex items-center gap-1.5">
                <Star size={18} className="fill-amber-400" />
                {myStats.avgRating !== null ? `${myStats.avgRating}/5` : "-"}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 border-b border-border text-muted-foreground">
                <tr>
                  <th className="text-left px-4 py-3 font-semibold">SPK &amp; Unit</th>
                  <th className="text-left px-4 py-3 font-semibold">Rute &amp; Job</th>
                  <th className="text-right px-4 py-3 font-semibold">Jarak</th>
                  <th className="text-right px-4 py-3 font-semibold">Upah</th>
                  <th className="text-center px-4 py-3 font-semibold">Rating</th>
                  <th className="text-right px-4 py-3 font-semibold">Dokumen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {myHistory.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                      Belum ada riwayat misi Storing yang selesai.
                    </td>
                  </tr>
                ) : (
                  myHistory.map((o) => {
                    const st = o.storing || {};
                    const isInService = o.status === "in_service";
                    const prog = isInService
                      ? computeServiceProgress(o.maintenanceStartAt, o.maintenanceEndAt, nowMs)
                      : null;
                    const statusText = STORING_STATUS_LABELS[o.status] || o.status;

                    return (
                      <tr key={o._id} className="hover:bg-muted/20">
                        <td className="px-4 py-3 space-y-1">
                          <p className="font-semibold text-foreground">{st.spkNumber || "-"}</p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-muted-foreground">
                              {o.fleetInfo?.fleet_number || "-"}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                isInService
                                  ? prog?.isOverdue || prog?.isMissingSchedule
                                    ? "bg-red-500/15 text-red-300 border-red-500/35"
                                    : "bg-amber-500/15 text-amber-300 border-amber-500/35"
                                  : o.status === "completed"
                                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                                    : "bg-muted text-muted-foreground border-border"
                              }`}
                            >
                              {isInService && prog
                                ? prog.isOverdue
                                  ? "Servis Melewati Jadwal"
                                  : `Sedang Diservis (${prog.percent}%)`
                                : statusText}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-foreground">
                            {st.dispatchFromCity} &rarr; {st.dispatchToCity}
                          </p>
                          {st.truckyJobId && (
                            <Link
                              href={`/jobs/${st.truckyJobId}`}
                              className="inline-flex items-center gap-1 text-primary hover:underline font-mono"
                            >
                              Job #{st.truckyJobId} <ExternalLink size={11} />
                            </Link>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {Math.round(st.actualDistanceKm || st.estimatedDistanceKm || 0).toLocaleString(
                            "id-ID"
                          )}{" "}
                          km
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-emerald-400 tabular-nums">
                          {Number(st.effectiveCrewPayout ?? st.crewPayoutAmount ?? 0).toLocaleString(
                            "id-ID"
                          )}{" "}
                          NC
                        </td>
                        <td className="px-4 py-3 text-center">
                          {st.driverRating?.score ? `${st.driverRating.score}/5` : "-"}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <a
                            href={`/api/storing/orders/${o._id}/pdf`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border hover:bg-muted text-foreground"
                          >
                            <FileText size={12} /> PDF
                          </a>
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

      {/* TAB 4: MANAGEMENT & ANALYTICS (Staff / Head / Owner) */}
      {tab === "manage" && access.canViewAnalytics && (
        <StoringManagementPanel
          access={access}
          config={config}
          moderationOrders={moderationOrders}
          onRefreshBoard={fetchBoard}
        />
      )}

      {/* Modal Konfirmasi Sudah Sampai */}
      {arrivalOrder && (
        <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-foreground">
              Konfirmasi Sudah Sampai ({arrivalOrder.storing?.spkNumber})
            </h3>
            <p className="text-xs text-muted-foreground">
              Sistem akan mengecek status Job #{arrivalOrder.storing?.truckyJobId} dari riwayat perjalanan Anda. Jika sudah selesai, upah Storing langsung dicairkan ke saldo Anda.
            </p>
            <textarea
              rows={2}
              value={arrivalNote}
              onChange={(e) => setArrivalNote(e.target.value)}
              maxLength={300}
              placeholder="Catatan kedatangan roleplay (opsional)..."
              className="w-full rounded-xl border border-input bg-background p-3 text-xs text-foreground"
            />
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-border bg-background hover:bg-muted text-xs text-muted-foreground cursor-pointer">
              <Camera size={14} />
              <span>
                {arrivalPhotoFile ? arrivalPhotoFile.name : "Lampirkan Foto Bukti Tiba (Opsional)"}
              </span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) =>
                  handleSelectPhoto(e, setArrivalPhotoFile, setArrivalPhotoPreview)
                }
              />
            </label>
            {arrivalPhotoPreview && (
              <img
                src={arrivalPhotoPreview}
                alt="Pratinjau foto tiba"
                className="w-full h-36 object-cover rounded-xl border border-border"
              />
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setArrivalOrder(null)}
                className="px-4 py-2 rounded-xl border border-border text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busyId === arrivalOrder._id}
                onClick={handleConfirmArrival}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busyId === arrivalOrder._id && <Loader2 size={13} className="animate-spin" />}
                Verifikasi &amp; Cairkan Upah
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Lepas Misi */}
      {releaseOrder && (
        <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-foreground">
              Lepas Misi Storing ({releaseOrder.storing?.spkNumber})
            </h3>
            <div className="grid grid-cols-1 gap-2">
              <label className="flex items-center gap-2 rounded-xl border border-border bg-background p-3 text-xs cursor-pointer">
                <input
                  type="radio"
                  checked={releasePreset === "game_update_or_canceled"}
                  onChange={() => setReleasePreset("game_update_or_canceled")}
                  className="accent-primary"
                />
                <span>Update Versi Game / Job Dibatalkan di Trucky</span>
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-border bg-background p-3 text-xs cursor-pointer">
                <input
                  type="radio"
                  checked={releasePreset === "self_release"}
                  onChange={() => setReleasePreset("self_release")}
                  className="accent-primary"
                />
                <span>Berhalangan / Alasan Lain</span>
              </label>
            </div>
            <textarea
              rows={2}
              value={releaseReason}
              onChange={(e) => setReleaseReason(e.target.value)}
              maxLength={300}
              placeholder="Tuliskan keterangan singkat (wajib untuk laporan divisi)..."
              className="w-full rounded-xl border border-input bg-background p-3 text-xs text-foreground"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReleaseOrder(null)}
                className="px-4 py-2 rounded-xl border border-border text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busyId === releaseOrder._id}
                onClick={handleReleaseSubmit}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busyId === releaseOrder._id && <Loader2 size={13} className="animate-spin" />}
                Lepas Misi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Complete Service Modal (Staff/Head/Owner) */}
      {completeModalOrder && (
        <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-foreground">
              Selesaikan Servis Manual ({completeModalOrder.storing?.spkNumber})
            </h3>
            <p className="text-xs text-muted-foreground">
              Status armada akan langsung dikembalikan ke aktif, interval servis dan komponen diperbarui, arsip BAST dikirim, serta channel tiket Discord ditutup.
            </p>
            <textarea
              rows={3}
              value={completeReason}
              onChange={(e) => setCompleteReason(e.target.value)}
              maxLength={300}
              placeholder="Tuliskan alasan penyelesaian servis manual untuk catatan audit..."
              className="w-full rounded-xl border border-input bg-background p-3 text-xs text-foreground"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCompleteModalOrder(null)}
                className="px-4 py-2 rounded-xl border border-border text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busyId === completeModalOrder._id || !completeReason.trim()}
                onClick={handleManualCompleteService}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busyId === completeModalOrder._id && (
                  <Loader2 size={13} className="animate-spin" />
                )}
                Selesaikan Servis
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
