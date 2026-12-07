import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import clientPromise from "@/lib/mongodb";
import { getWebConfig } from "@/lib/webConfig";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import { buildStoringAnalytics } from "@/lib/storingAnalytics";
import { generateStoringAnalyticsPdf } from "@/lib/storingPdf";
import { NO_CACHE_HEADERS, jsonNoCache } from "@/lib/antiCache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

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
        { error: "Akses ditolak. Laporan PDF operasional khusus Staff/Head of Storing atau Owner." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const period = searchParams.get("period") || "30d";
    const month = searchParams.get("month") || undefined;
    const game = searchParams.get("game") || "all";
    const mode = searchParams.get("mode") || "all";

    const [client, webConfig] = await Promise.all([clientPromise, getWebConfig()]);
    const data = await buildStoringAnalytics(client.db(), webConfig, {
      period,
      month,
      game,
      mode,
    });

    const pdfBuf = await generateStoringAnalyticsPdf(data.pdfInput);
    const filename = `Laporan-Storing-Unit-${period}${month ? `-${month}` : ""}.pdf`;

    return new NextResponse(new Uint8Array(pdfBuf), {
      status: 200,
      headers: {
        ...NO_CACHE_HEADERS,
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${filename}"`,
      },
    });
  } catch (err: any) {
    console.error("[GET /api/storing/analytics/pdf] Error:", err);
    return jsonNoCache(
      { error: err?.message || "Gagal membuat PDF Laporan Operasional." },
      { status: 500 }
    );
  }
}
