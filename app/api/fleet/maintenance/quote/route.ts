import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import clientPromise from "@/lib/mongodb";
import dbConnect from "@/lib/mongoose";
import Fleet from "@/lib/models/Fleet";
import "@/lib/models/FleetStore";
import { getWebConfig } from "@/lib/webConfig";
import { resolveStoringQuote } from "@/lib/storingDistance";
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

    const { searchParams } = new URL(request.url);
    const fleetId = searchParams.get("fleetId");
    const rawType = searchParams.get("type");
    const orderType: "maintenance" | "replace" =
      rawType === "replace" ? "replace" : "maintenance";

    if (!fleetId) {
      return jsonNoCache({ error: "fleetId wajib diisi." }, { status: 400 });
    }

    await dbConnect();
    const client = await clientPromise;
    const db = client.db();

    const user = await db
      .collection("users")
      .findOne({ discordId: session.user.discordId });
    if (!user) {
      return jsonNoCache({ error: "User tidak ditemukan." }, { status: 404 });
    }

    const fleet = await Fleet.findById(fleetId).populate("model").lean();
    if (!fleet) {
      return jsonNoCache({ error: "Armada tidak ditemukan." }, { status: 404 });
    }

    if (
      String((fleet as any).owner || (fleet as any).driver) !== String(user._id) &&
      session.user.role !== "manager" &&
      session.user.role !== "admin"
    ) {
      return jsonNoCache(
        { error: "Anda bukan pemilik kendaraan ini." },
        { status: 403 }
      );
    }

    const webConfig = await getWebConfig();
    const quote = await resolveStoringQuote(db, fleet, orderType, webConfig);

    return jsonNoCache({
      success: true,
      quote,
    });
  } catch (err: any) {
    console.error("[GET /api/fleet/maintenance/quote] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal menghitung estimasi servis." },
      { status: 500 }
    );
  }
}
