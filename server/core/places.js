import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { isHttpUrl, parseCoordinates } from './values.js';
import { nameKey } from './text.js';

const DATA_DIR = path.resolve(import.meta.dirname, '../../data');
export const DISTRICTS_FILE = path.join(DATA_DIR, 'districts.json');
export const VENUES_FILE = path.join(DATA_DIR, 'venues.json');

const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ACCESS_FIELDS = ['stepFree', 'elevator', 'accessibleToilet', 'inductionLoop'];

/**
 * @typedef {object} District
 * @property {string} id
 * @property {string} name
 * @property {string[]} aliases
 * @property {'official' | 'colloquial'} kind
 * @property {number | null} lat
 * @property {number | null} lon
 * @property {string | null} sourceUrl obiekt OSM, z którego pochodzą współrzędne
 * @property {string[]} [covers] nazwa potoczna obejmuje kilka dzielnic (id)
 * @property {string} [pointFrom] id dzielnicy, której punkt reprezentuje nazwę z `covers`
 *
 * @typedef {object} Venue
 * @property {string} id
 * @property {string} name
 * @property {string[]} aliases
 * @property {string | null} address
 * @property {number | null} lat
 * @property {number | null} lon
 * @property {string | null} type np. `biblioteka`, `muzeum`, `teatr`, `kino`, `dom kultury`
 * @property {boolean | null} indoor
 * @property {import('./normalize.js').Access} access
 * @property {string} sourceUrl
 */

/** @returns {Promise<District[]>} */
export async function loadDistricts(file = DISTRICTS_FILE) {
  return validateDistricts(await readList(file));
}

/** @returns {Promise<Venue[]>} */
export async function loadVenues(file = VENUES_FILE) {
  return validateVenues(await readList(file));
}

async function readList(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    throw new Error(`Nie udało się wczytać pliku ${path.basename(file)}: ${err.message}`, { cause: err });
  }
}

/** Sprawdza listę dzielnic i zwraca ją bez zmian. Błąd wskazuje niepoprawny wpis. */
export function validateDistricts(list) {
  checkList(list, 'districts.json', (item, check) => {
    check(['official', 'colloquial'].includes(item.kind), 'kind');
    check((item.lat === null) === (item.sourceUrl === null), 'sourceUrl (wymagany razem ze współrzędnymi)');
    if (item.covers !== undefined) {
      check(Array.isArray(item.covers) && item.covers.length > 1, 'covers');
      check(item.covers.every((id) => list.some((other) => other.id === id)), 'covers (nieznane id)');
      check(item.covers.includes(item.pointFrom), 'pointFrom');
    }
  });
  return list;
}

/** Sprawdza listę miejsc i zwraca ją bez zmian. Błąd wskazuje niepoprawny wpis. */
export function validateVenues(list) {
  checkList(list, 'venues.json', (item, check) => {
    const nullableText = (value) => value === null || isText(value);
    const nullableBoolean = (value) => value === null || typeof value === 'boolean';
    check(nullableText(item.address), 'address');
    check(nullableText(item.type), 'type');
    check(nullableBoolean(item.indoor), 'indoor');
    check(isHttpUrl(item.sourceUrl), 'sourceUrl');

    const { access } = item;
    check(access !== null && typeof access === 'object', 'access');
    check(ACCESS_FIELDS.every((field) => nullableBoolean(access[field])), 'access');
    check(access.sourceUrl === null || isHttpUrl(access.sourceUrl), 'access.sourceUrl');
    const hasFacts = ACCESS_FIELDS.some((field) => access[field] !== null);
    check(!hasFacts || access.sourceUrl !== null, 'access.sourceUrl (wymagany dla danych o dostępności)');
  });
  return list;
}

function isText(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function checkList(list, file, checkItem) {
  if (!Array.isArray(list)) throw new Error(`${file}: oczekiwano tablicy.`);
  const ids = new Set();
  list.forEach((item, index) => {
    const check = (ok, field) => {
      if (!ok) throw new Error(`${file}: niepoprawny wpis ${index + 1} (${item?.id ?? 'bez id'}), pole: ${field}.`);
    };
    check(item !== null && typeof item === 'object', 'wpis');
    check(ID_PATTERN.test(item.id) && !ids.has(item.id), 'id');
    ids.add(item.id);
    check(isText(item.name), 'name');
    check(Array.isArray(item.aliases) && item.aliases.every(isText), 'aliases');
    const bothNull = item.lat === null && item.lon === null;
    const bothNumbers = typeof item.lat === 'number' && typeof item.lon === 'number';
    check(bothNull || (bothNumbers && parseCoordinates(item.lat, item.lon) !== null), 'lat/lon');
    check(item.sourceUrl === null || isHttpUrl(item.sourceUrl), 'sourceUrl');
    checkItem(item, check);
  });
}

/**
 * Szuka dzielnic po nazwie lub nazwie potocznej. Dokładne trafienia mają pierwszeństwo;
 * gdy ich nie ma, zwraca nazwy zaczynające się od zapytania (od 3 znaków).
 *
 * @param {District[]} districts
 * @param {string} query
 * @returns {District[]}
 */
export function findDistricts(districts, query) {
  const key = nameKey(query);
  if (!key) return [];
  const search = (matches) => districts.filter(
    ({ name, aliases }) => [name, ...aliases].some((text) => matches(nameKey(text))),
  );
  const exact = search((text) => text === key);
  if (exact.length > 0 || key.length < 3) return exact;
  return search((text) => text.startsWith(key));
}
