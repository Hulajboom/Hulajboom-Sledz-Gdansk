import { stat } from 'node:fs/promises';
import path from 'node:path';
import { dedupe } from './dedupe.js';
import { publicErrorMessage, SourceError } from './errors.js';
import { isFinished } from './filter.js';
import { readJson, setAside, writeJson } from './jsonFile.js';
import { compareText } from './text.js';
import { msToIso, parseIso } from './time.js';
import { isHttpUrl } from './values.js';

export const SNAPSHOT_FILE = path.resolve(import.meta.dirname, '../../data/cache/activities.json');
export const SCHEMA_VERSION = 1;
/**
 * Godziny otwarcia starsze niż 3 dni (źródło od tego czasu się nie pobrało) uznajemy za nieznane:
 * mogły się zmienić, a komunikaty o zamknięciu przychodzą z tego samego źródła. Odświeżanie
 * co 3 h i strony filii raz na dobę dają dość prób przed tym progiem.
 */
export const MAX_OPENING_HOURS_AGE_MS = 3 * 24 * 3600_000;

/**
 * @typedef {import('./normalize.js').Activity} Activity
 *
 * @typedef {object} SourceStatus
 * @property {string} id
 * @property {string} name
 * @property {string} homepage
 * @property {boolean} ok wynik ostatniej próby
 * @property {string | null} lastSuccess
 * @property {string} lastAttempt
 * @property {number} count liczba przechowywanych rekordów (po błędzie: ostatnich dobrych)
 * @property {number} rejected liczba rekordów odrzuconych w ostatniej próbie
 * @property {string | null} lastError komunikat bezpieczny do pokazania
 *
 * @typedef {object} SourceResult wynik jednego źródła z pipeline
 * @property {{ id: string, name: string, homepage: string }} source
 * @property {Activity[] | null} activities `null` po błędzie
 * @property {number} rejected
 * @property {Error | null} error
 *
 * @typedef {object} Snapshot
 * @property {1} schemaVersion
 * @property {string} savedAt
 * @property {Record<string, { status: SourceStatus, activities: Activity[] }>} sources
 *   rekordy każdego źródła przed deduplikacją
 */

/**
 * Dane w pamięci i na dysku.
 *
 * - Rekordy przechowujemy osobno dla każdego źródła, a deduplikujemy przy zmianie danych.
 *   Dzięki temu błąd albo odświeżenie jednego źródła nie zmienia rekordów pozostałych.
 * - Po błędzie źródła zostają jego ostatnie dobre rekordy. Pusty wynik też jest błędem,
 *   jeśli źródło miało już rekordy.
 * - Uszkodzonego pliku ani pliku z inną wersją schematu nie wczytujemy i nie nadpisujemy
 *   pustymi danymi. Przed zapisem rekordów odsuwamy go na bok jako `*.tmp`.
 * - Plik na dysku zastępuje dane w pamięci tylko wtedy, gdy ma nowsze `savedAt`.
 *
 * @param {{ file?: string | null, logger?: Pick<Console, 'error'> }} [options]
 *   `file: null` oznacza dane tylko w pamięci
 */
export function createStore({ file = null, logger = console } = {}) {
  /** @type {Snapshot | null} */
  let snapshot = null;
  /** @type {Activity[]} */
  let activities = [];
  let fileVersion = null;
  /** @type {'ok' | 'missing' | 'corrupt' | 'unsupported'} */
  let fileStatus = 'missing';

  function replaceSnapshot(next) {
    const all = sortedEntries(next).flatMap((entry) => entry.activities);
    // Najpierw deduplikacja, żeby jej błąd nie zostawił niespójnych danych.
    activities = dedupe(all);
    snapshot = next;
  }

  /**
   * Wczytuje plik, jeśli jest nowszy niż dane w pamięci.
   * @returns {Promise<{ status: typeof fileStatus, changed: boolean }>}
   */
  async function load() {
    if (!file) return { status: 'missing', changed: false };
    // Wersję odczytujemy przed treścią, żeby nie przegapić zapisu między tymi operacjami.
    const version = await getFileVersion(file);
    const { status, data } = await readJson(file);
    fileStatus = status === 'ok' ? validateSnapshot(data) : status;
    fileVersion = version;

    if (fileStatus === 'corrupt') logger.error('Plik activities.json jest uszkodzony. Nie wczytano go ani nie zmieniono.');
    if (fileStatus === 'unsupported') logger.error('Plik activities.json ma inną wersję schematu. Nie wczytano go ani nie zmieniono.');
    const isNewer = fileStatus === 'ok' && (!snapshot || parseIso(data.savedAt) > parseIso(snapshot.savedAt));
    if (isNewer) replaceSnapshot(data);
    return { status: fileStatus, changed: isNewer };
  }

  /** Wczytuje plik tylko wtedy, gdy zmienił się od ostatniego razu (np. po `npm run scrape`). */
  async function reloadIfChanged() {
    if (!file || await getFileVersion(file) === fileVersion) return false;
    return (await load()).changed;
  }

  /**
   * Zapisuje wyniki źródeł w pamięci i na dysku. Przed wywołaniem zdobądź blokadę
   * i wywołaj `load()`, żeby nie cofnąć zmian innego procesu (robi to pipeline).
   *
   * @param {SourceResult[]} results
   * @param {{ now: Date, knownIds?: string[] | null }} options `knownIds`: pełna lista
   *   istniejących źródeł. Dane pozostałych usuwamy.
   * @returns {Promise<SourceStatus[]>} statusy źródeł z `results`
   */
  async function applyResults(results, { now, knownIds = null }) {
    const previous = snapshot?.sources ?? {};
    const sources = Object.fromEntries(
      Object.entries(previous).filter(([id]) => !knownIds || knownIds.includes(id)),
    );
    for (const result of results) sources[result.source.id] = mergeResult(previous[result.source.id], result, now);

    // Czas zapisu zawsze rośnie, nawet w tej samej sekundzie albo po cofnięciu zegara systemu.
    const savedAt = Math.max(now.getTime(), snapshot ? parseIso(snapshot.savedAt) + 1000 : 0);
    const next = {
      schemaVersion: SCHEMA_VERSION,
      savedAt: msToIso(savedAt),
      sources: Object.fromEntries(Object.entries(sources).sort(([a], [b]) => compareText(a, b))),
    };
    replaceSnapshot(next);
    await save(next);
    return results.map(({ source }) => ({ ...sources[source.id].status }));
  }

  async function save(next) {
    if (!file) return;
    if (fileStatus === 'corrupt' || fileStatus === 'unsupported') {
      const isEmpty = Object.values(next.sources).every((entry) => entry.activities.length === 0);
      if (isEmpty) {
        logger.error('Nie zapisano activities.json: brak rekordów, a obecnego pliku nie można wczytać.');
        return;
      }
      logger.error(`Poprzedni plik activities.json zachowano jako ${await setAside(file)}.`);
    }
    await writeJson(file, next);
    fileStatus = 'ok';
    fileVersion = await getFileVersion(file);
  }

  return {
    load,
    reloadIfChanged,
    applyResults,

    /**
     * Aktywności po deduplikacji, bez zakończonych wydarzeń. Traktuj je jako tylko do odczytu.
     * Zbyt stare godziny otwarcia (`MAX_OPENING_HOURS_AGE_MS`) mają tu wartość `null`;
     * zapisane dane się nie zmieniają.
     * @param {Date} now
     * @returns {Activity[]}
     */
    getActivities(now) {
      return activities
        .filter((activity) => !isFinished(activity, now))
        .map((activity) => (hasStaleHours(activity, now) ? { ...activity, openingHours: null } : activity));
    },

    /** @returns {{ lastUpdated: string | null, sources: SourceStatus[] }} */
    getStatus() {
      const sources = snapshot ? sortedEntries(snapshot).map(({ status }) => ({ ...status })) : [];
      const times = sources.map(({ lastSuccess }) => lastSuccess).filter(Boolean);
      const latest = times.length > 0 ? Math.max(...times.map(parseIso)) : null;
      return { lastUpdated: msToIso(latest), sources };
    },

    /**
     * Czy trzeba odświeżyć dane. Liczy się ostatnia próba każdego źródła, więc źródło z błędem
     * nie jest odpytywane przy każdym uruchomieniu serwera.
     *
     * @param {string[]} ids źródła, które powinny mieć dane
     * @param {{ now: Date, maxAgeMs: number }} options
     */
    isStale(ids, { now, maxAgeMs }) {
      return ids.some((id) => {
        const lastAttempt = parseIso(snapshot?.sources[id]?.status.lastAttempt);
        return lastAttempt === null || now.getTime() - lastAttempt >= maxAgeMs;
      });
    },
  };
}

function hasStaleHours({ openingHours, source }, now) {
  if (openingHours === null) return false;
  const fetchedAt = parseIso(source?.fetchedAt);
  return fetchedAt === null || now.getTime() - fetchedAt > MAX_OPENING_HOURS_AGE_MS;
}

function sortedEntries({ sources }) {
  return Object.keys(sources).sort(compareText).map((id) => sources[id]);
}

/** @returns {string | null} `null`, gdy pliku nie ma */
async function getFileVersion(file) {
  try {
    const { mtimeNs, size, ino } = await stat(file, { bigint: true });
    return `${mtimeNs}-${size}-${ino}`;
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

function mergeResult(previous, { source, activities, rejected, error }, now) {
  const isEmptied = !error && activities.length === 0 && previous?.activities.length > 0;
  const failure = isEmptied ? new SourceError('EMPTY_RESULT') : error;
  const kept = failure ? previous?.activities ?? [] : activities;
  const lastAttempt = msToIso(now);
  return {
    status: {
      id: source.id,
      name: source.name,
      homepage: source.homepage,
      ok: !failure,
      lastSuccess: failure ? previous?.status.lastSuccess ?? null : lastAttempt,
      lastAttempt,
      count: kept.length,
      rejected,
      lastError: failure ? publicErrorMessage(failure) : null,
    },
    activities: kept,
  };
}

function validateSnapshot(data) {
  if (data === null || typeof data !== 'object' || !Number.isInteger(data.schemaVersion)) return 'corrupt';
  if (data.schemaVersion !== SCHEMA_VERSION) return 'unsupported';
  const { savedAt, sources } = data;
  const isValid = parseIso(savedAt) !== null && sources !== null && typeof sources === 'object'
    && Object.entries(sources).every(([id, entry]) => isValidEntry(id, entry));
  return isValid ? 'ok' : 'corrupt';
}

function isValidEntry(id, entry) {
  const { status, activities } = entry ?? {};
  return status?.id === id && typeof status.name === 'string' && parseIso(status.lastAttempt) !== null
    && (status.lastSuccess === null || parseIso(status.lastSuccess) !== null)
    && Array.isArray(activities) && activities.every(isValidActivity);
}

/** Sprawdza pola, bez których filtrowanie i deduplikacja by się nie udały. */
function isValidActivity(activity) {
  const isTimeOrNull = (value) => value === null || parseIso(value) !== null;
  return typeof activity?.id === 'string' && typeof activity.title === 'string'
    && ['event', 'place'].includes(activity.kind)
    && isTimeOrNull(activity.start) && isTimeOrNull(activity.end)
    && isHttpUrl(activity.source?.url) && typeof activity.source.name === 'string'
    && Boolean(activity.price) && Boolean(activity.access)
    && Array.isArray(activity.alsoIn) && Array.isArray(activity.audience)
    && (activity.openingHours === null || Array.isArray(activity.openingHours));
}
