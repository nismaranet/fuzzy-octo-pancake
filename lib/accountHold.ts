import clientPromise from "@/lib/mongodb";
import { redis } from "@/lib/redis";
import { getDriverStats, kickTruckyMemberBySteamId } from "@/lib/trucky";
import { sendAccountHoldEmail, sendAccountRestoredEmail } from "@/lib/email";
import { sendPersonalNotification } from "@/lib/services/NotificationService";
import { getWebConfig } from "@/lib/webConfig";
import {
  capturePastMemberSnapshot,
  markPastMemberRestored,
} from "@/lib/pastMembers";

export type AccountHoldReason = "LEFT_DISCORD" | "LEFT_TRUCKY" | "KICKED_TRUCKY";
export type AccountHoldRestoreMethod =
  | "MANUAL_MANAGER"
  | "AUTO_TRUCKY_WEBHOOK"
  | "API_BOT";
export type AccountHoldActionMethod =
  | AccountHoldRestoreMethod
  | "BOT_WATCHER"
  | "TRUCKY_WEBHOOK";

const HOLD_DAYS = 90;
const GUILD_ID = process.env.DISCORD_GUILD_ID || "863959415702028318";
const COMPANY_ID = Number(process.env.TRUCKY_COMPANY_ID || "35643");
const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;

export async function assignDiscordDriverRole(
  discordId: string
): Promise<"assigned" | "not_in_guild" | "skipped" | "failed"> {
  if (!DISCORD_BOT_TOKEN || !GUILD_ID || !discordId) return "skipped";
  try {
    const webConfig = await getWebConfig();
    const roleId = webConfig.discordRoles.driverRoleId?.trim();
    if (!roleId) return "skipped";

    const res = await fetch(
      `https://discord.com/api/v10/guilds/${GUILD_ID}/members/${discordId}/roles/${roleId}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bot ${DISCORD_BOT_TOKEN}`,
          "X-Audit-Log-Reason": encodeURIComponent("Account Hold Restored"),
        },
      }
    );
    if (res.ok || res.status === 204) return "assigned";
    if (res.status === 404) return "not_in_guild";
    return "failed";
  } catch {
    return "failed";
  }
}

async function sendDiscordLogEmbed(db: any, embed: Record<string, any>) {
  if (!DISCORD_BOT_TOKEN || !GUILD_ID) return;
  try {
    const guildSettings = await db
      .collection("guildsettings")
      .findOne({ guildId: GUILD_ID });
    const channelId = guildSettings?.channelLog;
    if (!channelId) return;

    await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bot ${DISCORD_BOT_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ embeds: [embed] }),
    });
  } catch (err) {
    console.warn("[AccountHold] Failed sending Discord log embed:", err);
  }
}

async function removeDiscordDriverRoles(discordId: string, db: any) {
  if (!DISCORD_BOT_TOKEN || !GUILD_ID || !discordId) return [] as string[];

  const webConfig = await getWebConfig();
  const rolesToRemove = new Set<string>();
  if (webConfig.discordRoles.driverRoleId) rolesToRemove.add(webConfig.discordRoles.driverRoleId);
  if (webConfig.discordRoles.internRoleId) rolesToRemove.add(webConfig.discordRoles.internRoleId);

  const guildSettings = await db.collection("guildsettings").findOne({ guildId: GUILD_ID });
  if (Array.isArray(guildSettings?.roles?.driver)) {
    for (const r of guildSettings.roles.driver) rolesToRemove.add(String(r));
  }
  if (Array.isArray(guildSettings?.roles?.magang)) {
    for (const r of guildSettings.roles.magang) rolesToRemove.add(String(r));
  }

  const removed: string[] = [];
  await Promise.all(
    Array.from(rolesToRemove).map(async (roleId) => {
      try {
        const res = await fetch(
          `https://discord.com/api/v10/guilds/${GUILD_ID}/members/${discordId}/roles/${roleId}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}` },
          }
        );
        if (res.ok || res.status === 204) {
          removed.push(roleId);
        }
      } catch {
        // User mungkin sudah tidak ada di guild Discord — abaikan
      }
    })
  );
  return removed;
}

async function invalidateCaches(discordId: string, userObjId?: string) {
  try {
    const keys = [
      `session:profile:${discordId}`,
      `trucky:members_map:${COMPANY_ID}`,
      "public:stats:360:v4",
    ];
    if (userObjId) keys.push(`session:profile:${userObjId}`);
    await redis.del(...keys);
  } catch (err) {
    console.warn("[AccountHold] Redis invalidation warning:", err);
  }
}

/**
 * Menempatkan akun user ke status Hold (Soft-Freeze) 90 hari secara atomik & idempoten:
 * - Set accountHold.status = true, purgeScheduledAt = now + 90 hari, isDriver = false
 * - Jika kickFromTrucky = true (mis. keluar Discord), keluarkan juga dari Trucky VTC via Drivers' Hub API (steam_id)
 * - Cabut role Discord Driver/Intern bila masih ada di server
 * - Kirim email pemberitahuan via Resend (noreply@nismara.web.id)
 */
export async function placeUserOnHold(params: {
  discordId: string;
  reason: AccountHoldReason;
  kickFromTrucky?: boolean;
  actorDiscordId?: string | null;
  actorName?: string | null;
  method?: AccountHoldActionMethod;
}) {
  const {
    discordId,
    reason,
    kickFromTrucky = false,
    actorDiscordId = "SYSTEM",
    actorName = "Sistem Otomatis",
    method = "BOT_WATCHER",
  } = params;
  const client = await clientPromise;
  const db = client.db();

  const existingUser = await db.collection("users").findOne({
    $or: [{ discordId }, { id: discordId }],
  });

  if (!existingUser) {
    return {
      success: false,
      notFound: true,
      message: `User dengan discordId ${discordId} tidak ditemukan di koleksi users.`,
    };
  }

  // Idempotency guard: jika sudah dalam status hold (misal akibat kick Trucky memicu webhook member_kicked/member_left),
  // jangan reset tanggal purge dan jangan kirim email ganda.
  if (existingUser.accountHold?.status === true) {
    return {
      success: true,
      alreadyOnHold: true,
      discordId,
      purgeScheduledAt: existingUser.accountHold.purgeScheduledAt,
      reason: existingUser.accountHold.reason,
      truckyKick: { skipped: true, reason: "already_on_hold" },
      emailSent: false,
    };
  }

  const leftAt = new Date();
  const purgeScheduledAt = new Date(leftAt.getTime() + HOLD_DAYS * 24 * 60 * 60 * 1000);

  // Atomic gate: hanya 1 caller yang boleh mengubah status dari non-hold -> hold
  const updatedUser = await db.collection("users").findOneAndUpdate(
    {
      _id: existingUser._id,
      "accountHold.status": { $ne: true },
    },
    {
      $set: {
        isDriver: false,
        accountHold: {
          status: true,
          reason,
          leftAt,
          purgeScheduledAt,
          notified7d: false,
          notifiedEmailAt: null,
          restoredAt: null,
        },
        updatedAt: leftAt,
      },
    },
    { returnDocument: "after" }
  );

  if (!updatedUser) {
    return {
      success: true,
      alreadyOnHold: true,
      discordId,
      purgeScheduledAt: existingUser.accountHold?.purgeScheduledAt || purgeScheduledAt,
      truckyKick: { skipped: true, reason: "concurrent_hold" },
      emailSent: false,
    };
  }

  // 1. Jika user keluar Discord, kick juga dari Trucky VTC via Drivers' Hub API
  let truckyKickResult: { attempted: boolean; success: boolean; message?: string } = {
    attempted: false,
    success: false,
  };

  if (kickFromTrucky) {
    let steamId: string | null = updatedUser.steamId ? String(updatedUser.steamId) : null;

    // Fallback: ambil steam_id langsung dari Trucky API v2 jika belum tersimpan di DB
    if (!steamId && updatedUser.truckyId) {
      const profile = await getDriverStats(Number(updatedUser.truckyId));
      if (profile?.steam_profile?.steam_id) {
        steamId = String(profile.steam_profile.steam_id);
        await db.collection("users").updateOne(
          { _id: updatedUser._id },
          { $set: { steamId } }
        );
      }
    }

    if (steamId) {
      truckyKickResult.attempted = true;
      const kickRes = await kickTruckyMemberBySteamId(steamId);
      truckyKickResult.success = kickRes.success;
      truckyKickResult.message = kickRes.message;
    } else {
      truckyKickResult = {
        attempted: false,
        success: false,
        message: "steamId tidak ditemukan pada profil user",
      };
    }
  }

  // 2. Cabut role Discord Driver/Intern jika user masih berada di server Discord
  const removedRoles =
    reason !== "LEFT_DISCORD"
      ? await removeDiscordDriverRoles(discordId, db)
      : [];

  // 3. Invalidasi cache Redis Website
  await invalidateCaches(discordId, updatedUser._id.toString());

  // 4. Kirim email pemberitahuan 90 hari via Resend
  let emailSent = false;
  let emailError: string | undefined;
  if (updatedUser.email) {
    const mailRes = await sendAccountHoldEmail({
      to: String(updatedUser.email),
      name: String(updatedUser.name || "Driver"),
      reason,
      purgeScheduledAt,
    });
    emailSent = mailRes.success;
    emailError = mailRes.error;
    if (mailRes.success) {
      await db.collection("users").updateOne(
        { _id: updatedUser._id },
        { $set: { "accountHold.notifiedEmailAt": new Date() } }
      );
    }
  } else {
    emailError = "User tidak memiliki alamat email di database";
  }

  // 5. Catat jejak audit ke koleksi accountholdlogs
  try {
    await db.collection("accountholdlogs").insertOne({
      action: "HOLD",
      targetDiscordId: discordId,
      targetName: updatedUser.name || null,
      targetTruckyId: updatedUser.truckyId ? String(updatedUser.truckyId) : null,
      reason,
      leftAt,
      purgeScheduledAt,
      actorDiscordId: actorDiscordId || "SYSTEM",
      actorName: actorName || "Sistem Otomatis",
      method,
      note: null,
      truckyKickSuccess: truckyKickResult.success,
      emailSent,
      createdAt: leftAt,
    });
  } catch (logErr) {
    console.warn("[AccountHold] Failed writing HOLD audit log:", logErr);
  }

  // 6. Simpan/perbarui snapshot arsip permanen eks-member di koleksi pastmembers
  try {
    await capturePastMemberSnapshot({
      discordId,
      status: "ON_HOLD",
      reason,
      occurredAt: leftAt,
      actorDiscordId: actorDiscordId || "SYSTEM",
      actorName: actorName || "Sistem Otomatis",
      method,
      dbOverride: db,
    });
  } catch (pmErr) {
    console.warn("[AccountHold] Failed capturing PastMember snapshot:", pmErr);
  }

  return {
    success: true,
    alreadyOnHold: false,
    discordId,
    name: updatedUser.name || null,
    truckyId: updatedUser.truckyId || null,
    reason,
    leftAt,
    purgeScheduledAt,
    truckyKick: truckyKickResult,
    removedRoles,
    emailSent,
    emailError,
  };
}

/**
 * Memulihkan akun dari status Hold 90 hari secara atomik ketika driver kembali bergabung.
 * - Set accountHold.status = false, isDriver = true, dan simpan metadata siapa yang memulihkan
 * - Reset jatuh tempo garasi & mekanik agar tidak langsung kena tunggakan selama masa freeze
 * - Opsional pasang ulang role Discord Driver
 * - Catat audit permanen ke koleksi accountholdlogs + kirim notifikasi web, email, & log Discord
 */
export async function restoreUserFromHold(params: {
  discordId: string;
  restoredByDiscordId?: string | null;
  restoredByName?: string | null;
  restoredMethod?: AccountHoldRestoreMethod;
  restoreNote?: string | null;
  assignDiscordRole?: boolean;
  sendDiscordChannelLog?: boolean;
}) {
  const {
    discordId,
    restoredByDiscordId = null,
    restoredByName = "Manajer",
    restoredMethod = "MANUAL_MANAGER",
    restoreNote = null,
    assignDiscordRole = true,
    sendDiscordChannelLog = false,
  } = params;
  const client = await clientPromise;
  const db = client.db();
  const now = new Date();

  const effectiveActorName =
    restoredByName ||
    (restoredMethod === "AUTO_TRUCKY_WEBHOOK"
      ? "Sistem Otomatis (Trucky Webhook)"
      : "Manajer");

  // Atomic gate dengan returnDocument: "before" agar metadata hold sebelumnya terekam presisi untuk audit log
  const previousUser = await db.collection("users").findOneAndUpdate(
    {
      $or: [{ discordId }, { id: discordId }],
      "accountHold.status": true,
    },
    {
      $set: {
        isDriver: true,
        "accountHold.status": false,
        "accountHold.purgeScheduledAt": null,
        "accountHold.notified7d": false,
        "accountHold.restoredAt": now,
        "accountHold.restoredByDiscordId": restoredByDiscordId,
        "accountHold.restoredByName": effectiveActorName,
        "accountHold.restoredMethod": restoredMethod,
        "accountHold.restoreNote": restoreNote,
        updatedAt: now,
      },
    },
    { returnDocument: "before" }
  );

  if (!previousUser) {
    return {
      success: false,
      notOnHold: true,
      message: `User ${discordId} tidak ditemukan atau tidak sedang dalam status Hold.`,
    };
  }

  const previousReason: AccountHoldReason | null =
    previousUser.accountHold?.reason || null;
  const previousLeftAt: Date | null = previousUser.accountHold?.leftAt
    ? new Date(previousUser.accountHold.leftAt)
    : null;
  const previousPurgeScheduledAt: Date | null = previousUser.accountHold
    ?.purgeScheduledAt
    ? new Date(previousUser.accountHold.purgeScheduledAt)
    : null;

  // Geser jatuh tempo sewa garasi & gaji mekanik yang terlewat selama masa freeze
  const garage = await db.collection("garages").findOne({ discordId });
  if (garage) {
    const garageSet: Record<string, any> = {};
    if (
      garage.status === "operational" &&
      garage.next_payment_date &&
      new Date(garage.next_payment_date) <= now
    ) {
      garageSet.next_payment_date = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    }
    if (garage.mechanics) {
      for (const spec of ["umum", "ban", "mesin"]) {
        const mech = garage.mechanics[spec];
        if (mech?.extendAt && new Date(mech.extendAt) <= now) {
          garageSet[`mechanics.${spec}.extendAt`] = new Date(
            now.getTime() + 7 * 24 * 60 * 60 * 1000
          );
        }
      }
    }
    if (Object.keys(garageSet).length > 0) {
      await db.collection("garages").updateOne({ _id: garage._id }, { $set: garageSet });
    }
  }

  // Pasang kembali role Discord Driver jika diminta
  const discordRoleStatus = assignDiscordRole
    ? await assignDiscordDriverRole(discordId)
    : "skipped";

  await invalidateCaches(discordId, previousUser._id.toString());

  // Kirim notifikasi web & email Welcome Back
  await sendPersonalNotification(
    discordId,
    "Selamat Datang Kembali",
    "Status penahanan akun Anda sudah dicabut. Saldo NC, XP, armada, dan garasi Anda aktif kembali.",
    "success",
    "/dashboard"
  );

  let emailSent = false;
  if (previousUser.email) {
    const mailRes = await sendAccountRestoredEmail({
      to: String(previousUser.email),
      name: String(previousUser.name || "Driver"),
      restoredByName:
        restoredMethod === "MANUAL_MANAGER" ? effectiveActorName : null,
      restoreNote,
    });
    emailSent = mailRes.success;
  }

  // Catat jejak audit permanen ke accountholdlogs
  try {
    await db.collection("accountholdlogs").insertOne({
      action: "RESTORE",
      targetDiscordId: discordId,
      targetName: previousUser.name || null,
      targetTruckyId: previousUser.truckyId ? String(previousUser.truckyId) : null,
      reason: previousReason,
      previousLeftAt,
      previousPurgeScheduledAt,
      actorDiscordId: restoredByDiscordId,
      actorName: effectiveActorName,
      method: restoredMethod,
      note: restoreNote,
      discordRoleStatus,
      emailSent,
      createdAt: now,
    });
  } catch (logErr) {
    console.warn("[AccountHold] Failed writing RESTORE audit log:", logErr);
  }

  // Perbarui arsip pastmembers agar riwayat keluar-masuk tetap terekam utuh
  try {
    await markPastMemberRestored({
      discordId,
      restoredAt: now,
      actorDiscordId: restoredByDiscordId,
      actorName: effectiveActorName,
      method: restoredMethod,
      note: restoreNote,
      dbOverride: db,
    });
  } catch (pmErr) {
    console.warn("[AccountHold] Failed updating PastMember RESTORE status:", pmErr);
  }

  // Kirim log ke channel Discord manajemen jika dipulihkan manual oleh manajer
  if (sendDiscordChannelLog) {
    const reasonLabel =
      previousReason === "LEFT_DISCORD"
        ? "Keluar Server Discord"
        : previousReason === "KICKED_TRUCKY"
          ? "Dikeluarkan dari Nismara Transport"
          : previousReason === "LEFT_TRUCKY"
            ? "Keluar dari Nismara Transport"
            : "Lainnya";
    const roleStatusText =
      discordRoleStatus === "assigned"
        ? "Terpasang otomatis"
        : discordRoleStatus === "not_in_guild"
          ? "User belum berada di server Discord"
          : discordRoleStatus === "skipped"
            ? "Dilewati"
            : "Gagal memasang role (cek manual)";

    await sendDiscordLogEmbed(db, {
      title: "Akun Dipulihkan dari Hold 90 Hari (Manual Manajemen)",
      description:
        `Akun <@${discordId}> (**${previousUser.name || "Driver"}**, Trucky ID: \`${previousUser.truckyId ?? "-"}\`) telah dipulihkan oleh ${
          restoredByDiscordId && restoredByDiscordId !== "SYSTEM"
            ? `<@${restoredByDiscordId}> (**${effectiveActorName}**)`
            : `**${effectiveActorName}**`
        }.`,
      color: 0x16a34a,
      fields: [
        { name: "Skema Hold Sebelumnya", value: reasonLabel, inline: true },
        { name: "Role Discord Driver", value: roleStatusText, inline: true },
        ...(restoreNote
          ? [{ name: "Catatan Pemulihan", value: restoreNote, inline: false }]
          : []),
      ],
      footer: { text: "Nismara Transport • Audit Pemulihan Hold 90 Hari" },
      timestamp: now.toISOString(),
    });
  }

  return {
    success: true,
    discordId,
    name: previousUser.name || null,
    restoredAt: now,
    restoredByDiscordId,
    restoredByName: effectiveActorName,
    restoredMethod,
    restoreNote,
    discordRoleStatus,
    emailSent,
  };
}
