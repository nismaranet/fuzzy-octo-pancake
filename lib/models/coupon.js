const mongoose = require("mongoose");

const couponClaimedSchema = new mongoose.Schema(
  {
    discordId: { type: String }, // Discord ID user
    driverId: { type: String, required: true }, // Trucky ID atau Discord ID fallback
    amount: { type: Number, default: 0 }, // Jumlah NC, BBM, Tiket, atau Nilai Diskon Voucher
    rewardType: {
      type: String,
      enum: ["NC", "FUEL", "PENALTY_TICKET", "VOUCHER"],
      default: "NC",
    },
    rewardLabel: { type: String, default: "" },
    voucherCode: { type: String, default: null },
    claimedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const maxDiscountOptionSchema = new mongoose.Schema(
  {
    value: { type: Number, default: 0 }, // 0 = Tanpa Batas (Unlimited)
    weight: { type: Number, default: 1 },
  },
  { _id: false },
);

const voucherConfigSchema = new mongoose.Schema(
  {
    category: {
      type: String,
      enum: [
        "NC_BOOSTER",
        "FLEET_BUY",
        "FLEET_MAINTENANCE",
        "STORING_DELIVERY",
        "MARKET_MOD",
        "GARAGE_RENT",
        "GARAGE_UPGRADE",
      ],
      default: "NC_BOOSTER",
    },
    title: { type: String, default: "" },
    description: { type: String, default: "" },
    discountType: {
      type: String,
      enum: ["percentage", "fixed"],
      default: "percentage",
    },
    minValue: { type: Number, default: 10 },
    maxValue: { type: Number, default: 30 },
    valueStep: { type: Number, default: 5 },
    minDurationHours: { type: Number, default: 2 },
    maxDurationHours: { type: Number, default: 2 },
    maxDiscountOptions: [maxDiscountOptionSchema],
    expiresInDays: { type: Number, default: 30 },
  },
  { _id: false },
);

const rewardPoolItemSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    label: { type: String, default: "" },
    weight: { type: Number, required: true, default: 10 },
    rewardType: {
      type: String,
      enum: ["NC", "FUEL", "PENALTY_TICKET", "VOUCHER"],
      required: true,
    },
    minAmount: { type: Number, default: 0 },
    maxAmount: { type: Number, default: 0 },
    voucher: { type: voucherConfigSchema, default: null },
  },
  { _id: false },
);

const couponQuestSchema = new mongoose.Schema(
  {
    questId: { type: String, required: true },
    title: { type: String, required: true },
    description: { type: String, default: "" },
    type: {
      type: String,
      enum: [
        "TOTAL_JOBS",
        "TOTAL_KM",
        "LONG_HAUL",
        "HEAVY_CARGO",
        "PERFECT_DELIVERY",
        "TRUCKERSMP_JOB",
        "HAULMP_JOB",
        "COACH_JOBS",
      ],
      required: true,
    },
    target: { type: Number, required: true, default: 1 },
    minDistanceKm: { type: Number, default: null },
    minCargoMass: { type: Number, default: null },
  },
  { _id: false },
);

const couponSchema = new mongoose.Schema(
  {
    guildId: { type: String, required: true },
    nameCoupon: { type: String, required: true },
    slug: { type: String, unique: true, sparse: true, index: true },
    codeCoupon: { type: String, required: true },
    description: { type: String, default: "" },
    type: {
      type: String,
      enum: ["NC", "PENALTY_TICKET", "VOUCHER", "REWARD_POOL"],
      default: "NC",
    },
    minAmount: { type: Number, default: 0 },
    maxAmount: { type: Number, default: 0 },
    voucherConfig: { type: voucherConfigSchema, default: null },
    rewardPool: [rewardPoolItemSchema],
    enableQuests: { type: Boolean, default: false },
    quests: [couponQuestSchema],
    maxClaims: { type: Number, default: 0 }, // 0 = unlimited
    totalNcClaimed: { type: Number, default: 0 },
    imageUrl: { type: String, default: null },
    startDate: { type: Date, default: Date.now },
    endDate: { type: Date },
    durationDays: { type: Number },
    isActive: { type: Boolean, default: true },
    isScheduled: { type: Boolean, default: false },
    setBy: { type: String },
    driverClaims: [couponClaimedSchema],
  },
  { timestamps: true },
);

module.exports =
  mongoose.models.Coupon || mongoose.model("Coupon", couponSchema);
