import { inferIndoor } from './classify.js';
import { ApiError, HttpError } from './errors.js';
import { activityTarget, isInTricity, matchingHits, queryTarget, singleHit } from './geocodeMatch.js';
import { haversineKm } from './geo.js';
import { readJson, setAside, writeJson } from './jsonFile.js';
import { findDistricts } from './places.js';
import { compareText, fold, nameKey } from './text.js';
import { DAY_MS, msToIso, parseIso } from './time.js';
import { isPoint } from './values.js';

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const ATTRIBUTION = '© autorzy OpenStreetMap (ODbL), https://www.openstreetmap.org/copyright';
const CACHE_VERSION = 1;
const MISS_TTL_MS = 14 * DAY_MS;
const MAX_LOOKUPS_PER_RUN = 100;
/** Większa odległość między punktem wydarzenia a miejscem z bazy oznacza inne miejsce. */
const OTHER_PLACE_KM = 0.3;

const USER_CACHE_TTL_MS = 10 * 60_000;
const USER_CACHE_SIZE = 200;
const MAX_PENDING_USER_LOOKUPS = 5;
const MIN_LOOKUP_LENGTH = 4;
const MAX_USER_RESULTS = 5;

/**
 * Wyszukiwanie w Nominatim. `core/http.js` pilnuje robots.txt i limitu 1 zapytania na sekundę.
 * Wyłączamy ogólny cache HTTP, bo geokodery mają własne, a zapytanie może pochodzić od użytkownika.
 */
async function searchNominatim(http, target) {
  const params = new URLSearchParams({
    q: target.query,
    format: 'jsonv2',
    countrycodes: 'pl',
    addressdetails: '1',
    namedetails: '1',
    limit: String(MAX_USER_RESULTS),
    'accept-language': 'pl',
  });
  const results = await http.getJson(`${NOMINATIM_URL}?${params}`, { ttlMs: 0 });
  if (!Array.isArray(results)) throw new HttpError('INVALID_JSON', 'Nominatim zwrócił nieoczekiwane dane.');
  return matchingHits(results, target);
}

/**
 * Geokoder pipeline: venues.json → zapisany cache → Nominatim.
 *
 * - Cache trafia do repozytorium, dlatego zawiera tylko adresy i miejsca ze źródeł.
 *   Nigdy nie przechodzą przez niego zapytania użytkowników (patrz `createUserGeocoder`).
 * - Brak wyniku pamiętamy przez 14 dni. Błędów (też zakazu w robots.txt) nie zapisujemy.
 * - Pierwszy błąd kończy zapytania w tym przebiegu. Pozycje zostają bez współrzędnych.
 * - Uszkodzony plik cache odsuwamy na bok dopiero przy zapisie nowych wyników.
 *
 * @param {object} options
 * @param {import('./http.js').Http} options.http
 * @param {import('./places.js').Venue[]} options.venues
 * @param {import('./places.js').District[]} options.districts
 * @param {string | null} [options.cacheFile] `null` = bez zapisu na dysku
 */
export function createActivityGeocoder({
  http, venues, districts, cacheFile = null, maxLookups = MAX_LOOKUPS_PER_RUN, logger = console,
}) {
  const isDistrict = makeDistrictCheck(districts);

  async function loadCache() {
    const { status, data } = cacheFile ? await readJson(cacheFile) : { status: 'missing', data: null };
    const isValid = data?.version === CACHE_VERSION && data.entries !== null && typeof data.entries === 'object';
    if (status === 'missing' || isValid) return { entries: { ...data?.entries }, damaged: false };
    logger.error('Cache geokodowania jest uszkodzony. Pomijam go.');
    return { entries: {}, damaged: true };
  }

  async function saveCache({ entries, damaged }) {
    if (!cacheFile) return;
    if (damaged) logger.error(`Uszkodzony cache geokodowania zachowano jako ${await setAside(cacheFile)}.`);
    const sorted = Object.entries(entries).sort(([a], [b]) => compareText(a, b));
    await writeJson(cacheFile, {
      version: CACHE_VERSION, attribution: ATTRIBUTION, entries: Object.fromEntries(sorted),
    });
  }

  return {
    /**
     * Uzupełnia miejsca i współrzędne. Nie zmienia danych wejściowych.
     *
     * @param {import('./normalize.js').Activity[]} activities
     * @param {{ now: Date }} context
     * @returns {Promise<{ activities: import('./normalize.js').Activity[], lookups: number, error: Error | null }>}
     */
    async locate(activities, { now }) {
      const cache = await loadCache();
      const located = [];
      let lookups = 0;
      let changed = false;
      let error = null;

      for (const activity of activities) {
        const known = applyVenue(activity, venues);
        // Tytuł miejsca stałego jest jego nazwą.
        const venueName = known.venueName ?? (known.kind === 'place' ? known.title : null);
        const target = known.lat === null
          ? activityTarget({ venueName, address: known.address }, isDistrict)
          : null;
        let point = target ? readEntry(cache.entries[target.key], now) : null;

        if (target && point === undefined && !error && lookups < maxLookups) {
          lookups += 1;
          try {
            point = singleHit(await searchNominatim(http, target));
            cache.entries[target.key] = makeEntry(point, now);
            changed = true;
          } catch (err) {
            error = err;
          }
        }
        located.push(point ? { ...known, lat: point.lat, lon: point.lon } : known);
      }

      if (changed) await saveCache(cache);
      return { activities: located, lookups, error };
    },
  };
}

function makeDistrictCheck(districts) {
  const names = new Set(districts.flatMap(({ name, aliases }) => [name, ...aliases]).map(nameKey));
  return (text) => names.has(nameKey(text));
}

/** @returns punkt, `null` dla ważnego wpisu „brak wyniku” albo `undefined`, gdy trzeba zapytać */
function readEntry(entry, now) {
  if (isPoint(entry) && isInTricity(entry)) return { lat: entry.lat, lon: entry.lon };
  return entry?.miss === true && parseIso(entry.expiresAt) > now.getTime() ? null : undefined;
}

function makeEntry(hit, now) {
  return hit
    ? { lat: hit.lat, lon: hit.lon, osmUrl: hit.osmUrl }
    : { miss: true, expiresAt: msToIso(now.getTime() + MISS_TTL_MS) };
}

/**
 * Łączy aktywność z miejscem z `venues.json` po id, nazwie lub nazwie dodatkowej. Kilka
 * pasujących miejsc, inny adres albo odległy punkt oznaczają brak dopasowania. Nieznane
 * `venueId` usuwamy. Uzupełniamy tylko puste pola. Pochodzą z wpisu wskazanego przez
 * `venueId`, który ma własny `sourceUrl`.
 *
 * @param {import('./normalize.js').Activity} activity
 * @param {import('./places.js').Venue[]} venues
 */
export function applyVenue(activity, venues) {
  const venue = findVenue(activity, venues);
  if (!venue) return { ...activity, venueId: null };

  const { title, description, venueName } = activity;
  const texts = { title, description, venueName };
  // Wartość ustaloną z tekstu liczymy ponownie razem z miejscem, żeby wykryć sprzeczność.
  const indoor = activity.indoor === inferIndoor(texts)
    ? inferIndoor({ ...texts, venueType: venue.type, venueIndoor: venue.indoor })
    : activity.indoor;
  const point = activity.lat === null ? venue : activity;

  return {
    ...activity,
    venueId: venue.id,
    venueName: venueName ?? venue.name,
    address: activity.address ?? venue.address,
    lat: point.lat,
    lon: point.lon,
    indoor,
    access: activity.access.sourceUrl ? activity.access : { ...venue.access },
  };
}

function findVenue(activity, venues) {
  const key = nameKey(activity.venueName);
  const byId = venues.filter(({ id }) => id === activity.venueId);
  const matches = byId.length > 0 || !key
    ? byId
    : venues.filter(({ name, aliases }) => [name, ...aliases].some((text) => nameKey(text) === key));
  const [venue] = matches;
  if (matches.length !== 1) return null;

  const distance = haversineKm(activity, venue);
  const otherAddress = activity.address && venue.address && !isSameAddress(activity.address, venue.address);
  return otherAddress || (distance !== null && distance > OTHER_PLACE_KM) ? null : venue;
}

function isSameAddress(a, b) {
  const [first, second] = [a, b].map((address) => activityTarget({ venueName: null, address }, () => false)?.key);
  return first && second ? first === second : nameKey(a) === nameKey(b);
}

/**
 * Wyszukiwanie dla `/api/geocode`: najpierw dzielnice, potem Nominatim. Jest przeznaczone dla
 * gotowego zapytania, bo regulamin Nominatim zabrania podpowiadania podczas pisania.
 *
 * Prywatność: zapytania są tylko w małym cache w pamięci (10 minut, 200 wpisów). Nie trafiają
 * na dysk ani do logów. Błędów nie zapamiętujemy.
 *
 * @param {object} options
 * @param {import('./http.js').Http} options.http
 * @param {import('./places.js').District[]} options.districts
 * @param {() => number} [options.clock]
 */
export function createUserGeocoder({ http, districts, clock = Date.now }) {
  const isDistrict = makeDistrictCheck(districts);
  /** @type {Map<string, { items: object[], expiresAt: number }>} */
  const cache = new Map();
  /** @type {Map<string, Promise<object[]>>} */
  const pending = new Map();

  async function lookUp(key, target) {
    let hits;
    try {
      hits = await searchNominatim(http, target);
    } catch {
      // Nie dołączamy przyczyny, żeby zapytanie użytkownika nie trafiło do logów.
      throw new ApiError(503, 'GEOCODER_UNAVAILABLE', 'Nie można teraz wyszukać adresu. Wybierz dzielnicę z listy.');
    }
    const items = hits.map(({ label, lat, lon, kind }) => ({ label, lat, lon, kind }));
    cache.set(key, { items, expiresAt: clock() + USER_CACHE_TTL_MS });
    if (cache.size > USER_CACHE_SIZE) cache.delete(cache.keys().next().value);
    return items;
  }

  function readCache(key) {
    const entry = cache.get(key);
    cache.delete(key);
    if (!entry || entry.expiresAt <= clock()) return null;
    // Ponowne dodanie przesuwa wpis na koniec, więc najpierw usuwamy najdawniej używane.
    cache.set(key, entry);
    return entry.items;
  }

  return {
    /**
     * @param {string} query sprawdzony już przez trasę
     * @returns {Promise<{ label: string, lat: number, lon: number, kind: 'district' | 'address' | 'place' }[]>}
     * @throws {ApiError} 503, gdy Nominatim jest niedostępny albo czeka już zbyt wiele zapytań
     */
    async search(query) {
      const found = findDistricts(districts, query).filter(({ lat }) => lat !== null);
      if (found.length > 0) {
        return found.map(({ name, lat, lon }) => ({ label: name, lat, lon, kind: 'district' }));
      }
      const target = query.trim().length >= MIN_LOOKUP_LENGTH ? queryTarget(query, isDistrict) : null;
      if (!target) return [];

      const key = fold(query).replace(/\s+/g, ' ').trim();
      const cached = readCache(key);
      if (cached) return cached;
      if (pending.has(key)) return pending.get(key);
      if (pending.size >= MAX_PENDING_USER_LOOKUPS) {
        throw new ApiError(503, 'GEOCODER_BUSY', 'Trwa zbyt wiele wyszukiwań. Spróbuj ponownie za chwilę.');
      }
      const lookup = lookUp(key, target).finally(() => pending.delete(key));
      pending.set(key, lookup);
      return lookup;
    },
  };
}
