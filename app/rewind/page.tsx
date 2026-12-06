import React from "react";
import type { Metadata } from "next";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import {
  getWebConfig,
  isRewind2026PubliclyLive,
  isWebOwner,
} from "@/lib/webConfig";
import { getCollectiveRewind2026 } from "@/lib/rewind2026";
import RewindArchiveHub, {
  type Rewind2026PreviewStats,
} from "@/components/rewind/RewindArchiveHub";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export const metadata: Metadata = {
  title: "Arsip Rewind",
  description:
    "Arsip rangkuman tahunan perjalanan driver Nismara Transport di ETS2, ATS, dan Coaches, dimulai dari edisi perdana Miles of Memories 2026.",
  openGraph: {
    title: "Arsip Rewind",
    description:
      "Arsip rangkuman tahunan perjalanan driver Nismara Transport di ETS2, ATS, dan Coaches, dimulai dari edisi perdana Miles of Memories 2026.",
    url: "https://transport.nismara.web.id/rewind",
    siteName: "Nismara Transport",
    locale: "id_ID",
    type: "website",
    images: [
      {
        url: "https://images.nismara.my.id/227300_188.jpg",
        width: 1200,
        height: 630,
        alt: "Arsip Nismara Rewind",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Arsip Rewind",
    description:
      "Arsip rangkuman tahunan perjalanan driver Nismara Transport, dimulai dari edisi perdana Miles of Memories 2026.",
    images: ["https://images.nismara.my.id/227300_188.jpg"],
  },
};

export default async function RewindArchivePage() {
  const [session, webConfig] = await Promise.all([
    getServerSession(authOptions),
    getWebConfig(),
  ]);

  const discordId = session?.user?.discordId
    ? String(session.user.discordId)
    : null;
  const isOwner = await isWebOwner(discordId);
  const isLive = isRewind2026PubliclyLive(webConfig);

  // Rahasiakan angka 2026 sepenuhnya sebelum jadwal rilis untuk non-Owner
  let stats2026: Rewind2026PreviewStats | null = null;
  if (isLive || isOwner) {
    const collective = await getCollectiveRewind2026();
    stats2026 = {
      totalKm: collective.totalKm,
      totalJobs: collective.totalJobs,
      activeDrivers2026: collective.activeDrivers2026,
      coverPhotoUrl:
        collective.topPhotos[0]?.imageUrl ||
        collective.backdropPhotos[0]?.imageUrl ||
        null,
    };
  }

  return (
    <RewindArchiveHub
      isLive={isLive}
      isOwnerPreview={!isLive && isOwner}
      enabled={webConfig.features.rewind2026.enabled}
      releaseAtIso={webConfig.features.rewind2026.releaseAt}
      isLoggedIn={Boolean(session?.user)}
      driverName={session?.user?.name || null}
      stats2026={stats2026}
    />
  );
}
