import { createHash } from 'node:crypto';
import { categorize, inferIndoor } from './classify.js';
import { machineRange, parsePolishDateTime } from './polishDate.js';
import { normalizePrice, parsePrice } from './price.js';
import { compareText, nameKey, toPlainText } from './text.js';
import { isValidDate, isValidTime, msToIso } from './time.js';
import { normalizeUrl, parseCoordinates } from './values.js';

export { CATEGORIES, categorize, inferIndoor } from './classify.js';
export { parsePolishDateTime } from './polishDate.js';
export { parsePrice } from './price.js';

const MAX_LIST_ITEMS = 20;
const ACCESS_FIELDS = ['stepFree', 'elevator', 'accessibleToilet', 'inductionLoop'];
const STREET_ADDRESS = /(?:^|[\s,(])((?:ul\.|ulica|al\.|aleja|aleje|pl\.|plac|os\.|osiedle)\s+\p{L}.*?\d.*)$/iu;

/**
 * @typedef {object} OpeningHours
 * @property {number} day 0 = niedziela … 6 = sobota
 * @property {string} open `HH:MM`
 * @property {string} close `HH:MM`; `24:00` = północ, a godzina wcześniejsza niż `open` = po północy
 *
 * @typedef {object} Access bez `sourceUrl` wszystkie pola są `null`
 * @property {boolean | null} stepFree
 * @property {boolean | null} elevator
 * @property {boolean | null} accessibleToilet
 * @property {boolean | null} inductionLoop
 * @property {string | null} sourceUrl
 *
 * @typedef {object} Activity
 * @property {string} id stabilny skrót: źródło + adres strony + termin
 * @property {'event' | 'place'} kind
 * @property {string} title
 * @property {string | null} description zwykły tekst, może mieć kilka wierszy
 * @property {import('./classify.js').Category} category
 * @property {string[]} tags
 * @property {string | null} start ISO 8601 z przesunięciem Warszawy; `null`, gdy brak godziny
 * @property {string | null} end ISO 8601; tylko razem ze `start`. Nigdy nie jest szacowany
 * @property {string | null} dateStart `YYYY-MM-DD`; jest też wtedy, gdy znamy `start`
 * @property {string | null} dateEnd `YYYY-MM-DD` z `end` albo ze źródła
 * @property {OpeningHours[] | null} openingHours
 * @property {string | null} venueId id z `venues.json`
 * @property {string | null} venueName
 * @property {string | null} address
 * @property {string | null} district
 * @property {number | null} lat
 * @property {number | null} lon
 * @property {import('./price.js').Price} price
 * @property {boolean | null} indoor
 * @property {string[]} audience
 * @property {Access} access
 * @property {string | null} phone
 * @property {{ name: string, url: string, fetchedAt: string }} source
 * @property {{ name: string, url: string }[]} alsoIn
 */

/**
 * Rekord z adaptera. Każde pole może pochodzić prosto ze źródła, więc traktujemy je jako
 * niezaufane. Pominięte pole oznacza `null`. Oprócz pól `Activity` adapter może podać:
 * - `dateText`: termin jako tekst („1 grudnia 2026, godz. 18:00”);
 * - `priceText`: cena jako tekst („25/35 zł”), ważniejsza od pola `price`;
 * - `placeText`: miejsce jako tekst („Klub X, ul. Długa 5”); uzupełnia `venueName` i `address`.
 *
 * Terminy z API podawaj w `start` i `end` (ISO 8601; bez przesunięcia = czas w Warszawie).
 * `start` o 00:00 oznacza „cały dzień”, czyli samą datę. Jeśli źródło naprawdę podaje
 * północ, zapisz ją w `dateText`. Każdy termin cykliczny to osobny rekord.
 *
 * @typedef {Partial<Omit<Activity, 'id' | 'source' | 'alsoIn'>> & {
 *   source: { url: string }, dateText?: string, priceText?: string, placeText?: string,
 * }} RawActivity
 *
 * @typedef {object} NormalizeContext
 * @property {{ id: string, name: string, homepage: string }} source adapter
 * @property {Date} now czas pobrania; względem niego ustalamy brakujący rok
 */

/**
 * @param {RawActivity} raw
 * @param {NormalizeContext} context
 * @returns {Activity | null} `null`, gdy rekord trzeba odrzucić (powód: `rejectionReason`)
 */
export function normalizeActivity(raw, { source, now }) {
  if (rejectionReason(raw, { source })) return null;

  const kind = raw.kind === 'place' ? 'place' : 'event';
  const url = normalizeUrl(raw.source.url);
  const title = toPlainText(raw.title);
  const description = toPlainText(raw.description, { maxLength: 5000, multiline: true });
  const tags = textList(raw.tags);
  const dates = kind === 'place' ? noDates() : readDates(raw, now);
  const place = readPlace(raw);
  const point = parseCoordinates(raw.lat, raw.lon);
  const texts = { title, description, venueName: place.venueName };

  return {
    id: makeId(source.id, url, dates.start ?? dates.dateStart ?? dates.dateEnd),
    kind,
    title,
    description,
    category: categorize({ category: toPlainText(raw.category), title, tags, description }),
    tags,
    ...dates,
    openingHours: normalizeOpeningHours(raw.openingHours),
    venueId: toPlainText(raw.venueId),
    ...place,
    district: toPlainText(raw.district),
    lat: point?.lat ?? null,
    lon: point?.lon ?? null,
    price: toPlainText(raw.priceText) ? parsePrice(raw.priceText) : normalizePrice(raw.price),
    indoor: typeof raw.indoor === 'boolean' ? raw.indoor : inferIndoor(texts),
    audience: textList(raw.audience),
    access: normalizeAccess(raw.access),
    phone: normalizePhone(raw.phone),
    source: { name: source.name, url, fetchedAt: msToIso(now) },
    alsoIn: [],
  };
}

/**
 * Powód odrzucenia rekordu. Strona główna źródła nie jest stroną konkretnego wydarzenia.
 *
 * @param {unknown} raw
 * @param {Pick<NormalizeContext, 'source'>} context
 * @returns {'INVALID_RECORD' | 'NO_TITLE' | 'NO_SOURCE_URL' | 'HOMEPAGE_URL' | null}
 */
export function rejectionReason(raw, { source }) {
  if (raw === null || typeof raw !== 'object') return 'INVALID_RECORD';
  if (!toPlainText(raw.title)) return 'NO_TITLE';
  const url = normalizeUrl(raw.source?.url);
  if (!url) return 'NO_SOURCE_URL';
  return isHomepage(url, source.homepage) ? 'HOMEPAGE_URL' : null;
}

/** Strona główna to adres podany w adapterze albo katalog główny tego samego serwisu. */
function isHomepage(url, homepage) {
  const page = pageKey(url);
  const home = pageKey(normalizeUrl(homepage));
  return page.host === home.host && (page.path === home.path || page.path === '/');
}

function pageKey(url) {
  const { hostname, port, pathname, search, hash } = new URL(url);
  const path = pathname.replace(/\/index\.(html?|php)$/i, '/').replace(/\/+$/, '') || '/';
  // W aplikacjach jednostronicowych część po „#/” wskazuje konkretny widok.
  const route = /^#!?\/./.test(hash) ? hash : '';
  return { host: `${hostname.replace(/^www\./, '')}:${port}`, path: path + search + route };
}

function makeId(sourceId, url, occurrence) {
  const key = JSON.stringify([sourceId, url, occurrence ?? null]);
  return createHash('sha256').update(key).digest('hex').slice(0, 20);
}

const noDates = () => ({ start: null, end: null, dateStart: null, dateEnd: null });

/** Pierwszeństwo: `start`, potem `dateText`, potem same daty. Nie łączymy sprzecznych terminów. */
function readDates(raw, now) {
  const exact = machineRange(raw.start, raw.end);
  const parsed = parsePolishDateTime(toPlainText(raw.dateText), { now });
  const textAddsTime = !exact.start && parsed.start && parsed.dateStart === exact.dateStart;
  const dates = exact.dateStart && !textAddsTime ? exact : parsed;

  if (!dates.dateStart && !dates.dateEnd) {
    const dateStart = isValidDate(raw.dateStart) ? raw.dateStart : null;
    const dateEnd = isValidDate(raw.dateEnd) ? raw.dateEnd : null;
    return { ...dates, dateStart, dateEnd: dateStart && dateEnd < dateStart ? null : dateEnd };
  }
  const canAddEnd = !dates.dateEnd && raw.dateStart === dates.dateStart
    && isValidDate(raw.dateEnd) && raw.dateEnd >= dates.dateStart;
  return canAddEnd ? { ...dates, dateEnd: raw.dateEnd } : dates;
}

/** Z `placeText` wydziela adres tylko wtedy, gdy zaczyna się od „ul.”, „al.” itp. i ma numer. */
function readPlace(raw) {
  const venueName = toPlainText(raw.venueName);
  const address = toPlainText(raw.address);
  const text = toPlainText(raw.placeText);
  if (!text) return { venueName, address };

  const street = STREET_ADDRESS.exec(text)?.[1];
  const name = (street ? text.slice(0, text.length - street.length) : text).replace(/[\s,;:(–-]+$/, '');
  return {
    venueName: venueName ?? (name || null),
    address: address ?? (street ? street.replace(/\)$/, '') : null),
  };
}

/** @returns {string[]} niepuste, niepowtarzające się teksty */
function textList(value) {
  if (!Array.isArray(value)) return [];
  const texts = value.map((item) => toPlainText(item, { maxLength: 80 })).filter(Boolean);
  return [...new Map(texts.map((text) => [nameKey(text), text])).values()].slice(0, MAX_LIST_ITEMS);
}

/** @returns {string | null} numer tylko z cyfr, spacji i zwykłych separatorów */
function normalizePhone(value) {
  const phone = toPlainText(value)?.replace(/^(telefon|tel)\.?:?\s*/i, '');
  const digits = phone?.replace(/\D/g, '').length;
  return phone && /^\+?[\d\s()./-]+$/.test(phone) && digits >= 7 && digits <= 15 ? phone : null;
}

/**
 * Dane o dostępności. Przyjmuje tylko wartości logiczne i tylko z adresem źródła.
 * @param {unknown} value
 * @returns {Access}
 */
export function normalizeAccess(value) {
  const sourceUrl = normalizeUrl(value?.sourceUrl);
  const fields = ACCESS_FIELDS.map((field) => (
    [field, sourceUrl && typeof value[field] === 'boolean' ? value[field] : null]
  ));
  return { ...Object.fromEntries(fields), sourceUrl };
}

/**
 * Sprawdza godziny otwarcia i sortuje je. Niepoprawne wpisy pomija. Równe godziny otwarcia
 * i zamknięcia są niejednoznaczne, więc też je pomija.
 *
 * @param {unknown} value
 * @returns {OpeningHours[] | null} `null`, gdy nie ma żadnego poprawnego wpisu
 */
export function normalizeOpeningHours(value) {
  if (!Array.isArray(value)) return null;
  const hours = value.flatMap((item) => {
    const open = padTime(item?.open);
    const close = padTime(item?.close);
    const validDay = Number.isInteger(item?.day) && item.day >= 0 && item.day <= 6;
    const validTimes = isValidTime(open) && (isValidTime(close) || close === '24:00') && open !== close;
    return validDay && validTimes ? [{ day: item.day, open, close }] : [];
  });
  const unique = [...new Map(hours.map((item) => [`${item.day} ${item.open} ${item.close}`, item])).entries()]
    .sort(([a], [b]) => compareText(a, b))
    .map(([, item]) => item);
  return unique.length > 0 ? unique : null;
}

function padTime(value) {
  return typeof value === 'string' ? value.trim().replace(/^(\d):/, '0$1:') : null;
}
