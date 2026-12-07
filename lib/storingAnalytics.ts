import type { Db } from "mongodb";
import type { WebConfig } from "@/lib/webConfig";
import type { StoringAnalyticsPdfInput } from "@/lib/storingPdf";

export interface StoringAnalyticsParams {
  period?: string; // "7d" | "30d" | "month" | "all"
  month?: string; // "YYYY-MM"
  game?: string; // "all" | "1" | "2"
  mode?: string; // "all" | "storing_parts" | "storing_towing"
}

export function resolvePeriodRange(period = "30d", month?: string): {
  startDate: Date | null;
  endDate: Date | null;
  periodLabel: string;
} {
  const now = new Date();
  if (period === "all") {
    return { startDate: null, endDate: null, periodLabel: "Semua Waktu" };
  }
  if (period === "7d") {
    return {
      startDate: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000),
      endDate: now,
      periodLabel: "7 Hari Terakhir",
    };
  }
  if (period === "month" && month && /^\d{4}-\d{2}$/.test(month)) {
    const [y, m] = month.split("-").map(Number);
    const start = new Date(`${month}-01T00:00:00+07:00`);
    const nextMonthY = m === 12 ? y + 1 : y;
    const nextMonthM = m === 12 ? 1 : m + 1;
    const end = new Date(
      `${nextMonthY}-${String(nextMonthM).padStart(2, "0")}-01T00:00:00+07:00`
    );
    const label = start.toLocaleDateString("id-ID", {
      timeZone: "Asia/Jakarta",
      month: "long",
      year: "numeric",
    });
    return { startDate: start, endDate: end, periodLabel: label };
  }
  return {
    startDate: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
    endDate: now,
    periodLabel: "30 Hari Terakhir",
  };
}

export async function buildStoringAnalytics(
  db: Db,
  webConfig: WebConfig,
  params: StoringAnalyticsParams
) {
  const { startDate, endDate, periodLabel } = resolvePeriodRange(
    params.period || "30d",
    params.month
  );
  const gameFilter = params.game === "1" || params.game === "2" ? params.game : "all";
  const modeFilter =
    params.mode === "storing_parts" || params.mode === "storing_towing"
      ? params.mode
      : "all";

  const match: Record<string, any> = {
    serviceMode:
      modeFilter === "all"
        ? { $in: ["storing_parts", "storing_towing"] }
        : modeFilter,
  };
  if (gameFilter !== "all") match.gameId = gameFilter;
  if (startDate || endDate) {
    match.createdAt = {};
    if (startDate) match.createdAt.$gte = startDate;
    if (endDate) match.createdAt.$lt = endDate;
  }

  const orders = await db
    .collection("fleetmaintenanceorders")
    .aggregate([
      { $match: match },
      { $sort: { createdAt: -1 } },
      {
        $lookup: {
          from: "fleets",
          localField: "fleetId",
          foreignField: "_id",
          as: "fleetInfo",
        },
      },
      { $unwind: { path: "$fleetInfo", preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: "users",
          localField: "userRef",
          foreignField: "_id",
          as: "driverInfo",
        },
      },
      { $unwind: { path: "$driverInfo", preserveNullAndEmptyArrays: true } },
    ])
    .toArray();

  const crewUsers = await db
    .collection("users")
    .find(
      { "storingDivision.role": { $in: ["head", "staff", "member"] } },
      { projection: { discordId: 1, name: 1, storingDivision: 1, truckyId: 1 } }
    )
    .toArray();

  const slaThresholdMin =
    Math.max(1, Number(webConfig.storingUnit.rules.slaReminderHours || 6)) * 60;

  let completedOrders = 0;
  let activeOrders = 0;
  let cancelledOrders = 0;
  let partsOrders = 0;
  let towingOrders = 0;
  let slaEligible = 0;
  let slaMet = 0;
  let totalDistanceKm = 0;
  let totalComponentCost = 0;
  let totalDriverStoringFee = 0;
  let totalCompanySubsidy = 0;
  let totalCrewPayout = 0;

  const responseMins: number[] = [];
  const prepMins: number[] = [];
  const deliveryMins: number[] = [];
  const handoverMins: number[] = [];

  const hubMap = new Map<string, { hubLabel: string; orders: number; totalKm: number }>();
  const cityMap = new Map<string, number>();

  // Per-crew map seeded with active roster so 0-order crew members still appear in report
  const now = new Date();
  const crewMap = new Map<
    string,
    {
      discordId: string;
      name: string;
      role: string;
      completed: number;
      released: number;
      gameCanceledReleases: number;
      totalKm: number;
      responseMins: number[];
      deliveryMins: number[];
      ratings: number[];
      totalPayout: number;
      isOnCooldown: boolean;
      cooldownUntil: string | null;
      cooldownReason: string | null;
      cooldownCount: number;
      jobs: any[];
    }
  >();

  for (const u of crewUsers) {
    const id = String(u.discordId);
    const cdDate = u.storingDivision?.cooldownUntil
      ? new Date(u.storingDivision.cooldownUntil)
      : null;
    const onCd = Boolean(cdDate && !Number.isNaN(cdDate.getTime()) && cdDate > now);
    crewMap.set(id, {
      discordId: id,
      name: String(u.name || "Kru"),
      role: String(u.storingDivision?.role || "member"),
      completed: 0,
      released: 0,
      gameCanceledReleases: 0,
      totalKm: 0,
      responseMins: [],
      deliveryMins: [],
      ratings: [],
      totalPayout: 0,
      isOnCooldown: onCd,
      cooldownUntil: onCd && cdDate ? cdDate.toISOString() : null,
      cooldownReason: onCd ? u.storingDivision?.cooldownReason || null : null,
      cooldownCount: Array.isArray(u.storingDivision?.cooldownHistory)
        ? u.storingDivision.cooldownHistory.length
        : 0,
      jobs: [],
    });
  }

  const ensureCrew = (discordId: string, name: string, role: string) => {
    if (!crewMap.has(discordId)) {
      crewMap.set(discordId, {
        discordId,
        name: name || "Kru",
        role: role || "member",
        completed: 0,
        released: 0,
        gameCanceledReleases: 0,
        totalKm: 0,
        responseMins: [],
        deliveryMins: [],
        ratings: [],
        totalPayout: 0,
        isOnCooldown: false,
        cooldownUntil: null,
        cooldownReason: null,
        cooldownCount: 0,
        jobs: [],
      });
    }
    return crewMap.get(discordId)!;
  };

  const incidents: { label: string; detail: string; at: string }[] = [];

  for (const o of orders) {
    const st = o.storing || {};
    if (o.serviceMode === "storing_towing") towingOrders++;
    else partsOrders++;

    if (o.status === "completed") completedOrders++;
    else if (o.status === "cancelled") cancelledOrders++;
    else activeOrders++;

    if (o.status !== "cancelled") {
      totalComponentCost += Math.max(0, Number(o.basePrice || 0) - Number(o.voucherDiscount || 0));
      totalDriverStoringFee += Number(st.driverStoringFee || 0);
      totalCompanySubsidy += Number(st.companySubsidyFee || 0);
    }

    const km = Number(st.actualDistanceKm ?? st.estimatedDistanceKm ?? 0);
    if (st.paidAt) {
      totalDistanceKm += km;
      totalCrewPayout += Number(st.effectiveCrewPayout ?? st.crewPayoutAmount ?? 0);
    }

    if (st.timeToFirstClaimMinutes != null) {
      slaEligible++;
      const resp = Number(st.timeToFirstClaimMinutes);
      responseMins.push(resp);
      if (resp <= slaThresholdMin) slaMet++;
    } else if (o.status === "open_for_storing") {
      slaEligible++;
      const openElapsed = Math.round((now.getTime() - new Date(o.createdAt).getTime()) / 60000);
      if (openElapsed <= slaThresholdMin) slaMet++;
    }

    if (st.prepTimeMinutes != null) prepMins.push(Number(st.prepTimeMinutes));
    if (st.elapsedDeliveryMinutes != null) deliveryMins.push(Number(st.elapsedDeliveryMinutes));
    if (st.handoverWaitMinutes != null) handoverMins.push(Number(st.handoverWaitMinutes));

    // Hub load & top cities
    const hubKey = st.hubLabel || st.hubCityName || "Lainnya";
    const prevHub = hubMap.get(hubKey) || { hubLabel: hubKey, orders: 0, totalKm: 0 };
    prevHub.orders++;
    prevHub.totalKm += km;
    hubMap.set(hubKey, prevHub);

    if (st.fleetCityName) {
      cityMap.set(st.fleetCityName, (cityMap.get(st.fleetCityName) || 0) + 1);
    }

    // Track assignmentHistory releases for accurate Completion Rate
    const assignments: any[] = Array.isArray(st.assignmentHistory) ? st.assignmentHistory : [];
    for (const asgn of assignments) {
      if (!asgn?.crewDiscordId) continue;
      const c = ensureCrew(String(asgn.crewDiscordId), asgn.crewName, asgn.crewRole);
      if (asgn.releasedAt && asgn.releaseCategory !== "completed" && asgn.releaseCategory !== "cancelled") {
        c.released++;
        if (asgn.releaseCategory === "game_update_or_canceled") {
          c.gameCanceledReleases++;
        }
        c.jobs.push({
          orderId: String(o._id),
          spkNumber: st.spkNumber || "-",
          outcome: "released",
          releaseCategory: asgn.releaseCategory,
          releaseReason: asgn.releaseReason,
          route: `${st.dispatchFromCity || "-"} -> ${st.dispatchToCity || "-"}`,
          distanceKm: Math.round(km),
          truckyJobId: null,
          payout: 0,
          rating: null,
          date: asgn.releasedAt,
        });
      }
    }

    // Track final delivered crew stats
    if (st.paidAt && st.claimedByDiscordId) {
      const c = ensureCrew(String(st.claimedByDiscordId), st.claimedByName, st.claimedByRole);
      const payout = Number(st.effectiveCrewPayout ?? st.crewPayoutAmount ?? 0);
      c.completed++;
      c.totalKm += km;
      c.totalPayout += payout;
      if (st.timeToFinalClaimMinutes != null) c.responseMins.push(Number(st.timeToFinalClaimMinutes));
      if (st.elapsedDeliveryMinutes != null) c.deliveryMins.push(Number(st.elapsedDeliveryMinutes));
      if (st.driverRating?.score) c.ratings.push(Number(st.driverRating.score));
      c.jobs.push({
        orderId: String(o._id),
        spkNumber: st.spkNumber || "-",
        outcome: "completed",
        serviceMode: o.serviceMode,
        fleetNumber: o.fleetInfo?.fleet_number || "-",
        driverName: o.driverInfo?.name || "-",
        route: `${st.dispatchFromCity || "-"} -> ${st.dispatchToCity || "-"}`,
        distanceKm: Math.round(km),
        truckyJobId: st.truckyJobId || null,
        responseMin: st.timeToFinalClaimMinutes ?? null,
        deliveryMin: st.elapsedDeliveryMinutes ?? null,
        payout,
        isSelfStoring: Boolean(st.isSelfStoring),
        forceCompleted: Boolean(st.forceCompletedByDiscordId),
        rating: st.driverRating?.score ?? null,
        ratingComment: st.driverRating?.comment ?? null,
        date: st.arrivedAt || o.updatedAt,
      });
    }

    if (st.forceCompletedByDiscordId) {
      incidents.push({
        label: "Force Complete",
        detail: `${st.spkNumber || o._id} oleh ${st.forceCompletedByName}: ${st.forceCompletedReason}`,
        at: st.arrivedAt ? new Date(st.arrivedAt).toISOString() : new Date(o.updatedAt).toISOString(),
      });
    }
  }

  // Add policy audit log entries to incidents
  for (const log of (webConfig.storingUnit.settingsAuditLog || []).slice(0, 10)) {
    incidents.push({
      label: "Perubahan Kebijakan",
      detail: `${log.actorName}: ${log.summary}${log.note ? ` (${log.note})` : ""}`,
      at: log.at,
    });
  }

  const avg = (arr: number[]) =>
    arr.length > 0 ? Number((arr.reduce((s, v) => s + v, 0) / arr.length).toFixed(1)) : null;

  const hubStats = Array.from(hubMap.values())
    .map((h) => ({
      hubLabel: h.hubLabel,
      orders: h.orders,
      avgDistanceKm: h.orders > 0 ? Math.round(h.totalKm / h.orders) : 0,
    }))
    .sort((a, b) => b.orders - a.orders);

  const topCities = Array.from(cityMap.entries())
    .map(([cityName, count]) => ({ cityName, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const crewReport = Array.from(crewMap.values())
    .map((c) => {
      const denom = c.completed + c.released;
      const completionRate = denom > 0 ? (c.completed / denom) * 100 : 100;
      return {
        discordId: c.discordId,
        name: c.name,
        role: c.role,
        completed: c.completed,
        released: c.released,
        gameCanceledReleases: c.gameCanceledReleases,
        completionRate: Number(completionRate.toFixed(1)),
        totalKm: Math.round(c.totalKm),
        avgResponseMin: avg(c.responseMins),
        avgDeliveryMin: avg(c.deliveryMins),
        avgRating: avg(c.ratings),
        ratingCount: c.ratings.length,
        totalPayout: Math.round(c.totalPayout),
        isOnCooldown: c.isOnCooldown,
        cooldownUntil: c.cooldownUntil,
        cooldownReason: c.cooldownReason,
        cooldownCount: c.cooldownCount,
        jobs: c.jobs
          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
          .slice(0, 50),
      };
    })
    .sort((a, b) => b.completed - a.completed || b.totalKm - a.totalKm);

  const summary = {
    totalOrders: orders.length,
    completedOrders,
    activeOrders,
    cancelledOrders,
    partsOrders,
    towingOrders,
    slaOnTimeRate:
      slaEligible > 0 ? Number(((slaMet / slaEligible) * 100).toFixed(1)) : 100,
    avgResponseMinutes: avg(responseMins),
    avgPrepMinutes: avg(prepMins),
    avgDeliveryMinutes: avg(deliveryMins),
    avgHandoverMinutes: avg(handoverMins),
    totalDistanceKm: Math.round(totalDistanceKm),
    totalComponentCost: Math.round(totalComponentCost),
    totalDriverStoringFee: Math.round(totalDriverStoringFee),
    totalCompanySubsidy: Math.round(totalCompanySubsidy),
    totalCrewPayout: Math.round(totalCrewPayout),
  };

  const gameFilterLabel =
    gameFilter === "1" ? "ETS2" : gameFilter === "2" ? "ATS" : "Semua Game";
  const typeFilterLabel =
    modeFilter === "storing_parts"
      ? "Antar Sparepart"
      : modeFilter === "storing_towing"
        ? "Towing Ganti Part"
        : "Semua Layanan";

  const pdfInput: StoringAnalyticsPdfInput = {
    periodLabel,
    gameFilterLabel,
    typeFilterLabel,
    summary,
    hubStats,
    topCities,
    crewReport,
    incidents,
  };

  return {
    periodLabel,
    gameFilterLabel,
    typeFilterLabel,
    summary,
    hubStats,
    topCities,
    crewReport,
    incidents,
    rawOrders: orders,
    pdfInput,
  };
}
