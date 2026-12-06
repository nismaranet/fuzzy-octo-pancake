"use client";

let sharedCtx: AudioContext | null = null;
let sharedNoiseBuffer: AudioBuffer | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedCtx) {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === "suspended") {
    sharedCtx.resume().catch(() => null);
  }
  return sharedCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (sharedNoiseBuffer && sharedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return sharedNoiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 1.4);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  sharedNoiseBuffer = buffer;
  return buffer;
}

/**
 * Harus dipanggil di dalam event handler klik user agar AudioContext unlocked oleh browser.
 */
export function unlockHolidayAudio(): void {
  getAudioContext();
}

/**
 * Suara peluncuran roket kembang api (desis naik + siulan tipis).
 */
export function playFireworkLaunchSound(volume = 0.22): void {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== "running") return;

  const now = ctx.currentTime;
  const duration = 0.42;

  // 1. Soft rising whoosh (bandpass noise)
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = "bandpass";
  bandpass.Q.setValueAtTime(2.6, now);
  bandpass.frequency.setValueAtTime(520, now);
  bandpass.frequency.exponentialRampToValueAtTime(2400, now + duration);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.001, now);
  noiseGain.gain.linearRampToValueAtTime(volume * 0.55, now + 0.08);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

  noise.connect(bandpass);
  bandpass.connect(noiseGain);
  noiseGain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + duration + 0.02);

  // 2. Subtle rocket whistle (sine sweep)
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(420 + Math.random() * 110, now);
  osc.frequency.exponentialRampToValueAtTime(1480 + Math.random() * 240, now + duration * 0.92);

  const oscGain = ctx.createGain();
  oscGain.gain.setValueAtTime(0.0001, now);
  oscGain.gain.linearRampToValueAtTime(volume * 0.14, now + 0.06);
  oscGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(oscGain);
  oscGain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/**
 * Suara ledakan kembang api (dentuman bass + letupan udara + gemeretak percikan).
 */
export function playFireworkBurstSound(volume = 0.34): void {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== "running") return;

  const now = ctx.currentTime;

  // 1. Deep resonant thump / boom
  const boomOsc = ctx.createOscillator();
  boomOsc.type = "sine";
  boomOsc.frequency.setValueAtTime(142 + Math.random() * 24, now);
  boomOsc.frequency.exponentialRampToValueAtTime(34, now + 0.32);

  const boomGain = ctx.createGain();
  boomGain.gain.setValueAtTime(volume * 0.85, now);
  boomGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

  boomOsc.connect(boomGain);
  boomGain.connect(ctx.destination);
  boomOsc.start(now);
  boomOsc.stop(now + 0.38);

  // 2. Explosion air crack (lowpass filtered noise burst)
  const burstNoise = ctx.createBufferSource();
  burstNoise.buffer = getNoiseBuffer(ctx);

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.setValueAtTime(1850, now);
  lowpass.frequency.exponentialRampToValueAtTime(220, now + 0.58);

  const burstGain = ctx.createGain();
  burstGain.gain.setValueAtTime(volume * 0.72, now);
  burstGain.gain.exponentialRampToValueAtTime(0.001, now + 0.62);

  burstNoise.connect(lowpass);
  lowpass.connect(burstGain);
  burstGain.connect(ctx.destination);
  burstNoise.start(now);
  burstNoise.stop(now + 0.65);

  // 3. Staggered sparkling crackle tails
  const crackleCount = 7;
  for (let i = 0; i < crackleCount; i++) {
    const offset = 0.14 + Math.random() * 0.62;
    const crackLen = 0.035 + Math.random() * 0.035;
    const cSrc = ctx.createBufferSource();
    cSrc.buffer = getNoiseBuffer(ctx);

    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.setValueAtTime(2600 + Math.random() * 1800, now + offset);

    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.0001, now + offset);
    cGain.gain.linearRampToValueAtTime(volume * (0.14 + Math.random() * 0.12), now + offset + 0.005);
    cGain.gain.exponentialRampToValueAtTime(0.0001, now + offset + crackLen);

    cSrc.connect(hp);
    hp.connect(cGain);
    cGain.connect(ctx.destination);
    cSrc.start(now + offset, Math.random() * 0.5, crackLen + 0.01);
  }
}

/**
 * Lonceng hangat kereta Santa saat membuka kado harian.
 */
export function playSantaChimeSound(volume = 0.18): void {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== "running") return;

  const now = ctx.currentTime;
  const notes = [783.99, 987.77, 1174.66, 1567.98]; // G5, B5, D6, G6

  notes.forEach((freq, idx) => {
    const start = now + idx * 0.075;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, start);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(volume * 0.55, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.52);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.55);
  });
}

/**
 * Efek suara zip + gemerincing lonceng singkat saat kereta Santa menghindar.
 */
export function playSantaDodgeSound(volume = 0.16): void {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== "running") return;

  const now = ctx.currentTime;

  // Quick playful rising swoop
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(520, now);
  osc.frequency.exponentialRampToValueAtTime(1180, now + 0.14);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume * 0.45, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.2);

  // Two bright sleigh-bell pings
  [1318.51, 1760].forEach((freq, idx) => {
    const start = now + 0.04 + idx * 0.055;
    const bell = ctx.createOscillator();
    bell.type = "triangle";
    bell.frequency.setValueAtTime(freq, start);

    const bGain = ctx.createGain();
    bGain.gain.setValueAtTime(0.0001, start);
    bGain.gain.linearRampToValueAtTime(volume * 0.38, start + 0.01);
    bGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.24);

    bell.connect(bGain);
    bGain.connect(ctx.destination);
    bell.start(start);
    bell.stop(start + 0.26);
  });
}

/**
 * Bunyi ketukan/tegangan bernada naik saat driver menahan kotak kado Santa.
 */
export function playGiftHoldTickSound(progress: number, volume = 0.13): void {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== "running") return;

  const clamped = Math.max(0, Math.min(1, progress));
  const now = ctx.currentTime;
  const freq = 420 + clamped * 580;

  const osc = ctx.createOscillator();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(freq, now);
  osc.frequency.exponentialRampToValueAtTime(freq * 1.12, now + 0.055);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume * (0.45 + clamped * 0.45), now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.1);
}

/**
 * Efek letupan pita + fanfare selebrasi saat kotak kado Santa terbuka.
 */
export function playGiftUnwrapSound(
  tier: "common" | "uncommon" | "rare" | "epic" | "jackpot",
  volume = 0.22
): void {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== "running") return;

  const now = ctx.currentTime;

  // 1. Crisp ribbon pop (bass thump + brief noise snap)
  const popOsc = ctx.createOscillator();
  popOsc.type = "sine";
  popOsc.frequency.setValueAtTime(220, now);
  popOsc.frequency.exponentialRampToValueAtTime(58, now + 0.14);

  const popGain = ctx.createGain();
  popGain.gain.setValueAtTime(volume * 0.75, now);
  popGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

  popOsc.connect(popGain);
  popGain.connect(ctx.destination);
  popOsc.start(now);
  popOsc.stop(now + 0.18);

  const snap = ctx.createBufferSource();
  snap.buffer = getNoiseBuffer(ctx);
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.setValueAtTime(1600, now);

  const snapGain = ctx.createGain();
  snapGain.gain.setValueAtTime(volume * 0.42, now);
  snapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);

  snap.connect(hp);
  hp.connect(snapGain);
  snapGain.connect(ctx.destination);
  snap.start(now, 0, 0.09);

  // 2. Celebratory chord arpeggio scaled by rarity tier
  const notes =
    tier === "jackpot"
      ? [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093.0]
      : tier === "epic" || tier === "rare"
        ? [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98]
        : [523.25, 659.25, 783.99, 1046.5];

  const stepSec = tier === "jackpot" ? 0.058 : 0.068;
  const sustainSec = tier === "jackpot" ? 0.9 : tier === "epic" ? 0.75 : 0.56;

  notes.forEach((freq, idx) => {
    const start = now + 0.04 + idx * stepSec;
    const osc = ctx.createOscillator();
    osc.type = idx >= notes.length - 2 ? "sine" : "triangle";
    osc.frequency.setValueAtTime(freq, start);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(volume * 0.48, start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, start + sustainSec);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + sustainSec + 0.04);
  });
}
