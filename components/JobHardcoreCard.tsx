import React from "react";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Flame,
  Star,
  XCircle,
} from "lucide-react";

export interface JobHardcoreCardProps {
  isHardcore: boolean;
  isCompleted: boolean;
  isSpecialContract: boolean;
  isCoach: boolean;
  isRoadTrip: boolean;
  hardcoreRating: number;
  hardcorePoints: number;
  hardcoreBonusNc: number;
  deliveryRating?: {
    distanceStars?: number;
    massStars?: number;
    damageStars?: number;
    fuelStars?: number;
    finesStars?: number;
    totalStars?: number;
  } | null;
  hardcoreStats?: {
    fuelEconomyL100?: number;
    speedingSeconds?: number;
    restOverdueMinutes?: number;
    isLate?: boolean;
    maxDamagePct?: number;
    comfortScore?: number;
    passengerSatisfaction?: number;
    punctualityRate?: number;
    coachServiceScore?: number;
    harshGForcePenalty?: boolean;
  } | null;
  comfort?: {
    comfortScore?: number;
    score?: number;
    harshBrakingCount?: number;
    sharpTurnCount?: number;
    hardAccelCount?: number;
  } | null;
  hardcoreDisqualifyReason?: string | null;
  hardcoreSettingsAtStart?: Record<string, boolean> | null;
  hardcoreSettingsAtFinish?: Record<string, boolean> | null;
  distanceKm: number;
  cargoMass: number;
  maxDamagePct: number;
  fuelUsedL: number;
  finesCount: number;
  statsType?: string | null;
}

function translateDisqualifySegment(raw: string): string {
  const text = raw.trim();
  if (!text) return "";
  const low = text.toLowerCase();

  if (low.includes("0 stars") || low.includes("0 bintang")) {
    return "Penilaian akhir Hardcore mencapai 0 bintang akibat performa dan potongan penalti";
  }
  if (low.includes("forbidden mod") || low.includes("mod terlarang")) {
    return "Terdeteksi mod yang tidak diperbolehkan pada profil game";
  }
  if (low.includes("auto park") || low.includes("auto load")) {
    return "Menggunakan parkir otomatis atau muat otomatis";
  }
  if (low.includes("warp") || low.includes("teleport") || low.includes("speedhack")) {
    return "Terdeteksi perpindahan posisi atau percepatan waktu tidak wajar";
  }
  if (low.includes("distance < 250") || low.includes("jarak")) {
    return "Jarak tempuh kurang dari batas minimum 250 km";
  }
  if (low.includes("cargo mass is 0")) {
    return "Berat muatan tercatat 0 ton";
  }
  if (low.includes("fuel used is 0")) {
    return "Konsumsi bahan bakar tercatat 0 liter";
  }
  if (low.includes("passenger satisfaction")) {
    return "Kepuasan penumpang di bawah 60%";
  }
  if (low.includes("repetitive route")) {
    return "Rute yang sama sudah ditempuh dalam 24 jam terakhir";
  }
  if (low.includes("speed exceeded") || low.includes("melebihi batas") || low.includes("bukan real miles") || low.includes("bukan coaches real") || low.includes("bukan road trip real") || low.includes("invalid stats")) {
    return "Kecepatan melebihi batas Real Miles";
  }
  if (low.includes("pengaturan diubah saat rute") || low.includes("settings tampered") || low.includes("disqualified during trip")) {
    const colonIdx = text.indexOf(":");
    if (colonIdx !== -1 && text.slice(colonIdx + 1).trim()) {
      return `Pengaturan diubah di tengah perjalanan (${text.slice(colonIdx + 1).trim()})`;
    }
    return "Pengaturan game diubah di tengah perjalanan";
  }
  if (low.includes("pengaturan tidak sesuai saat selesai") || low.includes("settings incomplete at finish")) {
    const colonIdx = text.indexOf(":");
    if (colonIdx !== -1 && low.includes("pengaturan")) {
      return `Pengaturan belum lengkap saat selesai (${text.slice(colonIdx + 1).trim()})`;
    }
    return "Pengaturan game belum lengkap saat menyelesaikan perjalanan";
  }
  if (low.includes("at job start") || low.includes("not eligible for hardcore at job start")) {
    return "Pengaturan game belum memenuhi syarat saat perjalanan dimulai";
  }

  // Strip any raw technical parentheses if an older Indonesian reason was saved
  return text.replace(/\s*\(g_[a-z_]+[^)]*\)/gi, "").trim();
}

function buildDisqualifyReasons(props: JobHardcoreCardProps): string[] {
  const out: string[] = [];
  const pushUnique = (msg: string) => {
    const clean = msg.trim();
    if (clean && !out.includes(clean)) out.push(clean);
  };

  if (props.hardcoreDisqualifyReason) {
    const parts = props.hardcoreDisqualifyReason.split(";");
    for (const p of parts) {
      const translated = translateDisqualifySegment(p);
      if (translated) pushUnique(translated);
    }
  }

  // Fallback inferences for older jobs without explicit disqualify reasons
  if (out.length === 0) {
    if (props.distanceKm < 250) {
      pushUnique("Jarak tempuh kurang dari batas minimum 250 km");
    }
    const stLow = String(props.statsType || "").toLowerCase();
    if (stLow.includes("race") || stLow.includes("invalid")) {
      pushUnique("Kecepatan melebihi batas Real Miles");
    }
    if (!props.isCoach && !props.isRoadTrip && props.cargoMass <= 0) {
      pushUnique("Berat muatan tercatat 0 ton");
    }
    if (props.fuelUsedL <= 0) {
      pushUnique("Konsumsi bahan bakar tercatat 0 liter");
    }
  }

  if (out.length === 0) {
    pushUnique("Pengaturan simulasi Hardcore belum aktif pada perjalanan ini");
  }

  return out;
}

const SETTING_ITEMS: Array<{
  key: string;
  label: string;
  truckOnly?: boolean;
}> = [
  { key: "trafficOk", label: "Lalu Lintas AI" },
  { key: "fatigueOk", label: "Kelelahan" },
  { key: "policeOk", label: "Tilang Polisi" },
  { key: "parkingOk", label: "Parkir Manual" },
  { key: "roadEventsOk", label: "Kejadian Jalan" },
  { key: "rainProbOk", label: "Peluang Hujan" },
  { key: "advancedCouplingOk", label: "Pasang Trailer", truckOnly: true },
  { key: "fuelSimOk", label: "BBM Realistis" },
  { key: "airBrakeOk", label: "Rem Angin" },
];

function formatStarScore(val: number): string {
  const n = Math.max(0, Math.min(5, Number(val || 0)));
  return n.toFixed(2).replace(/\.?0+$/, "");
}

function StarRow({ score, sizeClass = "w-3 h-3" }: { score: number; sizeClass?: string }) {
  const clamped = Math.max(0, Math.min(5, Number(score || 0)));
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => {
        const fillPct =
          clamped >= i
            ? 100
            : clamped > i - 1
              ? Math.round((clamped - (i - 1)) * 100)
              : 0;
        if (fillPct >= 85) {
          return (
            <Star
              key={i}
              className={`${sizeClass} fill-amber-400 text-amber-400`}
            />
          );
        }
        if (fillPct <= 15) {
          return (
            <Star
              key={i}
              className={`${sizeClass} text-slate-300 dark:text-slate-600`}
            />
          );
        }
        return (
          <span key={i} className={`relative inline-block ${sizeClass}`}>
            <Star
              className={`${sizeClass} text-slate-300 dark:text-slate-600`}
            />
            <span
              className="absolute inset-0 overflow-hidden"
              style={{ width: `${fillPct}%` }}
            >
              <Star className={`${sizeClass} fill-amber-400 text-amber-400`} />
            </span>
          </span>
        );
      })}
    </div>
  );
}

export default function JobHardcoreCard(props: JobHardcoreCardProps) {
  const {
    isHardcore,
    isCompleted,
    isSpecialContract,
    isCoach,
    isRoadTrip,
    hardcoreRating,
    hardcorePoints,
    hardcoreBonusNc,
    deliveryRating,
    hardcoreStats,
    comfort,
    hardcoreSettingsAtStart,
    hardcoreSettingsAtFinish,
    distanceKm,
    cargoMass,
    maxDamagePct,
    fuelUsedL,
    finesCount,
  } = props;

  const noTrailerMode = isCoach || isRoadTrip;
  const comfortScore =
    typeof hardcoreStats?.comfortScore === "number"
      ? hardcoreStats.comfortScore
      : typeof comfort?.comfortScore === "number"
        ? comfort.comfortScore
        : typeof comfort?.score === "number"
          ? comfort.score
          : null;

  const fuelL100 =
    typeof hardcoreStats?.fuelEconomyL100 === "number"
      ? hardcoreStats.fuelEconomyL100
      : distanceKm > 0 && fuelUsedL > 0
        ? Math.round((fuelUsedL / distanceKm) * 1000) / 10
        : null;

  const effMaxDmg =
    typeof hardcoreStats?.maxDamagePct === "number"
      ? hardcoreStats.maxDamagePct
      : maxDamagePct;

  const aspect2Label = isCoach
    ? "Layanan & Kenyamanan"
    : isRoadTrip
      ? "Kenyamanan Berkendara"
      : "Berat Kargo";

  const aspect2Value = isCoach
    ? `${Math.round(hardcoreStats?.passengerSatisfaction ?? 100)}% puas${
        comfortScore !== null ? ` · ${Math.round(comfortScore)}/100 nyaman` : ""
      }`
    : isRoadTrip
      ? comfortScore !== null
        ? `${Math.round(comfortScore)}/100`
        : "Tercatat"
      : `${Math.round(cargoMass)} ton`;

  const aspect3Label = isCoach
    ? "Kondisi Bus"
    : isRoadTrip
      ? "Kondisi Mobil & Paket"
      : "Kondisi Truk & Kargo";

  const hasRatingBreakdown =
    Boolean(deliveryRating) &&
    (typeof deliveryRating?.distanceStars === "number" ||
      typeof deliveryRating?.damageStars === "number");

  const parameterRows = [
    {
      label: "Jarak Tempuh",
      value: `${Math.round(distanceKm).toLocaleString("id-ID")} km`,
      stars: deliveryRating?.distanceStars,
    },
    {
      label: aspect2Label,
      value: aspect2Value,
      stars: deliveryRating?.massStars,
    },
    {
      label: aspect3Label,
      value: `${Math.round(effMaxDmg)}% rusak`,
      stars: deliveryRating?.damageStars,
    },
    {
      label: "Efisiensi BBM",
      value: fuelL100 !== null ? `${fuelL100.toFixed(1)} L/100km` : "-",
      stars: deliveryRating?.fuelStars,
    },
    {
      label: "Kepatuhan Lalu Lintas",
      value: `${finesCount}× tilang`,
      stars: deliveryRating?.finesStars,
    },
  ];

  const activeSettingsSnapshot =
    (hardcoreSettingsAtFinish && Object.keys(hardcoreSettingsAtFinish).length > 0
      ? hardcoreSettingsAtFinish
      : null) ||
    (hardcoreSettingsAtStart && Object.keys(hardcoreSettingsAtStart).length > 0
      ? hardcoreSettingsAtStart
      : null);

  const visibleSettings = activeSettingsSnapshot
    ? SETTING_ITEMS.filter((s) => !(noTrailerMode && s.truckOnly)).map((s) => ({
        ...s,
        ok: Boolean(activeSettingsSnapshot[s.key]),
      }))
    : [];

  const disqualifyReasons = !isHardcore && isCompleted ? buildDisqualifyReasons(props) : [];

  const ratingNotes: string[] = [];
  if (hardcoreStats?.isLate) ratingNotes.push("Terlambat (-2 bintang)");
  const restOverdueMin = hardcoreStats?.restOverdueMinutes || 0;
  if (restOverdueMin > 120) {
    ratingNotes.push(`Kelelahan berat (${restOverdueMin} mnt in-game, -2 bintang)`);
  } else if (restOverdueMin > 60) {
    ratingNotes.push(`Kelelahan sedang (${restOverdueMin} mnt in-game, -1 bintang)`);
  } else if (restOverdueMin > 30) {
    ratingNotes.push(`Kelelahan ringan (${restOverdueMin} mnt in-game, potong poin)`);
  }
  if (hardcoreStats?.harshGForcePenalty) {
    ratingNotes.push("Gaya berkendara terlalu kasar (-1 bintang)");
  }
  if ((hardcoreStats?.speedingSeconds || 0) > 0) {
    ratingNotes.push(
      `Melebihi rambu jalan ${Math.round(hardcoreStats?.speedingSeconds || 0)} detik`
    );
  }

  return (
    <div className="glass-panel p-8 rounded-[2.5rem] border-slate-200 dark:border-white/5 bg-card">
      <h3 className="text-lg font-bold text-foreground mb-5 flex items-center gap-2">
        <Flame
          className={`w-5 h-5 ${isHardcore ? "text-amber-500" : "text-slate-400"}`}
        />
        <span>Mode &amp; Penilaian Hardcore</span>
      </h3>

      <div className="space-y-4">
        {/* Special Contract Row */}
        <div className="flex justify-between items-center py-2 border-b border-slate-200 dark:border-white/5">
          <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">
            Special Contract
          </span>
          <span
            className={`text-xs font-black px-2.5 py-0.5 rounded-md ${
              isSpecialContract
                ? "bg-primary/20 text-primary"
                : "bg-slate-100 dark:bg-white/5 text-slate-500"
            }`}
          >
            {isSpecialContract ? "YA" : "TIDAK"}
          </span>
        </div>

        {/* Hardcore Status Header Row */}
        <div className="flex justify-between items-center py-2 border-b border-slate-200 dark:border-white/5">
          <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">
            Hardcore Mode
          </span>
          {isHardcore ? (
            <div className="flex items-center gap-2">
              <StarRow score={hardcoreRating} sizeClass="w-3.5 h-3.5" />
              <span className="text-xs font-black text-amber-500">
                {formatStarScore(hardcoreRating)}/5
              </span>
            </div>
          ) : (
            <span className="text-xs font-black px-2.5 py-0.5 rounded-md bg-rose-500/10 text-rose-500 border border-rose-500/20">
              TIDAK LOLOS
            </span>
          )}
        </div>

        {/* VALID HARDCORE: Summary Pills + 5-Aspect Breakdown */}
        {isHardcore && (
          <div className="space-y-4 pt-1">
            {(hardcorePoints > 0 || hardcoreBonusNc > 0) && (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                    Hardcore Points
                  </p>
                  <p className="text-base font-black text-foreground mt-0.5 flex items-center gap-1">
                    <Award className="w-4 h-4 text-amber-500" />
                    +{hardcorePoints.toLocaleString("id-ID")}
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    Bonus Hardcore
                  </p>
                  <p className="text-base font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
                    +{hardcoreBonusNc.toLocaleString("id-ID")} NC
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">
                Rincian Parameter &amp; Rating
              </p>
              <div className="space-y-2">
                {parameterRows.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-100/80 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-foreground truncate">
                        {row.label}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {row.value}
                      </p>
                    </div>
                    {hasRatingBreakdown && typeof row.stars === "number" && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <StarRow score={row.stars} sizeClass="w-3 h-3" />
                        <span className="text-[11px] font-black text-foreground min-w-[2.4rem] text-right">
                          {formatStarScore(row.stars)}/5
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {ratingNotes.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 space-y-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  Catatan Penilaian
                </p>
                <ul className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5 list-disc list-inside">
                  {ratingNotes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* NOT HARDCORE: Clear Reasons + Profile Settings Checklist */}
        {!isHardcore && isCompleted && (
          <div className="space-y-3 pt-1">
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 space-y-2">
              <div className="flex items-center gap-1.5 text-rose-600 dark:text-rose-400">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span className="text-[10px] font-black uppercase tracking-wider">
                  Penyebab Tidak Lolos Hardcore
                </span>
              </div>
              <ul className="text-xs text-slate-700 dark:text-slate-200 space-y-1 list-disc list-inside leading-relaxed">
                {disqualifyReasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>

            {visibleSettings.length > 0 && (
              <div className="space-y-2">
                <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">
                  Pengaturan Game yang Terbaca
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {visibleSettings.map((item) => (
                    <div
                      key={item.key}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border ${
                        item.ok
                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20"
                          : "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20"
                      }`}
                    >
                      {item.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="truncate">{item.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
