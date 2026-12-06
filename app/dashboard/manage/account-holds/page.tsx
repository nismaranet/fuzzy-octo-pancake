import { getServerSession } from "next-auth/next";
import { redirect } from "next/navigation";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import clientPromise from "@/lib/mongodb";
import AccountHoldsClient, {
  type HeldAccountItem,
  type AccountHoldAuditLogItem,
} from "./AccountHoldsClient";

export const metadata = {
  title: "Account Hold (90 Hari)",
};

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export default async function ManageAccountHoldsPage() {
  const session = await getServerSession(authOptions);

  if (!session || session.user.role !== "manager") {
    redirect("/dashboard");
  }

  const client = await clientPromise;
  const db = client.db();
  const guildId = process.env.DISCORD_GUILD_ID || "863959415702028318";

  const [heldUsersRaw, rawLogs, restoredUsersFallback] = await Promise.all([
    db
      .collection("users")
      .find({ "accountHold.status": true })
      .sort({ "accountHold.purgeScheduledAt": 1 })
      .toArray(),
    db
      .collection("accountholdlogs")
      .find({})
      .sort({ createdAt: -1 })
      .limit(150)
      .toArray(),
    db
      .collection("users")
      .find({
        "accountHold.status": { $ne: true },
        "accountHold.restoredAt": { $ne: null },
      })
      .sort({ "accountHold.restoredAt": -1 })
      .limit(50)
      .toArray(),
  ]);

  const heldDiscordIds = heldUsersRaw
    .map((u: any) => String(u.discordId || u.id || ""))
    .filter(Boolean);

  const [driverLinks, currencies] = heldDiscordIds.length
    ? await Promise.all([
        db
          .collection("driverlinks")
          .find({ guildId, userId: { $in: heldDiscordIds } })
          .toArray(),
        db
          .collection("currencies")
          .find({ guildId, userId: { $in: heldDiscordIds } })
          .toArray(),
      ])
    : [[], []];

  const linkByDiscord = new Map<string, any>(
    driverLinks.map((dl: any) => [String(dl.userId), dl])
  );
  const currencyByDiscord = new Map<string, number>(
    currencies.map((c: any) => [String(c.userId), Number(c.totalNC || 0)])
  );

  const heldAccounts: HeldAccountItem[] = heldUsersRaw.map((u: any) => {
    const discordId = String(u.discordId || u.id || "");
    const link = linkByDiscord.get(discordId);
    const truckyId = u.truckyId
      ? String(u.truckyId)
      : link?.truckyId
        ? String(link.truckyId)
        : null;

    return {
      id: String(u._id),
      discordId,
      name: String(u.name || link?.truckyName || "Driver"),
      truckyName: link?.truckyName ? String(link.truckyName) : null,
      truckyId,
      email: u.email ? String(u.email) : null,
      image: u.image ? String(u.image) : null,
      role: u.discordRole ? String(u.discordRole) : undefined,
      isBooster: Boolean(u.isBooster),
      isNismaraPlus: u.nismaraplus?.status === true,
      nismaraPlusStartedAt: u.nismaraplus?.startedAt
        ? new Date(u.nismaraplus.startedAt).toISOString()
        : null,
      truckyRole: u.truckyRole ? String(u.truckyRole) : null,
      truckyRank: u.truckyRank ? String(u.truckyRank) : undefined,
      topManager: u.topManager
        ? {
            status: Boolean(u.topManager.status),
            month: u.topManager.month || null,
            expiredAt: u.topManager.expiredAt
              ? new Date(u.topManager.expiredAt).toISOString()
              : null,
          }
        : null,
      level: Number(u.level || 1),
      xp: Number(u.xp || 0),
      totalNC: currencyByDiscord.get(discordId) ?? 0,
      hasDriverLink: Boolean(link),
      reason: u.accountHold?.reason || null,
      leftAt: u.accountHold?.leftAt
        ? new Date(u.accountHold.leftAt).toISOString()
        : null,
      purgeScheduledAt: u.accountHold?.purgeScheduledAt
        ? new Date(u.accountHold.purgeScheduledAt).toISOString()
        : null,
      notifiedEmailAt: u.accountHold?.notifiedEmailAt
        ? new Date(u.accountHold.notifiedEmailAt).toISOString()
        : null,
      notified7d: Boolean(u.accountHold?.notified7d),
    };
  });

  const auditLogs: AccountHoldAuditLogItem[] = rawLogs.map((log: any) => ({
    id: String(log._id),
    action: log.action === "HOLD" ? "HOLD" : "RESTORE",
    targetDiscordId: String(log.targetDiscordId || ""),
    targetName: String(log.targetName || "Driver"),
    targetTruckyId: log.targetTruckyId ? String(log.targetTruckyId) : null,
    reason: log.reason || null,
    actorDiscordId: log.actorDiscordId ? String(log.actorDiscordId) : null,
    actorName: String(log.actorName || "Sistem"),
    method: log.method ? String(log.method) : null,
    note: log.note ? String(log.note) : null,
    discordRoleStatus: log.discordRoleStatus ? String(log.discordRoleStatus) : null,
    emailSent: Boolean(log.emailSent),
    createdAt: log.createdAt
      ? new Date(log.createdAt).toISOString()
      : new Date().toISOString(),
  }));

  // Tambahkan entri fallback dari users.accountHold.restoredAt jika terjadi sebelum koleksi accountholdlogs aktif
  const loggedRestoreKeys = new Set(
    auditLogs
      .filter((l) => l.action === "RESTORE")
      .map((l) => `${l.targetDiscordId}:${l.createdAt.slice(0, 16)}`)
  );

  for (const u of restoredUsersFallback as any[]) {
    const discordId = String(u.discordId || u.id || "");
    const restoredIso = u.accountHold?.restoredAt
      ? new Date(u.accountHold.restoredAt).toISOString()
      : null;
    if (!discordId || !restoredIso) continue;
    const key = `${discordId}:${restoredIso.slice(0, 16)}`;
    if (loggedRestoreKeys.has(key)) continue;

    auditLogs.push({
      id: `legacy-${String(u._id)}`,
      action: "RESTORE",
      targetDiscordId: discordId,
      targetName: String(u.name || "Driver"),
      targetTruckyId: u.truckyId ? String(u.truckyId) : null,
      reason: u.accountHold?.reason || null,
      actorDiscordId: u.accountHold?.restoredByDiscordId || null,
      actorName: u.accountHold?.restoredByName || "Riwayat Sebelumnya",
      method: u.accountHold?.restoredMethod || null,
      note: u.accountHold?.restoreNote || null,
      discordRoleStatus: null,
      emailSent: false,
      createdAt: restoredIso,
    });
  }

  auditLogs.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  return (
    <AccountHoldsClient
      initialHeldAccounts={heldAccounts}
      initialAuditLogs={auditLogs}
    />
  );
}
