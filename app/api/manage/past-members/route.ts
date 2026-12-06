import { getServerSession } from "next-auth/next";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import clientPromise from "@/lib/mongodb";
import { jsonNoCache } from "@/lib/antiCache";
import {
  ensurePastMemberIndexes,
  findPastMemberMatches,
} from "@/lib/pastMembers";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

async function isAuthorized(req: Request) {
  const authHeader = req.headers.get("authorization");
  const expectedToken = process.env.NISMARA_SECRET_API;
  if (expectedToken && authHeader === `Bearer ${expectedToken}`) {
    return true;
  }
  const session = await getServerSession(authOptions);
  return Boolean(session && session.user.role === "manager");
}

function escapeRegex(str: string) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function GET(req: Request) {
  try {
    if (!(await isAuthorized(req))) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const url = new URL(req.url);
    const discordId = url.searchParams.get("discordId");
    const truckyId = url.searchParams.get("truckyId");
    const steamId = url.searchParams.get("steamId");
    const truckersmpId = url.searchParams.get("truckersmpId");

    // Mode 1: Exact cross-check lookup (untuk pendaftaran ulang / audit)
    if (discordId || truckyId || steamId || truckersmpId) {
      const matches = await findPastMemberMatches({
        discordId,
        truckyId,
        steamId,
        truckersmpId,
      });
      return jsonNoCache({
        success: true,
        found: matches.length > 0,
        matches,
      });
    }

    // Mode 2: Daftar arsip eks-member dengan filter & pencarian
    const q = (url.searchParams.get("q") || "").trim();
    const status = (url.searchParams.get("status") || "").trim().toUpperCase();
    const hrFlag = (url.searchParams.get("hrFlag") || "").trim().toUpperCase();
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") || 100)));

    const client = await clientPromise;
    const db = client.db();
    await ensurePastMemberIndexes(db);

    const filter: Record<string, any> = {};
    if (["ON_HOLD", "PURGED", "RESTORED"].includes(status)) {
      filter.status = status;
    }
    if (["NONE", "WATCH", "BLACKLIST"].includes(hrFlag)) {
      filter.hrFlag = hrFlag;
    }
    if (q) {
      const rx = new RegExp(escapeRegex(q), "i");
      filter.$or = [
        { name: rx },
        { truckyName: rx },
        { email: rx },
        { discordId: rx },
        { previousDiscordIds: rx },
        { truckyId: rx },
        { steamId: rx },
        { truckersmpId: rx },
      ];
    }

    const [items, total, countOnHold, countPurged, countRestored, countFlagged] =
      await Promise.all([
        db
          .collection("pastmembers")
          .find(filter)
          .sort({ lastLeftAt: -1 })
          .limit(limit)
          .toArray(),
        db.collection("pastmembers").countDocuments(filter),
        db.collection("pastmembers").countDocuments({ status: "ON_HOLD" }),
        db.collection("pastmembers").countDocuments({ status: "PURGED" }),
        db.collection("pastmembers").countDocuments({ status: "RESTORED" }),
        db.collection("pastmembers").countDocuments({
          hrFlag: { $in: ["WATCH", "BLACKLIST"] },
        }),
      ]);

    return jsonNoCache({
      success: true,
      total,
      stats: {
        onHold: countOnHold,
        purged: countPurged,
        restored: countRestored,
        flagged: countFlagged,
      },
      items: items.map((doc) => ({
        ...doc,
        _id: String(doc._id),
      })),
    });
  } catch (error: any) {
    console.error("[PastMembers API] GET error:", error);
    return jsonNoCache(
      { error: error?.message || "Gagal memuat arsip eks-member." },
      { status: 500 }
    );
  }
}
