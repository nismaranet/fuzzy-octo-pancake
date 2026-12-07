import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import clientPromise from "@/lib/mongodb";
import { getWebConfig } from "@/lib/webConfig";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import { buildStoringAnalytics } from "@/lib/storingAnalytics";
import { NO_CACHE_HEADERS, jsonNoCache } from "@/lib/antiCache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

function csvCell(v: unknown): string {
  const s = String(v ?? "").replace(/"/g, '""');
  return `"${s}"`;
}

export async function GET(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.discordId) {
      return jsonNoCache({ error: "Unauthorized" }, { status: 401 });
    }

    const discordId = String(session.user.discordId);
    const access = await getStoringAccessForUser(discordId, session.user.role);
    if (!access.canViewAnalytics) {
      return jsonNoCache(
        { error: "Akses ditolak. Laporan operasional khusus Staff/Head of Storing atau Owner." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const period = searchParams.get("period") || "30d";
    const month = searchParams.get("month") || undefined;
    const game = searchParams.get("game") || "all";
    const mode = searchParams.get("mode") || "all";
    const format = searchParams.get("format") || "json";

    const [client, webConfig] = await Promise.all([clientPromise, getWebConfig()]);
    const data = await buildStoringAnalytics(client.db(), webConfig, {
      period,
      month,
      game,
      mode,
    });

    if (format === "csv") {
      const headers = [
        "SPK",
        "Tanggal Order (WIB)",
        "Status",
        "Game",
        "Jenis Layanan",
        "Unit",
        "Pemilik",
        "Hub",
        "Rute Asal",
        "Rute Tujuan",
        "Estimasi KM",
        "Aktual KM",
        "Kru Storing",
        "Job ID",
        "Waktu Respon (mnt)",
        "Waktu Persiapan (mnt)",
        "Durasi Kirim Nyata (mnt)",
        "Jeda Handover (mnt)",
        "Mode Biaya",
        "Ongkir Driver (NC)",
        "Subsidi Perusahaan (NC)",
        "Upah Kru (NC)",
        "Self-Storing",
        "Rating",
      ];

      const lines = [headers.map(csvCell).join(",")];
      for (const o of data.rawOrders) {
        const st = o.storing || {};
        const createdWib = o.createdAt
          ? new Date(o.createdAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })
          : "";
        lines.push(
          [
            st.spkNumber || String(o._id),
            createdWib,
            o.status,
            o.gameId === "2" ? "ATS" : "ETS2",
            o.serviceMode === "storing_towing" ? "Towing Ganti Part" : "Antar Sparepart",
            o.fleetInfo?.fleet_number || "-",
            o.driverInfo?.name || o.discordId,
            st.hubLabel || st.hubCityName || "-",
            st.dispatchFromCity || "-",
            st.dispatchToCity || "-",
            st.estimatedDistanceKm ?? 0,
            st.actualDistanceKm ?? "",
            st.claimedByName || "-",
            st.truckyJobId || "",
            st.timeToFirstClaimMinutes ?? "",
            st.prepTimeMinutes ?? "",
            st.elapsedDeliveryMinutes ?? "",
            st.handoverWaitMinutes ?? "",
            st.billingModeSnapshot || "",
            st.driverStoringFee ?? 0,
            st.companySubsidyFee ?? 0,
            st.effectiveCrewPayout ?? st.crewPayoutAmount ?? 0,
            st.isSelfStoring ? "Ya" : "Tidak",
            st.driverRating?.score ?? "",
          ]
            .map(csvCell)
            .join(",")
        );
      }

      const filename = `laporan-storing-${period}${month ? `-${month}` : ""}.csv`;
      return new NextResponse(lines.join("\r\n"), {
        status: 200,
        headers: {
          ...NO_CACHE_HEADERS,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
        },
      });
    }

    return jsonNoCache({
      success: true,
      periodLabel: data.periodLabel,
      summary: data.summary,
      hubStats: data.hubStats,
      topCities: data.topCities,
      crewReport: data.crewReport,
      incidents: data.incidents,
    });
  } catch (err: any) {
    console.error("[GET /api/storing/analytics] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal memuat analitik Divisi Storing." },
      { status: 500 }
    );
  }
}
