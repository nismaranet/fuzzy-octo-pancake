"use server";

import clientPromise from "@/lib/mongodb";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { revalidatePath } from "next/cache";
import { ObjectId } from "mongodb";
import { headers } from "next/headers";
import { extractClientIp, verifyTurnstileToken } from "@/lib/turnstile";

interface SubmitSurveyInput {
  surveyUri: string;
  turnstileToken: string | null;
  answers: {
    questionText: string;
    answer: string | string[];
  }[];
}


export async function submitSurveyAction(data: SubmitSurveyInput) {
  try {
    // 1. Verifikasi keamanan (bot protection)
    const reqHeaders = await headers();
    const remoteIp = extractClientIp(reqHeaders);
    const turnstileResult = await verifyTurnstileToken(data.turnstileToken, {
      remoteip: remoteIp,
      expectedAction: "survey",
    });
    if (!turnstileResult.success) {
      return {
        success: false,
        error: "Verifikasi keamanan gagal. Selesaikan verifikasi lalu coba lagi.",
      };
    }

    // 2. Validasi Autentikasi Driver
    const session = await getServerSession(authOptions);
    if (!session || !session.user) {
      return {
        success: false,
        error: "Kamu harus login terlebih dahulu sebagai driver.",
      };
    }

    const discordId = session.user.id || (session.user as any).discordId;

    const client = await clientPromise;
    const db = client.db();


    // 2. Cek apakah survey ini ada dan masih aktif
    const survey = await db
      .collection("surveys")
      .findOne({ uri: data.surveyUri });
    if (!survey) {
      return { success: false, error: "Survey tidak ditemukan." };
    }

    const now = new Date();
    const expiresAt = survey.expiresAt
      ? new Date(survey.expiresAt)
      : new Date();
    if (!survey.active || expiresAt < now) {
      return {
        success: false,
        error: "Maaf, survey ini sudah ditutup atau melewati batas waktu.",
      };
    }

    // 3. Validasi Target Segment
    const userInDb = await db.collection("users").findOne({ _id: new ObjectId(session.user._id) });
    if (!userInDb) {
      return { success: false, error: "Data pengguna tidak ditemukan." };
    }

    if (survey.targetSegment === "nismara_plus") {
      const isPlus = userInDb.nismaraplus?.status === true;
      if (!isPlus) {
        return { success: false, error: "Survey ini khusus untuk pengguna Nismara+ aktif." };
      }
    } else if (survey.targetSegment === "intern") {
      const isIntern = userInDb.truckyRole === "Magang";
      if (!isIntern) {
        return { success: false, error: "Survey ini khusus untuk Driver Intern (Magang)." };
      }
    }

    // 4 & 5. 🛡️ ATOMIC INSERTION & GATE: Simpan jawaban dengan upsert unik untuk mencegah race condition
    const upsertRes = await db.collection("survey_responses").updateOne(
      { surveyUri: data.surveyUri, discordId: discordId },
      {
        $setOnInsert: {
          surveyUri: data.surveyUri,
          discordId: discordId,
          answers: data.answers,
          submittedAt: new Date(),
        }
      },
      { upsert: true }
    );

    // Jika upsertedCount === 0, berarti dokumen sudah pernah ada sebelumnya (sudah pernah mengisi)
    if (!upsertRes.upsertedCount) {
      return {
        success: false,
        error:
          "Kamu sudah pernah mengisi survey ini! Pengisian hanya diperbolehkan 1 kali.",
      };
    }

    // 6. BERIKAN REWARD JIKA ADA
    const rewardType = survey.rewardType || "NC"; // Fallback untuk survey lama
    const rewardAmount = survey.rewardAmount !== undefined ? survey.rewardAmount : (survey.rewardNC || 0);
    const guildId = "863959415702028318";
    
    let rewardMessage = "Berhasil! Jawaban survey kamu telah dikirim.";

    if (rewardAmount > 0 && rewardType !== "NONE") {
      if (rewardType === "NC") {
        await db.collection("currencies").updateOne(
          { userId: discordId, guildId: guildId },
          { $inc: { totalNC: rewardAmount } },
          { upsert: true }
        );

        await db.collection("currencyhistories").insertOne({
          guildId: guildId,
          userId: discordId,
          amount: rewardAmount,
          type: "earn",
          reason: `Reward menyelesaikan survey: ${survey.title}`,
          createdAt: new Date(),
          updatedAt: new Date(),
          __v: 0,
        });

        rewardMessage = `Berhasil! Jawaban tersimpan & kamu mendapatkan ${rewardAmount} Nismara Coin!`;
      } else if (rewardType === "PENALTY_TICKET") {
        const nextPaymentDate = new Date();
        nextPaymentDate.setDate(nextPaymentDate.getDate() + 30);
        await db.collection("garages").updateOne(
          { discordId: discordId },
          { 
            $inc: { safeboxStock: rewardAmount },
            $setOnInsert: {
              userId: userInDb._id,
              discordId: discordId,
              fleetSlot: 1,
              fleetSlotUsed: 0,
              fleetSlotLevel: 1,
              safeboxLevel: 1,
              fuelCapacity: 2000,
              fuelTankLevel: 1,
              fuelStock: 0,
              operational_cost: 0,
              fleet_operational_cost: 0,
              fuel_operational_cost: 0,
              safebox_operational_cost: 0,
              next_payment_date: nextPaymentDate,
              mechanics: {
                umum: null,
                ban: null,
                mesin: null,
              },
              status: "operational",
              createdAt: new Date(),
            }
          },
          { upsert: true }
        );
        
        rewardMessage = `Berhasil! Jawaban tersimpan & kamu mendapatkan ${rewardAmount} Tiket Hapus Penalti!`;
      }
    }

    revalidatePath(`/surveys/${data.surveyUri}`);

    return {
      success: true,
      reward: rewardAmount,
      message: rewardMessage,
    };
  } catch (error: any) {
    console.error("Error submitting survey:", error);
    return {
      success: false,
      error: "Terjadi kesalahan pada server saat mengirim jawaban.",
    };
  }
}
