import type { Db } from "mongodb";

export const DEFAULT_GUILD_ID =
  process.env.DISCORD_GUILD_ID ||
  process.env.GUILD_ID ||
  "863959415702028318";

/**
 * Mengambil seluruh discordId yang sedang berada dalam status Hold 90 Hari.
 */
export async function getHeldDiscordIdSet(db: Db): Promise<Set<string>> {
  const heldUsers = await db
    .collection("users")
    .find(
      { "accountHold.status": true },
      { projection: { discordId: 1, id: 1 } }
    )
    .toArray();

  const heldSet = new Set<string>();
  for (const u of heldUsers) {
    if (u.discordId) heldSet.add(String(u.discordId));
    if (u.id) heldSet.add(String(u.id));
  }
  return heldSet;
}

/**
 * Single Source of Truth untuk daftar driver aktif Nismara Transport:
 * driverlinks pada server utama yang tidak sedang berstatus accountHold.status === true
 * (dideduplikasi berdasarkan userId).
 */
export async function getActiveDriverLinks(
  db: Db,
  guildId: string = DEFAULT_GUILD_ID
): Promise<any[]> {
  const effectiveGuildId = guildId || DEFAULT_GUILD_ID;
  const [rawLinks, heldSet] = await Promise.all([
    db.collection("driverlinks").find({ guildId: effectiveGuildId }).toArray(),
    getHeldDiscordIdSet(db),
  ]);

  const seen = new Set<string>();
  const active: any[] = [];
  for (const link of rawLinks) {
    const uid = String(link.userId || "");
    if (!uid || seen.has(uid) || heldSet.has(uid)) continue;
    seen.add(uid);
    active.push(link);
  }
  return active;
}

/**
 * Single Source of Truth untuk jumlah total driver aktif Nismara Transport.
 * Konsisten 1-ke-1 dengan daftar anggota aktif di Trucky.
 */
export async function getActiveDriversCount(
  db: Db,
  guildId: string = DEFAULT_GUILD_ID
): Promise<number> {
  const activeLinks = await getActiveDriverLinks(db, guildId);
  return activeLinks.length;
}
