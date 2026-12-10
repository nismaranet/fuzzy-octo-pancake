import { jsonNoCache } from "@/lib/antiCache";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Lightweight liveness probe for Coolify / uptime checks.
 * Deliberately touches no database or external service.
 */
export async function GET() {
  return jsonNoCache({
    status: "ok",
    service: "nismara-logistics",
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
}
