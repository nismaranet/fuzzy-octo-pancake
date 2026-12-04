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

  // Trim leading stationary spawn teleport(s) before truck starts moving
  let startIdx = 0;
  while (tuples.length - startIdx >= 2) {
    const p0 = tuples[startIdx];
    const p1 = tuples[startIdx + 1];
    const jumpDist = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    if (p0[2] <= 2 && p1[2] <= 2 && jumpDist > 1500) {
      startIdx++;
    } else {
      break;
    }
  }
  let cleaned = startIdx > 0 ? tuples.slice(startIdx) : tuples;

  // Deduplicate full-route prefix replays (`[A..Z, A..Z, A..Z]` or `[A..M, A..Z]`)
  if (cleaned.length >= 4) {
    const s0 = cleaned[0];
    const s1 = cleaned[1];
    const splits = [0];
    for (let i = 2; i < cleaned.length; i++) {
      const prev = cleaned[i - 1];
      const cur = cleaned[i];
      if (Math.hypot(cur[0] - prev[0], cur[1] - prev[1]) <= 1000) continue;
      const match0 = Math.hypot(cur[0] - s0[0], cur[1] - s0[1]) <= 50;
      const match1 =
        i + 1 < cleaned.length
          ? Math.hypot(cleaned[i + 1][0] - s1[0], cleaned[i + 1][1] - s1[1]) <= 50
          : false;
      if (match0 && match1) {
        splits.push(i);
      }
    }
    if (splits.length > 1) {
      let best: RouteTuple[] = [];
      for (let k = 0; k < splits.length; k++) {
        const seg = cleaned.slice(
          splits[k],
          k + 1 < splits.length ? splits[k + 1] : cleaned.length,
        );
        if (seg.length >= best.length) best = seg;
      }
      cleaned = best;
    }
  }

  return cleaned;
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
