const RESEND_API_URL = "https://api.resend.com/emails";
const DEFAULT_FROM = "Nismara Transport <noreply@nismara.web.id>";
const BASE_URL =
  process.env.NEXT_PUBLIC_BASE_URL || "https://transport.nismara.web.id";
const DISCORD_INVITE_URL = "https://link.nismara.web.id/discord";
const TRUCKY_VTC_URL = "https://hub.truckyapp.com/vtc/nismara-logistic";
const LOGO_WHITE_URL = "https://nismara.web.id/images/nismara-group-logo-white.png";

function formatWIBDate(date: Date): string {
  return (
    new Date(date).toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }) + " WIB"
  );
}

function escapeHtml(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderEmailShell(
  title: string,
  badgeColor: string,
  badgeLabel: string,
  bodyHtml: string,
): string {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#e2e8f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0f172a;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#1e293b;border-radius:16px;overflow:hidden;border:1px solid #334155;">
          <tr>
            <td style="padding:28px 32px;background:linear-gradient(135deg,#4c1d95 0%,#1e1b4b 100%);border-bottom:1px solid #334155;">
              <a href="${BASE_URL}" style="display:inline-block;text-decoration:none;margin-bottom:18px;">
                <img src="${LOGO_WHITE_URL}" alt="Nismara Transport" height="36" style="display:block;height:36px;width:auto;max-width:220px;border:0;outline:none;text-decoration:none;" />
              </a>
              <div>
                <span style="display:inline-block;padding:4px 12px;border-radius:999px;background-color:${badgeColor};color:#ffffff;font-size:12px;font-weight:700;letter-spacing:0.5px;text-transform:uppercase;">
                  ${escapeHtml(badgeLabel)}
                </span>
              </div>
              <h1 style="margin:12px 0 0 0;font-size:22px;line-height:1.3;color:#ffffff;">
                ${escapeHtml(title)}
              </h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;font-size:15px;line-height:1.65;color:#cbd5e1;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px;background-color:#0f172a;border-top:1px solid #334155;font-size:12px;color:#64748b;text-align:center;">
              Email ini dikirim otomatis oleh sistem <strong>Nismara Transport</strong> (<a href="${BASE_URL}" style="color:#a78bfa;text-decoration:none;">transport.nismara.web.id</a>).<br/>
              Mohon tidak membalas langsung ke alamat ini.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendResendEmail(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<{ success: boolean; id?: string; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn("[Email] RESEND_API_KEY tidak diatur; email dilewati.");
    return { success: false, error: "RESEND_API_KEY not configured" };
  }
  if (!params.to || !params.to.includes("@")) {
    return { success: false, error: "Invalid recipient email" };
  }

  try {
    const res = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.RESEND_FROM_EMAIL || DEFAULT_FROM,
        to: [params.to],
        subject: params.subject,
        html: params.html,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error(`[Email] Resend API error (${res.status}):`, data);
      return { success: false, error: data?.message || `HTTP ${res.status}` };
    }

    return { success: true, id: data?.id };
  } catch (err: any) {
    console.error("[Email] Network error sending via Resend:", err);
    return { success: false, error: err?.message || "Network error" };
  }
}

export type HoldEmailReason = "LEFT_DISCORD" | "LEFT_TRUCKY" | "KICKED_TRUCKY";

export async function sendAccountHoldEmail(params: {
  to: string;
  name: string;
  reason: HoldEmailReason;
  purgeScheduledAt: Date;
}) {
  const formattedDeadline = formatWIBDate(params.purgeScheduledAt);
  const safeName = escapeHtml(params.name || "Driver");

  // Skema 2: Keluar dari Server Discord Nismara Transport
  if (params.reason === "LEFT_DISCORD") {
    const html = renderEmailShell(
      "Status driver Anda di Nismara Transport dilepas",
      "#ea580c",
      "Keluar Discord • Hold 90 Hari",
      `
        <p style="margin:0 0 16px 0;">Halo <strong>${safeName}</strong>,</p>
        <p style="margin:0 0 16px 0;">
          Kami mencatat Anda keluar dari server Discord Nismara Transport. Karena setiap driver wajib bergabung di server Discord selama aktif, status driver Anda di website dan keanggotaan Anda di Nismara Transport kami lepas secara otomatis.
        </p>
        <div style="background-color:#0f172a;border-left:4px solid #f97316;border-radius:8px;padding:16px 18px;margin:20px 0;">
          <p style="margin:0 0 8px 0;color:#fb923c;font-weight:700;">Data akun disimpan selama 90 hari</p>
          <p style="margin:0;font-size:14px;color:#cbd5e1;">
            Saldo Nismara Coin, Level, XP, armada, garasi, dan riwayat perjalanan Anda masih kami simpan hingga:<br/>
            <strong style="color:#ffffff;">${escapeHtml(formattedDeadline)}</strong>
          </p>
        </div>
        <p style="margin:0 0 10px 0;font-weight:700;color:#ffffff;">Jika ingin aktif kembali:</p>
        <ol style="margin:0 0 18px 0;padding-left:20px;color:#cbd5e1;font-size:14px;">
          <li style="margin-bottom:6px;">Masuk kembali ke server Discord Nismara Transport terlebih dahulu.</li>
          <li>Daftar ulang lewat halaman Nismara Transport di Trucky atau kabari pengurus di Discord sebelum batas waktu di atas agar data lama Anda dipulihkan.</li>
        </ol>
        <p style="margin:24px 0;">
          <a href="${DISCORD_INVITE_URL}" style="display:inline-block;padding:12px 20px;background-color:#5865F2;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;margin-right:10px;margin-bottom:8px;">Gabung Kembali ke Discord</a>
          <a href="${TRUCKY_VTC_URL}" style="display:inline-block;padding:12px 20px;background-color:#334155;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;margin-bottom:8px;">Daftar Ulang di Trucky</a>
        </p>
        <p style="margin:0;font-size:13px;color:#94a3b8;">
          Jika lewat 90 hari Anda belum kembali bergabung, seluruh data akun akan terhapus permanen dari sistem kami.
        </p>
      `,
    );

    return sendResendEmail({
      to: params.to,
      subject:
        "[Nismara Transport] Status driver dilepas karena keluar dari server Discord",
      html,
    });
  }

  // Skema 1: Dikeluarkan (KICKED_TRUCKY, mis. evaluasi keaktifan) atau keluar sendiri (LEFT_TRUCKY)
  const isKicked = params.reason === "KICKED_TRUCKY";
  const headline = isKicked
    ? "Keanggotaan driver Anda di Nismara Transport berakhir"
    : "Anda keluar dari daftar driver Nismara Transport";
  const badgeText = isKicked
    ? "Evaluasi Keanggotaan • Hold 90 Hari"
    : "Keanggotaan Nonaktif • Hold 90 Hari";
  const openingText = isKicked
    ? "Kami melepas status driver Anda di Nismara Transport setelah evaluasi keanggotaan. Akses driver di website kami bekukan sementara dan role driver di Discord juga kami lepas."
    : "Kami mencatat Anda telah keluar dari daftar driver Nismara Transport di Trucky. Akses driver di website kami bekukan sementara dan role driver di Discord juga kami lepas.";

  const html = renderEmailShell(
    headline,
    "#d97706",
    badgeText,
    `
      <p style="margin:0 0 16px 0;">Halo <strong>${safeName}</strong>,</p>
      <p style="margin:0 0 16px 0;">${openingText}</p>
      <div style="background-color:#0f172a;border-left:4px solid #f59e0b;border-radius:8px;padding:16px 18px;margin:20px 0;">
        <p style="margin:0 0 8px 0;color:#fbbf24;font-weight:700;">Data akun disimpan selama 90 hari</p>
        <p style="margin:0;font-size:14px;color:#cbd5e1;">
          Saldo Nismara Coin, Level, XP, armada, garasi, dan riwayat perjalanan Anda masih kami simpan hingga:<br/>
          <strong style="color:#ffffff;">${escapeHtml(formattedDeadline)}</strong>
        </p>
      </div>
      <p style="margin:0 0 16px 0;">
        Anda tetap bisa berada di server Discord Nismara Transport. Kalau nanti sudah siap aktif mengemudi lagi sebelum tanggal tersebut, cukup daftar ulang lewat halaman Nismara Transport di Trucky atau hubungi pengurus di Discord. Begitu diterima kembali, seluruh data lama Anda akan aktif lagi seperti semula.
      </p>
      <p style="margin:24px 0;">
        <a href="${TRUCKY_VTC_URL}" style="display:inline-block;padding:12px 20px;background-color:#7c3aed;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;margin-right:10px;margin-bottom:8px;">Daftar Ulang di Trucky</a>
        <a href="${DISCORD_INVITE_URL}" style="display:inline-block;padding:12px 20px;background-color:#334155;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;margin-bottom:8px;">Buka Discord Nismara</a>
      </p>
      <p style="margin:0;font-size:13px;color:#94a3b8;">
        Jika lewat 90 hari Anda belum kembali aktif, seluruh data akun akan terhapus permanen dari sistem kami.
      </p>
    `,
  );

  return sendResendEmail({
    to: params.to,
    subject: isKicked
      ? "[Nismara Transport] Keanggotaan driver Anda berakhir (data disimpan 90 hari)"
      : "[Nismara Transport] Status driver Anda nonaktif (data disimpan 90 hari)",
    html,
  });
}

export async function sendAccountHoldReminderEmail(params: {
  to: string;
  name: string;
  purgeScheduledAt: Date;
  reason?: HoldEmailReason | null;
}) {
  const formattedDeadline = formatWIBDate(params.purgeScheduledAt);
  const isLeftDiscord = params.reason === "LEFT_DISCORD";
  const actionGuide = isLeftDiscord
    ? "Jika masih ingin kembali aktif, masuk ke server Discord Nismara Transport dulu lalu daftar ulang lewat halaman Nismara Transport di Trucky sebelum batas waktu habis."
    : "Jika masih ingin kembali aktif, daftar ulang lewat halaman Nismara Transport di Trucky atau hubungi pengurus di Discord sebelum batas waktu habis.";

  const html = renderEmailShell(
    "7 hari lagi data akun Anda akan dihapus",
    "#dc2626",
    "Pengingat H-7",
    `
      <p style="margin:0 0 16px 0;">Halo <strong>${escapeHtml(params.name || "Driver")}</strong>,</p>
      <p style="margin:0 0 16px 0;">
        Masa simpan 90 hari untuk data akun Nismara Transport Anda tinggal 7 hari lagi, tepatnya sampai:
      </p>
      <div style="background-color:#0f172a;border-left:4px solid #ef4444;border-radius:8px;padding:16px 18px;margin:20px 0;">
        <strong style="color:#fca5a5;font-size:16px;">${escapeHtml(formattedDeadline)}</strong>
      </div>
      <p style="margin:0 0 16px 0;">
        Setelah tanggal tersebut, saldo Nismara Coin, Level, XP, armada, garasi, dan galeri Anda akan terhapus permanen. ${escapeHtml(actionGuide)}
      </p>
      <p style="margin:24px 0;">
        ${
          isLeftDiscord
            ? `<a href="${DISCORD_INVITE_URL}" style="display:inline-block;padding:12px 20px;background-color:#5865F2;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;margin-right:10px;margin-bottom:8px;">Gabung Kembali ke Discord</a>
               <a href="${TRUCKY_VTC_URL}" style="display:inline-block;padding:12px 20px;background-color:#7c3aed;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;margin-bottom:8px;">Daftar Ulang di Trucky</a>`
            : `<a href="${TRUCKY_VTC_URL}" style="display:inline-block;padding:12px 20px;background-color:#7c3aed;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;margin-right:10px;margin-bottom:8px;">Daftar Ulang di Trucky</a>
               <a href="${DISCORD_INVITE_URL}" style="display:inline-block;padding:12px 20px;background-color:#334155;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;margin-bottom:8px;">Buka Discord Nismara</a>`
        }
      </p>
    `,
  );

  return sendResendEmail({
    to: params.to,
    subject:
      "[Nismara Transport] Pengingat 7 hari sebelum data akun dihapus",
    html,
  });
}

export async function sendAccountPurgedEmail(params: {
  to: string;
  name: string;
}) {
  const html = renderEmailShell(
    "Penghapusan data akun selesai",
    "#475569",
    "Retensi Data",
    `
      <p style="margin:0 0 16px 0;">Halo <strong>${escapeHtml(params.name || "Driver")}</strong>,</p>
      <p style="margin:0 0 16px 0;">
        Masa simpan 90 hari telah berakhir, sehingga seluruh data akun Anda di Nismara Transport kini telah dihapus dari sistem kami.
      </p>
      <p style="margin:0;">
        Terima kasih pernah berkendara bersama Nismara Transport. Jika suatu hari ingin mendaftar lagi sebagai anggota baru, pintu kami tetap terbuka.
      </p>
    `,
  );

  return sendResendEmail({
    to: params.to,
    subject: "[Nismara Transport] Data akun Anda telah dihapus",
    html,
  });
}

export async function sendAccountRestoredEmail(params: {
  to: string;
  name: string;
  restoredByName?: string | null;
  restoreNote?: string | null;
}) {
  const actorLine = params.restoredByName
    ? `<p style="margin:0 0 12px 0;font-size:14px;color:#94a3b8;">Dipulihkan oleh: <strong style="color:#e2e8f0;">${escapeHtml(params.restoredByName)}</strong></p>`
    : "";
  const noteBlock = params.restoreNote
    ? `<div style="background-color:#0f172a;border-left:4px solid #16a34a;border-radius:8px;padding:12px 16px;margin:16px 0;font-size:14px;color:#cbd5e1;"><strong style="color:#86efac;">Catatan pengurus:</strong><br/>${escapeHtml(params.restoreNote)}</div>`
    : "";

  const html = renderEmailShell(
    "Selamat datang kembali di Nismara Transport",
    "#16a34a",
    "Akun Aktif Kembali",
    `
      <p style="margin:0 0 16px 0;">Halo <strong>${escapeHtml(params.name || "Driver")}</strong>,</p>
      <p style="margin:0 0 16px 0;">
        Status penahanan akun Anda sudah kami cabut. Saldo Nismara Coin, Level, XP, armada, garasi, dan riwayat perjalanan Anda sudah aktif lagi dan bisa langsung dipakai.
      </p>
      ${actorLine}
      ${noteBlock}
      <p style="margin:24px 0;">
        <a href="${BASE_URL}/dashboard" style="display:inline-block;padding:12px 20px;background-color:#16a34a;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;">Buka Dashboard</a>
      </p>
    `,
  );

  return sendResendEmail({
    to: params.to,
    subject:
      "[Nismara Transport] Akun Anda aktif kembali",
    html,
  });
}
