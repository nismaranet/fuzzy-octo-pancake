import type { WebConfig } from "@/lib/webConfig";

const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
const GUILD_ID = process.env.DISCORD_GUILD_ID || "863959415702028318";

function fmtWIB(d: Date | string): string {
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return "-";
  return (
    dt.toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }) + " WIB"
  );
}

/**
 * Membuat channel tiket Discord khusus order Storing Unit.
 * Hak akses: hanya pemilik armada, Role Divisi Storing (Head/Staff/Member), dan 2 Web Owner (WebConfig).
 * Manager umum VTC tidak otomatis dimasukkan ke channel tiket Storing.
 */
export async function createStoringTicketChannel(params: {
  fleetNumber: string;
  serviceMode: "storing_parts" | "storing_towing";
  driverDiscordId: string;
  webConfig: WebConfig;
}): Promise<string | null> {
  if (!DISCORD_BOT_TOKEN || !GUILD_ID) return null;

  const { fleetNumber, serviceMode, driverDiscordId, webConfig } = params;
  const categoryId =
    webConfig.discordChannels.storingTicketCategoryId ||
    webConfig.discordChannels.serviceFleetCategoryId;

  const cleanUnit = fleetNumber.replace(/[^a-zA-Z0-9]/g, "").toLowerCase() || "unit";
  const channelName =
    serviceMode === "storing_towing"
      ? `🚛│towing-${cleanUnit}`
      : `🛠️│storing-${cleanUnit}`;

  const allowPerms = "101376"; // VIEW_CHANNEL + SEND_MESSAGES + EMBED_LINKS + ATTACH_FILES + READ_MESSAGE_HISTORY

  const overwrites: any[] = [
    { id: GUILD_ID, type: 0, deny: "1024" }, // @everyone cannot view
  ];

  // User overwrites: Pemilik armada + 2 Web Owner (deduplicated)
  const userIds = Array.from(
    new Set(
      [
        driverDiscordId,
        webConfig.owners?.developerDiscordId,
        webConfig.owners?.nismaraOwnerDiscordId,
      ].filter((u): u is string => Boolean(u && String(u).trim()))
    )
  );

  for (const uid of userIds) {
    overwrites.push({ id: uid, type: 1, allow: allowPerms });
  }

  // Role overwrites: khusus Role Divisi Storing Unit (Head/Staff/Member)
  const roleIds = Array.from(
    new Set(
      [
        webConfig.discordRoles.storingHeadRoleId,
        webConfig.discordRoles.storingStaffRoleId,
        webConfig.discordRoles.storingMemberRoleId,
      ].filter((r) => Boolean(r && r.trim()))
    )
  );

  for (const roleId of roleIds) {
    overwrites.push({ id: roleId, type: 0, allow: allowPerms });
  }

  try {
    const res = await fetch(
      `https://discord.com/api/v10/guilds/${GUILD_ID}/channels`,
      {
        method: "POST",
        headers: {
          Authorization: `Bot ${DISCORD_BOT_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: channelName,
          type: 0,
          parent_id: categoryId || undefined,
          permission_overwrites: overwrites,
        }),
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error("[createStoringTicketChannel] Discord Error:", res.status, errText);
      return null;
    }

    const data = await res.json();
    return data?.id ? String(data.id) : null;
  } catch (err) {
    console.error("[createStoringTicketChannel] Network Error:", err);
    return null;
  }
}

export async function postStoringDiscordMessage(
  channelId: string | null | undefined,
  payload: { content?: string; embeds?: any[] },
  attachment?: { filename: string; buffer: Buffer; contentType?: string }
): Promise<boolean> {
  if (!DISCORD_BOT_TOKEN || !channelId) return false;

  try {
    if (attachment) {
      const form = new FormData();
      form.append("payload_json", JSON.stringify(payload));
      const blob = new Blob([new Uint8Array(attachment.buffer)], {
        type: attachment.contentType || "application/pdf",
      });
      form.append("files[0]", blob, attachment.filename);

      const res = await fetch(
        `https://discord.com/api/v10/channels/${channelId}/messages`,
        {
          method: "POST",
          headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}` },
          body: form,
        }
      );
      if (!res.ok) {
        const err = await res.text().catch(() => "");
        console.error("[postStoringDiscordMessage multipart] Error:", res.status, err);
        return false;
      }
      return true;
    }

    const res = await fetch(
      `https://discord.com/api/v10/channels/${channelId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bot ${DISCORD_BOT_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      }
    );
    if (!res.ok) {
      const err = await res.text().catch(() => "");
      console.error("[postStoringDiscordMessage] Error:", res.status, err);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[postStoringDiscordMessage] Network Error:", err);
    return false;
  }
}

export async function deleteStoringTicketChannel(
  channelId: string | null | undefined
): Promise<void> {
  if (!DISCORD_BOT_TOKEN || !channelId) return;
  try {
    await fetch(`https://discord.com/api/v10/channels/${channelId}`, {
      method: "DELETE",
      headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}` },
    });
  } catch (err) {
    console.error("[deleteStoringTicketChannel] Error:", err);
  }
}

export function buildStoringRoleMentions(webConfig: WebConfig): string {
  return [
    webConfig.discordRoles.storingMemberRoleId,
    webConfig.discordRoles.storingStaffRoleId,
    webConfig.discordRoles.storingHeadRoleId,
  ]
    .filter(Boolean)
    .map((id) => `<@&${id}>`)
    .join(" ");
}

export function buildStoringStaffMentions(webConfig: WebConfig): string {
  return [
    webConfig.discordRoles.storingStaffRoleId,
    webConfig.discordRoles.storingHeadRoleId,
  ]
    .filter(Boolean)
    .map((id) => `<@&${id}>`)
    .join(" ");
}

export function buildStoringArchiveEmbed(params: {
  order: any;
  fleetLabel: string;
  outcome: "completed" | "cancelled";
  reason?: string | null;
}) {
  const { order, fleetLabel, outcome, reason } = params;
  const st = order?.storing || {};
  const isCompleted = outcome === "completed";
  const isTowing = order.serviceMode === "storing_towing";

  return {
    title: isCompleted
      ? `Arsip Storing Selesai - ${st.spkNumber || order._id}`
      : `Arsip Order Storing Dibatalkan - ${st.spkNumber || order._id}`,
    color: isCompleted ? 0x16a34a : 0xef4444,
    fields: [
      { name: "Armada", value: fleetLabel, inline: true },
      { name: "Pemilik", value: `<@${order.discordId}>`, inline: true },
      {
        name: "Jenis Layanan",
        value: isTowing ? "Towing Ganti Part" : "Antar Sparepart Servis",
        inline: true,
      },
      {
        name: "Rute & Jarak",
        value: `${st.dispatchFromCity || "-"} -> ${st.dispatchToCity || "-"} (${Math.round(st.actualDistanceKm || st.estimatedDistanceKm || 0).toLocaleString("id-ID")} km)`,
        inline: false,
      },
      {
        name: "Kru Storing",
        value: st.claimedByDiscordId ? `<@${st.claimedByDiscordId}>` : "Belum diambil",
        inline: true,
      },
      {
        name: "Trucky Job ID",
        value: st.truckyJobId ? `#${st.truckyJobId}` : "-",
        inline: true,
      },
      {
        name: "Upah Cair",
        value: `${Number(st.effectiveCrewPayout ?? st.crewPayoutAmount ?? 0).toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} NC`,
        inline: true,
      },
      ...(st.elapsedDeliveryMinutes != null
        ? [
            {
              name: "Durasi Pengiriman Nyata",
              value: `${Math.round(st.elapsedDeliveryMinutes)} menit (Respon: ${st.timeToFirstClaimMinutes != null ? `${Math.round(st.timeToFirstClaimMinutes)} menit` : "-"})`,
              inline: false,
            },
          ]
        : []),
      ...(st.driverRating?.score
        ? [
            {
              name: "Rating Driver",
              value: `${st.driverRating.score}/5${st.driverRating.comment ? ` - "${st.driverRating.comment}"` : ""}`,
              inline: false,
            },
          ]
        : []),
      ...(reason ? [{ name: "Alasan", value: reason, inline: false }] : []),
    ],
    footer: { text: `Nismara Transport • Divisi Storing Unit • ${fmtWIB(new Date())}` },
  };
}
