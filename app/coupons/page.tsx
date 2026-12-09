import React from "react";
import type { Metadata } from "next";
import { Ticket } from "lucide-react";
import clientPromise from "@/lib/mongodb";
import CouponClientCard, { type PublicCouponCardData } from "./CouponClientCard";

import { buildBaseCouponSlug } from "@/lib/couponShared";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export const metadata: Metadata = {
  title: "Kupon Hadiah & Kode Promo Driver",
  description:
    "Klaim kupon hadiah resmi Nismara Transport berisi Nismara Coin, Tiket Safebox, Voucher acak, dan hadiah event lainnya.",
  openGraph: {
    title: "Kupon Hadiah & Kode Promo Driver",
    description:
      "Klaim kupon hadiah resmi Nismara Transport berisi Nismara Coin, Tiket Safebox, Voucher acak, dan hadiah event lainnya.",
    url: "https://transport.nismara.web.id/coupons",
    siteName: "Nismara Transport",
    locale: "id_ID",
    type: "website",
    images: [
      {
        url: "https://images.nismara.my.id/227300_188.jpg",
        width: 1200,
        height: 630,
        alt: "Kupon Hadiah Nismara Transport",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Kupon Hadiah & Kode Promo Driver",
    description:
      "Klaim kupon hadiah resmi Nismara Transport untuk driver aktif.",
    images: ["https://images.nismara.my.id/227300_188.jpg"],
  },
};

function parseDateIso(d: any): string {
  if (!d) return new Date().toISOString();
  if (d.$date) return new Date(d.$date).toISOString();
  return new Date(d).toISOString();
}

function serializeCoupon(doc: any, statusOverride: "active" | "scheduled" | "history"): PublicCouponCardData {
  return {
    _id: doc._id.toString(),
    nameCoupon: String(doc.nameCoupon || ""),
    slug: String(doc.slug || buildBaseCouponSlug(doc.nameCoupon, doc.codeCoupon)),
    codeCoupon: String(doc.codeCoupon || ""),
    description: String(doc.description || ""),
    type: doc.type || "NC",
    minAmount: Number(doc.minAmount || 0),
    maxAmount: Number(doc.maxAmount || 0),
    voucherConfig: doc.voucherConfig || null,
    rewardPool: Array.isArray(doc.rewardPool) ? doc.rewardPool : [],
    enableQuests: Boolean(doc.enableQuests),
    questsCount:
      doc.enableQuests && Array.isArray(doc.quests) ? doc.quests.length : 0,
    maxClaims: Number(doc.maxClaims || 0),
    claimsCount: Array.isArray(doc.driverClaims) ? doc.driverClaims.length : 0,
    imageUrl: doc.imageUrl || null,
    startDate: parseDateIso(doc.startDate),
    endDate: parseDateIso(doc.endDate),
    status: statusOverride,
  };
}

async function getCouponsData() {
  try {
    const client = await clientPromise;
    const db = client.db();
    const now = new Date();

    const allCoupons = await db
      .collection("coupons")
      .find({})
      .sort({ createdAt: -1 })
      .toArray();

    const active: PublicCouponCardData[] = [];
    const scheduled: PublicCouponCardData[] = [];
    const history: PublicCouponCardData[] = [];

    for (const doc of allCoupons) {
      const startMs = doc.startDate ? new Date(doc.startDate).getTime() : 0;
      const endMs = doc.endDate ? new Date(doc.endDate).getTime() : 0;
      if (doc.isScheduled && startMs > now.getTime()) {
        scheduled.push(serializeCoupon(doc, "scheduled"));
      } else if (doc.isActive !== false && (!endMs || endMs > now.getTime())) {
        active.push(serializeCoupon(doc, "active"));
      } else {
        history.push(serializeCoupon(doc, "history"));
      }
    }

    scheduled.sort(
      (a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime()
    );
    history.sort(
      (a, b) => new Date(b.endDate).getTime() - new Date(a.endDate).getTime()
    );

    return { active, scheduled, history };
  } catch (error) {
    console.error("Failed to fetch coupons:", error);
    return { active: [], scheduled: [], history: [] };
  }
}

export default async function CouponsPage() {
  const { active, scheduled, history } = await getCouponsData();

  return (
    <main className="min-h-screen pt-24 pb-20 px-4 sm:px-6 lg:px-8 bg-background text-foreground overflow-x-clip">
      <div className="max-w-7xl mx-auto space-y-16">
        <header className="max-w-2xl space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">
            Hadiah Driver Nismara Transport
          </p>
          <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-foreground">
            Kupon Event
          </h1>
          <p className="text-base text-muted-foreground leading-relaxed">
            Klaim kupon aktif untuk mendapatkan Nismara Coin, Tiket Safebox,
            voucher diskon armada, atau paket hadiah acak. Beberapa kupon memiliki
            misi singkat yang perlu diselesaikan selama periode berlangsung.
          </p>
        </header>

        {/* Kupon Aktif */}
        <section className="space-y-6">
          <div className="flex items-center justify-between gap-4 border-b border-border pb-3">
            <h2 className="text-xl sm:text-2xl font-bold text-foreground">
              Sedang Berlangsung
            </h2>
            <span className="text-xs font-mono text-muted-foreground">
              {active.length} kupon
            </span>
          </div>

          {active.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {active.map((coupon) => (
                <CouponClientCard key={coupon._id} coupon={coupon} />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-xl bg-muted border border-border flex items-center justify-center mx-auto">
                <Ticket className="w-5 h-5 text-muted-foreground" aria-hidden="true" />
              </div>
              <h3 className="text-base font-bold text-foreground">
                Belum ada kupon aktif saat ini
              </h3>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Pantau pengumuman di Discord Nismara Transport untuk mengetahui jadwal
                rilis kupon event berikutnya.
              </p>
            </div>
          )}
        </section>

        {/* Kupon Terjadwal */}
        {scheduled.length > 0 && (
          <section className="space-y-6">
            <div className="flex items-center justify-between gap-4 border-b border-border pb-3">
              <h2 className="text-xl sm:text-2xl font-bold text-foreground">
                Segera Dibuka
              </h2>
              <span className="text-xs font-mono text-muted-foreground">
                {scheduled.length} kupon
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {scheduled.map((coupon) => (
                <CouponClientCard key={coupon._id} coupon={coupon} />
              ))}
            </div>
          </section>
        )}

        {/* Riwayat Kupon */}
        <section className="space-y-6">
          <div className="flex items-center justify-between gap-4 border-b border-border pb-3">
            <h2 className="text-xl sm:text-2xl font-bold text-foreground">
              Riwayat Kupon
            </h2>
            <span className="text-xs font-mono text-muted-foreground">
              {history.length} arsip
            </span>
          </div>
          {history.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {history.map((coupon) => (
                <CouponClientCard key={coupon._id} coupon={coupon} />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-border bg-card/40 p-10 text-center">
              <p className="text-sm text-muted-foreground">
                Belum ada riwayat kupon yang selesai.
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
