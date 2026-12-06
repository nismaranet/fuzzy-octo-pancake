import type { Metadata, ResolvingMetadata } from "next";
import React from "react";
import clientPromise from "@/lib/mongodb";
import { notFound } from "next/navigation";

type Props = {
  params: Promise<{ slug: string }>;
};

// Helper untuk konversi ID Game ke Nama Lengkap
const getGameName = (gameId: string | undefined) => {
  if (gameId === "1") return "Euro Truck Simulator 2";
  if (gameId === "2") return "American Truck Simulator";
  return "Simulation Game";
};

export async function generateMetadata(
  { params }: Props,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const resolvedParams = await params;
  const slug = resolvedParams.slug;

  const client = await clientPromise;
  const db = client.db();

  // Pencarian fleksibel (slug ke spasi/dash)
  const flexiblePattern = slug.split("-").join("[ -]");
  const query = {
    contractName: { $regex: new RegExp(`^${flexiblePattern}$`, "i") },
  };

  // Mencari di koleksi utama atau history
  let contract = await db.collection("contracts").findOne(query);
  if (!contract) {
    return notFound();
  }

  // Pengolahan data untuk Meta
  const contractName = contract?.contractName || slug;
  const isCoachContract = contract?.contractCategory === "coach";
  const targetCities = Array.isArray(contract?.targetCities)
    ? contract.targetCities.filter(Boolean)
    : [];
  const targetText = isCoachContract
    ? `kota target ${targetCities.join(", ") || contract?.companyName || "Coaches"}`
    : `perusahaan ${contract?.companyName || "target kontrak"}`;
  const gameName = getGameName(contract?.gameId);

  const contractImage =
    contract?.imageUrl || "https://images.nismara.my.id/227300_188.jpg";

  const title = `${contractName} - ${gameName}`;
  const description = `Detail Special Contract ${contractName} Nismara Transport di ${gameName} dengan ${targetText}. Lihat jadwal, aturan, dan papan kontributor.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: `https://transport.nismara.web.id/special-contracts/${slug}`,
      siteName: "Nismara Transport",
      locale: "id_ID",
      images: [
        {
          url: contractImage,
          width: 1200,
          height: 630,
          alt: `Special Contract ${contractName}`,
        },
      ],
      type: "article",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [contractImage],
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

export default function SpecialContractLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <section className="min-h-screen bg-background">
      {/* Kamu bisa menambahkan Sidebar atau Breadcrumb di sini jika diperlukan */}
      {children}
    </section>
  );
}
