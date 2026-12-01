/**
 * Czyste funkcje wyszukiwania: łączenie tekstu z ustawieniami, skróty, adres zapytania
 * i podpowiedzi przy braku wyników. Bez DOM-u, sieci i zegara.
 */
import { addDays, isValidDate, isValidTime, resolveDay, thisWeekRange } from './dates.js';

/**
 * @typedef {object} Start punkt startu
 * @property {'district' | 'location' | 'text'} kind
 * @property {string | null} id id dzielnicy z listy
 * @property {string | null} label nazwa miejsca; `null` dla lokalizacji, bo jej nazwę tłumaczy UI
 * @property {number} lat
 * @property {number} lon
 *
 * @typedef {object} Params parametry wyszukiwania (SPEC §4)
 * @property {string} date
 * @property {string | null} dateTo
 * @property {string | null} from `null` razem z `to` oznacza domyślne godziny API, czyli cały dzień
 * @property {string | null} to
 * @property {Start | null} start
 * @property {number | null} budget
 * @property {string[]} interests
 * @property {number | null} speedKmh
 * @property {number | null} maxWalkMin
 * @property {number | null} maxKm
 * @property {boolean} stepFree
 * @property {boolean} indoorOnly
 *
 * @typedef {object} Form ustawienia z ekranu startowego
 * @property {string} text
 * @property {'today' | 'tomorrow' | 'weekend' | 'date'} day
 * @property {string} customDate
 * @property {Start | null} start
 */

export const MAX_TEXT_LENGTH = 500;
export const DAY_START = '00:00';
/** W API 23:59 oznacza koniec dnia. */
export const DAY_END = '23:59';

const DISTANCE_STEPS_KM = [5, 10, 20];

/** Pola z `understood` i grupa, którą ustawiają. `needs` to wolne tempo (kontrakt parsera). */
const FIELD_GROUPS = {
  date: 'date',
  dateTo: 'date',
  from: 'time',
  to: 'time',
  start: 'start',
  budget: 'budget',
  interests: 'interests',
  needs: 'needs',
  speedKmh: 'needs',
  maxWalkMin: 'needs',
  maxKm: 'needs',
  stepFree: 'needs',
  indoorOnly: 'needs',
};

/** Skróty z ekranu startowego (PROMPT §6). Nie korzystają z parsera. */
export const SHORTCUTS = {
  near: { from: '12:00', to: '18:00', maxKm: 2 },
  free: { from: '17:00', to: '23:00', budget: 0 },
  kids: { interests: ['rodzina_dzieci'], indoorOnly: true },
  people: { interests: ['spotkania', 'warsztaty'] },
};

/** @param {Partial<Params>} values @returns {Params} */
export function makeParams(values) {
  return {
    date: null, dateTo: null, from: null, to: null, start: null, budget: null, interests: [],
    speedKmh: null, maxWalkMin: null, maxKm: null, stepFree: false, indoorOnly: false,
    ...values,
  };
}

/**
 * Parametry z samych ustawień.
 * @param {Form} form
 * @param {string} today
 * @returns {{ params: Params } | { error: 'empty' | 'past' }}
 */
export function paramsFromForm(form, today) {
  const range = resolveDay(form, today);
  if (range.error) return range;
  return { params: makeParams({ ...range, start: form.start }) };
}

/**
 * Parametry skrótu. Wpisany tekst jest pomijany.
 * @param {keyof typeof SHORTCUTS} id
 * @param {Form} form
 * @param {string} today
 * @returns {{ params: Params } | { error: 'empty' | 'past' }}
 */
export function paramsFromShortcut(id, form, today) {
  const range = id === 'people' ? thisWeekRange(today) : resolveDay(form, today);
  if (range.error) return range;
  return { params: makeParams({ ...range, start: form.start, ...SHORTCUTS[id] }) };
}

/**
 * Łączy odpowiedź parsera z ustawieniami. Tekst wygrywa tylko tam, gdzie o czymś mówi.
 *
 * - **Data** (`date` i `dateTo` zawsze razem): z tekstu, gdy `understood` ma pole `date` albo
 *   `dateTo`. W innym razie z ustawień.
 * - **Godziny** (`from` i `to` zawsze razem): z tekstu, gdy `understood` ma `from` albo `to`,
 *   albo gdy `missing` nie zawiera `time` („tonight” ma tylko pole `date`). W innym razie są
 *   puste, bo 09:00–21:00 to domyślne okno parsera, a nie słowa użytkownika.
 * - **Start:** parser podaje go tylko z tekstu, więc wygrywa zawsze, gdy nie jest `null`.
 * - **Reszta** nie ma ustawień na ekranie startowym, więc zawsze pochodzi od parsera.
 *
 * Nieznana nazwa pola w `understood` (parser może się zmienić) nie może zgubić słów
 * użytkownika. Wtedy data inna niż domyślna też pochodzi z tekstu, podobnie godziny, gdy nie
 * ma listy `missing`. Sam fragment trafia do `unclear`, a UI prosi, żeby go sprawdzić.
 *
 * @param {{ params: Params, understood: { field: string, text: string }[], missing?: string[] }} parsed
 * @param {Form} form
 * @param {string} today
 * @returns {{ params: Params, unclear: string[] } | { error: 'empty' | 'past' }}
 */
export function mergeTextWithForm(parsed, form, today) {
  const { params, understood, missing } = parsed;
  const groups = new Set(understood.map(({ field }) => (
    Object.hasOwn(FIELD_GROUPS, field) ? FIELD_GROUPS[field] : 'unknown'
  )));
  const unclear = understood
    .filter(({ field }) => !Object.hasOwn(FIELD_GROUPS, field))
    .map(({ text }) => text);

  const isDefaultDate = params.date === today && params.dateTo === null;
  const hasDate = groups.has('date') || (groups.has('unknown') && !isDefaultDate);
  const hasTime = groups.has('time')
    || (Array.isArray(missing) ? !missing.includes('time') : groups.has('unknown'));

  const range = hasDate ? { date: params.date, dateTo: params.dateTo } : resolveDay(form, today);
  if (range.error) return range;
  return {
    params: makeParams({
      ...params,
      date: range.date,
      dateTo: range.dateTo,
      from: hasTime ? params.from : null,
      to: hasTime ? params.to : null,
      start: params.start ? { ...params.start, kind: 'text', id: null } : form.start,
    }),
    unclear,
  };
}

/** Zwykły zapis dziesiętny, bez wykładnika. API nie przyjmuje np. `1e-7`. */
function plainNumber(value) {
  const text = value.toFixed(7).replace(/\.?0+$/, '');
  return text === '-0' ? '0' : text;
}

/**
 * Parametry adresu `GET /api/activities`. Pomija puste wartości i `maxWalkMin`, którego ta
 * trasa nie obsługuje. Budżet 0 to prawdziwy limit, więc zawsze jest w adresie.
 *
 * @param {Params} params
 * @param {{ limit?: number }} [options]
 * @returns {URLSearchParams}
 */
export function toActivityQuery(params, { limit } = {}) {
  const query = new URLSearchParams();
  const add = (name, value) => {
    if (value === null || value === undefined) return;
    query.set(name, typeof value === 'number' ? plainNumber(value) : value);
  };
  add('date', params.date);
  add('dateTo', params.dateTo);
  add('from', params.from);
  add('to', params.to);
  if (params.start) {
    add('lat', params.start.lat);
    add('lon', params.start.lon);
  }
  add('maxKm', params.maxKm);
  add('budget', params.budget);
  if (params.interests.length > 0) add('interests', params.interests.join(','));
  if (params.indoorOnly) add('indoorOnly', 'true');
  if (params.stepFree) add('stepFree', 'true');
  add('speed', params.speedKmh);
  add('limit', limit);
  return query;
}

/** Ostatni szukany dzień. @param {Pick<Params, 'date' | 'dateTo'>} params */
export function lastDay({ date, dateTo }) {
  return dateTo ?? date;
}

/** Czy wyszukiwanie obejmuje cały dzień. @param {Pick<Params, 'from' | 'to'>} params */
export function isAllDay({ from, to }) {
  return (from ?? DAY_START) === DAY_START && (to ?? DAY_END) === DAY_END;
}

/**
 * Czy wybrane godziny już się skończyły, więc wyników nie może być.
 * @param {Params} params
 * @param {{ date: string, time: string }} now czas w Warszawie
 */
export function hasWindowEnded(params, now) {
  const day = lastDay(params);
  const to = params.to ?? DAY_END;
  return day < now.date || (day === now.date && to !== DAY_END && now.time >= to);
}

/**
 * Pojedyncze zmiany, które można zaproponować przy braku wyników. Tylko dla ustawionych
 * limitów; nie wiemy, czy dadzą wyniki. Bez limitów proponujemy następny dzień. Nie
 * proponujemy rezygnacji z „bez schodów”, bo to potrzeba, a nie preferencja.
 *
 * @param {Params} params
 * @param {{ date: string, time: string }} now czas w Warszawie
 * @returns {{ id: string, value?: number | string, patch: Partial<Params> }[]}
 */
export function suggestChanges(params, now) {
  const day = lastDay(params);
  const nextDay = addDays(day < now.date ? now.date : day, 1);
  const anotherDay = { id: 'nextDay', value: nextDay, patch: { date: nextDay, dateTo: null } };
  if (day < now.date) return [anotherDay];

  const allDay = { id: 'allDay', patch: { from: null, to: null } };
  // Po zakończeniu okna inne limity niczego już nie zmienią.
  if (hasWindowEnded(params, now)) return [allDay, anotherDay];

  const changes = [];
  if (params.budget !== null) {
    changes.push({ id: 'budget', value: params.budget, patch: { budget: null } });
  }
  if (params.start && params.maxKm !== null) {
    const next = DISTANCE_STEPS_KM.find((km) => km > params.maxKm);
    changes.push(next
      ? { id: 'distance', value: next, patch: { maxKm: next } }
      : { id: 'anyDistance', patch: { maxKm: null } });
  }
  if (!isAllDay(params)) changes.push(allDay);
  if (params.interests.length > 0) changes.push({ id: 'interests', patch: { interests: [] } });
  if (params.indoorOnly) changes.push({ id: 'indoor', patch: { indoorOnly: false } });
  return changes.length > 0 ? changes : [anotherDay];
}

const isNumberOrNull = (value) => value === null || (Number.isFinite(value) && value >= 0);

/** @param {unknown} point @returns {boolean} */
export function isPoint(point) {
  return Number.isFinite(point?.lat) && Number.isFinite(point?.lon)
    && Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180;
}

/**
 * Sprawdza kształt parametrów z API albo z `sessionStorage`.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isParams(value) {
  if (value === null || typeof value !== 'object') return false;
  const { date, dateTo, from, to, start, interests } = value;
  const hasTimes = (from === null && to === null) || (isValidTime(from) && isValidTime(to) && from < to);
  return isValidDate(date) && (dateTo === null || (isValidDate(dateTo) && dateTo >= date)) && hasTimes
    && (start === null || (isPoint(start) && (start.label === null || typeof start.label === 'string')))
    && Array.isArray(interests) && interests.every((name) => typeof name === 'string')
    && [value.budget, value.maxWalkMin, value.maxKm, value.speedKmh].every(isNumberOrNull)
    && typeof value.stepFree === 'boolean' && typeof value.indoorOnly === 'boolean';
}
