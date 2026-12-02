/**
 * Daty i godziny zawsze w strefie Europe/Warsaw, niezależnie od strefy urządzenia.
 * Daty: `YYYY-MM-DD`, godziny: `HH:MM`. Bieżąca chwila zawsze jest argumentem.
 */
import { localeOf } from './i18n.js';

const TIME_ZONE = 'Europe/Warsaw';
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Chwila bez przesunięcia byłaby odczytana w strefie urządzenia, więc jej nie przyjmujemy. */
const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/;
const SUNDAY = 0;
const SATURDAY = 6;

const warsawClock = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  calendar: 'iso8601',
  numberingSystem: 'latn',
  hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

/** @typedef {{ date: string, dateTo: string | null }} DayRange `dateTo: null` oznacza jeden dzień */

/**
 * @param {Date | number} instant
 * @returns {{ date: string, time: string }} data i godzina na zegarze w Warszawie
 */
export function toWarsaw(instant) {
  const parts = Object.fromEntries(warsawClock.formatToParts(instant).map(({ type, value }) => [type, value]));
  return {
    date: `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

/** Dzisiejsza data w Warszawie. @param {Date} now @returns {string} */
export function todayInWarsaw(now) {
  return toWarsaw(now).date;
}

/**
 * Odczytuje chwilę ISO 8601 z przesunięciem.
 * @param {unknown} value
 * @returns {number | null} milisekundy epoki
 */
export function parseInstant(value) {
  if (typeof value !== 'string' || !INSTANT_PATTERN.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

/** Południe UTC wypada w Warszawie zawsze tego samego dnia. */
function noonUtc(date) {
  const ms = typeof date === 'string' && DATE_PATTERN.test(date) ? Date.parse(`${date}T12:00:00Z`) : NaN;
  return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(date) ? ms : null;
}

/** @param {unknown} date @returns {boolean} czy taki dzień istnieje w kalendarzu */
export function isValidDate(date) {
  return noonUtc(date) !== null;
}

/** @param {unknown} time @returns {boolean} */
export function isValidTime(time) {
  return typeof time === 'string' && TIME_PATTERN.test(time);
}

/** @param {string} date @param {number} days @returns {string} */
export function addDays(date, days) {
  return new Date(noonUtc(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** @param {string} date @returns {number} 0 = niedziela … 6 = sobota */
export function weekdayOf(date) {
  return new Date(noonUtc(date)).getUTCDay();
}

/** Kolejne dni od `from` do `to`, razem z oboma. @returns {string[]} */
export function listDays(from, to) {
  const days = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

/**
 * Najbliższy weekend. W sobotę to dziś i jutro, a w niedzielę już tylko dziś.
 * @param {string} today
 * @returns {DayRange}
 */
export function weekendRange(today) {
  const weekday = weekdayOf(today);
  if (weekday === SUNDAY) return { date: today, dateTo: null };
  const saturday = addDays(today, SATURDAY - weekday);
  return { date: saturday, dateTo: addDays(saturday, 1) };
}

/**
 * Od dziś do niedzieli. W niedzielę tylko dziś.
 * @param {string} today
 * @returns {DayRange}
 */
export function thisWeekRange(today) {
  const weekday = weekdayOf(today);
  return { date: today, dateTo: weekday === SUNDAY ? null : addDays(today, 7 - weekday) };
}

/**
 * Zamienia wybór dnia na daty.
 * @param {{ day: 'today' | 'tomorrow' | 'weekend' | 'date', customDate: string }} choice
 * @param {string} today
 * @returns {(DayRange & { error?: undefined }) | { error: 'empty' | 'past' }}
 */
export function resolveDay({ day, customDate }, today) {
  if (day === 'tomorrow') return { date: addDays(today, 1), dateTo: null };
  if (day === 'weekend') return weekendRange(today);
  if (day !== 'date') return { date: today, dateTo: null };
  if (!isValidDate(customDate)) return { error: 'empty' };
  return customDate < today ? { error: 'past' } : { date: customDate, dateTo: null };
}

/** Rok pokazujemy tylko wtedy, gdy jest inny niż bieżący. */
function dayFormat(lang, { weekday, withYear }) {
  return new Intl.DateTimeFormat(localeOf(lang), {
    timeZone: TIME_ZONE,
    ...(weekday && { weekday }),
    day: 'numeric',
    month: 'long',
    ...(withYear && { year: 'numeric' }),
  });
}

/**
 * Data lub zakres, np. „wt., 1 grudnia” albo „sob., 5 grudnia – niedz., 6 grudnia”.
 *
 * @param {DayRange} range
 * @param {string} lang
 * @param {{ today: string, weekday?: 'short' | 'long' | null }} options
 * @returns {string}
 */
export function formatDays({ date, dateTo }, lang, { today, weekday = 'short' }) {
  const isRange = dateTo !== null && dateTo !== date;
  const year = today.slice(0, 4);
  const withYear = !date.startsWith(year) || (isRange && !dateTo.startsWith(year));
  const format = dayFormat(lang, { weekday, withYear });
  return isRange ? format.formatRange(noonUtc(date), noonUtc(dateTo)) : format.format(noonUtc(date));
}

/** Skrócona nazwa dnia tygodnia, np. „wt.”. @param {string} date @param {string} lang */
export function formatWeekday(date, lang) {
  return new Intl.DateTimeFormat(localeOf(lang), { timeZone: TIME_ZONE, weekday: 'short' }).format(noonUtc(date));
}

/** Miesiąc i rok, np. „grudzień 2026”. @param {string} date @param {string} lang */
export function formatMonth(date, lang) {
  return new Intl.DateTimeFormat(localeOf(lang), { timeZone: TIME_ZONE, month: 'long', year: 'numeric' }).format(noonUtc(date));
}

/**
 * Dni widoczne w siatce miesiąca: pełne tygodnie od poniedziałku do niedzieli, razem z końcówką
 * poprzedniego i początkiem następnego miesiąca. @param {string} date dowolny dzień miesiąca
 * @returns {string[]}
 */
export function monthGrid(date) {
  const first = `${date.slice(0, 8)}01`;
  const last = addDays(`${addDays(first, 31).slice(0, 8)}01`, -1);
  const start = addDays(first, -((weekdayOf(first) + 6) % 7));
  const end = addDays(last, (7 - weekdayOf(last)) % 7);
  return listDays(start, end);
}

/** Godzina w Warszawie, zawsze w zapisie 24-godzinnym. @param {number} instant @param {string} lang */
export function formatTime(instant, lang) {
  return new Intl.DateTimeFormat(localeOf(lang), {
    timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(instant);
}
