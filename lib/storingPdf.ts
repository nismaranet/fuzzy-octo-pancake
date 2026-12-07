import PDFDocument from "pdfkit";
import { FLEET_PART_KEYS, FLEET_PART_LABELS } from "@/lib/fleetMaintenance";

const COLORS = {
  primary: "#56365C", // Lilac Shadow (Nismara brand)
  accent: "#795F80", // Faded Purple
  dark: "#18181B",
  muted: "#52525B",
  lightBg: "#F4F4F5",
  border: "#E4E4E7",
  success: "#15803D",
  warning: "#B45309",
  danger: "#B91C1C",
};

function fmtNC(val: number | null | undefined): string {
  const n = Number(val || 0);
  return `${n.toLocaleString("id-ID", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} NC`;
}

function fmtInt(val: number | null | undefined): string {
  return Math.round(Number(val || 0)).toLocaleString("id-ID");
}

function fmtDateWIB(d?: Date | string | null): string {
  if (!d) return "-";
  const dt = new Date(d);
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

function fmtMinutes(min?: number | null): string {
  if (min === null || min === undefined || !Number.isFinite(Number(min))) return "-";
  const total = Math.max(0, Math.round(Number(min)));
  if (total < 60) return `${total} menit`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m > 0 ? `${h} jam ${m} menit` : `${h} jam`;
}

function fmtSeconds(sec?: number | null): string {
  if (sec === null || sec === undefined || !Number.isFinite(Number(sec))) return "-";
  return fmtMinutes(Math.round(Number(sec) / 60));
}

function safeText(v: unknown, fallback = "-"): string {
  if (v === null || v === undefined) return fallback;
  const s = String(v).trim();
  // Strip emoji/surrogate pairs that Helvetica cannot render cleanly
  const cleaned = s.replace(/[\u{10000}-\u{10FFFF}]/gu, "").trim();
  return cleaned || fallback;
}

const STATUS_LABELS: Record<string, string> = {
  open_for_storing: "MENUNGGU KRU STORING",
  storing_claimed: "DIAMBIL KRU STORING",
  storing_in_transit: "DALAM PERJALANAN",
  ready_to_service: "TIBA - SIAP SERVIS",
  in_service: "SEDANG DISERVIS",
  completed: "SELESAI",
  cancelled: "DIBATALKAN",
  pending: "MENUNGGU KONFIRMASI",
  waiting: "ANTRIAN BENGKEL",
};

const BILLING_MODE_LABELS: Record<string, string> = {
  driver_pays: "Ditanggung Driver",
  company_subsidized: "Disubsidi Perusahaan",
  split: "Bagi Biaya (Split)",
};

export interface StoringOrderPdfInput {
  order: any;
  fleet: any;
  driver: any;
  crew?: any;
  startedByName?: string | null;
}

/**
 * Generates an official A4 corporate PDF for a Storing Unit order (SPK & BAST).
 */
export async function generateStoringOrderPdf(
  input: StoringOrderPdfInput
): Promise<Buffer> {
  const { order, fleet, driver, crew, startedByName } = input;
  const st = order?.storing || {};

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 40,
      info: {
        Title: `SPK Storing Unit ${st.spkNumber || order._id}`,
        Author: "Nismara Transport - Divisi Storing Unit",
      },
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const pageW = doc.page.width - 80;
    const isTowing = order.serviceMode === "storing_towing";
    const serviceLabel = isTowing
      ? "TOWING GANTI PART KE HUB"
      : order.serviceMode === "storing_parts"
        ? "ANTAR SPAREPART SERVIS RUTIN"
        : "SERVIS BENGKEL KANTOR";
    const statusText = STATUS_LABELS[order.status] || String(order.status || "").toUpperCase();

    // Header Banner
    doc.rect(40, 36, pageW, 64).fill(COLORS.primary);
    doc
      .fillColor("#FFFFFF")
      .font("Helvetica-Bold")
      .fontSize(15)
      .text("NISMARA TRANSPORT", 54, 48);
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor("#E9D5FF")
      .text("SURAT PERINTAH KERJA & BERITA ACARA DIVISI STORING UNIT", 54, 67);
    doc
      .font("Helvetica")
      .fontSize(8)
      .text(`Dicetak: ${fmtDateWIB(new Date())}`, 54, 81);

    // Right SPK box in banner
    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor("#FFFFFF")
      .text(safeText(st.spkNumber || `ORD-${String(order._id).slice(-6).toUpperCase()}`), 340, 48, {
        width: pageW - 314,
        align: "right",
      });
    doc
      .font("Helvetica-Bold")
      .fontSize(8.5)
      .fillColor("#FDE68A")
      .text(statusText, 340, 65, { width: pageW - 314, align: "right" });
    doc
      .font("Helvetica")
      .fontSize(8)
      .fillColor("#E9D5FF")
      .text(serviceLabel, 340, 79, { width: pageW - 314, align: "right" });

    let y = 114;

    // Two-column Info Grid: Armada & Pengiriman
    const colW = (pageW - 14) / 2;

    const drawBox = (
      x: number,
      topY: number,
      w: number,
      title: string,
      rows: [string, string][]
    ) => {
      const boxH = 22 + rows.length * 14 + 8;
      doc
        .roundedRect(x, topY, w, boxH, 4)
        .lineWidth(0.75)
        .strokeColor(COLORS.border)
        .fillAndStroke("#FFFFFF", COLORS.border);
      doc.rect(x, topY, w, 19).fill(COLORS.lightBg);
      doc
        .fillColor(COLORS.primary)
        .font("Helvetica-Bold")
        .fontSize(8.5)
        .text(title, x + 8, topY + 6);

      let ry = topY + 25;
      for (const [k, v] of rows) {
        doc
          .fillColor(COLORS.muted)
          .font("Helvetica")
          .fontSize(7.8)
          .text(k, x + 8, ry, { width: 88 });
        doc
          .fillColor(COLORS.dark)
          .font("Helvetica-Bold")
          .fontSize(7.8)
          .text(safeText(v), x + 98, ry, { width: w - 106, ellipsis: true });
        ry += 14;
      }
      return topY + boxH;
    };

    const gameLabel =
      String(order.gameId || fleet?.game_id) === "2"
        ? "American Truck Simulator"
        : "Euro Truck Simulator 2";
    const fleetTitle = fleet?.model?.name || fleet?.modelInfo?.name || fleet?.fleet_name || "-";
    const locMeta = [st.fleetCityName, st.fleetCountry, st.fleetDlc]
      .filter(Boolean)
      .join(" / ");

    const leftBottom = drawBox(40, y, colW, "INFORMASI ARMADA & PEMILIK", [
      ["Nomor Unit", safeText(fleet?.fleet_number)],
      ["Merk / Model", safeText(fleetTitle)],
      ["Game", gameLabel],
      ["Odometer", `${fmtInt(fleet?.odometer)} km`],
      ["Pemilik / Driver", `${safeText(driver?.name)} (${safeText(driver?.truckyId)})`],
      ["Lokasi Armada", locMeta || "-"],
    ]);

    const routeText =
      st.dispatchFromCity && st.dispatchToCity
        ? `${st.dispatchFromCity} -> ${st.dispatchToCity}`
        : "-";
    const distText = st.actualDistanceKm
      ? `${fmtInt(st.actualDistanceKm)} km (Est. ${fmtInt(st.estimatedDistanceKm)} km)`
      : `${fmtInt(st.estimatedDistanceKm)} km (Estimasi)`;
    const crewNameDisplay = st.claimedByName || crew?.name || "Belum Diambil";
    const crewRoleTag = st.claimedByRole ? ` (${String(st.claimedByRole).toUpperCase()})` : "";
    const jobIdText = st.truckyJobId
      ? `#${st.truckyJobId}${st.forceCompletedBy ? " [Force Complete]" : ""}`
      : "Belum Diinput";

    const rightBottom = drawBox(40 + colW + 14, y, colW, "DETAIL PENUGASAN STORING", [
      ["Hub Penanganan", safeText(st.hubLabel || st.hubCityName)],
      ["Rute Dispatch", routeText],
      ["Jarak Tempuh", distText],
      ["Trucky Job ID", jobIdText],
      ["Kru Bertugas", `${safeText(crewNameDisplay)}${crewRoleTag}`],
      [
        "Status Khusus",
        st.isSelfStoring
          ? `Self-Storing (${st.selfStoringPayoutPercent ?? 0}% upah)`
          : startedByName
            ? `Servis dimulai: ${safeText(startedByName)}`
            : "Standar Divisi Storing",
      ],
    ]);

    y = Math.max(leftBottom, rightBottom) + 12;

    // Component & Financial Table
    doc
      .fillColor(COLORS.primary)
      .font("Helvetica-Bold")
      .fontSize(9.5)
      .text("RINCIAN PEKERJAAN & KEUANGAN", 40, y);
    y += 14;

    const selectedParts = FLEET_PART_KEYS.filter((k) => order.components?.[k]);
    doc.rect(40, y, pageW, 18).fill(COLORS.primary);
    doc
      .fillColor("#FFFFFF")
      .font("Helvetica-Bold")
      .fontSize(8)
      .text("Komponen", 48, y + 5, { width: 150 })
      .text("Jenis Tindakan", 205, y + 5, { width: 160 })
      .text("Durasi Total", 370, y + 5, { width: 80, align: "right" });
    y += 18;

    if (selectedParts.length === 0) {
      doc
        .rect(40, y, pageW, 18)
        .strokeColor(COLORS.border)
        .stroke();
      doc
        .fillColor(COLORS.muted)
        .font("Helvetica")
        .fontSize(8)
        .text("Tidak ada rincian komponen", 48, y + 5);
      y += 18;
    } else {
      selectedParts.forEach((key, i) => {
        const isRep = Boolean(order.replaceComponents?.[key]) || order.type === "replace";
        const bg = i % 2 === 1 ? COLORS.lightBg : "#FFFFFF";
        doc.rect(40, y, pageW, 17).fillAndStroke(bg, COLORS.border);
        doc
          .fillColor(COLORS.dark)
          .font("Helvetica-Bold")
          .fontSize(8)
          .text(FLEET_PART_LABELS[key], 48, y + 5, { width: 150 });
        doc
          .font("Helvetica")
          .text(isRep ? "Ganti Komponen Baru (Replace)" : "Servis Rutin (Maintenance)", 205, y + 5, {
            width: 170,
          });
        doc.text(
          i === 0 ? `${order.serviceDuration || 0} hari` : "-",
          370,
          y + 5,
          { width: 80, align: "right" }
        );
        y += 17;
      });
    }

    y += 8;

    // Financial summary box
    const finRows: [string, string, boolean?][] = [
      ["Biaya Komponen (Subtotal)", fmtNC(order.basePrice)],
      ["Diskon Voucher", order.voucherDiscount > 0 ? `- ${fmtNC(order.voucherDiscount)}` : fmtNC(0)],
      [
        `Biaya Storing (${BILLING_MODE_LABELS[st.billingModeSnapshot] || "Standar"})`,
        fmtNC(st.storingTotalFee ?? order.adminFee),
      ],
      ...(Number(st.storingVoucherDiscount || 0) > 0
        ? [
            [
              "  - Voucher Ongkir Storing (Ditanggung Perusahaan)",
              `- ${fmtNC(st.storingVoucherDiscount)}`,
            ] as [string, string, boolean?],
          ]
        : []),
      ["  - Dibayar Driver", fmtNC(st.driverStoringFee ?? order.adminFee)],
      ["  - Subsidi Perusahaan (Termasuk Promo Voucher)", fmtNC(st.companySubsidyFee || 0)],
      ["TOTAL TAGIHAN DRIVER", fmtNC(order.totalPrice), true],
      [
        "UPAH DITERIMA KRU STORING",
        fmtNC(st.effectiveCrewPayout ?? st.crewPayoutAmount ?? 0),
        true,
      ],
    ];

    const finH = finRows.length * 14 + 12;
    doc
      .roundedRect(40, y, pageW, finH, 4)
      .fillAndStroke("#FAFAFA", COLORS.border);
    let fy = y + 6;
    for (const [label, val, bold] of finRows) {
      doc
        .fillColor(bold ? COLORS.primary : COLORS.muted)
        .font(bold ? "Helvetica-Bold" : "Helvetica")
        .fontSize(8)
        .text(label, 50, fy, { width: 280 });
      doc
        .fillColor(bold ? COLORS.dark : COLORS.dark)
        .font(bold ? "Helvetica-Bold" : "Helvetica")
        .fontSize(8)
        .text(val, 330, fy, { width: pageW - 300, align: "right" });
      fy += 14;
    }
    y += finH + 12;

    // Timeline & SLA Section
    doc
      .fillColor(COLORS.primary)
      .font("Helvetica-Bold")
      .fontSize(9.5)
      .text("TIMELINE OPERASIONAL & METRIK SLA", 40, y);
    y += 14;

    const timelineRows: [string, string, string][] = [
      ["Order Dibuat", fmtDateWIB(order.createdAt), "-"],
      [
        "Diambil Kru (Respon Pertama)",
        fmtDateWIB(st.firstClaimedAt || st.claimedAt),
        `Respon: ${fmtMinutes(st.timeToFirstClaimMinutes)}`,
      ],
      [
        "Dispatch Trucky Dimulai",
        fmtDateWIB(st.jobStartedAt || st.jobVerifiedAt),
        `Persiapan: ${fmtMinutes(st.prepTimeMinutes)}`,
      ],
      [
        "Kru Tiba di Tujuan",
        fmtDateWIB(st.arrivedAt),
        `Kirim: ${fmtMinutes(st.elapsedDeliveryMinutes)} (Setir: ${fmtSeconds(st.realDrivingSeconds)})`,
      ],
      [
        "Servis Dimulai",
        fmtDateWIB(order.maintenanceStartAt),
        `Handover: ${fmtMinutes(st.handoverWaitMinutes)}`,
      ],
      [
        "Estimasi / Selesai Servis",
        fmtDateWIB(order.maintenanceEndAt),
        `Total ke Tiba: ${fmtMinutes(st.totalOrderToArrivalMinutes)}`,
      ],
    ];

    doc.rect(40, y, pageW, 17).fill(COLORS.lightBg);
    doc
      .fillColor(COLORS.dark)
      .font("Helvetica-Bold")
      .fontSize(7.8)
      .text("Tahapan", 48, y + 5, { width: 155 })
      .text("Waktu (WIB)", 205, y + 5, { width: 145 })
      .text("Metrik Durasi", 355, y + 5, { width: pageW - 325 });
    y += 17;

    for (const [stage, timeStr, metric] of timelineRows) {
      doc.rect(40, y, pageW, 15).strokeColor(COLORS.border).stroke();
      doc
        .fillColor(COLORS.dark)
        .font("Helvetica-Bold")
        .fontSize(7.5)
        .text(stage, 48, y + 4, { width: 155 });
      doc
        .fillColor(COLORS.muted)
        .font("Helvetica")
        .fontSize(7.5)
        .text(timeStr, 205, y + 4, { width: 145 })
        .text(metric, 355, y + 4, { width: pageW - 325 });
      y += 15;
    }

    y += 10;

    // RP Notes & Driver Rating
    const notes: any[] = Array.isArray(st.progressNotes) ? st.progressNotes.slice(-5) : [];
    if (notes.length > 0 && y < 680) {
      doc
        .fillColor(COLORS.primary)
        .font("Helvetica-Bold")
        .fontSize(9)
        .text("CATATAN PERJALANAN ROLEPLAY (TERAKHIR)", 40, y);
      y += 13;
      for (const n of notes) {
        if (y > 715) break;
        const cityPart = n.currentCity ? `[${safeText(n.currentCity)}] ` : "";
        doc
          .fillColor(COLORS.muted)
          .font("Helvetica")
          .fontSize(7.5)
          .text(
            `${fmtDateWIB(n.at)} - ${safeText(n.authorName)}: ${cityPart}${safeText(n.message)}`,
            46,
            y,
            { width: pageW - 12 }
          );
        y += 12;
      }
      y += 6;
    }

    if (st.driverRating?.score && y < 735) {
      doc
        .fillColor(COLORS.primary)
        .font("Helvetica-Bold")
        .fontSize(8.5)
        .text(
          `PENILAIAN DRIVER: ${st.driverRating.score}/5 Bintang${st.driverRating.comment ? ` — "${safeText(st.driverRating.comment)}"` : ""}`,
          40,
          y,
          { width: pageW }
        );
      y += 16;
    }

    // Footer Signature Block
    const footerY = Math.max(y + 10, 745);
    doc
      .moveTo(40, footerY)
      .lineTo(40 + pageW, footerY)
      .strokeColor(COLORS.border)
      .stroke();

    const sigW = pageW / 3;
    const labels = ["Pemilik Armada", "Kru Storing Bertugas", "Pengesahan Divisi Storing"];
    const names = [
      safeText(driver?.name),
      safeText(crewNameDisplay),
      "Divisi Storing Unit Nismara",
    ];
    labels.forEach((lbl, idx) => {
      const sx = 40 + idx * sigW;
      doc
        .fillColor(COLORS.muted)
        .font("Helvetica")
        .fontSize(7.5)
        .text(lbl, sx, footerY + 8, { width: sigW, align: "center" });
      doc
        .fillColor(COLORS.dark)
        .font("Helvetica-Bold")
        .fontSize(8)
        .text(names[idx], sx, footerY + 26, { width: sigW, align: "center" });
    });

    doc
      .fillColor(COLORS.muted)
      .font("Helvetica")
      .fontSize(7)
      .text(
        `Dokumen Resmi Nismara Transport • Verifikasi Order ID: ${String(order._id)}`,
        40,
        footerY + 46,
        { width: pageW, align: "center" }
      );

    doc.end();
  });
}

export interface StoringAnalyticsPdfInput {
  periodLabel: string;
  gameFilterLabel: string;
  typeFilterLabel: string;
  summary: {
    totalOrders: number;
    completedOrders: number;
    activeOrders: number;
    cancelledOrders: number;
    partsOrders: number;
    towingOrders: number;
    slaOnTimeRate: number;
    avgResponseMinutes: number | null;
    avgDeliveryMinutes: number | null;
    totalDistanceKm: number;
    totalComponentCost: number;
    totalDriverStoringFee: number;
    totalCompanySubsidy: number;
    totalCrewPayout: number;
  };
  hubStats: { hubLabel: string; orders: number; avgDistanceKm: number }[];
  topCities: { cityName: string; count: number }[];
  crewReport: {
    name: string;
    role: string;
    completed: number;
    released: number;
    completionRate: number;
    totalKm: number;
    avgResponseMin: number | null;
    avgDeliveryMin: number | null;
    avgRating: number | null;
    totalPayout: number;
    isOnCooldown: boolean;
  }[];
  incidents: { label: string; detail: string; at: string }[];
}

/**
 * Generates an official Monthly Operational Report PDF for Head of Storing & Management.
 */
export async function generateStoringAnalyticsPdf(
  data: StoringAnalyticsPdfInput
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 40,
      info: {
        Title: `Laporan Operasional Divisi Storing Unit - ${data.periodLabel}`,
        Author: "Nismara Transport - Head of Storing",
      },
    });

    const chunks: Buffer[] = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const pageW = doc.page.width - 80;
    const ensureSpace = (needed: number) => {
      if (doc.y + needed > doc.page.height - 50) {
        doc.addPage();
      }
    };

    // Header
    doc.rect(40, 36, pageW, 60).fill(COLORS.primary);
    doc
      .fillColor("#FFFFFF")
      .font("Helvetica-Bold")
      .fontSize(14)
      .text("LAPORAN OPERASIONAL DIVISI STORING UNIT", 54, 48);
    doc
      .font("Helvetica")
      .fontSize(8.5)
      .fillColor("#E9D5FF")
      .text(
        `Nismara Transport  |  Periode: ${safeText(data.periodLabel)}  |  Game: ${safeText(data.gameFilterLabel)}  |  Tipe: ${safeText(data.typeFilterLabel)}`,
        54,
        68
      );
    doc
      .fontSize(7.8)
      .text(`Dicetak pada: ${fmtDateWIB(new Date())}`, 54, 81);

    doc.y = 112;

    // 1. Ringkasan Eksekutif
    doc
      .fillColor(COLORS.primary)
      .font("Helvetica-Bold")
      .fontSize(10.5)
      .text("1. RINGKASAN EKSEKUTIF & SLA", 40, doc.y);
    doc.y += 16;

    const kpiCards: [string, string][] = [
      ["Total Order Storing", `${fmtInt(data.summary.totalOrders)} order`],
      [
        "Selesai / Aktif / Batal",
        `${fmtInt(data.summary.completedOrders)} / ${fmtInt(data.summary.activeOrders)} / ${fmtInt(data.summary.cancelledOrders)}`,
      ],
      [
        "Sparepart vs Towing",
        `${fmtInt(data.summary.partsOrders)} Sparepart • ${fmtInt(data.summary.towingOrders)} Towing`,
      ],
      ["SLA On-Time Rate", `${data.summary.slaOnTimeRate.toFixed(1)}%`],
      ["Rata-rata Waktu Respon", fmtMinutes(data.summary.avgResponseMinutes)],
      ["Rata-rata Durasi Kirim", fmtMinutes(data.summary.avgDeliveryMinutes)],
      ["Total Jarak Tempuh", `${fmtInt(data.summary.totalDistanceKm)} km`],
      ["Total Upah Kru Cair", fmtNC(data.summary.totalCrewPayout)],
    ];

    const cardW = (pageW - 12) / 2;
    for (let i = 0; i < kpiCards.length; i += 2) {
      const rowY = doc.y;
      for (let j = 0; j < 2; j++) {
        const pair = kpiCards[i + j];
        if (!pair) continue;
        const cx = 40 + j * (cardW + 12);
        doc
          .roundedRect(cx, rowY, cardW, 28, 3)
          .fillAndStroke("#FAFAFA", COLORS.border);
        doc
          .fillColor(COLORS.muted)
          .font("Helvetica")
          .fontSize(7.5)
          .text(pair[0], cx + 8, rowY + 5);
        doc
          .fillColor(COLORS.dark)
          .font("Helvetica-Bold")
          .fontSize(9)
          .text(pair[1], cx + 8, rowY + 15);
      }
      doc.y = rowY + 34;
    }

    // 2. Rekap Keuangan
    doc.y += 6;
    doc
      .fillColor(COLORS.primary)
      .font("Helvetica-Bold")
      .fontSize(10.5)
      .text("2. REKAPITULASI KEUANGAN DIVISI", 40, doc.y);
    doc.y += 14;

    const finList: [string, string][] = [
      ["Total Biaya Komponen Servis & Ganti Part", fmtNC(data.summary.totalComponentCost)],
      ["Total Ongkir Storing Dibayar Driver", fmtNC(data.summary.totalDriverStoringFee)],
      ["Total Subsidi Perusahaan Dikeluarkan", fmtNC(data.summary.totalCompanySubsidy)],
      ["Total Upah Dicairkan ke Kru Storing", fmtNC(data.summary.totalCrewPayout)],
    ];
    for (const [k, v] of finList) {
      const ry = doc.y;
      doc.rect(40, ry, pageW, 17).strokeColor(COLORS.border).stroke();
      doc.fillColor(COLORS.dark).font("Helvetica").fontSize(8).text(k, 48, ry + 5);
      doc
        .font("Helvetica-Bold")
        .text(v, 310, ry + 5, { width: pageW - 280, align: "right" });
      doc.y = ry + 17;
    }

    // 3. Beban Hub & Top Kota
    doc.y += 12;
    ensureSpace(120);
    doc
      .fillColor(COLORS.primary)
      .font("Helvetica-Bold")
      .fontSize(10.5)
      .text("3. DISTRIBUSI BEBAN HUB & TOP KOTA TUJUAN", 40, doc.y);
    doc.y += 14;

    const hubLines =
      data.hubStats.length > 0
        ? data.hubStats.map(
            (h) => `• ${safeText(h.hubLabel)}: ${fmtInt(h.orders)} order (rata-rata ${fmtInt(h.avgDistanceKm)} km)`
          )
        : ["• Belum ada data beban Hub pada periode ini."];
    for (const line of hubLines) {
      doc.fillColor(COLORS.dark).font("Helvetica").fontSize(8).text(line, 46, doc.y);
      doc.y += 12;
    }

    if (data.topCities.length > 0) {
      doc.y += 4;
      const topText = data.topCities
        .slice(0, 10)
        .map((c, idx) => `${idx + 1}. ${safeText(c.cityName)} (${c.count})`)
        .join("   ");
      doc
        .fillColor(COLORS.muted)
        .font("Helvetica")
        .fontSize(7.8)
        .text(`Top Kota: ${topText}`, 46, doc.y, { width: pageW - 12 });
      doc.y += 18;
    }

    // 4. Raport Kinerja Kru
    doc.y += 8;
    ensureSpace(90);
    doc
      .fillColor(COLORS.primary)
      .font("Helvetica-Bold")
      .fontSize(10.5)
      .text("4. RAPORT KINERJA KRU DIVISI STORING", 40, doc.y);
    doc.y += 14;

    const drawCrewHeader = () => {
      const hy = doc.y;
      doc.rect(40, hy, pageW, 18).fill(COLORS.primary);
      doc
        .fillColor("#FFFFFF")
        .font("Helvetica-Bold")
        .fontSize(7.4)
        .text("Nama Kru", 45, hy + 5, { width: 105 })
        .text("Jabatan", 152, hy + 5, { width: 46 })
        .text("Selesai", 200, hy + 5, { width: 38, align: "right" })
        .text("Lepas", 240, hy + 5, { width: 34, align: "right" })
        .text("Comp%", 276, hy + 5, { width: 40, align: "right" })
        .text("Total KM", 318, hy + 5, { width: 52, align: "right" })
        .text("Respon", 372, hy + 5, { width: 48, align: "right" })
        .text("Rating", 422, hy + 5, { width: 38, align: "right" })
        .text("Total Upah", 462, hy + 5, { width: 90, align: "right" });
      doc.y = hy + 18;
    };

    drawCrewHeader();

    if (data.crewReport.length === 0) {
      doc
        .fillColor(COLORS.muted)
        .font("Helvetica")
        .fontSize(8)
        .text("Belum ada aktivitas kru pada periode ini.", 46, doc.y + 6);
      doc.y += 22;
    } else {
      data.crewReport.forEach((c, idx) => {
        if (doc.y + 18 > doc.page.height - 50) {
          doc.addPage();
          drawCrewHeader();
        }
        const ry = doc.y;
        const bg = idx % 2 === 1 ? COLORS.lightBg : "#FFFFFF";
        doc.rect(40, ry, pageW, 16).fillAndStroke(bg, COLORS.border);
        doc
          .fillColor(COLORS.dark)
          .font("Helvetica-Bold")
          .fontSize(7.4)
          .text(safeText(c.name) + (c.isOnCooldown ? " [CD]" : ""), 45, ry + 4, {
            width: 105,
            ellipsis: true,
          });
        doc
          .font("Helvetica")
          .text(safeText(c.role).toUpperCase(), 152, ry + 4, { width: 46 })
          .text(fmtInt(c.completed), 200, ry + 4, { width: 38, align: "right" })
          .text(fmtInt(c.released), 240, ry + 4, { width: 34, align: "right" })
          .text(`${c.completionRate.toFixed(0)}%`, 276, ry + 4, { width: 40, align: "right" })
          .text(fmtInt(c.totalKm), 318, ry + 4, { width: 52, align: "right" })
          .text(c.avgResponseMin !== null ? `${Math.round(c.avgResponseMin)}m` : "-", 372, ry + 4, {
            width: 48,
            align: "right",
          })
          .text(c.avgRating !== null ? `${c.avgRating.toFixed(1)}/5` : "-", 422, ry + 4, {
            width: 38,
            align: "right",
          })
          .text(fmtNC(c.totalPayout), 462, ry + 4, { width: 90, align: "right" });
        doc.y = ry + 16;
      });
    }

    // 5. Log Kebijakan & Insiden
    if (data.incidents.length > 0) {
      doc.y += 12;
      ensureSpace(70);
      doc
        .fillColor(COLORS.primary)
        .font("Helvetica-Bold")
        .fontSize(10.5)
        .text("5. LOG KEBIJAKAN & INSIDEN OPERASIONAL", 40, doc.y);
      doc.y += 14;
      for (const inc of data.incidents.slice(0, 15)) {
        ensureSpace(16);
        doc
          .fillColor(COLORS.dark)
          .font("Helvetica-Bold")
          .fontSize(7.5)
          .text(`[${safeText(inc.label)}] `, 46, doc.y, { continued: true })
          .fillColor(COLORS.muted)
          .font("Helvetica")
          .text(`${safeText(inc.detail)} (${fmtDateWIB(inc.at)})`, {
            width: pageW - 12,
          });
        doc.y += 4;
      }
    }

    doc.end();
  });
}
