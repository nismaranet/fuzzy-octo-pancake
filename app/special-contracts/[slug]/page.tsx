import clientPromise from "@/lib/mongodb";
import { notFound } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Award,
  Truck,
  Bus,
  MapPin,
  Package,
  Globe,
  Anchor,
  Crown,
  Users,
  Clock,
  CheckCircle2,
  Coins,
  ClipboardList,
  Route,
  AlertCircle,
} from "lucide-react";
import { getCompanyMembersMap } from "@/lib/trucky";
import UserBadges from "@/components/icons/UserBadges";
import DecoratedAvatar from "@/components/profile/DecoratedAvatar";
import ContractCountdownBar from "@/components/special-contracts/ContractCountdownBar";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

function toDateObj(dateInput: unknown): Date | null {
  if (!dateInput) return null;
  if (typeof dateInput === "object" && dateInput !== null && "$date" in dateInput) {
    const d = new Date(String((dateInput as { $date: unknown }).$date));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(dateInput as string | number | Date);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatWibDateTime(dateInput: unknown): string {
  const d = toDateObj(dateInput);
  if (!d) return "Belum ditentukan";
  return (
    d.toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }) + " WIB"
  );
}

export default async function ContractDetailPage(props: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await props.params;

  const client = await clientPromise;
  const db = client.db();

  // 1. Pencarian Kontrak dengan Regex Fleksibel (Menangani spasi/tanda hubung)
  const flexiblePattern = slug.split("-").join("[ -]");
  const query = {
    contractName: { $regex: new RegExp(`^${flexiblePattern}$`, "i") },
  };

  const contract = await db.collection("contracts").findOne(query);
  if (!contract) {
    notFound();
  }

  const now = new Date();
  const isCoachContract = contract.contractCategory === "coach";
  const gameName =
    contract.gameId === "1"
      ? "Euro Truck Simulator 2"
      : contract.gameId === "2"
        ? "American Truck Simulator"
        : "Truck Simulator";
  const gameShort = contract.gameId === "1" ? "ETS2" : contract.gameId === "2" ? "ATS" : "Simulator";

  const targetCities: string[] = Array.isArray(contract.targetCities)
    ? contract.targetCities.filter(Boolean)
    : [];
  const minPassengers = Number(contract.minPassengers || 0);
  const coachFilterLabel =
    contract.coachMarketFilter === "company"
      ? "Bus Company Job (Intercity Transit)"
      : contract.coachMarketFilter === "tourist"
        ? "Bus Tourist Job (Tourist Charter)"
        : "Semua Layanan Bus (Company dan Tourist)";

  const startDateObj = toDateObj(contract.startDate || contract.setAt || contract.createdAt);
  const endDateObj = toDateObj(contract.endAt);
  const isPending = Boolean(
    contract.isScheduled && startDateObj && startDateObj.getTime() > now.getTime()
  );
  const isHistory = Boolean(!contract.isActive && !isPending);
  const contractStatus: "active" | "scheduled" | "archive" = isPending
    ? "scheduled"
    : isHistory
      ? "archive"
      : "active";

  const rawContributors: Array<{
    driverId: string;
    truckyId?: string | number;
    jobs?: number;
    totalNC?: number;
    totalDistance?: number;
    totalMass?: number;
    totalPassengers?: number;
  }> = Array.isArray(contract.contributors) ? contract.contributors : [];

  // =========================================================================
  // 2. ENRICH DATA (Query targeted hanya untuk kontributor kontrak ini)
  // =========================================================================
  const discordIds = rawContributors
    .map((c) => String(c.driverId || ""))
    .filter(Boolean);

  const driverLinks =
    discordIds.length > 0
      ? await db
          .collection("driverlinks")
          .find(
            { userId: { $in: discordIds } },
            { projection: { userId: 1, truckyId: 1 } }
          )
          .toArray()
      : [];

  const discordToTruckyMap: Record<string, string | number> = {};
  const linkedTruckyIds: Array<string | number> = [];
  for (const link of driverLinks) {
    if (link.userId && link.truckyId) {
      discordToTruckyMap[String(link.userId)] = link.truckyId;
      linkedTruckyIds.push(link.truckyId, String(link.truckyId), Number(link.truckyId));
    }
  }

  const NISMARA_COMPANY_ID = 35643;
  const [membersMap, mongoUsers] = await Promise.all([
    discordIds.length > 0 ? getCompanyMembersMap(NISMARA_COMPANY_ID) : Promise.resolve({}),
    discordIds.length > 0
      ? db
          .collection("users")
          .find(
            {
              $or: [
                { discordId: { $in: discordIds } },
                { id: { $in: discordIds } },
                ...(linkedTruckyIds.length > 0
                  ? [{ truckyId: { $in: linkedTruckyIds } }]
                  : []),
              ],
            },
            {
              projection: {
                id: 1,
                discordId: 1,
                truckyId: 1,
                name: 1,
                image: 1,
                avatarDecoration: 1,
                nismaraplus: 1,
                discordRole: 1,
                role: 1,
                serverBooster: 1,
                topManager: 1,
              },
            }
          )
          .toArray()
      : Promise.resolve([]),
  ]);

  const contributors = rawContributors
    .map((contributor) => {
      const discordId = String(contributor.driverId || "");
      const tId = discordToTruckyMap[discordId] || contributor.truckyId || null;

      const mongoUser = mongoUsers.find((u) => {
        if (
          tId &&
          (String(u.truckyId) === String(tId) || Number(u.truckyId) === Number(tId))
        ) {
          return true;
        }
        if (discordId && (String(u.discordId) === discordId || String(u.id) === discordId)) {
          return true;
        }
        return false;
      });

      const resolvedTruckyId = tId || mongoUser?.truckyId || null;
      const truckyData = resolvedTruckyId
        ? (membersMap as Record<number, { name?: string; avatar_url?: string; role?: { name?: string } | string }>)[
            Number(resolvedTruckyId)
          ]
        : null;

      const truckyRank =
        typeof truckyData?.role === "object" && truckyData?.role !== null
          ? truckyData.role.name || null
          : typeof truckyData?.role === "string"
            ? truckyData.role
            : null;

      return {
        driverId: discordId,
        truckyId: resolvedTruckyId ? String(resolvedTruckyId) : null,
        jobs: Number(contributor.jobs || 0),
        totalNC: Number(contributor.totalNC || 0),
        totalDistance: Number(contributor.totalDistance || 0),
        totalMass: Number(contributor.totalMass || 0),
        totalPassengers: Number(contributor.totalPassengers || 0),
        driverName:
          mongoUser?.name ||
          truckyData?.name ||
          `Driver ${discordId.slice(-4)}`,
        avatarUrl: mongoUser?.image || truckyData?.avatar_url || null,
        avatarDecoration: mongoUser?.avatarDecoration || null,
        nismaraplus: mongoUser?.nismaraplus || null,
        discordRole: mongoUser?.discordRole || null,
        role: mongoUser?.role || null,
        serverBooster: Boolean(mongoUser?.serverBooster),
        truckyRank,
        topManager: mongoUser?.topManager || null,
      };
    })
    .sort((a, b) => b.totalNC - a.totalNC || b.jobs - a.jobs);

  const totalJobsCount =
    Number(contract.completedContracts || 0) ||
    contributors.reduce((sum, c) => sum + c.jobs, 0);
  const totalNCEarned =
    Number(contract.totalNCEarned || 0) ||
    contributors.reduce((sum, c) => sum + c.totalNC, 0);
  const totalDistance = Number(contract.totalDistance || 0);
  const totalMass = Number(contract.totalMass || 0);
  const totalPassengers = Number(contract.totalPassengers || 0);

  const startLabel = formatWibDateTime(startDateObj);
  const endLabel = endDateObj
    ? formatWibDateTime(endDateObj)
    : isHistory
      ? formatWibDateTime(contract.updatedAt)
      : "Sampai ditutup manajemen";

  const dsBonus = contract.drivingScoreBonus;
  const dsBonusEnabled =
    dsBonus?.enabled !== undefined
      ? Boolean(dsBonus.enabled)
      : contractStatus !== "archive";
  const gradeAPct = Math.round(Number(dsBonus?.gradeABonus ?? 0.1) * 100);
  const gradeSPct = Math.round(Number(dsBonus?.gradeSBonus ?? 0.2) * 100);
  const dsRequireRealMiles =
    dsBonus?.requireRealMiles !== undefined
      ? Boolean(dsBonus.requireRealMiles)
      : true;

  // Susun aturan nyata dari mekanik Bot Natasya (RewardCalculator & onDetectStartJob)
  const rulesList: Array<{ num: string; title: string; body: string }> = [
    {
      num: "01",
      title: `Khusus ${gameName}`,
      body: `Hanya pekerjaan yang diselesaikan di ${gameShort} dengan divisi ${
        isCoachContract ? "Coaches (Bus)" : "Logistics (Truk)"
      } yang dihitung ke kontrak ini.`,
    },
    isCoachContract
      ? {
          num: "02",
          title: "Kota tujuan atau persinggahan wajib cocok",
          body: `Rute bus harus berangkat dari, menuju ke, atau singgah (stop) di ${
            targetCities.length > 0 ? targetCities.join(", ") : contract.companyName || "kota target"
          }. Jenis layanan yang diterima: ${coachFilterLabel}.${
            minPassengers > 0
              ? ` Minimal ${minPassengers} penumpang terangkut dalam satu perjalanan.`
              : ""
          }`,
        }
      : {
          num: "02",
          title: `Perusahaan asal atau tujuan: ${contract.companyName || "Target Kontrak"}`,
          body: `Ambil pekerjaan kargo apa saja yang berangkat dari atau diantar menuju perusahaan ${
            contract.companyName || "yang ditentukan"
          }.`,
        },
    {
      num: "03",
      title: "Berlaku selama periode kontrak aktif",
      body: endDateObj
        ? `Pekerjaan harus diambil dan diselesaikan antara ${startLabel} hingga ${endLabel}. Pengiriman yang dibatalkan tidak dihitung.`
        : `Pekerjaan harus diambil dan diselesaikan sejak ${startLabel} sampai kontrak resmi ditutup oleh manajemen.`,
    },
    {
      num: "04",
      title: dsBonusEnabled
        ? `Bonus 2x Base NC + Driving Score Grade A/S`
        : "Bonus otomatis 2x Base NC",
      body: dsBonusEnabled
        ? `Setiap pengiriman yang memenuhi syarat mendapat 2x Base NC. Driver dengan status Driving Score Aktif memperoleh tambahan +${gradeAPct}% untuk Grade A (total ${(2 + gradeAPct / 100).toLocaleString("id-ID")}x) dan +${gradeSPct}% untuk Grade S (total ${(2 + gradeSPct / 100).toLocaleString("id-ID")}x).${
            dsRequireRealMiles
              ? " Pengiriman Race Miles tetap menerima 2x Base NC, namun bonus tambahan Grade A/S tidak berlaku."
              : ""
          }`
        : "Setiap pekerjaan yang memenuhi syarat langsung mendapat 2x gaji dasar (Base NC) dari Bot Natasya. Bonus Hardcore Simulation dan Event Multiplier yang sedang aktif tetap berjalan normal.",
    },
    {
      num: "05",
      title: "Akun driver terhubung dan peringkat murni dari NC kontrak",
      body: "Pastikan akun Trucky kamu sudah terdaftar di Nismara Transport sebelum memulai pekerjaan. Papan peringkat diurutkan murni dari NC Special Contract (2x Base NC beserta bonus Driving Score Grade A/S jika aktif), tanpa menyertakan bonus Nismara+, Server Booster, Event Boost, Hardcore, maupun Personal Boost agar adil bagi semua driver.",
    },
  ];

  return (
    <main className="min-h-screen pt-24 pb-20 px-4 sm:px-6 bg-background text-foreground overflow-x-clip">
      <div className="max-w-6xl mx-auto space-y-8">
        {/* Top Back Navigation */}
        <div>
          <Link
            href="/special-contracts"
            className="inline-flex items-center gap-2 min-h-[44px] px-3 -ml-3 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft
              className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform"
              aria-hidden="true"
            />
            <span>Kembali ke Daftar Special Contract</span>
          </Link>
        </div>

        {/* Scheduled Alert Banner */}
        {isPending && (
          <div className="p-5 rounded-2xl bg-amber-500/10 border border-amber-500/35 flex items-start gap-4">
            <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 shrink-0">
              <Clock className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm sm:text-base font-bold text-amber-700 dark:text-amber-300">
                Kontrak belum dibuka (terjadwal)
              </h2>
              <p className="text-sm text-foreground/85 leading-relaxed">
                Kontrak ini mulai aktif pada{" "}
                <strong className="text-foreground">{startLabel}</strong>.{" "}
                {isCoachContract
                  ? `Perjalanan bus yang melintasi ${targetCities.join(", ")} baru mulai dihitung setelah jadwal pembukaan tiba.`
                  : `Pengiriman dari atau menuju ${contract.companyName} baru mulai dihitung setelah jadwal pembukaan tiba.`}
              </p>
            </div>
          </div>
        )}

        {/* Hero Banner Kontrak */}
        <section className="rounded-3xl overflow-hidden border border-border bg-card shadow-lg">
          <div className="relative min-h-[280px] sm:min-h-[340px] flex flex-col justify-end">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={contract.imageUrl || "https://images.nismara.my.id/227300_188.jpg"}
              alt={contract.contractName}
              className="absolute inset-0 w-full h-full object-cover"
            />
            {/* High-contrast dark scrim so text stays readable over any image */}
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#090B11] via-[#090B11]/75 to-[#090B11]/25"
            />

            <div className="relative z-10 p-6 sm:p-8 lg:p-10 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                {/* Status Badge */}
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold border ${
                    contractStatus === "active"
                      ? "bg-emerald-500/20 text-emerald-200 border-emerald-400/45"
                      : contractStatus === "scheduled"
                        ? "bg-amber-500/20 text-amber-200 border-amber-400/45"
                        : "bg-slate-800/90 text-slate-200 border-white/20"
                  }`}
                >
                  {contractStatus === "active" ? (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {contractStatus === "active"
                      ? "Sedang Berlangsung"
                      : contractStatus === "scheduled"
                        ? "Terjadwal"
                        : "Arsip Selesai"}
                  </span>
                </span>

                {/* Game Badge */}
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold border ${
                    contract.gameId === "1"
                      ? "bg-sky-500/20 text-sky-200 border-sky-400/40"
                      : "bg-orange-500/20 text-orange-200 border-orange-400/40"
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{gameName}</span>
                </span>

                {/* Category Badge */}
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold border bg-white/10 text-white border-white/25">
                  {isCoachContract ? (
                    <Bus className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{isCoachContract ? "Divisi Coaches" : "Divisi Truck"}</span>
                </span>

                {/* Reward Multiplier Badge */}
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold border bg-amber-400/20 text-amber-200 border-amber-300/45">
                  <Coins className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Bonus 2x Base NC</span>
                </span>

                {dsBonusEnabled && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold border bg-emerald-500/20 text-emerald-200 border-emerald-400/45">
                    <Award className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      Grade A +{gradeAPct}% · Grade S +{gradeSPct}%
                    </span>
                  </span>
                )}
              </div>

              <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-white leading-tight">
                {contract.contractName}
              </h1>

              {isCoachContract ? (
                <div className="space-y-2.5 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {targetCities.map((city) => (
                      <span
                        key={city}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/25 border border-emerald-400/45 px-3 py-1 text-xs font-semibold text-emerald-100"
                      >
                        <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{city}</span>
                      </span>
                    ))}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-200">
                    Layanan: <strong className="text-white">{coachFilterLabel}</strong>
                    {minPassengers > 0 ? ` · Minimal ${minPassengers} penumpang` : ""}
                    {" · "}Berlaku untuk kota asal, tujuan, maupun transit (stops).
                  </p>
                </div>
              ) : (
                <p className="text-sm sm:text-base font-semibold text-sky-200 flex items-center gap-2">
                  <Anchor className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Perusahaan Target: {contract.companyName}</span>
                </p>
              )}
            </div>
          </div>

          {/* 4-Metric Collective Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border border-t border-border bg-card">
            <div className="p-4 sm:p-5 space-y-1">
              <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                <span>Partisipan</span>
              </p>
              <p className="text-xl sm:text-2xl font-bold text-foreground tabular-nums">
                {contributors.length.toLocaleString("id-ID")} Driver
              </p>
            </div>

            <div className="p-4 sm:p-5 space-y-1">
              <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                <Route className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                <span>Pengiriman Selesai</span>
              </p>
              <p className="text-xl sm:text-2xl font-bold text-foreground tabular-nums">
                {totalJobsCount.toLocaleString("id-ID")} Job
              </p>
            </div>

            <div className="p-4 sm:p-5 space-y-1">
              <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                {isCoachContract ? (
                  <Bus className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                ) : (
                  <Truck className="w-3.5 h-3.5 text-sky-500" aria-hidden="true" />
                )}
                <span>Total Jarak</span>
              </p>
              <p className="text-xl sm:text-2xl font-bold text-foreground tabular-nums">
                {Math.round(totalDistance).toLocaleString("id-ID")} km
              </p>
            </div>

            <div className="p-4 sm:p-5 space-y-1">
              <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                {isCoachContract ? (
                  <Users className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                ) : (
                  <Package className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                )}
                <span>{isCoachContract ? "Total Penumpang" : "Total Muatan"}</span>
              </p>
              <p className="text-xl sm:text-2xl font-bold text-foreground tabular-nums">
                {isCoachContract
                  ? `${totalPassengers.toLocaleString("id-ID")} pax`
                  : `${totalMass.toLocaleString("id-ID")} ton`}
              </p>
            </div>
          </div>
        </section>

        {/* Schedule & Live Countdown Strip */}
        <ContractCountdownBar
          startIso={startDateObj ? startDateObj.toISOString() : null}
          endIso={endDateObj ? endDateObj.toISOString() : null}
          status={contractStatus}
          startLabel={startLabel}
          endLabel={endLabel}
        />

        {/* Two-Column Content: Leaderboard + Rules */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Contributors Leaderboard */}
          <section className="lg:col-span-7 xl:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2.5">
                  <Award className="w-5 h-5 text-amber-500" aria-hidden="true" />
                  <h2 className="text-xl font-bold text-foreground">
                    {isHistory ? "Peringkat Akhir Kontributor" : "Papan Kontributor"}
                  </h2>
                </div>
                <p className="text-xs text-muted-foreground">
                  Peringkat dihitung murni dari NC Special Contract (tanpa bonus Nismara+, Server Booster, atau bonus lain).
                </p>
              </div>
              {totalNCEarned > 0 && (
                <p className="text-xs font-medium text-muted-foreground">
                  Total NC kontrak:{" "}
                  <strong className="text-foreground font-mono tabular-nums">
                    {totalNCEarned.toLocaleString("id-ID", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{" "}
                    NC
                  </strong>
                </p>
              )}
            </div>

            {contributors.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-card/60 p-8 sm:p-10 text-center space-y-3">
                <div className="w-12 h-12 mx-auto rounded-xl bg-muted border border-border flex items-center justify-center">
                  <AlertCircle className="w-5 h-5 text-muted-foreground" aria-hidden="true" />
                </div>
                <h3 className="text-base font-semibold text-foreground">
                  {isPending
                    ? "Papan kontributor belum dibuka"
                    : "Belum ada pengiriman tercatat"}
                </h3>
                <p className="text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
                  {isPending
                    ? `Daftar kontributor mulai terisi otomatis setelah kontrak dibuka pada ${startLabel}.`
                    : isCoachContract
                      ? `Belum ada driver yang menyelesaikan rute bus ke ${targetCities.join(", ")}. Mulai perjalanan pertama untuk memimpin papan peringkat.`
                      : `Belum ada driver yang menyelesaikan pengiriman dari atau menuju ${contract.companyName}. Ambil muatan pertama untuk masuk ke papan peringkat.`}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {contributors.map((driver, index) => {
                  const isTop1 = index === 0;
                  const isTop2 = index === 1;
                  const isTop3 = index === 2;

                  const rankBadgeClass = isTop1
                    ? "bg-amber-400 text-slate-950 border-amber-300"
                    : isTop2
                      ? "bg-slate-300 text-slate-900 border-slate-200"
                      : isTop3
                        ? "bg-amber-700/85 text-amber-50 border-amber-600"
                        : "bg-muted text-muted-foreground border-border";

                  const nameContent = driver.truckyId ? (
                    <Link
                      href={`/profile/${driver.truckyId}`}
                      className="text-base font-bold text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                    >
                      {driver.driverName}
                    </Link>
                  ) : (
                    <span className="text-base font-bold text-foreground">
                      {driver.driverName}
                    </span>
                  );

                  return (
                    <div
                      key={driver.driverId}
                      className={`relative z-10 hover:z-50 rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors bg-card ${
                        isTop1
                          ? "border-amber-500/45 bg-amber-500/[0.04]"
                          : "border-border hover:border-primary/40"
                      }`}
                    >
                      <div className="flex items-center gap-4 min-w-0">
                        <div
                          className={`w-10 h-10 shrink-0 rounded-xl border flex items-center justify-center font-black text-base tabular-nums ${rankBadgeClass}`}
                        >
                          {isTop1 ? (
                            <Crown className="w-5 h-5" aria-hidden="true" />
                          ) : (
                            index + 1
                          )}
                        </div>

                        <div className="relative shrink-0">
                          {driver.truckyId ? (
                            <Link
                              href={`/profile/${driver.truckyId}`}
                              aria-label={`Lihat profil ${driver.driverName}`}
                            >
                              <DecoratedAvatar
                                src={driver.avatarUrl}
                                alt={driver.driverName}
                                fallbackText={driver.driverName.charAt(0)}
                                decorationId={driver.avatarDecoration}
                                isNismaraPlus={driver.nismaraplus?.status === true}
                                userRole={driver.discordRole || driver.role}
                                topManager={driver.topManager}
                                sizeClass="w-12 h-12"
                                frameClass={`border-2 bg-card ${
                                  isTop1 ? "border-amber-500" : "border-border"
                                }`}
                                fallbackBg="bg-primary/10 text-primary"
                              />
                            </Link>
                          ) : (
                            <DecoratedAvatar
                              src={driver.avatarUrl}
                              alt={driver.driverName}
                              fallbackText={driver.driverName.charAt(0)}
                              decorationId={driver.avatarDecoration}
                              isNismaraPlus={driver.nismaraplus?.status === true}
                              userRole={driver.discordRole || driver.role}
                              topManager={driver.topManager}
                              sizeClass="w-12 h-12"
                              frameClass={`border-2 bg-card ${
                                isTop1 ? "border-amber-500" : "border-border"
                              }`}
                              fallbackBg="bg-primary/10 text-primary"
                            />
                          )}
                        </div>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {nameContent}
                            <UserBadges
                              isManager={
                                driver.discordRole === "manager" ||
                                driver.role === "admin" ||
                                driver.role === "manager"
                              }
                              isNismaraPlus={driver.nismaraplus?.status}
                              nismaraPlusStartedAt={driver.nismaraplus?.startedAt}
                              isBooster={driver.serverBooster}
                              truckyRank={driver.truckyRank ?? undefined}
                              topManager={driver.topManager}
                              className="w-4 h-4"
                            />
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                            {Math.round(driver.totalDistance).toLocaleString("id-ID")} km ·{" "}
                            {isCoachContract
                              ? `${driver.totalPassengers.toLocaleString("id-ID")} penumpang`
                              : `${driver.totalMass.toLocaleString("id-ID")} ton`}
                          </p>
                        </div>
                      </div>

                      <div className="flex sm:flex-col items-baseline sm:items-end justify-between border-t sm:border-t-0 border-border pt-3 sm:pt-0 shrink-0">
                        <p
                          className={`text-lg sm:text-xl font-black tabular-nums ${
                            isTop1
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-primary"
                          }`}
                        >
                          +
                          {driver.totalNC.toLocaleString("id-ID", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{" "}
                          <span className="text-xs font-bold">NC</span>
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {driver.jobs.toLocaleString("id-ID")} pengiriman selesai
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Right Sidebar: Rules & How to Participate */}
          <aside className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-24 space-y-4">
            <div className="rounded-2xl border border-border bg-card p-5 sm:p-6 space-y-5">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-primary/15 border border-primary/25 flex items-center justify-center shrink-0">
                  <ClipboardList className="w-4 h-4 text-primary" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-foreground">
                    Aturan dan Cara Ikut
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Ketentuan agar pengiriman masuk hitungan kontrak
                  </p>
                </div>
              </div>

              {/* Reward Highlight Box */}
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 space-y-2.5">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                    <Coins className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Hadiah Kontrak</span>
                  </p>
                  <p className="text-lg font-black text-foreground">
                    2x Base NC per pengiriman
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Dihitung otomatis oleh Bot Natasya saat pengiriman selesai tanpa
                    perlu klaim manual.
                  </p>
                </div>

                {dsBonusEnabled && (
                  <div className="pt-2.5 border-t border-amber-500/25 space-y-2">
                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                      <Award className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Extra Bonus Driving Score</span>
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-lg border border-emerald-500/30 bg-background/80 px-3 py-2">
                        <p className="text-[11px] font-semibold text-muted-foreground">
                          Grade A
                        </p>
                        <p className="text-sm font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                          +{gradeAPct}%{" "}
                          <span className="text-[11px] font-semibold text-muted-foreground">
                            ({(2 + gradeAPct / 100).toLocaleString("id-ID")}x)
                          </span>
                        </p>
                      </div>
                      <div className="rounded-lg border border-amber-500/40 bg-background/80 px-3 py-2">
                        <p className="text-[11px] font-semibold text-muted-foreground">
                          Grade S
                        </p>
                        <p className="text-sm font-black text-amber-600 dark:text-amber-400 tabular-nums">
                          +{gradeSPct}%{" "}
                          <span className="text-[11px] font-semibold text-muted-foreground">
                            ({(2 + gradeSPct / 100).toLocaleString("id-ID")}x)
                          </span>
                        </p>
                      </div>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      Wajib status Driving Score Aktif
                      {dsRequireRealMiles ? " dan pengiriman Real Miles." : "."}
                    </p>
                  </div>
                )}
              </div>

              {/* Numbered Real Rules List */}
              <ol className="space-y-4">
                {rulesList.map((rule) => (
                  <li
                    key={rule.num}
                    className="flex items-start gap-3 text-sm border-t border-border/60 pt-3.5 first:border-t-0 first:pt-0"
                  >
                    <span className="font-mono text-xs font-bold text-primary bg-primary/10 border border-primary/20 rounded-md px-1.5 py-0.5 shrink-0 mt-0.5">
                      {rule.num}
                    </span>
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-semibold text-foreground leading-snug">
                        {rule.title}
                      </p>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {rule.body}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}
