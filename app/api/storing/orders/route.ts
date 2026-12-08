import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import clientPromise from "@/lib/mongodb";
import { getWebConfig } from "@/lib/webConfig";
import {
  getActiveOngoingJobForUser,
  getCrewDailyStoringCount,
  getStoringAccessForUser,
} from "@/lib/storingAuth";
import { jsonNoCache } from "@/lib/antiCache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const discordId = String(session.user.discordId);
    const access = await getStoringAccessForUser(discordId, session.user.role);
    if (!access.canAccessPortal) {
      return jsonNoCache(
        { error: "Akses ditolak. Menu ini khusus Divisi Storing Unit." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const gameFilter = searchParams.get("game") || "all";
    const modeFilter = searchParams.get("mode") || "all";

    const [client, webConfig] = await Promise.all([clientPromise, getWebConfig()]);
    const db = client.db();

    const userDoc = await db
      .collection("users")
      .findOne({ discordId }, { projection: { truckyId: 1, name: 1 } });

    const [ongoingJob, dailyCount] = await Promise.all([
      getActiveOngoingJobForUser(discordId, userDoc?.truckyId),
      getCrewDailyStoringCount(discordId),
    ]);

    const baseLookupStages: any[] = [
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
          from: "fleetstores",
          localField: "fleetInfo.model",
          foreignField: "_id",
          as: "modelInfo",
        },
      },
      { $unwind: { path: "$modelInfo", preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: "users",
          localField: "userRef",
          foreignField: "_id",
          as: "driverInfo",
        },
      },
      { $unwind: { path: "$driverInfo", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          "driverInfo.email": 0,
          "driverInfo.trackerToken": 0,
        },
      },
    ];

    const openMatch: Record<string, any> = {
      status: "open_for_storing",
      serviceMode: { $in: ["storing_parts", "storing_towing"] },
    };
    if (gameFilter === "1" || gameFilter === "2") {
      openMatch.gameId = gameFilter;
    }
    if (modeFilter === "storing_parts" || modeFilter === "storing_towing") {
      openMatch.serviceMode = modeFilter;
    }

    const [openOrders, myActiveOrders, inServiceOrders, myHistory, moderationOrders] = await Promise.all([
      db
        .collection("fleetmaintenanceorders")
        .aggregate([
          { $match: openMatch },
          { $sort: { createdAt: 1 } },
          { $limit: 100 },
          ...baseLookupStages,
        ])
        .toArray(),

      db
        .collection("fleetmaintenanceorders")
        .aggregate([
          {
            $match: {
              "storing.claimedByDiscordId": discordId,
              status: {
                $in: ["storing_claimed", "storing_in_transit", "ready_to_service"],
              },
            },
          },
          { $sort: { updatedAt: -1 } },
          ...baseLookupStages,
        ])
        .toArray(),

      db
        .collection("fleetmaintenanceorders")
        .aggregate([
          {
            $match: {
              status: "in_service",
              serviceMode: { $in: ["storing_parts", "storing_towing"] },
            },
          },
          { $sort: { maintenanceEndAt: 1, updatedAt: 1 } },
          { $limit: 100 },
          ...baseLookupStages,
        ])
        .toArray(),

      db
        .collection("fleetmaintenanceorders")
        .aggregate([
          {
            $match: {
              "storing.claimedByDiscordId": discordId,
              status: { $in: ["in_service", "completed", "cancelled"] },
              serviceMode: { $in: ["storing_parts", "storing_towing"] },
            },
          },
          { $sort: { updatedAt: -1 } },
          { $limit: 50 },
          ...baseLookupStages,
        ])
        .toArray(),

      access.canModerateOrders
        ? db
            .collection("fleetmaintenanceorders")
            .aggregate([
              {
                $match: {
                  serviceMode: { $in: ["storing_parts", "storing_towing"] },
                  status: {
                    $in: [
                      "open_for_storing",
                      "storing_claimed",
                      "storing_in_transit",
                      "ready_to_service",
                      "in_service",
                    ],
                  },
                },
              },
              { $sort: { createdAt: 1 } },
              { $limit: 150 },
              ...baseLookupStages,
            ])
            .toArray()
        : Promise.resolve([]),
    ]);

    const myStatsAgg = await db
      .collection("fleetmaintenanceorders")
      .aggregate([
        {
          $match: {
            "storing.claimedByDiscordId": discordId,
            "storing.paidAt": { $ne: null },
          },
        },
        {
          $group: {
            _id: null,
            completedDeliveries: { $sum: 1 },
            totalEarnings: {
              $sum: {
                $ifNull: [
                  "$storing.effectiveCrewPayout",
                  { $ifNull: ["$storing.crewPayoutAmount", 0] },
                ],
              },
            },
            totalDistanceKm: {
              $sum: {
                $ifNull: [
                  "$storing.actualDistanceKm",
                  { $ifNull: ["$storing.estimatedDistanceKm", 0] },
                ],
              },
            },
            ratedCount: {
              $sum: {
                $cond: [{ $gt: ["$storing.driverRating.score", 0] }, 1, 0],
              },
            },
            ratingSum: {
              $sum: { $ifNull: ["$storing.driverRating.score", 0] },
            },
          },
        },
      ])
      .toArray();

    const ms = myStatsAgg[0] || {
      completedDeliveries: 0,
      totalEarnings: 0,
      totalDistanceKm: 0,
      ratedCount: 0,
      ratingSum: 0,
    };

    const serialize = (arr: any[]) => JSON.parse(JSON.stringify(arr));

    return jsonNoCache({
      success: true,
      access,
      config: webConfig.storingUnit,
      ongoingJob,
      dailyQuota: {
        used: dailyCount,
        limit: webConfig.storingUnit.rules.dailyOrderLimitPerCrew || 0,
      },
      myStats: {
        completedDeliveries: ms.completedDeliveries,
        totalEarnings: ms.totalEarnings,
        totalDistanceKm: Math.round(ms.totalDistanceKm),
        avgRating:
          ms.ratedCount > 0 ? Number((ms.ratingSum / ms.ratedCount).toFixed(2)) : null,
      },
      openOrders: serialize(openOrders),
      myActiveOrders: serialize(myActiveOrders),
      inServiceOrders: serialize(inServiceOrders),
      myHistory: serialize(myHistory),
      moderationOrders: serialize(moderationOrders),
    });
  } catch (err: any) {
    console.error("[GET /api/storing/orders] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal memuat data Divisi Storing Unit." },
      { status: 500 }
    );
  }
}
