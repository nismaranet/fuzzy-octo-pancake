import mongoose from "mongoose";

export type PastMemberStatus = "ON_HOLD" | "PURGED" | "RESTORED";
export type PastMemberExitReason =
  | "LEFT_DISCORD"
  | "LEFT_TRUCKY"
  | "KICKED_TRUCKY"
  | "MANUAL_PURGE"
  | "HOLD_EXPIRED_PURGE"
  | "UNKNOWN";
export type PastMemberHrFlag = "NONE" | "WATCH" | "BLACKLIST";

const pastMemberEventSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["HOLD", "RESTORE", "PURGE", "NOTE"],
      required: true,
    },
    reason: { type: String, default: null },
    occurredAt: { type: Date, required: true, default: Date.now },
    actorDiscordId: { type: String, default: null },
    actorName: { type: String, default: null },
    method: { type: String, default: null },
    note: { type: String, default: null },
    snapshotPenaltyPoints: { type: Number, default: 0 },
    snapshotDistanceKm: { type: Number, default: 0 },
    snapshotBalanceNC: { type: Number, default: 0 },
  },
  { _id: false }
);

const pastMemberSchema = new mongoose.Schema(
  {
    // Identitas utama (diindeks untuk pencocokan silang saat mendaftar ulang)
    discordId: { type: String, required: true, index: true },
    previousDiscordIds: { type: [String], default: [], index: true },
    truckyId: { type: String, default: null, index: true },
    steamId: { type: String, default: null, index: true },
    truckersmpId: { type: String, default: null, index: true },

    // Profil terakhir
    name: { type: String, required: true },
    truckyName: { type: String, default: null },
    email: { type: String, default: null },
    truckyRole: { type: String, default: null },
    truckyRank: { type: String, default: null },
    discordRole: { type: String, default: null },

    // Status & siklus keluar-masuk
    status: {
      type: String,
      enum: ["ON_HOLD", "PURGED", "RESTORED"],
      default: "ON_HOLD",
      index: true,
    },
    joinedAt: { type: Date, default: null },
    lastLeftAt: { type: Date, default: Date.now, index: true },
    lastRestoredAt: { type: Date, default: null },
    purgedAt: { type: Date, default: null },
    lastExitReason: {
      type: String,
      enum: [
        "LEFT_DISCORD",
        "LEFT_TRUCKY",
        "KICKED_TRUCKY",
        "MANUAL_PURGE",
        "HOLD_EXPIRED_PURGE",
        "UNKNOWN",
      ],
      default: "UNKNOWN",
    },
    timesLeft: { type: Number, default: 1 },
    timesRestored: { type: Number, default: 0 },

    // Ringkasan riwayat operasional & kedisiplinan (snapshot sebelum purge)
    summary: {
      totalJobs: { type: Number, default: 0 },
      completedJobs: { type: Number, default: 0 },
      canceledJobs: { type: Number, default: 0 },
      totalDistanceKm: { type: Number, default: 0 },
      totalDeliveryNC: { type: Number, default: 0 },
      lastJobAt: { type: Date, default: null },
      lastBalanceNC: { type: Number, default: 0 },
      lastPenaltyPoints: { type: Number, default: 0 },
      totalPenaltyAdded: { type: Number, default: 0 },
      totalPenaltyRemoved: { type: Number, default: 0 },
      speedingPenaltyPoints: { type: Number, default: 0 },
      damagePenaltyPoints: { type: Number, default: 0 },
      totalLeaveCount: { type: Number, default: 0 },
      ownedFleetsCount: { type: Number, default: 0 },
      level: { type: Number, default: 1 },
      xp: { type: Number, default: 0 },
      wasNismaraPlus: { type: Boolean, default: false },
      galleryBanned: { type: Boolean, default: false },
    },

    // Kronologi lengkap setiap kejadian (Hold, Restore, Purge, Catatan HR)
    events: { type: [pastMemberEventSchema], default: [] },

    // Penanda & catatan HR
    hrFlag: {
      type: String,
      enum: ["NONE", "WATCH", "BLACKLIST"],
      default: "NONE",
      index: true,
    },
    hrNote: { type: String, default: null },
    hrUpdatedByDiscordId: { type: String, default: null },
    hrUpdatedByName: { type: String, default: null },
    hrUpdatedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    collection: "pastmembers",
  }
);

pastMemberSchema.index({ status: 1, lastLeftAt: -1 });
pastMemberSchema.index({ hrFlag: 1, lastLeftAt: -1 });

export const PastMember =
  mongoose.models.PastMember || mongoose.model("PastMember", pastMemberSchema);

export default PastMember;
