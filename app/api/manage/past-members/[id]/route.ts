import { getServerSession } from "next-auth/next";
import { revalidatePath } from "next/cache";
import { ObjectId } from "mongodb";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import clientPromise from "@/lib/mongodb";
import { jsonNoCache } from "@/lib/antiCache";
import type { PastMemberHrFlag } from "@/lib/models/PastMember";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || session.user.role !== "manager") {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    if (!ObjectId.isValid(id)) {
      return jsonNoCache({ error: "ID arsip tidak valid." }, { status: 400 });
    }

    const body = await req.json().catch(() => ({}));
    const hrFlagRaw = String(body.hrFlag || "NONE").toUpperCase();
    const allowedFlags: PastMemberHrFlag[] = ["NONE", "WATCH", "BLACKLIST"];
    if (!allowedFlags.includes(hrFlagRaw as PastMemberHrFlag)) {
      return jsonNoCache({ error: "Nilai hrFlag tidak valid." }, { status: 400 });
    }

    const hrNote =
      typeof body.hrNote === "string" ? body.hrNote.trim().slice(0, 1000) : null;
    const now = new Date();
    const rawActorId = session.user.discordId ?? session.user.id;
    const actorDiscordId = rawActorId ? String(rawActorId) : null;
    const actorName = session.user.name ? String(session.user.name) : "Manajer";

    const client = await clientPromise;
    const db = client.db();

    const updated = await db.collection("pastmembers").findOneAndUpdate(
      { _id: new ObjectId(id) },
      {
        $set: {
          hrFlag: hrFlagRaw,
          hrNote: hrNote || null,
          hrUpdatedByDiscordId: actorDiscordId,
          hrUpdatedByName: actorName,
          hrUpdatedAt: now,
          updatedAt: now,
        },
        $push: {
          events: {
            type: "NOTE",
            reason: `HR_FLAG_${hrFlagRaw}`,
            occurredAt: now,
            actorDiscordId,
            actorName,
            method: "MANUAL_MANAGER",
            note: hrNote || `Status HR diubah menjadi ${hrFlagRaw}`,
          } as any,
        },
      },
      { returnDocument: "after" }
    );

    if (!updated) {
      return jsonNoCache({ error: "Data eks-member tidak ditemukan." }, { status: 404 });
    }

    revalidatePath("/dashboard/manage/account-holds");
    revalidatePath("/dashboard/manage/past-members");

    return jsonNoCache({
      success: true,
      item: {
        ...updated,
        _id: String(updated._id),
      },
    });
  } catch (error: any) {
    console.error("[PastMembers API] PATCH error:", error);
    return jsonNoCache(
      { error: error?.message || "Gagal memperbarui catatan HR." },
      { status: 500 }
    );
  }
}
