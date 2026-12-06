"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { animate, createTimeline, spring, stagger } from "animejs";
import {
  X,
  CheckCircle2,
  AlertCircle,
  Coins,
  Fuel,
  ShieldCheck,
  Ticket,
  Copy,
  Check,
} from "lucide-react";
import { NO_CACHE_FETCH_OPTIONS } from "@/lib/antiCache";
import {
  playGiftHoldTickSound,
  playGiftUnwrapSound,
  unlockHolidayAudio,
} from "@/lib/holidaySound";
import type { SantaStatus } from "./FlyingSantaSleigh";

export interface ClaimedReward {
  id: string;
  tier: "common" | "uncommon" | "rare" | "epic" | "jackpot";
  kind: "NC" | "FUEL" | "SAFEBOX_TICKET" | "VOUCHER";
  label: string;
  detail: string;
  amount: number | null;
  voucherCode: string | null;
  destinationHref: string;
  destinationLabel: string;
}

type ModalStage = "info" | "ready" | "opening" | "revealed" | "error";

const HOLD_DURATION_MS = 2200;
const RING_RADIUS = 96;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const TIER_META: Record<
  ClaimedReward["tier"],
  {
    label: string;
    badgeClass: string;
    cardBorderClass: string;
    glowColor: string;
  }
> = {
  common: {
    label: "Hadiah Harian",
    badgeClass: "bg-muted text-foreground border-border",
    cardBorderClass: "border-[#D9B26F]/45",
    glowColor: "rgba(217,178,111,0.32)",
  },
  uncommon: {
    label: "Hadiah Spesial",
    badgeClass:
      "bg-[#1E4D3F]/15 text-[#1B4D3E] dark:text-[#6EE7B7] border-[#1E4D3F]/40",
    cardBorderClass: "border-[#1E4D3F]/50",
    glowColor: "rgba(46,125,99,0.36)",
  },
  rare: {
    label: "Hadiah Langka",
    badgeClass:
      "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/40",
    cardBorderClass: "border-sky-500/55",
    glowColor: "rgba(56,189,248,0.38)",
  },
  epic: {
    label: "Hadiah Epik",
    badgeClass:
      "bg-[#D9A94F]/20 text-[#8A5D18] dark:text-[#F5D99B] border-[#D9A94F]/55",
    cardBorderClass: "border-[#D9A94F]/65",
    glowColor: "rgba(226,182,96,0.45)",
  },
  jackpot: {
    label: "Jackpot Langka",
    badgeClass:
      "bg-[#B83B47]/15 text-[#9E2A35] dark:text-[#FDA4AF] border-[#B83B47]/55",
    cardBorderClass: "border-[#B83B47]/65",
    glowColor: "rgba(217,74,88,0.48)",
  },
};

// 36 deterministic festive confetti & foil spark pieces across 2 burst rings
const CONFETTI_PIECES = Array.from({ length: 36 }, (_, idx) => {
  const wave = idx < 20 ? 0 : 1;
  const angle =
    (idx / (wave === 0 ? 20 : 16)) * Math.PI * 2 + (wave === 0 ? 0.05 : 0.24);
  const distance = (wave === 0 ? 105 : 145) + (idx % 4) * 24;
  const colors = ["#F5D99B", "#D9B26F", "#C64351", "#1E4D3F", "#FFF5D6", "#E2B660"];
  const shapes: Array<"ribbon" | "diamond" | "star" | "dot"> = [
    "ribbon",
    "diamond",
    "star",
    "dot",
  ];
  return {
    id: idx,
    wave,
    tx: Math.round(Math.cos(angle) * distance),
    ty: Math.round(Math.sin(angle) * distance - 22),
    rot: (idx % 2 === 0 ? 1 : -1) * (180 + (idx % 5) * 75),
    color: colors[idx % colors.length],
    shape: shapes[idx % shapes.length],
  };
});

// 8 subtle orbital spark positions around the unopened gift box
const AMBIENT_SPARKS = [
  { top: "14%", left: "18%", size: 10 },
  { top: "18%", right: "16%", size: 12 },
  { top: "46%", left: "9%", size: 8 },
  { top: "48%", right: "10%", size: 9 },
  { bottom: "20%", left: "16%", size: 11 },
  { bottom: "18%", right: "17%", size: 9 },
  { top: "9%", left: "48%", size: 8 },
  { bottom: "10%", right: "44%", size: 7 },
];

function RewardKindIcon({ kind }: { kind: ClaimedReward["kind"] }) {
  switch (kind) {
    case "NC":
      return (
        <Coins
          className="w-7 h-7 text-[#9A6A1D] dark:text-[#F5D99B]"
          aria-hidden="true"
        />
      );
    case "FUEL":
      return (
        <Fuel
          className="w-7 h-7 text-[#1E4D3F] dark:text-[#6EE7B7]"
          aria-hidden="true"
        />
      );
    case "SAFEBOX_TICKET":
      return (
        <ShieldCheck
          className="w-7 h-7 text-sky-700 dark:text-sky-300"
          aria-hidden="true"
        />
      );
    case "VOUCHER":
      return (
        <Ticket
          className="w-7 h-7 text-[#9E2A35] dark:text-[#FDA4AF]"
          aria-hidden="true"
        />
      );
  }
}

export default function SantaGiftBoxModal({
  status,
  soundEnabled,
  previewMode = false,
  previewTier = null,
  onClose,
  onStatusChange,
  onTriggerFireworks,
}: {
  status: SantaStatus;
  soundEnabled: boolean;
  previewMode?: boolean;
  previewTier?: string | null;
  onClose: () => void;
  onStatusChange: (next: Partial<SantaStatus>) => void;
  onTriggerFireworks: () => void;
}) {
  const router = useRouter();
  const isDevPreview = process.env.NODE_ENV === "development" && previewMode;

  const getInitialInfo = () => {
    if (isDevPreview) return null;
    if (!status.isLoggedIn) {
      return {
        title: "Hadiah Harian Santa",
        body: "Masuk dengan akun driver Nismara Transport untuk membuka kotak kado harian dari kereta Santa.",
        ctaHref: "/login",
        ctaLabel: "Masuk ke akun",
      };
    }
    if (!status.isDriver) {
      return {
        title: "Khusus Driver Resmi Nismara",
        body: "Hadiah harian Santa hanya diberikan kepada driver aktif Nismara Transport. Daftar menjadi driver untuk ikut menikmati kado harian.",
        ctaHref: "/register",
        ctaLabel: "Daftar jadi driver",
      };
    }
    if (status.claimedToday) {
      return {
        title: "Hadiah Hari Ini Sudah Diambil",
        body: status.lastRewardLabel
          ? `Hari ini kamu sudah menerima ${status.lastRewardLabel}. Santa akan kembali membawa kado baru besok setelah 00:00 WIB.`
          : "Kamu sudah mengambil hadiah harian Santa hari ini. Kembali lagi besok setelah 00:00 WIB.",
        ctaHref: "/dashboard",
        ctaLabel: "Buka Dashboard",
      };
    }
    return null;
  };

  const [infoMessage] = useState(getInitialInfo);
  const [stage, setStage] = useState<ModalStage>(() =>
    getInitialInfo() ? "info" : "ready"
  );
  const [holdProgress, setHoldProgress] = useState(0); // 0..1
  const [isHolding, setIsHolding] = useState(false);
  const [releasedEarly, setReleasedEarly] = useState(false);
  const [claimedReward, setClaimedReward] = useState<ClaimedReward | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Refs for Anime.js choreography & 60fps hold rumble
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const giftWholeRef = useRef<HTMLDivElement | null>(null);
  const giftLidRef = useRef<SVGGElement | null>(null);
  const giftSeamRef = useRef<SVGRectElement | null>(null);
  const giftShadowRef = useRef<SVGEllipseElement | null>(null);
  const auraGlowRef = useRef<HTMLDivElement | null>(null);
  const burstGlowRef = useRef<HTMLDivElement | null>(null);
  const shockRingRef = useRef<HTMLDivElement | null>(null);
  const shockRing2Ref = useRef<HTMLDivElement | null>(null);
  const confettiLayerRef = useRef<HTMLDivElement | null>(null);
  const revealPanelRef = useRef<HTMLDivElement | null>(null);

  const holdActiveRef = useRef(false);
  const holdStartRef = useRef(0);
  const holdProgressRef = useRef(0);
  const holdRafRef = useRef<number | null>(null);
  const lastTickAtRef = useRef(0);
  const claimTriggeredRef = useRef(false);
  const unmountedRef = useRef(false);

  // Cleanup on unmount
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (holdRafRef.current !== null) {
        cancelAnimationFrame(holdRafRef.current);
      }
    };
  }, []);

  // Entrance animation for dialog
  useEffect(() => {
    if (!dialogRef.current) return;
    animate(dialogRef.current, {
      opacity: [0, 1],
      scale: [0.92, 1],
      y: [18, 0],
      duration: 420,
      ease: spring({ bounce: 0.3, duration: 500 }),
    });
  }, []);

  // Entrance bounce whenever gift box mounts in "ready" stage
  useEffect(() => {
    if (stage !== "ready" || !giftWholeRef.current) return;
    giftWholeRef.current.style.transform = "";
    if (giftLidRef.current) {
      giftLidRef.current.style.transform = "";
      giftLidRef.current.style.opacity = "1";
    }
    animate(giftWholeRef.current, {
      scale: [0.72, 1],
      y: [22, 0],
      opacity: [0, 1],
      duration: 580,
      ease: spring({ bounce: 0.46, duration: 680 }),
    });
  }, [stage]);

  // Close on Escape (disabled while opening)
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && stage !== "opening") {
        onClose();
      }
    };
    document.addEventListener("keydown", handleEsc);
    return () => document.removeEventListener("keydown", handleEsc);
  }, [onClose, stage]);

  // Choreographed reveal once reward card mounts
  useEffect(() => {
    if (stage !== "revealed" || !revealPanelRef.current) return;

    const root = revealPanelRef.current;
    const icon = root.querySelector<HTMLElement>('[data-reveal="icon"]');
    const badge = root.querySelector<HTMLElement>('[data-reveal="badge"]');
    const title = root.querySelector<HTMLElement>('[data-reveal="title"]');
    const rest = root.querySelectorAll<HTMLElement>('[data-reveal="item"]');

    const tl = createTimeline({ defaults: { ease: "out(3)" } });

    if (icon) {
      tl.add(
        icon,
        {
          scale: [0.2, 1],
          rotate: [-22, 0],
          opacity: [0, 1],
          duration: 600,
          ease: spring({ bounce: 0.54, duration: 700 }),
        },
        0
      );
    }

    if (badge) {
      tl.add(
        badge,
        {
          scale: [0.7, 1],
          opacity: [0, 1],
          duration: 440,
          ease: spring({ bounce: 0.4, duration: 500 }),
        },
        90
      );
    }

    if (title) {
      tl.add(
        title,
        {
          y: [18, 0],
          scale: [0.94, 1],
          opacity: [0, 1],
          duration: 480,
          ease: "out(4)",
        },
        160
      );
    }

    if (rest.length > 0) {
      tl.add(
        rest,
        {
          y: [14, 0],
          opacity: [0, 1],
          duration: 400,
          delay: stagger(70),
          ease: "out(3)",
        },
        240
      );
    }
  }, [stage]);

  const resetBoxTransforms = useCallback(() => {
    if (giftWholeRef.current) {
      giftWholeRef.current.style.transform = "";
      animate(giftWholeRef.current, {
        scale: [0.94, 1],
        rotate: [0, 0],
        x: [0, 0],
        y: [0, 0],
        duration: 420,
        ease: spring({ bounce: 0.45, duration: 500 }),
      });
    }
    if (giftLidRef.current) {
      giftLidRef.current.style.transform = "";
      giftLidRef.current.style.opacity = "1";
    }
    if (giftSeamRef.current) {
      giftSeamRef.current.style.opacity = "0";
    }
    if (giftShadowRef.current) {
      giftShadowRef.current.style.transform = "";
      giftShadowRef.current.style.opacity = "0.4";
    }
  }, []);

  const playUnwrapExplosion = useCallback(
    async (tier: ClaimedReward["tier"]) => {
      if (soundEnabled) {
        playGiftUnwrapSound(tier, 0.24);
      }

      // Clear inline RAF transforms so Anime.js runs cleanly from coiled state
      if (giftWholeRef.current) {
        giftWholeRef.current.style.transform = "";
      }
      if (giftLidRef.current) {
        giftLidRef.current.style.transform = "";
      }

      const tl = createTimeline({ defaults: { ease: "out(3)" } });

      // 1. Whole modal micro-punch for tactile impact
      if (stageBoxRef.current) {
        tl.add(
          stageBoxRef.current,
          {
            scale: [1, 1.04, 1],
            duration: 360,
            ease: "out(3)",
          },
          0
        );
      }

      // 2. Box body elastic pop rebound
      if (giftWholeRef.current) {
        tl.add(
          giftWholeRef.current,
          {
            scaleX: [1.18, 0.88, 1.05, 1],
            scaleY: [0.8, 1.16, 0.96, 1],
            duration: 640,
            ease: spring({ bounce: 0.5, duration: 680 }),
          },
          0
        );
      }

      // 3. Luxury gift lid launches high upward & spins away
      if (giftLidRef.current) {
        tl.add(
          giftLidRef.current,
          {
            y: [0, -96],
            x: [0, 18],
            rotate: [0, -32],
            opacity: [1, 1, 0],
            duration: 680,
            ease: "out(4)",
          },
          0
        );
      }

      // 4. Blinding golden inner burst glow
      if (burstGlowRef.current) {
        tl.add(
          burstGlowRef.current,
          {
            scale: [0.25, 2.2],
            opacity: [0, 1, 0],
            duration: 720,
            ease: "out(3)",
          },
          15
        );
      }

      // 5. Dual radial shockwave rings
      if (shockRingRef.current) {
        tl.add(
          shockRingRef.current,
          {
            scale: [0.35, 2.15],
            opacity: [0.95, 0],
            duration: 620,
            ease: "out(3)",
          },
          20
        );
      }
      if (shockRing2Ref.current) {
        tl.add(
          shockRing2Ref.current,
          {
            scale: [0.25, 2.5],
            opacity: [0.75, 0],
            duration: 760,
            ease: "out(3)",
          },
          100
        );
      }

      // 6. 36-piece dual-wave metallic confetti & star spark explosion
      if (confettiLayerRef.current) {
        const nodes = confettiLayerRef.current.querySelectorAll<HTMLElement>(
          "[data-confetti]"
        );
        const boost =
          tier === "jackpot"
            ? 1.28
            : tier === "epic" || tier === "rare"
              ? 1.14
              : 1;

        nodes.forEach((node, i) => {
          const piece = CONFETTI_PIECES[i];
          if (!piece) return;
          const startAt = piece.wave === 0 ? 10 + (i % 5) * 14 : 110 + (i % 6) * 18;
          tl.add(
            node,
            {
              x: [0, Math.round(piece.tx * boost)],
              y: [0, Math.round(piece.ty * boost)],
              rotate: [0, piece.rot],
              scale: [0.3, 1.25, 0.75],
              opacity: [0, 1, 1, 0],
              duration: 760 + (i % 4) * 70,
              ease: "out(4)",
            },
            startAt
          );
        });
      }

      await new Promise((r) => setTimeout(r, 760));
    },
    [soundEnabled]
  );

  const executeClaim = useCallback(async () => {
    if (claimTriggeredRef.current) return;
    claimTriggeredRef.current = true;
    holdActiveRef.current = false;
    setIsHolding(false);
    setStage("opening");

    // Heavy spring coil anticipation while awaiting response
    if (giftWholeRef.current) {
      giftWholeRef.current.style.transform =
        "translate3d(0px, 5px, 0) scale(1.16, 0.82)";
    }
    if (giftLidRef.current) {
      giftLidRef.current.style.transform = "translateY(-10px) rotate(-3deg)";
    }
    if (giftSeamRef.current) {
      giftSeamRef.current.style.opacity = "1";
    }

    const startedAt = Date.now();
    const claimEndpoint = isDevPreview
      ? `/api/holiday/santa-claim?preview=1${previewTier ? `&tier=${encodeURIComponent(previewTier)}` : ""}`
      : "/api/holiday/santa-claim";
    try {
      const res = await fetch(claimEndpoint, {
        method: "POST",
        ...NO_CACHE_FETCH_OPTIONS,
      });
      const data = await res.json();

      // Guarantee a crisp 320ms spring-coil suspense beat before lid launches
      const elapsed = Date.now() - startedAt;
      if (elapsed < 320) {
        await new Promise((r) => setTimeout(r, 320 - elapsed));
      }

      if (unmountedRef.current) return;

      if (!res.ok) {
        if (!isDevPreview && data.claimedToday) {
          onStatusChange({
            claimedToday: true,
            eligible: false,
            lastRewardLabel: data.lastRewardLabel || null,
          });
        }
        resetBoxTransforms();
        setModalError(data.error || "Gagal membuka kotak kado Santa.");
        setStage("error");
        return;
      }

      const reward: ClaimedReward = data.reward;
      await playUnwrapExplosion(reward.tier);
      if (unmountedRef.current) return;

      setClaimedReward(reward);
      if (!isDevPreview) {
        onStatusChange({
          claimedToday: true,
          eligible: false,
          lastRewardLabel: reward.label,
        });
      }
      onTriggerFireworks();
      setStage("revealed");
      if (!isDevPreview) {
        router.refresh();
      }
    } catch {
      if (unmountedRef.current) return;
      resetBoxTransforms();
      setModalError(
        "Koneksi ke server terputus saat membuka kado Santa. Silakan coba lagi."
      );
      claimTriggeredRef.current = false;
      setStage("error");
    }
  }, [
    isDevPreview,
    onStatusChange,
    onTriggerFireworks,
    playUnwrapExplosion,
    previewTier,
    resetBoxTransforms,
    router,
  ]);

  const stopHold = useCallback(
    (completed = false) => {
      if (!holdActiveRef.current) return;
      holdActiveRef.current = false;
      setIsHolding(false);

      if (holdRafRef.current !== null) {
        cancelAnimationFrame(holdRafRef.current);
        holdRafRef.current = null;
      }

      if (completed) return;

      if (holdProgressRef.current > 0.04 && holdProgressRef.current < 1) {
        setReleasedEarly(true);
      }

      resetBoxTransforms();
      const fromProgress = holdProgressRef.current;
      const unwindStart = performance.now();
      const unwindDuration = Math.max(200, fromProgress * 360);

      const unwindStep = (now: number) => {
        if (holdActiveRef.current || claimTriggeredRef.current) return;
        const t = Math.min(1, (now - unwindStart) / unwindDuration);
        const next = fromProgress * (1 - t);
        holdProgressRef.current = next;
        setHoldProgress(next);
        if (t < 1) {
          holdRafRef.current = requestAnimationFrame(unwindStep);
        } else {
          holdRafRef.current = null;
        }
      };

      holdRafRef.current = requestAnimationFrame(unwindStep);
    },
    [resetBoxTransforms]
  );

  const startHold = useCallback(() => {
    if (stage !== "ready" || claimTriggeredRef.current || holdActiveRef.current) {
      return;
    }

    unlockHolidayAudio();
    holdActiveRef.current = true;
    setIsHolding(true);
    setReleasedEarly(false);

    if (holdRafRef.current !== null) {
      cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }

    const duration = HOLD_DURATION_MS;
    const initialProgress = holdProgressRef.current;
    holdStartRef.current = performance.now() - initialProgress * duration;
    lastTickAtRef.current = 0;

    const tick = (now: number) => {
      if (!holdActiveRef.current || claimTriggeredRef.current) return;

      const elapsed = now - holdStartRef.current;
      const progress = Math.min(1, elapsed / duration);
      holdProgressRef.current = progress;
      setHoldProgress(progress);

      // Escalating rhythmic bell ticks (speeds up as progress approaches 100%)
      const tickGapMs = 195 - progress * 115;
      if (soundEnabled && now - lastTickAtRef.current >= tickGapMs) {
        lastTickAtRef.current = now;
        playGiftHoldTickSound(progress, 0.14);
      }

      // Vivid, escalating physical rumble, tilt, lid rattle, and golden light leak!
      if (giftWholeRef.current) {
        const easePower = 0.25 + progress * progress * 0.75;
        const freq = 0.032 + progress * 0.058;
        const jitterX = Math.sin(elapsed * freq) * (4 + easePower * 13);
        const jitterY = Math.cos(elapsed * freq * 1.9) * (1.5 + easePower * 4.5);
        const jitterRot = Math.cos(elapsed * freq * 1.15) * (3 + easePower * 11.5);
        const scaleX = 1 + progress * 0.12;
        const scaleY = 1 - progress * 0.1;

        giftWholeRef.current.style.transform = `translate3d(${jitterX.toFixed(1)}px, ${jitterY.toFixed(1)}px, 0) rotate(${jitterRot.toFixed(1)}deg) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`;
      }

      if (giftLidRef.current) {
        const p2 = progress * progress;
        const lidFreq = 0.045 + progress * 0.075;
        const lidLift = -(2 + p2 * 12 + Math.abs(Math.sin(elapsed * lidFreq)) * (2 + p2 * 8));
        const lidTilt = Math.sin(elapsed * lidFreq * 1.25) * (2.5 + p2 * 10);
        giftLidRef.current.style.transform = `translateY(${lidLift.toFixed(1)}px) rotate(${lidTilt.toFixed(1)}deg)`;
      }

      if (giftSeamRef.current) {
        giftSeamRef.current.style.opacity = String(
          Math.min(1, progress * 1.15).toFixed(2)
        );
      }

      if (giftShadowRef.current) {
        const sScale = 1 + progress * 0.18;
        giftShadowRef.current.style.transform = `scaleX(${sScale.toFixed(3)})`;
        giftShadowRef.current.style.opacity = String(
          (0.38 + progress * 0.3).toFixed(2)
        );
      }

      if (progress >= 1) {
        stopHold(true);
        void executeClaim();
        return;
      }

      holdRafRef.current = requestAnimationFrame(tick);
    };

    holdRafRef.current = requestAnimationFrame(tick);
  }, [executeClaim, soundEnabled, stage, stopHold]);

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard tidak tersedia
    }
  };

  const holdPct = Math.round(holdProgress * 100);
  const holdPromptText =
    stage === "opening"
      ? "Kado terbuka!"
      : isHolding
        ? holdProgress > 0.72
          ? "Hampir meledak, tahan terus!"
          : holdProgress > 0.35
            ? "Kotak mulai berguncang, terus tahan..."
            : "Tahan terus..."
        : releasedEarly
          ? "Jangan dilepas dulu, tahan sampai 100%"
          : "Tekan dan tahan kotak kado untuk membuka";

  const ringOffset = RING_CIRCUMFERENCE * (1 - holdProgress);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && stage !== "opening") {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Hadiah Harian Santa Nismara Transport"
        className="w-full max-w-md rounded-2xl border border-[#D9B26F]/40 bg-card text-card-foreground shadow-2xl overflow-hidden"
      >
        {/* Luxury Nordic Foil Top Accent */}
        <div
          aria-hidden="true"
          className="h-1 w-full bg-gradient-to-r from-[#1E4D3F] via-[#F5D99B] to-[#B83B47]"
        />

        <div className="p-5 sm:p-6 space-y-5">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <p className="text-xs font-medium text-[#8A5D18] dark:text-[#E2BF7D]">
                {isDevPreview
                  ? "Simulasi Lokal Kereta Santa (Tanpa Simpan Data)"
                  : "Kiriman Kereta Santa Nismara"}
              </p>
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                {stage === "ready"
                  ? "Kamu menangkap kereta Santa"
                  : stage === "opening"
                    ? "Membuka kotak kado..."
                    : stage === "revealed"
                      ? "Selamat, kamu mendapat kado!"
                      : stage === "error"
                        ? "Kado belum bisa dibuka"
                        : infoMessage?.title || "Hadiah Harian Santa"}
              </h2>
            </div>

            {stage !== "opening" && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup dialog hadiah Santa"
                className="shrink-0 inline-flex items-center justify-center w-9 h-9 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Interactive Hold-to-Open Luxury Gift Box Stage */}
          {(stage === "ready" || stage === "opening") && (
            <div
              ref={stageBoxRef}
              className="relative rounded-xl border border-[#D9B26F]/25 bg-gradient-to-b from-[#161B26] via-[#1C1418] to-[#12161F] px-4 py-6 flex flex-col items-center space-y-5 overflow-hidden"
            >
              {/* Dynamic radial spotlight behind the gift box (intensifies while holding) */}
              <div
                ref={auraGlowRef}
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-60 h-60 rounded-full transition-opacity duration-150"
                style={{
                  background:
                    "radial-gradient(circle, rgba(245,217,155,0.45) 0%, rgba(184,59,71,0.22) 45%, transparent 72%)",
                  opacity: 0.35 + holdProgress * 0.65,
                  transform: `translate(-50%, -56%) scale(${(0.9 + holdProgress * 0.42).toFixed(2)})`,
                }}
              />

              {/* Subtle golden corner sparkles inside velvet stage */}
              {AMBIENT_SPARKS.map((sp, idx) => (
                <svg
                  key={idx}
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                  className="pointer-events-none absolute text-[#F5D99B]"
                  style={{
                    top: sp.top,
                    left: sp.left,
                    right: sp.right,
                    bottom: sp.bottom,
                    width: sp.size,
                    height: sp.size,
                    opacity: 0.25 + holdProgress * 0.65,
                    transform: `scale(${(0.85 + holdProgress * 0.45).toFixed(2)})`,
                  }}
                >
                  <path
                    d="M8 0 L9.8 6.2 L16 8 L9.8 9.8 L8 16 L6.2 9.8 L0 8 L6.2 6.2 Z"
                    fill="currentColor"
                  />
                </svg>
              ))}

              <div className="relative flex items-center justify-center w-56 h-56">
                {/* Blinding golden burst at unwrap */}
                <div
                  ref={burstGlowRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute w-32 h-32 rounded-full opacity-0"
                  style={{
                    background:
                      "radial-gradient(circle, rgba(255,248,220,0.95) 0%, rgba(245,217,155,0.65) 45%, transparent 75%)",
                  }}
                />

                {/* Dual shockwave rings at unwrap */}
                <div
                  ref={shockRingRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute w-32 h-32 rounded-full border-2 border-[#F5D99B] opacity-0"
                />
                <div
                  ref={shockRing2Ref}
                  aria-hidden="true"
                  className="pointer-events-none absolute w-32 h-32 rounded-full border border-[#B83B47] opacity-0"
                />

                {/* 36-piece dual-wave confetti explosion layer */}
                <div
                  ref={confettiLayerRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible"
                >
                  {CONFETTI_PIECES.map((piece) =>
                    piece.shape === "star" ? (
                      <svg
                        key={piece.id}
                        data-confetti
                        viewBox="0 0 14 14"
                        className="absolute w-3.5 h-3.5 opacity-0"
                        style={{ color: piece.color }}
                      >
                        <path
                          d="M7 0 L8.7 5.3 L14 7 L8.7 8.7 L7 14 L5.3 8.7 L0 7 L5.3 5.3 Z"
                          fill="currentColor"
                        />
                      </svg>
                    ) : (
                      <span
                        key={piece.id}
                        data-confetti
                        className="absolute opacity-0"
                        style={{
                          width:
                            piece.shape === "ribbon"
                              ? "12px"
                              : piece.shape === "diamond"
                                ? "9px"
                                : "7px",
                          height:
                            piece.shape === "ribbon"
                              ? "4.5px"
                              : piece.shape === "diamond"
                                ? "9px"
                                : "7px",
                          backgroundColor: piece.color,
                          borderRadius: piece.shape === "dot" ? "9999px" : "2px",
                          transform:
                            piece.shape === "diamond" ? "rotate(45deg)" : undefined,
                        }}
                      />
                    )
                  )}
                </div>

                {/* Circular Hold Progress Gauge */}
                <svg
                  viewBox="0 0 216 216"
                  role="progressbar"
                  aria-label="Progres membuka kotak kado Santa"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={holdPct}
                  className="pointer-events-none absolute inset-0 w-full h-full -rotate-90"
                >
                  <defs>
                    <linearGradient id="santaHoldRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#F5D99B" />
                      <stop offset="55%" stopColor="#D9A94F" />
                      <stop offset="100%" stopColor="#E05263" />
                    </linearGradient>
                  </defs>
                  <circle
                    cx="108"
                    cy="108"
                    r={RING_RADIUS}
                    fill="none"
                    stroke="rgba(245,217,155,0.16)"
                    strokeWidth="4.5"
                  />
                  <circle
                    cx="108"
                    cy="108"
                    r={RING_RADIUS}
                    fill="none"
                    stroke="url(#santaHoldRingGrad)"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={ringOffset}
                    style={{
                      filter:
                        holdProgress > 0.1
                          ? "drop-shadow(0 0 6px rgba(245,217,155,0.65))"
                          : undefined,
                    }}
                  />
                </svg>

                {/* Interactive Hold Target */}
                <button
                  type="button"
                  disabled={stage === "opening"}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // Abaikan jika browser tidak mendukung pointer capture
                    }
                    startHold();
                  }}
                  onPointerUp={() => stopHold(false)}
                  onPointerCancel={() => stopHold(false)}
                  onContextMenu={(e) => e.preventDefault()}
                  onKeyDown={(e) => {
                    if ((e.key === " " || e.key === "Enter") && !e.repeat) {
                      e.preventDefault();
                      startHold();
                    }
                  }}
                  onKeyUp={(e) => {
                    if (e.key === " " || e.key === "Enter") {
                      e.preventDefault();
                      stopHold(false);
                    }
                  }}
                  onBlur={() => stopHold(false)}
                  aria-label="Tekan dan tahan untuk membuka kotak kado harian Santa"
                  className="relative z-10 flex items-center justify-center w-44 h-44 rounded-full touch-none select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5D99B] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161B26] disabled:cursor-default"
                >
                  <div
                    ref={giftWholeRef}
                    className="will-change-transform flex items-center justify-center"
                  >
                    <svg
                      width="148"
                      height="152"
                      viewBox="0 0 148 152"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                      aria-hidden="true"
                      className="overflow-visible drop-shadow-[0_14px_24px_rgba(0,0,0,0.55)]"
                    >
                      <defs>
                        {/* Velvet Crimson Box Body Gradient */}
                        <linearGradient id="giftVelvetBody" x1="20" y1="62" x2="128" y2="136" gradientUnits="userSpaceOnUse">
                          <stop offset="0%" stopColor="#C93B4B" />
                          <stop offset="52%" stopColor="#992130" />
                          <stop offset="100%" stopColor="#5D101B" />
                        </linearGradient>
                        {/* Velvet Crimson Lid Gradient */}
                        <linearGradient id="giftVelvetLid" x1="14" y1="42" x2="134" y2="68" gradientUnits="userSpaceOnUse">
                          <stop offset="0%" stopColor="#DE4C5D" />
                          <stop offset="55%" stopColor="#AE2B3A" />
                          <stop offset="100%" stopColor="#721622" />
                        </linearGradient>
                        {/* Metallic Champagne Gold Foil Ribbon */}
                        <linearGradient id="giftGoldFoil" x1="62" y1="40" x2="86" y2="136" gradientUnits="userSpaceOnUse">
                          <stop offset="0%" stopColor="#FFF5D6" />
                          <stop offset="32%" stopColor="#E6BE6C" />
                          <stop offset="68%" stopColor="#B88630" />
                          <stop offset="100%" stopColor="#F5D99B" />
                        </linearGradient>
                        {/* Gold Bow Loop Left */}
                        <linearGradient id="giftBowLeft" x1="36" y1="14" x2="72" y2="44" gradientUnits="userSpaceOnUse">
                          <stop offset="0%" stopColor="#FFF4D1" />
                          <stop offset="55%" stopColor="#DFB45F" />
                          <stop offset="100%" stopColor="#9E6E22" />
                        </linearGradient>
                        {/* Gold Bow Loop Right */}
                        <linearGradient id="giftBowRight" x1="76" y1="14" x2="112" y2="44" gradientUnits="userSpaceOnUse">
                          <stop offset="0%" stopColor="#FFF0C2" />
                          <stop offset="50%" stopColor="#CFA048" />
                          <stop offset="100%" stopColor="#8C5F19" />
                        </linearGradient>
                        {/* Inner Golden Seam Glow */}
                        <linearGradient id="giftSeamGlow" x1="22" y1="64" x2="126" y2="64" gradientUnits="userSpaceOnUse">
                          <stop offset="0%" stopColor="#F5D99B" stopOpacity="0.2" />
                          <stop offset="50%" stopColor="#FFFBEB" stopOpacity="1" />
                          <stop offset="100%" stopColor="#F5D99B" stopOpacity="0.2" />
                        </linearGradient>
                      </defs>

                      {/* Ground shadow */}
                      <ellipse
                        ref={giftShadowRef}
                        cx="74"
                        cy="141"
                        rx="48"
                        ry="8"
                        fill="#000000"
                        fillOpacity="0.45"
                        style={{ transformBox: "fill-box", transformOrigin: "center" }}
                      />

                      {/* Luxury Velvet Box Body */}
                      <g>
                        <rect
                          x="24"
                          y="64"
                          width="100"
                          height="72"
                          rx="10"
                          fill="url(#giftVelvetBody)"
                          stroke="#E2B660"
                          strokeWidth="1.6"
                        />
                        {/* Satin highlight bevel on left edge */}
                        <path
                          d="M32 66 H40 V134 H32 C28 134 26 131 26 127 V73 C26 69 28 66 32 66 Z"
                          fill="#FFFFFF"
                          fillOpacity="0.09"
                        />
                        {/* Deep shadow under lid lip */}
                        <rect
                          x="25"
                          y="64"
                          width="98"
                          height="10"
                          fill="#2D070D"
                          fillOpacity="0.42"
                        />
                        {/* Subtle gold diagonal pinstripe accent */}
                        <path
                          d="M25 112 L52 135 M96 135 L123 112"
                          stroke="#F5D99B"
                          strokeOpacity="0.18"
                          strokeWidth="1.2"
                        />
                        {/* Vertical Metallic Gold Ribbon */}
                        <rect x="64" y="64" width="20" height="72" fill="url(#giftGoldFoil)" />
                        <rect x="64" y="64" width="1.5" height="72" fill="#FFF7DF" fillOpacity="0.65" />
                        <rect x="82.5" y="64" width="1.5" height="72" fill="#7D5415" fillOpacity="0.55" />
                        {/* Horizontal Cross Ribbon */}
                        <rect x="24" y="93" width="100" height="14" fill="url(#giftGoldFoil)" fillOpacity="0.92" />
                        <rect x="24" y="93" width="100" height="1.5" fill="#FFF7DF" fillOpacity="0.55" />
                        {/* Embossed Pine-Green & Gold Medallion Crest */}
                        <circle
                          cx="74"
                          cy="100"
                          r="13.5"
                          fill="#173D32"
                          stroke="#F5D99B"
                          strokeWidth="2"
                        />
                        <circle
                          cx="74"
                          cy="100"
                          r="10"
                          fill="none"
                          stroke="#D9B26F"
                          strokeWidth="0.9"
                          strokeOpacity="0.7"
                        />
                        <path
                          d="M74 92 L76.2 97.8 L82 100 L76.2 102.2 L74 108 L71.8 102.2 L66 100 L71.8 97.8 Z"
                          fill="#FFF3D1"
                        />
                      </g>

                      {/* Inner Golden Light Seam (flares brighter while holding!) */}
                      <rect
                        ref={giftSeamRef}
                        x="22"
                        y="60"
                        width="104"
                        height="9"
                        rx="4.5"
                        fill="url(#giftSeamGlow)"
                        style={{ opacity: 0 }}
                      />

                      {/* Separate Luxury Lid + Silk Bow (rattles & flies off on open!) */}
                      <g
                        ref={giftLidRef}
                        style={{ transformBox: "fill-box", transformOrigin: "center" }}
                      >
                        {/* Flowing Ribbon Tails */}
                        <path
                          d="M68 41 L52 54 L59 56 L64 62 L73 44 Z"
                          fill="#C89B4D"
                          stroke="#F5D99B"
                          strokeWidth="0.9"
                        />
                        <path
                          d="M80 41 L96 54 L89 56 L84 62 L75 44 Z"
                          fill="#B88738"
                          stroke="#F5D99B"
                          strokeWidth="0.9"
                        />
                        {/* Layered Silk Bow Loops */}
                        <path
                          d="M73 41 C61 11 33 13 38 31 C42 42 59 44 72 42 Z"
                          fill="url(#giftBowLeft)"
                          stroke="#FFF3D1"
                          strokeWidth="1.2"
                        />
                        <path
                          d="M70 39 C62 21 44 21 46 31 C48 37 59 39 70 39 Z"
                          fill="#7D5415"
                          fillOpacity="0.32"
                        />
                        <path
                          d="M75 41 C87 11 115 13 110 31 C106 42 89 44 76 42 Z"
                          fill="url(#giftBowRight)"
                          stroke="#FFF3D1"
                          strokeWidth="1.2"
                        />
                        <path
                          d="M78 39 C86 21 104 21 102 31 C100 37 89 39 78 39 Z"
                          fill="#6B4610"
                          fillOpacity="0.35"
                        />
                        {/* Center Silk Knot */}
                        <rect
                          x="66.5"
                          y="32.5"
                          width="15"
                          height="13"
                          rx="6.5"
                          fill="#FFF3D1"
                          stroke="#B88630"
                          strokeWidth="1.4"
                        />
                        {/* Lid Cap */}
                        <rect
                          x="16"
                          y="42"
                          width="116"
                          height="24"
                          rx="7"
                          fill="url(#giftVelvetLid)"
                          stroke="#F5D99B"
                          strokeWidth="1.7"
                        />
                        {/* Top Gloss Highlight on Lid */}
                        <rect
                          x="20"
                          y="44"
                          width="108"
                          height="4.5"
                          rx="2.2"
                          fill="#FFFFFF"
                          fillOpacity="0.16"
                        />
                        {/* Lid Metallic Ribbon Band */}
                        <rect x="63" y="42" width="22" height="24" fill="url(#giftGoldFoil)" />
                        <rect x="63" y="42" width="1.5" height="24" fill="#FFF7DF" fillOpacity="0.7" />
                        <rect x="83.5" y="42" width="1.5" height="24" fill="#7D5415" fillOpacity="0.55" />
                      </g>
                    </svg>
                  </div>
                </button>
              </div>

              {/* Hold Status & Tactile Progress Bar */}
              <div className="relative z-10 w-full max-w-xs text-center space-y-2">
                <div className="flex items-center justify-between text-xs text-[#F5D99B]/90 font-medium px-0.5">
                  <span aria-live="polite">{holdPromptText}</span>
                  <span className="font-mono tabular-nums text-[#FFF3D1]">
                    {holdPct}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#D9B26F] via-[#F5D99B] to-[#E05263]"
                    style={{ width: `${holdPct}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-300/80">
                  {stage === "ready"
                    ? "Klik tahan, sentuh tahan di HP, atau tahan tombol Spasi."
                    : "Menyiapkan hadiah untuk akunmu..."}
                </p>
              </div>
            </div>
          )}

          {/* Choreographed Reward Reveal Stage */}
          {stage === "revealed" && claimedReward && (
            <div ref={revealPanelRef} className="space-y-4">
              <div
                className={`relative rounded-xl border ${TIER_META[claimedReward.tier].cardBorderClass} bg-muted/40 p-5 space-y-3 text-center overflow-hidden`}
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-12 left-1/2 -translate-x-1/2 w-52 h-28 rounded-full blur-2xl"
                  style={{ backgroundColor: TIER_META[claimedReward.tier].glowColor }}
                />

                <div
                  data-reveal="icon"
                  className="relative mx-auto w-14 h-14 rounded-2xl border border-[#D9B26F]/45 bg-card flex items-center justify-center shadow-md"
                >
                  <RewardKindIcon kind={claimedReward.kind} />
                </div>

                <div className="relative">
                  <span
                    data-reveal="badge"
                    className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-medium ${
                      TIER_META[claimedReward.tier].badgeClass
                    }`}
                  >
                    {TIER_META[claimedReward.tier].label}
                  </span>
                </div>

                <div
                  data-reveal="title"
                  className="relative text-xl font-semibold tracking-tight text-foreground"
                >
                  {claimedReward.label}
                </div>

                <p
                  data-reveal="item"
                  className="relative text-sm text-muted-foreground leading-relaxed"
                >
                  {claimedReward.detail}
                </p>

                {claimedReward.voucherCode && (
                  <div data-reveal="item" className="relative pt-1 flex justify-center">
                    <button
                      type="button"
                      onClick={() => handleCopyCode(claimedReward.voucherCode!)}
                      className="inline-flex items-center gap-2 min-h-[36px] rounded-md border border-border bg-background hover:bg-accent px-3 py-1.5 text-xs font-mono tabular-nums text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                    >
                      <span>Kode: {claimedReward.voucherCode}</span>
                      {copiedCode ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-sans font-medium">
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Tersalin</span>
                        </span>
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                )}
              </div>

              <p
                data-reveal="item"
                className="text-xs text-muted-foreground text-center flex items-center justify-center gap-1.5"
              >
                <CheckCircle2
                  className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {isDevPreview
                    ? "Mode simulasi lokal: hadiah ini tidak disimpan ke akun."
                    : "Hadiah sudah langsung masuk ke akunmu. Reset harian pukul 00:00 WIB."}
                </span>
              </p>

              <div data-reveal="item" className="flex flex-col sm:flex-row gap-2.5">
                {isDevPreview ? (
                  <button
                    type="button"
                    onClick={() => {
                      claimTriggeredRef.current = false;
                      holdProgressRef.current = 0;
                      setHoldProgress(0);
                      setClaimedReward(null);
                      setCopiedCode(false);
                      setReleasedEarly(false);
                      setStage("ready");
                    }}
                    className="flex-1 inline-flex items-center justify-center min-h-[44px] rounded-lg bg-[#1E4D3F] hover:bg-[#173D32] text-[#F8FAFC] px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    Buka Kado Lagi
                  </button>
                ) : (
                  <Link
                    href={claimedReward.destinationHref}
                    onClick={onClose}
                    className="flex-1 inline-flex items-center justify-center min-h-[44px] rounded-lg bg-[#1E4D3F] hover:bg-[#173D32] text-[#F8FAFC] px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {claimedReward.destinationLabel}
                  </Link>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center justify-center min-h-[44px] rounded-lg border border-border bg-background hover:bg-accent px-4 py-2.5 text-sm font-medium text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          )}

          {/* Error Stage */}
          {stage === "error" && modalError && (
            <div className="space-y-4">
              <div className="rounded-lg border border-destructive/35 bg-destructive/10 p-3.5 flex items-start gap-2.5 text-sm text-foreground">
                <AlertCircle
                  className="w-4 h-4 shrink-0 mt-0.5 text-destructive"
                  aria-hidden="true"
                />
                <span>{modalError}</span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                {!status.claimedToday && (
                  <button
                    type="button"
                    onClick={() => {
                      claimTriggeredRef.current = false;
                      holdProgressRef.current = 0;
                      setHoldProgress(0);
                      setModalError(null);
                      setStage("ready");
                    }}
                    className="flex-1 min-h-[44px] rounded-lg bg-[#1E4D3F] hover:bg-[#173D32] text-[#F8FAFC] px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer"
                  >
                    Coba Lagi
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 min-h-[44px] rounded-lg border border-border bg-background hover:bg-accent px-4 py-2.5 text-sm font-medium text-foreground transition-colors cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          )}

          {/* Info Stage */}
          {stage === "info" && infoMessage && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground leading-relaxed">
                {infoMessage.body}
              </p>
              <div className="flex flex-col sm:flex-row gap-2.5">
                {infoMessage.ctaHref && infoMessage.ctaLabel && (
                  <Link
                    href={infoMessage.ctaHref}
                    onClick={onClose}
                    className="flex-1 inline-flex items-center justify-center min-h-[44px] rounded-lg bg-[#1E4D3F] hover:bg-[#173D32] text-[#F8FAFC] px-4 py-2.5 text-sm font-medium transition-colors"
                  >
                    {infoMessage.ctaLabel}
                  </Link>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center justify-center min-h-[44px] rounded-lg border border-border bg-background hover:bg-accent px-4 py-2.5 text-sm font-medium text-foreground transition-colors cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
