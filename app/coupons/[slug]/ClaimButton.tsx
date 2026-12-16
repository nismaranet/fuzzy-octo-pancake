"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  TicketPercent,
  Loader2,
  Clock,
  Copy,
  Target,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import TurnstileWidget from "@/components/ui/TurnstileWidget";
import { NO_CACHE_FETCH_OPTIONS } from "@/lib/antiCache";

interface ClaimedRewardResult {
  kind: "NC" | "FUEL" | "PENALTY_TICKET" | "VOUCHER";
  amount: number;
  label: string;
  detail: string;
  voucherCode: string | null;
  destinationHref: string;
  destinationLabel: string;
}

interface ClaimButtonProps {
  codeCoupon: string;
  isExpired: boolean;
  hasClaimed: boolean;
  isPending?: boolean;
  isQuotaFull?: boolean;
  questsIncompleteCount?: number;
  startDate?: string | Date;
}

export default function ClaimButton({
  codeCoupon,
  isExpired,
  hasClaimed: initialHasClaimed,
  isPending = false,
  isQuotaFull = false,
  questsIncompleteCount = 0,
  startDate,
}: ClaimButtonProps) {
  const router = useRouter();
  const [isClaiming, setIsClaiming] = useState(false);
  const [claimStatus, setClaimStatus] = useState<"idle" | "success" | "error">("idle");
  const [claimError, setClaimError] = useState("");
  const [rewardResult, setRewardResult] = useState<ClaimedRewardResult | null>(null);
  const [hasClaimed, setHasClaimed] = useState(initialHasClaimed);
  const [copiedCode, setCopiedCode] = useState(false);
  const [timeLeft, setTimeLeft] = useState("");

  // Cloudflare Turnstile state (token is single-use, reset on error)
  const needsTurnstile = true;
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileKey, setTurnstileKey] = useState(0);

  useEffect(() => {
    setHasClaimed(initialHasClaimed);
  }, [initialHasClaimed]);

  useEffect(() => {
    if (!isPending || !startDate) return;

    const updateTimer = () => {
      const diff = new Date(startDate).getTime() - Date.now();
      if (diff <= 0) {
        window.location.reload();
        return;
      }
      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const minutes = Math.floor((diff / (1000 * 60)) % 60);
      const seconds = Math.floor((diff / 1000) % 60);
      const parts: string[] = [];
      if (days > 0) parts.push(`${days} hari`);
      if (hours > 0) parts.push(`${hours} jam`);
      if (minutes > 0) parts.push(`${minutes} mnt`);
      parts.push(`${seconds} dtk`);
      setTimeLeft(parts.join(" "));
    };

    updateTimer();
    const interval = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(interval);
  }, [isPending, startDate]);

  const canAttemptClaim =
    !isExpired &&
    !isPending &&
    !hasClaimed &&
    !isQuotaFull &&
    questsIncompleteCount === 0 &&
    claimStatus !== "success";

  const handleClaim = async () => {
    if (!canAttemptClaim || isClaiming) return;
    if (needsTurnstile && !turnstileToken) {
      setClaimStatus("error");
      setClaimError("Selesaikan verifikasi keamanan terlebih dahulu.");
      return;
    }

    setIsClaiming(true);
    setClaimStatus("idle");
    setClaimError("");

    try {
      const res = await fetch("/api/coupons/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codeCoupon, turnstileToken }),
        ...NO_CACHE_FETCH_OPTIONS,
      });
      const data = await res.json();

      if (res.ok && data.success) {
        setClaimStatus("success");
        setRewardResult(data.reward || null);
        setHasClaimed(true);
        router.refresh();
      } else {
        setClaimStatus("error");
        setClaimError(data.error || "Gagal mengeklaim kupon.");
        // Token Turnstile bersifat single-use — reset agar user bisa coba lagi
        setTurnstileToken(null);
        setTurnstileKey((k) => k + 1);
      }
    } catch {
      setClaimStatus("error");
      setClaimError("Koneksi terputus. Coba lagi beberapa saat.");
      setTurnstileToken(null);
      setTurnstileKey((k) => k + 1);
    } finally {
      setIsClaiming(false);
    }
  };

  return (
    <div className="space-y-4 w-full max-w-md">
      {/* Success Result Card */}
      {claimStatus === "success" && rewardResult && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2
              className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-1 min-w-0">
              <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                Kupon berhasil diklaim
              </p>
              <p className="text-base font-bold text-foreground">
                {rewardResult.label}
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {rewardResult.detail}
              </p>
            </div>
          </div>

          {rewardResult.voucherCode && (
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(rewardResult.voucherCode!);
                setCopiedCode(true);
                setTimeout(() => setCopiedCode(false), 2000);
              }}
              className="w-full min-h-[40px] rounded-xl border border-border bg-background hover:bg-accent px-3.5 py-2 text-xs font-mono text-foreground flex items-center justify-between gap-2 cursor-pointer"
            >
              <span>Kode Voucher: {rewardResult.voucherCode}</span>
              {copiedCode ? (
                <span className="inline-flex items-center gap-1 text-emerald-500 font-sans font-semibold">
                  <Check className="w-3.5 h-3.5" /> Tersalin
                </span>
              ) : (
                <Copy className="w-3.5 h-3.5 text-muted-foreground" />
              )}
            </button>
          )}

          <Link
            href={rewardResult.destinationHref}
            className="w-full min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center transition-colors"
          >
            {rewardResult.destinationLabel}
          </Link>
        </div>
      )}

      {/* Error Box */}
      {claimStatus === "error" && claimError && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 flex items-start gap-2.5 text-sm text-foreground">
          <AlertCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" aria-hidden="true" />
          <span>{claimError}</span>
        </div>
      )}

      {/* Cloudflare Turnstile Widget (hanya tampil saat driver siap klaim) */}
      {canAttemptClaim && (
        <div>
          <TurnstileWidget
            action="coupon-claim"
            resetSignal={turnstileKey}
            onVerify={(tok) => {
              setTurnstileToken(tok);
              if (claimStatus === "error") {
                setClaimStatus("idle");
                setClaimError("");
              }
            }}
            onExpire={() => setTurnstileToken(null)}
            onError={() => setTurnstileToken(null)}
          />
        </div>
      )}

      {/* Primary Claim CTA */}
      <button
        type="button"
        onClick={handleClaim}
        disabled={
          !canAttemptClaim ||
          isClaiming ||
          (needsTurnstile && !turnstileToken)
        }
        className={`w-full min-h-[48px] px-5 py-3 rounded-xl font-bold text-sm transition-all flex justify-center items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          claimStatus === "success" || hasClaimed
            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/35 cursor-not-allowed"
            : isPending
              ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/35 cursor-not-allowed"
              : isExpired || isQuotaFull
                ? "bg-muted text-muted-foreground border border-border cursor-not-allowed"
                : questsIncompleteCount > 0
                  ? "bg-muted text-muted-foreground border border-border cursor-not-allowed"
                  : "bg-primary text-primary-foreground hover:opacity-90 shadow-lg shadow-primary/20 cursor-pointer disabled:opacity-50"
        }`}
      >
        {isClaiming ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            <span>Memproses klaim...</span>
          </>
        ) : claimStatus === "success" || hasClaimed ? (
          <>
            <Check className="w-4 h-4" aria-hidden="true" />
            <span>Sudah Kamu Klaim</span>
          </>
        ) : isPending ? (
          <div className="flex flex-col items-center py-0.5">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-4 h-4" aria-hidden="true" />
              <span>Belum Dimulai</span>
            </span>
            <span className="text-xs font-normal opacity-85 tabular-nums">
              {timeLeft || "Menghitung..."}
            </span>
          </div>
        ) : isExpired ? (
          <span>Kupon Sudah Berakhir</span>
        ) : isQuotaFull ? (
          <span>Kuota Klaim Penuh</span>
        ) : questsIncompleteCount > 0 ? (
          <>
            <Target className="w-4 h-4" aria-hidden="true" />
            <span>Selesaikan {questsIncompleteCount} Misi Lagi</span>
          </>
        ) : (
          <>
            <TicketPercent className="w-4 h-4" aria-hidden="true" />
            <span>Klaim Kupon Sekarang</span>
          </>
        )}
      </button>
    </div>
  );
}
