import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { ObjectId } from "mongodb";
import clientPromise from "@/lib/mongodb";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import { recalculateUserDrivingScore } from "@/lib/drivingScore";
import { jsonNoCache } from "@/lib/antiCache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const GUILD_ID = process.env.GUILD_ID || process.env.DISCORD_GUILD_ID || "863959415702028318";

function toWibDayKey(d: Date): string {
  const wib = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  return `${wib.getUTCFullYear()}-${String(wib.getUTCMonth() + 1).padStart(2, "0")}-${String(wib.getUTCDate()).padStart(2, "0")}`;
}

function toWibMonthKey(d: Date): string {
  const wib = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  return `${wib.getUTCFullYear()}-${String(wib.getUTCMonth() + 1).padStart(2, "0")}`;
}

function last6MonthKeys(now: Date): string[] {
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = wib.getUTCMonth(); // 0-indexed
  const keys: string[] = [];
  for (let i = 5; i >= 0; i--) {
    const dt = new Date(Date.UTC(y, m - i, 1));
    keys.push(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return keys;
}

function isRealMilesStatsType(statsType: unknown): boolean {
  const st = String(statsType || "").toLowerCase();
  return !st.includes("invalid") && !st.includes("race");
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * GET /api/storing/driver-check
 * Khusus Staff of Storing, Head of Storing, dan Web Owner.
 *
 * - `?q=...` : mencari daftar kandidat driver berdasarkan nama, Discord ID, atau Trucky ID.
 * - `?discordId=...` (& optional `refreshScore=1`) : mengambil dossier lengkap keaktifan,
 *   Driving Score, statistik Hardcore, catatan penalti, armada, dan 10 job terakhir.
 */
export async function GET(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const actorId = String(session.user.discordId);
    const access = await getStoringAccessForUser(actorId, session.user.role);
    if (!access.canModerateOrders) {
      return jsonNoCache(
        { error: "Akses ditolak. Fitur cek keaktifan khusus Staff of Storing, Head of Storing, atau Owner." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const targetDiscordId = String(searchParams.get("discordId") || "").trim();
    const query = String(searchParams.get("q") || "").trim();
    const forceRefreshScore = searchParams.get("refreshScore") === "1";

    const client = await clientPromise;
    const db = client.db();

    // MODE 1: Candidate Search
    if (!targetDiscordId) {
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const filter: Record<string, any> = {
        discordId: { $exists: true, $nin: ["", null] },
      };

      if (escaped) {
        filter.$or = [
          { name: { $regex: escaped, $options: "i" } },
          { discordId: { $regex: escaped, $options: "i" } },
          { truckyId: { $regex: escaped, $options: "i" } },
        ];
      } else {
        filter.isDriver = true;
      }

      const users = await db
        .collection("users")
        .find(filter, {
          projection: {
            name: 1,
            discordId: 1,
            truckyId: 1,
            image: 1,
            avatar: 1,
            role: 1,
            discordRole: 1,
            truckyRank: 1,
            isDriver: 1,
            isOnLeave: 1,
            level: 1,
            isBooster: 1,
            nismaraplus: 1,
            "drivingScore.score": 1,
            "drivingScore.grade": 1,
            "drivingScore.status": 1,
            "drivingScore.recent30dJobs": 1,
            "storingDivision.role": 1,
            "accountHold.status": 1,
          },
        })
        .sort({ "drivingScore.recent30dJobs": -1, level: -1, name: 1 })
        .limit(25)
        .toArray();

      return jsonNoCache({
        success: true,
        results: users.map((u: any) => ({
          discordId: String(u.discordId),
          name: u.name || "Driver",
          truckyId: u.truckyId ? String(u.truckyId) : null,
          avatar: u.image || u.avatar || null,
          role: u.role || "driver",
          isDriver: Boolean(u.isDriver),
          isOnLeave: Boolean(u.isOnLeave),
          isOnHold: Boolean(u.accountHold?.status),
          level: Number(u.level || 1),
          storingRole: u.storingDivision?.role || "none",
          drivingScore: {
            score: u.drivingScore?.score ?? null,
            grade: u.drivingScore?.grade || "UNRANKED",
            status: u.drivingScore?.status || "calibrating",
            recent30dJobs: Number(u.drivingScore?.recent30dJobs || 0),
          },
        })),
      });
    }

    // MODE 2: Full Candidate Vetting Dossier
    const user: any = await db
      .collection("users")
      .findOne(
        { discordId: targetDiscordId },
        {
          projection: {
            name: 1,
            discordId: 1,
            truckyId: 1,
            truckersmpId: 1,
            haulmpId: 1,
            image: 1,
            avatar: 1,
            role: 1,
            discordRole: 1,
            truckyRank: 1,
            isDriver: 1,
            isOnLeave: 1,
            isBooster: 1,
            isBestEmployeeETS2: 1,
            isBestEmployeeATS: 1,
            isTmpDriver: 1,
            isHaulmpDriver: 1,
            nismaraplus: 1,
            topManager: 1,
            level: 1,
            xp: 1,
            trackerLastSync: 1,
            trackerVersion: 1,
            drivingScore: 1,
            storingDivision: 1,
            accountHold: 1,
            createdAt: 1,
          },
        }
      );

    if (!user) {
      return jsonNoCache({ error: "User tidak ditemukan." }, { status: 404 });
    }

    const now = new Date();
    const cutoff7d = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const cutoff30d = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const cutoff90d = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    const scoreStaleMs = 60 * 60 * 1000; // 1 jam

    const needsScoreRecalc =
      forceRefreshScore ||
      !user.drivingScore ||
      !user.drivingScore.updatedAt ||
      now.getTime() - new Date(user.drivingScore.updatedAt).getTime() > scoreStaleMs;

    const userObjectId = new ObjectId(String(user._id));

    const [
      freshDrivingScore,
      allJobs,
      pointDoc,
      pointHistoryDocs,
      fleets,
      storingOrders,
    ] = await Promise.all([
      needsScoreRecalc
        ? recalculateUserDrivingScore(db, targetDiscordId)
        : Promise.resolve(user.drivingScore),
      db
        .collection("jobhistories")
        .find(
          { driverId: targetDiscordId },
          {
            projection: {
              routePath: 0,
              stops: 0,
              fines_events: 0,
              nc: 0,
              ncCost: 0,
              tax: 0,
            },
          }
        )
        .sort({ completedAt: -1, createdAt: -1 })
        .toArray(),
      db.collection("points").findOne({ userId: targetDiscordId, guildId: GUILD_ID }),
      db
        .collection("pointhistories")
        .find({ userId: targetDiscordId, guildId: GUILD_ID })
        .sort({ createdAt: -1 })
        .limit(8)
        .toArray(),
      db
        .collection("fleets")
        .find(
          { owner: userObjectId },
          {
            projection: {
              fleet_number: 1,
              fleet_name: 1,
              status: 1,
              model: 1,
              lastLocation: 1,
            },
          }
        )
        .limit(20)
        .toArray(),
      db
        .collection("fleetmaintenanceorders")
        .find(
          {
            $or: [
              { "storing.claimedByDiscordId": targetDiscordId },
              { "storing.assignmentHistory.crewDiscordId": targetDiscordId },
            ],
          },
          {
            projection: {
              status: 1,
              "storing.claimedByDiscordId": 1,
              "storing.driverRating": 1,
              "storing.assignmentHistory": 1,
            },
          }
        )
        .toArray(),
    ]);

    // Aggregate job metrics
    let totalCompleted = 0;
    let totalCanceled = 0;
    let totalKmAll = 0;

    let jobs7d = 0;
    let km7d = 0;
    const activeDays7dSet = new Set<string>();

    let jobs30d = 0;
    let km30d = 0;
    const activeDays30dSet = new Set<string>();

    let jobs90d = 0;
    let km90d = 0;

    let ets2Jobs = 0;
    let ets2Km = 0;
    let atsJobs = 0;
    let atsKm = 0;

    // Hardcore & Quality metrics (All-Time + 30d)
    let hcAllCount = 0;
    let hcAllRatingSum = 0;
    let hc30dCount = 0;
    let hc30dRatingSum = 0;

    let zeroDamageAllCount = 0;
    let zeroDamage30dCount = 0;
    let realMilesAllCount = 0;
    let realMiles30dCount = 0;

    let lastCompletedAt: Date | null = null;

    const monthKeys = last6MonthKeys(now);
    const monthlyMap = new Map<string, { month: string; jobs: number; km: number; hardcoreJobs: number }>();
    for (const mk of monthKeys) {
      monthlyMap.set(mk, { month: mk, jobs: 0, km: 0, hardcoreJobs: 0 });
    }

    const recentCompletedJobs: any[] = [];

    for (const j of allJobs as any[]) {
      const statusUpper = String(j.jobStatus || "").toUpperCase();
      const isCompleted = statusUpper === "COMPLETED" || j.status === "completed";
      const isCanceled = statusUpper === "CANCELED" || statusUpper === "TIMEOUT" || j.status === "failed";

      if (isCanceled) {
        totalCanceled++;
        continue;
      }
      if (!isCompleted) continue;

      totalCompleted++;
      const dt = new Date(j.completedAt || j.createdAt || now);
      const km = Math.max(0, Math.round(Number(j.distanceKm || j.plannedDistanceKm || 0)));
      totalKmAll += km;

      if (!lastCompletedAt || dt > lastCompletedAt) {
        lastCompletedAt = dt;
      }

      const gameStr = String(j.gameId || j.game || "1").toLowerCase();
      const isAts = gameStr === "2" || gameStr.includes("ats");
      if (isAts) {
        atsJobs++;
        atsKm += km;
      } else {
        ets2Jobs++;
        ets2Km += km;
      }

      const isHc = j.isHardcore === true;
      const hcRating = Number(j.hardcoreRating || 0);
      const dmgV = Number(j.damage?.vehicle || 0);
      const dmgT = Number(j.damage?.trailer || 0);
      const dmgC = Number(j.damage?.cargo || 0);
      const isZeroDmg = dmgV <= 0 && dmgT <= 0 && dmgC <= 0;
      const isRm = isRealMilesStatsType(j.statsType);

      if (isHc) {
        hcAllCount++;
        hcAllRatingSum += hcRating;
      }
      if (isZeroDmg) zeroDamageAllCount++;
      if (isRm) realMilesAllCount++;

      if (dt >= cutoff7d) {
        jobs7d++;
        km7d += km;
        activeDays7dSet.add(toWibDayKey(dt));
      }
      if (dt >= cutoff30d) {
        jobs30d++;
        km30d += km;
        activeDays30dSet.add(toWibDayKey(dt));
        if (isHc) {
          hc30dCount++;
          hc30dRatingSum += hcRating;
        }
        if (isZeroDmg) zeroDamage30dCount++;
        if (isRm) realMiles30dCount++;
      }
      if (dt >= cutoff90d) {
        jobs90d++;
        km90d += km;
      }

      const mk = toWibMonthKey(dt);
      const bucket = monthlyMap.get(mk);
      if (bucket) {
        bucket.jobs += 1;
        bucket.km += km;
        if (isHc) bucket.hardcoreJobs += 1;
      }

      if (recentCompletedJobs.length < 10) {
        recentCompletedJobs.push({
          jobId: String(j.jobId || ""),
          game: isAts ? "ATS" : "ETS2",
          gameMode: j.gameMode || "-",
          sourceCity: j.sourceCity || "-",
          destinationCity: j.destinationCity || "-",
          cargoName: j.cargoName || "-",
          distanceKm: km,
          isHardcore: isHc,
          hardcoreRating: round1(hcRating),
          isRealMiles: isRm,
          statsType: j.statsType || "real_miles",
          damageVehicle: round1(dmgV),
          damageCargo: round1(dmgC),
          maxSpeedKmh: Math.round(Number(j.maxSpeedKmh || 0)),
          lateDelivery: Boolean(j.lateDelivery),
          completedAt: dt.toISOString(),
        });
      }
    }

    // Storing division past record for this user
    let storingCompleted = 0;
    let storingReleased = 0;
    let storingRatingSum = 0;
    let storingRatingCount = 0;

    for (const o of storingOrders as any[]) {
      const history = Array.isArray(o.storing?.assignmentHistory)
        ? o.storing.assignmentHistory
        : [];
      for (const h of history) {
        if (String(h.crewDiscordId) === targetDiscordId) {
          if (h.outcome === "completed") storingCompleted++;
          if (h.outcome === "released") storingReleased++;
        }
      }
      if (
        String(o.storing?.claimedByDiscordId || "") === targetDiscordId &&
        o.storing?.driverRating?.stars
      ) {
        storingRatingSum += Number(o.storing.driverRating.stars);
        storingRatingCount++;
      }
    }

    const totalAttempts = totalCompleted + totalCanceled;
    const completionRate =
      totalAttempts > 0 ? round1((totalCompleted / totalAttempts) * 100) : 100;
    const daysSinceLastJob = lastCompletedAt
      ? Math.max(0, Math.floor((now.getTime() - lastCompletedAt.getTime()) / (24 * 60 * 60 * 1000)))
      : null;

    const totalPoints = Math.max(0, Number(pointDoc?.totalPoints || 0));
    const cdDate = user.storingDivision?.cooldownUntil
      ? new Date(user.storingDivision.cooldownUntil)
      : null;
    const isOnStoringCooldown = Boolean(cdDate && !Number.isNaN(cdDate.getTime()) && cdDate > now);

    // Screening signals (non-binding indicators to help Staff/Head read fast)
    const activitySignal =
      jobs30d >= 15
        ? { level: "good", label: `Sangat Aktif (${jobs30d} job / 30 hari)` }
        : jobs30d >= 5
          ? { level: "good", label: `Aktif (${jobs30d} job / 30 hari)` }
          : jobs30d >= 1
            ? { level: "warn", label: `Aktif Rendah (${jobs30d} job / 30 hari)` }
            : { level: "bad", label: "Pasif (0 job dalam 30 hari)" };

    const dsGrade = freshDrivingScore?.grade || "UNRANKED";
    const dsStatus = freshDrivingScore?.status || "calibrating";
    const drivingSignal =
      dsStatus === "active" && (dsGrade === "S" || dsGrade === "A")
        ? { level: "good", label: `Driving Score Grade ${dsGrade} (${freshDrivingScore.score})` }
        : dsStatus === "active" && dsGrade === "B"
          ? { level: "warn", label: `Driving Score Grade B (${freshDrivingScore.score})` }
          : dsStatus === "active"
            ? { level: "bad", label: `Driving Score Grade ${dsGrade} (${freshDrivingScore.score})` }
            : { level: "warn", label: dsStatus === "inactive" ? `Score Tidak Aktif (Terakhir Grade ${dsGrade})` : "Masih Kalibrasi (<5 job)" };

    const hc30dRate = jobs30d > 0 ? round1((hc30dCount / jobs30d) * 100) : 0;
    const hcAllRate = totalCompleted > 0 ? round1((hcAllCount / totalCompleted) * 100) : 0;
    const hcAllAvg = hcAllCount > 0 ? round1(hcAllRatingSum / hcAllCount) : 0;
    const hc30dAvg = hc30dCount > 0 ? round1(hc30dRatingSum / hc30dCount) : 0;

    const hardcoreSignal =
      hc30dCount >= 3 && hc30dAvg >= 4
        ? { level: "good", label: `Hardcore Baik (${hc30dRate}% • Rata-rata ${hc30dAvg}/5)` }
        : hcAllCount > 0
          ? { level: "warn", label: `Hardcore ${hc30dCount} job (30h) / ${hcAllCount} total` }
          : { level: "bad", label: "Belum pernah menyelesaikan job Hardcore" };

    const penaltySignal =
      totalPoints === 0
        ? { level: "good", label: "Catatan Penalti Bersih (0 Poin)" }
        : totalPoints <= 2
          ? { level: "warn", label: `Ada ${totalPoints} Poin Penalti Aktif` }
          : { level: "bad", label: `Poin Penalti Tinggi (${totalPoints} Poin)` };

    const statusSignal = user.accountHold?.status
      ? { level: "bad", label: "Akun Sedang Ditangguhkan (Hold)" }
      : user.isOnLeave
        ? { level: "warn", label: "Driver Sedang Cuti" }
        : !user.isDriver
          ? { level: "bad", label: "Status Bukan Driver Aktif" }
          : { level: "good", label: "Status Driver Aktif & Siap" };

    return jsonNoCache({
      success: true,
      profile: {
        discordId: String(user.discordId),
        name: user.name || "Driver",
        truckyId: user.truckyId ? String(user.truckyId) : null,
        avatar: user.image || user.avatar || null,
        role: user.role || "driver",
        discordRole: user.discordRole || user.role || "user",
        truckyRank: user.truckyRank || null,
        isDriver: Boolean(user.isDriver),
        isOnLeave: Boolean(user.isOnLeave),
        isOnHold: Boolean(user.accountHold?.status),
        holdReason: user.accountHold?.reason || null,
        isBooster: Boolean(user.isBooster),
        isNismaraPlus: Boolean(user.nismaraplus?.status),
        nismaraPlusStartedAt: user.nismaraplus?.startedAt
          ? new Date(user.nismaraplus.startedAt).toISOString()
          : null,
        isBestEmployeeETS2: Boolean(user.isBestEmployeeETS2),
        isBestEmployeeATS: Boolean(user.isBestEmployeeATS),
        topManager: user.topManager || null,
        isTmpDriver: Boolean(user.isTmpDriver),
        isHaulmpDriver: Boolean(user.isHaulmpDriver),
        level: Number(user.level || 1),
        xp: Number(user.xp || 0),
        joinedAt: user.createdAt ? new Date(user.createdAt).toISOString() : null,
        trackerLastSync: user.trackerLastSync ? new Date(user.trackerLastSync).toISOString() : null,
        trackerVersion: user.trackerVersion || null,
        storingRole: user.storingDivision?.role || "none",
      },
      signals: {
        activity: activitySignal,
        driving: drivingSignal,
        hardcore: hardcoreSignal,
        penalty: penaltySignal,
        status: statusSignal,
      },
      activity: {
        jobs7d,
        km7d,
        activeDays7d: activeDays7dSet.size,
        jobs30d,
        km30d,
        activeDays30d: activeDays30dSet.size,
        avgKmPerJob30d: jobs30d > 0 ? Math.round(km30d / jobs30d) : 0,
        jobs90d,
        km90d,
        totalCompleted,
        totalCanceled,
        completionRate,
        totalKmAll,
        ets2Jobs,
        ets2Km,
        atsJobs,
        atsKm,
        lastCompletedAt: lastCompletedAt ? lastCompletedAt.toISOString() : null,
        daysSinceLastJob,
        monthlyTrend: Array.from(monthlyMap.values()),
      },
      drivingScore: {
        score: freshDrivingScore?.score ?? null,
        grade: dsGrade,
        status: dsStatus,
        sampleSize: Number(freshDrivingScore?.sampleSize || 0),
        recent30dJobs: Number(freshDrivingScore?.recent30dJobs || 0),
        updatedAt: freshDrivingScore?.updatedAt
          ? new Date(freshDrivingScore.updatedAt).toISOString()
          : null,
        breakdown: freshDrivingScore?.breakdown || {
          safety: 0,
          speed: 0,
          traffic: 0,
          clean: 0,
          hardcoreBonus: 0,
          avgDamageVehicle: 0,
          avgDamageCargo: 0,
          realMilesRate: 0,
          finesPer1000Km: 0,
          onTimeRate: 100,
        },
      },
      hardcore: {
        count30d: hc30dCount,
        rate30d: hc30dRate,
        avgRating30d: hc30dAvg,
        countAll: hcAllCount,
        rateAll: hcAllRate,
        avgRatingAll: hcAllAvg,
        zeroDamage30d: zeroDamage30dCount,
        zeroDamageRate30d: jobs30d > 0 ? round1((zeroDamage30dCount / jobs30d) * 100) : 0,
        zeroDamageAll: zeroDamageAllCount,
        realMiles30d: realMiles30dCount,
        realMilesRate30d: jobs30d > 0 ? round1((realMiles30dCount / jobs30d) * 100) : 0,
        realMilesAll: realMilesAllCount,
      },
      discipline: {
        totalPoints,
        recentPenalties: pointHistoryDocs.map((p: any) => ({
          points: Number(p.points ?? p.amount ?? 0),
          type: p.type || "add",
          reason: p.reason || "-",
          createdAt: p.createdAt ? new Date(p.createdAt).toISOString() : null,
        })),
        storingHistory: {
          completedOrders: storingCompleted,
          releasedOrders: storingReleased,
          avgRating:
            storingRatingCount > 0 ? round1(storingRatingSum / storingRatingCount) : null,
          ratingCount: storingRatingCount,
          isOnCooldown: isOnStoringCooldown,
          cooldownUntil: isOnStoringCooldown && cdDate ? cdDate.toISOString() : null,
          cooldownReason: isOnStoringCooldown
            ? user.storingDivision?.cooldownReason || null
            : null,
          cooldownCount: Array.isArray(user.storingDivision?.cooldownHistory)
            ? user.storingDivision.cooldownHistory.length
            : 0,
        },
      },
      fleets: fleets.map((f: any) => ({
        id: String(f._id),
        fleetNumber: f.fleet_number || "-",
        fleetName: f.fleet_name || "Armada",
        status: f.status || "active",
        lastCity: f.lastLocation?.cityName || null,
      })),
      recentJobs: recentCompletedJobs,
    });
  } catch (err: any) {
    console.error("[GET /api/storing/driver-check] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal memuat data keaktifan driver." },
      { status: 500 }
    );
  }
}
