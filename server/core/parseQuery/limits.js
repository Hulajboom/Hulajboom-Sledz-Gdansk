import { freeText, reject, use } from './context.js';
import { isLiteralStart, readLimit, readLiteral, toDecimal } from './numbers.js';
import {
  AGE_CONNECTORS, AGE_HEADERS, AGE_PREFIX, AGE_UNITS, DISTANCE_AFTER, DISTANCE_FROM, KM_UNITS,
  METRE_UNITS, MINUTE_UNITS, WALK_AFTER, WALK_BEFORE,
} from './numberWords.js';
import { PREPOSITIONS } from './commonWords.js';

const MAX_KM = 100;
const MAX_WALK_MINUTES = 240;
const MAX_AGE = 120;

/**
 * Odrzuca wiek („4 i 9 lat”, „w wieku 4 i 9”), żeby nie był godziną ani kwotą. Wieku nie
 * używamy jako danych.
 *
 * @param {import('./context.js').Context} ctx
 * @returns {Set<number>} indeksy, od których zaczyna się wiek (dla „dzieci 4 i 9 lat”)
 */
export function rejectAges(ctx) {
  const starts = new Set();
  const add = (span) => {
    starts.add(span.start);
    reject(ctx, span);
  };
  for (let index = 1; index < ctx.tokens.length; index += 1) {
    if (AGE_UNITS.has(freeText(ctx, index))) {
      const last = freeText(ctx, index - 1) === '-' ? index - 2 : index - 1;
      if (isAge(ctx, last)) add({ start: findAgesStart(ctx, last), end: findAgesEnd(ctx, index) });
    }
  }
  for (const { start, end } of AGE_HEADERS.all(ctx)) {
    if (isAge(ctx, end)) {
      let last = end;
      while (AGE_CONNECTORS.has(freeText(ctx, last + 1)) && isAge(ctx, last + 2)) last += 2;
      add({ start, end: last + 1 });
    }
  }
  return starts;
}

function isAge(ctx, index) {
  return ctx.tokens[index]?.kind === 'number' && !ctx.claims[index] && Number(ctx.tokens[index].text) <= MAX_AGE;
}

/** Cofa się po wyliczeniu. Przecinek nie dołącza godzin: „12-20, 4 i 9 lat”. */
function findAgesStart(ctx, last) {
  let start = last;
  while (isAge(ctx, start - 2)) {
    const connector = freeText(ctx, start - 1);
    const before = freeText(ctx, start - 3);
    const isRange = ['do', 'to', 'до'].includes(connector) && ['od', 'from', 'від'].includes(before);
    const isOtherNumber = connector === ',' && (PREPOSITIONS.has(before) || ['-', '.', ':', 'do'].includes(before));
    if (!isRange && (!AGE_CONNECTORS.has(connector) || isOtherNumber)) break;
    start -= 2;
  }
  return AGE_PREFIX.before(ctx, start)?.start ?? start;
}

/** Dołącza „old” z zapisów „5 years old” i „5-year-old”. */
function findAgesEnd(ctx, unit) {
  const next = freeText(ctx, unit + 1) === '-' ? unit + 2 : unit + 1;
  return ['old', 'olds'].includes(freeText(ctx, next)) ? next + 1 : unit + 1;
}

/**
 * Czyta „do 15 minut pieszo” i „do 3 km”. Przy kilku limitach wybiera najmniejszy. Odległość
 * wymaga słowa limitu albo „od domu”, bo „bieg 5 km” nie jest limitem.
 *
 * @param {import('./context.js').Context} ctx
 * @returns {{ maxWalkMin: number | null, maxKm: number | null }}
 */
export function extractLimits(ctx) {
  const limits = { maxWalkMin: [], maxKm: [] };
  for (let index = 0; index < ctx.tokens.length; index += 1) {
    const literal = isLiteralStart(ctx, index) ? readLiteral(ctx, index) : null;
    const mention = literal && (readWalk(ctx, literal) ?? readDistance(ctx, literal));
    if (mention?.value) limits[mention.field].push(mention);
    else if (mention) reject(ctx, mention);
    if (mention) index = mention.end - 1;
  }
  return {
    maxWalkMin: useSmallest(ctx, limits.maxWalkMin, 'maxWalkMin'),
    maxKm: useSmallest(ctx, limits.maxKm, 'maxKm'),
  };
}

function useSmallest(ctx, mentions, field) {
  if (mentions.length === 0) return null;
  const smallest = Math.min(...mentions.map(({ value }) => value));
  for (const mention of mentions) {
    if (mention.value === smallest) use(ctx, mention, field);
    else reject(ctx, mention);
  }
  return smallest;
}

function readWalk(ctx, literal) {
  const unit = freeText(ctx, literal.end) === '-' ? literal.end + 1 : literal.end;
  if (!MINUTE_UNITS.has(freeText(ctx, unit))) return null;
  const limit = readLimit(ctx, literal.start);
  const after = WALK_AFTER.at(ctx, unit + 1);
  const before = WALK_BEFORE.before(ctx, limit.start);
  if (!after && !before) return null;

  const minutes = toDecimal(literal);
  const isValid = isUpperLimit(limit) && Number.isInteger(minutes) && minutes > 0 && minutes <= MAX_WALK_MINUTES;
  return {
    field: 'maxWalkMin',
    start: before && !after ? before.start : limit.start,
    end: after?.end ?? unit + 1,
    value: isValid ? minutes : null,
  };
}

function readDistance(ctx, literal) {
  const unit = freeText(ctx, literal.end);
  const isKm = KM_UNITS.has(unit);
  if (!isKm && !METRE_UNITS.has(unit)) return null;
  const limit = readLimit(ctx, literal.start);
  const after = DISTANCE_AFTER.at(ctx, literal.end + 1);
  // Przyimek mógł już zostać zajęty razem z dzielnicą („3 km od Oliwy”).
  const isFromPlace = after !== null || DISTANCE_FROM.has(ctx.tokens[literal.end + 1]?.text);

  const number = toDecimal(literal);
  const km = isKm ? number : number / 1000;
  const isValid = (limit.kind === 'max' || (isFromPlace && isUpperLimit(limit)))
    && number !== null && km > 0 && km <= MAX_KM;
  return {
    field: 'maxKm', start: limit.start, end: after?.end ?? literal.end + 1, value: isValid ? km : null,
  };
}

function isUpperLimit({ kind }) {
  return kind === 'max' || kind === null;
}
