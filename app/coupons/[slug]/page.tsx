import React from "react";
import type { Metadata } from "next";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { notFound, permanentRedirect } from "next/navigation";
import clientPromise from "@/lib/mongodb";
import Link from "next/link";
import {
  ArrowLeft,
  TicketPercent,
  Coins,
  ShieldCheck,
  Users,
  Calendar,
  Clock,
  Target,
  CheckCircle2,
  Gift,
  Ticket,
  Fuel,
  ShieldAlert,
} from "lucide-react";
import PaginationControls from "./PaginationControls";
import UserBadges from "@/components/icons/UserBadges";
import DecoratedAvatar from "@/components/profile/DecoratedAvatar";
import ClaimButton from "./ClaimButton";
import { evaluateCouponQuests } from "@/lib/couponEngine";
import {
  type CouponRewardPoolItem,
  type CouponType,
  COUPON_TYPE_LABELS,
  formatPoolItemSummary,
  getCouponRewardSummary,
} from "@/lib/couponShared";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

interface DetailPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function safeDecodeParam(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

async function findCouponByParam(db: any, rawParam: string) {
  const clean = safeDecodeParam(rawParam);
  if (!clean) {
    return { coupon: null as any, matchedBy: null as "slug" | "code" | null };
  }

  const exactSlug = await db.collection("coupons").findOne({
    slug: { $regex: new RegExp(`^${escapeRegex(clean)}$`, "i") },
  });
  if (exactSlug) {
    return { coupon: exactSlug, matchedBy: "slug" as const };
  }

  const byCode = await db.collection("coupons").findOne({
    codeCoupon: { $regex: new RegExp(`^${escapeRegex(clean)}$`, "i") },
  });
  if (byCode) {
    return { coupon: byCode, matchedBy: "code" as const };
  }

  return { coupon: null as any, matchedBy: null as "slug" | "code" | null };
}

function formatWibDate(dateInput: string | Date | null | undefined): string {
  if (!dateInput) return "-";
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "-";
  return (
    new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(d) + " WIB"
  );
}

export async function generateMetadata(
  props: DetailPageProps
): Promise<Metadata> {
  const { slug } = await props.params;

  try {
    const client = await clientPromise;
    const db = client.db();

    const { coupon } = await findCouponByParam(db, slug);

    if (coupon) {
      const title = `Kupon ${coupon.nameCoupon}`;
      const rewardText = getCouponRewardSummary(coupon);
      const description = `Klaim kupon ${coupon.nameCoupon} di Nismara Transport untuk kesempatan mendapatkan ${rewardText}.`;
      const imageUrl =
        coupon.imageUrl || "https://images.nismara.my.id/227300_188.jpg";
      const canonicalSlug = coupon.slug || coupon.codeCoupon;
      const pageUrl = `https://transport.nismara.web.id/coupons/${canonicalSlug}`;

      return {
        title,
        description,
        alternates: {
          canonical: pageUrl,
        },
        openGraph: {
          title,
          description,
          url: pageUrl,
          siteName: "Nismara Transport",
          locale: "id_ID",
          type: "website",
          images: [
            {
              url: imageUrl,
              width: 1200,
              height: 630,
              alt: title,
            },
          ],
        },
        twitter: {
          card: "summary_large_image",
          title,
          description,
          images: [imageUrl],
        },
      };
    }
  } catch (error) {
    console.error("Error fetching coupon metadata:", error);
  }

  return {
    title: "Detail Kupon",
    description: "Klaim kupon hadiah resmi driver Nismara Transport.",
  };
}

export default async function CouponDetailPage(props: DetailPageProps) {
  const { slug } = await props.params;
  const resolvedSearchParams = await props.searchParams;
  const currentPage = Math.max(1, Number(resolvedSearchParams.page) || 1);
  const itemsPerPage = 20;

  const client = await clientPromise;
  const db = client.db();

  const { coupon, matchedBy } = await findCouponByParam(db, slug);

  // Redirect permanen jika diakses via codeCoupon lama atau casing slug berbeda
  if (coupon?.slug) {
    const cleanParam = safeDecodeParam(slug);
    if (matchedBy === "code" || coupon.slug !== cleanParam) {
      const pageQuery = currentPage > 1 ? `?page=${currentPage}` : "";
      permanentRedirect(`/coupons/${coupon.slug}${pageQuery}`);
    }
  }

  const session = await getServerSession(authOptions);

  if (!session || !session.user || !session.user.isDriver) {
    return (
      <main className="min-h-screen flex items-center justify-center p-4 bg-background">
        <div className="bg-card p-8 sm:p-10 rounded-2xl border border-border text-center max-w-md space-y-4">
          <ShieldAlert className="w-12 h-12 text-destructive mx-auto" aria-hidden="true" />
          <h1 className="text-xl font-bold text-foreground">
            Khusus Driver Resmi Nismara
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Halaman klaim kupon hanya dapat diakses oleh pengemudi yang sudah
            terdaftar dan login di Nismara Transport.
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <Link
              href="/login"
              className="flex-1 min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 bg-primary text-primary-foreground rounded-xl font-semibold text-sm hover:opacity-90"
            >
              Masuk Akun
            </Link>
            <Link
              href="/coupons"
              className="flex-1 min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 border border-border bg-background text-foreground rounded-xl font-medium text-sm hover:bg-accent"
            >
              Daftar Kupon
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (!coupon) {
    notFound();
  }

  const canonicalSlug = coupon.slug || coupon.codeCoupon;
  const now = new Date();
  const isPending = Boolean(
    coupon.isScheduled && coupon.startDate && now < new Date(coupon.startDate)
  );
  const isExpired = Boolean(
    (!coupon.isActive && !isPending) ||
      (coupon.endDate && now > new Date(coupon.endDate))
  );

  const discordId = String(session.user.discordId || "");
  const driverClaims: any[] = Array.isArray(coupon.driverClaims)
    ? coupon.driverClaims
    : [];
  const myClaim = driverClaims.find((c) => c.discordId === discordId) || null;
  const hasClaimed = Boolean(myClaim);
  const maxClaims = Math.max(0, Number(coupon.maxClaims || 0));
  const isQuotaFull = maxClaims > 0 && driverClaims.length >= maxClaims;

  const couponType = (coupon.type || "NC") as CouponType;
  const rewardSummary = getCouponRewardSummary(coupon);
  const rewardPool: CouponRewardPoolItem[] = Array.isArray(coupon.rewardPool)
    ? coupon.rewardPool
    : [];
  const totalPoolWeight = rewardPool.reduce(
    (sum, item) => sum + Math.max(0, Number(item.weight || 0)),
    0
  );

  // Evaluasi misi syarat klaim driver ini
  const questEval = await evaluateCouponQuests(db, coupon, discordId);
  const incompleteQuestsCount = questEval.enabled
    ? questEval.items.filter((q) => !q.completed).length
    : 0;

  // Pagination & user hydration untuk daftar pengklaim
  const sortedClaims = [...driverClaims].sort(
    (a, b) => new Date(b.claimedAt).getTime() - new Date(a.claimedAt).getTime()
  );
  const totalClaims = sortedClaims.length;
  const totalPages = Math.ceil(totalClaims / itemsPerPage) || 1;
  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginatedClaims = sortedClaims.slice(startIndex, startIndex + itemsPerPage);

  const discordIds = paginatedClaims
    .map((c) => String(c.discordId || c.driverId || ""))
    .filter(Boolean);

  const claimUsers =
    discordIds.length > 0
      ? await db
          .collection("users")
          .find(
            { discordId: { $in: discordIds } },
            {
              projection: {
                discordId: 1,
                name: 1,
                image: 1,
                avatarUrl: 1,
                avatarDecoration: 1,
                truckyId: 1,
                role: 1,
                discordRole: 1,
                serverBooster: 1,
                isBooster: 1,
                nismaraplus: 1,
                truckyRank: 1,
                topManager: 1,
              },
            }
          )
          .toArray()
      : [];

  const claimsWithUsers = paginatedClaims.map((claim) => {
    const uid = String(claim.discordId || claim.driverId || "");
    const user = claimUsers.find((u) => u.discordId === uid);
    return { ...claim, user };
  });

  const formatClaimLabel = (claim: any) => {
    if (claim.rewardLabel) return claim.rewardLabel;
    const rt = claim.rewardType || couponType;
    if (rt === "PENALTY_TICKET") return `${claim.amount || 0} Tiket Safebox`;
    if (rt === "FUEL") return `${Math.floor(claim.amount || 0).toLocaleString("id-ID")} L BBM`;
    return `${(claim.amount || 0).toLocaleString("id-ID", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} NC`;
  };

  return (
    <main className="min-h-screen pt-24 pb-20 px-4 sm:px-6 bg-background text-foreground overflow-x-clip">
      <div className="max-w-5xl mx-auto space-y-8">
        <div>
          <Link
            href="/coupons"
            className="inline-flex items-center gap-2 min-h-[44px] px-3 -ml-3 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Kembali ke Daftar Kupon</span>
          </Link>
        </div>

        {/* Hero Kupon */}
        <section className="rounded-3xl border border-border bg-card overflow-hidden shadow-lg grid grid-cols-1 md:grid-cols-12">
          <div className="md:col-span-5 relative min-h-[220px] bg-muted">
            {coupon.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={coupon.imageUrl}
                alt={coupon.nameCoupon}
                className="absolute inset-0 w-full h-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-primary/20 via-card to-muted flex items-center justify-center">
                <Gift className="w-16 h-16 text-primary/40" aria-hidden="true" />
              </div>
            )}
          </div>

          <div className="md:col-span-7 p-6 sm:p-8 space-y-5 flex flex-col justify-center">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-3 py-1 text-xs font-semibold rounded-md border ${
                  isPending
                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/35"
                    : !isExpired
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/35"
                      : "bg-muted text-muted-foreground border-border"
                }`}
              >
                {isPending
                  ? "Segera Dibuka"
                  : !isExpired
                    ? "Kupon Aktif"
                    : "Kupon Selesai"}
              </span>
              <span className="px-3 py-1 text-xs font-semibold rounded-md bg-primary/10 text-primary border border-primary/25">
                {COUPON_TYPE_LABELS[couponType] || "Hadiah Event"}
              </span>
              {questEval.enabled && (
                <span className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold rounded-md bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/30">
                  <Target className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{questEval.items.length} Misi Syarat</span>
                </span>
              )}
            </div>

            <div className="space-y-1.5">
              <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-foreground">
                {coupon.nameCoupon}
              </h1>
              {coupon.description && (
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {coupon.description}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs rounded-2xl border border-border bg-muted/35 p-4">
              <div className="space-y-0.5">
                <span className="text-muted-foreground block">Kode Kupon</span>
                <span className="font-mono text-base font-black tracking-widest text-primary">
                  {coupon.codeCoupon}
                </span>
              </div>
              <div className="space-y-0.5">
                <span className="text-muted-foreground block">Hadiah Utama</span>
                <span className="font-semibold text-foreground">{rewardSummary}</span>
              </div>
              <div className="space-y-0.5">
                <span className="text-muted-foreground flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Mulai</span>
                </span>
                <span className="font-medium text-foreground tabular-nums">
                  {formatWibDate(coupon.startDate)}
                </span>
              </div>
              <div className="space-y-0.5">
                <span className="text-muted-foreground flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Berakhir</span>
                </span>
                <span className="font-medium text-foreground tabular-nums">
                  {formatWibDate(coupon.endDate)}
                </span>
              </div>
            </div>

            {myClaim && (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs text-foreground">
                Hadiah yang kamu terima:{" "}
                <strong className="text-emerald-600 dark:text-emerald-400">
                  {formatClaimLabel(myClaim)}
                </strong>
                {myClaim.voucherCode ? ` (Kode: ${myClaim.voucherCode})` : ""}
              </div>
            )}

            <ClaimButton
              codeCoupon={coupon.codeCoupon}
              isExpired={isExpired}
              hasClaimed={hasClaimed}
              isPending={isPending}
              isQuotaFull={isQuotaFull}
              questsIncompleteCount={incompleteQuestsCount}
              startDate={coupon.startDate}
            />
          </div>
        </section>

        {/* Misi Syarat Klaim (jika aktif) */}
        {questEval.enabled && (
          <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Target className="w-5 h-5 text-sky-500" aria-hidden="true" />
                <div>
                  <h2 className="text-lg font-bold text-foreground">
                    Misi Syarat Klaim
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Selesaikan seluruh misi berikut selama periode kupon berlangsung.
                  </p>
                </div>
              </div>
              <span
                className={`px-3 py-1 rounded-md text-xs font-semibold border ${
                  questEval.allCompleted
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/35"
                    : "bg-muted text-muted-foreground border-border"
                }`}
              >
                {questEval.allCompleted
                  ? "Semua misi selesai"
                  : `${questEval.items.filter((i) => i.completed).length} / ${questEval.items.length} selesai`}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {questEval.items.map((quest) => {
                const pct = Math.min(
                  100,
                  Math.round((quest.current / Math.max(1, quest.target)) * 100)
                );
                return (
                  <div
                    key={quest.questId}
                    className={`rounded-xl border p-4 space-y-2.5 ${
                      quest.completed
                        ? "border-emerald-500/40 bg-emerald-500/[0.05]"
                        : "border-border bg-muted/25"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-sm font-bold text-foreground">
                          {quest.title}
                        </p>
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          {quest.description}
                        </p>
                      </div>
                      {quest.completed && (
                        <CheckCircle2
                          className="w-5 h-5 text-emerald-500 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Progresmu</span>
                        <span className="font-mono font-bold tabular-nums text-foreground">
                          {Math.min(quest.current, quest.target).toLocaleString("id-ID")} /{" "}
                          {quest.target.toLocaleString("id-ID")} {quest.unitLabel}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            quest.completed ? "bg-emerald-500" : "bg-sky-500"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Daftar Isi Loot Pool (untuk kupon REWARD_POOL) */}
        {couponType === "REWARD_POOL" && rewardPool.length > 0 && (
          <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Gift className="w-5 h-5 text-primary" aria-hidden="true" />
              <div>
                <h2 className="text-lg font-bold text-foreground">
                  Daftar Kemungkinan Hadiah
                </h2>
                <p className="text-xs text-muted-foreground">
                  Setiap driver yang mengeklaim akan menerima 1 hadiah acak dari daftar berikut.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {rewardPool.map((item, idx) => {
                const pct =
                  totalPoolWeight > 0
                    ? ((Math.max(0, Number(item.weight || 0)) / totalPoolWeight) * 100).toFixed(1)
                    : "0";
                return (
                  <div
                    key={item.id || idx}
                    className="rounded-xl border border-border bg-muted/30 px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {item.rewardType === "NC" ? (
                        <Coins className="w-4 h-4 text-amber-500 shrink-0" />
                      ) : item.rewardType === "FUEL" ? (
                        <Fuel className="w-4 h-4 text-emerald-500 shrink-0" />
                      ) : item.rewardType === "PENALTY_TICKET" ? (
                        <ShieldCheck className="w-4 h-4 text-sky-500 shrink-0" />
                      ) : (
                        <Ticket className="w-4 h-4 text-primary shrink-0" />
                      )}
                      <span className="text-sm font-medium text-foreground">
                        {formatPoolItemSummary(item)}
                      </span>
                    </div>
                    <span className="font-mono text-xs font-semibold text-muted-foreground shrink-0 tabular-nums">
                      {pct}%
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Ringkasan Statistik */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-border bg-card p-5 flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Users className="w-6 h-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Total Pengklaim
              </p>
              <p className="text-2xl font-black text-foreground tabular-nums">
                {totalClaims.toLocaleString("id-ID")}
                {maxClaims > 0 && (
                  <span className="text-sm font-semibold text-muted-foreground ml-1">
                    / {maxClaims.toLocaleString("id-ID")}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card p-5 flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0">
              <TicketPercent className="w-6 h-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Jenis Kupon
              </p>
              <p className="text-xl font-bold text-foreground">
                {COUPON_TYPE_LABELS[couponType]}
              </p>
            </div>
          </div>
        </div>

        {/* Daftar Pengklaim */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-foreground">
              Daftar Pengklaim
            </h2>
            <p className="text-xs text-muted-foreground tabular-nums">
              Menampilkan {totalClaims === 0 ? 0 : startIndex + 1}-
              {Math.min(startIndex + itemsPerPage, totalClaims)} dari {totalClaims} pengklaim
            </p>
          </div>

          <div className="rounded-2xl border border-border bg-card">
            {totalClaims === 0 ? (
              <div className="p-12 text-center space-y-2">
                <TicketPercent className="w-8 h-8 text-muted-foreground mx-auto opacity-60" />
                <p className="text-sm font-medium text-muted-foreground">
                  Belum ada driver yang mengeklaim kupon ini.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {claimsWithUsers.map((claim, idx) => {
                  const avatar = claim.user?.image || claim.user?.avatarUrl || null;
                  const displayName = claim.user?.name || `Driver ${String(claim.discordId || "").slice(-4)}`;
                  const truckyId = claim.user?.truckyId ? String(claim.user.truckyId) : null;

                  return (
                    <div
                      key={`${claim.discordId || idx}-${claim.claimedAt}`}
                      className="relative z-10 hover:z-50 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors hover:bg-muted/25"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <DecoratedAvatar
                          src={avatar}
                          alt={displayName}
                          fallbackText={displayName.charAt(0)}
                          decorationId={claim.user?.avatarDecoration || null}
                          isNismaraPlus={claim.user?.nismaraplus?.status === true}
                          userRole={claim.user?.discordRole || claim.user?.role}
                          topManager={claim.user?.topManager}
                          sizeClass="w-11 h-11"
                          frameClass="bg-muted border border-border"
                          fallbackBg="bg-primary/10 text-primary"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {truckyId ? (
                              <Link
                                href={`/profile/${truckyId}`}
                                className="text-sm sm:text-base font-bold text-foreground hover:underline"
                              >
                                {displayName}
                              </Link>
                            ) : (
                              <span className="text-sm sm:text-base font-bold text-foreground">
                                {displayName}
                              </span>
                            )}
                            {claim.user && (
                              <UserBadges
                                isManager={
                                  claim.user.discordRole === "manager" ||
                                  claim.user.role === "admin" ||
                                  claim.user.role === "manager"
                                }
                                isBooster={Boolean(claim.user.serverBooster || claim.user.isBooster)}
                                isNismaraPlus={claim.user.nismaraplus?.status}
                                nismaraPlusStartedAt={claim.user.nismaraplus?.startedAt}
                                truckyRank={claim.user.truckyRank ?? undefined}
                                topManager={claim.user.topManager}
                                className="w-4 h-4"
                              />
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {formatWibDate(claim.claimedAt)}
                          </p>
                        </div>
                      </div>

                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-primary/30 bg-primary/10 text-xs font-bold text-primary shrink-0 self-start sm:self-center">
                        <span>{formatClaimLabel(claim)}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {totalPages > 1 && (
            <div className="pt-2">
              <PaginationControls
                currentPage={currentPage}
                totalPages={totalPages}
                slug={canonicalSlug}
              />
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
