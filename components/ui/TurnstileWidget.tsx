"use client";

/**
 * Cloudflare Turnstile — Reusable Explicit-Render React Widget
 *
 * Usage:
 *   const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
 *   const [resetSignal, setResetSignal] = useState(0);
 *
 *   <TurnstileWidget
 *     action="ticket"
 *     resetSignal={resetSignal}
 *     onVerify={setTurnstileToken}
 *     onExpire={() => setTurnstileToken(null)}
 *   />
 *
 * Increment `resetSignal` after any form submission attempt so single-use tokens
 * are cleanly reset via `window.turnstile.reset(widgetId)`.
 */

import { useCallback, useEffect, useRef } from "react";
import Script from "next/script";

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: Record<string, unknown>) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

interface TurnstileWidgetProps {
  onVerify: (token: string) => void;
  onExpire?: () => void;
  onError?: () => void;
  action?: string;
  resetSignal?: number;
  theme?: "light" | "dark" | "auto";
  size?: "normal" | "compact" | "flexible";
  className?: string;
}

const DEFAULT_PUBLIC_SITE_KEY = "0x4AAAAAAETRoimmMMoWPTt-";

export default function TurnstileWidget({
  onVerify,
  onExpire,
  onError,
  action,
  resetSignal = 0,
  theme = "auto",
  size = "normal",
  className,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const lastResetRef = useRef<number>(resetSignal);

  // Keep latest callbacks in refs to avoid stale closures or unneeded widget re-renders
  const onVerifyRef = useRef(onVerify);
  const onExpireRef = useRef(onExpire);
  const onErrorRef = useRef(onError);
  onVerifyRef.current = onVerify;
  onExpireRef.current = onExpire;
  onErrorRef.current = onError;

  const siteKey =
    (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || DEFAULT_PUBLIC_SITE_KEY)
      .trim()
      .replace(/^["']|["']$/g, "");

  const renderWidget = useCallback(() => {
    if (!containerRef.current || !window.turnstile || !siteKey) return;

    if (widgetIdRef.current) {
      try {
        window.turnstile.remove(widgetIdRef.current);
      } catch {
        // ignore cleanup race
      }
      widgetIdRef.current = null;
    }

    const options: Record<string, unknown> = {
      sitekey: siteKey,
      theme,
      size,
      callback: (token: string) => onVerifyRef.current(token),
      "expired-callback": () => {
        onExpireRef.current?.();
      },
      "error-callback": () => {
        onErrorRef.current?.();
      },
    };
    if (action) {
      options.action = action;
    }

    widgetIdRef.current = window.turnstile.render(containerRef.current, options);
  }, [siteKey, theme, size, action]);

  // Mount/re-render widget when Turnstile script is already present or theme/size/action changes
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;

    if (window.turnstile) {
      renderWidget();
    } else {
      // Fallback poll in case Script was already loaded by another page during SPA navigation
      let attempts = 0;
      timer = setInterval(() => {
        attempts += 1;
        if (window.turnstile) {
          if (timer) clearInterval(timer);
          renderWidget();
        } else if (attempts >= 40) {
          if (timer) clearInterval(timer);
        }
      }, 250);
    }

    return () => {
      if (timer) clearInterval(timer);
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = null;
      }
    };
  }, [renderWidget]);

  // Explicit single-use token reset when parent increments resetSignal
  useEffect(() => {
    if (resetSignal === lastResetRef.current) return;
    lastResetRef.current = resetSignal;

    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
        return;
      } catch {
        // fall back to full re-render
      }
    }
    renderWidget();
  }, [resetSignal, renderWidget]);

  if (!siteKey) {
    if (process.env.NODE_ENV === "development") {
      return (
        <div
          className={`flex items-center justify-center h-16 rounded-lg border border-dashed border-border bg-muted/30 text-xs text-muted-foreground ${className || ""}`}
        >
          Verifikasi keamanan nonaktif di mode pengembangan
        </div>
      );
    }
    return null;
  }

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={renderWidget}
      />
      <div ref={containerRef} className={className} />
    </>
  );
}
