/**
 * Cloudflare Turnstile — Canonical Server-Side Token Verifier
 *
 * Uses `application/x-www-form-urlencoded` (URLSearchParams) with a 10s timeout,
 * Cloudflare `cf-connecting-ip` extraction, and safe server-side diagnostics
 * (never logging secrets or raw tokens).
 */

const TURNSTILE_SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

interface TurnstileVerifyResponse {
  success: boolean;
  "error-codes"?: string[];
  challenge_ts?: string;
  hostname?: string;
  action?: string;
  cdata?: string;
}

export interface VerifyTurnstileOptions {
  remoteip?: string;
  expectedAction?: string;
}

function normalizeEnvSecret(raw: string | undefined): string {
  if (!raw) return "";
  return raw.trim().replace(/^["']|["']$/g, "").trim();
}

function isPrivateOrLoopbackIp(ip: string): boolean {
  const v = ip.trim().toLowerCase();
  if (!v) return true;
  if (v === "::1" || v === "localhost" || v.startsWith("127.")) return true;
  if (v.startsWith("10.") || v.startsWith("192.168.")) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(v)) return true;
  if (v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80:")) return true;
  return false;
}

/**
 * Extracts the real visitor IP behind Cloudflare + Coolify/Traefik reverse proxies.
 * Prefers `cf-connecting-ip`, falling back to the first public IP in `x-forwarded-for`.
 */
export function extractClientIp(
  headers: Pick<Headers, "get"> | null | undefined
): string | undefined {
  if (!headers) return undefined;

  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp && !isPrivateOrLoopbackIp(cfIp)) {
    return cfIp;
  }

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    for (const part of forwarded.split(",")) {
      const candidate = part.trim();
      if (candidate && !isPrivateOrLoopbackIp(candidate)) {
        return candidate;
      }
    }
  }

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp && !isPrivateOrLoopbackIp(realIp)) {
    return realIp;
  }

  return undefined;
}

export async function verifyTurnstileToken(
  token: string | null | undefined,
  remoteipOrOptions?: string | VerifyTurnstileOptions
): Promise<{ success: boolean; errorCodes?: string[]; hostname?: string; action?: string }> {
  const options: VerifyTurnstileOptions =
    typeof remoteipOrOptions === "string"
      ? { remoteip: remoteipOrOptions }
      : remoteipOrOptions ?? {};

  const secret = normalizeEnvSecret(
    process.env.TURNSTILE_SECRET_KEY || process.env.TURNSTILE_SECRET
  );

  if (!secret) {
    if (process.env.NODE_ENV === "development") {
      console.warn(
        "[Turnstile] TURNSTILE_SECRET_KEY not set — skipping verification in dev mode."
      );
      return { success: true };
    }
    console.error(
      "[Turnstile] Missing TURNSTILE_SECRET_KEY in production environment variables."
    );
    return { success: false, errorCodes: ["missing-secret-key"] };
  }

  const trimmedToken = typeof token === "string" ? token.trim() : "";
  if (!trimmedToken || trimmedToken.length > 2048) {
    console.warn("[Turnstile] Rejected empty or oversized token.");
    return { success: false, errorCodes: ["missing-input-response"] };
  }

  try {
    const params = new URLSearchParams({
      secret,
      response: trimmedToken,
    });
    if (options.remoteip && !isPrivateOrLoopbackIp(options.remoteip)) {
      params.set("remoteip", options.remoteip.trim());
    }

    const res = await fetch(TURNSTILE_SITEVERIFY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });

    if (!res.ok) {
      console.error(`[Turnstile] siteverify HTTP ${res.status}`);
      return { success: false, errorCodes: [`http-${res.status}`] };
    }

    const data: TurnstileVerifyResponse = await res.json();

    if (!data.success) {
      console.warn("[Turnstile] siteverify rejected token:", {
        errorCodes: data["error-codes"] ?? [],
        hostname: data.hostname ?? null,
        action: data.action ?? null,
      });
      return {
        success: false,
        errorCodes: data["error-codes"],
        hostname: data.hostname,
        action: data.action,
      };
    }

    if (
      options.expectedAction &&
      data.action &&
      data.action !== options.expectedAction
    ) {
      console.warn("[Turnstile] Action mismatch:", {
        expected: options.expectedAction,
        actual: data.action,
        hostname: data.hostname ?? null,
      });
      return {
        success: false,
        errorCodes: ["action-mismatch"],
        hostname: data.hostname,
        action: data.action,
      };
    }

    return {
      success: true,
      hostname: data.hostname,
      action: data.action,
    };
  } catch (err) {
    console.error("[Turnstile] Verification request failed:", err);
    return { success: false, errorCodes: ["network-error"] };
  }
}
