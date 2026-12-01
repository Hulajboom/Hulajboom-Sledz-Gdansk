import { freeText, isPolishDo } from './context.js';
import { hasUnitAfter, isLiteralStart, readLimit, readLiteral, toDecimal } from './numbers.js';
import { HOUR_UNITS, MINUTE_UNITS } from './numberWords.js';
import {
  BETWEEN_CONNECTORS, CLOCK_ENDS, CLOCK_MARKERS, CLOCK_OPENERS, CLOCK_WORDS, DAY_PART_NAMES, DAY_PARTS,
  DISTANCE_FROM, DURATION_OWNERS, DURATION_PREPOSITIONS, END_OF_DAY, HOUR_LABEL, HOUR_SUFFIXES, MERIDIEMS,
  NOT_DURATION_AFTER, NOT_DURATION_BEFORE, NUMBER_LABELS, OPEN_STARTS, RANGE_CONNECTORS, RANGE_OPENERS,
  RETURN_WORDS, SHORT_HOUR_UNITS, SHORT_MERIDIEMS,
} from './timeWords.js';

const MAX_DURATION_HOURS = 24;
/** „12-20h” to godziny, ale „2-3h” to czas trwania. */
const MAX_RANGE_DURATION = 10;
const LABEL_DISTANCE = 3;

/**
 * @typedef {import('./context.js').Span & (
 *   { kind: 'window', from: number | null, to: number | null, overflow?: import('./context.js').Span }
 *   | { kind: 'part', from: number, to: number }
 *   | { kind: 'duration', minutes: number }
 *   | { kind: 'invalid' }
 * )} TimeMention czas w minutach od północy; `overflow` to część okna po północy
 */

/** @returns {TimeMention | null} */
export function readDuration(ctx, start) {
  const first = isLiteralStart(ctx, start) ? readLiteral(ctx, start) : null;
  if (!first) return null;
  const second = freeText(ctx, first.end) === '-' ? readLiteral(ctx, first.end + 1) : null;
  const secondValue = second ? toDecimal(second) : null;
  const last = secondValue !== null && secondValue <= MAX_RANGE_DURATION ? second : first;

  const unitStart = freeText(ctx, last.end) === '-' ? last.end + 1 : last.end;
  const unit = freeText(ctx, unitStart);
  const isMinutes = MINUTE_UNITS.has(unit);
  const value = toDecimal(last);
  if ((!isMinutes && !HOUR_UNITS.has(unit)) || isClockUnit(ctx, first, value, unit)) return null;

  const end = unitStart + (freeText(ctx, unitStart + 1) === '.' && SHORT_HOUR_UNITS.has(unit) ? 2 : 1);
  const previous = freeText(ctx, start - 1);
  if (NOT_DURATION_BEFORE.has(previous)) return { kind: 'invalid', start: start - 1, end };
  const limit = readLimit(ctx, start);
  const hasPreposition = DURATION_PREPOSITIONS.has(freeText(ctx, limit.start - 1));
  const span = { start: hasPreposition ? limit.start - 1 : limit.start, end };

  const minutes = value === null ? null : Math.round(value * (isMinutes ? 1 : 60));
  const isOwned = hasPreposition || DURATION_PREPOSITIONS.has(previous) || DURATION_OWNERS.has(previous);
  const isValid = minutes > 0 && minutes <= MAX_DURATION_HOURS * 60
    && limit.kind !== 'min' && limit.kind !== 'negative'
    && (!isMinutes || isOwned) && !describesTravel(ctx, end);
  return isValid ? { ...span, kind: 'duration', minutes } : { ...span, kind: 'invalid' };
}

function describesTravel({ tokens }, end) {
  const next = tokens[end]?.text;
  return NOT_DURATION_AFTER.has(next) || (DISTANCE_FROM.has(next) && tokens[end + 1]?.kind === 'word');
}

/** „Od 18h” i „od 12 do 20 godz.” to godziny, a nie czas trwania. */
function isClockUnit(ctx, { start }, value, unit) {
  if (!SHORT_HOUR_UNITS.has(unit)) return false;
  const previous = freeText(ctx, start - 1);
  return CLOCK_OPENERS.has(previous)
    || (CLOCK_ENDS.has(previous) && (value > 12 || ctx.tokens[start - 2]?.kind === 'number'));
}

/** @returns {TimeMention | null} okno, jego początek lub koniec albo pora dnia */
export function readWindow(ctx, start) {
  const range = readRange(ctx, start);
  if (range) return range;
  const part = DAY_PART_NAMES.at(ctx, start);
  if (part) return { start, end: part.end, kind: 'part', ...DAY_PARTS[part.value] };
  const openStart = OPEN_STARTS.at(ctx, start);
  if (openStart) return { start, end: openStart.end, kind: 'window', from: openStart.value, to: null };
  return readMarked(ctx, start) ?? readBare(ctx, start);
}

/** „Od 12 do 20”, „między 12 a 20”, „12:30–20:00”. */
function readRange(ctx, start) {
  const opener = RANGE_OPENERS.at(ctx, start);
  const isBetween = opener?.value === 'between';
  const label = HOUR_LABEL.at(ctx, opener?.end ?? start);
  const first = readClock(ctx, label?.end ?? opener?.end ?? start, { hasMarker: true });
  if (!first) return null;

  const connectors = isBetween ? BETWEEN_CONNECTORS : RANGE_CONNECTORS;
  if (!connectors.has(freeText(ctx, first.end))) return null;
  const lastStart = HOUR_LABEL.at(ctx, first.end + 1)?.end ?? first.end + 1;
  const last = readClock(ctx, lastStart, { hasMarker: true });
  if (!last) return null;

  const to = toMinutes(last) || END_OF_DAY;
  let from = toMinutes(first);
  // „From 2 to 6 pm”: skrót dotyczy obu godzin, ale w „from 10 to 2 pm” tylko drugiej.
  if (!first.meridiem && last.meridiem === 'pm' && from < 12 * 60 && from + 12 * 60 < to) from += 12 * 60;

  if (!opener && !label && first.isPlain && last.isPlain && (from >= to || hasNumberLabel(ctx, start))) return null;
  if (!isStart(from)) return { start, end: last.end, kind: 'invalid' };
  if (from < to) return { start, end: last.end, kind: 'window', from, to };
  const overflowStart = freeText(ctx, first.end) === '-' ? first.end + 1 : first.end;
  return {
    start, end: first.end, kind: 'window', from, to: END_OF_DAY, overflow: { start: overflowStart, end: last.end },
  };
}

/** „Po 18:30”, „do 20”, „o godz. 17”. */
function readMarked(ctx, start) {
  const marker = CLOCK_MARKERS.at(ctx, start);
  if (marker && freeText(ctx, start) === 'do' && !isPolishDo(ctx, start)) return null;
  const label = HOUR_LABEL.at(ctx, marker?.end ?? start);
  if (!marker && !label) return null;
  const clock = readClock(ctx, label?.end ?? marker.end, { hasMarker: true });
  if (!clock || startsCount(ctx, clock)) return null;

  const span = { start, end: clock.end };
  const minutes = toMinutes(clock);
  const isEnd = marker?.value === 'to' || (marker?.value === 'at' && followsReturn(ctx, start));
  if (isEnd) return { ...span, kind: 'window', from: null, to: minutes || END_OF_DAY };
  return isStart(minutes) ? { ...span, kind: 'window', from: minutes, to: null } : { ...span, kind: 'invalid' };
}

function followsReturn(ctx, start) {
  return [1, 2, 3].some((distance) => RETURN_WORDS.has(freeText(ctx, start - distance)));
}

/** Bez słowa przed liczbą godziną jest tylko „18:00” albo „6pm”. */
function readBare(ctx, start) {
  const clock = readClock(ctx, start, { hasMarker: false });
  if (!clock || clock.isPlain) return null;
  const minutes = toMinutes(clock);
  const span = { start, end: clock.end };
  return isStart(minutes) ? { ...span, kind: 'window', from: minutes, to: null } : { ...span, kind: 'invalid' };
}

/** „Od 5 do 10 osób” to nie godziny. */
function startsCount(ctx, { end }) {
  if (!RANGE_CONNECTORS.has(freeText(ctx, end))) return false;
  const next = readLiteral(ctx, end + 1);
  return next !== null && !HOUR_UNITS.has(ctx.tokens[next.end]?.text) && hasUnitAfter(ctx, next.end);
}

function hasNumberLabel(ctx, start) {
  return ctx.tokens.slice(Math.max(0, start - LABEL_DISTANCE), start).some(({ text }) => NUMBER_LABELS.has(text));
}

/**
 * Jedna godzina: „18”, „18:30”, „18-tej”, „6 pm”, „7 wieczorem” albo „północ”. Zapis z kropką
 * („18.30”) wymaga słowa przed liczbą lub zakresu. Daty zajął już wcześniejszy krok.
 *
 * @returns {{ end: number, hour: number, minute: number, meridiem: 'am' | 'pm' | null, isPlain: boolean } | null}
 */
function readClock(ctx, start, { hasMarker }) {
  const wordHour = CLOCK_WORDS.get(freeText(ctx, start));
  if (wordHour !== undefined) {
    return hasMarker ? { end: start + 1, hour: wordHour, minute: 0, meridiem: null, isPlain: false } : null;
  }
  const literal = readClockLiteral(ctx, start, hasMarker);
  if (!literal) return null;

  let { end } = literal;
  const { hour, minute, hasMinutes } = literal;
  const meridiem = MERIDIEMS.at(ctx, end);
  const isShort = meridiem !== null && SHORT_MERIDIEMS.has(freeText(ctx, end));
  if (meridiem && hour >= 1 && hour <= (isShort ? 12 : 11) && (isShort || hasMarker)) {
    return { end: meridiem.end, hour, minute, meridiem: meridiem.value, isPlain: false };
  }

  const suffixEnd = readHourSuffix(ctx, end);
  if (suffixEnd !== null) end = suffixEnd;
  else if (!hasMinutes && hasUnitAfter(ctx, end)) return null;
  if (ctx.tokens[end]?.kind === 'number' && ctx.tokens[end].glued) return null;
  return { end, hour, minute, meridiem: null, isPlain: !hasMinutes };
}

function readClockLiteral(ctx, start, hasMarker) {
  const literal = isLiteralStart(ctx, start) || (hasMarker && ctx.tokens[start - 1]?.text === '-')
    ? readLiteral(ctx, start) : null;
  if (!literal) return null;
  const { end, parts: [hourText, minuteText = '00'], separators } = literal;
  if (!['', ':'].includes(separators) && !(separators === '.' && hasMarker)) return null;
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const isValid = hourText.length <= 2 && minuteText.length === 2 && minute < 60 && hour * 60 + minute <= END_OF_DAY;
  return isValid ? { end, hour, minute, hasMinutes: separators !== '' } : null;
}

/** „18h”, „18 godz.”, „18-tej”, „18 o'clock”. */
function readHourSuffix(ctx, start) {
  const text = freeText(ctx, start);
  if (text === 'h' || text === 'oclock') return start + 1;
  if (text === 'godz') return freeText(ctx, start + 1) === '.' ? start + 2 : start + 1;
  return text === '-' && HOUR_SUFFIXES.has(freeText(ctx, start + 1)) && ctx.tokens[start + 1].glued ? start + 2 : null;
}

function toMinutes({ hour, minute, meridiem }) {
  if (!meridiem) return hour * 60 + minute;
  return (hour % 12 + (meridiem === 'pm' ? 12 : 0)) * 60 + minute;
}

/** Okno musi zaczynać się przed 23:59. */
function isStart(minutes) {
  return minutes < END_OF_DAY - 1;
}
