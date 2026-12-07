import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { ObjectId } from "mongodb";
import dbConnect from "@/lib/mongoose";
import FleetMaintenanceOrder from "@/lib/models/FleetMaintenanceOrder";
import { getWebConfig } from "@/lib/webConfig";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import {
  buildStoringRoleMentions,
  postStoringDiscordMessage,
} from "@/lib/storingDiscord";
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
    if (!checkRateLimit(discordId, "storing-release", 2500)) {
      return jsonNoCache(
        { error: "Terlalu banyak permintaan. Mohon tunggu sesaat." },
        { status: 429 }
      );
    }

    if (!ObjectId.isValid(id)) {
      return jsonNoCache({ error: "ID order tidak valid." }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const reason = String(body?.reason || "").trim().slice(0, 300);
    const rawCat = String(body?.category || "");

    if (!reason) {
      return jsonNoCache(
        { error: "Alasan pelepasan klaim wajib diisi untuk catatan laporan divisi." },
        { status: 400 }
      );
    }

    await dbConnect();
    const [access, webConfig] = await Promise.all([
      getStoringAccessForUser(discordId, session.user.role),
      getWebConfig(),
    ]);

    const order: any = await FleetMaintenanceOrder.findById(id);
    if (!order) {
      return jsonNoCache({ error: "Order Storing tidak ditemukan." }, { status: 404 });
    }

    const prevCrewId = String(order.storing?.claimedByDiscordId || "");
    const prevCrewName = String(order.storing?.claimedByName || "Kru");
    const isAssignedCrew = prevCrewId === discordId;

    if (!isAssignedCrew && !access.canModerateOrders) {
      return jsonNoCache(
        { error: "Hanya kru yang bertugas atau Staff/Head of Storing yang dapat melepas klaim order." },
        { status: 403 }
      );
    }

    if (!["storing_claimed", "storing_in_transit"].includes(order.status)) {
      return jsonNoCache(
        { error: "Order tidak dapat dilepas pada status saat ini." },
        { status: 400 }
      );
    }

    const now = new Date();
    const actorName = session.user.name || "Staff Storing";
    const releaseCategory =
      rawCat === "game_update_or_canceled"
        ? "game_update_or_canceled"
        : isAssignedCrew
          ? "self_release"
          : "staff_release";

    // Preserve previous jobId in replacedJobIds so unique index is freed safely
    if (order.storing.truckyJobId) {
      order.storing.replacedJobIds = Array.from(
        new Set([...(order.storing.replacedJobIds || []), String(order.storing.truckyJobId)])
      );
    }

    // Close active assignmentHistory record permanently for Head of Storing report
    if (
      Array.isArray(order.storing.assignmentHistory) &&
      order.storing.assignmentHistory.length > 0
    ) {
      const last = order.storing.assignmentHistory[order.storing.assignmentHistory.length - 1];
      if (last && !last.releasedAt && !last.completedAt) {
        last.releasedAt = now;
        last.releaseReason = reason;
        last.releaseCategory = releaseCategory;
        last.releasedByDiscordId = discordId;
      }
    }

    order.status = "open_for_storing";
    order.storing.claimedByDiscordId = null;
    order.storing.claimedByName = null;
    order.storing.claimedByRole = null;
    order.storing.claimedAt = null;
    order.storing.truckyJobId = null;
    order.storing.jobVerifiedAt = null;
    order.storing.jobStartedAt = null;
    order.storing.estimatedArrivalAt = null;
    order.storing.isSelfStoring = false;
    order.storing.selfStoringPayoutPercent = 100;
    order.storing.selfStoringPolicyNote = null;
    order.storing.effectiveCrewPayout = Number(order.storing.crewPayoutAmount || 0);

    order.storing.historyLog = [
      ...(order.storing.historyLog || []),
      {
        action: isAssignedCrew ? "crew_released" : "staff_released",
        actorDiscordId: discordId,
        actorName,
        note: `${isAssignedCrew ? `${prevCrewName} melepas order` : `${actorName} melepas klaim ${prevCrewName}`}. Alasan: ${reason}`,
        at: now,
      },
    ];

    await order.save();

    const roleMentions = buildStoringRoleMentions(webConfig);
    if (order.discordChannelId) {
      await postStoringDiscordMessage(order.discordChannelId, {
        content: `<@${order.discordId}> Order **${order.storing.spkNumber}** dikembalikan ke antrean terbuka. ${roleMentions}`,
        embeds: [
          {
            title: `Order Kembali ke Antrean Terbuka (${order.storing.spkNumber})`,
            color: 0xf59e0b,
            description: isAssignedCrew
              ? `<@${prevCrewId}> melepas tugas pengiriman ini.`
              : `<@${discordId}> (Staff/Head) melepas klaim dari <@${prevCrewId}> agar dapat dilanjutkan kru lain.`,
            fields: [{ name: "Alasan", value: reason, inline: false }],
            footer: { text: "Silakan kru Storing lain mengambil order ini di Portal Web" },
          },
        ],
      });
    }

    revalidatePath("/dashboard/storing");

    return jsonNoCache({
      success: true,
      order,
    });
  } catch (err: any) {
    console.error("[POST /api/storing/orders/[id]/release] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal melepas klaim order." },
      { status: 500 }
    );
  }
}
