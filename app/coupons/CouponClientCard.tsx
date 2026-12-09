"use client";

import React from "react";
import Link from "next/link";
import {
  Coins,
  ShieldCheck,
  Ticket,
  Gift,
  Target,
  ArrowRight,
  Clock,
  Users,
} from "lucide-react";
import { useSession } from "next-auth/react";
import {
  type CouponRewardPoolItem,
  type CouponType,
  type CouponVoucherConfig,
  COUPON_TYPE_LABELS,
  getCouponRewardSummary,
} from "@/lib/couponShared";

export interface PublicCouponCardData {
  _id: string;
  nameCoupon: string;
  slug: string;
  codeCoupon: string;
  description?: string;
  type: CouponType;
  minAmount: number;
  maxAmount: number;
  voucherConfig?: CouponVoucherConfig | null;
  rewardPool?: CouponRewardPoolItem[];
  enableQuests: boolean;
  questsCount: number;
  maxClaims: number;
  claimsCount: number;
  imageUrl: string | null;
  startDate: string;
  endDate: string;
  status: "active" | "scheduled" | "history";
}

function formatWibShort(dateString: string) {
  return (
    new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(dateString)) + " WIB"
  );
}

function TypeIcon({ type }: { type: CouponType }) {
  if (type === "PENALTY_TICKET")
    return <ShieldCheck className="w-4 h-4 text-sky-500" aria-hidden="true" />;
  if (type === "VOUCHER")
    return <Ticket className="w-4 h-4 text-emerald-500" aria-hidden="true" />;
  if (type === "REWARD_POOL")
    return <Gift className="w-4 h-4 text-amber-500" aria-hidden="true" />;
  return <Coins className="w-4 h-4 text-amber-500" aria-hidden="true" />;
}

export default function CouponClientCard({
  coupon,
}: {
  coupon: PublicCouponCardData;
}) {
  const { data: session } = useSession();
  const isDriver = Boolean(session?.user?.isDriver);
  const rewardSummary = getCouponRewardSummary(coupon);
  const isQuotaFull =
    coupon.maxClaims > 0 && coupon.claimsCount >= coupon.maxClaims;

  return (
    <article className="rounded-2xl border border-border bg-card overflow-hidden flex flex-col transition-colors hover:border-primary/45 group">
      {/* Banner */}
      <div className="relative h-44 w-full bg-muted overflow-hidden">
        {coupon.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={coupon.imageUrl}
            alt={coupon.nameCoupon}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-primary/15 via-card to-muted flex items-center justify-center">
            <div className="w-14 h-14 rounded-2xl border border-border bg-card/80 flex items-center justify-center">
              <TypeIcon type={coupon.type} />
            </div>
          </div>
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-card via-card/25 to-transparent"
        />

        <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
          <span
            className={`px-2.5 py-1 text-xs font-semibold rounded-md border backdrop-blur-xs ${
              coupon.status === "active"
                ? isQuotaFull
                  ? "bg-amber-500/20 text-amber-200 border-amber-400/40"
                  : "bg-emerald-500/20 text-emerald-100 border-emerald-400/40"
                : coupon.status === "scheduled"
                  ? "bg-amber-500/20 text-amber-100 border-amber-400/40"
                  : "bg-slate-900/80 text-slate-200 border-white/15"
            }`}
          >
            {coupon.status === "active"
              ? isQuotaFull
                ? "Kuota Penuh"
                : "Aktif"
              : coupon.status === "scheduled"
                ? "Terjadwal"
                : "Selesai"}
          </span>

          {coupon.questsCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-900/85 text-sky-200 border border-sky-400/40">
              <Target className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{coupon.questsCount} Misi</span>
            </span>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="p-5 flex-1 flex flex-col justify-between gap-5">
        <div className="space-y-3">
          <div>
            <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
              <TypeIcon type={coupon.type} />
              <span>{COUPON_TYPE_LABELS[coupon.type] || "Kupon Event"}</span>
            </p>
            <h3 className="text-lg font-bold text-foreground mt-1 line-clamp-1">
              {coupon.nameCoupon}
            </h3>
          </div>

          <div className="space-y-2 text-xs rounded-xl border border-border bg-muted/35 p-3">
            <div className="flex items-start justify-between gap-3">
              <span className="text-muted-foreground shrink-0">Hadiah</span>
              <span className="font-semibold text-foreground text-right">
                {rewardSummary}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{coupon.status === "scheduled" ? "Mulai" : "Berakhir"}</span>
              </span>
              <span className="font-medium text-foreground tabular-nums">
                {formatWibShort(
                  coupon.status === "scheduled" ? coupon.startDate : coupon.endDate
                )}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground flex items-center gap-1">
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Diklaim</span>
              </span>
              <span className="font-mono font-semibold text-foreground tabular-nums">
                {coupon.claimsCount}
                {coupon.maxClaims > 0 ? ` / ${coupon.maxClaims}` : " driver"}
              </span>
            </div>
          </div>
        </div>

        {isDriver ? (
          <Link
            href={`/coupons/${coupon.slug || coupon.codeCoupon}`}
            className="w-full min-h-[44px] rounded-xl font-semibold text-sm transition-opacity flex justify-center items-center gap-2 bg-primary text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Lihat Detail &amp; Klaim</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        ) : (
          <div className="w-full min-h-[44px] rounded-xl text-sm font-medium flex items-center justify-center bg-muted text-muted-foreground border border-border">
            Khusus Driver Resmi Nismara
          </div>
        )}
      </div>
    </article>
  );
}
