/**
 * One-time idempotent backfill script for `fleets.lastLocation`.
 * Usage:
 *   node --loader tsx scripts/backfill_fleet_locations.ts --dry-run
 *   node --loader tsx scripts/backfill_fleet_locations.ts
 */
import fs from "fs";
import path from "path";
import { MongoClient } from "mongodb";

function loadEnv(file: string) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnv(path.join(process.cwd(), ".env.local"));
loadEnv(path.join(process.cwd(), ".env"));

const isDryRun = process.argv.includes("--dry-run");
const forceAll = process.argv.includes("--force");

function norm(s: string | null | undefined): string {
  return String(s || "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

async function run() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not configured");

  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db();

  // Preload cities map per game (prefer official non-mod cities)
  const cities = await db.collection("cities").find({}).toArray();
  const cityLookup = new Map<string, any>();
  for (const c of cities) {
    const key = `${c.game}:${norm(c.real_name)}`;
    const existing = cityLookup.get(key);
    const isMod = Boolean(c.mod && String(c.mod).trim());
    const existingMod = Boolean(existing?.mod && String(existing.mod).trim());
    if (!existing || (!isMod && existingMod)) {
      cityLookup.set(key, c);
    }
  }

  const fleets = await db.collection("fleets").find({}).toArray();
  let fromJobHistory = 0;
  let fromDefaultHq = 0;
  let skippedExisting = 0;

  for (const fleet of fleets) {
    if (!forceAll && fleet.lastLocation?.cityName) {
      skippedExisting++;
      continue;
    }

    const gameId = String(fleet.game_id || "1") === "2" ? "2" : "1";
    const latestJob = await db.collection("jobhistories").findOne(
      {
        status: "completed",
        destinationCity: { $exists: true, $ne: null },
        $or: [
          { "fleet_data.fleet_id": fleet._id },
          ...(fleet.id ? [{ vehicleId: String(fleet.id) }] : []),
        ],
      },
      {
        sort: { completedAt: -1, createdAt: -1 },
        projection: { destinationCity: 1, jobId: 1, completedAt: 1 },
      }
    );

    const hqCityName = gameId === "2" ? "Los Angeles" : "Hannover";
    const cityName = latestJob?.destinationCity
      ? String(latestJob.destinationCity).trim()
      : hqCityName;
    const meta = cityLookup.get(`${gameId}:${norm(cityName)}`);

    const lastLocation = {
      cityName: meta?.real_name || cityName,
      cityInGameId:
        (meta?.in_game_id && String(meta.in_game_id).trim().toLowerCase()) ||
        norm(cityName).replace(/[^a-z0-9]+/g, "_"),
      country: meta?.country ? String(meta.country) : gameId === "2" ? "California" : "Germany",
      dlc: meta?.dlc && String(meta.dlc).trim() ? String(meta.dlc).trim() : "Base Map",
      jobId: latestJob?.jobId ? String(latestJob.jobId) : null,
      updatedAt: latestJob?.completedAt ? new Date(latestJob.completedAt) : new Date(),
      source: latestJob ? "backfill" : "garage_default",
    };

    if (latestJob) fromJobHistory++;
    else fromDefaultHq++;

    if (!isDryRun) {
      await db
        .collection("fleets")
        .updateOne({ _id: fleet._id }, { $set: { lastLocation } });
    }
  }

  console.log(
    JSON.stringify(
      {
        dryRun: isDryRun,
        totalFleets: fleets.length,
        skippedExisting,
        fromJobHistory,
        fromDefaultHq,
      },
      null,
      2
    )
  );

  await client.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
