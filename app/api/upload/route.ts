import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import clientPromise from "@/lib/mongodb";
import { isWebOwner } from "@/lib/webConfig";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0, s-maxage=0",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
  "Pragma": "no-cache",
  "Expires": "0",
};

// Inisialisasi R2 langsung di sini (menggantikan @/lib/r2)
const r2 = new S3Client({
  region: "auto",
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID!,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
  },
  forcePathStyle: true,
  // Matikan checksum agar tidak ditolak oleh Cloudflare di versi AWS SDK terbaru
  requestChecksumCalculation: "WHEN_REQUIRED" as any,
  responseChecksumValidation: "WHEN_REQUIRED" as any,
});

export async function POST(request: Request) {
  // Proteksi API agar hanya user login yang bisa upload
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: NO_CACHE_HEADERS }
    );
  }

  try {
    // Terima fileName/fileType standar sekaligus fallback filename/contentType agar defensif
    const body = await request.json();
    const fileName = body.fileName ?? body.filename;
    const fileType = body.fileType ?? body.contentType;
    const folder = body.folder || "uploads";
    const fileSize = body.fileSize;

    if (typeof fileName !== "string" || !fileName.trim() || typeof fileType !== "string" || !fileType.trim()) {
      return NextResponse.json(
        { error: "Parameter nama file atau tipe file tidak lengkap." },
        { status: 400, headers: NO_CACHE_HEADERS }
      );
    }

    // Validasi khusus folder audio (khusus Owner, mis. musik Rewind MP3/WAV)
    if (folder === "audio") {
      const actorId = session.user.discordId || session.user.id;
      if (!(await isWebOwner(actorId))) {
        return NextResponse.json(
          { error: "Akses ditolak: upload audio khusus Owner." },
          { status: 403, headers: NO_CACHE_HEADERS }
        );
      }
      const allowedAudio = [
        "audio/mpeg",
        "audio/mp3",
        "audio/wav",
        "audio/x-wav",
        "audio/wave",
        "audio/ogg",
      ];
      if (!allowedAudio.includes(String(fileType || "").toLowerCase())) {
        return NextResponse.json(
          { error: "Format audio harus MP3, WAV, atau OGG." },
          { status: 400, headers: NO_CACHE_HEADERS }
        );
      }
      if (fileSize && fileSize > 15 * 1024 * 1024) {
        return NextResponse.json(
          { error: "Ukuran file audio maksimal 15MB." },
          { status: 400, headers: NO_CACHE_HEADERS }
        );
      }
    }

    // Validasi khusus folder avatar-decorations (khusus Manager/Admin: GIF, PNG/APNG, WebP/Animated WebP)
    if (folder === "avatar-decorations") {
      const isManager =
        session.user.role === "manager" || session.user.role === "admin";
      if (!isManager) {
        return NextResponse.json(
          { error: "Akses ditolak: upload dekorasi avatar khusus Manager & Admin." },
          { status: 403, headers: NO_CACHE_HEADERS },
        );
      }
      const allowedDeco = ["image/gif", "image/png", "image/webp"];
      if (!allowedDeco.includes(String(fileType || "").toLowerCase())) {
        return NextResponse.json(
          { error: "Format dekorasi avatar harus GIF, PNG (APNG), atau WebP." },
          { status: 400, headers: NO_CACHE_HEADERS },
        );
      }
      if (fileSize && fileSize > 5 * 1024 * 1024) {
        return NextResponse.json(
          { error: "Ukuran file dekorasi avatar maksimal 5MB." },
          { status: 400, headers: NO_CACHE_HEADERS },
        );
      }
    }

    // Validasi khusus folder gallery
    if (folder === "gallery") {
      if (!["image/jpeg", "image/png", "image/webp"].includes(fileType)) {
        return NextResponse.json(
          { error: "Format file harus JPEG, PNG, atau WebP" },
          { status: 400, headers: NO_CACHE_HEADERS }
        );
      }

      const client = await clientPromise;
      const db = client.db();
      const userDiscordId = session.user.id || session.user.discordId;
      const user = await db.collection("users").findOne({ discordId: userDiscordId });
      
      const isNismaraPlus = user?.nismaraplus?.status === true;
      const maxSize = isNismaraPlus ? 10 * 1024 * 1024 : 2 * 1024 * 1024;

      if (fileSize && fileSize > maxSize) {
        return NextResponse.json(
          { error: `Ukuran file melebihi batas maksimal (${isNismaraPlus ? '10MB' : '2MB'})` },
          { status: 400, headers: NO_CACHE_HEADERS }
        );
      }
    }

    // Bersihkan nama file dari spasi atau karakter aneh
    const cleanFileName = fileName.trim().replace(/[^a-zA-Z0-9.-]/g, "-");

    // Format path: folder/userId-timestamp-namafile.jpg
    const userIdentifier =
      session.user.id || session.user.discordId || "driver";
    const filePath = `${folder}/${userIdentifier}-${Date.now()}-${cleanFileName}`;

    const command = new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: filePath,
      ContentType: fileType,
    });

    // Buat URL yang valid selama 1 jam (3600 detik) - Persis seperti kodemu
    const signedUrl = await getSignedUrl(r2, command, { expiresIn: 3600 });

    // Ganti domain ini dengan Custom Domain R2 kamu (URL dari .env)
    const publicUrl = `${process.env.NEXT_PUBLIC_R2_PUBLIC_URL}/${filePath}`;

    return NextResponse.json(
      {
        signedUrl,
        publicUrl,
        uploadUrl: signedUrl,
        fileUrl: publicUrl,
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error) {
    console.error("Error generating presigned URL:", error);
    return NextResponse.json(
      { error: "Failed to generate presigned URL" },
      { status: 500, headers: NO_CACHE_HEADERS },
    );
  }
}
