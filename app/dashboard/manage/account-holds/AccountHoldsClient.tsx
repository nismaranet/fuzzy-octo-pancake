"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Clock,
  RotateCcw,
  Search,
  ShieldAlert,
  UserX,
  LogOut,
  CheckCircle2,
  History,
  Mail,
  MailWarning,
  X,
  AlertTriangle,
  ExternalLink,
  ShieldCheck,
} from "lucide-react";
import { NO_CACHE_FETCH_OPTIONS } from "@/lib/antiCache";
import { showAlert } from "@/lib/dialog";
import UserBadges from "@/components/icons/UserBadges";

export interface HeldAccountItem {
  id: string;
  discordId: string;
  name: string;
  truckyName: string | null;
  truckyId: string | null;
  email: string | null;
  image: string | null;
  role?: string;
  isBooster: boolean;
  isNismaraPlus: boolean;
  nismaraPlusStartedAt: string | null;
  truckyRole: string | null;
  truckyRank?: string;
  topManager?: {
    status?: boolean;
    month?: string | null;
    expiredAt?: string | null;
  } | null;
  level: number;
  xp: number;
  totalNC: number;
  hasDriverLink: boolean;
  reason: "LEFT_DISCORD" | "LEFT_TRUCKY" | "KICKED_TRUCKY" | null;
  leftAt: string | null;
  purgeScheduledAt: string | null;
  notifiedEmailAt: string | null;
  notified7d: boolean;
}

export interface AccountHoldAuditLogItem {
  id: string;
  action: "HOLD" | "RESTORE";
  targetDiscordId: string;
  targetName: string;
  targetTruckyId: string | null;
  reason: "LEFT_DISCORD" | "LEFT_TRUCKY" | "KICKED_TRUCKY" | null;
  actorDiscordId: string | null;
  actorName: string;
  method: string | null;
  note: string | null;
  discordRoleStatus: string | null;
  emailSent: boolean;
  createdAt: string;
}

function formatWIB(iso: string | null): string {
  if (!iso) return "-";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "-";
  return (
    dt.toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }) + " WIB"
  );
}

function formatNC(val: number): string {
  return val.toLocaleString("id-ID", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getDaysRemaining(purgeScheduledAt: string | null): number | null {
  if (!purgeScheduledAt) return null;
  const target = new Date(purgeScheduledAt).getTime();
  if (Number.isNaN(target)) return null;
  return Math.ceil((target - Date.now()) / (1000 * 60 * 60 * 24));
}

function getReasonMeta(
  reason: "LEFT_DISCORD" | "LEFT_TRUCKY" | "KICKED_TRUCKY" | null
) {
  if (reason === "LEFT_DISCORD") {
    return {
      schemaLabel: "Skema 2: Keluar Discord",
      shortLabel: "Keluar Server Discord",
      badgeClass: "bg-rose-500/15 text-rose-400 border-rose-500/30",
      icon: LogOut,
    };
  }
  if (reason === "KICKED_TRUCKY") {
    return {
      schemaLabel: "Skema 1: Dikeluarkan dari Nismara",
      shortLabel: "Dikeluarkan dari Nismara Transport",
      badgeClass: "bg-amber-500/15 text-amber-400 border-amber-500/30",
      icon: UserX,
    };
  }
  if (reason === "LEFT_TRUCKY") {
    return {
      schemaLabel: "Skema 1: Keluar dari Nismara",
      shortLabel: "Keluar dari Nismara Transport",
      badgeClass: "bg-orange-500/15 text-orange-400 border-orange-500/30",
      icon: UserX,
    };
  }
  return {
    schemaLabel: "Hold Manual / Lainnya",
    shortLabel: "Tidak Diketahui",
    badgeClass: "bg-muted text-muted-foreground border-border",
    icon: ShieldAlert,
  };
}

function getMethodLabel(method: string | null): string {
  switch (method) {
    case "MANUAL_MANAGER":
      return "Manual via Panel Manajemen";
    case "AUTO_TRUCKY_WEBHOOK":
      return "Otomatis (Webhook Trucky)";
    case "API_BOT":
      return "Otomatis (Bot Natasya)";
    case "BOT_WATCHER":
      return "Watcher Bot Natasya";
    case "TRUCKY_WEBHOOK":
      return "Webhook Trucky";
    default:
      return "Sistem";
  }
}

export default function AccountHoldsClient({
  initialHeldAccounts,
  initialAuditLogs,
}: {
  initialHeldAccounts: HeldAccountItem[];
  initialAuditLogs: AccountHoldAuditLogItem[];
}) {
  const router = useRouter();
  const [heldAccounts, setHeldAccounts] = useState<HeldAccountItem[]>(initialHeldAccounts);
  const [auditLogs, setAuditLogs] = useState<AccountHoldAuditLogItem[]>(initialAuditLogs);

  useEffect(() => {
    setHeldAccounts(initialHeldAccounts);
  }, [initialHeldAccounts]);

  useEffect(() => {
    setAuditLogs(initialAuditLogs);
  }, [initialAuditLogs]);

  const [activeTab, setActiveTab] = useState<"held" | "logs">("held");
  const [searchTerm, setSearchTerm] = useState("");
  const [schemaFilter, setSchemaFilter] = useState<
    "all" | "trucky" | "discord" | "urgent"
  >("all");
  const [logFilter, setLogFilter] = useState<"all" | "RESTORE" | "HOLD">("all");

  // Modal state untuk pemulihan akun
  const [restoreTarget, setRestoreTarget] = useState<HeldAccountItem | null>(null);
  const [restoreNote, setRestoreNote] = useState("");
  const [assignDiscordRole, setAssignDiscordRole] = useState(true);
  const [isRestoring, setIsRestoring] = useState(false);

  const stats = useMemo(() => {
    const truckyCount = heldAccounts.filter(
      (a) => a.reason === "KICKED_TRUCKY" || a.reason === "LEFT_TRUCKY"
    ).length;
    const discordCount = heldAccounts.filter(
      (a) => a.reason === "LEFT_DISCORD"
    ).length;
    const restoredCount = auditLogs.filter((l) => l.action === "RESTORE").length;
    return {
      totalHeld: heldAccounts.length,
      truckyCount,
      discordCount,
      restoredCount,
    };
  }, [heldAccounts, auditLogs]);

  const filteredHeld = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return heldAccounts.filter((acc) => {
      const matchesQuery =
        !q ||
        acc.name.toLowerCase().includes(q) ||
        (acc.truckyName && acc.truckyName.toLowerCase().includes(q)) ||
        (acc.truckyId && acc.truckyId.includes(q)) ||
        acc.discordId.includes(q);

      if (!matchesQuery) return false;

      if (schemaFilter === "trucky") {
        return acc.reason === "KICKED_TRUCKY" || acc.reason === "LEFT_TRUCKY";
      }
      if (schemaFilter === "discord") {
        return acc.reason === "LEFT_DISCORD";
      }
      if (schemaFilter === "urgent") {
        const rem = getDaysRemaining(acc.purgeScheduledAt);
        return rem !== null && rem <= 14;
      }
      return true;
    });
  }, [heldAccounts, searchTerm, schemaFilter]);

  const filteredLogs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (logFilter !== "all" && log.action !== logFilter) return false;
      if (!q) return true;
      return (
        log.targetName.toLowerCase().includes(q) ||
        log.targetDiscordId.includes(q) ||
        (log.targetTruckyId && log.targetTruckyId.includes(q)) ||
        log.actorName.toLowerCase().includes(q) ||
        (log.note && log.note.toLowerCase().includes(q))
      );
    });
  }, [auditLogs, searchTerm, logFilter]);

  const handleConfirmRestore = async () => {
    if (!restoreTarget || isRestoring) return;
    setIsRestoring(true);
    try {
      const res = await fetch(
        `/api/manage/users/${encodeURIComponent(restoreTarget.discordId)}/hold`,
        {
          method: "DELETE",
          ...NO_CACHE_FETCH_OPTIONS,
          headers: {
            ...NO_CACHE_FETCH_OPTIONS.headers,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            note: restoreNote.trim(),
            assignDiscordRole,
          }),
        }
      );

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        await showAlert(
          data.error || data.message || "Gagal memulihkan akun dari status Hold."
        );
        return;
      }

      const roleMsg =
        data.discordRoleStatus === "assigned"
          ? "Role Discord Driver berhasil dipasang kembali."
          : data.discordRoleStatus === "not_in_guild"
            ? "Akun web dipulihkan, namun user belum berada di server Discord sehingga role belum terpasang."
            : data.discordRoleStatus === "skipped"
              ? "Pemasangan role Discord dilewati."
              : "Akun web dipulihkan, mohon cek role Discord secara manual.";

      setHeldAccounts((prev) =>
        prev.filter((item) => item.discordId !== restoreTarget.discordId)
      );
      setRestoreTarget(null);
      setRestoreNote("");
      setAssignDiscordRole(true);

      await showAlert(
        `Akun ${restoreTarget.name} berhasil dipulihkan oleh ${data.restoredByName || "Manajer"}.\n${roleMsg}`
      );
      router.refresh();
    } catch (err) {
      console.error("Restore hold error:", err);
      await showAlert("Terjadi kesalahan jaringan saat memulihkan akun.");
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <main className="max-w-7xl mx-auto p-4 md:p-8 space-y-8 pb-16">
      {/* HEADER */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 text-[10px] font-black uppercase tracking-widest">
            <Clock size={12} /> Retensi 90 Hari & Audit Pemulihan
          </div>
          <h1 className="text-3xl md:text-4xl font-black tracking-tight text-foreground">
            Manajemen Account Hold
          </h1>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Pantau akun driver yang ditahan 90 hari karena tidak lagi terdaftar di Nismara Transport (Skema 1) atau keluar dari server Discord (Skema 2). Pulihkan akun secara manual dan lihat siapa pengurus yang memprosesnya.
          </p>
        </div>

        <Link
          href="/dashboard/manage/data/users"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-card border border-border hover:border-primary/40 text-xs font-bold text-foreground transition-colors self-start md:self-auto"
        >
          Daftar Driver Aktif <ExternalLink size={14} />
        </Link>
      </div>

      {/* KPI CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-card border border-border space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[11px] font-bold uppercase tracking-wider">
              Sedang Ditahan
            </span>
            <Clock size={18} className="text-amber-400" />
          </div>
          <p className="text-3xl font-black text-foreground tabular-nums">
            {stats.totalHeld}
          </p>
          <p className="text-xs text-muted-foreground">
            Akun dalam masa tenggang 90 hari
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-card border border-border space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[11px] font-bold uppercase tracking-wider">
              Skema 1 (Keanggotaan)
            </span>
            <UserX size={18} className="text-orange-400" />
          </div>
          <p className="text-3xl font-black text-amber-400 tabular-nums">
            {stats.truckyCount}
          </p>
          <p className="text-xs text-muted-foreground">
            Dikeluarkan (tidak aktif) / keluar
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-card border border-border space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[11px] font-bold uppercase tracking-wider">
              Skema 2 (Discord)
            </span>
            <LogOut size={18} className="text-rose-400" />
          </div>
          <p className="text-3xl font-black text-rose-400 tabular-nums">
            {stats.discordCount}
          </p>
          <p className="text-xs text-muted-foreground">
            Keluar dari server Discord
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-card border border-border space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[11px] font-bold uppercase tracking-wider">
              Total Dipulihkan
            </span>
            <CheckCircle2 size={18} className="text-emerald-400" />
          </div>
          <p className="text-3xl font-black text-emerald-400 tabular-nums">
            {stats.restoredCount}
          </p>
          <p className="text-xs text-muted-foreground">
            Tercatat pada audit log pemulihan
          </p>
        </div>
      </div>

      {/* TABS & FILTER BAR */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
          <div className="inline-flex p-1 rounded-xl bg-muted/50 border border-border self-start">
            <button
              type="button"
              onClick={() => setActiveTab("held")}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                activeTab === "held"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Clock size={14} />
              Akun Dalam Hold ({heldAccounts.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("logs")}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                activeTab === "logs"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <History size={14} />
              Riwayat & Audit Pemulihan ({auditLogs.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTab === "held" ? (
              <>
                {[
                  { id: "all", label: "Semua" },
                  { id: "trucky", label: "Skema 1: Keanggotaan" },
                  { id: "discord", label: "Skema 2: Discord" },
                  { id: "urgent", label: "Mendesak (<=14 Hari)" },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSchemaFilter(f.id as any)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      schemaFilter === f.id
                        ? "bg-primary/15 border-primary/40 text-primary"
                        : "bg-card border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </>
            ) : (
              <>
                {[
                  { id: "all", label: "Semua Log" },
                  { id: "RESTORE", label: "Pemulihan" },
                  { id: "HOLD", label: "Penahanan (Hold)" },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setLogFilter(f.id as any)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      logFilter === f.id
                        ? "bg-primary/15 border-primary/40 text-primary"
                        : "bg-card border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </>
            )}
          </div>
        </div>

        <div className="relative">
          <Search
            size={16}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={
              activeTab === "held"
                ? "Cari nama driver, Trucky ID, atau Discord ID..."
                : "Cari nama driver, nama manajer pemulih, Discord ID, atau catatan..."
            }
            className="w-full rounded-xl bg-card border border-border py-3 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors"
          />
        </div>
      </div>

      {/* TAB 1: HELD ACCOUNTS LIST */}
      {activeTab === "held" && (
        <div className="space-y-3">
          {filteredHeld.length === 0 ? (
            <div className="p-12 rounded-2xl bg-card border border-border text-center space-y-2">
              <ShieldCheck size={32} className="mx-auto text-emerald-400" />
              <p className="font-bold text-foreground">
                Tidak ada akun dalam status Hold
              </p>
              <p className="text-sm text-muted-foreground">
                Tidak ditemukan akun driver yang cocok dengan filter saat ini.
              </p>
            </div>
          ) : (
            filteredHeld.map((acc) => {
              const meta = getReasonMeta(acc.reason);
              const ReasonIcon = meta.icon;
              const daysLeft = getDaysRemaining(acc.purgeScheduledAt);
              const urgencyClass =
                daysLeft !== null && daysLeft <= 7
                  ? "text-red-400 bg-red-500/15 border-red-500/30"
                  : daysLeft !== null && daysLeft <= 30
                    ? "text-amber-400 bg-amber-500/15 border-amber-500/30"
                    : "text-emerald-400 bg-emerald-500/10 border-emerald-500/20";

              return (
                <div
                  key={acc.id}
                  className="relative z-10 hover:z-50 p-5 rounded-2xl bg-card border border-border hover:border-primary/40 transition-all"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    {/* User Identity */}
                    <div className="flex items-start gap-3.5 min-w-0">
                      <img
                        src={
                          acc.image ||
                          "https://cdn.discordapp.com/embed/avatars/0.png"
                        }
                        alt={acc.name}
                        className="w-12 h-12 rounded-xl object-cover border border-border shrink-0"
                      />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {acc.truckyId ? (
                            <Link
                              href={`/profile/${acc.truckyId}`}
                              className="font-bold text-foreground hover:underline truncate"
                            >
                              {acc.name}
                            </Link>
                          ) : (
                            <span className="font-bold text-foreground truncate">
                              {acc.name}
                            </span>
                          )}
                          <UserBadges
                            role={acc.role}
                            isBooster={acc.isBooster}
                            isNismaraPlus={acc.isNismaraPlus}
                            nismaraPlusStartedAt={acc.nismaraPlusStartedAt}
                            truckyRank={acc.truckyRank}
                            topManager={acc.topManager}
                          />
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${meta.badgeClass}`}
                          >
                            <ReasonIcon size={12} />
                            {meta.schemaLabel}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span>Discord ID: {acc.discordId}</span>
                          <span>Trucky ID: {acc.truckyId || "-"}</span>
                          {acc.truckyRole && <span>Jabatan: {acc.truckyRole}</span>}
                          <span>
                            Aset: Lv.{acc.level} • {formatNC(acc.totalNC)} NC
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground pt-0.5">
                          <span>Mulai Hold: {formatWIB(acc.leftAt)}</span>
                          <span>
                            Jadwal Hapus Permanen:{" "}
                            <strong className="text-foreground">
                              {formatWIB(acc.purgeScheduledAt)}
                            </strong>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            {acc.notifiedEmailAt ? (
                              <>
                                <Mail size={12} className="text-emerald-400" />
                                Email terkirim
                              </>
                            ) : (
                              <>
                                <MailWarning size={12} className="text-amber-400" />
                                Email belum terkirim
                              </>
                            )}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Right Actions */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 shrink-0">
                      {daysLeft !== null && (
                        <span
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border tabular-nums ${urgencyClass}`}
                        >
                          {daysLeft > 0
                            ? `Sisa ${daysLeft} hari`
                            : "Menunggu auto-purge"}
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setRestoreTarget(acc);
                          setRestoreNote("");
                          setAssignDiscordRole(true);
                        }}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer"
                      >
                        <RotateCcw size={14} />
                        Pulihkan Akun
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: AUDIT LOGS */}
      {activeTab === "logs" && (
        <div className="rounded-2xl bg-card border border-border overflow-x-auto">
          {filteredLogs.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <History size={30} className="mx-auto text-muted-foreground" />
              <p className="font-bold text-foreground">Belum ada riwayat log</p>
              <p className="text-sm text-muted-foreground">
                Catatan pemulihan dan penahanan akun akan otomatis tercatat di sini.
              </p>
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  <th className="py-3.5 px-4">Waktu (WIB)</th>
                  <th className="py-3.5 px-4">Aksi</th>
                  <th className="py-3.5 px-4">Driver</th>
                  <th className="py-3.5 px-4">Skema / Alasan</th>
                  <th className="py-3.5 px-4">Diproses Oleh</th>
                  <th className="py-3.5 px-4">Catatan & Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-sm">
                {filteredLogs.map((log) => {
                  const meta = getReasonMeta(log.reason);
                  const isRestore = log.action === "RESTORE";
                  return (
                    <tr
                      key={log.id}
                      className="hover:bg-muted/30 transition-colors align-top"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap text-xs text-muted-foreground">
                        {formatWIB(log.createdAt)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                            isRestore
                              ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                              : "bg-amber-500/15 text-amber-400 border-amber-500/30"
                          }`}
                        >
                          {isRestore ? (
                            <CheckCircle2 size={12} />
                          ) : (
                            <Clock size={12} />
                          )}
                          {isRestore ? "DIPULIHKAN" : "HOLD 90 HARI"}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-foreground">
                          {log.targetTruckyId ? (
                            <Link
                              href={`/profile/${log.targetTruckyId}`}
                              className="hover:underline"
                            >
                              {log.targetName}
                            </Link>
                          ) : (
                            log.targetName
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          Discord: {log.targetDiscordId}
                          {log.targetTruckyId ? ` • Trucky: ${log.targetTruckyId}` : ""}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${meta.badgeClass}`}
                        >
                          {meta.shortLabel}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-foreground">
                          {log.actorName}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {getMethodLabel(log.method)}
                          {log.actorDiscordId &&
                          log.actorDiscordId !== "SYSTEM" &&
                          log.actorDiscordId !== "BOT_SYSTEM"
                            ? ` • ID: ${log.actorDiscordId}`
                            : ""}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-muted-foreground max-w-xs space-y-1">
                        {log.note && (
                          <p className="text-foreground">“{log.note}”</p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          {isRestore && log.discordRoleStatus && (
                            <span>
                              Role Discord:{" "}
                              <strong className="text-foreground">
                                {log.discordRoleStatus === "assigned"
                                  ? "Terpasang"
                                  : log.discordRoleStatus === "not_in_guild"
                                    ? "Belum di server"
                                    : log.discordRoleStatus === "skipped"
                                      ? "Dilewati"
                                      : "Gagal"}
                              </strong>
                            </span>
                          )}
                          <span>
                            Email:{" "}
                            <strong className="text-foreground">
                              {log.emailSent ? "Terkirim" : "Tidak terkirim"}
                            </strong>
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* RESTORE CONFIRMATION MODAL */}
      {restoreTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl bg-card border border-border shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-400">
                  <RotateCcw size={18} />
                </div>
                <div>
                  <h2 className="text-base font-bold text-foreground">
                    Pulihkan Akun dari Hold 90 Hari
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Tindakan ini akan tercatat atas nama akun manajer Anda
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isRestoring && setRestoreTarget(null)}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                aria-label="Tutup"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="p-4 rounded-xl bg-muted/40 border border-border space-y-1 text-sm">
                <p className="font-bold text-foreground">
                  {restoreTarget.name}{" "}
                  {restoreTarget.truckyId ? `(Trucky #${restoreTarget.truckyId})` : ""}
                </p>
                <p className="text-xs text-muted-foreground">
                  Discord ID: {restoreTarget.discordId} •{" "}
                  {getReasonMeta(restoreTarget.reason).schemaLabel}
                </p>
              </div>

              {restoreTarget.reason === "LEFT_DISCORD" && (
                <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                  <span>
                    Driver ini ditahan karena keluar dari server Discord (Skema 2). Pastikan yang bersangkutan sudah masuk lagi ke server Discord dan terdaftar kembali di Nismara Transport sebelum akunnya dipulihkan.
                  </span>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-foreground">
                  Catatan Pemulihan (Opsional)
                </label>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={restoreNote}
                  onChange={(e) => setRestoreNote(e.target.value)}
                  placeholder="Contoh: Driver sudah daftar ulang di Trucky dan diverifikasi lewat tiket Discord."
                  className="w-full rounded-xl bg-background border border-border px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary resize-none"
                />
                <p className="text-[11px] text-muted-foreground text-right">
                  {restoreNote.length}/300
                </p>
              </div>

              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={assignDiscordRole}
                  onChange={(e) => setAssignDiscordRole(e.target.checked)}
                  className="mt-0.5 rounded border-border accent-emerald-600"
                />
                <span className="text-xs text-muted-foreground leading-relaxed">
                  Pasang kembali role <strong className="text-foreground">Discord Driver</strong> secara otomatis jika driver sudah berada di server Discord.
                </span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-border bg-muted/20">
              <button
                type="button"
                disabled={isRestoring}
                onClick={() => setRestoreTarget(null)}
                className="px-4 py-2 rounded-xl border border-border text-xs font-bold text-muted-foreground hover:text-foreground transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isRestoring}
                onClick={handleConfirmRestore}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <RotateCcw size={14} className={isRestoring ? "animate-spin" : ""} />
                {isRestoring ? "Memulihkan..." : "Konfirmasi Pulihkan"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
