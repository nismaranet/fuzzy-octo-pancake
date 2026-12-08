"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Wrench,
  Truck,
  MapPin,
  Clock,
  FileText,
  Star,
  XCircle,
  CheckCircle2,
  Loader2,
  MessageSquare,
  AlertTriangle,
} from "lucide-react";
import { NO_CACHE_FETCH_OPTIONS } from "@/lib/antiCache";
import { showAlert, showConfirm } from "@/lib/dialog";
import {
  computeServiceProgress,
  formatDurationHuman,
  getOrderServicePartTags,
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

const STEPS = [
  { key: "open_for_storing", label: "Menunggu Kru" },
  { key: "storing_claimed", label: "Kru Bersiap" },
  { key: "storing_in_transit", label: "Dalam Perjalanan" },
  { key: "ready_to_service", label: "Kru Tiba" },
  { key: "in_service", label: "Sedang Diservis" },
];

const STEP_INDEX: Record<string, number> = {
  open_for_storing: 0,
  storing_claimed: 1,
  storing_in_transit: 2,
  ready_to_service: 3,
  in_service: 4,
  completed: 5,
};

export default function StoringOrderTrackerClient({
  order,
  currentDiscordId,
}: {
  order: any;
  currentDiscordId: string;
}) {
  const router = useRouter();
  const [cancelling, setCancelling] = useState(false);
  const [ratingScore, setRatingScore] = useState(5);
  const [ratingComment, setRatingComment] = useState("");
  const [submittingRating, setSubmittingRating] = useState(false);
  const [ratedLocal, setRatedLocal] = useState(Boolean(order?.storing?.driverRating?.score));
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (order?.status !== "in_service") return;
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [order?.status]);

  const serviceProgress =
    order?.status === "in_service"
      ? computeServiceProgress(order.maintenanceStartAt, order.maintenanceEndAt, nowMs)
      : null;
  const partTags = getOrderServicePartTags(order);

  const st = order?.storing || {};
  const isTowing = order.serviceMode === "storing_towing";
  const currentIdx = STEP_INDEX[order.status] ?? 0;
  const isOwner = String(order.discordId) === String(currentDiscordId);
  const canSelfCancel = isOwner && order.status === "open_for_storing";
  const canRate =
    isOwner &&
    !ratedLocal &&
    !st.isSelfStoring &&
    String(st.claimedByDiscordId || "") !== String(currentDiscordId) &&
    Boolean(st.claimedByDiscordId) &&
    ["ready_to_service", "in_service", "completed"].includes(order.status);

  const handleCancel = async () => {
    const ok = await showConfirm(
      `Batalkan pesanan Storing ${st.spkNumber || ""}? Seluruh dana NC dan voucher akan dikembalikan otomatis.`,
      "Batalkan Pesanan Storing"
    );
    if (!ok) return;

    setCancelling(true);
    try {
      const res = await fetch(`/api/storing/orders/${order._id}/cancel`, {
        method: "POST",
        ...NO_CACHE_FETCH_OPTIONS,
        headers: {
          ...NO_CACHE_FETCH_OPTIONS.headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ reason: "Dibatalkan oleh pemilik armada sebelum diambil kru" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal membatalkan pesanan.");
      await showAlert("Pesanan Storing dibatalkan dan dana telah dikembalikan.");
      router.refresh();
    } catch (err: any) {
      await showAlert(err?.message || "Gagal membatalkan pesanan.");
    } finally {
      setCancelling(false);
    }
  };

  const handleRate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingRating(true);
    try {
      const res = await fetch(`/api/storing/orders/${order._id}/rate`, {
        method: "POST",
        ...NO_CACHE_FETCH_OPTIONS,
        headers: {
          ...NO_CACHE_FETCH_OPTIONS.headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ score: ratingScore, comment: ratingComment }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal mengirim penilaian.");
      setRatedLocal(true);
      await showAlert("Terima kasih! Penilaian Anda untuk kru Storing telah disimpan.");
      router.refresh();
    } catch (err: any) {
      await showAlert(err?.message || "Gagal mengirim penilaian.");
    } finally {
      setSubmittingRating(false);
    }
  };

  const notes: any[] = Array.isArray(st.progressNotes) ? st.progressNotes : [];

  return (
    <div className="bg-card border border-primary/30 rounded-2xl p-5 sm:p-6 shadow-lg space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border/50">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-primary/15 text-primary border border-primary/30">
              {isTowing ? <Truck size={13} /> : <Wrench size={13} />}
              {isTowing ? "Towing Ganti Part ke Hub" : "Antar Sparepart Servis"}
            </span>
            <span className="text-xs font-mono text-muted-foreground">
              SPK: {st.spkNumber || "-"}
            </span>
          </div>
          <h3 className="text-lg font-bold text-foreground">
            Pelacakan Layanan Divisi Storing Unit
          </h3>
          <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="inline-flex items-center gap-1">
              <MapPin size={12} className="text-primary" />
              {st.dispatchFromCity || "-"} &rarr; {st.dispatchToCity || "-"}
            </span>
            <span>•</span>
            <span>
              Jarak: {Math.round(st.actualDistanceKm || st.estimatedDistanceKm || 0).toLocaleString("id-ID")} km
            </span>
            {st.truckyJobId && (
              <>
                <span>•</span>
                <span className="font-mono">Job #{st.truckyJobId}</span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/storing/orders/${order._id}/pdf`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-border bg-background hover:bg-muted text-foreground transition-colors"
          >
            <FileText size={14} /> Unduh PDF SPK
          </a>

          {canSelfCancel && (
            <button
              type="button"
              onClick={handleCancel}
              disabled={cancelling}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-red-400 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {cancelling ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <XCircle size={14} />
              )}
              Batalkan Pesanan
            </button>
          )}
        </div>
      </div>

      {/* Progress Stepper */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {STEPS.map((step, idx) => {
          const done = currentIdx > idx;
          const active = currentIdx === idx;
          return (
            <div
              key={step.key}
              className={`rounded-xl border px-3 py-2.5 text-xs transition-colors ${
                done
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                  : active
                    ? "bg-primary/15 border-primary/50 text-foreground font-semibold"
                    : "bg-background/50 border-border/50 text-muted-foreground"
              }`}
            >
              <div className="flex items-center gap-1.5">
                {done ? (
                  <CheckCircle2 size={13} className="shrink-0" />
                ) : (
                  <span className="w-4 h-4 rounded-full border border-current inline-flex items-center justify-center text-[10px] shrink-0">
                    {idx + 1}
                  </span>
                )}
                <span className="truncate">{step.label}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Live Service Progress Bar when in_service */}
      {order.status === "in_service" && serviceProgress && (
        <div
          className={`rounded-xl border p-4 space-y-3 ${
            serviceProgress.isOverdue || serviceProgress.isMissingSchedule
              ? "bg-red-500/5 border-red-500/35"
              : "bg-amber-500/5 border-amber-500/30"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {serviceProgress.isOverdue || serviceProgress.isMissingSchedule ? (
                <AlertTriangle size={15} className="text-red-400 shrink-0" />
              ) : (
                <Wrench size={15} className="text-amber-400 shrink-0" />
              )}
              <span className="text-xs font-bold text-foreground">
                Progress Pengerjaan Servis
              </span>
              {order.serviceDuration ? (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-background/70 border border-border text-muted-foreground">
                  Durasi {order.serviceDuration} hari
                </span>
              ) : null}
            </div>
            <span
              className={`text-xs font-bold tabular-nums ${
                serviceProgress.isOverdue || serviceProgress.isMissingSchedule
                  ? "text-red-400"
                  : "text-amber-400"
              }`}
            >
              {serviceProgress.isMissingSchedule
                ? "Jadwal tidak terbaca"
                : `${serviceProgress.percent}% • ${serviceProgress.statusText}`}
            </span>
          </div>

          <div className="h-2.5 w-full rounded-full bg-background/80 border border-border/60 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                serviceProgress.isOverdue || serviceProgress.isMissingSchedule
                  ? "bg-red-500"
                  : "bg-amber-400"
              }`}
              style={{ width: `${serviceProgress.isMissingSchedule ? 100 : serviceProgress.percent}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>Mulai: {fmtWIB(order.maintenanceStartAt)}</span>
            <span>Target Selesai: {fmtWIB(order.maintenanceEndAt)}</span>
          </div>

          {partTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {partTags.map((pt) => (
                <span
                  key={pt.key}
                  className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                    pt.isReplace
                      ? "bg-purple-500/10 text-purple-300 border-purple-500/30"
                      : "bg-background/70 text-foreground border-border"
                  }`}
                >
                  {pt.label} ({pt.isReplace ? "Ganti Baru" : "Servis Rutin"})
                </span>
              ))}
            </div>
          )}

          {(serviceProgress.isOverdue || serviceProgress.isMissingSchedule) && (
            <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg px-3 py-2">
              {serviceProgress.isMissingSchedule
                ? "Jadwal selesai servis belum tercatat dengan benar. Hubungi pengurus Divisi Storing Unit di Discord agar armada dapat diselesaikan."
                : `Jadwal selesai servis sudah terlewati ${formatDurationHuman(serviceProgress.overdueMs)}. Sistem menyelesaikan servis secara berkala; jika status belum berubah, hubungi pengurus Divisi Storing Unit di Discord.`}
            </p>
          )}
        </div>
      )}

      {/* Live Status Info Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="rounded-xl bg-background/60 border border-border/50 p-3">
          <p className="text-muted-foreground">Kru Storing Bertugas</p>
          <p className="font-semibold text-foreground mt-0.5">
            {st.claimedByName || "Menunggu kru mengambil order"}
          </p>
        </div>

        <div className="rounded-xl bg-background/60 border border-border/50 p-3">
          <p className="text-muted-foreground flex items-center gap-1">
            <Clock size={12} />
            {order.status === "in_service"
              ? "Estimasi Selesai Servis"
              : order.status === "storing_in_transit"
                ? "Estimasi Tiba Kru"
                : "Status Saat Ini"}
          </p>
          <p className="font-semibold text-foreground mt-0.5">
            {order.status === "in_service" && order.maintenanceEndAt
              ? fmtWIB(order.maintenanceEndAt)
              : order.status === "storing_in_transit" && st.estimatedArrivalAt
                ? fmtWIB(st.estimatedArrivalAt)
                : order.status === "ready_to_service"
                  ? "Kru sudah tiba, menunggu kru memulai servis"
                  : order.status === "completed"
                    ? "Servis selesai"
                    : "Antrean Divisi Storing"}
          </p>
        </div>

        <div className="rounded-xl bg-background/60 border border-border/50 p-3">
          <p className="text-muted-foreground">Pembiayaan Storing</p>
          <p className="font-semibold text-foreground mt-0.5">
            {st.billingModeSnapshot === "company_subsidized"
              ? "Disubsidi Perusahaan (0 NC)"
              : `${Number(st.driverStoringFee || 0).toLocaleString("id-ID")} NC`}
          </p>
        </div>
      </div>

      {/* Roleplay Progress Notes Timeline */}
      {notes.length > 0 && (
        <div className="space-y-2.5 pt-2 border-t border-border/50">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <MessageSquare size={13} /> Catatan Perjalanan Kru Storing
          </p>
          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
            {notes.map((n, i) => (
              <div
                key={i}
                className="rounded-xl bg-background/50 border border-border/50 p-3 text-xs space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                  <span className="font-semibold text-foreground">
                    {n.authorName}
                    {n.currentCity ? ` • Posisi: ${n.currentCity}` : ""}
                  </span>
                  <span>{fmtWIB(n.at)}</span>
                </div>
                <p className="text-foreground/90">{n.message}</p>
                {n.photoUrl && (
                  <a
                    href={n.photoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block w-full max-w-xs rounded-lg overflow-hidden border border-border"
                  >
                    <img
                      src={n.photoUrl}
                      alt="Bukti perjalanan Storing"
                      className="w-full h-36 object-cover hover:opacity-90 transition-opacity"
                    />
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Driver 1-5 Star Rating Form */}
      {canRate && (
        <form
          onSubmit={handleRate}
          className="rounded-xl bg-amber-500/5 border border-amber-500/25 p-4 space-y-3"
        >
          <p className="text-xs font-semibold text-foreground">
            Beri Penilaian untuk Pelayanan Kru Storing ({st.claimedByName})
          </p>
          <div className="flex items-center gap-1.5">
            {[1, 2, 3, 4, 5].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setRatingScore(s)}
                className="p-1 cursor-pointer transition-transform hover:scale-110"
                aria-label={`Beri ${s} bintang`}
              >
                <Star
                  size={22}
                  className={
                    s <= ratingScore
                      ? "fill-amber-400 text-amber-400"
                      : "text-muted-foreground/40"
                  }
                />
              </button>
            ))}
            <span className="text-xs font-semibold text-amber-400 ml-2">
              {ratingScore}/5 Bintang
            </span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={ratingComment}
              onChange={(e) => setRatingComment(e.target.value)}
              maxLength={300}
              placeholder="Tulis ulasan singkat (opsional)..."
              className="flex-1 min-h-[40px] rounded-xl border border-input bg-background px-3 text-xs text-foreground"
            />
            <button
              type="submit"
              disabled={submittingRating}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-black font-semibold text-xs transition-colors disabled:opacity-50 cursor-pointer"
            >
              {submittingRating ? "Mengirim..." : "Kirim Penilaian"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
