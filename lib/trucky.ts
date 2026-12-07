// Fungsi ini hanya akan berjalan di server (aman dari kebocoran key)
const TRUCKY_BASE_URL = "https://e.truckyapp.com";
export const TRUCKY_USER_AGENT =
  "NismaraTransport/1.0 (https://transport.nismara.web.id)";
// Catatan: Base URL ini bisa disesuaikan dengan endpoint e.truckyapp.com jika kamu menggunakan spesifik VTC Hub API.

export async function getDriverStats(truckyId: number) {
  try {
    // Contoh pemanggilan API Trucky untuk mendapatkan profil player.
    // Ganti URL endpoint sesuai dengan dokumentasi API Trucky yang kamu butuhkan.
    const res = await fetch(`${TRUCKY_BASE_URL}/api/v2/user/${truckyId}`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        "x-access-token": `${process.env.TRUCKY_API_KEY}`,
        "User-Agent": TRUCKY_USER_AGENT,
        Referer: "https://nismara.web.id",
        Origin: "https://nismara.web.id",
      },
      // Next.js Cache: Simpan data selama 60 detik agar API Trucky tidak kelebihan beban (Rate Limit)
      next: { revalidate: 120 },
    });

    if (!res.ok) {
      console.error(`Gagal mengambil data Trucky. Status: ${res.status}`);
      return null;
    }

    const data = await res.json();
    return data;
  } catch (error) {
    console.error("Trucky API Error:", error);
    return null;
  }
}

/**
 * Mengeluarkan (kick) member dari Trucky VTC via Drivers' Hub API menggunakan Steam ID 64-bit.
 * Endpoint: DELETE https://e.truckyapp.com/api/v1/drivershub/members
 */
export async function kickTruckyMemberBySteamId(steamId: string): Promise<{
  success: boolean;
  status?: number;
  message?: string;
}> {
  if (!steamId) {
    return { success: false, message: "Missing steamId" };
  }
  if (!process.env.TRUCKY_API_KEY) {
    return { success: false, message: "TRUCKY_API_KEY not configured" };
  }

  try {
    const res = await fetch(`${TRUCKY_BASE_URL}/api/v1/drivershub/members`, {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "x-access-token": process.env.TRUCKY_API_KEY,
        "User-Agent": TRUCKY_USER_AGENT,
        Referer: "https://nismara.web.id",
        Origin: "https://nismara.web.id",
      },
      body: JSON.stringify({ steam_id: String(steamId) }),
      cache: "no-store",
    });

    if (res.ok) {
      return { success: true, status: res.status };
    }

    const errText = await res.text().catch(() => "");
    console.error(`[Trucky DriversHub Kick] Failed (${res.status}) for steam_id=${steamId}:`, errText);
    return { success: false, status: res.status, message: errText || `HTTP ${res.status}` };
  } catch (error: any) {
    console.error("[Trucky DriversHub Kick] Network error:", error);
    return { success: false, message: error?.message || "Network error" };
  }
}

/**
 * Menambahkan member ke Trucky VTC via Drivers' Hub API menggunakan Steam ID 64-bit.
 * Endpoint: POST https://e.truckyapp.com/api/v1/drivershub/members
 */
export async function addTruckyMemberBySteamId(steamId: string): Promise<{
  success: boolean;
  status?: number;
  message?: string;
}> {
  if (!steamId || !process.env.TRUCKY_API_KEY) {
    return { success: false, message: "Missing steamId or TRUCKY_API_KEY" };
  }

  try {
    const res = await fetch(`${TRUCKY_BASE_URL}/api/v1/drivershub/members`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "x-access-token": process.env.TRUCKY_API_KEY,
        "User-Agent": TRUCKY_USER_AGENT,
        Referer: "https://nismara.web.id",
        Origin: "https://nismara.web.id",
      },
      body: JSON.stringify({ steam_id: String(steamId) }),
      cache: "no-store",
    });

    if (res.ok) {
      return { success: true, status: res.status };
    }

    const errText = await res.text().catch(() => "");
    return { success: false, status: res.status, message: errText || `HTTP ${res.status}` };
  } catch (error: any) {
    return { success: false, message: error?.message || "Network error" };
  }
}

export async function getCompanyMemberStats(
  companyId: number,
  truckyId: number,
) {
  try {
    let currentPage = 1;
    let lastPage = 1;

    // Lakukan pencarian berulang (loop) ke setiap halaman
    do {
      const res = await fetch(
        `https://e.truckyapp.com/api/v1/company/${companyId}/members?page=${currentPage}`,
        {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            "x-access-token": process.env.TRUCKY_API_KEY as string,
            "User-Agent": TRUCKY_USER_AGENT,
            Referer: "https://nismara.web.id",
            Origin: "https://nismara.web.id",
          },
          // Cache diperpanjang jadi 5 menit (300 detik) karena looping memakan waktu
          // Ini mencegah server Nismara terkena limit API Trucky
          next: { revalidate: 300 },
        },
      );

      if (!res.ok) {
        console.error(
          `Gagal mengambil halaman ${currentPage}. Status: ${res.status}`,
        );
        return null;
      }

      const responseData = await res.json();
      lastPage = responseData.last_page;

      // Cari user di dalam array 'data' pada halaman ini
      const foundUser = responseData.data.find(
        (member: any) => member.id === truckyId,
      );

      // Jika user ditemukan di halaman ini, langsung kembalikan datanya dan hentikan loop
      if (foundUser) {
        return foundUser;
      }

      // Jika tidak ketemu, lanjut ke halaman berikutnya
      currentPage++;
    } while (currentPage <= lastPage);

    // Jika sampai halaman terakhir tetap tidak ditemukan
    return null;
  } catch (error: any) {
    if (error?.digest === "DYNAMIC_SERVER_USAGE") {
      throw error;
    }
    console.error("Trucky API Error:", error);
    return null;
  }
}

export async function getCompanyMembersMap(
  companyId: number,
  forceRefresh: boolean = false,
) {
  const cacheKey = `trucky:members_map:${companyId}`;

  // 1. Cek Redis Cache terlebih dahulu untuk respons secepat kilat (kecuali jika forceRefresh diminta)
  if (!forceRefresh) {
    try {
      const { redis } = await import("@/lib/redis");
      if (redis) {
        const cached = await redis.get(cacheKey);
        if (cached) {
          return JSON.parse(cached);
        }
      }
    } catch (err) {
      // Abaikan jika Redis gagal, lanjut fetch live
    }
  }

  try {
    let currentPage = 1;
    let lastPage = 1;
    const membersMap: Record<number, any> = {};

    do {
      const res = await fetch(
        `https://e.truckyapp.com/api/v1/company/${companyId}/members?page=${currentPage}`,
        {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            "x-access-token": process.env.TRUCKY_API_KEY as string,
            "User-Agent": TRUCKY_USER_AGENT,
            Referer: "https://nismara.web.id",
            Origin: "https://nismara.web.id",
          },
          cache: "no-store",
        },
      );

      if (!res.ok) break;

      const responseData = await res.json();
      lastPage = responseData.last_page || 1;

      // Masukkan semua member ke dalam object (Dictionary) dengan truckyId sebagai kunci
      responseData.data?.forEach((member: any) => {
        if (member.id) {
          membersMap[Number(member.id)] = member;
        }
      });

      currentPage++;
    } while (currentPage <= lastPage);

    // 2. Simpan ke Redis selama 5 menit (300 detik) jika data berhasil didapatkan
    if (Object.keys(membersMap).length > 0) {
      try {
        const { redis } = await import("@/lib/redis");
        if (redis) {
          await redis.set(cacheKey, JSON.stringify(membersMap), "EX", 300);
        }
      } catch (err) {
        // Abaikan error penyimpanan Redis
      }
    }

    return membersMap;
  } catch (error: any) {
    if (error?.digest === "DYNAMIC_SERVER_USAGE") {
      throw error;
    }
    console.error("Trucky Map Error:", error);
    return {};
  }
}

export async function getCompanyDetails(companyId: string | number) {
  try {
    const res = await fetch(
      `https://e.truckyapp.com/api/v1/company/${companyId}`,
      {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          "x-access-token": process.env.TRUCKY_API_KEY as string,
          "User-Agent": TRUCKY_USER_AGENT,
          Referer: "https://nismara.web.id",
          Origin: "https://nismara.web.id",
        },
        next: { revalidate: 1800 }, // Cache 30 menit
      },
    );

    if (!res.ok) return null;
    return await res.json();
  } catch (error) {
    console.error("Error fetching Company Details:", error);
    return null;
  }
}

export async function getMonthlyStats(companyId: string | number) {
  try {
    const res = await fetch(
      `https://e.truckyapp.com/api/v1/company/${companyId}/stats/monthly`,
      {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          "x-access-token": process.env.TRUCKY_API_KEY as string,
          "User-Agent": TRUCKY_USER_AGENT,
          Referer: "https://nismara.web.id",
          Origin: "https://nismara.web.id",
        },
        next: { revalidate: 3600 }, // Cache 1 jam
      },
    );

    if (!res.ok) return null;
    return await res.json();
  } catch (error) {
    console.error("Error fetching Monthly Stats:", error);
    return null;
  }
}

export async function getJobDetails(jobId: string | number) {
  try {
    const res = await fetch(`https://e.truckyapp.com/api/v1/job/${jobId}`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        "x-access-token": process.env.TRUCKY_API_KEY as string,
        "User-Agent": TRUCKY_USER_AGENT,
      },
      next: { revalidate: 3600 }, // Cache 1 jam
    });

    if (!res.ok) return null;
    return await res.json();
  } catch (error) {
    console.error("Error fetching Job Details:", error);
    return null;
  }
}

/**
 * Mengambil log kejadian (collision, fined) selama pekerjaan berlangsung
 */
export async function getJobEvents(jobId: string | number) {
  try {
    const res = await fetch(
      `https://e.truckyapp.com/api/v1/job/${jobId}/events`,
      {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          "x-access-token": process.env.TRUCKY_API_KEY as string,
          "User-Agent": TRUCKY_USER_AGENT,
        },
        next: { revalidate: 3600 },
      },
    );

    if (!res.ok) return [];
    return await res.json();
  } catch (error) {
    console.error("Error fetching Job Events:", error);
    return [];
  }
}

/**
 * Helper untuk mengambil keduanya sekaligus (Detail & Events)
 */
export async function getTruckyFullJobData(jobId: string | number) {
  const [details, events] = await Promise.all([
    getJobDetails(jobId),
    getJobEvents(jobId),
  ]);

  return { details, events };
}

/**
 * Mengambil detail Job Trucky secara LIVE tanpa cache (khusus verifikasi dispatch Storing Unit).
 */
export async function getLiveTruckyJob(jobId: string | number): Promise<any | null> {
  const cleanId = String(jobId ?? "").trim().replace(/^#/, "");
  if (!/^\d+$/.test(cleanId)) return null;
  try {
    const res = await fetch(`${TRUCKY_BASE_URL}/api/v1/job/${cleanId}`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "x-access-token": process.env.TRUCKY_API_KEY as string,
        "User-Agent": TRUCKY_USER_AGENT,
        Referer: "https://nismara.web.id",
        Origin: "https://nismara.web.id",
      },
      cache: "no-store",
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (error) {
    console.error("[getLiveTruckyJob] Error:", error);
    return null;
  }
}
