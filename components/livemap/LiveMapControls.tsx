"use client";

import { useState } from "react";
import {
  Building2,
  Bus,
  Car,
  ChevronDown,
  Compass,
  Globe,
  MapPin,
  RotateCcw,
  SlidersHorizontal,
  Truck,
  Users,
} from "lucide-react";
import type { LiveMapDefinition } from "@/lib/liveMapCatalog";
import type { CategoryFilter, ServerFilter } from "./types";

interface LiveMapControlsProps {
  maps: LiveMapDefinition[];
  activeMap: LiveMapDefinition;
  mapDriverCounts: Record<string, number>;
  serverFilter: ServerFilter;
  categoryFilter: CategoryFilter;
  showCities: boolean;
  drawerOpen: boolean;
  totalVisibleDrivers: number;
  onSelectMap: (mapId: string) => void;
  onServerFilterChange: (filter: ServerFilter) => void;
  onCategoryFilterChange: (filter: CategoryFilter) => void;
  onToggleCities: () => void;
  onResetView: () => void;
  onFlyToHq?: () => void;
  hasHq?: boolean;
  onToggleDrawer: () => void;
}

const SERVER_FILTER_OPTIONS: { id: ServerFilter; label: string; dot?: string }[] = [
  { id: "all", label: "Semua" },
  { id: "truckersmp", label: "TruckersMP", dot: "bg-orange-400" },
  { id: "haulmp", label: "HaulMP", dot: "bg-cyan-400" },
  { id: "convoy", label: "Convoy", dot: "bg-violet-400" },
  { id: "singleplayer", label: "Singleplayer", dot: "bg-emerald-400" },
];

export default function LiveMapControls({
  maps,
  activeMap,
  mapDriverCounts,
  serverFilter,
  categoryFilter,
  showCities,
  drawerOpen,
  totalVisibleDrivers,
  onSelectMap,
  onServerFilterChange,
  onCategoryFilterChange,
  onToggleCities,
  onResetView,
  onFlyToHq,
  hasHq,
  onToggleDrawer,
}: LiveMapControlsProps) {
  const [filterOpen, setFilterOpen] = useState(false);

  const isAts = activeMap.id === "ats" || activeMap.gameId === "2";
  const categoryOptions: {
    id: CategoryFilter;
    label: string;
    icon: typeof Globe;
  }[] = isAts
    ? [
        { id: "all", label: "Semua", icon: Globe },
        { id: "truck", label: "Truck", icon: Truck },
        { id: "car", label: "Road Trip", icon: Car },
      ]
    : [
        { id: "all", label: "Semua", icon: Globe },
        { id: "truck", label: "Truck", icon: Truck },
        { id: "coach", label: "Coach", icon: Bus },
      ];

  const activeFilterCount =
    (serverFilter !== "all" ? 1 : 0) + (categoryFilter !== "all" ? 1 : 0);

  return (
    <div className="pointer-events-none absolute top-3 left-3 right-3 z-[450] flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
      {/* Left Cluster: Compact Map Switcher + Collapsible Filter */}
      <div className="pointer-events-auto flex flex-col gap-2 max-w-full">
        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-white/10 bg-zinc-950/85 p-1.5 backdrop-blur-xl shadow-2xl w-fit">
          <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 text-xs font-black uppercase tracking-wider text-zinc-400">
            <Compass className="h-3.5 w-3.5 text-sky-400" />
            <span>Live Map</span>
          </div>
          <div className="hidden md:block h-5 w-px bg-white/10" />

          {maps.map((m) => {
            const isActive = m.id === activeMap.id;
            const count = mapDriverCounts[m.id] || 0;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMap(m.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                  isActive
                    ? "bg-primary text-primary-foreground shadow-lg shadow-primary/25"
                    : "text-zinc-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <span>{m.shortName}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-black leading-none ${
                    isActive
                      ? "bg-black/25 text-white"
                      : count > 0
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-white/10 text-zinc-400"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}

          <div className="h-5 w-px bg-white/10" />

          <button
            type="button"
            onClick={() => setFilterOpen((v) => !v)}
            aria-expanded={filterOpen}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
              filterOpen || activeFilterCount > 0
                ? "bg-white/15 text-white"
                : "text-zinc-300 hover:bg-white/10 hover:text-white"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
            <span>Filter</span>
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-sky-500/25 px-1.5 py-0.5 text-[10px] font-black leading-none text-sky-300">
                {activeFilterCount}
              </span>
            )}
            <ChevronDown
              className={`h-3.5 w-3.5 text-zinc-400 transition-transform duration-200 ${
                filterOpen ? "rotate-180" : ""
              }`}
            />
          </button>
        </div>

        {/* Collapsible Filter Panel */}
        {filterOpen && (
          <div className="w-fit max-w-[calc(100vw-1.5rem)] rounded-2xl border border-white/12 bg-zinc-950/92 p-3 backdrop-blur-xl shadow-2xl space-y-3">
            <div>
              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                Server
              </p>
              <div className="flex flex-wrap items-center gap-1">
                {SERVER_FILTER_OPTIONS.map((opt) => {
                  const active = serverFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onServerFilterChange(opt.id)}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-all cursor-pointer ${
                        active
                          ? "bg-white/15 text-white shadow-xs"
                          : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
                      }`}
                    >
                      {opt.dot && <span className={`h-1.5 w-1.5 rounded-full ${opt.dot}`} />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3 border-t border-white/8 pt-2.5">
              <div>
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  Divisi
                </p>
                <div className="flex flex-wrap items-center gap-1">
                  {categoryOptions.map((cat) => {
                    const Icon = cat.icon;
                    const active = categoryFilter === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => onCategoryFilterChange(cat.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-all cursor-pointer ${
                          active
                            ? "bg-white/15 text-white shadow-xs"
                            : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
                        }`}
                      >
                        <Icon className="h-3 w-3" />
                        <span>{cat.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onServerFilterChange("all");
                    onCategoryFilterChange("all");
                  }}
                  className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-zinc-400 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                >
                  Reset filter
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Right Cluster: Map Utilities + Driver List Drawer Button */}
      <div className="pointer-events-auto flex items-center gap-2 self-end sm:self-start">
        {hasHq && onFlyToHq && (
          <button
            type="button"
            onClick={onFlyToHq}
            title="Lokasi Nismara HQ"
            className="inline-flex items-center gap-1.5 rounded-xl border border-violet-400/45 bg-zinc-950/85 px-3 py-2 text-xs font-bold text-violet-300 backdrop-blur-xl shadow-lg hover:bg-violet-500/20 hover:text-white transition-all cursor-pointer"
          >
            <Building2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">HQ</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleCities}
          title="Tampilkan atau sembunyikan nama kota"
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold backdrop-blur-xl shadow-lg transition-all cursor-pointer ${
            showCities
              ? "border-sky-400/40 bg-zinc-950/85 text-sky-300"
              : "border-white/10 bg-zinc-950/80 text-zinc-400 hover:text-white"
          }`}
        >
          <MapPin className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Kota</span>
        </button>

        <button
          type="button"
          onClick={onResetView}
          title="Reset tampilan peta"
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-zinc-950/80 px-3 py-2 text-xs font-bold text-zinc-300 backdrop-blur-xl shadow-lg hover:bg-zinc-900 hover:text-white transition-all cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Reset</span>
        </button>

        <button
          type="button"
          onClick={onToggleDrawer}
          className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold backdrop-blur-xl shadow-lg transition-all cursor-pointer ${
            drawerOpen
              ? "border-primary/50 bg-primary/20 text-white"
              : "border-white/10 bg-zinc-950/85 text-zinc-200 hover:bg-zinc-900"
          }`}
        >
          <Users className="h-3.5 w-3.5 text-emerald-400" />
          <span>Driver</span>
          <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-black text-emerald-300">
            {totalVisibleDrivers}
          </span>
        </button>
      </div>
    </div>
  );
}
