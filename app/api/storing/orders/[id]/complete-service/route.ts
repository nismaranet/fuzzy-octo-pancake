import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { ObjectId } from "mongodb";
import mongoose from "mongoose";
import dbConnect from "@/lib/mongoose";
import FleetMaintenanceOrder from "@/lib/models/FleetMaintenanceOrder";
import Fleet from "@/lib/models/Fleet";
import "@/lib/models/FleetStore";
import "@/lib/models/FleetBrand";
import "@/lib/models/GarageSlot";
import User from "@/lib/models/User";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import { getWebConfig } from "@/lib/webConfig";
import {
  buildStoringArchiveEmbed,
  deleteStoringTicketChannel,
  postStoringDiscordMessage,
} from "@/lib/storingDiscord";
import { generateStoringOrderPdf } from "@/lib/storingPdf";
import { FLEET_MAINTENANCE_INTERVALS, FLEET_PART_KEYS } from "@/lib/fleetMaintenance";
import { sendPersonalNotification } from "@/lib/services/NotificationService";
import { checkRateLimit } from "@/lib/rateLimit";
import { jsonNoCache } from "@/lib/antiCache";
import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const discordId = String(session.user.discordId);
    if (!checkRateLimit(discordId, "storing-complete-service", 3000)) {
      return jsonNoCache(
        { error: "Terlalu banyak permintaan. Mohon tunggu sesaat." },
        { status: 429 }
      );
    }

    if (!ObjectId.isValid(id)) {
      return jsonNoCache({ error: "ID order tidak valid." }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const reason = String(body?.reason || "").trim().slice(0, 300);
    if (!reason) {
      return jsonNoCache(
        { error: "Alasan penyelesaian servis manual wajib diisi." },
        { status: 400 }
      );
    }

    await dbConnect();
    const access = await getStoringAccessForUser(discordId, session.user.role);
    if (!access.canModerateOrders) {
      return jsonNoCache(
        {
          error:
            "Akses ditolak. Hanya Staff/Head of Storing atau Owner yang dapat menyelesaikan servis secara manual.",
        },
        { status: 403 }
      );
    }

    const existing: any = await FleetMaintenanceOrder.findById(id).lean();
    if (!existing) {
      return jsonNoCache({ error: "Order Storing tidak ditemukan." }, { status: 404 });
    }

    if (
      existing.serviceMode !== "storing_parts" &&
      existing.serviceMode !== "storing_towing"
    ) {
      return jsonNoCache(
        { error: "Order ini bukan order Divisi Storing Unit." },
        { status: 400 }
      );
    }

    if (existing.status !== "in_service") {
      return jsonNoCache(
        { error: "Hanya order yang sedang diservis yang dapat diselesaikan." },
        { status: 400 }
      );
    }

    const now = new Date();
    const actorName = session.user.name || "Pengurus Storing";
    const freedSlotId = existing.slotNumber;

    // Atomic status transition (anti-race-condition with automatic maintenance schedule)
    const updatedOrder: any = await FleetMaintenanceOrder.findOneAndUpdate(
      {
        _id: id,
        status: "in_service",
        serviceMode: { $in: ["storing_parts", "storing_towing"] },
      },
      {
        $set: {
          status: "completed",
          slotNumber: null,
        },
        $push: {
          "storing.historyLog": {
            action: "service_completed_manual",
            actorDiscordId: discordId,
            actorName,
            note: `Servis diselesaikan manual oleh ${actorName}. Alasan: ${reason}`,
            at: now,
          },
        },
      },
      { returnDocument: "after" }
    );

    if (!updatedOrder) {
      return jsonNoCache(
        { error: "Order servis ini sudah selesai diproses sebelumnya." },
        { status: 409 }
      );
    }

    // Free any legacy garage slot reference if present
    try {
      const garageSlot = await mongoose.model("GarageSlot").findOne({
        $or: [
          ...(freedSlotId ? [{ slotId: freedSlotId }] : []),
          { currentOrderId: updatedOrder._id },
        ],
      });
      if (garageSlot) {
        const newCondition = Math.max(0, (garageSlot.condition ?? 100) - 2);
        garageSlot.condition = newCondition;
        garageSlot.status = newCondition > 0 ? "available" : "broken";
        garageSlot.currentOrderId = null;
        garageSlot.fleetId = null;
        await garageSlot.save();
      }
    } catch (slotErr) {
      console.error("[complete-service] Non-fatal slot cleanup error:", slotErr);
    }

    // Restore fleet status, reset wear for replaced parts, and update next maintenance intervals
    const fleet: any = await Fleet.findById(updatedOrder.fleetId).populate("model");
    if (fleet) {
      fleet.status = "active";
      fleet.maintenance_start_date = null;
      fleet.maintenance_end_date = null;

      const baseIntervals = FLEET_MAINTENANCE_INTERVALS;
      const currentMaintenance = fleet.maintenance || { ...baseIntervals };
      const wear = fleet.wear || {
        unfix_engine: 0,
        unfix_tires: 0,
        unfix_transmission: 0,
        unfix_brakes: 0,
      };

      const isReplace = updatedOrder.type === "replace";
      const hasExplicitReplaceMap = FLEET_PART_KEYS.some((k) =>
        Boolean(updatedOrder.replaceComponents?.[k])
      );

      for (const part of FLEET_PART_KEYS) {
        if (updatedOrder.components?.[part]) {
          const shouldResetWear = hasExplicitReplaceMap
            ? Boolean(updatedOrder.replaceComponents?.[part])
            : isReplace;
          if (shouldResetWear) {
            (wear as any)[`unfix_${part}`] = 0;
          }
          (currentMaintenance as any)[part] =
            (fleet.odometer || 0) + baseIntervals[part];
        }
      }

      fleet.maintenance = currentMaintenance;
      fleet.wear = wear;
      await fleet.save();
    }

    sendPersonalNotification(
      updatedOrder.discordId,
      "Servis Selesai",
      `Armada ${fleet?.fleet_number || "Anda"} telah selesai diservis dan siap beroperasi kembali.`,
      "success",
      `/dashboard/garage/fleet/${fleet?.get("id") || updatedOrder.fleetId}`
    ).catch((err) => console.error("[complete-service] Notification error:", err));

    // Archive BAST PDF to Storing log channel and close ticket channel
    try {
      const webConfig = await getWebConfig();
      const logChannelId = webConfig.discordChannels.storingOrderChannelId;
      const fleetLabel = `${fleet?.fleet_number || "-"} - ${fleet?.model?.name || fleet?.fleet_name || "Armada"}`;

      if (logChannelId) {
        const driverDoc = await User.findOne({ discordId: updatedOrder.discordId }).lean();
        let pdfBuf: Buffer | null = null;
        try {
          pdfBuf = await generateStoringOrderPdf({
            order: updatedOrder.toObject ? updatedOrder.toObject() : updatedOrder,
            fleet: fleet?.toObject ? fleet.toObject() : fleet,
            driver: driverDoc,
            startedByName: updatedOrder.storing?.serviceStartedByName || null,
          });
        } catch (pdfErr) {
          console.error("[complete-service] BAST PDF error:", pdfErr);
        }

        await postStoringDiscordMessage(
          logChannelId,
          {
            embeds: [
              buildStoringArchiveEmbed({
                order: updatedOrder,
                fleetLabel,
                outcome: "completed",
                reason: `Diselesaikan manual oleh ${actorName}: ${reason}`,
              }),
            ],
          },
          pdfBuf
            ? {
                filename: `BAST-${updatedOrder.storing?.spkNumber || updatedOrder._id}.pdf`,
                buffer: pdfBuf,
              }
            : undefined
        );
      }
    } catch (archiveErr) {
      console.error("[complete-service] Discord archive error:", archiveErr);
    }

    if (updatedOrder.discordChannelId) {
      await deleteStoringTicketChannel(updatedOrder.discordChannelId).catch((err) =>
        console.error("[complete-service] Delete ticket error:", err)
      );
    }

    revalidatePath("/dashboard/storing");
    revalidatePath("/dashboard/garage/fleet");
    if (fleet?.get("id")) {
      revalidatePath(`/dashboard/garage/fleet/${fleet.get("id")}`);
    }

    return jsonNoCache({
      success: true,
      order: updatedOrder,
    });
  } catch (err: any) {
    console.error("[POST /api/storing/orders/[id]/complete-service] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal menyelesaikan servis secara manual." },
      { status: 500 }
    );
  }
}
