import React from "react";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import clientPromise from "@/lib/mongodb";
import {
  Truck,
  Bus,
  Car,
  Activity,
  AlertCircle,
  History,
  Wrench,
  Calendar,
  Coins,
  ArrowLeft,
  MapPin,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import FleetMaintenanceClient from "./FleetMaintenanceClient";
import StoringOrderTrackerClient from "./StoringOrderTrackerClient";
import ToggleDriverClient from "./ToggleDriverClient";
import FleetNameEditorClient from "./FleetNameEditorClient";
import FleetImageEditorClient from "./FleetImageEditorClient";
import { evaluateFleetMaintenance } from "@/lib/fleetMaintenance";

export const metadata = {
  title: "Fleet Detail",
};



export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export default async function FleetDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  if (!session?.user?.discordId) {
    redirect("/auth/signin");
  }

  const client = await clientPromise;
  const db = client.db();

  const user = await db
    .collection("users")
    .findOne({ discordId: session.user.discordId });
  if (!user) redirect("/auth/signin");

  // --- AUTO MIGRATION UNTUK TRUK LAMA ---
  // Jika truk ini tidak memiliki atribut owner, jadikan driver saat ini sebagai owner-nya
  const fleetCheck = await db.collection("fleets").findOne({ id: id });
  if (fleetCheck && !fleetCheck.owner && fleetCheck.driver) {
    await db.collection("fleets").updateOne({ id: id }, { $set: { owner: fleetCheck.driver } });
  }
  // ---------------------------------------

  // Get fleet by truckyId (id)
  const fleetData = await db
    .collection("fleets")
    .aggregate([
      { $match: { id: id, $or: [{ driver: user._id }, { owner: user._id }] } },
      {
        $lookup: {
          from: "fleetstores",
          localField: "model",
          foreignField: "_id",
          as: "modelInfo",
        },
      },
      { $unwind: { path: "$modelInfo", preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: "fleetbrands",
          localField: "modelInfo.brand",
          foreignField: "_id",
          as: "brandInfo",
        },
      },
      { $unwind: { path: "$brandInfo", preserveNullAndEmptyArrays: true } },
    ])
    .toArray();

  if (!fleetData || fleetData.length === 0) {
    return (
      <div className="max-w-7xl mx-auto p-6 text-center">
        <h1 className="text-2xl font-bold">
          Fleet not found or you don't have access.
        </h1>
        <Link
          href="/dashboard/garage/fleet"
          className="text-primary mt-4 block"
        >
          &larr; Back to Fleet
        </Link>
      </div>
    );
  }

  const fleet = fleetData[0];

  const jobHistories = await db
    .collection("jobhistories")
    .find({ "fleet_data.fleet_id": fleet._id, status: "completed" })
    .sort({ completedAt: -1 })
    .limit(10)
    .toArray();

  const maintenanceHistories = await db
    .collection("fleetmaintenanceorders")
    .find({ fleetId: fleet._id, status: "completed" })
    .sort({ maintenanceEndAt: -1 })
    .limit(10)
    .toArray();

  const allJobsCount = await db
    .collection("jobhistories")
    .countDocuments({ "fleet_data.fleet_id": fleet._id, status: "completed" });

  // Calculate Revenue
  const revenueAggregation = await db
    .collection("jobhistories")
    .aggregate([
      { $match: { "fleet_data.fleet_id": fleet._id, status: "completed" } },
      { $group: { _id: null, totalRevenue: { $sum: "$nc.total" } } },
    ])
    .toArray();
  const totalNCRevenue = revenueAggregation[0]?.totalRevenue || 0;

  // Fetch user's garage for mechanic boost preview
  const userGarage = await db
    .collection("garages")
    .findOne({ discordId: session.user.discordId });

  const evaluation = evaluateFleetMaintenance(
    fleet,
    userGarage?.mechanics || null,
  );
  const odometer = evaluation.odometer;
  const thresholds = {
    engine: evaluation.parts.engine.threshold,
    tires: evaluation.parts.tires.threshold,
    transmission: evaluation.parts.transmission.threshold,
    brakes: evaluation.parts.brakes.threshold,
  };
  const maintenanceCost = {
    engine: evaluation.parts.engine.maintCost,
    tires: evaluation.parts.tires.maintCost,
    transmission: evaluation.parts.transmission.maintCost,
    brakes: evaluation.parts.brakes.maintCost,
  };
  const replaceCost = {
    engine: evaluation.parts.engine.replaceCost,
    tires: evaluation.parts.tires.replaceCost,
    transmission: evaluation.parts.transmission.replaceCost,
    brakes: evaluation.parts.brakes.replaceCost,
  };
  const wear = {
    unfix_engine: evaluation.parts.engine.wearPercent,
    unfix_tires: evaluation.parts.tires.wearPercent,
    unfix_transmission: evaluation.parts.transmission.wearPercent,
    unfix_brakes: evaluation.parts.brakes.wearPercent,
  };
  const needsEngine = evaluation.parts.engine.mustMaintain;
  const needsTires = evaluation.parts.tires.mustMaintain;
  const needsTransmission = evaluation.parts.transmission.mustMaintain;
  const needsBrakes = evaluation.parts.brakes.mustMaintain;

  // Check if there is already an ongoing or pending maintenance/storing order
  const activeOrder = await db.collection("fleetmaintenanceorders").findOne({
    fleetId: fleet._id,
    status: {
      $in: [
        "pending",
        "processing",
        "waiting",
        "open_for_storing",
        "storing_claimed",
        "storing_in_transit",
        "ready_to_service",
        "in_service",
      ],
    },
  });

  // Check if there is a recent completed Storing order awaiting driver rating
  const unratedStoringOrder = !activeOrder
    ? await db.collection("fleetmaintenanceorders").findOne(
        {
          fleetId: fleet._id,
          serviceMode: { $in: ["storing_parts", "storing_towing"] },
          status: "completed",
          "storing.claimedByDiscordId": { $ne: null },
          "storing.isSelfStoring": { $ne: true },
          "storing.driverRating.score": null,
        },
        { sort: { updatedAt: -1 } }
      )
    : null;

  const isActiveStoringOrder =
    activeOrder &&
    (activeOrder.serviceMode === "storing_parts" ||
      activeOrder.serviceMode === "storing_towing");

  const rawGame = fleet.modelInfo?.game_id ?? fleet.game_id ?? 1;
  const isATS =
    String(rawGame).trim().toLowerCase() === "2" ||
    String(rawGame).trim().toLowerCase() === "ats";
  const rawType = String(fleet.modelInfo?.type || "truck")
    .trim()
    .toLowerCase();

  return (
    <div className="max-w-7xl mx-auto p-6 space-y-10 pb-10 animate-in fade-in duration-700">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <Link
            href="/dashboard/garage/fleet"
            className="text-muted-foreground hover:text-primary flex items-center gap-2 mb-2 text-sm font-bold uppercase tracking-wider"
          >
            <ArrowLeft size={16} /> Kembali
          </Link>
          <FleetNameEditorClient
            fleetId={fleet.id}
            currentCustomName={fleet.customName || null}
            modelName={fleet.modelInfo?.name}
            isOwner={String(fleet.owner) === String(user._id)}
          />
          <div className="flex flex-wrap items-center gap-2 mt-1.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest bg-background border border-border/70 text-foreground">
              <img
                src={
                  isATS
                    ? "https://images.nismara.my.id/img/american-truck-simulator.png"
                    : "https://images.nismara.my.id/img/euro-truck-simulator-2.png"
                }
                alt={isATS ? "ATS" : "ETS2"}
                className="h-3.5 w-auto object-contain"
              />
              {isATS ? "ATS" : "ETS2"}
            </span>
            {rawType === "bus" ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest bg-amber-500/15 text-amber-400 border border-amber-500/30">
                <Bus size={11} /> Bus / Coach
              </span>
            ) : rawType === "car" ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest bg-purple-500/15 text-purple-400 border border-purple-500/30">
                <Car size={11} /> Car / Scout
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest bg-sky-500/15 text-sky-400 border border-sky-500/30">
                <Truck size={11} /> Truck
              </span>
            )}
            <span className="text-foreground/40 font-bold uppercase text-[10px] tracking-[0.2em]">
              • Plat: {fleet.fleet_number} • ID: {fleet.id}
            </span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-3">
          {String(fleet.owner) === String(user._id) && (
            <ToggleDriverClient
              fleetId={fleet.id}
              isAssignedToMe={String(fleet.driver) === String(user._id)}
            />
          )}

          {activeOrder ? (
            <div className="bg-amber-500/10 border border-amber-500/20 text-amber-500 px-6 py-3 rounded-xl flex items-center gap-3">
              <Wrench size={20} className="animate-pulse" />
              <div>
                <p className="text-xs font-bold uppercase tracking-widest">
                  Status Servis
                </p>
                <p className="text-sm font-black uppercase">
                  {activeOrder.status === "pending"
                    ? "Menunggu Konfirmasi Staff"
                    : activeOrder.status === "waiting"
                      ? "Dalam Daftar Tunggu (Garasi)"
                      : activeOrder.status === "open_for_storing"
                        ? "Menunggu Kru Storing"
                        : activeOrder.status === "storing_claimed"
                          ? "Kru Storing Bersiap"
                          : activeOrder.status === "storing_in_transit"
                            ? "Kru Storing Dalam Perjalanan"
                            : activeOrder.status === "ready_to_service"
                              ? "Kru Tiba • Siap Servis"
                              : "Sedang Diservis"}
                </p>
                {activeOrder.status === "in_service" &&
                  activeOrder.maintenanceEndAt && (
                    <p className="text-[10px] font-bold uppercase tracking-widest mt-1 opacity-80">
                      Estimasi Selesai:{" "}
                      {new Date(
                        activeOrder.maintenanceEndAt,
                      ).toLocaleString("id-ID", {
                        timeZone: "Asia/Jakarta",
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}{" "}
                      WIB
                    </p>
                  )}
              </div>
            </div>
          ) : evaluation.hasAnyEligible ? (
            <div className="flex items-center gap-2.5">
              {!evaluation.hasMandatoryAny && (
                <div className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 px-4 py-3 rounded-xl flex items-center gap-2">
                  <Activity size={18} />
                  <p className="text-xs font-black uppercase tracking-wider">
                    Kondisi Prima
                  </p>
                </div>
              )}
              <FleetMaintenanceClient
                fleetId={fleet._id.toString()}
                evaluation={evaluation}
              />
            </div>
          ) : (
            <div className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 px-6 py-3 rounded-xl flex items-center gap-3">
              <Activity size={20} />
              <p className="text-sm font-black uppercase tracking-wider">
                Kondisi Prima
              </p>
            </div>
          )}
        </div>
      </div>

      {/* STORING UNIT LIVE TRACKER / DRIVER RATING */}
      {isActiveStoringOrder && (
        <StoringOrderTrackerClient
          order={JSON.parse(JSON.stringify(activeOrder))}
          currentDiscordId={String(session.user.discordId)}
        />
      )}
      {!isActiveStoringOrder && unratedStoringOrder && (
        <StoringOrderTrackerClient
          order={JSON.parse(JSON.stringify(unratedStoringOrder))}
          currentDiscordId={String(session.user.discordId)}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* LEFT COL: Stats & Parts */}
        <div className="lg:col-span-1 space-y-6">
          <div className="bg-card border border-border/50 rounded-2xl p-6 shadow-lg">
            <h2 className="text-lg font-black uppercase tracking-widest mb-4 flex items-center gap-2">
              <Activity size={18} className="text-primary" /> Ringkasan
              Kendaraan
            </h2>
            <div className="space-y-4">
              <div className="flex justify-between items-center pb-4 border-b border-border/30">
                <span className="text-muted-foreground text-sm font-bold uppercase flex items-center gap-1.5">
                  <MapPin size={14} className="text-primary" /> Lokasi Terakhir
                </span>
                <span className="font-bold text-sm text-right">
                  {fleet.lastLocation?.cityName
                    ? `${fleet.lastLocation.cityName}${fleet.lastLocation.country ? `, ${fleet.lastLocation.country}` : ""}`
                    : isATS
                      ? "Los Angeles (Kantor Pusat)"
                      : "Hannover (Kantor Pusat)"}
                </span>
              </div>
              <div className="flex justify-between items-center pb-4 border-b border-border/30">
                <span className="text-muted-foreground text-sm font-bold uppercase">
                  Odometer
                </span>
                <span className="font-black text-lg">
                  {odometer.toLocaleString("id-ID")} km
                </span>
              </div>
              <div className="flex justify-between items-center pb-4 border-b border-border/30">
                <span className="text-muted-foreground text-sm font-bold uppercase">
                  Total Job Selesai
                </span>
                <span className="font-black text-lg">{allJobsCount}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground text-sm font-bold uppercase flex items-center gap-1">
                  <Coins size={14} /> Total Revenue
                </span>
                <span className="font-black text-lg text-emerald-500">
                  {totalNCRevenue.toLocaleString("id-ID")} NC
                </span>
              </div>
            </div>
          </div>

          <div className="bg-card border border-border/50 rounded-2xl p-6 shadow-lg">
            <h2 className="text-lg font-black uppercase tracking-widest mb-4 flex items-center gap-2">
              <Wrench size={18} className="text-primary" /> Status Komponen
            </h2>
            <div className="space-y-4">
              {[
                {
                  name: "Mesin",
                  need: needsEngine,
                  limit: thresholds.engine,
                  cost: maintenanceCost.engine,
                },
                {
                  name: "Ban",
                  need: needsTires,
                  limit: thresholds.tires,
                  cost: maintenanceCost.tires,
                },
                {
                  name: "Transmisi",
                  need: needsTransmission,
                  limit: thresholds.transmission,
                  cost: maintenanceCost.transmission,
                },
                {
                  name: "Rem",
                  need: needsBrakes,
                  limit: thresholds.brakes,
                  cost: maintenanceCost.brakes,
                },
              ].map((part) => (
                <div
                  key={part.name}
                  className="bg-background/50 border border-border/50 p-4 rounded-xl"
                >
                  <div className="flex justify-between items-center mb-2">
                    <span className="font-bold uppercase tracking-wider text-sm">
                      {part.name}
                    </span>
                    {part.need ? (
                      <span className="text-[10px] bg-red-500/10 text-red-500 border border-red-500/20 px-2 py-1 rounded-full font-black uppercase">
                        Perlu Servis
                      </span>
                    ) : (
                      <span className="text-[10px] bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 px-2 py-1 rounded-full font-black uppercase">
                        OK
                      </span>
                    )}
                  </div>

                  <div className="w-full bg-secondary rounded-full h-2 mt-2 mb-1">
                    <div
                      className={`h-2 rounded-full ${part.need ? "bg-red-500" : "bg-primary"}`}
                      style={{
                        width: `${Math.min((odometer / part.limit) * 100, 100)}%`,
                      }}
                    ></div>
                  </div>
                  <div className="flex justify-between text-[10px] text-muted-foreground font-bold uppercase tracking-widest">
                    <span>
                      {odometer.toLocaleString("id-ID")} /{" "}
                      {part.limit.toLocaleString("id-ID")} KM
                    </span>
                    {part.need && (
                      <span className="text-red-400">
                        Biaya: {part.cost} NC
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-card border border-border/50 rounded-2xl p-6 shadow-lg">
            <h2 className="text-lg font-black uppercase tracking-widest mb-4 flex items-center gap-2">
              <AlertCircle size={18} className="text-red-500" /> Tingkat
              Kerusakan (Wear)
            </h2>
            <div className="space-y-4">
              {[
                {
                  name: "Mesin",
                  wear: wear.unfix_engine,
                  cost: replaceCost.engine,
                },
                {
                  name: "Ban",
                  wear: wear.unfix_tires,
                  cost: replaceCost.tires,
                },
                {
                  name: "Transmisi",
                  wear: wear.unfix_transmission,
                  cost: replaceCost.transmission,
                },
                {
                  name: "Rem",
                  wear: wear.unfix_brakes,
                  cost: replaceCost.brakes,
                },
              ].map((part) => (
                <div
                  key={part.name}
                  className="bg-background/50 border border-border/50 p-4 rounded-xl"
                >
                  <div className="flex justify-between items-center mb-2">
                    <span className="font-bold uppercase tracking-wider text-sm">
                      {part.name}
                    </span>
                    {part.wear >= 100 ? (
                      <span className="text-[10px] bg-red-500/10 text-red-500 border border-red-500/20 px-2 py-1 rounded-full font-black uppercase animate-pulse">
                        Ganti Baru!
                      </span>
                    ) : (
                      <span className="text-[10px] bg-amber-500/10 text-amber-500 border border-amber-500/20 px-2 py-1 rounded-full font-black uppercase">
                        Aman
                      </span>
                    )}
                  </div>

                  <div className="w-full bg-secondary rounded-full h-2 mt-2 mb-1 overflow-hidden">
                    <div
                      className={`h-2 rounded-full transition-all duration-1000 ${part.wear >= 100 ? "bg-red-500" : part.wear > 75 ? "bg-amber-500" : "bg-emerald-500"}`}
                      style={{ width: `${Math.min(part.wear, 100)}%` }}
                    ></div>
                  </div>
                  <div className="flex justify-between text-[10px] text-muted-foreground font-bold uppercase tracking-widest">
                    <span>{part.wear.toFixed(1)} / 100%</span>
                    {part.wear >= 100 && (
                      <span className="text-red-400">
                        Harga: {part.cost} NC
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* RIGHT COL: Job History & Image */}
        <div className="lg:col-span-2 space-y-6">
          <FleetImageEditorClient
            fleetId={fleet.id}
            currentCustomImage={fleet.customImage || null}
            modelPhotoUrl={fleet.modelInfo?.photo_url || null}
            brandLogoUrl={fleet.brandInfo?.logo_url || null}
            brandName={fleet.brandInfo?.name || null}
            modelName={fleet.modelInfo?.name || null}
            isOwner={String(fleet.owner) === String(user._id)}
            isNismaraPlus={(session?.user as any)?.nismaraplus?.status === true}
          />

          <div className="bg-card border border-border/50 rounded-2xl p-6 shadow-lg">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-lg font-black uppercase tracking-widest flex items-center gap-2">
                <History size={18} className="text-primary" /> Riwayat Pekerjaan
                Terakhir
              </h2>
            </div>

            {jobHistories.length > 0 ? (
              <div className="space-y-3">
                {jobHistories.map((job) => (
                  <div
                    key={job._id.toString()}
                    className="bg-background/50 border border-border/50 p-4 rounded-xl flex justify-between items-center hover:bg-muted/50 transition-colors"
                  >
                    <div>
                      <h3 className="font-bold text-sm">
                        {job.sourceCity} &rarr; {job.destinationCity}
                      </h3>
                      <p className="text-xs text-muted-foreground uppercase tracking-wider">
                        {job.cargoName} • {job.distanceKm} km
                      </p>
                    </div>
                    <div className="text-right">
                      {(() => {
                        const val =
                          typeof job.revenue === "number"
                            ? job.revenue
                            : (job.nc?.total ?? 0);
                        return (
                          <p
                            className={`font-black text-sm ${
                              val < 0
                                ? "text-red-400"
                                : val > 0
                                  ? "text-emerald-500"
                                  : "text-muted-foreground"
                            }`}
                          >
                            {val > 0 ? "+" : ""}
                            {val.toLocaleString("id-ID")} NC
                          </p>
                        );
                      })()}
                      <p className="text-[10px] text-muted-foreground uppercase tracking-widest">
                        {new Date(job.completedAt).toLocaleDateString("id-ID")}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                <History size={32} className="mx-auto mb-3 opacity-20" />
                <p className="text-sm font-bold uppercase tracking-widest">
                  Belum ada riwayat pekerjaan
                </p>
              </div>
            )}
          </div>

          <div className="bg-card border border-border/50 rounded-2xl p-6 shadow-lg">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-lg font-black uppercase tracking-widest flex items-center gap-2">
                <Wrench size={18} className="text-primary" /> Riwayat Servis &
                Penggantian
              </h2>
            </div>

            {maintenanceHistories.length > 0 ? (
              <div className="space-y-3">
                {maintenanceHistories.map((order) => {
                  const isReplace = order.type === "replace";
                  const parts = [];
                  if (order.components?.engine) parts.push("Mesin");
                  if (order.components?.tires) parts.push("Ban");
                  if (order.components?.transmission) parts.push("Transmisi");
                  if (order.components?.brakes) parts.push("Rem");

                  return (
                    <div
                      key={order._id.toString()}
                      className="bg-background/50 border border-border/50 p-4 rounded-xl flex justify-between items-center hover:bg-muted/50 transition-colors"
                    >
                      <div>
                        <h3 className="font-bold text-sm flex items-center gap-2">
                          {isReplace ? "🔄 Ganti Baru" : "🔧 Servis Rutin"}
                        </h3>
                        <p className="text-xs text-muted-foreground uppercase tracking-wider mt-1">
                          {parts.join(", ")}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-black text-red-500 text-sm">
                          -{order.totalPrice?.toLocaleString("id-ID") || 0} NC
                        </p>
                        <p className="text-[10px] text-muted-foreground uppercase tracking-widest mt-1">
                          {order.maintenanceEndAt
                            ? new Date(
                                order.maintenanceEndAt,
                              ).toLocaleDateString("id-ID")
                            : ""}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                <Wrench size={32} className="mx-auto mb-3 opacity-20" />
                <p className="text-sm font-bold uppercase tracking-widest">
                  Belum ada riwayat servis
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
