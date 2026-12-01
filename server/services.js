import path from 'node:path';
import { createActivityGeocoder, createUserGeocoder } from './core/geocode.js';
import { createOfflineHttp, http as sharedHttp } from './core/http.js';
import { discoverSources, runPipeline } from './core/pipeline.js';
import { loadDistricts, loadVenues } from './core/places.js';
import { createStore, SNAPSHOT_FILE } from './core/store.js';
import { createScheduler, REFRESH_INTERVAL_MS } from './scheduler.js';

const CACHE_DIR = path.dirname(SNAPSHOT_FILE);
export const GEOCODE_CACHE_FILE = path.join(CACHE_DIR, 'geocode.json');
export const LOCK_FILE = path.join(CACHE_DIR, 'activities.lock.tmp');

/**
 * Zależności tras. Trasa odczytuje je przy każdym żądaniu:
 * `const { store, now } = req.app.locals.services;`
 * Nie importuje wspólnego `http` ani nie tworzy własnego `store`, więc w testach można podać
 * inne zależności: `createApp({ store, http, now })`.
 *
 * @typedef {object} Services
 * @property {ReturnType<typeof createStore>} store
 * @property {import('./core/http.js').Http} http
 * @property {import('./core/places.js').District[]} districts
 * @property {ReturnType<typeof createUserGeocoder>} userGeocoder
 * @property {() => Date} now
 */

/**
 * Domyślne zależności `createApp()`: pusty `store` w pamięci i wyłączona sieć.
 * Tylko czyta `data/districts.json`, niczego nie zapisuje.
 *
 * @param {Partial<Services>} [overrides]
 * @returns {Promise<Services>}
 */
export async function createServices(overrides = {}) {
  const http = overrides.http ?? createOfflineHttp();
  const districts = overrides.districts ?? await loadDistricts();
  return {
    store: createStore(),
    userGeocoder: createUserGeocoder({ http, districts }),
    now: () => new Date(),
    ...overrides,
    http,
    districts,
  };
}

/**
 * Prawdziwe zależności, których używają tylko serwer uruchomiony bezpośrednio i CLI.
 * Samo utworzenie nie łączy się z siecią i niczego nie zapisuje.
 *
 * @returns {Promise<Services & {
 *   sources: Awaited<ReturnType<typeof discoverSources>>,
 *   run: (options?: { only?: string | null, dryRun?: boolean }) => ReturnType<typeof runPipeline>,
 * }>}
 */
export async function createLiveServices() {
  const [districts, venues, sources] = await Promise.all([loadDistricts(), loadVenues(), discoverSources()]);
  const services = await createServices({
    http: sharedHttp,
    districts,
    store: createStore({ file: SNAPSHOT_FILE }),
  });
  const geocoder = createActivityGeocoder({
    http: sharedHttp, venues, districts, cacheFile: GEOCODE_CACHE_FILE,
  });
  const { store, http } = services;
  const run = (options = {}) => runPipeline({ store, http, geocoder, sources, lockFile: LOCK_FILE, ...options });
  return { ...services, sources, run };
}

/**
 * @param {Awaited<ReturnType<typeof createLiveServices>>} services
 */
export function createDataScheduler({ store, sources, run }) {
  const ids = sources.adapters.map(({ id }) => id);
  return createScheduler({
    run,
    // Bez adapterów nie ma czego odświeżać.
    isStale: () => store.isStale(ids, { now: new Date(), maxAgeMs: REFRESH_INTERVAL_MS }),
    reload: () => store.reloadIfChanged(),
  });
}
