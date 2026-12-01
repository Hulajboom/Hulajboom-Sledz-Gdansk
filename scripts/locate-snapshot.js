/**
 * Dopisuje miejsca z data/venues.json do zapisanych wydarzeń. Nie łączy się z siecią
 * i nie zmienia czasu pobrania danych.
 *
 *   node scripts/locate-snapshot.js
 */
import path from 'node:path';
import { createActivityGeocoder } from '../server/core/geocode.js';
import { createOfflineHttp } from '../server/core/http.js';
import { readJson, writeJson } from '../server/core/jsonFile.js';
import { acquireLock } from '../server/core/lock.js';
import { loadDistricts, loadVenues } from '../server/core/places.js';
import { SCHEMA_VERSION, SNAPSHOT_FILE } from '../server/core/store.js';
import { msToIso, parseIso } from '../server/core/time.js';
import { LOCK_FILE } from '../server/services.js';

/**
 * @param {import('../server/core/store.js').Snapshot} snapshot
 * @param {{ venues: import('../server/core/places.js').Venue[],
 *   districts: import('../server/core/places.js').District[], now: Date }} options
 */
export async function locateSnapshot(snapshot, { venues, districts, now }) {
  // Bez zapytań: `maxLookups: 0` wyłącza geokodowanie, a `http` nie ma dostępu do sieci.
  const geocoder = createActivityGeocoder({ http: createOfflineHttp(), venues, districts, maxLookups: 0 });
  const sources = {};
  for (const [id, entry] of Object.entries(snapshot.sources)) {
    const { activities } = await geocoder.locate(entry.activities, { now });
    sources[id] = { ...entry, activities };
  }
  // Nowszy czas zapisu sprawia, że działający serwer wczyta plik. Czasy pobrania się nie zmieniają.
  return { ...snapshot, savedAt: msToIso(parseIso(snapshot.savedAt) + 1000), sources };
}

async function main() {
  const lock = await acquireLock(LOCK_FILE);
  if (!lock) throw new Error('Trwa pobieranie danych. Spróbuj ponownie za chwilę.');
  try {
    const { status, data } = await readJson(SNAPSHOT_FILE);
    if (status !== 'ok' || data.schemaVersion !== SCHEMA_VERSION) throw new Error('Nie można wczytać activities.json.');
    const [venues, districts] = await Promise.all([loadVenues(), loadDistricts()]);
    const next = await locateSnapshot(data, { venues, districts, now: new Date() });
    if (!await lock.isHeld()) throw new Error('Inny proces przejął blokadę. Nic nie zapisano.');
    await writeJson(SNAPSHOT_FILE, next);
    const all = Object.values(next.sources).flatMap(({ activities }) => activities);
    console.log(`Współrzędne ma ${all.filter(({ lat }) => lat !== null).length} z ${all.length} rekordów.`);
  } finally {
    await lock.release();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  try {
    await main();
  } catch (err) {
    console.error(`Nie udało się uzupełnić miejsc: ${err.message}`);
    process.exitCode = 1;
  }
}
