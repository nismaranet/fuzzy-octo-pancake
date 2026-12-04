"use client";

import dynamic from "next/dynamic";
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertCircle, Map as MapIcon, MapPinOff } from "lucide-react";
import IncidentLogs from "@/components/IncidentLogs";
import type { RouteTuple } from "@/lib/jobRouteLoader";
import type { JobRouteIncident } from "@/components/JobRouteMap";

const JobRouteMap = dynamic(() => import("@/components/JobRouteMap"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[360px] sm:h-[430px] rounded-3xl border border-slate-200 dark:border-white/10 bg-slate-900/80 animate-pulse flex items-center justify-center text-xs text-slate-400">
      Menyiapkan peta rute perjalanan...
    </div>
  ),
});

export interface JobRouteAndIncidentsProps {
  gameId: string;
  isCoach?: boolean;
  sourceCity?: string;
  destinationCity?: string;
  routePoints: RouteTuple[];
  routeExpired?: boolean;
  routeSource?: "r2" | "legacy" | "none";
  events: JobRouteIncident[];
  /** Server-rendered sections displayed between the Route Map and Incident Logs */
  children?: ReactNode;
}

export default function JobRouteAndIncidents({
  gameId,
  isCoach = false,
  sourceCity,
  destinationCity,
  routePoints,
  routeExpired = false,
  routeSource = "none",
  events,
  children,
}: JobRouteAndIncidentsProps) {
  const mapCardRef = useRef<HTMLDivElement | null>(null);
  const [showIncidents, setShowIncidents] = useState(true);
  const [focusedIncidentSignal, setFocusedIncidentSignal] = useState<{
    index: number;
    nonce: number;
  } | null>(null);

  const hasMappedIncidents = useMemo(() => {
    return (events || []).some((ev) => {
      const x = Number(ev?.x);
      const z = Number(ev?.z);
      return Number.isFinite(x) && Number.isFinite(z) && (x !== 0 || z !== 0);
    });
  }, [events]);

  const canRenderMap = routePoints.length > 0 || hasMappedIncidents;

  const handleLocateIncident = useCallback(
    (_incident: JobRouteIncident, sortedIndex: number) => {
      if (!canRenderMap) return;
      setShowIncidents(true);
      mapCardRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      setFocusedIncidentSignal({
        index: sortedIndex,
        nonce: Date.now(),
      });
    },
    [canRenderMap],
  );

  return (
    <div className="lg:col-span-2 space-y-8">
      {/* --- ROUTE REPLAY & INCIDENT MAP --- */}
      {canRenderMap ? (
        <div
          ref={mapCardRef}
          className="glass-panel p-6 sm:p-8 rounded-[2.5rem] border-slate-200 dark:border-white/5 bg-card"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
            <div>
              <h3 className="text-lg font-bold text-foreground flex items-center gap-3">
                <MapIcon className="text-emerald-500 dark:text-emerald-400 w-5 h-5" />
                Peta Rute Perjalanan
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Visualisasi jejak perjalanan berdasarkan kecepatan serta titik
                insiden di sepanjang rute
              </p>
            </div>
          </div>

          <JobRouteMap
            gameId={gameId}
            isCoach={isCoach}
            sourceCity={sourceCity}
            destinationCity={destinationCity}
            points={routePoints}
            incidents={events}
            focusedIncidentSignal={focusedIncidentSignal}
            routeExpired={routeExpired}
            routeSource={routeSource}
            showIncidents={showIncidents}
            onToggleIncidents={() => setShowIncidents((v) => !v)}
          />
        </div>
      ) : routeExpired ? (
        <div className="glass-panel p-6 rounded-[2rem] border-amber-500/20 bg-card flex items-center gap-4">
          <div className="p-3 rounded-2xl bg-amber-500/10 text-amber-500 shrink-0">
            <MapPinOff className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">
              Arsip Rute Tidak Tersedia
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Data koordinat jalur perjalanan untuk job ini telah dihapus atau
              tidak lagi tersedia di server penyimpanan rute (404).
            </p>
          </div>
        </div>
      ) : null}

      {/* --- SERVER-RENDERED MIDDLE SECTIONS (COACH STOPS, FINANCIALS, PENALTIES) --- */}
      {children}

      {/* --- INCIDENT LOGS (LINKED TO MAP) --- */}
      <div className="glass-panel p-8 rounded-[2.5rem] border-slate-200 dark:border-white/5 bg-card">
        <h3 className="text-xl font-bold text-foreground mb-8 flex items-center gap-3">
          <AlertCircle className="text-red-500 dark:text-red-400 w-5 h-5" />{" "}
          Catatan Insiden
        </h3>
        <IncidentLogs
          events={events}
          onLocateIncident={canRenderMap ? handleLocateIncident : undefined}
        />
      </div>
    </div>
  );
}
