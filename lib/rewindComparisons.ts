/**
 * Helper perumpamaan dinamis (adaptive scale) untuk Miles of Memories — Nismara Rewind 2026.
 * Semua angka pembanding berdasarkan fakta nyata agar relevan untuk driver baru maupun total VTC.
 */

const EARTH_CIRCUMFERENCE_KM = 40_075;
const EARTH_MOON_ONEWAY_KM = 384_400;
const EARTH_MOON_ROUNDTRIP_KM = 768_800;
const SABANG_MERAUKE_KM = 5_200;
const TRANS_JAVA_KM = 1_050;

const MUDIK_JKT_SBY_HOURS = 10;
const OFFICE_SHIFT_HOURS = 8;
const WORK_DAYS_PER_MONTH = 22;

const MONAS_GROSS_TONS = 80_000; // Perkiraan berat kotor Monas: 75.000 - 85.000 ton
const BOEING_747_TONS = 400;
const BLUE_WHALE_TONS = 150;
const ELEPHANT_TONS = 6;
const MPV_CAR_TONS = 1.1;

const KOTA_SOLOK_POPULATION = 79_465; // Penduduk Kota Solok ~79.465 jiwa
const AIRBUS_A320_SEATS = 180;
const TOUR_BUS_SEATS = 45;

function fmtDec(n: number, maxDecimals = 1): string {
  return n.toLocaleString("id-ID", {
    minimumFractionDigits: n >= 100 ? 0 : Math.min(1, maxDecimals),
    maximumFractionDigits: n >= 100 ? 0 : maxDecimals,
  });
}

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString("id-ID");
}

export interface DistanceComparison {
  badge: string;
  headline: string;
  subfact: string;
  shortLabel: string;
  targetLabel: string;
  progressRatio: number; // 0..1 untuk visual lintasan
}

export function buildDistanceComparison(km: number): DistanceComparison {
  const safeKm = Math.max(0, km || 0);

  if (safeKm >= EARTH_MOON_ROUNDTRIP_KM) {
    const roundTrips = safeKm / EARTH_MOON_ROUNDTRIP_KM;
    const earthLaps = safeKm / EARTH_CIRCUMFERENCE_KM;
    return {
      badge: "Bumi ke Bulan PP",
      headline: `Setara bolak-balik Bumi ke Bulan ${fmtDec(roundTrips)} kali`,
      subfact: `Atau ${fmtDec(earthLaps)} kali mengelilingi garis khatulistiwa Bumi (40.075 km).`,
      shortLabel: `${fmtDec(roundTrips)}x bolak-balik Bumi-Bulan`,
      targetLabel: "Orbit Bulan (PP)",
      progressRatio: 1,
    };
  }

  if (safeKm >= EARTH_MOON_ONEWAY_KM) {
    const moonWay = safeKm / EARTH_MOON_ONEWAY_KM;
    const earthLaps = safeKm / EARTH_CIRCUMFERENCE_KM;
    const ppPct = Math.round((safeKm / EARTH_MOON_ROUNDTRIP_KM) * 100);
    return {
      badge: "Tembus Jarak Bulan",
      headline: `Sudah menempuh ${fmtDec(moonWay)} kali jarak Bumi ke Bulan`,
      subfact: `Setara ${fmtDec(earthLaps)} kali keliling Bumi, atau ${ppPct}% dari perjalanan bolak-balik Bumi ke Bulan.`,
      shortLabel: `${fmtDec(moonWay)}x jarak Bumi-Bulan`,
      targetLabel: "Bumi - Bulan PP",
      progressRatio: Math.min(1, safeKm / EARTH_MOON_ROUNDTRIP_KM),
    };
  }

  if (safeKm >= EARTH_CIRCUMFERENCE_KM) {
    const earthLaps = safeKm / EARTH_CIRCUMFERENCE_KM;
    const moonPct = Math.round((safeKm / EARTH_MOON_ONEWAY_KM) * 100);
    const sabangMerauke = safeKm / SABANG_MERAUKE_KM;
    return {
      badge: "Keliling Dunia",
      headline: `Setara ${fmtDec(earthLaps)} kali mengelilingi Bumi`,
      subfact:
        safeKm >= 100_000
          ? `Jarak ini sudah menempuh ${moonPct}% perjalanan dari Bumi menuju Bulan (384.400 km).`
          : `Atau sekitar ${fmtDec(sabangMerauke)} kali melintasi Indonesia dari Sabang sampai Merauke.`,
      shortLabel: `${fmtDec(earthLaps)}x keliling Bumi`,
      targetLabel: "Menuju Bulan (384.400 km)",
      progressRatio: Math.min(1, safeKm / EARTH_MOON_ONEWAY_KM),
    };
  }

  if (safeKm >= SABANG_MERAUKE_KM) {
    const smTrips = safeKm / SABANG_MERAUKE_KM;
    const transJava = safeKm / TRANS_JAVA_KM;
    return {
      badge: "Lintas Nusantara",
      headline: `Setara melintasi Sabang sampai Merauke ${fmtDec(smTrips)} kali`,
      subfact: `Atau sekitar ${fmtDec(transJava)} kali menyusuri Tol Trans-Jawa dari Merak ke Probolinggo.`,
      shortLabel: `${fmtDec(smTrips)}x Sabang-Merauke`,
      targetLabel: "1x Keliling Bumi (40.075 km)",
      progressRatio: Math.min(1, safeKm / EARTH_CIRCUMFERENCE_KM),
    };
  }

  const tjTrips = Math.max(0.1, safeKm / TRANS_JAVA_KM);
  return {
    badge: "Tol Trans-Jawa",
    headline: `Setara menyusuri Tol Trans-Jawa ${fmtDec(tjTrips)} kali`,
    subfact: "Panjang jalur Tol Trans-Jawa dari Merak sampai Probolinggo sekitar 1.050 km.",
    shortLabel: `${fmtDec(tjTrips)}x Tol Trans-Jawa`,
    targetLabel: "Sabang - Merauke (5.200 km)",
    progressRatio: Math.min(1, safeKm / SABANG_MERAUKE_KM),
  };
}

export interface DrivingTimeComparison {
  headline: string;
  subfact: string;
  mudikValue: string;
  mudikNote: string;
  officeValue: string;
  officeNote: string;
  shortLabel: string;
}

export function buildDrivingTimeComparison(
  totalSeconds: number
): DrivingTimeComparison {
  const hours = Math.max(0, totalSeconds || 0) / 3600;
  const nonstopDays = hours / 24;
  const mudikTrips = hours / MUDIK_JKT_SBY_HOURS;
  const officeDays = hours / OFFICE_SHIFT_HOURS;
  const officeMonths = officeDays / WORK_DAYS_PER_MONTH;

  let headline: string;
  let subfact: string;
  if (hours >= 720) {
    const monthsNonstop = hours / (24 * 30);
    headline = `Setara ${fmtDec(monthsNonstop)} bulan penuh mengemudi tanpa berhenti`;
    subfact = `Atau ${fmtInt(nonstopDays)} hari non-stop di balik kemudi sepanjang 2026.`;
  } else if (hours >= 24) {
    headline = `Setara ${fmtDec(nonstopDays)} hari penuh di balik setir tanpa tidur`;
    subfact = "Dihitung 24 jam penuh tanpa jeda istirahat sejak awal sampai akhir perjalanan.";
  } else {
    headline = `Total ${fmtDec(hours)} jam penuh duduk di balik kemudi`;
    subfact = "Setiap menit yang tercatat dari keberangkatan sampai muatan tiba di tujuan.";
  }

  const mudikValue =
    mudikTrips >= 10
      ? `${fmtInt(mudikTrips)} kali`
      : `${fmtDec(Math.max(0.1, mudikTrips))} kali`;

  const officeValue =
    officeDays >= 10
      ? `${fmtInt(officeDays)} hari kerja`
      : `${fmtDec(Math.max(0.1, officeDays))} hari kerja`;

  const officeNote =
    officeDays >= WORK_DAYS_PER_MONTH
      ? `Setara ${fmtDec(officeMonths)} bulan jam kerja kantoran (8 jam/hari, 22 hari kerja/bulan).`
      : "Dihitung dengan standar 8 jam kerja kantoran per hari.";

  return {
    headline,
    subfact,
    mudikValue,
    mudikNote: "Estimasi mudik Jakarta ke Surabaya lewat Tol Trans-Jawa sekitar 10 jam.",
    officeValue,
    officeNote,
    shortLabel: `${mudikValue} mudik JKT-SBY`,
  };
}

export interface TonnageComparison {
  badge: string;
  headline: string;
  subfact: string;
  shortLabel: string;
  secondaryValue: string;
  secondaryLabel: string;
  monasPct: number;
}

export function buildTonnageComparison(tons: number): TonnageComparison {
  const safeTons = Math.max(0, tons || 0);
  const monasRatio = safeTons / MONAS_GROSS_TONS;
  const monasPct = monasRatio * 100;
  const boeingCount = safeTons / BOEING_747_TONS;
  const whaleCount = safeTons / BLUE_WHALE_TONS;
  const elephantCount = safeTons / ELEPHANT_TONS;
  const carCount = safeTons / MPV_CAR_TONS;

  if (safeTons >= 40_000) {
    return {
      badge: "Skala Monas",
      headline: `Setara memindahkan ${fmtDec(monasRatio)} bangunan Monas`,
      subfact: `Berat kotor Monas diperkirakan sekitar 75.000 hingga 85.000 ton (patokan 80.000 ton).`,
      shortLabel: `${fmtDec(monasRatio)}x berat Monas`,
      secondaryValue: `${fmtInt(boeingCount)} unit`,
      secondaryLabel: "Pesawat Boeing 747 penuh muatan (~400 ton)",
      monasPct,
    };
  }

  if (safeTons >= 1_200) {
    return {
      badge: "Muatan Kelas Berat",
      headline: `Setara mengangkut ${fmtDec(boeingCount)} pesawat Boeing 747 penuh`,
      subfact: `Setara ${fmtInt(whaleCount)} ekor Paus Biru dewasa, atau ${fmtDec(monasPct, 1)}% dari perkiraan berat kotor Monas (80.000 ton).`,
      shortLabel: `${fmtDec(boeingCount)} pesawat Boeing 747`,
      secondaryValue: `${fmtDec(monasPct, 1)}%`,
      secondaryLabel: "Dari perkiraan berat kotor 1 bangunan Monas (~80.000 ton)",
      monasPct,
    };
  }

  if (safeTons >= 60) {
    return {
      badge: "Logistik Jalan Raya",
      headline: `Setara mengangkut ${fmtInt(elephantCount)} ekor gajah dewasa`,
      subfact: `Dengan bobot rata-rata 6 ton per ekor, atau setara ${fmtInt(carCount)} unit mobil keluarga.`,
      shortLabel: `${fmtInt(elephantCount)} ekor gajah`,
      secondaryValue: `${fmtInt(carCount)} unit`,
      secondaryLabel: "Mobil MPV keluarga (~1,1 ton per unit)",
      monasPct,
    };
  }

  return {
    badge: "Muatan Kargo",
    headline: `Setara mengangkut ${Math.max(1, Math.round(carCount)).toLocaleString("id-ID")} unit mobil keluarga`,
    subfact: "Dihitung dari bobot rata-rata mobil MPV keluarga sekitar 1,1 ton per unit.",
    shortLabel: `${Math.max(1, Math.round(carCount))} mobil keluarga`,
    secondaryValue: `${fmtDec(Math.max(0.1, elephantCount))} ekor`,
    secondaryLabel: "Perbandingan dengan bobot gajah dewasa (~6 ton)",
    monasPct,
  };
}

export interface PassengerComparison {
  badge: string;
  headline: string;
  subfact: string;
  shortLabel: string;
  solokPct: number;
  a320Count: string;
  tourBusCount: string;
}

export function buildPassengerComparison(
  passengers: number
): PassengerComparison {
  const safePax = Math.max(0, passengers || 0);
  const solokRatio = safePax / KOTA_SOLOK_POPULATION;
  const solokPct = solokRatio * 100;
  const a320 = safePax / AIRBUS_A320_SEATS;
  const tourBus = safePax / TOUR_BUS_SEATS;

  const a320Count =
    a320 >= 10 ? `${fmtInt(a320)} pesawat` : `${fmtDec(Math.max(0.1, a320))} pesawat`;
  const tourBusCount =
    tourBus >= 10 ? `${fmtInt(tourBus)} bus` : `${fmtDec(Math.max(0.1, tourBus))} bus`;

  if (safePax >= KOTA_SOLOK_POPULATION) {
    return {
      badge: "Skala Satu Kota",
      headline: `Setara memindahkan seluruh warga Kota Solok ${fmtDec(solokRatio)} kali`,
      subfact: "Jumlah penduduk Kota Solok tercatat sekitar 79.465 jiwa.",
      shortLabel: `${fmtDec(solokRatio)}x warga Kota Solok`,
      solokPct,
      a320Count,
      tourBusCount,
    };
  }

  if (safePax >= 1_000) {
    return {
      badge: "Warga Kota Solok",
      headline: `Setara ${fmtDec(solokPct, 1)}% warga Kota Solok pernah naik busmu`,
      subfact: "Kota Solok memiliki sekitar 79.465 jiwa penduduk.",
      shortLabel: `${fmtDec(solokPct, 1)}% warga Kota Solok`,
      solokPct,
      a320Count,
      tourBusCount,
    };
  }

  if (safePax >= AIRBUS_A320_SEATS) {
    return {
      badge: "Armada Penumpang",
      headline: `Setara mengisi penuh ${a320Count} Airbus A320`,
      subfact: `Kapasitas standar Airbus A320 sekitar 180 kursi, atau ${fmtDec(solokPct, 2)}% dari penduduk Kota Solok.`,
      shortLabel: `${a320Count} Airbus A320`,
      solokPct,
      a320Count,
      tourBusCount,
    };
  }

  return {
    badge: "Debut Coaches",
    headline: `Setara mengisi penuh ${tourBusCount} pariwisata`,
    subfact: "Dihitung berdasarkan kapasitas bus pariwisata standar 45 kursi penumpang.",
    shortLabel: `${tourBusCount} penuh`,
    solokPct,
    a320Count,
    tourBusCount,
  };
}
