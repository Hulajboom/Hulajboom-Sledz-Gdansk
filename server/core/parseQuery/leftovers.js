import { isBoundary, isCurrencySign, isNegator } from './context.js';
import { STOP_WORDS } from './stopWords.js';

/** Więcej słów bez treści z rzędu rozdziela fragment na dwa. */
const MAX_GAP = 2;
const MAX_NEGATION_DISTANCE = 3;
const SINGLE_LETTER = /^[a-zа-яєіїґ]$/;

/**
 * Znajduje fragmenty z treścią, których nie odczytał żaden krok. Słowa bez treści zostają
 * tylko w środku fragmentu, a przeczenie także na początku („nie lubię przesiadek”).
 *
 * @param {import('./context.js').Context} ctx
 * @returns {import('./context.js').Span[]}
 */
export function findLeftovers(ctx) {
  const spans = [];
  let current = null;
  let runStart = 0;
  for (let index = 0; index < ctx.tokens.length; index += 1) {
    if (ctx.claims[index] || isBoundary(ctx, index)) {
      current = null;
      runStart = index + 1;
    } else if (isMeaningful(ctx, index)) {
      if (current && index - current.end <= MAX_GAP) {
        current.end = index + 1;
      } else {
        current = { start: includeNegation(ctx, index, Math.max(runStart, current?.end ?? 0)), end: index + 1 };
        spans.push(current);
      }
    }
  }
  return spans;
}

/** Liczby, znaki walut i słowa spoza listy. Emoji i pojedyncze litery (poza „B12”) nie mają treści. */
function isMeaningful(ctx, index) {
  const token = ctx.tokens[index];
  if (token.kind === 'symbol') return isCurrencySign(token);
  if (token.kind === 'number') return true;
  const next = ctx.tokens[index + 1];
  if (next?.kind === 'number' && next.glued) return true;
  return !SINGLE_LETTER.test(token.text) && !STOP_WORDS.has(token.text) && !isNegator(ctx, index);
}

function includeNegation(ctx, start, limit) {
  for (let index = start - 1; index >= Math.max(limit, start - MAX_NEGATION_DISTANCE); index -= 1) {
    if (isNegator(ctx, index)) return index;
  }
  return start;
}
