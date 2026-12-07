import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { ObjectId } from "mongodb";
import dbConnect from "@/lib/mongoose";
import FleetMaintenanceOrder from "@/lib/models/FleetMaintenanceOrder";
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
    if (!checkRateLimit(discordId, "storing-rate", 3000)) {
      return jsonNoCache(
        { error: "Terlalu banyak permintaan. Mohon tunggu sesaat." },
        { status: 429 }
      );
    }

    if (!ObjectId.isValid(id)) {
      return jsonNoCache({ error: "ID order tidak valid." }, { status: 400 });
    }

    const body = await request.json();
    const score = Math.round(Number(body?.score));
    const comment = String(body?.comment || "").trim().slice(0, 300) || null;

    if (!Number.isFinite(score) || score < 1 || score > 5) {
      return jsonNoCache(
        { error: "Rating harus berupa angka 1 sampai 5 bintang." },
        { status: 400 }
      );
    }

    await dbConnect();
    const order: any = await FleetMaintenanceOrder.findById(id);
    if (!order) {
      return jsonNoCache({ error: "Order Storing tidak ditemukan." }, { status: 404 });
    }

    if (String(order.discordId) !== discordId) {
      return jsonNoCache(
        { error: "Hanya pemilik armada yang dapat memberikan penilaian." },
        { status: 403 }
      );
    }

    if (
      !["ready_to_service", "in_service", "completed"].includes(order.status) ||
      !order.storing?.claimedByDiscordId
    ) {
      return jsonNoCache(
        { error: "Penilaian hanya dapat diberikan setelah pengiriman Storing selesai." },
        { status: 400 }
      );
    }

    // Permanent anti-self-rating guard
    if (
      order.storing.isSelfStoring ||
      String(order.storing.claimedByDiscordId) === discordId
    ) {
      return jsonNoCache(
        { error: "Anda tidak dapat memberikan rating kepada diri sendiri pada order Self-Storing." },
        { status: 403 }
      );
    }

    if (order.storing?.driverRating?.score) {
      return jsonNoCache(
        { error: "Anda sudah memberikan penilaian untuk pengiriman ini." },
        { status: 400 }
      );
    }

    order.storing.driverRating = {
      score,
      comment,
      ratedAt: new Date(),
    };
    await order.save();

    revalidatePath("/dashboard/storing");

    return jsonNoCache({
      success: true,
      rating: order.storing.driverRating,
    });
  } catch (err: any) {
    console.error("[POST /api/storing/orders/[id]/rate] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal menyimpan penilaian." },
      { status: 500 }
    );
  }
}
