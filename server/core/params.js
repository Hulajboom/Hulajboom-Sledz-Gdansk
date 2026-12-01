import { CATEGORIES } from './classify.js';
import { ApiError } from './errors.js';
import { DEFAULT_SPEED_KMH, SLOW_SPEED_KMH } from './geo.js';
import { toPlainText } from './text.js';
import { diffDays, isValidDate, isValidTime, today } from './time.js';
import { isPoint } from './values.js';

/**
 * @typedef {object} Params wspólne parametry (SPEC §4)
 * @property {string} date
 * @property {string | null} dateTo
 * @property {string} from domyślnie `00:00`
 * @property {string} to domyślnie `23:59`, co oznacza koniec dnia
 * @property {{ label: string | null, lat: number, lon: number } | null} start
 * @property {number | null} budget
 * @property {import('./classify.js').Category[]} interests
 * @property {4.5 | 3} speedKmh
 * @property {number | null} maxWalkMin
 * @property {number | null} maxKm
 * @property {boolean} stepFree
 * @property {boolean} indoorOnly
 */

export const DEFAULT_LIMIT = 60;
export const MAX_LIMIT = 500;
const MAX_RANGE_DAYS = 31;
const MAX_PARAM_LENGTH = 300;

/** @returns {ApiError} */
export function invalidParam(message) {
  return new ApiError(400, 'INVALID_PARAM', message);
}

function ensure(ok, message) {
  if (!ok) throw invalidParam(message);
}

function isNumberIn(value, min, max) {
  return typeof value === 'number' && value >= min && value <= max;
}

/**
 * Sprawdza parametry z treści JSON i uzupełnia domyślne. Nieznane pola pomija.
 * Okno godzin nie może przechodzić przez północ.
 *
 * @param {unknown} input
 * @param {{ now: Date }} context
 * @returns {Params}
 * @throws {ApiError} 400 `INVALID_PARAM`
 */
export function validateParams(input, { now }) {
  ensure(input !== null && typeof input === 'object' && !Array.isArray(input), 'Parametry muszą być obiektem.');
  const {
    date = today(now), dateTo = null, from = '00:00', to = '23:59', start = null, budget = null,
    interests = [], speedKmh = DEFAULT_SPEED_KMH, maxWalkMin = null, maxKm = null,
    stepFree = false, indoorOnly = false,
  } = input;

  ensure(isValidDate(date) && date >= '2000-01-01', 'Parametr „date” musi być prawdziwą datą RRRR-MM-DD.');
  if (dateTo !== null) {
    ensure(isValidDate(dateTo), 'Parametr „dateTo” musi być prawdziwą datą RRRR-MM-DD.');
    ensure(dateTo >= date, 'Data „dateTo” nie może być wcześniejsza niż „date”.');
    ensure(diffDays(date, dateTo) < MAX_RANGE_DAYS, `Zakres dat może mieć najwyżej ${MAX_RANGE_DAYS} dni.`);
  }
  ensure(isValidTime(from), 'Parametr „from” musi być godziną GG:MM.');
  ensure(isValidTime(to), 'Parametr „to” musi być godziną GG:MM.');
  ensure(from < to, 'Godzina „to” musi być późniejsza niż „from”.');
  ensure(budget === null || isNumberIn(budget, 0, 100_000), 'Parametr „budget” musi być liczbą od 0 do 100000.');
  ensure(
    Array.isArray(interests) && interests.length <= CATEGORIES.length
      && interests.every((name) => CATEGORIES.includes(name)),
    `Parametr „interests” może zawierać tylko: ${CATEGORIES.join(', ')}.`,
  );
  ensure([DEFAULT_SPEED_KMH, SLOW_SPEED_KMH].includes(speedKmh), 'Tempo może wynosić 4.5 albo 3 km/h.');
  ensure(
    maxWalkMin === null || (Number.isInteger(maxWalkMin) && isNumberIn(maxWalkMin, 0, 240)),
    'Parametr „maxWalkMin” musi być liczbą całkowitą od 0 do 240.',
  );
  ensure(maxKm === null || (isNumberIn(maxKm, 0, 100) && maxKm > 0), 'Parametr „maxKm” musi być większy od 0 i nie większy niż 100.');
  ensure(typeof stepFree === 'boolean', 'Parametr „stepFree” musi mieć wartość true albo false.');
  ensure(typeof indoorOnly === 'boolean', 'Parametr „indoorOnly” musi mieć wartość true albo false.');

  return {
    date, dateTo, from, to, start: validateStart(start), budget, interests: [...new Set(interests)],
    speedKmh, maxWalkMin, maxKm, stepFree, indoorOnly,
  };
}

function validateStart(start) {
  if (start === null) return null;
  ensure(isPoint(start), 'Punkt startu wymaga prawidłowych współrzędnych „lat” i „lon”.');
  const { label = null, lat, lon } = start;
  ensure(label === null || (typeof label === 'string' && label.length <= 120), 'Nazwa punktu startu może mieć najwyżej 120 znaków.');
  return { label: toPlainText(label), lat, lon };
}

/**
 * Sprawdza parametry z adresu `/api/activities`.
 *
 * @param {Record<string, unknown>} query `req.query`
 * @param {{ now: Date }} context
 * @returns {{ params: Params, limit: number }}
 * @throws {ApiError} 400 `INVALID_PARAM`
 */
export function parseActivityQuery(query, { now }) {
  const has = (name) => query[name] !== undefined;
  ensure(has('lat') === has('lon'), 'Parametry „lat” i „lon” trzeba podać razem.');

  const input = {
    date: readText(query, 'date'),
    dateTo: readText(query, 'dateTo'),
    from: readText(query, 'from'),
    to: readText(query, 'to'),
    start: has('lat') ? { lat: readNumber(query, 'lat'), lon: readNumber(query, 'lon') } : undefined,
    budget: readNumber(query, 'budget'),
    // Puste „interests=” oznacza brak wybranych zainteresowań.
    interests: query.interests === '' ? [] : readText(query, 'interests')?.split(',').map((name) => name.trim()),
    speedKmh: readNumber(query, 'speed'),
    maxKm: readNumber(query, 'maxKm'),
    stepFree: readBoolean(query, 'stepFree'),
    indoorOnly: readBoolean(query, 'indoorOnly'),
  };
  const limit = readNumber(query, 'limit') ?? DEFAULT_LIMIT;
  ensure(Number.isInteger(limit) && limit >= 1 && limit <= MAX_LIMIT, `Parametr „limit” musi być liczbą całkowitą od 1 do ${MAX_LIMIT}.`);
  return { params: validateParams(input, { now }), limit };
}

/**
 * Odczytuje jeden parametr z adresu. Powtórzony, pusty i zbyt długi parametr to błąd.
 * @returns {string | undefined} `undefined`, gdy go nie ma
 */
export function readText(query, name) {
  const value = query[name];
  if (value === undefined) return undefined;
  ensure(typeof value === 'string', `Parametr „${name}” można podać tylko raz.`);
  ensure(value.trim() !== '', `Parametr „${name}” nie może być pusty.`);
  ensure(value.length <= MAX_PARAM_LENGTH, `Parametr „${name}” jest za długi.`);
  return value;
}

/** Przyjmuje tylko zwykły zapis dziesiętny, bez np. `1e3`, `0x10` i spacji. */
export function readNumber(query, name) {
  const text = readText(query, name);
  if (text === undefined) return undefined;
  ensure(/^-?\d{1,9}(\.\d{1,20})?$/.test(text), `Parametr „${name}” musi być liczbą.`);
  return Number(text);
}

/** Przyjmuje `true`, `false`, `1` i `0`. */
export function readBoolean(query, name) {
  const text = readText(query, name);
  if (text === undefined) return undefined;
  ensure(['true', 'false', '1', '0'].includes(text), `Parametr „${name}” musi mieć wartość true albo false.`);
  return text === 'true' || text === '1';
}
