import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { ObjectId } from "mongodb";
import dbConnect from "@/lib/mongoose";
import FleetMaintenanceOrder from "@/lib/models/FleetMaintenanceOrder";
import Fleet from "@/lib/models/Fleet";
import "@/lib/models/FleetStore";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import { postStoringDiscordMessage } from "@/lib/storingDiscord";
import { sendPersonalNotification } from "@/lib/services/NotificationService";
import { checkRateLimit } from "@/lib/rateLimit";
import { jsonNoCache } from "@/lib/antiCache";
import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const discordId = String(session.user.discordId);
    if (!checkRateLimit(discordId, "storing-start-service", 2500)) {
      return jsonNoCache(
        { error: "Terlalu banyak permintaan. Mohon tunggu sesaat." },
        { status: 429 }
      );
    }

    if (!ObjectId.isValid(id)) {
      return jsonNoCache({ error: "ID order tidak valid." }, { status: 400 });
    }

    await dbConnect();
    const access = await getStoringAccessForUser(discordId, session.user.role);
    const existing: any = await FleetMaintenanceOrder.findById(id).lean();
    if (!existing) {
      return jsonNoCache({ error: "Order Storing tidak ditemukan." }, { status: 404 });
    }

    // Strictly only assigned crew OR Staff/Head of Storing OR Web Owner
    const isAssignedCrew = String(existing.storing?.claimedByDiscordId || "") === discordId;
    if (!isAssignedCrew && !access.canModerateOrders) {
      return jsonNoCache(
        {
          error:
            "Hanya kru Storing yang bertugas, Staff/Head of Storing, atau Owner yang dapat memulai pengerjaan servis.",
        },
        { status: 403 }
      );
    }

    if (existing.status !== "ready_to_service") {
      return jsonNoCache(
        { error: "Order belum berstatus siap servis (kru harus menyelesaikan pengiriman terlebih dahulu)." },
        { status: 400 }
      );
    }

    const now = new Date();
    const durationDays = Math.max(0.5, Number(existing.serviceDuration || 1));
    const endAt = new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);
    const arrivedAt = existing.storing?.arrivedAt
      ? new Date(existing.storing.arrivedAt)
      : now;
    const handoverWaitMinutes = Math.max(
      0,
      Math.round((now.getTime() - arrivedAt.getTime()) / 60000)
    );
    const actorName = session.user.name || "Kru Storing";

    // Atomic transition: ready_to_service -> in_service (NO GarageSlot cap!)
    const updatedOrder: any = await FleetMaintenanceOrder.findOneAndUpdate(
      { _id: id, status: "ready_to_service" },
      {
        $set: {
          status: "in_service",
          slotNumber: null,
          maintenanceStartAt: now,
          maintenanceEndAt: endAt,
          "storing.serviceStartedByDiscordId": discordId,
          "storing.serviceStartedByName": actorName,
          "storing.handoverWaitMinutes": handoverWaitMinutes,
        },
        $push: {
          "storing.historyLog": {
            action: "service_started",
            actorDiscordId: discordId,
            actorName,
            note: `Servis dimulai oleh ${actorName} (durasi ${durationDays} hari, estimasi selesai ${endAt.toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB)`,
            at: now,
          },
        },
      },
      { returnDocument: "after" }
    );

    if (!updatedOrder) {
      return jsonNoCache(
        { error: "Pengerjaan servis untuk order ini sudah dimulai." },
        { status: 409 }
      );
    }

    const updatedFleet = await Fleet.findByIdAndUpdate(
      updatedOrder.fleetId,
      {
        $set: {
          status: "onservice",
          maintenance_start_date: now,
          maintenance_end_date: endAt,
        },
      },
      { returnDocument: "after" }
    ).populate("model");

    const endWIB =
      endAt.toLocaleString("id-ID", {
        timeZone: "Asia/Jakarta",
        day: "2-digit",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }) + " WIB";

    const fleetLabel = `${updatedFleet?.fleet_number || "-"} - ${(updatedFleet as any)?.model?.name || updatedFleet?.fleet_name || "Armada"}`;

    if (updatedOrder.discordChannelId) {
      await postStoringDiscordMessage(updatedOrder.discordChannelId, {
        content: `<@${updatedOrder.discordId}> <@${discordId}> telah memulai pengerjaan servis untuk **${fleetLabel}** (${updatedOrder.storing?.spkNumber}). Estimasi selesai pada **${endWIB}**.`,
        embeds: [
          {
            title: `Pengerjaan Servis Dimulai (${updatedOrder.storing?.spkNumber})`,
            color: 0xf59e0b,
            fields: [
              { name: "Armada", value: fleetLabel, inline: true },
              { name: "Durasi Pengerjaan", value: `${durationDays} Hari`, inline: true },
              { name: "Estimasi Selesai", value: endWIB, inline: false },
            ],
            footer: { text: "Nismara Transport • Divisi Storing Unit" },
          },
        ],
      });
    }

    sendPersonalNotification(
      updatedOrder.discordId,
      "Servis Armada Dimulai",
      `Pengerjaan servis armada ${updatedFleet?.fleet_number || ""} (${updatedOrder.storing?.spkNumber}) telah dimulai oleh ${actorName}. Estimasi selesai: ${endWIB}.`,
      "info",
      `/dashboard/garage/fleet/${updatedFleet?.get("id") || updatedOrder.fleetId}`
    ).catch(console.error);

    revalidatePath("/dashboard/storing");
    revalidatePath(`/dashboard/garage/fleet/${updatedFleet?.get("id") || ""}`);
    revalidatePath("/dashboard/garage/fleet");

    return jsonNoCache({
      success: true,
      order: updatedOrder,
      maintenanceEndAt: endAt.toISOString(),
    });
  } catch (err: any) {
    console.error("[POST /api/storing/orders/[id]/start-service] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal memulai pengerjaan servis." },
      { status: 500 }
    );
  }
}
