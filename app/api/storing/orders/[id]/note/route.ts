import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { ObjectId } from "mongodb";
import dbConnect from "@/lib/mongoose";
import FleetMaintenanceOrder from "@/lib/models/FleetMaintenanceOrder";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import { postStoringDiscordMessage } from "@/lib/storingDiscord";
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
    if (!checkRateLimit(discordId, `storing-note-${id}`, 15000)) {
      return jsonNoCache(
        { error: "Mohon tunggu 15 detik sebelum mengirim catatan perjalanan berikutnya." },
        { status: 429 }
      );
    }

    if (!ObjectId.isValid(id)) {
      return jsonNoCache({ error: "ID order tidak valid." }, { status: 400 });
    }

    const body = await request.json();
    const message = String(body?.message || "").trim().slice(0, 300);
    const currentCity = String(body?.currentCity || "").trim().slice(0, 80) || null;
    const photoUrl =
      typeof body?.photoUrl === "string" &&
      (body.photoUrl.startsWith("https://") || body.photoUrl.startsWith("http://"))
        ? body.photoUrl.trim().slice(0, 500)
        : null;

    if (!message) {
      return jsonNoCache(
        { error: "Pesan catatan perjalanan wajib diisi." },
        { status: 400 }
      );
    }

    await dbConnect();
    const access = await getStoringAccessForUser(discordId, session.user.role);
    const order: any = await FleetMaintenanceOrder.findById(id);
    if (!order) {
      return jsonNoCache({ error: "Order Storing tidak ditemukan." }, { status: 404 });
    }

    const isAssignedCrew = String(order.storing?.claimedByDiscordId || "") === discordId;
    if (!isAssignedCrew && !access.canModerateOrders) {
      return jsonNoCache(
        { error: "Hanya kru yang bertugas atau Staff/Head of Storing yang dapat menulis catatan perjalanan." },
        { status: 403 }
      );
    }

    if (
      !["storing_claimed", "storing_in_transit", "ready_to_service"].includes(
        order.status
      )
    ) {
      return jsonNoCache(
        { error: "Catatan perjalanan hanya dapat ditambahkan selama pengiriman berlangsung." },
        { status: 400 }
      );
    }

    const now = new Date();
    const authorName = session.user.name || order.storing?.claimedByName || "Kru Storing";
    const noteEntry = {
      authorDiscordId: discordId,
      authorName,
      authorRole: access.tier !== "none" ? access.tier : "member",
      currentCity,
      message,
      photoUrl,
      at: now,
    };

    order.storing.progressNotes = [...(order.storing.progressNotes || []), noteEntry].slice(-30);
    await order.save();

    if (order.discordChannelId) {
      await postStoringDiscordMessage(order.discordChannelId, {
        embeds: [
          {
            title: `Update Perjalanan Storing (${order.storing.spkNumber || order._id})`,
            color: 0x8b5cf6,
            description: currentCity
              ? `**Posisi saat ini: ${currentCity}**\n${message}`
              : message,
            image: photoUrl ? { url: photoUrl } : undefined,
            footer: {
              text: `${authorName} • ${now.toLocaleString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" })} WIB`,
            },
          },
        ],
      });
    }

    revalidatePath("/dashboard/storing");

    return jsonNoCache({
      success: true,
      note: noteEntry,
    });
  } catch (err: any) {
    console.error("[POST /api/storing/orders/[id]/note] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal menyimpan catatan perjalanan." },
      { status: 500 }
    );
  }
}
