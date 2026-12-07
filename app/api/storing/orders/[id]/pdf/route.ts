import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { ObjectId } from "mongodb";
import clientPromise from "@/lib/mongodb";
import dbConnect from "@/lib/mongoose";
import FleetMaintenanceOrder from "@/lib/models/FleetMaintenanceOrder";
import Fleet from "@/lib/models/Fleet";
import "@/lib/models/FleetStore";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import { generateStoringOrderPdf } from "@/lib/storingPdf";
import { NO_CACHE_HEADERS, jsonNoCache } from "@/lib/antiCache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    if (!ObjectId.isValid(id)) {
      return jsonNoCache({ error: "ID order tidak valid." }, { status: 400 });
    }

    const discordId = String(session.user.discordId);
    await dbConnect();

    const [access, order, client] = await Promise.all([
      getStoringAccessForUser(discordId, session.user.role),
      FleetMaintenanceOrder.findById(id).lean(),
      clientPromise,
    ]);

    if (!order) {
      return jsonNoCache({ error: "Order tidak ditemukan." }, { status: 404 });
    }

    const o: any = order;
    const isOwner = String(o.discordId) === discordId;
    const isAssignedCrew = String(o.storing?.claimedByDiscordId || "") === discordId;

    if (!isOwner && !isAssignedCrew && !access.canModerateOrders) {
      return jsonNoCache(
        { error: "Anda tidak memiliki izin mengunduh dokumen SPK ini." },
        { status: 403 }
      );
    }

    const db = client.db();
    const [fleet, driverDoc, crewDoc] = await Promise.all([
      Fleet.findById(o.fleetId).populate("model").lean(),
      db.collection("users").findOne({ discordId: String(o.discordId) }),
      o.storing?.claimedByDiscordId
        ? db.collection("users").findOne({ discordId: String(o.storing.claimedByDiscordId) })
        : Promise.resolve(null),
    ]);

    const pdfBuffer = await generateStoringOrderPdf({
      order: o,
      fleet,
      driver: driverDoc,
      crew: crewDoc,
      startedByName: o.storing?.serviceStartedByName || null,
    });

    const prefix = o.status === "completed" ? "BAST" : "SPK";
    const filename = `${prefix}-${o.storing?.spkNumber || String(o._id).slice(-6)}.pdf`;

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        ...NO_CACHE_HEADERS,
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${filename}"`,
      },
    });
  } catch (err: any) {
    console.error("[GET /api/storing/orders/[id]/pdf] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal membuat dokumen PDF SPK." },
      { status: 500 }
    );
  }
}
