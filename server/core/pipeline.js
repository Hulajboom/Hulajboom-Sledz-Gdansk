import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SourceError } from './errors.js';
import { acquireLock } from './lock.js';
import { normalizeActivity, rejectionReason } from './normalize.js';
import { compareText } from './text.js';
import { isHttpUrl } from './values.js';

export const SOURCES_DIR = path.resolve(import.meta.dirname, '../sources');
const SOURCE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SOURCE_TIMEOUT_MS = 15 * 60_000;

/**
 * @typedef {object} Adapter kontrakt: SPEC §2
 * @property {string} id
 * @property {string} name
 * @property {string} homepage
 * @property {(ctx: { http: import('./http.js').Http, now: Date }) => Promise<import('./normalize.js').RawActivity[]>} fetch
 * @property {(payload: any, ctx: { now: Date }) => any} parse
 * @property {boolean} [enabled] `false`: adapter zostaje w repozytorium, ale nic go nie wywołuje
 *   (ani `npm run scrape`, ani odświeżanie w tle). Domyślnie `true`.
 * @property {string} [disabledReason] krótki powód wyłączenia, pokazywany w `/api/sources`
 *
 * @typedef {{ id: string, name: string, homepage: string, reason: string | null }} DisabledSource
 *
 * @typedef {{ file: string, message: string }} AdapterError
 *
 * @typedef {import('./store.js').SourceResult & {
 *   fetched: number, reasons: Record<string, number>,
 * }} PipelineResult
 */

/**
 * Wczytuje `server/sources/*.js` (bez podkatalogów) i sortuje adaptery według id.
 * Niepoprawny plik trafia do `errors`, a pozostałe działają. Przy powtórzonym id zostaje
 * pierwszy plik według nazwy. Adapter z `enabled: false` trafia do `disabled`: nie ma go
 * w `adapters`, więc nie wywołuje go ani pobieranie z CLI, ani odświeżanie w tle.
 *
 * @param {string} [dir]
 * @returns {Promise<{ adapters: Adapter[], disabled: DisabledSource[], errors: AdapterError[] }>}
 */
export async function discoverSources(dir = SOURCES_DIR) {
  const files = (await readdir(dir)).filter((name) => name.endsWith('.js')).sort(compareText);
  const adapters = [];
  const disabled = [];
  const errors = [];

  for (const file of files) {
    try {
      const { default: adapter } = await import(pathToFileURL(path.join(dir, file)).href);
      checkAdapter(adapter);
      if ([...adapters, ...disabled].some(({ id }) => id === adapter.id)) {
        throw new Error(`id „${adapter.id}” jest już używane`);
      }
      if (adapter.enabled === false) {
        const { id, name, homepage, disabledReason = null } = adapter;
        disabled.push({ id, name, homepage, reason: disabledReason });
      } else {
        adapters.push(adapter);
      }
    } catch (err) {
      errors.push({ file, message: err?.message ?? String(err) });
    }
  }
  const byId = (a, b) => compareText(a.id, b.id);
  return { adapters: adapters.sort(byId), disabled: disabled.sort(byId), errors };
}

function checkAdapter(adapter) {
  const requirements = [
    [SOURCE_ID.test(adapter?.id), 'id (małe litery bez polskich znaków, cyfry i łączniki)'],
    [typeof adapter?.name === 'string' && adapter.name.trim() !== '', 'name'],
    [isHttpUrl(adapter?.homepage), 'homepage (adres http lub https)'],
    [typeof adapter?.fetch === 'function', 'fetch()'],
    [typeof adapter?.parse === 'function', 'parse()'],
    [adapter?.enabled === undefined || typeof adapter.enabled === 'boolean', 'enabled (true albo false)'],
    [adapter?.disabledReason === undefined || typeof adapter.disabledReason === 'string', 'disabledReason (tekst)'],
  ];
  const missing = requirements.filter(([ok]) => !ok).map(([, field]) => field);
  if (missing.length > 0) throw new Error(`brak lub niepoprawne pole: ${missing.join(', ')}`);
}

/**
 * Pobiera źródła → normalizuje → uzupełnia miejsca → zapisuje. `store` deduplikuje rekordy.
 *
 * - Błąd albo zawieszenie jednego źródła nie wpływa na inne. Każde ma limit 15 minut,
 *   a po jego przekroczeniu nie może już wysyłać zapytań.
 * - Blokada obejmuje cały przebieg, więc serwer i CLI nie pobierają danych jednocześnie.
 *   Gdy jest zajęta, kończymy ze statusem `busy`. Po jej zdobyciu wczytujemy najnowszy plik.
 * - `dryRun` nie używa blokady, geokodera ani dysku.
 * - Bez adapterów nic się nie dzieje i nic nie jest zapisywane.
 * - Plik, który się nie wczytał, oznacza błąd źródła o id równym nazwie pliku, o ile takie
 *   źródło ma już dane. Jego rekordy zostają. Dane usuniętych adapterów kasujemy tylko przy
 *   pełnym odświeżaniu i tylko wtedy, gdy wszystkie pliki wczytały się poprawnie.
 *
 * @param {object} options
 * @param {ReturnType<typeof import('./store.js').createStore>} options.store
 * @param {import('./http.js').Http} options.http
 * @param {ReturnType<typeof import('./geocode.js').createActivityGeocoder>} options.geocoder
 * @param {{ adapters: Adapter[], errors: AdapterError[] }} options.sources wynik `discoverSources()`
 * @param {string | null} [options.only] id jednego źródła; domyślnie wszystkie
 * @param {string | null} [options.lockFile] `null` = bez blokady (tylko dane w pamięci)
 * @param {() => Date} [options.now]
 * @returns {Promise<{
 *   status: 'done' | 'busy' | 'no-adapters',
 *   results: PipelineResult[],
 *   statuses: import('./store.js').SourceStatus[],
 *   geocoding: { lookups: number, error: Error | null } | null,
 * }>} przy `dryRun` `statuses` jest puste
 */
export async function runPipeline({
  store, http, geocoder, sources, only = null, dryRun = false, lockFile = null,
  now = () => new Date(), sourceTimeoutMs = SOURCE_TIMEOUT_MS, logger = console,
}) {
  const adapters = sources.adapters.filter(({ id }) => !only || id === only);
  const summary = (status, details = {}) => ({ status, results: [], statuses: [], geocoding: null, ...details });
  if (adapters.length === 0) return summary('no-adapters');

  const fetchAll = () => Promise.all(
    adapters.map((adapter) => runSource(adapter, { http, now: now(), timeoutMs: sourceTimeoutMs })),
  );
  if (dryRun) return summary('done', { results: await fetchAll() });

  const lock = lockFile ? await acquireLock(lockFile) : null;
  if (lockFile && !lock) return summary('busy');
  try {
    await store.load();
    const fetched = await fetchAll();
    const { results, geocoding } = await locateResults(fetched, { geocoder, now: now() });
    for (const { source, error } of results) {
      if (error) logger.error(`Źródło ${source.id}: ${describeError(error)}`);
    }
    if (geocoding.error) logger.error(`Geokodowanie przerwane: ${describeError(geocoding.error)}`);

    if (lock && !await lock.isHeld()) {
      throw new Error('Inny proces przejął blokadę danych, dlatego nic nie zapisano.');
    }
    const broken = only ? [] : brokenSources(sources.errors, store);
    const knownIds = !only && sources.errors.length === 0 ? adapters.map(({ id }) => id) : null;
    const statuses = await store.applyResults([...results, ...broken], { now: now(), knownIds });
    return summary('done', { results, statuses, geocoding });
  } finally {
    await lock?.release();
  }
}

/** Opis do logu: kod i komunikat bez śladu stosu. */
export function describeError(error) {
  return [error?.code, error?.message ?? String(error)].filter(Boolean).join(': ');
}

function brokenSources(errors, store) {
  const known = store.getStatus().sources;
  return errors.flatMap(({ file }) => {
    const source = known.find(({ id }) => id === path.basename(file, '.js'));
    return source
      ? [{ source, activities: null, rejected: 0, error: new SourceError('INVALID_ADAPTER') }]
      : [];
  });
}

/** @returns {Promise<PipelineResult>} nigdy nie zgłasza wyjątku */
async function runSource(adapter, { http, now, timeoutMs }) {
  const { id, name, homepage } = adapter;
  const source = { id, name, homepage };
  try {
    const raw = await fetchWithTimeout(adapter, { http, now, timeoutMs });
    if (!Array.isArray(raw)) throw new SourceError('INVALID_RESULT');
    const { activities, reasons } = normalizeAll(raw, { source, now });
    const allRejected = raw.length > 0 && activities.length === 0;
    return {
      source,
      fetched: raw.length,
      activities: allRejected ? null : activities,
      rejected: raw.length - activities.length,
      reasons,
      error: allRejected ? new SourceError('ALL_REJECTED') : null,
    };
  } catch (err) {
    const error = err instanceof Error ? err : new Error(String(err));
    return { source, fetched: 0, activities: null, rejected: 0, reasons: {}, error };
  }
}

async function fetchWithTimeout(adapter, { http, now, timeoutMs }) {
  let active = true;
  let timer;
  const guard = (method) => async (...args) => {
    if (!active) throw new SourceError('SOURCE_TIMEOUT');
    return http[method](...args);
  };
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new SourceError('SOURCE_TIMEOUT')), timeoutMs);
  });
  const guardedHttp = { get: guard('get'), getText: guard('getText'), getJson: guard('getJson') };

  try {
    // Kopia daty, żeby adapter nie zmienił wspólnego czasu.
    const work = Promise.resolve().then(() => adapter.fetch({ http: guardedHttp, now: new Date(now) }));
    return await Promise.race([work, timeout]);
  } finally {
    active = false;
    clearTimeout(timer);
  }
}

/** Błędny rekord nie przerywa pozostałych. Drugi rekord z tym samym id odrzucamy. */
function normalizeAll(raw, context) {
  const activities = new Map();
  const reasons = {};
  for (const item of raw) {
    let activity = null;
    let reason;
    try {
      reason = rejectionReason(item, context);
      activity = normalizeActivity(item, context);
    } catch {
      reason = 'INVALID_RECORD';
    }
    if (activity && activities.has(activity.id)) reason = 'DUPLICATE_ID';
    if (reason) reasons[reason] = (reasons[reason] ?? 0) + 1;
    else activities.set(activity.id, activity);
  }
  return { activities: [...activities.values()], reasons };
}

/** Błąd geokodera nie może zmarnować pobranych danych. */
async function locateResults(results, { geocoder, now }) {
  const all = results.flatMap(({ activities }) => activities ?? []);
  try {
    const { activities, lookups, error } = await geocoder.locate(all, { now });
    const byId = new Map(activities.map((activity) => [activity.id, activity]));
    return {
      results: results.map((result) => ({
        ...result,
        activities: result.activities?.map(({ id }) => byId.get(id)) ?? null,
      })),
      geocoding: { lookups, error },
    };
  } catch (error) {
    return { results, geocoding: { lookups: 0, error } };
  }
}
