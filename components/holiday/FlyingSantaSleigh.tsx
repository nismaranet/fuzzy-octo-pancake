"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import dynamic from "next/dynamic";
import { Gift } from "lucide-react";
import {
  playSantaChimeSound,
  playSantaDodgeSound,
  unlockHolidayAudio,
} from "@/lib/holidaySound";

const SantaGiftBoxModal = dynamic(() => import("./SantaGiftBoxModal"), {
  ssr: false,
});

export interface SantaStatus {
  loaded: boolean;
  active: boolean;
  inClaimWindow: boolean;
  isLoggedIn: boolean;
  isDriver: boolean;
  eligible: boolean;
  claimedToday: boolean;
  todayWib?: string;
  lastRewardLabel?: string | null;
}

const DODGE_QUIPS = [
  "Ho ho, hampir kena!",
  "Ups, terlalu cepat!",
  "Coba tangkap lagi!",
  "Kejar kereta Santa!",
];

const TRAIL_POOL_SIZE = 12;

interface TrailParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number; // 0..1
  size: number;
}

function SantaSleighArtwork({ dashing }: { dashing: boolean }) {
  return (
    <svg
      width="236"
      height="78"
      viewBox="0 0 236 78"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="overflow-visible drop-shadow-[0_10px_18px_rgba(0,0,0,0.48)]"
    >
      <defs>
        <linearGradient id="sleighHullGrad" x1="34" y1="36" x2="96" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D64052" />
          <stop offset="55%" stopColor="#9E2231" />
          <stop offset="100%" stopColor="#63111C" />
        </linearGradient>
        <linearGradient id="sleighGoldGrad" x1="28" y1="42" x2="104" y2="68" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF5D6" />
          <stop offset="45%" stopColor="#E6BE6C" />
          <stop offset="100%" stopColor="#A97926" />
        </linearGradient>
        <radialGradient id="rudolphGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FF4D6D" stopOpacity="0.95" />
          <stop offset="55%" stopColor="#F43F5E" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#F43F5E" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="lanternGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFF7CC" stopOpacity="0.95" />
          <stop offset="60%" stopColor="#F5C56A" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#F5C56A" stopOpacity="0" />
        </radialGradient>
      </defs>

      <style>{`
        @keyframes santaGallopA {
          0%, 100% { transform: rotate(-14deg); }
          50% { transform: rotate(16deg); }
        }
        @keyframes santaGallopB {
          0%, 100% { transform: rotate(15deg); }
          50% { transform: rotate(-15deg); }
        }
        @keyframes santaNosePulse {
          0%, 100% { opacity: 0.72; transform: scale(0.92); }
          50% { opacity: 1; transform: scale(1.25); }
        }
        @keyframes santaTwinkle {
          0%, 100% { opacity: 0.45; transform: scale(0.8); }
          50% { opacity: 1; transform: scale(1.2); }
        }
        @keyframes santaWave {
          0%, 100% { transform: rotate(-8deg); }
          50% { transform: rotate(18deg); }
        }
        .santa-leg-a { transform-box: fill-box; transform-origin: top center; animation: santaGallopA ${dashing ? "0.22s" : "0.48s"} ease-in-out infinite; }
        .santa-leg-b { transform-box: fill-box; transform-origin: top center; animation: santaGallopB ${dashing ? "0.22s" : "0.48s"} ease-in-out infinite; }
        .santa-nose-glow { transform-box: fill-box; transform-origin: center; animation: santaNosePulse 1.1s ease-in-out infinite; }
        .santa-star-a { transform-box: fill-box; transform-origin: center; animation: santaTwinkle 1.3s ease-in-out infinite; }
        .santa-star-b { transform-box: fill-box; transform-origin: center; animation: santaTwinkle 1.7s ease-in-out 0.45s infinite; }
        .santa-hand { transform-box: fill-box; transform-origin: bottom left; animation: santaWave 1.2s ease-in-out infinite; }
      `}</style>

      {/* Magic stardust behind sleigh */}
      <g className="santa-star-a">
        <path d="M12 34 L13.4 37.6 L17 39 L13.4 40.4 L12 44 L10.6 40.4 L7 39 L10.6 37.6 Z" fill="#FFF3D1" />
      </g>
      <g className="santa-star-b">
        <path d="M24 47 L25 49.5 L27.5 50.5 L25 51.5 L24 54 L23 51.5 L20.5 50.5 L23 49.5 Z" fill="#E6BE6C" />
      </g>
      <circle cx="6" cy="49" r="1.9" fill="#F5D99B" fillOpacity="0.8" />
      <circle cx="19" cy="31" r="1.5" fill="#FFF7DF" fillOpacity="0.7" />
      <circle cx="29" cy="40" r="1.4" fill="#E6BE6C" fillOpacity="0.65" />

      {/* Ornate Golden Runners (Skis) */}
      <path
        d="M32 63 H89 C97 63 102 57 99 50 C97.5 47 94 47 93 50"
        stroke="url(#sleighGoldGrad)"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path d="M46 63 L49 54 M76 63 L75 54" stroke="#C89F59" strokeWidth="2.2" strokeLinecap="round" />

      {/* Overflowing Velvet Gift Sack behind Santa */}
      <path
        d="M36 44 C32 33 39 24 49 26 C55 27 58 35 56 44 Z"
        fill="#7C5114"
        stroke="#E2B660"
        strokeWidth="1.2"
      />
      <rect x="38" y="23" width="9" height="8" rx="1.5" fill="#1E4D3F" stroke="#F5D99B" strokeWidth="1" />
      <path d="M42.5 23 V31" stroke="#F5D99B" strokeWidth="1.1" />
      <rect x="46" y="20" width="8" height="8" rx="1.5" fill="#C63A4B" stroke="#FFF3D1" strokeWidth="1" />
      <path d="M50 20 V28" stroke="#FFF3D1" strokeWidth="1.1" />

      {/* Santa Clause waving */}
      <g>
        <path d="M54 45 C54 34 61 29 68 31 C73 33 74 39 73 46 Z" fill="#B82B3B" />
        {/* White coat trim */}
        <path d="M64 31 V45" stroke="#F8FAFC" strokeWidth="2.1" strokeLinecap="round" />
        {/* Waving arm */}
        <g className="santa-hand">
          <path d="M67 35 L75 26" stroke="#B82B3B" strokeWidth="3.4" strokeLinecap="round" />
          <circle cx="76" cy="25" r="2.2" fill="#F8FAFC" />
        </g>
        {/* Face & fluffy beard */}
        <circle cx="64.5" cy="25.5" r="4.8" fill="#FAD7BA" />
        <path d="M60.5 27.5 C61.5 33 68.5 33 69.5 27.5 C67 29.5 62.5 29.5 60.5 27.5 Z" fill="#F8FAFC" />
        {/* Crimson Santa hat */}
        <path d="M59.5 23 C61 15 68 15.5 69.5 23 Z" fill="#C63A4B" />
        <path d="M58.5 23 H70.5" stroke="#F8FAFC" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="57.5" cy="18.5" r="2.3" fill="#F8FAFC" />
      </g>

      {/* Sculpted Crimson & Gold Sleigh Hull */}
      <path
        d="M32 42 C32 53 41 56 56 56 H82 C90 56 95 49 93 40 C88 45 81 46 74 45 H46 C39 45 35 43 32 42 Z"
        fill="url(#sleighHullGrad)"
        stroke="url(#sleighGoldGrad)"
        strokeWidth="1.7"
      />
      {/* Gold flourish scroll on sleigh side */}
      <path
        d="M41 50 C52 52 67 52 81 49 C85 48 88 45 87 43"
        stroke="#F5D99B"
        strokeWidth="1.2"
        strokeOpacity="0.85"
        strokeLinecap="round"
      />
      {/* Warm hanging lantern on sleigh bow */}
      <circle cx="95" cy="43" r="6.5" fill="url(#lanternGlow)" />
      <circle cx="95" cy="43" r="2.2" fill="#FFF7CC" stroke="#D9A94F" strokeWidth="0.9" />

      {/* Golden Harness Reins */}
      <path d="M74 37 Q114 43 148 34" stroke="#E6BE6C" strokeWidth="1.25" strokeOpacity="0.88" />
      <path d="M74 39 Q138 46 198 30" stroke="#F5D99B" strokeWidth="1.25" strokeOpacity="0.88" />

      {/* Reindeer 1 (Back) */}
      <g transform="translate(118, 24)">
        {/* Animated Legs */}
        <path className="santa-leg-a" d="M12 22 L6 34" stroke="#9B6E43" strokeWidth="2.5" strokeLinecap="round" />
        <path className="santa-leg-b" d="M15 22 L19 34" stroke="#855A34" strokeWidth="2.4" strokeLinecap="round" />
        <path className="santa-leg-b" d="M27 22 L23 34" stroke="#855A34" strokeWidth="2.4" strokeLinecap="round" />
        <path className="santa-leg-a" d="M29 22 L36 33" stroke="#9B6E43" strokeWidth="2.5" strokeLinecap="round" />
        {/* Body & Neck */}
        <ellipse cx="20" cy="20" rx="11" ry="5.2" fill="#8C6038" />
        <path d="M27 18 C31 14 32 10 36 9 C39 8.5 42 10.5 41 12.5 C40 14 36 14.5 34 16 L30 22" fill="#8C6038" />
        <circle cx="37.5" cy="11" r="3.4" fill="#9B6E43" />
        {/* Golden Antlers */}
        <path d="M35.5 8 L32 1 M34 5 L29.5 4 M37 8 L38.5 1.5" stroke="#E6BE6C" strokeWidth="1.35" strokeLinecap="round" />
        {/* Festive Bell Collar */}
        <path d="M30.5 15 L35.5 17.5" stroke="#C63A4B" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="34.5" cy="18.2" r="1.4" fill="#F5D99B" />
      </g>

      {/* Reindeer 2 (Lead Rudolph with glowing pulsing nose) */}
      <g transform="translate(172, 19)">
        {/* Animated Legs */}
        <path className="santa-leg-b" d="M12 22 L6 34" stroke="#AD7D4F" strokeWidth="2.5" strokeLinecap="round" />
        <path className="santa-leg-a" d="M15 22 L19 34" stroke="#91633B" strokeWidth="2.4" strokeLinecap="round" />
        <path className="santa-leg-a" d="M27 22 L23 34" stroke="#91633B" strokeWidth="2.4" strokeLinecap="round" />
        <path className="santa-leg-b" d="M29 22 L37 33" stroke="#AD7D4F" strokeWidth="2.5" strokeLinecap="round" />
        {/* Body & Neck */}
        <ellipse cx="20" cy="20" rx="11.5" ry="5.3" fill="#9D6F43" />
        <path d="M27 18 C31 14 32 10 36 9 C39 8.5 42 10.5 41 12.5 C40 14 36 14.5 34 16 L30 22" fill="#9D6F43" />
        <circle cx="38" cy="11" r="3.5" fill="#B18152" />
        {/* Golden Antlers */}
        <path d="M36 8 L32.5 1 M34.5 5 L30 4 M37.5 8 L39.5 1.5" stroke="#F5D99B" strokeWidth="1.4" strokeLinecap="round" />
        {/* Festive Bell Collar */}
        <path d="M31 15 L36 17.5" stroke="#C63A4B" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="35" cy="18.2" r="1.5" fill="#FFF3D1" />
        {/* Pulsing Rudolph Crimson Nose Beacon */}
        <circle className="santa-nose-glow" cx="42.5" cy="12" r="7" fill="url(#rudolphGlow)" />
        <circle cx="42.5" cy="12" r="2.2" fill="#FF3B5C" />
        <circle cx="41.8" cy="11.3" r="0.7" fill="#FFF5F7" />
      </g>
    </svg>
  );
}

export default function FlyingSantaSleigh({
  status,
  summonSignal,
  soundEnabled,
  previewMode = false,
  previewTier = null,
  onStatusChange,
  onTriggerFireworks,
}: {
  status: SantaStatus;
  summonSignal: number;
  soundEnabled: boolean;
  previewMode?: boolean;
  previewTier?: string | null;
  onStatusChange: (next: Partial<SantaStatus>) => void;
  onTriggerFireworks: () => void;
}) {
  const [flying, setFlying] = useState(false);
  const [direction, setDirection] = useState<"ltr" | "rtl">("ltr");
  const [dashing, setDashing] = useState(false);
  const [dodgeQuip, setDodgeQuip] = useState<string | null>(null);
  const [dodgesLeft, setDodgesLeft] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);

  // Refs for zero-rerender 60fps physics & trail rendering
  const sleighWrapRef = useRef<HTMLDivElement | null>(null);
  const trailRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const trailPoolRef = useRef<TrailParticle[]>(
    Array.from({ length: TRAIL_POOL_SIZE }, () => ({
      x: -999,
      y: -999,
      vx: 0,
      vy: 0,
      life: 0,
      size: 4,
    }))
  );
  const trailCursorRef = useRef(0);
  const lastTrailSpawnRef = useRef(0);

  const flyingRef = useRef(false);
  flyingRef.current = flying;
  const modalOpenRef = useRef(false);
  modalOpenRef.current = modalOpen;
  const eligibleRef = useRef(status.eligible);
  eligibleRef.current = status.eligible;
  const dodgesLeftRef = useRef(0);
  const lastDodgeAtRef = useRef(0);
  const hoveredRef = useRef(false);
  const quipTimerRef = useRef<number | null>(null);
  const dashTimerRef = useRef<number | null>(null);

  // Flight kinematics state (mutated inside RAF, zero React re-renders)
  const kinRef = useRef({
    x: -260,
    y: 160,
    baseY: 160,
    dir: "ltr" as "ltr" | "rtl",
    phase: 0,
    swoopAmp: 42,
    swoopFreq: 0.018,
    dashActive: false,
    dashStartAt: 0,
    dashDuration: 420,
    dashFromX: 0,
    dashFromY: 0,
    dashToX: 0,
    dashToY: 0,
    lastX: -260,
    lastY: 160,
  });

  const showQuip = useCallback((text: string) => {
    setDodgeQuip(text);
    if (quipTimerRef.current !== null) {
      window.clearTimeout(quipTimerRef.current);
    }
    quipTimerRef.current = window.setTimeout(() => {
      setDodgeQuip(null);
      quipTimerRef.current = null;
    }, 1500);
  }, []);

  const spawnTrailBurst = useCallback((cx: number, cy: number, count: number) => {
    const pool = trailPoolRef.current;
    for (let i = 0; i < count; i++) {
      const idx = trailCursorRef.current % TRAIL_POOL_SIZE;
      trailCursorRef.current += 1;
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.2 + Math.random() * 2.8;
      pool[idx] = {
        x: cx + (Math.random() - 0.5) * 26,
        y: cy + (Math.random() - 0.5) * 18,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.4,
        life: 1,
        size: 4 + Math.random() * 4.5,
      };
    }
  }, []);

  const startFlight = useCallback((forceLtr = false) => {
    const dir: "ltr" | "rtl" = forceLtr ? "ltr" : Math.random() > 0.5 ? "ltr" : "rtl";
    const w = typeof window !== "undefined" ? window.innerWidth : 1280;
    const h = typeof window !== "undefined" ? window.innerHeight : 800;

    const minY = 92;
    const maxY = Math.max(minY + 60, Math.min(h * 0.42, h - 220));
    const startY = minY + Math.random() * (maxY - minY);
    const startX = dir === "ltr" ? -260 : w + 40;

    // 1 or 2 playful dodges per flight when eligible
    const dodgeQuota = eligibleRef.current ? (Math.random() < 0.55 ? 2 : 1) : 0;
    dodgesLeftRef.current = dodgeQuota;
    setDodgesLeft(dodgeQuota);
    setDodgeQuip(null);
    setDashing(false);
    hoveredRef.current = false;
    trailPoolRef.current.forEach((p) => {
      p.life = 0;
    });

    kinRef.current = {
      x: startX,
      y: startY,
      baseY: startY,
      dir,
      phase: Math.random() * Math.PI * 2,
      swoopAmp: h < 640 ? 24 : 38 + Math.random() * 22,
      swoopFreq: 0.016 + Math.random() * 0.008,
      dashActive: false,
      dashStartAt: 0,
      dashDuration: 420,
      dashFromX: startX,
      dashFromY: startY,
      dashToX: startX,
      dashToY: startY,
      lastX: startX,
      lastY: startY,
    };

    setDirection(dir);
    setFlying(true);
  }, []);

  const triggerPlayfulDodge = useCallback(() => {
    const now = performance.now();
    if (
      !eligibleRef.current ||
      modalOpenRef.current ||
      dodgesLeftRef.current <= 0 ||
      now - lastDodgeAtRef.current < 520
    ) {
      return false;
    }

    lastDodgeAtRef.current = now;
    dodgesLeftRef.current -= 1;
    setDodgesLeft(dodgesLeftRef.current);

    unlockHolidayAudio();
    if (soundEnabled) {
      playSantaDodgeSound(0.18);
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    const sleighW = 240;
    const padX = 28;
    const minX = padX;
    const maxX = Math.max(minX + 40, w - sleighW - padX);
    const minY = 90;
    const maxY = Math.max(minY + 80, Math.min(h * 0.58, h - 190));

    const k = kinRef.current;

    // Pick a playful new spot clearly separated from current spot, staying inside viewport
    let targetX = k.x + (k.dir === "ltr" ? 1 : -1) * Math.min(240, w * 0.28);
    if (targetX < minX || targetX > maxX) {
      // Flip direction and swoop back toward center-opposite side!
      const nextDir: "ltr" | "rtl" = k.dir === "ltr" ? "rtl" : "ltr";
      k.dir = nextDir;
      setDirection(nextDir);
      targetX =
        nextDir === "ltr"
          ? minX + (maxX - minX) * (0.2 + Math.random() * 0.3)
          : minX + (maxX - minX) * (0.5 + Math.random() * 0.3);
    }
    targetX = Math.max(minX, Math.min(maxX, targetX));

    // Jump vertically away from current band so the dodge feels nimble
    const midY = (minY + maxY) / 2;
    const targetY =
      k.y < midY
        ? midY + Math.random() * (maxY - midY)
        : minY + Math.random() * (midY - minY);

    // Burst golden stardust from departure point
    spawnTrailBurst(k.x + 110, k.y + 40, 8);

    k.dashActive = true;
    k.dashStartAt = now;
    k.dashDuration = 380;
    k.dashFromX = k.x;
    k.dashFromY = k.y;
    k.dashToX = targetX;
    k.dashToY = targetY;
    k.baseY = targetY;

    setDashing(true);
    if (dashTimerRef.current !== null) {
      window.clearTimeout(dashTimerRef.current);
    }
    dashTimerRef.current = window.setTimeout(() => {
      setDashing(false);
      dashTimerRef.current = null;
    }, 460);

    const quip =
      dodgesLeftRef.current === 0
        ? "Satu lagi, pasti kena!"
        : DODGE_QUIPS[Math.floor(Math.random() * DODGE_QUIPS.length)];
    showQuip(quip);

    return true;
  }, [showQuip, soundEnabled, spawnTrailBurst]);

  // Initial pass & periodic schedule
  useEffect(() => {
    const firstDelay =
      process.env.NODE_ENV === "development" && previewMode ? 550 : 3200;
    const firstTimer = window.setTimeout(() => {
      startFlight(true);
    }, firstDelay);

    const interval = window.setInterval(() => {
      if (!flyingRef.current && !modalOpenRef.current) {
        startFlight(false);
      }
    }, 28000);

    return () => {
      window.clearTimeout(firstTimer);
      window.clearInterval(interval);
      if (quipTimerRef.current !== null) window.clearTimeout(quipTimerRef.current);
      if (dashTimerRef.current !== null) window.clearTimeout(dashTimerRef.current);
    };
  }, [startFlight, previewMode]);

  // Manual summon from WinterDispatchWidget
  useEffect(() => {
    if (summonSignal > 0) {
      startFlight(true);
    }
  }, [summonSignal, startFlight]);

  // Zero-rerender 60fps swooping flight + pitch banking + stardust trail
  useEffect(() => {
    if (!flying) return;

    let animId = 0;

    const step = (now: number) => {
      const k = kinRef.current;
      const w = window.innerWidth;
      const baseSpeed = w < 640 ? 1.85 : 2.45;
      // Polite slow-down when hovered AND no dodges left so the final catch is effortless
      const speedMul =
        hoveredRef.current && dodgesLeftRef.current === 0 ? 0.22 : 1;

      if (!modalOpenRef.current) {
        if (k.dashActive) {
          const t = Math.min(1, (now - k.dashStartAt) / k.dashDuration);
          // Smooth quintic ease-out with slight upward arc during dodge
          const eased = 1 - Math.pow(1 - t, 3);
          const arcLift = Math.sin(t * Math.PI) * -32;
          k.x = k.dashFromX + (k.dashToX - k.dashFromX) * eased;
          k.y = k.dashFromY + (k.dashToY - k.dashFromY) * eased + arcLift;
          if (t >= 1) {
            k.dashActive = false;
            k.baseY = k.dashToY;
            k.phase = 0;
          }
        } else {
          k.phase += k.swoopFreq * speedMul;
          k.x += (k.dir === "ltr" ? baseSpeed : -baseSpeed) * speedMul;
          // Graceful double-harmonic swoop across the sky
          const wave =
            Math.sin(k.phase) * k.swoopAmp +
            Math.sin(k.phase * 2.35) * (k.swoopAmp * 0.22);
          k.y = Math.max(76, k.baseY + wave);

          if ((k.dir === "ltr" && k.x > w + 70) || (k.dir === "rtl" && k.x < -290)) {
            setFlying(false);
            return;
          }
        }
      }

      // Compute banking pitch angle from real velocity vector
      const vx = k.x - k.lastX;
      const vy = k.y - k.lastY;
      k.lastX = k.x;
      k.lastY = k.y;

      const rawPitch = Math.atan2(vy, Math.max(1.5, Math.abs(vx))) * (180 / Math.PI);
      const clampedPitch = Math.max(-16, Math.min(16, rawPitch * 0.72));
      const signedPitch = k.dir === "ltr" ? clampedPitch : -clampedPitch;

      if (sleighWrapRef.current) {
        sleighWrapRef.current.style.transform = `translate3d(${k.x.toFixed(1)}px, ${k.y.toFixed(1)}px, 0) rotate(${signedPitch.toFixed(1)}deg)`;
      }

      // Emit golden stardust trail particles behind the sleigh
      const trailGap = k.dashActive ? 30 : 95;
      if (!modalOpenRef.current && now - lastTrailSpawnRef.current >= trailGap) {
        lastTrailSpawnRef.current = now;
        const pool = trailPoolRef.current;
        const idx = trailCursorRef.current % TRAIL_POOL_SIZE;
        trailCursorRef.current += 1;
        const tailX = k.dir === "ltr" ? k.x + 26 : k.x + 210;
        const tailY = k.y + 44 + (Math.random() - 0.5) * 14;
        pool[idx] = {
          x: tailX,
          y: tailY,
          vx: (k.dir === "ltr" ? -0.7 : 0.7) + (Math.random() - 0.5) * 0.5,
          vy: 0.25 + Math.random() * 0.45,
          life: 1,
          size: k.dashActive ? 5 + Math.random() * 4 : 3.2 + Math.random() * 3,
        };
      }

      // Update trail DOM nodes directly
      const pool = trailPoolRef.current;
      for (let i = 0; i < TRAIL_POOL_SIZE; i++) {
        const p = pool[i];
        const el = trailRefs.current[i];
        if (!el) continue;
        if (p.life <= 0) {
          el.style.opacity = "0";
          continue;
        }
        p.x += p.vx;
        p.y += p.vy;
        p.life = Math.max(0, p.life - 0.024);
        el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) scale(${(0.4 + p.life * 0.85).toFixed(2)})`;
        el.style.opacity = (p.life * 0.9).toFixed(2);
        el.style.width = `${p.size.toFixed(1)}px`;
        el.style.height = `${p.size.toFixed(1)}px`;
      }

      animId = requestAnimationFrame(step);
    };

    animId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(animId);
  }, [flying]);

  const handleCatchSanta = (e: React.MouseEvent<HTMLButtonElement>) => {
    // Keyboard activation (detail === 0) always catches directly for WCAG accessibility
    const isKeyboard = e.detail === 0;
    if (!isKeyboard && triggerPlayfulDodge()) {
      return;
    }

    unlockHolidayAudio();
    if (soundEnabled) {
      playSantaChimeSound(0.2);
    }
    setDodgeQuip(null);
    hoveredRef.current = false;
    setModalOpen(true);
  };

  return (
    <>
      {/* Magic Golden Stardust Trail Pool */}
      {flying && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[64] pointer-events-none overflow-hidden"
        >
          {Array.from({ length: TRAIL_POOL_SIZE }).map((_, idx) => (
            <span
              key={idx}
              ref={(el) => {
                trailRefs.current[idx] = el;
              }}
              className="fixed left-0 top-0 rounded-full opacity-0 will-change-transform"
              style={{
                background:
                  idx % 3 === 0
                    ? "#FFF7DF"
                    : idx % 3 === 1
                      ? "#F5D99B"
                      : "#E05263",
                boxShadow: "0 0 8px rgba(245, 217, 155, 0.85)",
              }}
            />
          ))}
        </div>
      )}

      {/* Flying Santa Sleigh */}
      {flying && (
        <div
          ref={sleighWrapRef}
          style={{
            transform: `translate3d(${kinRef.current.x}px, ${kinRef.current.y}px, 0)`,
          }}
          className="fixed left-0 top-0 z-[65] pointer-events-none will-change-transform"
        >
          <button
            type="button"
            onClick={handleCatchSanta}
            onPointerEnter={(e) => {
              hoveredRef.current = true;
              // On desktop mouse, playfully dodge when cursor tries to hover/grab!
              if (e.pointerType === "mouse") {
                triggerPlayfulDodge();
              }
            }}
            onPointerLeave={() => {
              hoveredRef.current = false;
            }}
            onFocus={() => {
              hoveredRef.current = true;
            }}
            onBlur={() => {
              hoveredRef.current = false;
            }}
            aria-label={
              status.eligible
                ? "Klik kereta Santa untuk buka kotak hadiah harian driver"
                : "Klik kereta Santa untuk informasi hadiah harian"
            }
            className="pointer-events-auto group relative flex flex-col items-center p-1.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5D99B] cursor-pointer transition-transform hover:scale-105"
          >
            {/* Cheeky Dodge Speech Bubble */}
            {dodgeQuip && (
              <span className="mb-1 inline-flex items-center rounded-full border border-[#F5D99B]/70 bg-[#181216]/95 text-[#FFF5D6] shadow-lg px-3 py-1 text-xs font-semibold whitespace-nowrap">
                {dodgeQuip}
              </span>
            )}

            <div
              style={{
                transform: direction === "rtl" ? "scaleX(-1)" : undefined,
              }}
            >
              <SantaSleighArtwork dashing={dashing} />
            </div>

            {status.eligible && (
              <span className="mt-0.5 inline-flex items-center gap-1.5 rounded-full border border-[#D9B26F]/65 bg-card/95 text-foreground shadow-md px-3 py-1 text-xs font-medium whitespace-nowrap">
                <Gift
                  className="w-3.5 h-3.5 text-[#9A6A1D] dark:text-[#E2BF7D]"
                  aria-hidden="true"
                />
                <span>
                  {dodgesLeft > 0
                    ? "Tangkap Kereta Santa!"
                    : "Klik Santa: Hadiah Harian"}
                </span>
              </span>
            )}
          </button>
        </div>
      )}

      {/* Interactive Hold-to-Open Gift Box Modal (lazy-loaded with Anime.js) */}
      {modalOpen && (
        <SantaGiftBoxModal
          status={status}
          soundEnabled={soundEnabled}
          previewMode={previewMode}
          previewTier={previewTier}
          onClose={() => setModalOpen(false)}
          onStatusChange={onStatusChange}
          onTriggerFireworks={onTriggerFireworks}
        />
      )}
    </>
  );
}
