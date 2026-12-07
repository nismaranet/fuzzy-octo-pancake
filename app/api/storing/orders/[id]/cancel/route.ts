import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { ObjectId } from "mongodb";
import clientPromise from "@/lib/mongodb";
import dbConnect from "@/lib/mongoose";
import FleetMaintenanceOrder from "@/lib/models/FleetMaintenanceOrder";
import Fleet from "@/lib/models/Fleet";
import Transaction from "@/lib/models/Transaction";
import UserVoucher from "@/lib/models/UserVoucher";
import "@/lib/models/FleetStore";
import { getWebConfig } from "@/lib/webConfig";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import {
  buildStoringArchiveEmbed,
  deleteStoringTicketChannel,
  postStoringDiscordMessage,
} from "@/lib/storingDiscord";
import { generateStoringOrderPdf } from "@/lib/storingPdf";
import { sendPersonalNotification } from "@/lib/services/NotificationService";
import { checkRateLimit } from "@/lib/rateLimit";
import { jsonNoCache } from "@/lib/antiCache";
import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const GUILD_ID = process.env.DISCORD_GUILD_ID || process.env.GUILD_ID || "863959415702028318";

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
    if (!checkRateLimit(discordId, "storing-cancel", 3000)) {
      return jsonNoCache(
        { error: "Terlalu banyak permintaan. Mohon tunggu sesaat." },
        { status: 429 }
      );
    }

    if (!ObjectId.isValid(id)) {
      return jsonNoCache({ error: "ID order tidak valid." }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const reason =
      String(body?.reason || "").trim().slice(0, 300) || "Dibatalkan oleh pengguna";

    await dbConnect();
    const [access, webConfig, client] = await Promise.all([
      getStoringAccessForUser(discordId, session.user.role),
      getWebConfig(),
      clientPromise,
    ]);
    const db = client.db();

    const existing: any = await FleetMaintenanceOrder.findById(id).lean();
    if (!existing) {
      return jsonNoCache({ error: "Order tidak ditemukan." }, { status: 404 });
    }

    const isOwnerDriver = String(existing.discordId) === discordId;
    const canStaffCancel = access.canModerateOrders;

    // Driver may only self-cancel while status is open_for_storing!
    if (isOwnerDriver && !canStaffCancel) {
      if (existing.status !== "open_for_storing") {
        return jsonNoCache(
          {
            error:
              "Order sudah ditangani oleh kru Storing dan tidak dapat dibatalkan sepihak. Hubungi kru atau Staff/Head of Storing melalui tiket Discord.",
          },
          { status: 403 }
        );
      }
    } else if (!canStaffCancel) {
      return jsonNoCache(
        { error: "Anda tidak memiliki izin untuk membatalkan order ini." },
        { status: 403 }
      );
    }

    const cancellableStatuses = [
      "open_for_storing",
      "storing_claimed",
      "storing_in_transit",
    ];
    if (!cancellableStatuses.includes(existing.status)) {
      return jsonNoCache(
        { error: "Order tidak dapat dibatalkan karena pengiriman sudah selesai atau servis sudah berjalan." },
        { status: 400 }
      );
    }

    const now = new Date();
    const actorName = session.user.name || "Pengguna";

    // Atomic state lock to prevent double refund!
    const cancelledOrder: any = await FleetMaintenanceOrder.findOneAndUpdate(
      { _id: id, status: { $in: cancellableStatuses } },
      {
        $set: {
          status: "cancelled",
          "storing.truckyJobId": null,
        },
        $push: {
          "storing.historyLog": {
            action: "order_cancelled",
            actorDiscordId: discordId,
            actorName,
            note: `Order dibatalkan (${reason}). Refund ${Number(existing.totalPrice || 0).toLocaleString("id-ID")} NC.`,
            at: now,
          },
        },
      },
      { returnDocument: "after" }
    );

    if (!cancelledOrder) {
      return jsonNoCache(
        { error: "Order sudah dibatalkan atau berpindah status oleh aksi lain." },
        { status: 409 }
      );
    }

    // Close open assignmentHistory if any
    if (
      Array.isArray(cancelledOrder.storing?.assignmentHistory) &&
      cancelledOrder.storing.assignmentHistory.length > 0
    ) {
      const last =
        cancelledOrder.storing.assignmentHistory[
          cancelledOrder.storing.assignmentHistory.length - 1
        ];
      if (last && !last.releasedAt && !last.completedAt) {
        last.releasedAt = now;
        last.releaseReason = reason;
        last.releaseCategory = "cancelled";
        last.releasedByDiscordId = discordId;
        await cancelledOrder.save();
      }
    }

    // 1. Atomic Full NC Refund to Driver
    const refundAmount = Number(existing.totalPrice || 0);
    if (refundAmount > 0) {
      await db.collection("currencies").updateOne(
        { userId: existing.discordId, guildId: GUILD_ID },
        {
          $inc: { totalNC: refundAmount },
          $setOnInsert: { createdAt: now },
          $set: { updatedAt: now },
        },
        { upsert: true }
      );

      await db.collection("currencyhistories").insertOne({
        userId: existing.discordId,
        guildId: GUILD_ID,
        amount: refundAmount,
        type: "earn",
        reason: `Refund Pembatalan Order Storing (${existing.storing?.spkNumber || existing._id})`,
        createdAt: now,
      });

      await Transaction.updateOne(
        { "metadata.orderId": cancelledOrder._id },
        { $set: { status: "refunded" } }
      );
    }

    // 2. Restore Vouchers (Service & Storing Delivery) if used
    const vouchersToRestore = [
      existing.voucherId,
      existing.storing?.storingVoucherId,
    ].filter(Boolean);
    if (vouchersToRestore.length > 0) {
      await UserVoucher.updateMany(
        { _id: { $in: vouchersToRestore } },
        { $set: { status: "ACTIVE", usedAt: null, usedOrderId: null } }
      ).catch(() => null);
    }

    // 3. Unlock Fleet back to active / need_maintenance
    const fleet = await Fleet.findById(existing.fleetId).populate("model");
    if (fleet && fleet.status === "onservice") {
      fleet.status = fleet.maintenance_needed ? "need_maintenance" : "active";
      fleet.maintenance_start_date = null;
      fleet.maintenance_end_date = null;
      await fleet.save();
    }

    // 4. Archive to Log Channel with PDF & Delete Ticket Channel
    const fleetLabel = `${fleet?.fleet_number || "-"} - ${(fleet as any)?.model?.name || fleet?.fleet_name || "Armada"}`;
    const logChannelId = webConfig.discordChannels.storingOrderChannelId;
    if (logChannelId) {
      const driverDoc = await db
        .collection("users")
        .findOne({ discordId: existing.discordId });
      let pdfBuf: Buffer | null = null;
      try {
        pdfBuf = await generateStoringOrderPdf({
          order: cancelledOrder.toObject(),
          fleet: fleet?.toObject ? fleet.toObject() : fleet,
          driver: driverDoc,
        });
      } catch {
        // non-blocking
      }

      await postStoringDiscordMessage(
        logChannelId,
        {
          embeds: [
            buildStoringArchiveEmbed({
              order: cancelledOrder,
              fleetLabel,
              outcome: "cancelled",
              reason,
            }),
          ],
        },
        pdfBuf
          ? {
              filename: `CANCEL-${existing.storing?.spkNumber || existing._id}.pdf`,
              buffer: pdfBuf,
            }
          : undefined
      );
    }

    if (existing.discordChannelId) {
      await deleteStoringTicketChannel(existing.discordChannelId);
    }

    sendPersonalNotification(
      existing.discordId,
      "Order Storing Dibatalkan",
      `Order ${existing.storing?.spkNumber || ""} dibatalkan (${reason}). Dana sebesar ${refundAmount.toLocaleString("id-ID")} NC telah dikembalikan ke saldo Anda.`,
      "warning",
      `/dashboard/garage/fleet/${fleet?.get("id") || existing.fleetId}`
    ).catch(console.error);

    if (
      existing.storing?.claimedByDiscordId &&
      existing.storing.claimedByDiscordId !== discordId
    ) {
      sendPersonalNotification(
        existing.storing.claimedByDiscordId,
        "Misi Storing Dibatalkan",
        `Order ${existing.storing?.spkNumber || ""} yang Anda pegang dibatalkan oleh ${actorName}. Alasan: ${reason}.`,
        "warning",
        "/dashboard/storing"
      ).catch(console.error);
    }

    revalidatePath("/dashboard/storing");
    revalidatePath(`/dashboard/garage/fleet/${fleet?.get("id") || ""}`);
    revalidatePath("/dashboard/garage/fleet");
    revalidatePath("/dashboard/transactions");

    return jsonNoCache({
      success: true,
      refundAmount,
    });
  } catch (err: any) {
    console.error("[POST /api/storing/orders/[id]/cancel] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal membatalkan order." },
      { status: 500 }
    );
  }
}
