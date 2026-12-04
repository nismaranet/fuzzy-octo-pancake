"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  AlertTriangle,
  Crosshair,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Route as RouteIcon,
} from "lucide-react";
import {
  LIVE_MAP_CATALOG,
  getTileInfoUrl,
  getTileLayerTemplate,
  type TileMapInfo,
} from "@/lib/liveMapCatalog";
import {
  getExtraSharpZoom,
  getTileMapBounds,
  parseTileMapInfo,
  scsToLatLng,
} from "@/lib/scsMapProjection";
import type { RouteTuple } from "@/lib/jobRouteLoader";

const TRANSPARENT_TILE_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

// Straight-line jump > 4,000 SCS units (~4 km without intermediate breadcrumbs)
// indicates a ferry / Eurotunnel / train transit segment.
const TRANSIT_JUMP_SQ = 4000 * 4000;

export interface JobRouteIncident {
  event_type?: string;
  created_at?: string | Date;
  updated_at?: string | Date;
  x?: number;
  z?: number;
  attributes?: {
    offence?: string;
    amount?: number;
    damage?: {
      totalDamageDifference?: number;
      chassisDamage?: number;
      trailersDamage?: number;
      cargoDamage?: number;
    };
  };
}

export interface JobRouteMapProps {
  gameId: string;
  isCoach?: boolean;
  sourceCity?: string;
  destinationCity?: string;
  points: RouteTuple[];
  incidents?: JobRouteIncident[];
  focusedIncidentSignal?: { index: number; nonce: number } | null;
  routeExpired?: boolean;
  routeSource?: "r2" | "legacy" | "none";
  showIncidents?: boolean;
  onToggleIncidents?: () => void;
}

type SpeedBucket = "real" | "race" | "invalid" | "transit";

const BUCKET_STYLE: Record<
  SpeedBucket,
  { color: string; weight: number; dashArray?: string; opacity: number }
> = {
  real: { color: "#10b981", weight: 3.6, opacity: 0.95 },
  race: { color: "#f59e0b", weight: 3.8, opacity: 0.96 },
  invalid: { color: "#f43f5e", weight: 4.2, opacity: 0.98 },
  transit: { color: "#38bdf8", weight: 2.5, dashArray: "6, 8", opacity: 0.85 },
};

function escapeHtml(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatWibShort(dateInput: string | Date | undefined): string {
  if (!dateInput) return "-";
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatOffence(text: string | undefined): string {
  if (!text) return "Traffic Fine";
  return text.replace(/_/g, " ").toUpperCase();
}

function classifySpeed(
  spd: number,
  realLimit: number,
  invalidLimit: number,
): Exclude<SpeedBucket, "transit"> {
  if (spd > invalidLimit) return "invalid";
  if (spd > realLimit) return "race";
  return "real";
}

function buildEndpointIcon(kind: "start" | "finish", label: string): L.DivIcon {
  const isStart = kind === "start";
  const accent = isStart ? "#10b981" : "#a855f7";
  const badge = isStart ? "START" : "FINISH";
  const safeLabel = escapeHtml(label || (isStart ? "Origin" : "Destination"));

  return L.divIcon({
    className: "nismara-route-endpoint-icon",
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    html: `
      <div style="position:relative;display:flex;flex-direction:column;align-items:center;pointer-events:auto;">
        <div style="
          width:24px;height:24px;border-radius:9999px;
          background:#090d16;border:3px solid ${accent};
          box-shadow:0 0 0 4px ${accent}33, 0 4px 12px rgba(0,0,0,0.55);
          display:flex;align-items:center;justify-content:center;
        ">
          <div style="width:8px;height:8px;border-radius:9999px;background:${accent};"></div>
        </div>
        <div style="
          margin-top:4px;padding:2px 8px;border-radius:9999px;
          background:rgba(9,13,22,0.92);border:1px solid ${accent}88;
          color:#f8fafc;font-size:10px;font-weight:800;white-space:nowrap;
          box-shadow:0 4px 10px rgba(0,0,0,0.45);
          display:flex;align-items:center;gap:5px;
        ">
          <span style="color:${accent};font-size:9px;letter-spacing:0.06em;">${badge}</span>
          <span>${safeLabel}</span>
        </div>
      </div>
    `,
  });
}

function buildIncidentIcon(isFined: boolean, index: number): L.DivIcon {
  const color = isFined ? "#f97316" : "#ef4444";
  const svg = isFined
    ? `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>`
    : `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`;

  return L.divIcon({
    className: "nismara-route-incident-icon",
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    html: `
      <div title="Insiden #${index + 1}" style="
        width:24px;height:24px;border-radius:9999px;
        background:#0f172a;border:2px solid ${color};color:${color};
        display:flex;align-items:center;justify-content:center;
        box-shadow:0 0 0 3px ${color}33, 0 4px 10px rgba(0,0,0,0.55);
        cursor:pointer;
      ">
        ${svg}
      </div>
    `,
  });
}

function buildIncidentPopupHtml(ev: JobRouteIncident, idx: number): string {
  const isFined = ev.event_type === "fined";
  const timeText = escapeHtml(formatWibShort(ev.created_at || ev.updated_at));
  const coordText =
    Number.isFinite(Number(ev.x)) && Number.isFinite(Number(ev.z))
      ? `${Math.round(Number(ev.x))}, ${Math.round(Number(ev.z))}`
      : "-";

  if (isFined) {
    const offence = escapeHtml(formatOffence(ev.attributes?.offence));
    const amount = Number(ev.attributes?.amount || 0);
    return `
      <div style="min-width:190px;font-family:system-ui,-apple-system,sans-serif;color:#f8fafc;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
          <span style="font-size:10px;font-weight:800;letter-spacing:0.06em;color:#fb923c;text-transform:uppercase;">Tilang #${idx + 1}</span>
          <span style="font-size:11px;font-weight:900;color:#fb923c;">-${amount.toLocaleString()}€</span>
        </div>
        <div style="font-size:12px;font-weight:800;margin-bottom:6px;">${offence}</div>
        <div style="font-size:10px;color:#94a3b8;border-top:1px solid rgba(255,255,255,0.08);padding-top:5px;">
          ${timeText} WIB • (${coordText})
        </div>
      </div>
    `;
  }

  const dmg = ev.attributes?.damage;
  const totalDmg = Number(dmg?.totalDamageDifference || 0);
  const chassis = Number(dmg?.chassisDamage || 0);
  const trailer = Number(dmg?.trailersDamage || 0);
  const cargo = Number(dmg?.cargoDamage || 0);

  return `
    <div style="min-width:200px;font-family:system-ui,-apple-system,sans-serif;color:#f8fafc;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
        <span style="font-size:10px;font-weight:800;letter-spacing:0.06em;color:#f87171;text-transform:uppercase;">Tabrakan #${idx + 1}</span>
        <span style="font-size:11px;font-weight:900;color:#f87171;">+${totalDmg}% Dmg</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:6px;background:rgba(255,255,255,0.04);padding:6px;border-radius:8px;text-align:center;">
        <div>
          <div style="font-size:9px;color:#94a3b8;text-transform:uppercase;">Chassis</div>
          <div style="font-size:11px;font-weight:800;color:${chassis > 0 ? "#f87171" : "#cbd5e1"};">${chassis}%</div>
        </div>
        <div>
          <div style="font-size:9px;color:#94a3b8;text-transform:uppercase;">Trailer</div>
          <div style="font-size:11px;font-weight:800;color:${trailer > 0 ? "#f87171" : "#cbd5e1"};">${trailer}%</div>
        </div>
        <div>
          <div style="font-size:9px;color:#94a3b8;text-transform:uppercase;">Cargo</div>
          <div style="font-size:11px;font-weight:800;color:${cargo > 0 ? "#f87171" : "#cbd5e1"};">${cargo}%</div>
        </div>
      </div>
      <div style="font-size:10px;color:#94a3b8;border-top:1px solid rgba(255,255,255,0.08);padding-top:5px;">
        ${timeText} WIB • (${coordText})
      </div>
    </div>
  `;
}

export default function JobRouteMap({
  gameId,
  isCoach = false,
  sourceCity,
  destinationCity,
  points,
  incidents = [],
  focusedIncidentSignal,
  routeExpired = false,
  routeSource = "none",
  showIncidents: controlledShowIncidents,
  onToggleIncidents,
}: JobRouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const incidentLayerRef = useRef<L.LayerGroup | null>(null);
  const incidentMarkersRef = useRef<Map<number, L.Marker>>(new Map());
  const routeBoundsRef = useRef<L.LatLngBounds | null>(null);

  const [internalShowIncidents, setInternalShowIncidents] = useState(true);
  const showIncidents = controlledShowIncidents ?? internalShowIncidents;
  const handleToggleIncidents =
    onToggleIncidents ?? (() => setInternalShowIncidents((v) => !v));
  const [isExpanded, setIsExpanded] = useState(false);
  const [tileMode, setTileMode] = useState<"loading" | "r2-tiles" | "grid">(
    "loading",
  );

  const isAts = String(gameId) === "2";
  const realLimit = isCoach ? 110 : isAts ? 130 : 100;
  const invalidLimit = 180;

  const mapDef = useMemo(() => {
    const targetId = isAts ? "ats" : "ets2";
    return (
      LIVE_MAP_CATALOG.find((m) => m.id === targetId) || LIVE_MAP_CATALOG[0]
    );
  }, [isAts]);

  // Keep incident sorting identical to IncidentLogs.tsx so indices match 1:1
  const sortedIncidents = useMemo(() => {
    if (!Array.isArray(incidents) || incidents.length === 0) return [];
    return [...incidents].sort((a, b) => {
      const timeA = new Date(a.created_at || a.updated_at || 0).getTime();
      const timeB = new Date(b.created_at || b.updated_at || 0).getTime();
      return timeA - timeB;
    });
  }, [incidents]);

  const mappedIncidents = useMemo(() => {
    return sortedIncidents
      .map((ev, index) => ({ ev, index }))
      .filter(({ ev }) => {
        const x = Number(ev.x);
        const z = Number(ev.z);
        return Number.isFinite(x) && Number.isFinite(z) && (x !== 0 || z !== 0);
      });
  }, [sortedIncidents]);

  const speedSummary = useMemo(() => {
    let realCount = 0;
    let raceCount = 0;
    let invalidCount = 0;
    let maxSpd = 0;
    for (let i = 0; i < points.length; i++) {
      const spd = points[i][2];
      if (spd > maxSpd) maxSpd = spd;
      const bucket = classifySpeed(spd, realLimit, invalidLimit);
      if (bucket === "real") realCount++;
      else if (bucket === "race") raceCount++;
      else invalidCount++;
    }
    const total = points.length || 1;
    return {
      realPct: Math.round((realCount / total) * 100),
      raceCount,
      invalidCount,
      maxSpd,
    };
  }, [points, realLimit]);

  useEffect(() => {
    if (!containerRef.current) return;

    let cancelled = false;
    setTileMode("loading");

    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }
    incidentMarkersRef.current.clear();
    routeBoundsRef.current = null;

    const init = async () => {
      let resolvedInfo: TileMapInfo = mapDef.defaultTileInfo;
      let resolvedExt: "webp" | "png" = mapDef.tileExtension;
      let hasR2Tiles = false;

      try {
        const res = await fetch(getTileInfoUrl(mapDef), {
          method: "GET",
          cache: "force-cache",
          signal: AbortSignal.timeout(3500),
        });
        if (res.ok) {
          const rawJson = (await res.json()) as Record<string, unknown>;
          const parsed = parseTileMapInfo(rawJson);
          if (parsed) {
            resolvedInfo = parsed;
            if (
              rawJson.tileExtension === "png" ||
              rawJson.tileExtension === "webp"
            ) {
              resolvedExt = rawJson.tileExtension;
            }
            hasR2Tiles = true;
          }
        }
      } catch {
        // Fallback cleanly to subtle coordinate grid
      }

      if (cancelled || !containerRef.current) return;

      const worldBounds = getTileMapBounds(resolvedInfo);
      const extraSharpZoom = getExtraSharpZoom(resolvedInfo);
      const effectiveMaxZoom = resolvedInfo.maxZoom + extraSharpZoom;
      const defaultCenter = scsToLatLng(
        mapDef.defaultCenter[0],
        mapDef.defaultCenter[1],
        resolvedInfo,
      );

      const map = L.map(containerRef.current, {
        crs: L.CRS.Simple,
        center: defaultCenter,
        zoom: Math.max(
          resolvedInfo.minZoom,
          Math.min(effectiveMaxZoom, mapDef.defaultZoom),
        ),
        minZoom: resolvedInfo.minZoom,
        maxZoom: effectiveMaxZoom,
        zoomSnap: 0.25,
        zoomDelta: 0.5,
        zoomControl: false,
        attributionControl: false,
        maxBounds: L.latLngBounds(worldBounds).pad(0.15),
        maxBoundsViscosity: 0.85,
        preferCanvas: true,
      });

      mapRef.current = map;

      if (hasR2Tiles) {
        const tileVersion = `${resolvedInfo.tileSize || 256}x${resolvedInfo.renderTileSize || resolvedInfo.tileSize || 256}-${Math.round(resolvedInfo.x1)}`;
        const tileUrl = `${getTileLayerTemplate(mapDef, resolvedExt)}?v=${encodeURIComponent(tileVersion)}`;
        L.tileLayer(tileUrl, {
          tileSize: resolvedInfo.tileSize || 256,
          minZoom: resolvedInfo.minZoom,
          maxZoom: effectiveMaxZoom,
          maxNativeZoom: resolvedInfo.maxZoom,
          noWrap: true,
          bounds: worldBounds,
          errorTileUrl: TRANSPARENT_TILE_PNG,
          crossOrigin: "anonymous",
        }).addTo(map);
        setTileMode("r2-tiles");
      } else {
        const stepMeters = 20000;
        const startX = Math.ceil(resolvedInfo.x1 / stepMeters) * stepMeters;
        const startZ = Math.ceil(resolvedInfo.y1 / stepMeters) * stepMeters;
        for (let x = startX; x <= resolvedInfo.x2; x += stepMeters) {
          L.polyline(
            [
              scsToLatLng(x, resolvedInfo.y1, resolvedInfo),
              scsToLatLng(x, resolvedInfo.y2, resolvedInfo),
            ],
            {
              color:
                x === 0
                  ? "rgba(56, 189, 248, 0.2)"
                  : "rgba(148, 163, 184, 0.08)",
              weight: 1,
              interactive: false,
            },
          ).addTo(map);
        }
        for (let z = startZ; z <= resolvedInfo.y2; z += stepMeters) {
          L.polyline(
            [
              scsToLatLng(resolvedInfo.x1, z, resolvedInfo),
              scsToLatLng(resolvedInfo.x2, z, resolvedInfo),
            ],
            {
              color:
                z === 0
                  ? "rgba(56, 189, 248, 0.2)"
                  : "rgba(148, 163, 184, 0.08)",
              weight: 1,
              interactive: false,
            },
          ).addTo(map);
        }
        setTileMode("grid");
      }

      const fitPoints: L.LatLngExpression[] = [];

      // 1. Render Route Polyline (grouped by speed bucket for crisp high-FPS Canvas rendering)
      if (points.length >= 2) {
        const latLngs: [number, number][] = points.map(([x, z]) => {
          const ll = scsToLatLng(x, z, resolvedInfo);
          fitPoints.push(ll);
          return ll;
        });

        // Subtle dark casing underneath for contrast against bright map tiles
        const casingChunks: [number, number][][] = [];
        let currentCasing: [number, number][] = [latLngs[0]];
        for (let i = 1; i < points.length; i++) {
          const dx = points[i][0] - points[i - 1][0];
          const dz = points[i][1] - points[i - 1][1];
          if (dx * dx + dz * dz > TRANSIT_JUMP_SQ) {
            if (currentCasing.length >= 2) casingChunks.push(currentCasing);
            currentCasing = [latLngs[i]];
          } else {
            currentCasing.push(latLngs[i]);
          }
        }
        if (currentCasing.length >= 2) casingChunks.push(currentCasing);

        for (const chunk of casingChunks) {
          L.polyline(chunk, {
            color: "#090d16",
            weight: 6.5,
            opacity: 0.65,
            lineCap: "round",
            lineJoin: "round",
            interactive: false,
          }).addTo(map);
        }

        // Foreground speed-colored segments (merged consecutively per bucket)
        let activeBucket: SpeedBucket | null = null;
        let activeRun: [number, number][] = [];

        const flushRun = () => {
          if (!activeBucket || activeRun.length < 2) return;
          const style = BUCKET_STYLE[activeBucket];
          L.polyline(activeRun, {
            color: style.color,
            weight: style.weight,
            opacity: style.opacity,
            dashArray: style.dashArray,
            lineCap: "round",
            lineJoin: "round",
            interactive: false,
          }).addTo(map);
        };

        for (let i = 1; i < points.length; i++) {
          const dx = points[i][0] - points[i - 1][0];
          const dz = points[i][1] - points[i - 1][1];
          const isTransit = dx * dx + dz * dz > TRANSIT_JUMP_SQ;
          const segBucket: SpeedBucket = isTransit
            ? "transit"
            : classifySpeed(
                Math.max(points[i - 1][2], points[i][2]),
                realLimit,
                invalidLimit,
              );

          if (segBucket === activeBucket) {
            activeRun.push(latLngs[i]);
          } else {
            flushRun();
            activeBucket = segBucket;
            activeRun = [latLngs[i - 1], latLngs[i]];
          }
        }
        flushRun();

        // Start & Finish markers
        L.marker(latLngs[0], {
          icon: buildEndpointIcon("start", sourceCity || "Asal"),
          zIndexOffset: 300,
        }).addTo(map);

        L.marker(latLngs[latLngs.length - 1], {
          icon: buildEndpointIcon("finish", destinationCity || "Tujuan"),
          zIndexOffset: 310,
        }).addTo(map);
      } else if (points.length === 1) {
        const ll = scsToLatLng(points[0][0], points[0][1], resolvedInfo);
        fitPoints.push(ll);
        L.marker(ll, {
          icon: buildEndpointIcon("start", sourceCity || "Lokasi"),
          zIndexOffset: 300,
        }).addTo(map);
      }

      // 2. Render Incident Pins
      const incGroup = L.layerGroup();
      incidentLayerRef.current = incGroup;

      for (const { ev, index } of mappedIncidents) {
        const ll = scsToLatLng(Number(ev.x), Number(ev.z), resolvedInfo);
        fitPoints.push(ll);

        const isFined = ev.event_type === "fined";
        const marker = L.marker(ll, {
          icon: buildIncidentIcon(isFined, index),
          zIndexOffset: 500 + index,
        }).bindPopup(buildIncidentPopupHtml(ev, index), {
          className: "nismara-route-dark-popup",
          closeButton: true,
          maxWidth: 260,
        });

        marker.addTo(incGroup);
        incidentMarkersRef.current.set(index, marker);
      }

      if (showIncidents) {
        incGroup.addTo(map);
      }

      // 3. Auto-fit bounds cleanly to the route + incidents
      if (fitPoints.length >= 2) {
        const bounds = L.latLngBounds(fitPoints);
        routeBoundsRef.current = bounds;
        map.fitBounds(bounds, {
          padding: [36, 36],
          maxZoom: Math.min(effectiveMaxZoom - 1, resolvedInfo.maxZoom),
          animate: false,
        });
      } else if (fitPoints.length === 1) {
        map.setView(fitPoints[0], Math.min(resolvedInfo.maxZoom, 5), {
          animate: false,
        });
      }
    };

    init();

    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapDef, points, mappedIncidents, realLimit, sourceCity, destinationCity]);

  // Toggle incident layer visibility without re-initializing map
  useEffect(() => {
    const map = mapRef.current;
    const layer = incidentLayerRef.current;
    if (!map || !layer) return;

    if (showIncidents) {
      if (!map.hasLayer(layer)) layer.addTo(map);
    } else {
      if (map.hasLayer(layer)) map.removeLayer(layer);
    }
  }, [showIncidents]);

  // Recalculate Leaflet container dimensions when expanded/collapsed
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const timer = setTimeout(() => {
      map.invalidateSize({ animate: false });
      if (routeBoundsRef.current) {
        map.fitBounds(routeBoundsRef.current, { padding: [48, 48] });
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [isExpanded]);

  // Fly to focused incident when clicked from IncidentLogs
  useEffect(() => {
    if (!focusedIncidentSignal) return;
    const map = mapRef.current;
    if (!map) return;

    const layer = incidentLayerRef.current;
    if (layer && !map.hasLayer(layer)) {
      layer.addTo(map);
    }

    const marker = incidentMarkersRef.current.get(focusedIncidentSignal.index);
    if (!marker) return;

    const targetLatLng = marker.getLatLng();
    const targetZoom = Math.max(map.getZoom(), Math.min(map.getMaxZoom() - 1, 6));
    map.flyTo(targetLatLng, targetZoom, { duration: 0.75 });
    const timer = setTimeout(() => {
      marker.openPopup();
    }, 450);
    return () => clearTimeout(timer);
  }, [focusedIncidentSignal]);

  const handleResetView = () => {
    const map = mapRef.current;
    if (!map) return;
    if (routeBoundsRef.current) {
      map.fitBounds(routeBoundsRef.current, { padding: [36, 36] });
    }
  };

  return (
    <div className="space-y-3">
      {/* Map Viewport */}
      <div
        className={`relative w-full overflow-hidden rounded-3xl border border-slate-200 dark:border-white/10 transition-all duration-300 ${
          isExpanded ? "h-[600px] sm:h-[680px]" : "h-[360px] sm:h-[430px]"
        }`}
        style={{ backgroundColor: mapDef.bgColor }}
      >
        <div
          ref={containerRef}
          className="nismara-job-route-map w-full h-full z-0"
          style={{ backgroundColor: mapDef.bgColor }}
        />

        {/* Top-Left Telemetry Badge */}
        <div className="absolute top-3 left-3 z-[400] flex flex-wrap items-center gap-1.5 pointer-events-none">
          <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-slate-950/85 text-white border border-white/15 backdrop-blur-md">
            {isAts ? "ATS Map" : "ETS2 Map"}
          </span>
          {points.length > 0 && (
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-950/85 text-emerald-400 border border-emerald-500/30 backdrop-blur-md">
              {points.length.toLocaleString()} Titik • {speedSummary.realPct}% Real
            </span>
          )}
          {mappedIncidents.length > 0 && (
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-950/85 text-rose-400 border border-rose-500/30 backdrop-blur-md">
              {mappedIncidents.length} Insiden
            </span>
          )}
          {routeSource === "r2" && (
            <span className="hidden sm:inline-flex px-2 py-1 rounded-full text-[9px] font-bold uppercase tracking-wider bg-slate-950/75 text-sky-400 border border-sky-500/20 backdrop-blur-md">
              Cloud Archive
            </span>
          )}
        </div>

        {/* Top-Right Controls */}
        <div className="absolute top-3 right-3 z-[400] flex flex-col gap-1.5">
          <div className="flex flex-col rounded-xl overflow-hidden bg-slate-950/85 border border-white/15 backdrop-blur-md shadow-lg">
            <button
              type="button"
              onClick={() => mapRef.current?.zoomIn()}
              title="Perbesar"
              className="p-2 text-slate-200 hover:text-white hover:bg-white/10 transition-colors border-b border-white/10"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => mapRef.current?.zoomOut()}
              title="Perkecil"
              className="p-2 text-slate-200 hover:text-white hover:bg-white/10 transition-colors"
            >
              <Minus className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleResetView}
            title="Reset tampilan ke seluruh rute"
            className="p-2 rounded-xl bg-slate-950/85 border border-white/15 text-slate-200 hover:text-white hover:bg-white/10 backdrop-blur-md shadow-lg transition-colors"
          >
            <Crosshair className="w-4 h-4" />
          </button>

          {mappedIncidents.length > 0 && (
            <button
              type="button"
              onClick={handleToggleIncidents}
              title={
                showIncidents
                  ? "Sembunyikan pin insiden"
                  : "Tampilkan pin insiden"
              }
              className={`p-2 rounded-xl border backdrop-blur-md shadow-lg transition-colors ${
                showIncidents
                  ? "bg-rose-500/20 border-rose-500/40 text-rose-300 hover:bg-rose-500/30"
                  : "bg-slate-950/85 border-white/15 text-slate-400 hover:text-white"
              }`}
            >
              {showIncidents ? (
                <Eye className="w-4 h-4" />
              ) : (
                <EyeOff className="w-4 h-4" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            title={isExpanded ? "Kecilkan peta" : "Perluas peta"}
            className="p-2 rounded-xl bg-slate-950/85 border border-white/15 text-slate-200 hover:text-white hover:bg-white/10 backdrop-blur-md shadow-lg transition-colors"
          >
            {isExpanded ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Expired Route Notice (e.g. R2 404 while incidents still shown) */}
        {routeExpired && points.length === 0 && (
          <div className="absolute bottom-3 left-3 right-3 z-[400] pointer-events-none flex justify-center">
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-950/90 border border-amber-500/40 text-amber-200 text-xs font-medium backdrop-blur-md shadow-lg">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                Berkas jalur rute tidak ditemukan di arsip (404). Hanya pin
                insiden yang dapat ditampilkan.
              </span>
            </div>
          </div>
        )}

        {/* Loading indicator */}
        {tileMode === "loading" && (
          <div className="absolute inset-0 z-[390] pointer-events-none flex items-center justify-center bg-slate-950/35">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-950/85 border border-white/10 text-xs text-slate-300">
              <RouteIcon className="w-3.5 h-3.5 animate-pulse text-emerald-400" />
              Memuat peta rute...
            </div>
          </div>
        )}
      </div>

      {/* Legend Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-2 text-[11px] text-slate-500 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="w-3 h-1 rounded-full bg-emerald-500 inline-block" />
            Real Miles (&le; {realLimit} km/h)
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="w-3 h-1 rounded-full bg-amber-500 inline-block" />
            Race Miles ({realLimit + 1}&ndash;{invalidLimit} km/h)
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="w-3 h-1 rounded-full bg-rose-500 inline-block" />
            &gt; {invalidLimit} km/h
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="w-3 h-0.5 border-t-2 border-dashed border-sky-400 inline-block" />
            Ferry / Kereta
          </span>
        </div>

        {mappedIncidents.length > 0 && (
          <span className="text-[10px] text-slate-500 dark:text-slate-500">
            Klik pin insiden atau baris di Catatan Insiden untuk melihat detail lokasi
          </span>
        )}
      </div>

      {/* Scoped dark canvas + popup styling for Leaflet */}
      <style jsx global>{`
        .nismara-job-route-map.leaflet-container {
          background: ${mapDef.bgColor} !important;
          font-family: inherit;
        }
        .nismara-route-endpoint-icon,
        .nismara-route-incident-icon {
          background: transparent !important;
          border: none !important;
        }
        .nismara-route-dark-popup .leaflet-popup-content-wrapper {
          background: rgba(9, 13, 22, 0.96);
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 14px;
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.6);
          color: #f8fafc;
        }
        .nismara-route-dark-popup .leaflet-popup-tip {
          background: rgba(9, 13, 22, 0.96);
          border: 1px solid rgba(255, 255, 255, 0.12);
        }
        .nismara-route-dark-popup .leaflet-popup-close-button {
          color: #94a3b8 !important;
          top: 6px !important;
          right: 8px !important;
        }
        .nismara-route-dark-popup .leaflet-popup-close-button:hover {
          color: #ffffff !important;
        }
      `}</style>
    </div>
  );
}
