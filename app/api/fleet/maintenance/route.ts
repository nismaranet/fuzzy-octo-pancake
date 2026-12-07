import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import clientPromise from "@/lib/mongodb";
import FleetMaintenanceOrder from "@/lib/models/FleetMaintenanceOrder";
import Fleet from "@/lib/models/Fleet";
import Garage from "@/lib/models/Garage";
import "@/lib/models/FleetStore";
import "@/lib/models/User";
import "@/lib/models/FleetBrand";
import "@/lib/models/UserVoucher";
import { getCurrencyDataLogic } from "@/lib/currency";
import {
  validateVoucher,
  calculateVoucherDiscount,
  consumeVoucher,
} from "@/lib/voucher";
import Transaction from "@/lib/models/Transaction";
import { revalidatePath } from "next/cache";
import crypto from "crypto";
import { checkRateLimit } from "@/lib/rateLimit";
import { jsonNoCache } from "@/lib/antiCache";
import {
  evaluateFleetMaintenance,
  validateAndPriceMaintenanceSelection,
  FLEET_ADMIN_FEE,
} from "@/lib/fleetMaintenance";
import {
  normalizeGameIdDigit,
  resolveStoringQuote,
} from "@/lib/storingDistance";
import {
  buildStoringRoleMentions,
  createStoringTicketChannel,
  postStoringDiscordMessage,
} from "@/lib/storingDiscord";
import dbConnect from "@/lib/mongoose";
import { getWebConfig } from "@/lib/webConfig";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
const GUILD_ID = process.env.DISCORD_GUILD_ID || process.env.GUILD_ID || "863959415702028318";

const ACTIVE_ORDER_STATUSES = [
  "pending",
  "processing",
  "waiting",
  "open_for_storing",
  "storing_claimed",
  "storing_in_transit",
  "ready_to_service",
  "in_service",
];

function generateSpkNumber(serviceMode: "storing_parts" | "storing_towing"): string {
  const prefix = serviceMode === "storing_towing" ? "TOW" : "STR";
  const wib = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const ymd = `${wib.getUTCFullYear()}${String(wib.getUTCMonth() + 1).padStart(2, "0")}${String(
    wib.getUTCDate()
  ).padStart(2, "0")}`;
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `${prefix}-${ymd}-${rand}`;
}

export async function POST(request: Request) {
  let ncDeducted = false;
  let deductedAmount = 0;
  let deductedDiscordId: string | null = null;
  let fleetLockedId: any = null;
  let fleetPrevStatus: string | null = null;

  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    if (!checkRateLimit(session.user.discordId, "fleet-maintenance-create", 3000)) {
      return jsonNoCache(
        { error: "Terlalu banyak permintaan. Mohon tunggu beberapa detik." },
        { status: 429 }
      );
    }

    const body = await request.json();
    const { fleetId, voucherId, storingVoucherId, selections } = body;

    if (!fleetId) {
      return jsonNoCache({ error: "fleetId is required" }, { status: 400 });
    }

    await dbConnect();

    const client = await clientPromise;
    const db = client.db();
    const user = await db
      .collection("users")
      .findOne({ discordId: session.user.discordId });
    if (!user) {
      return jsonNoCache({ error: "User not found" }, { status: 404 });
    }

    const fleet = await Fleet.findById(fleetId).populate("model");
    if (!fleet) {
      return jsonNoCache({ error: "Fleet not found" }, { status: 404 });
    }

    // Verify ownership
    if (String(fleet.owner || fleet.driver) !== String(user._id)) {
      return jsonNoCache(
        { error: "Anda bukan pemilik/driver kendaraan ini" },
        { status: 403 }
      );
    }

    // Check garage status & fetch mechanics in one query
    const userGarage = await Garage.findOne({ discordId: session.user.discordId });
    if (userGarage?.status === "suspended") {
      return jsonNoCache(
        {
          error:
            "Akses ditolak! Garasi Anda sedang dibekukan (disita) karena tunggakan biaya operasional. Selesaikan tunggakan terlebih dahulu.",
        },
        { status: 403 }
      );
    }

    // Prevent spam: check active classic OR storing order
    const existingOrder = await FleetMaintenanceOrder.findOne({
      fleetId: fleet._id,
      status: { $in: ACTIVE_ORDER_STATUSES },
    });

    if (existingOrder) {
      return jsonNoCache(
        { error: "Kendaraan ini sudah dalam proses servis atau menunggu." },
        { status: 400 }
      );
    }

    // Server-side evaluation & strict validation
    const evaluation = evaluateFleetMaintenance(fleet, userGarage?.mechanics || null);
    if (!evaluation.hasAnyEligible) {
      return jsonNoCache(
        { error: "Kendaraan masih prima dan belum memenuhi batas minimum servis (50%)." },
        { status: 400 }
      );
    }

    const priced = validateAndPriceMaintenanceSelection(evaluation, selections);
    if (!priced.valid) {
      return jsonNoCache(
        { error: priced.error || "Pilihan komponen servis tidak valid." },
        { status: 400 }
      );
    }

    const isReplace = priced.orderType === "replace";
    const totalComponentCost = priced.totalComponentCost;
    const serviceDuration = priced.serviceDuration;
    const gameId = normalizeGameIdDigit(fleet.model?.game_id ?? fleet.game_id);

    // Voucher handling (applies to component costs only)
    let appliedVoucher: any = null;
    let voucherDiscount = 0;

    if (voucherId) {
      const vRes = await validateVoucher(
        voucherId,
        session.user.discordId,
        "FLEET_MAINTENANCE",
        totalComponentCost
      );

      if (!vRes.valid) {
        return jsonNoCache({ error: vRes.error }, { status: 400 });
      }

      appliedVoucher = vRes.voucher;
      voucherDiscount = calculateVoucherDiscount(totalComponentCost, appliedVoucher);
    }

    const finalComponentCost = Math.max(0, totalComponentCost - voucherDiscount);

    // Resolve Dual-Mode Storing Quote
    const webConfig = await getWebConfig();
    const quote = await resolveStoringQuote(db, fleet, priced.orderType, webConfig);

    const partsSummary = priced.items.map((item) => {
      const actionLabel = item.action === "replace" ? "Ganti Baru" : "Servis Rutin";
      const earlyTag = item.isEarly ? " • Lebih Awal" : "";
      return `• **${item.label}** (${actionLabel}${earlyTag}) — ${item.cost.toLocaleString("id-ID")} NC`;
    });

    const hasBothActions =
      priced.items.some((i) => i.action === "replace") &&
      priced.items.some((i) => i.action === "maintenance");

    const isStoringDispatchMode =
      quote.storingEnabled &&
      (quote.serviceMode === "storing_parts" || quote.serviceMode === "storing_towing");

    // =========================================================================
    // BRANCH A: CLASSIC MODE (Storing disabled for this game) OR DROP-IN 0 KM
    // =========================================================================
    if (!isStoringDispatchMode) {
      const adminFee = FLEET_ADMIN_FEE;
      const totalPrice = finalComponentCost + adminFee;

      const currencyData = await getCurrencyDataLogic();
      if (currencyData.balance < totalPrice) {
        return jsonNoCache(
          { error: "Saldo NC tidak mencukupi untuk servis ini" },
          { status: 400 }
        );
      }

      const channelName = `🔧│Service-${fleet.fleet_number.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()}`;
      const CATEGORY_ID = webConfig.discordChannels.serviceFleetCategoryId;
      const MANAGER_ROLE_ID = webConfig.discordRoles.managerRoleId;

      const createChannelRes = await fetch(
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
            parent_id: CATEGORY_ID,
            permission_overwrites: [
              { id: GUILD_ID, type: 0, deny: "1024" },
              { id: user.discordId, type: 1, allow: "68608" },
              { id: MANAGER_ROLE_ID, type: 0, allow: "68608" },
            ],
          }),
        }
      );

      if (!createChannelRes.ok) {
        const err = await createChannelRes.text();
        console.error("Discord API Error (Create Channel):", err);
        return jsonNoCache(
          { error: "Gagal membuat tiket Discord" },
          { status: 500 }
        );
      }

      const channelData = await createChannelRes.json();
      const discordChannelId = channelData.id;

      const isDropIn = quote.serviceMode === "drop_in";
      const requestHeading = isDropIn
        ? hasBothActions
          ? "🔧🔄 Drop-in Bengkel Kantor: Servis & Penggantian Komponen"
          : isReplace
            ? "🔄 Drop-in Bengkel Kantor: Penggantian Komponen"
            : "🔧 Drop-in Bengkel Kantor: Servis Kendaraan"
        : hasBothActions
          ? "🔧🔄 Permintaan Servis & Penggantian Komponen"
          : isReplace
            ? "🔄 Permintaan Penggantian Komponen"
            : "🔧 Permintaan Servis Kendaraan";

      await fetch(
        `https://discord.com/api/v10/channels/${discordChannelId}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bot ${DISCORD_BOT_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            content: `<@${user.discordId}> permintaan ${hasBothActions ? "servis & penggantian komponen" : isReplace ? "penggantian komponen" : "servis"} kendaraan Anda${isDropIn ? ` (Drop-in di ${quote.selectedHub?.label || quote.fleetLocation.cityName})` : ""} sedang diproses. Mohon tunggu <@&${MANAGER_ROLE_ID}> untuk mengonfirmasi.`,
            embeds: [
              {
                title: requestHeading,
                color: isReplace ? 0xef4444 : 0xf59e0b,
                fields: [
                  {
                    name: "Kendaraan",
                    value: `${fleet.model?.name || fleet.fleet_name} (${fleet.fleet_number})`,
                    inline: false,
                  },
                  ...(isDropIn
                    ? [
                        {
                          name: "Lokasi Bengkel",
                          value: `${quote.selectedHub?.label || quote.fleetLocation.cityName} (0 km • Drop-in Kantor)`,
                          inline: false,
                        },
                      ]
                    : []),
                  {
                    name: "Rincian Komponen",
                    value: partsSummary.join("\n"),
                    inline: false,
                  },
                  {
                    name: "Durasi Estimasi",
                    value: `${serviceDuration} Hari`,
                    inline: true,
                  },
                  {
                    name: "Biaya Komponen",
                    value: `${totalComponentCost.toLocaleString("id-ID")} NC`,
                    inline: true,
                  },
                  ...(voucherDiscount > 0 && appliedVoucher
                    ? [
                        {
                          name: "🎟️ Diskon Voucher",
                          value: `-${voucherDiscount.toLocaleString("id-ID")} NC (${appliedVoucher.title})`,
                          inline: false,
                        },
                      ]
                    : []),
                  {
                    name: "Biaya Admin",
                    value: `${adminFee.toLocaleString("id-ID")} NC`,
                    inline: true,
                  },
                  {
                    name: "Total Bayar",
                    value: `**${totalPrice.toLocaleString("id-ID")} NC**`,
                    inline: true,
                  },
                ],
              },
            ],
          }),
        }
      );

      const newOrder = await FleetMaintenanceOrder.create({
        userRef: user._id,
        discordId: user.discordId,
        fleetId: fleet._id,
        gameId,
        serviceMode: isDropIn ? "drop_in" : "legacy",
        type: priced.orderType,
        status: "pending",
        managerId: null,
        discordChannelId,
        components: priced.components,
        replaceComponents: priced.replaceComponents,
        basePrice: totalComponentCost,
        adminFee,
        voucherId: appliedVoucher?._id || null,
        voucherDiscount,
        totalPrice,
        serviceDuration,
      });

      if (appliedVoucher) {
        await consumeVoucher(appliedVoucher._id, newOrder._id, user.discordId);
      }

      await Transaction.create({
        trxId: `TRX-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
        discordId: user.discordId,
        userId: user._id,
        title: hasBothActions
          ? "Servis & Penggantian Komponen Fleet"
          : isReplace
            ? "Penggantian Komponen Fleet"
            : "Servis Rutin Fleet",
        category: "maintenance",
        amount: totalPrice,
        currency: "NC",
        status: "pending",
        metadata: {
          orderId: newOrder._id,
          fleetId: fleet._id,
          serviceMode: isDropIn ? "drop_in" : "legacy",
          voucherId: appliedVoucher?._id || null,
          voucherDiscount,
        },
      });

      try {
        revalidatePath("/dashboard/garage/fleet");
        revalidatePath(`/dashboard/garage/fleet/${fleet.id}`);
        revalidatePath("/dashboard/manage/fleet/service");
        revalidatePath("/dashboard/transactions");
      } catch (e) {
        console.error("Failed to revalidate maintenance paths", e);
      }

      return jsonNoCache({ success: true, order: newOrder, mode: isDropIn ? "drop_in" : "legacy" });
    }

    // =========================================================================
    // BRANCH B: STORING UNIT MODE (storing_parts / storing_towing)
    // =========================================================================
    const serviceMode = quote.serviceMode as "storing_parts" | "storing_towing";

    // Slot 2 Voucher: STORING_DELIVERY (memotong ongkir driver saja; upah kru TETAP 100% UTUH dan potongan ditanggung perusahaan)
    let appliedStoringVoucher: any = null;
    let storingVoucherDiscount = 0;
    if (storingVoucherId) {
      if (quote.driverStoringFee <= 0) {
        return jsonNoCache(
          {
            error:
              "Ongkir Storing saat ini sudah 0 NC (disubsidi penuh oleh perusahaan), sehingga voucher ongkir tidak perlu digunakan.",
          },
          { status: 400 }
        );
      }
      if (voucherId && String(storingVoucherId) === String(voucherId)) {
        return jsonNoCache(
          { error: "Voucher servis dan voucher ongkir tidak boleh sama." },
          { status: 400 }
        );
      }
      const svRes = await validateVoucher(
        storingVoucherId,
        session.user.discordId,
        "STORING_DELIVERY",
        quote.driverStoringFee
      );
      if (!svRes.valid) {
        return jsonNoCache({ error: svRes.error }, { status: 400 });
      }
      appliedStoringVoucher = svRes.voucher;
      storingVoucherDiscount = calculateVoucherDiscount(
        quote.driverStoringFee,
        appliedStoringVoucher
      );
    }

    const finalDriverStoringFee = Math.max(
      0,
      quote.driverStoringFee - storingVoucherDiscount
    );
    // Potongan voucher ongkir sepenuhnya dibebankan ke perusahaan; upah kru 100% utuh!
    const finalCompanySubsidyFee = quote.companySubsidyFee + storingVoucherDiscount;
    const totalPrice = finalComponentCost + finalDriverStoringFee;
    const spkNumber = generateSpkNumber(serviceMode);
    const now = new Date();

    // 1. Atomic NC Deduction (Escrow)
    if (totalPrice > 0) {
      const deductRes = await db.collection("currencies").updateOne(
        {
          userId: user.discordId,
          guildId: GUILD_ID,
          totalNC: { $gte: totalPrice },
        },
        { $inc: { totalNC: -totalPrice } }
      );

      if (deductRes.modifiedCount === 0) {
        return jsonNoCache(
          { error: "Saldo NC tidak mencukupi untuk pesanan servis & Storing ini." },
          { status: 400 }
        );
      }
      ncDeducted = true;
      deductedAmount = totalPrice;
      deductedDiscordId = user.discordId;
    }

    // 2. Atomic Fleet Lock (prevent driver moving the truck while waiting for Storing)
    fleetPrevStatus = fleet.status;
    const lockedFleet = await Fleet.findOneAndUpdate(
      {
        _id: fleet._id,
        status: { $in: ["active", "need_maintenance"] },
      },
      { $set: { status: "onservice" } },
      { returnDocument: "after" }
    );

    if (!lockedFleet) {
      throw new Error("Status armada berubah atau sedang dalam proses servis lain.");
    }
    fleetLockedId = fleet._id;

    // 3. Create Dedicated Storing Discord Ticket Channel (best-effort, non-fatal if Discord unavailable)
    const discordChannelId = await createStoringTicketChannel({
      fleetNumber: fleet.fleet_number,
      serviceMode,
      driverDiscordId: user.discordId,
      webConfig,
    });

    // 4. Create Order in MongoDB
    const newOrder = await FleetMaintenanceOrder.create({
      userRef: user._id,
      discordId: user.discordId,
      fleetId: fleet._id,
      gameId,
      serviceMode,
      type: priced.orderType,
      status: "open_for_storing",
      managerId: null,
      discordChannelId,
      components: priced.components,
      replaceComponents: priced.replaceComponents,
      basePrice: totalComponentCost,
      adminFee: finalDriverStoringFee,
      voucherId: appliedVoucher?._id || null,
      voucherDiscount,
      totalPrice,
      serviceDuration,
      storing: {
        spkNumber,
        hubId: quote.selectedHub?.id || null,
        hubLabel: quote.selectedHub?.label || null,
        hubCityName: quote.selectedHub?.cityName || null,
        hubCityInGameId: quote.selectedHub?.cityInGameId || null,
        fleetCityName: quote.fleetLocation.cityName,
        fleetCityInGameId: quote.fleetLocation.cityInGameId,
        fleetCountry: quote.fleetLocation.country,
        fleetDlc: quote.fleetLocation.dlc,
        dispatchFromCity: quote.dispatchFromCity,
        dispatchFromInGameId: quote.dispatchFromInGameId,
        dispatchFromCountry: quote.dispatchFromCountry,
        dispatchFromDlc: quote.dispatchFromDlc,
        dispatchToCity: quote.dispatchToCity,
        dispatchToInGameId: quote.dispatchToInGameId,
        dispatchToCountry: quote.dispatchToCountry,
        dispatchToDlc: quote.dispatchToDlc,
        estimatedDistanceKm: quote.estimatedDistanceKm,
        distanceSource: quote.distanceSource,
        estimatedEtaMinutes: quote.estimatedEtaMinutes,
        billingModeSnapshot: quote.billingMode,
        driverSharePercentSnapshot: quote.driverSharePercent,
        storingTotalFee: quote.storingTotalFee,
        driverStoringFee: finalDriverStoringFee,
        companySubsidyFee: finalCompanySubsidyFee,
        storingVoucherId: appliedStoringVoucher?._id || null,
        storingVoucherDiscount,
        crewPayoutAmount: quote.crewPayoutAmount,
        effectiveCrewPayout: quote.crewPayoutAmount,
        historyLog: [
          {
            action: "order_created",
            actorDiscordId: user.discordId,
            actorName: user.name || session.user.name || "Driver",
            note: `Order ${spkNumber} dibuat (${serviceMode === "storing_towing" ? "Towing Ganti Part" : "Antar Sparepart"}, rute ${quote.dispatchFromCity} -> ${quote.dispatchToCity}, est. ${quote.estimatedDistanceKm} km)`,
            at: now,
          },
        ],
      },
    });

    // 5. Record CurrencyHistory & Transaction
    if (totalPrice > 0) {
      await db.collection("currencyhistories").insertOne({
        userId: user.discordId,
        guildId: GUILD_ID,
        amount: totalPrice,
        type: "spend",
        reason: `Servis Armada via Storing Unit (${spkNumber})`,
        createdAt: now,
      });
    }

    if (appliedVoucher) {
      await consumeVoucher(appliedVoucher._id, newOrder._id, user.discordId);
    }
    if (appliedStoringVoucher) {
      await consumeVoucher(appliedStoringVoucher._id, newOrder._id, user.discordId);
    }

    await Transaction.create({
      trxId: `TRX-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
      discordId: user.discordId,
      userId: user._id,
      title:
        serviceMode === "storing_towing"
          ? `Towing & Ganti Part Armada (${spkNumber})`
          : `Servis Armada via Storing (${spkNumber})`,
      category: "maintenance",
      amount: totalPrice,
      currency: "NC",
      status: "success",
      metadata: {
        orderId: newOrder._id,
        fleetId: fleet._id,
        spkNumber,
        serviceMode,
        driverStoringFee: finalDriverStoringFee,
        companySubsidyFee: finalCompanySubsidyFee,
        voucherId: appliedVoucher?._id || null,
        voucherDiscount,
        storingVoucherId: appliedStoringVoucher?._id || null,
        storingVoucherDiscount,
      },
    });

    // 6. Post Initial SPK Embed to Storing Ticket Channel & Optional Order Board Channel
    const fleetLabel = `${fleet.fleet_number} - ${fleet.model?.name || fleet.fleet_name}`;
    const roleMentions = buildStoringRoleMentions(webConfig);
    const isTowing = serviceMode === "storing_towing";
    const spkEmbed = {
      title: isTowing
        ? `Surat Perintah Kerja Towing (${spkNumber})`
        : `Surat Perintah Kerja Storing (${spkNumber})`,
      color: isTowing ? 0xef4444 : 0x7c3aed,
      fields: [
        { name: "Armada", value: fleetLabel, inline: true },
        { name: "Pemilik", value: `<@${user.discordId}>`, inline: true },
        {
          name: "Game",
          value: gameId === "2" ? "American Truck Simulator" : "Euro Truck Simulator 2",
          inline: true,
        },
        {
          name: "Rute Dispatch",
          value: `**${quote.dispatchFromCity}** (${quote.dispatchFromDlc || "Base Map"}) -> **${quote.dispatchToCity}** (${quote.dispatchToDlc || "Base Map"})`,
          inline: false,
        },
        {
          name: "Estimasi Jarak",
          value: `${quote.estimatedDistanceKm.toLocaleString("id-ID")} km (±${quote.estimatedEtaMinutes} mnt waktu nyata)`,
          inline: true,
        },
        {
          name: "Upah Kru Storing",
          value: `**${quote.crewPayoutAmount.toLocaleString("id-ID")} NC**`,
          inline: true,
        },
        {
          name: "Rincian Komponen",
          value: partsSummary.join("\n"),
          inline: false,
        },
      ],
      footer: { text: "Nismara Transport • Divisi Storing Unit" },
    };

    if (discordChannelId) {
      await postStoringDiscordMessage(discordChannelId, {
        content: `<@${user.discordId}> pesanan Storing Unit Anda telah dibuat (${spkNumber}). ${roleMentions ? `Memanggil kru Storing: ${roleMentions}` : "Menunggu kru Storing mengambil order di Portal Web."}`,
        embeds: [spkEmbed],
      });
    }

    if (webConfig.discordChannels.storingOrderChannelId) {
      await postStoringDiscordMessage(webConfig.discordChannels.storingOrderChannelId, {
        content: `${roleMentions ? `${roleMentions} ` : ""}Order Storing baru masuk (**${spkNumber}**): **${fleetLabel}** — ${quote.dispatchFromCity} -> ${quote.dispatchToCity} (${quote.estimatedDistanceKm.toLocaleString("id-ID")} km).`,
        embeds: [spkEmbed],
      });
    }

    try {
      revalidatePath("/dashboard/garage/fleet");
      revalidatePath(`/dashboard/garage/fleet/${fleet.id}`);
      revalidatePath("/dashboard/storing");
      revalidatePath("/dashboard/manage/fleet/service");
      revalidatePath("/dashboard/transactions");
    } catch (e) {
      console.error("Failed to revalidate storing order paths", e);
    }

    return jsonNoCache({
      success: true,
      order: newOrder,
      mode: serviceMode,
      spkNumber,
    });
  } catch (error: any) {
    console.error("Fleet Maintenance Order Error:", error);

    // Comprehensive rollback on partial failure
    try {
      const client = await clientPromise;
      const db = client.db();
      if (ncDeducted && deductedAmount > 0 && deductedDiscordId) {
        await db.collection("currencies").updateOne(
          { userId: deductedDiscordId, guildId: GUILD_ID },
          { $inc: { totalNC: deductedAmount } }
        );
      }
      if (fleetLockedId && fleetPrevStatus) {
        await Fleet.updateOne(
          { _id: fleetLockedId },
          { $set: { status: fleetPrevStatus } }
        );
      }
    } catch (rbErr) {
      console.error("[Fleet Maintenance Rollback] Failed:", rbErr);
    }

    return jsonNoCache(
      { error: error?.message || "Terjadi kesalahan internal" },
      { status: 500 }
    );
  }
}
