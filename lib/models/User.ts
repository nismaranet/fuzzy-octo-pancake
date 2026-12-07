import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    id: { type: String, required: false },
    name: { type: String, required: true },
    discordId: { type: String, required: true }, // Discord ID
    isDriver: { type: Boolean, default: false },
    isOnLeave: { type: Boolean, default: false },
    truckyId: { type: String, required: false },
    xp: { type: Number, default: 0 },
    level: { type: Number, default: 1 },
    isBooster: { type: Boolean, default: false },
    isBestEmployeeETS2: { type: Boolean, default: false },
    isBestEmployeeATS: { type: Boolean, default: false },
    truckersmpId: { type: String, required: false },
    steamId: { type: String, required: false },
    isTmpDriver: { type: Boolean, default: false },
    haulmpId: { type: String, required: false },
    isHaulmpDriver: { type: Boolean, default: false },
    trackerToken: { type: String, required: false, index: true },
    trackerLastSync: { type: Date, default: null },
    trackerVersion: { type: String, default: null },
    test_participation: { type: Boolean, default: false },

    insurance: {
      status: { type: Boolean, default: false },
      rating: { type: Number, default: 100 },
      startedAt: { type: Date, default: null },
      expiredAt: { type: Date, default: null },
    },

    nismaraplus: {
      status: { type: Boolean, default: false },
      startedAt: { type: Date, default: null },
      expiredAt: { type: Date, default: null },
    },

    topManager: {
      status: { type: Boolean, default: false },
      month: { type: String, default: null },
      awardedAt: { type: Date, default: null },
      expiredAt: { type: Date, default: null },
    },

    ncBoost: {
      active: { type: Boolean, default: false },
      multiplier: { type: Number, default: 0 },
      startedAt: { type: Date, default: null },
      expiredAt: { type: Date, default: null },
      voucherTitle: { type: String, default: null },
      voucherCode: { type: String, default: null },
    },

    galleryBan: {
      status: { type: Boolean, default: false },
      expiredAt: { type: Date, default: null },
      reason: { type: String, default: null },
    },

    storingDivision: {
      role: {
        type: String,
        enum: ["none", "member", "staff", "head"],
        default: "none",
        index: true,
      },
      assignedBy: { type: String, default: null },
      assignedAt: { type: Date, default: null },
      cooldownUntil: { type: Date, default: null },
      cooldownReason: { type: String, default: null },
      cooldownByDiscordId: { type: String, default: null },
      cooldownHistory: [
        {
          durationHours: { type: Number, required: true },
          reason: { type: String, required: true },
          issuedByDiscordId: { type: String, required: true },
          issuedByName: { type: String, required: true },
          issuedAt: { type: Date, required: true },
          expiresAt: { type: Date, required: true },
          liftedEarlyAt: { type: Date, default: null },
          liftedByDiscordId: { type: String, default: null },
        },
      ],
    },

    accountHold: {
      status: { type: Boolean, default: false },
      reason: {
        type: String,
        enum: ["LEFT_DISCORD", "LEFT_TRUCKY", "KICKED_TRUCKY", null],
        default: null,
      },
      leftAt: { type: Date, default: null },
      purgeScheduledAt: { type: Date, default: null },
      notified7d: { type: Boolean, default: false },
      notifiedEmailAt: { type: Date, default: null },
      restoredAt: { type: Date, default: null },
      restoredByDiscordId: { type: String, default: null },
      restoredByName: { type: String, default: null },
      restoredMethod: {
        type: String,
        enum: ["MANUAL_MANAGER", "AUTO_TRUCKY_WEBHOOK", "API_BOT", null],
        default: null,
      },
      restoreNote: { type: String, default: null },
    },

    drivingScore: {
      score: { type: Number, default: null },
      grade: {
        type: String,
        enum: ["S", "A", "B", "C", "D", "UNRANKED"],
        default: "UNRANKED",
      },
      status: {
        type: String,
        enum: ["active", "inactive", "calibrating"],
        default: "calibrating",
      },
      sampleSize: { type: Number, default: 0 },
      recent30dJobs: { type: Number, default: 0 },
      breakdown: {
        safety: { type: Number, default: 0 },
        speed: { type: Number, default: 0 },
        traffic: { type: Number, default: 0 },
        clean: { type: Number, default: 0 },
        hardcoreBonus: { type: Number, default: 0 },
        avgDamageVehicle: { type: Number, default: 0 },
        avgDamageCargo: { type: Number, default: 0 },
        realMilesRate: { type: Number, default: 0 },
        finesPer1000Km: { type: Number, default: 0 },
        onTimeRate: { type: Number, default: 100 },
      },
      updatedAt: { type: Date, default: null },
    },

    social_media: {
      youtube: { type: String, default: null },
      facebook: { type: String, default: null },
      instagram: { type: String, default: null },
      twitter: { type: String, default: null },
      tiktok: { type: String, default: null },
      world_of_truck: { type: String, default: null },
      website: { type: String, default: null },
    },

    profileTheme: {
      preset: { type: String, default: "default" },
      customBaseColor: { type: String, default: null },
      customAccentColor: { type: String, default: null },
    },
  },
  { timestamps: true, strict: false }, // strict false karena skema asli dari next-auth bisa beda-beda
);

// Hindari kompilasi ulang model saat hot-reload
export default mongoose.models.User || mongoose.model("User", userSchema);
