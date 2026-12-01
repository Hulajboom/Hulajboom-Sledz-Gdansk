import { addDays, diffDays, makeDate, weekday } from '../time.js';
import { freeText } from './context.js';
import {
  BETWEEN_CONNECTORS, CLOCK_PREPOSITIONS, DAY_SUFFIXES, END_OF_WEEK, ENGLISH_MONTHS, MODIFIERS, MONTHS,
  ORDINAL_SUFFIXES, RANGE_CONNECTORS, RELATIVE_DAYS, WEEK, WEEKDAYS, WEEKEND, YEAR_WORDS,
} from './dateWords.js';
import { hasUnitAfter, isLiteralStart, readLiteral } from './numbers.js';

const LITERAL_PART = /^\d{1,2}$/;

/**
 * Data z tekstu, jeszcze bez odniesienia do dzisiejszego dnia.
 *
 * @typedef {import('./context.js').Span & (
 *   { type: 'relative', days: number, part?: string, english?: boolean }
 *   | { type: 'weekday', day: number, isNext: boolean, english?: boolean, genitive?: boolean }
 *   | { type: 'calendar', day: number, month: number, year: number | null, english?: boolean }
 *   | { type: 'weekend' | 'week', isNext: boolean, english?: boolean }
 *   | { type: 'unsupported' }
 * )} DateAtom
 */

/** @returns {DateAtom | null} pojedyncza data zaczynająca się od tokenu `start` */
export function readDate(ctx, start) {
  const relative = RELATIVE_DAYS.at(ctx, start);
  if (relative) return { start, end: relative.end, type: 'relative', ...relative.value };
  return readNamedPeriod(ctx, start) ?? readIsoDate(ctx, start) ?? readDottedDate(ctx, start)
    ?? readDayAndMonth(ctx, start) ?? readMonthAndDay(ctx, start);
}

/** „Sobota”, „przyszły weekend”, „ten tydzień”. */
function readNamedPeriod(ctx, start) {
  const modifier = MODIFIERS.at(ctx, start);
  const nameStart = modifier?.end ?? start;
  const name = [['weekday', WEEKDAYS], ['weekend', WEEKEND], ['week', WEEK]]
    .map(([type, matcher]) => ({ type, match: matcher.at(ctx, nameStart) }))
    .find(({ match }) => match !== null);
  if (!name) return null;
  const { type, match } = name;
  const meaning = modifier?.value ?? 'none';
  if (meaning === 'unsupported') return { start, end: match.end, type: 'unsupported' };
  if (type === 'week' && meaning === 'none') return null;
  return { start, end: match.end, type, isNext: meaning === 'next', ...match.value };
}

function readIsoDate({ tokens, claims }, start) {
  const end = start + 5;
  const parts = tokens.slice(start, end);
  const isIso = parts.map(({ text }) => text.replace(/\d/g, '0')).join('') === '0000-00-00'
    && parts.length === 5 && parts.slice(1).every(({ glued }) => glued)
    && !claims.slice(start, end).includes(true);
  if (!isIso || (tokens[end]?.glued && tokens[end].kind !== 'symbol')) return null;
  const [year, , month, , day] = parts.map(({ text }) => Number(text));
  return { start, end, type: 'calendar', day, month, year };
}

/** „5.12” i „05.12.2026”. Zapis z ukośnikiem pomijamy, bo kolejność dnia i miesiąca jest niejasna. */
function readDottedDate(ctx, start) {
  const literal = isLiteralStart(ctx, start) ? readLiteral(ctx, start) : null;
  if (!literal || !['.', '..'].includes(literal.separators)) return null;
  const [day, month, year] = literal.parts;
  if (!LITERAL_PART.test(day) || !LITERAL_PART.test(month) || Number(day) === 0) return null;
  if (Number(month) < 1 || Number(month) > 12 || (year !== undefined && year.length !== 4)) return null;
  if (hasUnitAfter(ctx, literal.end) || (!year && isClockContext(ctx, literal))) return null;
  return {
    start, end: literal.end, type: 'calendar', day: Number(day), month: Number(month), year: year ? Number(year) : null,
  };
}

/** „O 10.12” i „10.12-18.30” to godziny, chociaż samo „10.12” to data. */
function isClockContext(ctx, { start, end }) {
  if (CLOCK_PREPOSITIONS.has(freeText(ctx, start - 1))) return true;
  const isConnector = (text) => RANGE_CONNECTORS.has(text) || BETWEEN_CONNECTORS.has(text);
  if (isConnector(freeText(ctx, end)) && isClock(readLiteral(ctx, end + 1))) return true;
  if (!isConnector(freeText(ctx, start - 1))) return false;
  let previous = start - 2;
  while (previous >= 2 && !isLiteralStart(ctx, previous)) previous -= 2;
  return isClock(readLiteral(ctx, previous));
}

function isClock(literal) {
  if (literal?.separators === ':') return true;
  if (literal?.separators !== '.') return false;
  const [hour, minute] = literal.parts;
  return Number(hour) <= 24 && minute.length === 2 && (minute === '00' || Number(minute) > 12) && Number(minute) < 60;
}

/** „5 grudnia 2026 r.”, „5-go grudnia”, „5th of December”. */
function readDayAndMonth(ctx, start) {
  const day = readDayNumber(ctx, start);
  if (!day) return null;
  let next = day.end;
  if (freeText(ctx, next) === '.') next += 1;
  if (freeText(ctx, next) === 'of') next += 1;
  const month = MONTHS.at(ctx, next);
  if (!month) return null;
  return { start, ...readYear(ctx, month.end), type: 'calendar', day: day.value, month: month.value };
}

/** „December 5th, 2026”. */
function readMonthAndDay(ctx, start) {
  const month = ENGLISH_MONTHS.has(freeText(ctx, start)) ? MONTHS.at(ctx, start) : null;
  const day = month && readDayNumber(ctx, month.end);
  if (!day || hasUnitAfter(ctx, day.end)) return null;
  const yearStart = freeText(ctx, day.end) === ',' ? day.end + 1 : day.end;
  const year = readYear(ctx, yearStart);
  return {
    start, end: year.year === null ? day.end : year.end, year: year.year,
    type: 'calendar', day: day.value, month: month.value,
  };
}

/** Sam numer dnia, także z końcówką („5-go”, „5th”). */
function readDayNumber(ctx, start) {
  const literal = isLiteralStart(ctx, start) ? readLiteral(ctx, start) : null;
  if (!literal || literal.separators !== '' || !LITERAL_PART.test(literal.parts[0])) return null;
  const value = Number(literal.parts[0]);
  if (value === 0) return null;
  const { end } = literal;
  if (ORDINAL_SUFFIXES.has(freeText(ctx, end)) && ctx.tokens[end].glued) return { end: end + 1, value };
  const hasSuffix = freeText(ctx, end) === '-' && DAY_SUFFIXES.has(freeText(ctx, end + 1));
  return { end: hasSuffix ? end + 2 : end, value };
}

function readYear(ctx, start) {
  const literal = readLiteral(ctx, start);
  if (!literal || literal.separators !== '' || literal.parts[0].length !== 4) return { end: start, year: null };
  const { end } = literal;
  if (YEAR_WORDS.has(freeText(ctx, end))) return { end: end + 1, year: Number(literal.parts[0]) };
  return hasUnitAfter(ctx, end) ? { end: start, year: null } : { end, year: Number(literal.parts[0]) };
}

/**
 * Zakres „od piątku do niedzieli”, „5-7 grudnia” albo „od dziś do końca tygodnia”.
 * @returns {{ start: number, end: number, first: DateAtom, last: DateAtom } | null}
 */
export function readDateRange(ctx, start, { isBetween = false } = {}) {
  const firstDate = readDate(ctx, start);
  const first = firstDate ?? readDayNumber(ctx, start);
  if (!first) return null;
  const endOfWeek = firstDate && END_OF_WEEK.at(ctx, first.end);
  if (endOfWeek) {
    return { start, end: endOfWeek.end, first, last: { ...endOfWeek, type: 'weekday', day: 0, isNext: false } };
  }

  const connectors = isBetween ? BETWEEN_CONNECTORS : RANGE_CONNECTORS;
  if (!connectors.has(freeText(ctx, first.end))) return null;
  const lastStart = freeText(ctx, first.end + 1) === 'dnia' ? first.end + 2 : first.end + 1;
  const last = readDate(ctx, lastStart);
  if (!isPoint(last)) return null;
  if (firstDate) return isPoint(first) ? { start, end: last.end, first, last } : null;

  // „5-7 grudnia”: pierwszy dzień ma ten sam miesiąc co drugi.
  if (last.type !== 'calendar') return null;
  const { month, year } = last;
  return { start, end: last.end, first: { type: 'calendar', day: first.value, month, year }, last };
}

/** Czy to jeden dzień, a nie weekend lub tydzień. */
export function isPoint(atom) {
  return ['relative', 'weekday', 'calendar'].includes(atom?.type);
}

/**
 * Zamienia jeden dzień na datę.
 * - Dzień tygodnia: najbliższy, licząc od dzisiaj („w sobotę” powiedziane w sobotę to dziś).
 *   „Przyszły” to ten dzień w następnym tygodniu kalendarzowym (od poniedziałku do niedzieli).
 * - Data bez roku: najbliższa, także wstecz. „3 stycznia” w grudniu to przyszły rok, a „20 listopada”
 *   w grudniu to data miniona, której nie przesuwamy o rok.
 *
 * @param {DateAtom} atom
 * @param {string} today
 * @param {string} [after] koniec zakresu wypada najwcześniej tego dnia
 * @returns {string | null} `null`, gdy takiej daty nie ma
 */
export function resolvePoint(atom, today, after = today) {
  if (atom.type === 'relative') return addDays(today, atom.days);
  if (atom.type === 'weekday') {
    if (atom.isNext) return addDays(nextMonday(today), (atom.day + 6) % 7);
    return addDays(after, (atom.day - weekday(after) + 7) % 7);
  }
  const { day, month, year } = atom;
  if (year !== null) return makeDate(year, month, day);
  if (after !== today) return occurrences(atom, after).find((date) => date >= after) ?? null;
  return occurrences(atom, today)
    .sort((a, b) => Math.abs(diffDays(today, a)) - Math.abs(diffDays(today, b)))[0] ?? null;
}

/** Ta sama data w poprzednim, tym i następnym roku, rosnąco. */
function occurrences({ day, month }, around) {
  const year = Number(around.slice(0, 4));
  return [year - 1, year, year + 1].map((value) => makeDate(value, month, day)).filter(Boolean);
}

/**
 * Weekend i tydzień kalendarzowy, najwcześniej od dzisiaj.
 * @returns {{ date: string, dateTo: string }}
 */
export function resolvePeriod({ type, isNext }, today) {
  const monday = isNext ? nextMonday(today) : addDays(nextMonday(today), -7);
  const first = type === 'weekend' ? addDays(monday, 5) : monday;
  return { date: first < today ? today : first, dateTo: addDays(monday, 6) };
}

function nextMonday(today) {
  return addDays(today, 7 - ((weekday(today) + 6) % 7));
}

/**
 * Zamienia zakres na daty. Zakres, który już trwa, zaczyna się dziś.
 * @returns {{ date: string, dateTo: string } | null}
 */
export function resolveRange({ first, last }, today) {
  let date;
  let dateTo;
  if (first.type === 'calendar' && first.year === null && last.type === 'calendar') {
    // Najpierw koniec, żeby „30 grudnia – 2 stycznia” przeszło przez przełom roku.
    dateTo = resolvePoint(last, today);
    date = dateTo && (occurrences(first, dateTo).findLast((day) => day <= dateTo) ?? null);
  } else {
    date = resolvePoint(first, today);
    dateTo = date && resolvePoint(last, today, date);
  }
  if (!date || !dateTo || dateTo < date || dateTo < today) return null;
  return { date: date < today ? today : date, dateTo };
}
