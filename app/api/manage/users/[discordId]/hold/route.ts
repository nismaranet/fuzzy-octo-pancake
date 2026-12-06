import { getServerSession } from "next-auth/next";
import { revalidatePath } from "next/cache";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { jsonNoCache } from "@/lib/antiCache";
import { checkRateLimit } from "@/lib/rateLimit";
import {
  placeUserOnHold,
  restoreUserFromHold,
  type AccountHoldReason,
} from "@/lib/accountHold";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

async function resolveCaller(req: Request): Promise<{
  authorized: boolean;
  isBot: boolean;
  actorDiscordId: string | null;
  actorName: string | null;
}> {
  const authHeader = req.headers.get("authorization");
  const expectedBotToken = process.env.NISMARA_SECRET_API;

  if (expectedBotToken && authHeader === `Bearer ${expectedBotToken}`) {
    return {
      authorized: true,
      isBot: true,
      actorDiscordId: "BOT_SYSTEM",
      actorName: "Bot Natasya / Sistem",
    };
  }

  const session = await getServerSession(authOptions);
  if (session && session.user?.role === "manager") {
    const rawActorId = session.user.discordId ?? session.user.id;
    return {
      authorized: true,
      isBot: false,
      actorDiscordId: rawActorId != null ? String(rawActorId) : null,
      actorName: session.user.name ? String(session.user.name) : "Manajer",
    };
  }

  return {
    authorized: false,
    isBot: false,
    actorDiscordId: null,
    actorName: null,
  };
}

/**
 * POST /api/manage/users/[discordId]/hold
 * Menempatkan akun ke status Hold 90 Hari (soft-freeze + email Resend + opsional kick Trucky)
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ discordId: string }> }
) {
  try {
    const caller = await resolveCaller(req);
    if (!caller.authorized) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const { discordId } = await params;
    if (!discordId) {
      return jsonNoCache({ error: "Missing discordId parameter" }, { status: 400 });
    }

    if (!caller.isBot && caller.actorDiscordId) {
      if (!checkRateLimit(caller.actorDiscordId, "manage-account-hold", 2000)) {
        return jsonNoCache(
          { error: "Terlalu banyak permintaan. Mohon tunggu sesaat." },
          { status: 429 }
        );
      }
    }

    const body = await req.json().catch(() => ({}));
    const rawReason = String(body?.reason || "LEFT_DISCORD");
    const reason: AccountHoldReason =
      rawReason === "LEFT_TRUCKY" || rawReason === "KICKED_TRUCKY"
        ? rawReason
        : "LEFT_DISCORD";
    const kickFromTrucky = Boolean(body?.kickFromTrucky);

    const result = await placeUserOnHold({
      discordId,
      reason,
      kickFromTrucky,
      actorDiscordId: caller.actorDiscordId,
      actorName: caller.actorName,
      method: caller.isBot ? "BOT_WATCHER" : "MANUAL_MANAGER",
    });

    if (!result.success && (result as any).notFound) {
      return jsonNoCache(result, { status: 404 });
    }

    revalidatePath("/dashboard/manage/account-holds");
    revalidatePath("/dashboard/manage/data/users");
    revalidatePath("/dashboard/manage");

    return jsonNoCache(result);
  } catch (error: any) {
    console.error("Account Hold POST Error:", error);
    return jsonNoCache(
      { error: "Internal Server Error", details: error.message },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/manage/users/[discordId]/hold
 * Memulihkan akun dari status Hold 90 Hari + mencatat siapa yang memulihkan
 */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ discordId: string }> }
) {
  try {
    const caller = await resolveCaller(req);
    if (!caller.authorized) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const { discordId } = await params;
    if (!discordId) {
      return jsonNoCache({ error: "Missing discordId parameter" }, { status: 400 });
    }

    if (!caller.isBot && caller.actorDiscordId) {
      if (!checkRateLimit(caller.actorDiscordId, "manage-account-restore", 2000)) {
        return jsonNoCache(
          { error: "Terlalu banyak permintaan. Mohon tunggu sesaat." },
          { status: 429 }
        );
      }
    }

    const body = await req.json().catch(() => ({}));
    const rawNote =
      typeof body?.note === "string" ? body.note.trim().slice(0, 300) : "";
    const assignDiscordRole =
      typeof body?.assignDiscordRole === "boolean" ? body.assignDiscordRole : true;

    const restoredByDiscordId = caller.isBot
      ? String(body?.restoredByDiscordId || caller.actorDiscordId || "BOT_SYSTEM")
      : caller.actorDiscordId;
    const restoredByName = caller.isBot
      ? String(body?.restoredByName || caller.actorName || "Bot Natasya / Sistem")
      : caller.actorName;

    const result = await restoreUserFromHold({
      discordId,
      restoredByDiscordId,
      restoredByName,
      restoredMethod: caller.isBot ? "API_BOT" : "MANUAL_MANAGER",
      restoreNote: rawNote || null,
      assignDiscordRole,
      sendDiscordChannelLog: !caller.isBot,
    });

    if (!result.success && (result as any).notOnHold) {
      return jsonNoCache(result, { status: 404 });
    }

    revalidatePath("/dashboard/manage/account-holds");
    revalidatePath("/dashboard/manage/data/users");
    revalidatePath("/dashboard/manage");

    return jsonNoCache(result);
  } catch (error: any) {
    console.error("Account Hold DELETE (Restore) Error:", error);
    return jsonNoCache(
      { error: "Internal Server Error", details: error.message },
      { status: 500 }
    );
  }
}
