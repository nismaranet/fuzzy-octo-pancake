"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  animate,
  createScope,
  createTimeline,
  spring,
  stagger,
  svg,
} from "animejs";
import { ArrowRight, Calendar, Lock, ArrowLeft, LogIn } from "lucide-react";
import RewindLivingBackdrop from "./RewindLivingBackdrop";

export interface Rewind2026PreviewStats {
  totalKm: number;
  totalJobs: number;
  activeDrivers2026: number;
  coverPhotoUrl: string | null;
}

interface Props {
  isLive: boolean;
  isOwnerPreview: boolean;
  enabled: boolean;
  releaseAtIso: string;
  isLoggedIn: boolean;
  driverName: string | null;
  stats2026: Rewind2026PreviewStats | null;
}

const RECORDED_HIGHLIGHTS = [
  {
    num: "01",
    title: "Jarak tempuh dan armada pilihan",
    body: "Total kilometer, jam di balik kemudi, pembagian ETS2, ATS, dan Coaches, serta kendaraan yang paling sering kamu kendarai.",
  },
  {
    num: "02",
    title: "Catatan Hardcore dan keselamatan",
    body: "Jumlah pekerjaan di mode Hardcore Simulation, rata-rata rating, Driving Score, dan pengiriman yang selesai tanpa kerusakan.",
  },
  {
    num: "03",
    title: "Aktivitas di dalam komunitas",
    body: "Partisipasi konvoi, Special Contract, pencapaian yang terbuka, sampai foto garasi atau rute yang paling disukai di galeri.",
  },
  {
    num: "04",
    title: "Kartu ringkasan siap bagikan",
    body: "Di akhir cerita, kamu bisa mengunduh kartu statistik pribadi dan membagikan tautan Rewind milikmu ke Discord atau media sosial.",
  },
];

function formatWibRelease(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "20 Desember 2026, 00:00 WIB";
  return (
    date.toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }) + " WIB"
  );
}

export default function RewindArchiveHub({
  isLive,
  isOwnerPreview,
  enabled,
  releaseAtIso,
  isLoggedIn,
  driverName,
  stats2026,
}: Props) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [countdown, setCountdown] = useState({
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
    ready: isLive,
  });

  const canOpen2026 = isLive || isOwnerPreview;
  const releaseLabel = formatWibRelease(releaseAtIso);

  // Live countdown when 2026 edition is still locked
  useEffect(() => {
    if (isLive || !enabled) return;
    const targetMs = new Date(releaseAtIso).getTime();

    const update = () => {
      const diff = targetMs - Date.now();
      if (diff <= 0) {
        setCountdown({ days: 0, hours: 0, minutes: 0, seconds: 0, ready: true });
        return;
      }
      setCountdown({
        days: Math.floor(diff / (1000 * 60 * 60 * 24)),
        hours: Math.floor((diff / (1000 * 60 * 60)) % 24),
        minutes: Math.floor((diff / (1000 * 60)) % 60),
        seconds: Math.floor((diff / 1000) % 60),
        ready: false,
      });
    };

    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [isLive, enabled, releaseAtIso]);

  // Purposeful Anime.js v4 entrance choreography (no noisy endless loops)
  useEffect(() => {
    if (!rootRef.current) return;
    const root = rootRef.current;

    const scope = createScope({ root }).add(() => {
      const tl = createTimeline({
        defaults: { ease: "out(3)", duration: 640 },
      });

      const eyebrow = root.querySelector<HTMLElement>('[data-hub="eyebrow"]');
      const title = root.querySelector<HTMLElement>('[data-hub="title"]');
      const rulePath = root.querySelector<SVGGeometryElement>('[data-hub="rule"]');
      const lead = root.querySelectorAll<HTMLElement>('[data-hub="lead"]');
      const actions = root.querySelector<HTMLElement>('[data-hub="actions"]');
      const poster = root.querySelector<HTMLElement>('[data-hub="poster"]');
      const railPath = root.querySelector<SVGGeometryElement>('[data-hub="rail"]');
      const editions = root.querySelectorAll<HTMLElement>('[data-hub="edition"]');
      const ledger = root.querySelectorAll<HTMLElement>('[data-hub="ledger"]');

      if (eyebrow) {
        tl.add(eyebrow, { opacity: [0, 1], y: [14, 0], duration: 420 }, 40);
      }

      if (title) {
        tl.add(title, { opacity: [0, 1], y: [26, 0], duration: 560, ease: "out(4)" }, 110);
      }

      if (rulePath) {
        const [drawable] = svg.createDrawable(rulePath);
        tl.add(drawable, { draw: ["0 0", "0 1"], duration: 760, ease: "inOut(3)" }, 200);
      }

      if (lead.length > 0) {
        tl.add(lead, { opacity: [0, 1], y: [14, 0], delay: stagger(80), duration: 480 }, 240);
      }

      if (actions) {
        tl.add(actions, { opacity: [0, 1], y: [16, 0], duration: 460 }, 360);
      }

      if (poster) {
        tl.add(
          poster,
          {
            opacity: [0, 1],
            y: [28, 0],
            scale: [0.95, 1],
            duration: 700,
            ease: spring({ bounce: 0.26, duration: 720 }),
          },
          180
        );
      }

      if (railPath) {
        const [railDrawable] = svg.createDrawable(railPath);
        tl.add(railDrawable, { draw: ["0 0", "0 1"], duration: 900, ease: "out(3)" }, 380);
      }

      if (editions.length > 0) {
        tl.add(
          editions,
          { opacity: [0, 1], x: [-18, 0], delay: stagger(110), duration: 520 },
          440
        );
      }

      if (ledger.length > 0) {
        tl.add(
          ledger,
          { opacity: [0, 1], y: [16, 0], delay: stagger(75), duration: 480 },
          520
        );
      }

      // Count up real 2026 collective stats only when visible
      const counters = root.querySelectorAll<HTMLElement>("[data-count-to]");
      counters.forEach((el) => {
        const target = Number(el.dataset.countTo || "0");
        if (!Number.isFinite(target) || target <= 0) return;
        const obj = { val: 0 };
        animate(obj, {
          val: target,
          duration: 1200,
          delay: 420,
          ease: "out(4)",
          onUpdate: () => {
            el.textContent = Math.round(obj.val).toLocaleString("id-ID");
          },
        });
      });
    });

    return () => scope.revert();
  }, []);

  return (
    <main
      ref={rootRef}
      className="relative min-h-screen bg-[#090B11] text-[#F8FAFC] overflow-x-clip"
    >
      {/* Living Highway Perspective Canvas restricted to Hero Backdrop */}
      <div className="relative overflow-hidden border-b border-white/10">
        <RewindLivingBackdrop motif="highway" lightMode={false} paused={false} />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#090B11]/65 via-[#090B11]/45 to-[#090B11]"
        />

        <div className="relative z-10 max-w-6xl mx-auto px-5 sm:px-8 pt-28 pb-16 sm:pt-36 sm:pb-24">
          <div className="mb-8">
            <Link
              href={isLoggedIn ? "/dashboard" : "/"}
              className="inline-flex items-center gap-2 min-h-[44px] px-3 -ml-3 rounded-lg text-sm font-medium text-[#CBD5E1] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C56A]"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>{isLoggedIn ? "Kembali ke Dashboard" : "Kembali ke Beranda"}</span>
            </Link>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Left Editorial Intro */}
            <div className="lg:col-span-7 space-y-5">
              <p
                data-hub="eyebrow"
                className="text-xs font-bold uppercase tracking-[0.22em] text-[#F5C56A]"
              >
                Arsip Tahunan Nismara Transport
              </p>

              <div className="space-y-3">
                <h1
                  data-hub="title"
                  className="text-4xl sm:text-6xl font-black tracking-tight text-white leading-[1.03]"
                >
                  Nismara Rewind
                </h1>
                <svg
                  viewBox="0 0 280 12"
                  className="w-44 sm:w-56 h-3 overflow-visible"
                  aria-hidden="true"
                >
                  <path
                    data-hub="rule"
                    d="M 2 6 L 278 6"
                    fill="none"
                    stroke="#F5C56A"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                </svg>
              </div>

              <p
                data-hub="lead"
                className="text-base sm:text-lg text-[#CBD5E1] leading-relaxed max-w-xl"
              >
                Setiap akhir tahun, kami merangkum catatan perjalanan seluruh driver
                Nismara Transport di ETS2, ATS, dan Coaches. Semua angka diambil
                langsung dari riwayat pekerjaan yang selesai pada periode berjalan.
              </p>

              <p data-hub="lead" className="text-sm text-[#94A3B8] max-w-xl">
                {driverName
                  ? `Kamu masuk sebagai ${driverName}. Saat edisi terbuka, statistik pribadimu akan otomatis disiapkan.`
                  : "Masuk dengan akun driver Nismara untuk melihat rangkuman pribadimu di samping data kolektif VTC."}
              </p>

              <div
                data-hub="actions"
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2"
              >
                <Link
                  href="/rewind/2026"
                  className="inline-flex items-center justify-center gap-2.5 min-h-[48px] px-7 py-3 rounded-lg bg-[#F5C56A] hover:bg-[#F9D58B] text-[#090B11] font-bold text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#090B11]"
                >
                  <span>
                    {canOpen2026
                      ? "Buka Rewind 2026"
                      : "Lihat Hitung Mundur 2026"}
                  </span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>

                {!isLoggedIn && (
                  <Link
                    href="/login"
                    className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-lg border border-white/25 bg-white/5 hover:bg-white/10 text-white font-semibold text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C56A]"
                  >
                    <LogIn className="w-4 h-4" aria-hidden="true" />
                    <span>Masuk Akun Driver</span>
                  </Link>
                )}
              </div>
            </div>

            {/* Right Featured Edition Poster Card (2026: Miles of Memories) */}
            <div data-hub="poster" className="lg:col-span-5">
              <div className="rounded-2xl border border-[#F5C56A]/35 bg-[#121621] shadow-2xl overflow-hidden">
                {/* Cover image when live & available, otherwise clean typographic plate */}
                {canOpen2026 && stats2026?.coverPhotoUrl ? (
                  <div className="relative h-44 sm:h-48 w-full overflow-hidden border-b border-white/10">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={stats2026.coverPhotoUrl}
                      alt="Cuplikan galeri Nismara Rewind 2026"
                      className="w-full h-full object-cover"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-gradient-to-t from-[#121621] via-[#121621]/40 to-transparent"
                    />
                    <span className="absolute top-3.5 left-4 inline-flex items-center gap-1.5 rounded-md bg-[#090B11]/85 border border-[#F5C56A]/45 px-2.5 py-1 text-xs font-semibold text-[#F5C56A]">
                      {isOwnerPreview ? "Preview Owner" : "Edisi Perdana"}
                    </span>
                  </div>
                ) : (
                  <div className="px-6 pt-6 pb-4 border-b border-white/10 bg-[#161B29] flex items-center justify-between gap-3">
                    <span className="text-xs font-semibold uppercase tracking-[0.18em] text-[#F5C56A]">
                      Edisi 01 / 2026
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-white/20 bg-[#090B11]/70 px-2.5 py-1 text-xs font-medium text-[#CBD5E1]">
                      <Lock className="w-3.5 h-3.5 text-[#F5C56A]" aria-hidden="true" />
                      <span>{enabled ? "Segera Dibuka" : "Ditutup"}</span>
                    </span>
                  </div>
                )}

                <div className="p-6 space-y-5">
                  <div className="space-y-1.5">
                    <p className="text-xs font-mono text-[#94A3B8]">
                      1 Jan - 19 Des 2026 (23:59 WIB)
                    </p>
                    <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                      Miles of Memories
                    </h2>
                    <p className="text-sm text-[#CBD5E1] leading-relaxed">
                      Rangkuman tahun pertama website Nismara Transport untuk
                      seluruh keluarga driver.
                    </p>
                  </div>

                  {/* Live Real Numbers OR Countdown (never leaks numbers before release!) */}
                  {canOpen2026 && stats2026 ? (
                    <div className="grid grid-cols-3 gap-3 pt-1">
                      <div className="rounded-lg border border-white/10 bg-[#090B11]/70 p-3">
                        <p
                          data-count-to={Math.round(stats2026.totalKm)}
                          className="text-lg sm:text-xl font-black font-mono tabular-nums text-[#F5C56A]"
                        >
                          {Math.round(stats2026.totalKm).toLocaleString("id-ID")}
                        </p>
                        <p className="text-xs text-[#94A3B8] mt-0.5">Total km</p>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-[#090B11]/70 p-3">
                        <p
                          data-count-to={stats2026.totalJobs}
                          className="text-lg sm:text-xl font-black font-mono tabular-nums text-white"
                        >
                          {stats2026.totalJobs.toLocaleString("id-ID")}
                        </p>
                        <p className="text-xs text-[#94A3B8] mt-0.5">Pekerjaan</p>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-[#090B11]/70 p-3">
                        <p
                          data-count-to={stats2026.activeDrivers2026}
                          className="text-lg sm:text-xl font-black font-mono tabular-nums text-white"
                        >
                          {stats2026.activeDrivers2026.toLocaleString("id-ID")}
                        </p>
                        <p className="text-xs text-[#94A3B8] mt-0.5">Driver aktif</p>
                      </div>
                    </div>
                  ) : enabled ? (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-4 gap-2">
                        {[
                          { label: "Hari", val: countdown.days },
                          { label: "Jam", val: countdown.hours },
                          { label: "Menit", val: countdown.minutes },
                          { label: "Detik", val: countdown.seconds },
                        ].map((unit) => (
                          <div
                            key={unit.label}
                            className="rounded-lg border border-white/10 bg-[#090B11]/75 py-2.5 px-1 text-center"
                          >
                            <p className="text-xl font-black font-mono tabular-nums text-[#F5C56A]">
                              {String(unit.val).padStart(2, "0")}
                            </p>
                            <p className="text-[11px] text-[#94A3B8] mt-0.5">
                              {unit.label}
                            </p>
                          </div>
                        ))}
                      </div>
                      <p className="text-xs text-[#94A3B8] flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-[#F5C56A] shrink-0" aria-hidden="true" />
                        <span>Dibuka pada {releaseLabel}</span>
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-[#94A3B8] rounded-lg border border-white/10 bg-[#090B11]/60 p-3">
                      Edisi 2026 sedang ditutup sementara oleh manajemen.
                    </p>
                  )}

                  <Link
                    href="/rewind/2026"
                    className="w-full inline-flex items-center justify-between min-h-[44px] px-4 py-2.5 rounded-lg border border-[#F5C56A]/45 bg-[#F5C56A]/10 hover:bg-[#F5C56A]/20 text-[#F5C56A] text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C56A]"
                  >
                    <span>
                      {canOpen2026
                        ? "Masuk ke Miles of Memories 2026"
                        : "Buka halaman hitung mundur"}
                    </span>
                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Section 2: Archive Timeline Rail */}
      <section className="max-w-6xl mx-auto px-5 sm:px-8 py-14 sm:py-20 border-b border-white/10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#F5C56A]">
              Daftar Edisi
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Arsip dari tahun ke tahun
            </h2>
          </div>
          <p className="text-sm text-[#94A3B8] max-w-md">
            Setiap akhir Desember, edisi baru akan ditambahkan di daftar ini agar
            driver bisa menengok kembali catatan tahun-tahun sebelumnya.
          </p>
        </div>

        <div className="relative pl-7 sm:pl-10 space-y-5">
          {/* Vertical SVG Route Rail drawn by Anime.js */}
          <svg
            viewBox="0 0 12 220"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="pointer-events-none absolute left-1.5 sm:left-2.5 top-3 bottom-3 w-3 h-[calc(100%-1.5rem)]"
          >
            <path
              data-hub="rail"
              d="M 6 0 L 6 220"
              fill="none"
              stroke="#F5C56A"
              strokeOpacity="0.45"
              strokeWidth="2"
              strokeDasharray="4 6"
            />
          </svg>

          {/* Edition 2026 Row */}
          <div
            data-hub="edition"
            className="relative rounded-xl border border-[#F5C56A]/35 bg-[#121621] p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5"
          >
            <span
              aria-hidden="true"
              className="absolute -left-[29px] sm:-left-[37px] top-7 w-3.5 h-3.5 rounded-full bg-[#F5C56A] ring-4 ring-[#090B11]"
            />

            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono text-sm font-bold text-[#F5C56A]">
                  2026
                </span>
                <span className="text-xs rounded-md border border-white/15 bg-[#090B11]/70 px-2 py-0.5 text-[#CBD5E1]">
                  {isLive
                    ? "Terbuka untuk publik"
                    : isOwnerPreview
                      ? "Preview Owner"
                      : enabled
                        ? `Rilis ${releaseLabel}`
                        : "Belum dibuka"}
                </span>
              </div>
              <h3 className="text-xl font-bold text-white">
                Miles of Memories
              </h3>
              <p className="text-sm text-[#CBD5E1] max-w-2xl leading-relaxed">
                Edisi pertama Nismara Rewind yang merangkum catatan rute, rekor
                Hardcore, dan aktivitas komunitas sejak 1 Januari hingga 19 Desember
                2026 pukul 23:59 WIB.
              </p>
            </div>

            <div className="shrink-0">
              <Link
                href="/rewind/2026"
                className="w-full md:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-[#F5C56A] hover:bg-[#F9D58B] text-[#090B11] text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <span>{canOpen2026 ? "Buka Edisi 2026" : "Lihat Jadwal"}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          {/* Edition 2027 Honest Placeholder Row */}
          <div
            data-hub="edition"
            className="relative rounded-xl border border-white/10 bg-[#0E121B] p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4"
          >
            <span
              aria-hidden="true"
              className="absolute -left-[28px] sm:-left-[36px] top-7 w-3 h-3 rounded-full border-2 border-[#64748B] bg-[#090B11]"
            />

            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-sm font-bold text-[#94A3B8]">
                  2027
                </span>
                <span className="text-xs rounded-md border border-white/10 px-2 py-0.5 text-[#94A3B8]">
                  Akan datang
                </span>
              </div>
              <h3 className="text-lg font-semibold text-[#CBD5E1]">
                Nismara Rewind 2027
              </h3>
              <p className="text-sm text-[#94A3B8]">
                Pencatatan baru dimulai lagi tahun depan dan dijadwalkan hadir pada
                Desember 2027.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Editorial Ledger of What Gets Recorded (4 Real Items, 2x2 List) */}
      <section className="max-w-6xl mx-auto px-5 sm:px-8 py-14 sm:py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12">
          <div className="lg:col-span-4 space-y-3">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#F5C56A]">
              Isi Rangkuman
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Yang dicatat selama satu tahun
            </h2>
            <p className="text-sm text-[#94A3B8] leading-relaxed">
              Pekerjaan yang selesai setelah 19 Desember pukul 23:59 WIB tidak masuk
              ke hitungan edisi 2026 supaya rangkuman akhir tahun bisa langsung dibuka
              sebelum pergantian tahun.
            </p>
          </div>

          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-8">
            {RECORDED_HIGHLIGHTS.map((item) => (
              <div
                key={item.num}
                data-hub="ledger"
                className="border-t border-white/15 pt-4 space-y-2"
              >
                <span className="font-mono text-xs font-bold text-[#F5C56A]">
                  {item.num}
                </span>
                <h3 className="text-base font-semibold text-white">
                  {item.title}
                </h3>
                <p className="text-sm text-[#CBD5E1] leading-relaxed">
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
