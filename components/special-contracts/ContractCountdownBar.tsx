"use client";

import React, { useEffect, useState } from "react";
import { Calendar, Clock, CheckCircle2, Timer } from "lucide-react";

interface Props {
  startIso: string | null;
  endIso: string | null;
  status: "active" | "scheduled" | "archive";
  startLabel: string;
  endLabel: string;
}

function formatRemaining(diffMs: number): string {
  if (diffMs <= 0) return "Waktu habis";
  const totalMinutes = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) return `${days} hari ${hours} jam ${minutes} mnt`;
  if (hours > 0) return `${hours} jam ${minutes} mnt`;
  const seconds = Math.floor((diffMs % 60000) / 1000);
  return `${minutes} mnt ${seconds} dtk`;
}

export default function ContractCountdownBar({
  startIso,
  endIso,
  status,
  startLabel,
  endLabel,
}: Props) {
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    setNowMs(Date.now());
    if (status === "archive") return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [status]);

  const startMs = startIso ? new Date(startIso).getTime() : NaN;
  const endMs = endIso ? new Date(endIso).getTime() : NaN;
  const hasStart = !Number.isNaN(startMs);
  const hasEnd = !Number.isNaN(endMs);

  let statusHeading = "Periode Kontrak";
  let countdownText = "-";
  let progressPct: number | null = null;

  if (status === "archive") {
    statusHeading = "Status Periode";
    countdownText = "Kontrak telah berakhir";
    progressPct = 100;
  } else if (status === "scheduled") {
    statusHeading = "Mulai Dalam";
    if (nowMs !== null && hasStart) {
      const diff = startMs - nowMs;
      countdownText = diff > 0 ? formatRemaining(diff) : "Segera aktif";
    } else {
      countdownText = "Menghitung...";
    }
    progressPct = 0;
  } else {
    statusHeading = "Sisa Waktu";
    if (!hasEnd) {
      countdownText = "Hingga ditutup manajemen";
    } else if (nowMs !== null) {
      const diff = endMs - nowMs;
      countdownText = diff > 0 ? formatRemaining(diff) : "Segera ditutup";
      if (hasStart && endMs > startMs) {
        const elapsed = Math.max(0, Math.min(endMs - startMs, nowMs - startMs));
        progressPct = Math.round((elapsed / (endMs - startMs)) * 100);
      }
    } else {
      countdownText = "Menghitung...";
    }
  }

  return (
    <section
      aria-label="Jadwal dan periode Special Contract"
      className="rounded-2xl border border-border bg-card p-5 sm:p-6 space-y-4"
    >
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-muted border border-border flex items-center justify-center shrink-0">
            <Calendar className="w-4 h-4 text-primary" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">
              Waktu Mulai
            </p>
            <p className="text-sm font-semibold text-foreground mt-0.5 tabular-nums">
              {startLabel}
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3 sm:border-l sm:border-border sm:pl-4">
          <div className="w-10 h-10 rounded-xl bg-muted border border-border flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4 text-primary" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">
              {status === "archive" ? "Berakhir Pada" : "Batas Waktu"}
            </p>
            <p className="text-sm font-semibold text-foreground mt-0.5 tabular-nums">
              {endLabel}
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3 sm:border-l sm:border-border sm:pl-4">
          <div
            className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
              status === "active"
                ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-600 dark:text-emerald-400"
                : status === "scheduled"
                  ? "bg-amber-500/15 border-amber-500/35 text-amber-600 dark:text-amber-400"
                  : "bg-muted border-border text-muted-foreground"
            }`}
          >
            {status === "archive" ? (
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Timer className="w-4 h-4" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">
              {statusHeading}
            </p>
            <p
              className={`text-sm font-bold mt-0.5 tabular-nums ${
                status === "active"
                  ? "text-emerald-600 dark:text-emerald-400"
                  : status === "scheduled"
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-foreground"
              }`}
            >
              {countdownText}
            </p>
          </div>
        </div>
      </div>

      {progressPct !== null && (
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {status === "archive"
                ? "Periode kontrak selesai"
                : status === "scheduled"
                  ? "Menunggu waktu pembukaan"
                  : "Progres waktu berjalan"}
            </span>
            <span className="font-mono tabular-nums font-medium text-foreground">
              {progressPct}%
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                status === "active"
                  ? "bg-emerald-500"
                  : status === "scheduled"
                    ? "bg-amber-500"
                    : "bg-muted-foreground/60"
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}
    </section>
  );
}
