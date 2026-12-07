import clientPromise from "@/lib/mongodb";
import { getWebConfig, isWebOwner, type WebConfig } from "@/lib/webConfig";

export type StoringDivisionRole = "none" | "member" | "staff" | "head";

const ROLE_WEIGHT: Record<StoringDivisionRole, number> = {
  none: 0,
  member: 1,
  staff: 2,
  head: 3,
};

export interface StoringAccessInfo {
  tier: StoringDivisionRole;
  dbRole: StoringDivisionRole;
  isManager: boolean;
  isOwner: boolean;
  canAccessPortal: boolean;
  canTakeOrder: boolean;
  canModerateOrders: boolean;
  canStartService: boolean;
  canManageCrew: boolean;
  canAssignHead: boolean;
  canEditOperationalSettings: boolean;
  canManageTimedEvents: boolean;
  canViewAnalytics: boolean;
  cooldownUntil: string | null;
  cooldownReason: string | null;
  isOnCooldown: boolean;
}

const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
const GUILD_ID = process.env.DISCORD_GUILD_ID || "863959415702028318";

async function fetchMemberDiscordRoles(discordId: string): Promise<string[]> {
  if (!DISCORD_BOT_TOKEN || !GUILD_ID || !discordId) return [];
  try {
    const res = await fetch(
      `https://discord.com/api/v10/guilds/${GUILD_ID}/members/${discordId}`,
      {
        headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}` },
        cache: "no-store",
      }
    );
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.roles) ? data.roles.map(String) : [];
  } catch {
    return [];
  }
}

export function resolveDiscordStoringRole(
  discordRoleIds: string[],
  cfg: WebConfig
): StoringDivisionRole {
  const roles = new Set(discordRoleIds);
  if (cfg.discordRoles.storingHeadRoleId && roles.has(cfg.discordRoles.storingHeadRoleId)) {
    return "head";
  }
  if (cfg.discordRoles.storingStaffRoleId && roles.has(cfg.discordRoles.storingStaffRoleId)) {
    return "staff";
  }
  if (cfg.discordRoles.storingMemberRoleId && roles.has(cfg.discordRoles.storingMemberRoleId)) {
    return "member";
  }
  return "none";
}

function higherRole(a: StoringDivisionRole, b: StoringDivisionRole): StoringDivisionRole {
  return ROLE_WEIGHT[a] >= ROLE_WEIGHT[b] ? a : b;
}

/**
 * Menghitung hak akses lengkap Divisi Storing Unit untuk seorang user.
 * Divisi Storing Unit beroperasi secara independen berdasarkan:
 * - `users.storingDivision.role` (MongoDB) & Discord Role Storing (WebConfig)
 * - Pengawasan eksklusif 2 Web Owner (`webConfig.owners.developerDiscordId` & `nismaraOwnerDiscordId`)
 *
 * Role `manager` / `admin` umum VTC TIDAK otomatis mendapat akses Divisi Storing
 * agar divisi ini bergerak terpisah dari divisi manajemen lainnya.
 */
export async function getStoringAccessForUser(
  discordId?: string | null,
  sessionRole?: string | null,
  options?: { checkDiscordLive?: boolean }
): Promise<StoringAccessInfo> {
  const empty: StoringAccessInfo = {
    tier: "none",
    dbRole: "none",
    isManager: false,
    isOwner: false,
    canAccessPortal: false,
    canTakeOrder: false,
    canModerateOrders: false,
    canStartService: false,
    canManageCrew: false,
    canAssignHead: false,
    canEditOperationalSettings: false,
    canManageTimedEvents: false,
    canViewAnalytics: false,
    cooldownUntil: null,
    cooldownReason: null,
    isOnCooldown: false,
  };

  if (!discordId) return empty;
  const cleanId = String(discordId).trim();
  if (!cleanId) return empty;

  const isManager = sessionRole === "manager" || sessionRole === "admin";
  const [ownerFlag, cfg, client] = await Promise.all([
    isWebOwner(cleanId),
    getWebConfig(),
    clientPromise,
  ]);

  const userDoc = await client
    .db()
    .collection("users")
    .findOne(
      { discordId: cleanId },
      { projection: { storingDivision: 1, truckyId: 1 } }
    );

  const rawDbRole = userDoc?.storingDivision?.role;
  const dbRole: StoringDivisionRole =
    rawDbRole === "head" || rawDbRole === "staff" || rawDbRole === "member"
      ? rawDbRole
      : "none";

  let discordRole: StoringDivisionRole = "none";
  if (
    options?.checkDiscordLive !== false &&
    (cfg.discordRoles.storingHeadRoleId ||
      cfg.discordRoles.storingStaffRoleId ||
      cfg.discordRoles.storingMemberRoleId)
  ) {
    const memberRoles = await fetchMemberDiscordRoles(cleanId);
    discordRole = resolveDiscordStoringRole(memberRoles, cfg);
  }

  const tier = higherRole(dbRole, discordRole);
  const now = new Date();
  const cdDate = userDoc?.storingDivision?.cooldownUntil
    ? new Date(userDoc.storingDivision.cooldownUntil)
    : null;
  const isOnCooldown = Boolean(cdDate && !Number.isNaN(cdDate.getTime()) && cdDate > now);

  const isHeadOrOwner = tier === "head" || ownerFlag;
  const isStaffOrAbove = tier === "staff" || isHeadOrOwner;
  const isMemberOrAbove = tier === "member" || isStaffOrAbove;

  return {
    tier,
    dbRole,
    isManager,
    isOwner: ownerFlag,
    canAccessPortal: isMemberOrAbove,
    canTakeOrder: isMemberOrAbove,
    canModerateOrders: isStaffOrAbove,
    canStartService: isMemberOrAbove,
    canManageCrew: isHeadOrOwner,
    canAssignHead: ownerFlag,
    canEditOperationalSettings: isHeadOrOwner,
    canManageTimedEvents: isStaffOrAbove,
    canViewAnalytics: isStaffOrAbove,
    cooldownUntil: isOnCooldown && cdDate ? cdDate.toISOString() : null,
    cooldownReason: isOnCooldown
      ? String(userDoc?.storingDivision?.cooldownReason || "")
      : null,
    isOnCooldown,
  };
}

/**
 * Sinkronisasi opsional Discord Role Divisi Storing saat jabatan diubah dari website.
 */
export async function syncStoringDiscordRoles(
  discordId: string,
  newRole: StoringDivisionRole,
  cfg?: WebConfig
): Promise<{ synced: boolean; reason?: string }> {
  if (!DISCORD_BOT_TOKEN || !GUILD_ID) {
    return { synced: false, reason: "Discord bot token tidak terkonfigurasi" };
  }
  const webCfg = cfg || (await getWebConfig());
  const roleMap: Record<Exclude<StoringDivisionRole, "none">, string> = {
    head: webCfg.discordRoles.storingHeadRoleId,
    staff: webCfg.discordRoles.storingStaffRoleId,
    member: webCfg.discordRoles.storingMemberRoleId,
  };

  const configuredIds = Object.values(roleMap).filter(Boolean);
  if (configuredIds.length === 0) {
    return { synced: false, reason: "ID Role Discord Storing belum diisi di WebConfig" };
  }

  const targetRoleId = newRole === "none" ? "" : roleMap[newRole];

  try {
    // Remove other Storing roles first
    for (const rId of configuredIds) {
      if (rId && rId !== targetRoleId) {
        await fetch(
          `https://discord.com/api/v10/guilds/${GUILD_ID}/members/${discordId}/roles/${rId}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}` },
          }
        ).catch(() => null);
      }
    }

    // Add target role if applicable
    if (targetRoleId) {
      await fetch(
        `https://discord.com/api/v10/guilds/${GUILD_ID}/members/${discordId}/roles/${targetRoleId}`,
        {
          method: "PUT",
          headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}` },
        }
      );
    }

    return { synced: true };
  } catch (err: any) {
    console.error("[syncStoringDiscordRoles] Error:", err);
    return { synced: false, reason: err?.message || "Gagal sinkron role Discord" };
  }
}

/**
 * Mengecek apakah user sedang memiliki job ONGOING di jobhistories.
 */
export async function getActiveOngoingJobForUser(
  discordId: string,
  truckyId?: string | number | null
): Promise<{
  jobId: string;
  gameId: string;
  sourceCity: string;
  destinationCity: string;
  startedAt: string | null;
} | null> {
  const client = await clientPromise;
  const db = client.db();

  const orFilters: any[] = [{ driverId: String(discordId) }];
  if (truckyId !== undefined && truckyId !== null && String(truckyId).trim() !== "") {
    orFilters.push({ truckyId: Number(truckyId) });
    orFilters.push({ truckyId: String(truckyId) });
  }

  const ongoing = await db.collection("jobhistories").findOne(
    {
      $or: orFilters,
      jobStatus: "ONGOING",
      status: { $in: ["ongoing", "processing"] },
    },
    {
      sort: { startedAt: -1, createdAt: -1 },
      projection: {
        jobId: 1,
        gameId: 1,
        sourceCity: 1,
        destinationCity: 1,
        startedAt: 1,
        createdAt: 1,
      },
    }
  );

  if (!ongoing) return null;
  return {
    jobId: String(ongoing.jobId),
    gameId: String(ongoing.gameId || "1"),
    sourceCity: String(ongoing.sourceCity || "-"),
    destinationCity: String(ongoing.destinationCity || "-"),
    startedAt: ongoing.startedAt
      ? new Date(ongoing.startedAt).toISOString()
      : ongoing.createdAt
        ? new Date(ongoing.createdAt).toISOString()
        : null,
  };
}

/**
 * Menghitung awal hari WIB (00:00:00+07:00) dalam UTC Date untuk kuota harian kru.
 */
export function getStartOfTodayWIB(now = new Date()): Date {
  const wibOffsetMs = 7 * 60 * 60 * 1000;
  const wibNow = new Date(now.getTime() + wibOffsetMs);
  const yyyy = wibNow.getUTCFullYear();
  const mm = String(wibNow.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(wibNow.getUTCDate()).padStart(2, "0");
  return new Date(`${yyyy}-${mm}-${dd}T00:00:00+07:00`);
}

export async function getCrewDailyStoringCount(
  discordId: string,
  now = new Date()
): Promise<number> {
  const client = await clientPromise;
  const startOfDay = getStartOfTodayWIB(now);
  return client
    .db()
    .collection("fleetmaintenanceorders")
    .countDocuments({
      "storing.claimedByDiscordId": String(discordId),
      status: {
        $in: [
          "storing_claimed",
          "storing_in_transit",
          "ready_to_service",
          "in_service",
          "completed",
        ],
      },
      "storing.claimedAt": { $gte: startOfDay },
    });
}
