import {
  AMOUNT_SUFFIX, AVAILABILITY, BETWEEN_CONNECTORS, BETWEEN_OPENERS, BUDGET_LABEL, FREE, FREE_AROUND_DATE,
  FREE_LINKS_AFTER, FREE_MAYBE_BEFORE, FREE_PERSON_BEFORE, FREE_PRICE_BEFORE, FREE_PRICE_BEFORE_BE,
  FREE_SUFFIX_BEFORE, FREE_TIME_AFTER, NO_LIMIT, PREFERENCE, RANGE_CONNECTORS, RANGE_OPENERS,
  SPEND_VERBS, SPOKEN_TENS, TIME_OPENERS,
} from './budgetWords.js';
import { ALTERNATIVES, VERB_NEGATION_FILLERS } from './commonWords.js';
import { areJoined, claim, findNegation, freeText, isBoundary, reject, use } from './context.js';
import { hasUnitAfter, isLiteralStart, readLimit, readLiteral, toDecimal } from './numbers.js';
import { CURRENCY, TENS_OF_ZLOTY } from './numberWords.js';

const MAX_BUDGET = 100_000;

/**
 * @typedef {import('./context.js').Span & {
 *   value: number | null,
 *   kind: 'firm' | 'plain' | 'preference',
 * }} Mention `value: null` oznacza „bez limitu”
 */

/**
 * Czyta budżet.
 * - Najpierw liczą się wyraźne limity („do 50 zł”, „budżet 50”, zakres cen, „za darmo”), a gdy
 *   ich nie ma, zwykłe kwoty („50 zł”). Wygrywa najniższa wartość. Z zakresu bierzemy górną.
 * - „Najlepiej za darmo” i „za darmo albo do 20 zł” ustępują podanej kwocie.
 * - „20 zł na osobę” to 20: ceny w danych też są za jeden bilet, więc nic nie mnożymy.
 * - „Bez limitu” to podany budżet `null`, o ile nie ma żadnej kwoty.
 * - Pozostałe fragmenty (minimum, kwoty ujemne, „5 zł taniej”, inne waluty) są niezrozumiane.
 *
 * @param {import('./context.js').Context} ctx
 * @returns {{ budget: number | null, isStated: boolean }}
 */
export function extractBudget(ctx) {
  const mentions = [...findFree(ctx), ...findAmounts(ctx), ...findNoLimit(ctx)]
    .sort((a, b) => a.start - b.start);
  markPreferences(ctx, mentions);

  const numeric = mentions.filter(({ value }) => value !== null);
  const strongest = ['firm', 'plain', 'preference']
    .map((kind) => numeric.filter((mention) => mention.kind === kind))
    .find((list) => list.length > 0);
  const budget = strongest ? Math.min(...strongest.map(({ value }) => value)) : null;
  for (const mention of mentions) {
    if (mention.value === budget) use(ctx, mention, 'budget');
    else reject(ctx, mention);
    // „Nie mam dziś kasy”: „dziś” odczyta jeszcze krok z datami.
    if (mention.dateIndex) ctx.claims[mention.dateIndex] = false;
  }
  return { budget, isStated: mentions.length > 0 };
}

/** Zajmuje fragment. Zaprzeczony od razu odrzuca i zwraca pustą listę. */
function accept(ctx, mention) {
  const negated = findNegation(ctx, mention, { fillers: VERB_NEGATION_FILLERS });
  if (negated) {
    reject(ctx, negated);
    return [];
  }
  claim(ctx, mention);
  return [mention];
}

function findFree(ctx) {
  const free = (span) => ({ start: span.start, end: span.end, value: 0, kind: 'firm' });
  const mentions = FREE_AROUND_DATE.all(ctx)
    .flatMap((span) => accept(ctx, { ...free(span), dateIndex: span.start + 2 }));
  mentions.push(...FREE.all(ctx).flatMap((span) => accept(ctx, free(span))));
  ctx.tokens.forEach((token, index) => {
    if (!isFreePrice(ctx, index)) return;
    const start = freeText(ctx, index - 1) === 'for' ? index - 1 : index;
    mentions.push(...accept(ctx, free({ start, end: index + 1 })));
  });
  return mentions;
}

/** Odróżnia cenę („free events”) od wolnego czasu („I'm free on Saturday”). */
function isFreePrice(ctx, index) {
  if (freeText(ctx, index) !== 'free') return false;
  const previous = freeText(ctx, index - 1);
  const next = ctx.tokens[index + 1];
  if (FREE_SUFFIX_BEFORE.has(previous)) return false;
  if (FREE_PRICE_BEFORE.has(previous)) return true;
  if (previous === 'be' && FREE_PRICE_BEFORE_BE.has(freeText(ctx, index - 2))) return true;
  if (FREE_PERSON_BEFORE.has(previous)) return false;

  const meansTime = next?.kind === 'number' || FREE_TIME_AFTER.has(next?.text);
  const endsThought = !next || isBoundary(ctx, index + 1) || FREE_LINKS_AFTER.has(next.text);
  return !meansTime && !(FREE_MAYBE_BEFORE.has(previous) && endsThought);
}

function findNoLimit(ctx) {
  return NO_LIMIT.all(ctx).flatMap(({ start, end, value: isAboutMoney }) => {
    if (isAboutMoney) return accept(ctx, { start, end, value: null, kind: 'firm' });
    reject(ctx, { start, end });
    return [];
  });
}

function findAmounts(ctx) {
  const mentions = [];
  for (let index = 0; index < ctx.tokens.length; index += 1) {
    const isAmountStart = isLiteralStart(ctx, index) || SPOKEN_TENS.at(ctx, index) !== null;
    const amount = isAmountStart && !ctx.claims[index] ? readAmount(ctx, index) : null;
    if (amount?.isValid) mentions.push(...accept(ctx, amount));
    else if (amount) reject(ctx, amount);
    if (amount) index = amount.end - 1;
  }
  return mentions;
}

/** @returns {(Mention & { isValid: boolean }) | null} `null`, gdy to nie kwota */
function readAmount(ctx, index) {
  const first = readMoney(ctx, index);
  const second = readRangeEnd(ctx, first);
  const last = second ?? first;

  const hasOpener = second !== null && RANGE_OPENERS.has(freeText(ctx, index - 1));
  const limit = hasOpener ? { start: index - 1, kind: 'max' } : readLimit(ctx, index);
  const label = BUDGET_LABEL.before(ctx, limit.start);
  const isSpending = label !== null || SPEND_VERBS.has(freeText(ctx, limit.start - 1));
  if (!last.hasCurrency && (!isSpending || hasUnitAfter(ctx, last.end))) return null;

  const suffix = AMOUNT_SUFFIX.at(ctx, last.end);
  // „O 5 zł taniej” to różnica, a nie kwota.
  const isDifference = suffix?.value === 'unsupported' && freeText(ctx, limit.start - 1) === 'o';
  const isLimit = limit.kind === 'max' || limit.kind === null;
  const isOrdered = second === null || (first.value !== null && first.value <= second.value);
  return {
    start: label?.start ?? (isDifference ? limit.start - 1 : limit.start),
    end: suffix?.end ?? last.end,
    value: last.value,
    kind: limit.kind === 'max' || label || second || last.value === 0 ? 'firm' : 'plain',
    isValid: last.value !== null && last.value <= MAX_BUDGET && isLimit && isOrdered
      && suffix?.value !== 'unsupported',
  };
}

/** Liczba z ewentualną walutą. „1 000 zł” to jedna liczba, ale tylko gdy potem stoi waluta. */
function readMoney(ctx, start) {
  const spoken = SPOKEN_TENS.at(ctx, start);
  if (spoken) return { ...spoken, hasCurrency: true };

  const literal = readLiteral(ctx, start);
  if (literal.separators === '' && TENS_OF_ZLOTY.has(freeText(ctx, literal.end))) {
    const tens = toDecimal(literal);
    return { start, end: literal.end + 1, value: tens === null ? null : tens * 10, hasCurrency: true };
  }
  let { end } = literal;
  let digits = literal.parts[0];
  if (literal.separators === '' && /^[1-9]$/.test(digits)) {
    while (ctx.tokens[end]?.kind === 'number' && /^\d{3}$/.test(freeText(ctx, end))) {
      digits += ctx.tokens[end].text;
      end += 1;
    }
  }
  if (end > literal.end && CURRENCY.has(freeText(ctx, end))) {
    return { start, end: end + 1, value: toDecimal({ parts: [digits], separators: '' }), hasCurrency: true };
  }
  const hasCurrency = CURRENCY.has(freeText(ctx, literal.end));
  return { start, end: literal.end + Number(hasCurrency), value: toDecimal(literal), hasCurrency };
}

/** Górna granica zakresu („20-50 zł”). Po niej musi stać waluta. */
function readRangeEnd(ctx, { start, end, hasCurrency }) {
  const opener = freeText(ctx, start - 1);
  const connector = freeText(ctx, end);
  const isBetween = BETWEEN_OPENERS.has(opener) && BETWEEN_CONNECTORS.has(connector);
  if (!isBetween && !RANGE_CONNECTORS.has(connector)) return null;
  if (!hasCurrency && TIME_OPENERS.has(opener)) return null;
  if (!hasCurrency && RANGE_OPENERS.has(opener) && AVAILABILITY.has(freeText(ctx, start - 2))) return null;
  if (ctx.tokens[end + 1]?.kind !== 'number' || ctx.claims[end + 1]) return null;

  const last = readMoney(ctx, end + 1);
  return last.hasCurrency ? last : null;
}

/** „Za darmo” obok innej kwoty jest preferencją po „najlepiej” albo przy „albo”. */
function markPreferences(ctx, mentions) {
  mentions.forEach((mention, index) => {
    if (mention.value !== 0) return;
    const neighbours = [mentions[index - 1], mentions[index + 1]].filter((item) => item?.value > 0);
    const hasChoice = neighbours.some((other) => (
      mention.start < other.start ? offersChoice(ctx, mention, other) : offersChoice(ctx, other, mention)
    ));
    if (hasChoice || PREFERENCE.before(ctx, mention.start)) mention.kind = 'preference';
  });
}

function offersChoice(ctx, left, right) {
  return areJoined(ctx, left, right)
    && ctx.tokens.slice(left.end, right.start).some(({ text }) => ALTERNATIVES.has(text));
}
