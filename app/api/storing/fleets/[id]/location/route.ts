import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { ObjectId } from "mongodb";
import clientPromise from "@/lib/mongodb";
import dbConnect from "@/lib/mongoose";
import Fleet from "@/lib/models/Fleet";
import "@/lib/models/FleetStore";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import { lookupCityMeta, normalizeGameIdDigit } from "@/lib/storingDistance";
import { jsonNoCache } from "@/lib/antiCache";
import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function PATCH(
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
    const access = await getStoringAccessForUser(discordId, session.user.role);
    if (!access.canManageCrew) {
      return jsonNoCache(
        { error: "Hanya Head of Storing atau Owner yang dapat mengoreksi lokasi armada secara manual." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const cityName = String(body?.cityName || "").trim();
    if (!cityName) {
      return jsonNoCache({ error: "Nama kota wajib diisi." }, { status: 400 });
    }

    await dbConnect();
    const fleet = ObjectId.isValid(id)
      ? await Fleet.findById(id).populate("model")
      : await Fleet.findOne({ id: String(id) }).populate("model");

    if (!fleet) {
      return jsonNoCache({ error: "Armada tidak ditemukan." }, { status: 404 });
    }

    const client = await clientPromise;
    const gameId = normalizeGameIdDigit(fleet.model?.game_id ?? fleet.game_id);
    const meta = await lookupCityMeta(client.db(), gameId, cityName);

    fleet.lastLocation = {
      cityName: meta?.cityName || cityName,
      cityInGameId: meta?.cityInGameId || cityName.toLowerCase().replace(/\s+/g, "_"),
      country: meta?.country || null,
      dlc: meta?.dlc || "Base Map",
      jobId: null,
      updatedAt: new Date(),
      source: "manual",
    };
    await fleet.save();

    revalidatePath("/dashboard/storing");
    revalidatePath(`/dashboard/garage/fleet/${fleet.id}`);
    revalidatePath("/dashboard/garage/fleet");

    return jsonNoCache({
      success: true,
      lastLocation: fleet.lastLocation,
    });
  } catch (err: any) {
    console.error("[PATCH /api/storing/fleets/[id]/location] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal memperbarui lokasi armada." },
      { status: 500 }
    );
  }
}
