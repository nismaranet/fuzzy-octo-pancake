import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import clientPromise from "@/lib/mongodb";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import { sendPersonalNotification } from "@/lib/services/NotificationService";
import { checkRateLimit } from "@/lib/rateLimit";
import { jsonNoCache } from "@/lib/antiCache";
import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function POST(
  request: Request,
  context: { params: Promise<{ discordId: string }> }
) {
  try {
    const { discordId: targetDiscordId } = await context.params;
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const actorId = String(session.user.discordId);
    if (!checkRateLimit(actorId, "storing-cooldown", 2000)) {
      return jsonNoCache(
        { error: "Terlalu banyak permintaan. Mohon tunggu sesaat." },
        { status: 429 }
      );
    }

    const access = await getStoringAccessForUser(actorId, session.user.role);
    if (!access.canModerateOrders) {
      return jsonNoCache(
        { error: "Hanya Head of Storing, Staff of Storing, atau Owner yang dapat mengatur cooldown kru." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const action = body?.action === "lift" ? "lift" : "set";
    const actorName = session.user.name || "Head/Staff Storing";
    const now = new Date();

    const client = await clientPromise;
    const db = client.db();

    const target = await db
      .collection("users")
      .findOne({ discordId: String(targetDiscordId) });
    if (!target) {
      return jsonNoCache({ error: "Kru tidak ditemukan." }, { status: 404 });
    }

    // Staff cannot cooldown Head of Storing
    if (
      target.storingDivision?.role === "head" &&
      access.tier === "staff" &&
      !access.isOwner
    ) {
      return jsonNoCache(
        { error: "Staff tidak dapat memberikan cooldown kepada Head of Storing." },
        { status: 403 }
      );
    }

    if (action === "lift") {
      const history = Array.isArray(target.storingDivision?.cooldownHistory)
        ? [...target.storingDivision.cooldownHistory]
        : [];
      if (history.length > 0) {
        const last = history[history.length - 1];
        if (last && !last.liftedEarlyAt) {
          last.liftedEarlyAt = now;
          last.liftedByDiscordId = actorId;
        }
      }

      await db.collection("users").updateOne(
        { discordId: String(targetDiscordId) },
        {
          $set: {
            "storingDivision.cooldownUntil": null,
            "storingDivision.cooldownReason": null,
            "storingDivision.cooldownByDiscordId": null,
            "storingDivision.cooldownHistory": history,
            updatedAt: now,
          },
        }
      );

      sendPersonalNotification(
        String(targetDiscordId),
        "Cooldown Storing Dicabut",
        `Masa cooldown Divisi Storing Anda telah dicabut lebih awal oleh ${actorName}. Anda sudah dapat mengambil order kembali.`,
        "success",
        "/dashboard/storing"
      ).catch(console.error);

      revalidatePath("/dashboard/storing");
      return jsonNoCache({ success: true, action: "lift" });
    }

    const durationHours = Number(body?.durationHours);
    const reason = String(body?.reason || "").trim().slice(0, 300);

    if (!Number.isFinite(durationHours) || durationHours < 1 || durationHours > 720) {
      return jsonNoCache(
        { error: "Durasi cooldown harus antara 1 sampai 720 jam (30 hari)." },
        { status: 400 }
      );
    }
    if (reason.length < 3) {
      return jsonNoCache(
        { error: "Alasan pemberian cooldown wajib diisi." },
        { status: 400 }
      );
    }

    const expiresAt = new Date(now.getTime() + durationHours * 60 * 60 * 1000);
    const entry = {
      durationHours,
      reason,
      issuedByDiscordId: actorId,
      issuedByName: actorName,
      issuedAt: now,
      expiresAt,
      liftedEarlyAt: null,
      liftedByDiscordId: null,
    };

    await db.collection("users").updateOne(
      { discordId: String(targetDiscordId) },
      {
        $set: {
          "storingDivision.cooldownUntil": expiresAt,
          "storingDivision.cooldownReason": reason,
          "storingDivision.cooldownByDiscordId": actorId,
          updatedAt: now,
        },
        $push: {
          "storingDivision.cooldownHistory": entry as any,
        },
      }
    );

    const untilWIB =
      expiresAt.toLocaleString("id-ID", {
        timeZone: "Asia/Jakarta",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }) + " WIB";

    sendPersonalNotification(
      String(targetDiscordId),
      "Cooldown Divisi Storing Diterapkan",
      `Anda dikenakan cooldown pengambilan order Storing selama ${durationHours} jam (hingga ${untilWIB}) oleh ${actorName}. Alasan: ${reason}`,
      "warning",
      "/dashboard/storing"
    ).catch(console.error);

    revalidatePath("/dashboard/storing");

    return jsonNoCache({
      success: true,
      action: "set",
      cooldownUntil: expiresAt.toISOString(),
    });
  } catch (err: any) {
    console.error("[POST /api/storing/crew/[discordId]/cooldown] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal memperbarui cooldown kru." },
      { status: 500 }
    );
  }
}
