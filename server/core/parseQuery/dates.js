import { addDays, diffDays, weekday } from '../time.js';
import { NEGATION_FILLERS } from './commonWords.js';
import { areJoined, claim, findNegation, freeText, isPolishDo, reject, use } from './context.js';
import { DATE_PREPOSITIONS, END_OF_WEEK } from './dateWords.js';
import { wordSet } from './phrases.js';
import {
  isPoint, readDate, readDateRange, resolvePeriod, resolvePoint, resolveRange,
} from './readDate.js';

/** Najdłuższy zakres, który przyjmuje `validateParams`. */
const MAX_RANGE_DAYS = 31;
const FILLERS = new Set([...NEGATION_FILLERS, ...wordSet('mogę możemy can можу можемо')]);
const APPOSITION = new Set([',', '(', ')']);

/**
 * @typedef {import('./context.js').Span & {
 *   date: string, dateTo: string, atom: import('./readDate.js').DateAtom | null,
 * }} Mention dla jednego dnia `date` i `dateTo` są równe
 */

/**
 * Ustala datę lub zakres. Bez daty wybiera dziś. Kolejne daty porównuje z wcześniejszymi:
 * 1. Część wspólna zawęża zakres („w tym tygodniu, w sobotę” → sobota).
 * 2. Sąsiednie dni połączone spójnikiem lub przecinkiem tworzą zakres („dziś albo jutro”).
 * 3. W innych przypadkach zostaje wcześniejsza data, a następna jest niezrozumiana.
 *
 * Minione i niemożliwe daty są niezrozumiane. Dzień tygodnia przy dacie kalendarzowej
 * („w sobotę 12 grudnia”) tylko ją potwierdza.
 *
 * @param {import('./context.js').Context} ctx
 * @param {string} today
 * @returns {{ date: string, dateTo: string | null, parts: string[] }} `parts`: pory dnia,
 *   które zawiera sama data, np. `evening` dla „tonight”
 */
export function extractDates(ctx, today) {
  const mentions = confirmWeekdays(ctx, findMentions(ctx, today));
  let current = null;
  let last = null;
  const parts = [];
  for (const mention of mentions) {
    const next = current === null ? mention : combine(ctx, current, last, mention);
    if (next === null) {
      reject(ctx, mention);
      continue;
    }
    current = { date: next.date, dateTo: next.dateTo };
    last = mention;
    if (mention.atom?.part) parts.push(mention.atom.part);
    use(ctx, mention, 'date');
  }
  const { date, dateTo } = current ?? { date: today, dateTo: today };
  return { date, dateTo: dateTo === date ? null : dateTo, parts };
}

function combine(ctx, current, last, mention) {
  const date = current.date > mention.date ? current.date : mention.date;
  const dateTo = current.dateTo < mention.dateTo ? current.dateTo : mention.dateTo;
  if (date <= dateTo) return { date, dateTo };

  // Okresy są rozłączne, więc `dateTo` i `date` to ich bliższe krańce.
  const isAdjacent = addDays(dateTo, 1) === date;
  const start = current.date < mention.date ? current.date : mention.date;
  const end = current.dateTo > mention.dateTo ? current.dateTo : mention.dateTo;
  const isShort = diffDays(start, end) < MAX_RANGE_DAYS;
  return isAdjacent && isShort && areJoined(ctx, last, mention) ? { date: start, dateTo: end } : null;
}

/** @returns {(Mention | { start: number, end: number, date: null, atom: object | null })[]} */
function findMentions(ctx, today) {
  const mentions = [];
  for (let index = 0; index < ctx.tokens.length;) {
    const found = readMention(ctx, index, today);
    if (!found) {
      index += 1;
      continue;
    }
    const negated = findNegation(ctx, found, { fillers: FILLERS });
    if (negated) {
      reject(ctx, negated);
    } else {
      claim(ctx, found);
      mentions.push(found);
    }
    index = Math.max(found.end, negated?.end ?? 0);
  }
  return mentions;
}

function readMention(ctx, start, today) {
  const endOfWeek = END_OF_WEEK.at(ctx, start);
  if (endOfWeek) {
    return { ...resolvePeriod({ type: 'week', isNext: false }, today), start, end: endOfWeek.end, atom: null };
  }
  const preposition = DATE_PREPOSITIONS.at(ctx, start);
  if (!preposition) return readPlain(ctx, start, today);

  const atom = readDate(ctx, preposition.end);
  // „What can I do tomorrow” to angielski czasownik, a nie „do jutra”.
  if (freeText(ctx, start) === 'do' && (atom?.english || !isPolishDo(ctx, start))) return null;
  const isBetween = preposition.value === 'between';
  const isRecurring = atom?.genitive && ['w', 'we'].includes(freeText(ctx, start));
  if (preposition.value === 'unsupported' || isRecurring) {
    return atom && { start, end: atom.end, date: null, atom };
  }
  if (preposition.value === 'until') {
    return atom && { start, end: atom.end, atom, ...resolveUntil(atom, today) };
  }
  const found = readPlain(ctx, preposition.end, today, { isBetween });
  return found && { ...found, start };
}

function readPlain(ctx, start, today, { isBetween = false } = {}) {
  const range = readDateRange(ctx, start, { isBetween });
  if (range) {
    return { start, end: range.end, atom: null, ...limitLength(resolveRange(range, today)) };
  }
  const atom = isBetween ? null : readDate(ctx, start);
  if (!atom) return null;
  const { end, type } = atom;
  if (type === 'weekend' || type === 'week') return { start, end, atom, ...resolvePeriod(atom, today) };
  const date = isPoint(atom) ? resolvePoint(atom, today) : null;
  return { start, end, atom, date: date !== null && date >= today ? date : null, dateTo: date };
}

/** „Do soboty” to zakres od dzisiaj. */
function resolveUntil(atom, today) {
  const dateTo = isPoint(atom) ? resolvePoint(atom, today) : null;
  return limitLength(dateTo !== null && dateTo >= today ? { date: today, dateTo } : null);
}

function limitLength(range) {
  const isValid = range !== null && diffDays(range.date, range.dateTo) < MAX_RANGE_DAYS;
  return isValid ? range : { date: null, dateTo: null };
}

/**
 * Dopasowuje dzień tygodnia do sąsiedniej daty z kalendarza i odrzuca niepoprawne daty.
 * Jeśli ta data minęła lub nie istnieje, odrzuca też dzień tygodnia, żeby „w niedzielę
 * 29 listopada” nie stało się po cichu następną niedzielą.
 */
function confirmWeekdays(ctx, mentions) {
  const result = mentions.map((mention, index) => {
    if (mention.atom?.type !== 'weekday') return mention;
    const neighbour = [mentions[index + 1], mentions[index - 1]].find((other) => (
      other?.atom?.type === 'calendar' && isApposition(ctx, mention, other)
    ));
    if (!neighbour || (neighbour.date !== null && weekday(neighbour.date) !== mention.atom.day)) return mention;
    return { ...mention, date: neighbour.date, dateTo: neighbour.dateTo };
  });
  for (const mention of result) {
    if (mention.date === null) reject(ctx, mention);
  }
  return result.filter(({ date }) => date !== null);
}

function isApposition({ tokens }, a, b) {
  const [left, right] = a.start < b.start ? [a, b] : [b, a];
  return tokens.slice(left.end, right.start).every(({ text }) => APPOSITION.has(text));
}
