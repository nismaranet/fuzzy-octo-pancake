import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { deleteFileFromR2 } from "@/lib/r2";
import { redis } from "@/lib/redis";
import { ObjectId } from "mongodb";
import { capturePastMemberSnapshot } from "@/lib/pastMembers";
import type { PastMemberExitReason } from "@/lib/models/PastMember";

function isR2Url(url?: string | null): boolean {
  if (!url || typeof url !== "string") return false;
  return (
    url.includes("images.nismara.my.id") ||
    url.includes("nismara.id") ||
    url.includes("r2.cloudflarestorage.com")
  );
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ discordId: string }> },
) {
  try {
    const { discordId } = await params;

    // 1. Verifikasi Keamanan: Bisa via Bot Token (NISMARA_SECRET_API) atau Session Manager Web + Password Purge
    const authHeader = req.headers.get("authorization");
    const purgePassword = req.headers.get("x-purge-password");
    const expectedBotToken = process.env.NISMARA_SECRET_API;

    const isBotAuthorized = Boolean(
      expectedBotToken && authHeader === `Bearer ${expectedBotToken}`
    );

    let actorDiscordId: string | null = "SYSTEM";
    let actorName: string =
      req.headers.get("x-purge-actor-name") || "Sistem Otomatis";
    let purgeMethod = isBotAuthorized ? "AUTO_BOT_OR_CRON" : "MANUAL_MANAGER";

    if (!isBotAuthorized) {
      // Jika bukan dari Bot resmi, wajib session Manager
      const session = await getServerSession(authOptions);
      if (!session || session.user.role !== "manager") {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }

      // Serta wajib Password Purge
      if (!purgePassword || purgePassword !== process.env.PASSWORD_PURGE) {
        return NextResponse.json({ error: "Invalid Purge Password" }, { status: 403 });
      }

      const rawActorId = session.user.discordId ?? session.user.id;
      actorDiscordId = rawActorId ? String(rawActorId) : null;
      actorName = session.user.name ? String(session.user.name) : "Manajer";
    }

    if (!discordId) {
      return NextResponse.json(
        { error: "Missing discordId parameter" },
        { status: 400 },
      );
    }

    // Deduplikasi otomatis untuk panggilan Bot / Webhook (mencegah bentrok antara Silvia & Trucky Webhook atau member_kicked + member_left)
    if (isBotAuthorized) {
      try {
        const lockKey = `purge:lock:${discordId}`;
        const acquired = await redis.set(lockKey, "1", "EX", 30, "NX");
        if (!acquired) {
          return NextResponse.json({
            success: true,
            deduplicated: true,
            message: `Purge untuk Discord ID ${discordId} sudah sedang/baru saja diproses.`,
          });
        }
      } catch (lockErr) {
        console.warn("[Purge] Redis dedup lock skipped:", lockErr);
      }
    }

    const client = await clientPromise;
    const db = client.db();

    // 2. Ambil data user terlebih dahulu (jika ada) untuk mengumpulkan referensi media & id
    const user = await db.collection("users").findOne({ discordId });
    const userIdObj = user ? (user._id as ObjectId) : null;
    const userTruckyId = user?.truckyId ? String(user.truckyId) : null;

    // 2.0 Simpan snapshot permanen ke koleksi `pastmembers` SEBELUM seluruh koleksi aktif dihapus
    try {
      const headerReason = req.headers.get("x-purge-reason");
      const allowedReasons: PastMemberExitReason[] = [
        "LEFT_DISCORD",
        "LEFT_TRUCKY",
        "KICKED_TRUCKY",
        "MANUAL_PURGE",
        "HOLD_EXPIRED_PURGE",
        "UNKNOWN",
      ];
      const holdReason = user?.accountHold?.reason;
      const exitReason: PastMemberExitReason =
        headerReason && allowedReasons.includes(headerReason as PastMemberExitReason)
          ? (headerReason as PastMemberExitReason)
          : holdReason && allowedReasons.includes(holdReason as PastMemberExitReason)
            ? (holdReason as PastMemberExitReason)
            : isBotAuthorized
              ? "HOLD_EXPIRED_PURGE"
              : "MANUAL_PURGE";

      await capturePastMemberSnapshot({
        discordId,
        status: "PURGED",
        reason: exitReason,
        actorDiscordId,
        actorName,
        method: purgeMethod,
        dbOverride: db,
      });
    } catch (archiveErr) {
      console.error("[Purge] Failed archiving user into pastmembers:", archiveErr);
    }

    // Kumpulan URL media di R2 yang harus dihapus
    const mediaUrlsToDelete: string[] = [];

    // 2.1 Media Profil User
    if (user) {
      if (user.image) mediaUrlsToDelete.push(user.image);
      if (user.avatar) mediaUrlsToDelete.push(user.avatar);
      if (user.bannerUrl) mediaUrlsToDelete.push(user.bannerUrl);
      if (user.backgroundUrl) mediaUrlsToDelete.push(user.backgroundUrl);
      if (user.customBackground) mediaUrlsToDelete.push(user.customBackground);
    }

    // 2.2 Media Gallery Posts milik User
    const userGalleryPosts = await db
      .collection("gallery_posts")
      .find({ userId: discordId })
      .toArray();
    for (const post of userGalleryPosts) {
      if (post.imageUrl) mediaUrlsToDelete.push(post.imageUrl);
    }

    // 2.3 Media Market Items yang diupload oleh User
    const userMarketItems = await db
      .collection("marketitems")
      .find({ sellerId: discordId })
      .toArray();
    for (const item of userMarketItems) {
      if (item.image_url) mediaUrlsToDelete.push(item.image_url);
    }

    // 3. Penanganan Khusus Fleet (Owner vs Driver) & Garasi
    // 3.1 Identifikasi Armada yang DIMILIKI (Owner) oleh user
    const fleetOwnerFilter: any[] = [{ owner: discordId }];
    if (userIdObj) {
      fleetOwnerFilter.push({ owner: userIdObj });
      fleetOwnerFilter.push({ owner: userIdObj.toString() });
    }

    const ownedFleets = await db
      .collection("fleets")
      .find({ $or: fleetOwnerFilter })
      .toArray();
    const ownedFleetIds = ownedFleets.map((f) => f._id);

    // Kumpulkan customImage armada milik user untuk dihapus dari R2
    for (const f of ownedFleets) {
      if (f.customImage) mediaUrlsToDelete.push(f.customImage);
    }

    if (ownedFleetIds.length > 0) {
      // Bebaskan slot servis di garageslots yang sedang digunakan oleh armada milik user
      await db.collection("garageslots").updateMany(
        { fleetId: { $in: ownedFleetIds } },
        { $set: { status: "available", fleetId: null, currentOrderId: null } },
      );

      // Cari order perawatan (fleetmaintenanceorders) yang terkait dengan armada milik user
      const maintenanceOrders = await db
        .collection("fleetmaintenanceorders")
        .find({
          $or: [
            { fleetId: { $in: ownedFleetIds } },
            { discordId: discordId },
            ...(userIdObj ? [{ userRef: userIdObj }] : []),
          ],
        })
        .toArray();
      const maintenanceOrderIds = maintenanceOrders.map((m) => m._id);

      if (maintenanceOrderIds.length > 0) {
        // Kumpulkan foto bukti RP Storing di R2 dari order yang akan dihapus
        for (const mo of maintenanceOrders) {
          if (Array.isArray(mo.storing?.progressNotes)) {
            for (const note of mo.storing.progressNotes) {
              if (isR2Url(note?.photoUrl)) {
                await deleteFileFromR2(note.photoUrl).catch(() => null);
              }
            }
          }
        }

        // Bebaskan slot garageslots yang terkunci oleh order servis tersebut
        await db.collection("garageslots").updateMany(
          { currentOrderId: { $in: maintenanceOrderIds } },
          { $set: { status: "available", currentOrderId: null, fleetId: null } },
        );

        // Hapus seluruh dokumen order servis terkait
        await db.collection("fleetmaintenanceorders").deleteMany({
          _id: { $in: maintenanceOrderIds },
        });
      }

      // Lepaskan referensi fleet_data.fleet_id pada jobhistories agar tidak merujuk ke fleet yang terhapus
      await db.collection("jobhistories").updateMany(
        { "fleet_data.fleet_id": { $in: ownedFleetIds } },
        { $set: { "fleet_data.fleet_id": null } },
      );

      // Hapus seluruh armada yang dimiliki user secara permanen
      await db.collection("fleets").deleteMany({ _id: { $in: ownedFleetIds } });
    }

    // 3.2 Untuk armada milik pihak lain/perusahaan yang mana user hanya ditugaskan sebagai DRIVER:
    const fleetDriverFilter: any[] = [{ driver: discordId }];
    if (userIdObj) {
      fleetDriverFilter.push({ driver: userIdObj });
      fleetDriverFilter.push({ driver: userIdObj.toString() });
    }
    await db.collection("fleets").updateMany(
      { $or: fleetDriverFilter },
      { $set: { driver: null } },
    );

    // 4. Penanganan Tim (teams)
    if (userIdObj) {
      const ownedTeams = await db
        .collection("teams")
        .find({ owner: userIdObj })
        .toArray();

      for (const team of ownedTeams) {
        const otherMembers = (team.members || []).filter(
          (m: any) => m.toString() !== userIdObj.toString(),
        );

        if (otherMembers.length > 0) {
          // Transfer kepemilikan tim ke anggota berikutnya
          await db.collection("teams").updateOne(
            { _id: team._id },
            {
              $set: { owner: otherMembers[0] },
              $pull: { members: userIdObj, pendingRequests: userIdObj } as any,
            },
          );
        } else {
          // Tim tidak memiliki anggota lain, hapus tim dan medianya
          if (team.logoUrl) mediaUrlsToDelete.push(team.logoUrl);
          if (team.bannerUrl) mediaUrlsToDelete.push(team.bannerUrl);
          await db.collection("teams").deleteOne({ _id: team._id });
        }
      }

      // Hapus user dari array members dan pendingRequests di tim mana pun
      await db.collection("teams").updateMany(
        {},
        { $pull: { members: userIdObj, pendingRequests: userIdObj } as any },
      );
    }

    // 5. Eksekusi Penghapusan File Media di Cloudflare R2
    for (const mediaUrl of mediaUrlsToDelete) {
      if (isR2Url(mediaUrl)) {
        await deleteFileFromR2(mediaUrl);
      }
    }

    // 6. Eksekusi Penghapusan Dokumen Massal di Seluruh Koleksi
    const deletePromises: Promise<any>[] = [];

    // Helper filter untuk koleksi yang bisa menggunakan discordId atau ObjectId
    const userOrDiscordFilter = userIdObj
      ? {
          $or: [
            { discordId: discordId },
            { userId: userIdObj },
            { userId: userIdObj.toString() },
          ],
        }
      : { $or: [{ discordId: discordId }, { userId: discordId }] };

    // Bersihkan Channel Evaluasi Discord jika masih aktif
    const activeEval = await db.collection("driverevaluations").findOne({ driverId: discordId, status: "active" });
    if (activeEval?.channelId && process.env.DISCORD_BOT_TOKEN) {
      try {
        await fetch(`https://discord.com/api/v10/channels/${activeEval.channelId}`, {
          method: "DELETE",
          headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}` },
        });
      } catch (e) {
        console.error("Purge: failed to delete discord evaluation channel", e);
      }
    }

    // Bersihkan Channel Tiket HaulMP jika masih pending
    const pendingHaulmp = await db.collection("haulmp_applications").findOne({ discordId, status: "pending" });
    if (pendingHaulmp?.channelId && process.env.DISCORD_BOT_TOKEN) {
      try {
        await fetch(`https://discord.com/api/v10/channels/${pendingHaulmp.channelId}`, {
          method: "DELETE",
          headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}` },
        });
      } catch (e) {
        console.error("Purge: failed to delete discord haulmp ticket channel", e);
      }
    }

    // --- User Core & Auth ---
    deletePromises.push(db.collection("users").deleteMany({ discordId }));
    if (userIdObj) {
      deletePromises.push(db.collection("users").deleteMany({ _id: userIdObj }));
      deletePromises.push(db.collection("accounts").deleteMany({ userId: userIdObj }));
      deletePromises.push(db.collection("sessions").deleteMany({ userId: userIdObj }));
    }
    deletePromises.push(db.collection("driverlinks").deleteMany({ userId: discordId }));
    deletePromises.push(db.collection("registrations").deleteMany({ userId: discordId }));

    // --- Garasi & Pembelian Fleet ---
    deletePromises.push(
      db.collection("garages").deleteMany({
        $or: [{ discordId }, ...(userIdObj ? [{ userId: userIdObj }] : [])],
      }),
    );
    deletePromises.push(
      db.collection("fleetorders").deleteMany({
        $or: [{ discordId }, ...(userIdObj ? [{ userId: userIdObj }] : [])],
      }),
    );
    deletePromises.push(
      db.collection("fleetmaintenanceorders").deleteMany({
        $or: [{ discordId }, ...(userIdObj ? [{ userRef: userIdObj }] : [])],
      }),
    );

    // --- Divisi Storing Unit: Lepas klaim aktif milik user lain + bersihkan foto R2 & anonimisasi referensi ---
    try {
      const activeStoringHeld = await db
        .collection("fleetmaintenanceorders")
        .find({
          "storing.claimedByDiscordId": discordId,
          status: { $in: ["storing_claimed", "storing_in_transit"] },
        })
        .toArray();

      const purgeNow = new Date();
      for (const held of activeStoringHeld) {
        await db.collection("fleetmaintenanceorders").updateOne(
          { _id: held._id },
          {
            $set: {
              status: "open_for_storing",
              "storing.claimedByDiscordId": null,
              "storing.claimedByName": null,
              "storing.claimedByRole": null,
              "storing.claimedAt": null,
              "storing.truckyJobId": null,
              "storing.jobVerifiedAt": null,
              "storing.estimatedArrivalAt": null,
            },
            $push: {
              "storing.historyLog": {
                action: "user_purged_release",
                actorDiscordId: null,
                actorName: "Sistem",
                note: "Order dikembalikan ke antrean terbuka karena akun kru sebelumnya dihapus.",
                at: purgeNow,
              } as any,
            },
          }
        );
      }

      // Hapus foto R2 dari catatan perjalanan yang ditulis oleh user ini pada order lain
      const notesOwnedOrders = await db
        .collection("fleetmaintenanceorders")
        .find({ "storing.progressNotes.authorDiscordId": discordId })
        .toArray();
      for (const ord of notesOwnedOrders) {
        for (const n of ord.storing?.progressNotes || []) {
          if (String(n.authorDiscordId) === discordId && isR2Url(n.photoUrl)) {
            await deleteFileFromR2(n.photoUrl).catch(() => null);
          }
        }
      }

      // Anonimisasi referensi kru di riwayat order selesai & users.storingDivision.assignedBy
      await db.collection("fleetmaintenanceorders").updateMany(
        { "storing.claimedByDiscordId": discordId },
        { $set: { "storing.claimedByDiscordId": null, "storing.claimedByName": "Eks-Kru" } }
      );
      await db.collection("users").updateMany(
        { "storingDivision.assignedBy": discordId },
        { $set: { "storingDivision.assignedBy": null } }
      );
    } catch (storingPurgeErr) {
      console.error("[Purge] Storing cleanup warning:", storingPurgeErr);
    }

    // --- Ekonomi & Poin Penalti ---
    deletePromises.push(db.collection("currencies").deleteMany({ userId: discordId }));
    deletePromises.push(db.collection("currencyhistories").deleteMany({ userId: discordId }));
    deletePromises.push(db.collection("points").deleteMany({ userId: discordId }));
    deletePromises.push(db.collection("pointhistories").deleteMany({ userId: discordId }));
    deletePromises.push(
      db.collection("penaltytickets").deleteMany({
        $or: [{ discordId }, ...(userTruckyId ? [{ driverId: userTruckyId }] : [])],
      }),
    );

    // --- Transaksi, Order & Belanja ---
    deletePromises.push(
      db.collection("transactions").deleteMany({
        $or: [{ discordId }, ...(userIdObj ? [{ userId: userIdObj }] : [])],
      }),
    );
    deletePromises.push(db.collection("marketpurchases").deleteMany({ buyerId: discordId }));
    deletePromises.push(db.collection("marketreviews").deleteMany({ buyerId: discordId }));
    deletePromises.push(db.collection("marketitems").deleteMany({ sellerId: discordId }));

    // --- Community Market (P2P Listings, Buy Orders, Trades & Reviews) ---
    deletePromises.push(
      db.collection("communitymarketlistings").deleteMany({ sellerDiscordId: discordId }),
    );
    deletePromises.push(
      db.collection("communitymarketbuyorders").deleteMany({ buyerDiscordId: discordId }),
    );
    deletePromises.push(
      db.collection("communitymarketreviews").deleteMany({
        $or: [{ sellerDiscordId: discordId }, { buyerDiscordId: discordId }],
      }),
    );
    deletePromises.push(
      db.collection("communitymarkettrades").deleteMany({
        $or: [{ sellerDiscordId: discordId }, { buyerDiscordId: discordId }],
      }),
    );

    // --- Seasonal Pass, Voucher & Nismara+ ---
    deletePromises.push(
      db.collection("uservouchers").deleteMany({
        $or: [{ discordId }, ...(userIdObj ? [{ userId: userIdObj }] : [])],
      }),
    );
    deletePromises.push(
      db.collection("vouchergrantlogs").deleteMany({
        recipientDiscordId: discordId,
      }),
    );
    deletePromises.push(
      db.collection("userseasonprogresses").deleteMany({
        $or: [{ discordId }, ...(userIdObj ? [{ userId: userIdObj }] : [])],
      }),
    );
    deletePromises.push(
      db.collection("seasonpassorders").deleteMany({
        $or: [{ discordId }, ...(userIdObj ? [{ userId: userIdObj }] : [])],
      }),
    );
    deletePromises.push(
      db.collection("seasonpassmerchclaims").deleteMany({
        $or: [{ discordId }, ...(userIdObj ? [{ userId: userIdObj }] : [])],
      }),
    );
    deletePromises.push(
      db.collection("nplusweeklyquestclaims").deleteMany({
        $or: [{ discordId }, ...(userIdObj ? [{ userId: userIdObj }] : [])],
      }),
    );
    deletePromises.push(
      db.collection("nismaraplusorders").deleteMany({
        $or: [{ discordId }, ...(userIdObj ? [{ userId: userIdObj }] : [])],
      }),
    );

    // --- Fuel & Bahan Bakar ---
    deletePromises.push(
      db.collection("fuelmarketlistings").deleteMany({
        $or: [{ sellerDiscordId: discordId }, ...(userIdObj ? [{ sellerId: userIdObj }] : [])],
      }),
    );
    deletePromises.push(
      db.collection("fueltransactions").deleteMany({
        $or: [{ buyerDiscordId: discordId }, { sellerDiscordId: discordId }],
      }),
    );
    deletePromises.push(db.collection("fuelusagehistories").deleteMany({ discordId }));

    // --- Pekerjaan & Validasi ---
    deletePromises.push(db.collection("jobhistories").deleteMany({ driverId: discordId }));
    deletePromises.push(db.collection("activejobs").deleteMany({ driverId: discordId }));
    deletePromises.push(db.collection("validatedjobs").deleteMany({ userId: discordId }));
    deletePromises.push(db.collection("specialcontracthistories").deleteMany({ driverId: discordId }));

    // --- Asuransi & Izin Driver ---
    deletePromises.push(db.collection("insuranceclaimhistories").deleteMany({ discordId }));
    deletePromises.push(
      db.collection("leavehistories").deleteMany({
        $or: [
          { userId: discordId },
          ...(userTruckyId ? [{ truckyId: userTruckyId }, { truckyId: Number(userTruckyId) }] : []),
        ],
      }),
    );

    // --- Tiket Bantuan & Rekrutmen (Applications) ---
    deletePromises.push(
      db.collection("tickets").deleteMany({
        $or: [
          { discordId: discordId },
          { creatorId: discordId },
          ...(userIdObj ? [{ userId: userIdObj.toString() }, { userId: userIdObj }] : []),
        ],
      }),
    );
    deletePromises.push(
      db.collection("applications").deleteMany({ "applicant.discordId": discordId }),
    );
    deletePromises.push(
      db.collection("haulmp_applications").deleteMany({ discordId }),
    );

    // --- Galeri & Konten Sosial ---
    deletePromises.push(db.collection("gallery_posts").deleteMany({ userId: discordId }));
    deletePromises.push(db.collection("gallery_comments").deleteMany({ userId: discordId }));

    // --- Gamifikasi, Tiket Minigame & Achievement ---
    deletePromises.push(db.collection("userachievements").deleteMany({ discordId }));
    deletePromises.push(db.collection("collectibles").deleteMany({ discordId }));
    deletePromises.push(db.collection("survey_responses").deleteMany({ discordId }));
    deletePromises.push(db.collection("quizattempts").deleteMany({ discordId }));
    deletePromises.push(db.collection("internpromotions").deleteMany({ internDiscordId: discordId }));
    deletePromises.push(db.collection("driverevaluations").deleteMany({ driverId: discordId }));
    deletePromises.push(db.collection("aichathistories").deleteMany({ discordId }));
    deletePromises.push(db.collection("securityalerts").deleteMany({ discordId }));
    deletePromises.push(db.collection("lottotickets").deleteMany({ discordId }));
    deletePromises.push(db.collection("scratchtickets").deleteMany({ discordId }));
    deletePromises.push(db.collection("racingtickets").deleteMany({ discordId }));
    deletePromises.push(db.collection("giveawaytickets").deleteMany({ discordId }));
    deletePromises.push(db.collection("managersalaryrecords").deleteMany({ managerId: discordId }));
    deletePromises.push(
      db.collection("accountmigrations").deleteMany({
        $or: [{ oldDiscordId: discordId }, { newDiscordId: discordId }],
      })
    );

    // --- Notifikasi Langsung ---
    deletePromises.push(db.collection("notifications").deleteMany({ recipient: discordId }));

    // 7. Pembersihan Jejak Footprint User dari Array & Relasi Bersama
    // 7.1 Hapus Likes di Galeri
    deletePromises.push(
      db.collection("gallery_posts").updateMany(
        { likes: discordId },
        { $pull: { likes: discordId } as any },
      ),
    );

    // 7.2 Hapus Jejak di Convoy Lobby (Partisipan, Interested, Role)
    deletePromises.push(
      db.collection("convoylobby").updateMany(
        { "partisipan.discordId": discordId },
        { $pull: { partisipan: { discordId: discordId } as any } },
      ),
    );
    deletePromises.push(
      db.collection("convoylobby").updateMany(
        { interested: discordId },
        { $pull: { interested: discordId } as any },
      ),
    );
    deletePromises.push(
      db.collection("convoylobby").updateMany(
        { roadCaptain: discordId },
        { $set: { roadCaptain: null } },
      ),
    );
    deletePromises.push(
      db.collection("convoylobby").updateMany(
        { sweeper: discordId },
        { $set: { sweeper: null } },
      ),
    );

    // 7.3 Hapus Contributors di Kontrak Aktif & Riwayat Kontrak
    deletePromises.push(
      db.collection("contracts").updateMany(
        { "contributors.driverId": discordId },
        { $pull: { contributors: { driverId: discordId } as any } },
      ),
    );
    deletePromises.push(
      db.collection("contracthistories").updateMany(
        { "contributors.driverId": discordId },
        { $pull: { contributors: { driverId: discordId } as any } },
      ),
    );

    // 7.4 Hapus Riwayat Klaim Kupon
    deletePromises.push(
      db.collection("coupons").updateMany(
        {},
        {
          $pull: {
            driverClaims: {
              $or: [
                { discordId: discordId },
                { driverId: discordId },
                ...(userTruckyId ? [{ driverId: userTruckyId }] : []),
              ],
            },
          } as any,
        },
      ),
    );

    // 7.5 Hapus Partisipan Community Goals & Winners Giveaway & NC Events
    deletePromises.push(
      db.collection("communitygoals").updateMany(
        { "participants.discordId": discordId },
        { $pull: { participants: { discordId: discordId } as any } },
      ),
    );
    deletePromises.push(
      db.collection("giveaways").updateMany(
        { "winners.discordId": discordId },
        { $pull: { winners: { discordId: discordId } as any } },
      ),
    );
    deletePromises.push(
      db.collection("ncevents").updateMany(
        { "participants.discordId": discordId },
        { $pull: { participants: { discordId: discordId } as any } },
      ),
    );

    // 7.6 Hapus footprint di Broadcast Notifications
    deletePromises.push(
      db.collection("notifications").updateMany(
        {},
        { $pull: { readBy: discordId, deletedBy: discordId } as any },
      ),
    );

    // 7.7 Anonimkan jejak penulis di koleksi Changelogs tanpa menghapus dokumen rilis bersama
    deletePromises.push(
      db.collection("changelogs").updateMany(
        { authorDiscordId: discordId },
        { $set: { authorDiscordId: null } },
      ),
    );
    deletePromises.push(
      db.collection("changelogs").updateMany(
        { updatedByDiscordId: discordId },
        { $set: { updatedByDiscordId: null } },
      ),
    );

    // 7.8 Anonimkan jejak penulis di Payroll Templates & Monthly Snapshots tanpa menghapus konfigurasi bersama
    deletePromises.push(
      db.collection("payrollrewardtemplates").updateMany(
        { authorDiscordId: discordId },
        { $set: { authorDiscordId: null } },
      ),
    );
    deletePromises.push(
      db.collection("payrollrewardtemplates").updateMany(
        { updatedByDiscordId: discordId },
        { $set: { updatedByDiscordId: null } },
      ),
    );
    deletePromises.push(
      db.collection("payrollmonthlysnapshots").updateMany(
        { authorDiscordId: discordId },
        { $set: { authorDiscordId: null } },
      ),
    );
    deletePromises.push(
      db.collection("payrollmonthlysnapshots").updateMany(
        { updatedByDiscordId: discordId },
        { $set: { updatedByDiscordId: null } },
      ),
    );

    // 7.9 Anonimkan jejak penulis di koleksi Avatar Decorations tanpa menghapus katalog bersama
    deletePromises.push(
      db.collection("avatardecorations").updateMany(
        { authorDiscordId: discordId },
        { $set: { authorDiscordId: null } },
      ),
    );
    deletePromises.push(
      db.collection("avatardecorations").updateMany(
        { updatedByDiscordId: discordId },
        { $set: { updatedByDiscordId: null } },
      ),
    );

    // 7.10 Bersihkan log Account Hold milik target & anonimkan jejak aktor jika manajer di-purge
    deletePromises.push(
      db.collection("accountholdlogs").deleteMany({
        targetDiscordId: discordId,
      }),
    );
    deletePromises.push(
      db.collection("accountholdlogs").updateMany(
        { actorDiscordId: discordId },
        { $set: { actorDiscordId: null } },
      ),
    );

    // 7.11 Koleksi `pastmembers` adalah arsip permanen eks-member (TIDAK dihapus untuk target),
    // namun jika yang di-purge adalah manajer, anonimkan jejak actorDiscordId/hrUpdatedByDiscordId pada catatan orang lain
    deletePromises.push(
      db.collection("pastmembers").updateMany(
        { hrUpdatedByDiscordId: discordId },
        { $set: { hrUpdatedByDiscordId: null } },
      ),
    );
    deletePromises.push(
      db.collection("pastmembers").updateMany(
        { "events.actorDiscordId": discordId },
        { $set: { "events.$[ev].actorDiscordId": null } },
        { arrayFilters: [{ "ev.actorDiscordId": discordId }] },
      ),
    );

    // Jalankan seluruh operasi delete & update paralel
    await Promise.all(deletePromises);

    // 8. Invalidate Redis Session Cache
    try {
      const redisKeys = [`session:profile:${discordId}`];
      if (userIdObj) {
        redisKeys.push(`session:profile:${userIdObj.toString()}`);
      }
      for (const k of redisKeys) {
        await redis.del(k);
      }
    } catch (redisErr) {
      console.error("Purge Redis Cache Invalidation Error:", redisErr);
    }

    return NextResponse.json({
      success: true,
      message: `Berhasil menghapus seluruh data tanpa sisa untuk pengguna dengan Discord ID: ${discordId}`,
      deletedUserObj: userIdObj,
      ownedFleetsDeleted: ownedFleetIds.length,
      mediaFilesDeleted: mediaUrlsToDelete.length,
    });
  } catch (error: any) {
    console.error("Purge User Error:", error);
    return NextResponse.json(
      { error: "Internal Server Error", details: error.message },
      { status: 500 },
    );
  }
}
