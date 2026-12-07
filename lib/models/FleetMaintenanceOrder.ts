import mongoose from "mongoose";

const storingAssignmentEntrySchema = new mongoose.Schema(
  {
    crewDiscordId: { type: String, required: true },
    crewName: { type: String, required: true },
    crewRole: { type: String, default: "member" },
    claimedAt: { type: Date, required: true },
    waitBeforeClaimMinutes: { type: Number, default: 0 },
    releasedAt: { type: Date, default: null },
    releaseReason: { type: String, default: null },
    releaseCategory: {
      type: String,
      enum: [
        "self_release",
        "game_update_or_canceled",
        "staff_release",
        "cancelled",
        "completed",
        "user_purged",
        null,
      ],
      default: null,
    },
    releasedByDiscordId: { type: String, default: null },
    truckyJobIdsTried: { type: [String], default: [] },
    completedAt: { type: Date, default: null },
  },
  { _id: false }
);

const storingProgressNoteSchema = new mongoose.Schema(
  {
    authorDiscordId: { type: String, required: true },
    authorName: { type: String, required: true },
    authorRole: { type: String, default: "member" },
    currentCity: { type: String, default: null },
    message: { type: String, required: true },
    photoUrl: { type: String, default: null },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const storingHistoryLogSchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    actorDiscordId: { type: String, default: null },
    actorName: { type: String, default: "Sistem" },
    note: { type: String, default: null },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const fleetMaintenanceOrderSchema = new mongoose.Schema(
  {
    userRef: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    discordId: { type: String, required: true, index: true },
    fleetId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Fleet",
      required: true,
      index: true,
    },
    gameId: { type: String, default: "1", index: true },
    serviceMode: {
      type: String,
      enum: ["legacy", "drop_in", "storing_parts", "storing_towing"],
      default: "legacy",
      index: true,
    },
    type: {
      type: String,
      enum: ["maintenance", "replace"],
      default: "maintenance",
    },
    status: {
      type: String,
      enum: [
        "pending",
        "processing",
        "waiting",
        "open_for_storing",
        "storing_claimed",
        "storing_in_transit",
        "ready_to_service",
        "in_service",
        "completed",
        "cancelled",
      ],
      default: "pending",
      index: true,
    },
    managerId: { type: String, default: null },
    discordChannelId: { type: String, required: false, default: null },
    components: {
      engine: { type: Boolean, default: false },
      tires: { type: Boolean, default: false },
      transmission: { type: Boolean, default: false },
      brakes: { type: Boolean, default: false },
    },
    replaceComponents: {
      engine: { type: Boolean, default: false },
      tires: { type: Boolean, default: false },
      transmission: { type: Boolean, default: false },
      brakes: { type: Boolean, default: false },
    },
    basePrice: { type: Number, required: true },
    adminFee: { type: Number, required: true, default: 500 },
    voucherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "UserVoucher",
      default: null,
    },
    voucherDiscount: { type: Number, default: 0 },
    totalPrice: { type: Number, required: true },
    serviceDuration: { type: Number, required: true }, // in days
    slotNumber: { type: String, default: null },
    maintenanceStartAt: { type: Date, default: null },
    maintenanceEndAt: { type: Date, default: null },

    storing: {
      spkNumber: { type: String, default: null },
      hubId: { type: String, default: null },
      hubLabel: { type: String, default: null },
      hubCityName: { type: String, default: null },
      hubCityInGameId: { type: String, default: null },
      fleetCityName: { type: String, default: null },
      fleetCityInGameId: { type: String, default: null },
      fleetCountry: { type: String, default: null },
      fleetDlc: { type: String, default: null },

      dispatchFromCity: { type: String, default: null },
      dispatchFromInGameId: { type: String, default: null },
      dispatchFromCountry: { type: String, default: null },
      dispatchFromDlc: { type: String, default: null },
      dispatchToCity: { type: String, default: null },
      dispatchToInGameId: { type: String, default: null },
      dispatchToCountry: { type: String, default: null },
      dispatchToDlc: { type: String, default: null },

      estimatedDistanceKm: { type: Number, default: 0 },
      distanceSource: { type: String, default: null },
      actualDistanceKm: { type: Number, default: null },
      estimatedEtaMinutes: { type: Number, default: 0 },
      estimatedArrivalAt: { type: Date, default: null },

      billingModeSnapshot: {
        type: String,
        enum: ["driver_pays", "company_subsidized", "split", null],
        default: null,
      },
      driverSharePercentSnapshot: { type: Number, default: 100 },
      storingTotalFee: { type: Number, default: 0 },
      driverStoringFee: { type: Number, default: 0 },
      companySubsidyFee: { type: Number, default: 0 },
      storingVoucherId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "UserVoucher",
        default: null,
      },
      storingVoucherDiscount: { type: Number, default: 0 },
      crewPayoutAmount: { type: Number, default: 0 },

      // Self-storing snapshot (when allowed by Head of Storing)
      isSelfStoring: { type: Boolean, default: false },
      selfStoringPayoutPercent: { type: Number, default: 100 },
      selfStoringPolicyNote: { type: String, default: null },
      effectiveCrewPayout: { type: Number, default: 0 },

      // Active crew & verification
      claimedByDiscordId: { type: String, default: null },
      claimedByName: { type: String, default: null },
      claimedByRole: { type: String, default: null },
      firstClaimedAt: { type: Date, default: null },
      claimedAt: { type: Date, default: null },

      truckyJobId: { type: String, default: null },
      replacedJobIds: { type: [String], default: [] },
      jobVerifiedAt: { type: Date, default: null },
      jobStartedAt: { type: Date, default: null },
      jobCompletedAt: { type: Date, default: null },
      arrivedAt: { type: Date, default: null },
      paidAt: { type: Date, default: null },
      serviceStartedByDiscordId: { type: String, default: null },
      serviceStartedByName: { type: String, default: null },

      // Force majeure manual verification by Head/Manager
      forceCompletedByDiscordId: { type: String, default: null },
      forceCompletedByName: { type: String, default: null },
      forceCompletedReason: { type: String, default: null },

      // SLA & real-time operational metrics
      slaRemindedAt: { type: Date, default: null },
      timeToFirstClaimMinutes: { type: Number, default: null },
      timeToFinalClaimMinutes: { type: Number, default: null },
      prepTimeMinutes: { type: Number, default: null },
      realDrivingSeconds: { type: Number, default: null },
      elapsedDeliveryMinutes: { type: Number, default: null },
      handoverWaitMinutes: { type: Number, default: null },
      totalOrderToArrivalMinutes: { type: Number, default: null },

      assignmentHistory: { type: [storingAssignmentEntrySchema], default: [] },
      progressNotes: { type: [storingProgressNoteSchema], default: [] },
      driverRating: {
        score: { type: Number, min: 1, max: 5, default: null },
        comment: { type: String, default: null },
        ratedAt: { type: Date, default: null },
      },
      historyLog: { type: [storingHistoryLogSchema], default: [] },
    },
  },
  { timestamps: true }
);

// Anti-reuse: 1 Trucky Job ID may only be linked to 1 Storing order
fleetMaintenanceOrderSchema.index(
  { "storing.truckyJobId": 1 },
  {
    unique: true,
    partialFilterExpression: { "storing.truckyJobId": { $type: "string" } },
  }
);

// Anti-multi-claim: 1 crew member may hold at most 1 active Storing delivery at a time
fleetMaintenanceOrderSchema.index(
  { "storing.claimedByDiscordId": 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ["storing_claimed", "storing_in_transit"] },
      "storing.claimedByDiscordId": { $type: "string" },
    },
  }
);

fleetMaintenanceOrderSchema.index({ status: 1, gameId: 1, createdAt: 1 });
fleetMaintenanceOrderSchema.index({
  "storing.claimedByDiscordId": 1,
  status: 1,
  createdAt: -1,
});

if (process.env.NODE_ENV !== "production") {
  delete mongoose.models.FleetMaintenanceOrder;
}

export default mongoose.models.FleetMaintenanceOrder ||
  mongoose.model("FleetMaintenanceOrder", fleetMaintenanceOrderSchema);
