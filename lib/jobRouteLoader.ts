export type RouteTuple = [number, number, number]; // [x, z, speedKmh]

export interface LoadedJobRoute {
  points: RouteTuple[];
  source: "r2" | "legacy" | "none";
  expired: boolean;
  routePathUrl: string | null;
}

const MAX_RENDER_POINTS = 15000;

function normalizeRoutePoints(raw: unknown): RouteTuple[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const tuples: RouteTuple[] = [];

  for (let i = 0; i < raw.length && tuples.length < MAX_RENDER_POINTS; i++) {
    const pt = raw[i];
    if (!pt) continue;

    let x: number;
    let z: number;
    let spd: number;

    if (Array.isArray(pt)) {
      x = Number(pt[0]);
      z = Number(pt[1]);
      spd = Number(pt[2] ?? 0);
    } else if (typeof pt === "object") {
      const obj = pt as Record<string, unknown>;
      x = Number(obj.x);
      z = Number(obj.z);
      spd = Number(obj.spd ?? obj.speed ?? 0);
    } else {
      continue;
    }

    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    const safeSpd = Number.isFinite(spd)
      ? Math.max(0, Math.min(400, Math.round(spd)))
      : 0;

    tuples.push([Math.round(x * 10) / 10, Math.round(z * 10) / 10, safeSpd]);
  }

  return tuples;
}

/**
 * Loads job route breadcrumbs server-side from Cloudflare R2 (`routes.nismara.web.id/job/<jobId>`)
 * with automatic fallback to legacy embedded MongoDB `routePath` arrays.
 * Server-side fetch avoids browser CORS issues and leverages Next.js Data Cache.
 */
export async function loadJobRoutePoints(
  localJob: Record<string, unknown> | null | undefined,
): Promise<LoadedJobRoute> {
  if (!localJob) {
    return { points: [], source: "none", expired: false, routePathUrl: null };
  }

  const routePathUrl =
    typeof localJob.routePathUrl === "string" && localJob.routePathUrl.trim()
      ? localJob.routePathUrl.trim()
      : null;

  if (routePathUrl && /^https?:\/\//i.test(routePathUrl)) {
    try {
      const res = await fetch(routePathUrl, {
        method: "GET",
        signal: AbortSignal.timeout(3500),
        next: { revalidate: 3600 },
      });

      if (res.status === 404 || res.status === 410) {
        return {
          points: [],
          source: "none",
          expired: true,
          routePathUrl,
        };
      }

      if (res.ok) {
        const json = (await res.json()) as
          | { points?: unknown }
          | unknown[];
        const rawPoints = Array.isArray(json) ? json : json?.points;
        const points = normalizeRoutePoints(rawPoints);
        if (points.length > 0) {
          return {
            points,
            source: "r2",
            expired: false,
            routePathUrl,
          };
        }
      }
    } catch {
      // Non-fatal: fall back cleanly to legacy embedded routePath if present
    }
  }

  const legacyPoints = normalizeRoutePoints(localJob.routePath);
  if (legacyPoints.length > 0) {
    return {
      points: legacyPoints,
      source: "legacy",
      expired: false,
      routePathUrl,
    };
  }

  return {
    points: [],
    source: "none",
    expired: false,
    routePathUrl,
  };
}
