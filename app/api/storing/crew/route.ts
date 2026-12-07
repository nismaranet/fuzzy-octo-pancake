import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import clientPromise from "@/lib/mongodb";
import {
  getStoringAccessForUser,
  syncStoringDiscordRoles,
  type StoringDivisionRole,
} from "@/lib/storingAuth";
import { getWebConfig } from "@/lib/webConfig";
import { sendPersonalNotification } from "@/lib/services/NotificationService";
import { jsonNoCache } from "@/lib/antiCache";
import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const ROLE_LABELS: Record<StoringDivisionRole, string> = {
  head: "Head of Storing",
  staff: "Staff of Storing",
  member: "Member Divisi Storing",
  none: "Non-Anggota Storing",
};

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const discordId = String(session.user.discordId);
    const access = await getStoringAccessForUser(discordId, session.user.role);
    if (!access.canViewAnalytics) {
      return jsonNoCache(
        { error: "Akses ditolak. Khusus Staff/Head of Storing atau Owner." },
        { status: 403 }
      );
    }

    const client = await clientPromise;
    const db = client.db();

    const [crewMembers, activeDrivers] = await Promise.all([
      db
        .collection("users")
        .find(
          { "storingDivision.role": { $in: ["head", "staff", "member"] } },
          {
            projection: {
              discordId: 1,
              name: 1,
              image: 1,
              truckyId: 1,
              role: 1,
              storingDivision: 1,
              nismaraplus: 1,
              isBooster: 1,
            },
          }
        )
        .toArray(),
      db
        .collection("users")
        .find(
          {
            isDriver: true,
            "accountHold.status": { $ne: true },
          },
          {
            projection: {
              discordId: 1,
              name: 1,
              truckyId: 1,
              "storingDivision.role": 1,
            },
          }
        )
        .sort({ name: 1 })
        .toArray(),
    ]);

    const weight: Record<string, number> = { head: 3, staff: 2, member: 1 };
    crewMembers.sort(
      (a, b) =>
        (weight[b.storingDivision?.role] || 0) -
          (weight[a.storingDivision?.role] || 0) ||
        String(a.name || "").localeCompare(String(b.name || ""))
    );

    return jsonNoCache({
      success: true,
      access,
      crew: JSON.parse(JSON.stringify(crewMembers)),
      candidates: activeDrivers.map((u) => ({
        discordId: String(u.discordId),
        name: String(u.name || "Driver"),
        truckyId: u.truckyId ? String(u.truckyId) : null,
        currentRole: u.storingDivision?.role || "none",
      })),
    });
  } catch (err: any) {
    console.error("[GET /api/storing/crew] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal memuat daftar kru Divisi Storing." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const actorId = String(session.user.discordId);
    const access = await getStoringAccessForUser(actorId, session.user.role);
    if (!access.canManageCrew) {
      return jsonNoCache(
        { error: "Hanya Head of Storing atau Owner yang dapat mengatur roster divisi." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const targetDiscordId = String(body?.discordId || "").trim();
    const newRole = String(body?.role || "none") as StoringDivisionRole;
    const syncDiscord = body?.syncDiscord !== false;

    if (!targetDiscordId) {
      return jsonNoCache({ error: "discordId target wajib diisi." }, { status: 400 });
    }
    if (!["none", "member", "staff", "head"].includes(newRole)) {
      return jsonNoCache({ error: "Jabatan Divisi Storing tidak valid." }, { status: 400 });
    }

    const client = await clientPromise;
    const db = client.db();

    const targetUser = await db
      .collection("users")
      .findOne({ discordId: targetDiscordId });
    if (!targetUser) {
      return jsonNoCache({ error: "User tidak ditemukan." }, { status: 404 });
    }

    const currentRole = (targetUser.storingDivision?.role || "none") as StoringDivisionRole;

    // Only Web Owner may assign or demote Head of Storing
    if ((newRole === "head" || currentRole === "head") && !access.canAssignHead) {
      return jsonNoCache(
        { error: "Hanya Owner yang dapat menunjuk atau mengubah jabatan Head of Storing." },
        { status: 403 }
      );
    }

    const now = new Date();
    await db.collection("users").updateOne(
      { discordId: targetDiscordId },
      {
        $set: {
          "storingDivision.role": newRole,
          "storingDivision.assignedBy": actorId,
          "storingDivision.assignedAt": now,
          updatedAt: now,
        },
      }
    );

    let discordSyncResult: { synced: boolean; reason?: string } = { synced: false };
    if (syncDiscord) {
      const cfg = await getWebConfig();
      discordSyncResult = await syncStoringDiscordRoles(targetDiscordId, newRole, cfg);
    }

    sendPersonalNotification(
      targetDiscordId,
      "Pembaruan Jabatan Divisi Storing Unit",
      newRole === "none"
        ? "Keanggotaan Anda pada Divisi Storing Unit telah dinonaktifkan."
        : `Anda kini ditetapkan sebagai ${ROLE_LABELS[newRole]} di Divisi Storing Unit Nismara Transport.`,
      "info",
      newRole === "none" ? "/dashboard" : "/dashboard/storing"
    ).catch(console.error);

    revalidatePath("/dashboard/storing");

    return jsonNoCache({
      success: true,
      discordId: targetDiscordId,
      role: newRole,
      discordSync: discordSyncResult,
    });
  } catch (err: any) {
    console.error("[POST /api/storing/crew] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal memperbarui anggota Divisi Storing." },
      { status: 500 }
    );
  }
}
