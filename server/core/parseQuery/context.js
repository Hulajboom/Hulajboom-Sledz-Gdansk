import {
  ABBREVIATIONS, AFTER_NEGATION, CONNECTORS, EN_AUXILIARIES, EN_ONLY_AFTER_NO, NEGATION_FILLERS,
  NEGATORS, PREPOSITIONS, SENTENCE_LINKS, TO_DO_OPENERS,
} from './commonWords.js';
import { tokenize } from './tokens.js';

const MAX_NEGATION_DISTANCE = 5;

/**
 * @typedef {{ start: number, end: number }} Span zakres indeksów tokenów; `end` do niego nie należy
 *
 * @typedef {object} Context stan jednego wywołania parsera
 * @property {string} text
 * @property {'pl' | 'uk' | 'en'} lang
 * @property {import('./tokens.js').Token[]} tokens
 * @property {boolean[]} claims tokeny, których następne kroki już nie odczytują
 * @property {(Span & { field: string })[]} used
 * @property {Span[]} rejected
 */

/** @returns {Context} */
export function createContext(text, lang) {
  const tokens = tokenize(text);
  return { text, lang, tokens, claims: tokens.map(() => false), used: [], rejected: [] };
}

/** Zajmuje tokeny. Czy fragment jest zrozumiany, decyduje potem `use` albo `reject`. */
export function claim(ctx, { start, end }) {
  ctx.claims.fill(true, start, end);
}

/** Fragment ustawił pole `field`. */
export function use(ctx, { start, end }, field) {
  claim(ctx, { start, end });
  ctx.used.push({ start, end, field });
}

/** Rozpoznany fragment, którego nie można użyć. */
export function reject(ctx, { start, end }) {
  claim(ctx, { start, end });
  ctx.rejected.push({ start, end });
}

/** Fragment oryginalnego tekstu, z pierwotną pisownią. */
export function quote({ text, tokens }, { start, end }) {
  return text.slice(tokens[start].start, tokens[end - 1].end);
}

/** Tekst tokenu; `''` poza tekstem i dla zajętego tokenu. */
export function freeText({ tokens, claims }, index) {
  return tokens[index] && !claims[index] ? tokens[index].text : '';
}

/** Czy znak interpunkcyjny oddziela części zdania. Znak w środku liczby lub nazwy ich nie oddziela. */
export function isBoundary({ tokens }, index) {
  const token = tokens[index];
  if (token?.kind !== 'symbol') return false;
  const previous = tokens[index - 1];
  const next = tokens[index + 1];
  const isInside = token.glued && next?.glued === true;
  if (token.text === ',') return !(isInside && previous.kind === 'number' && next.kind === 'number');
  if (token.text === '.' && ABBREVIATIONS.has(previous?.text)) return false;
  return !isInside && !isCurrencySign(token);
}

export function isCurrencySign({ text }) {
  return /^\p{Sc}$/u.test(text);
}

/**
 * Czy fragmenty łączy co najmniej jeden spójnik lub przecinek, a poza tym są między nimi
 * najwyżej przyimki („dziś albo w sobotę”).
 */
export function areJoined({ tokens, claims }, left, right) {
  let joined = false;
  for (let index = left.end; index < right.start; index += 1) {
    const { text } = tokens[index];
    if (claims[index]) return false;
    if (CONNECTORS.has(text)) joined = true;
    else if (!PREPOSITIONS.has(text)) return false;
  }
  return joined;
}

/**
 * Szuka przeczenia tuż przed fragmentem albo tuż po nim. Przed fragmentem mogą jeszcze stać
 * słowa z `fillers` („nie musi być za darmo”).
 *
 * @param {Context} ctx
 * @param {Span} span
 * @param {{ fillers?: Set<string> }} [options]
 * @returns {Span | null} fragment razem z przeczeniem
 */
export function findNegation(ctx, span, { fillers = NEGATION_FILLERS } = {}) {
  const after = AFTER_NEGATION.at(ctx, span.end);
  if (after && endsClause(ctx, after.end)) return { start: span.start, end: after.end };

  const start = findNegatorBefore(ctx, span.start, fillers);
  return start === null ? null : { start, end: span.end };
}

/** Indeks przeczenia przed tokenem `end`; między nimi mogą być tylko słowa z `fillers`. */
export function findNegatorBefore(ctx, end, fillers) {
  for (let index = end - 1; index >= end - MAX_NEGATION_DISTANCE; index -= 1) {
    if (isNegator(ctx, index)) return index;
    if (!fillers.has(freeText(ctx, index))) return null;
  }
  return null;
}

/**
 * „No” po polsku to zwykle partykuła („no to kino”), a po angielsku przeczenie. Rozstrzyga
 * `lang`, chyba że następne słowo jest tylko angielskie („no concerts”).
 */
export function isNegator(ctx, index) {
  const text = freeText(ctx, index);
  if (text !== 'no') return NEGATORS.has(text);
  return ctx.lang === 'en' || EN_ONLY_AFTER_NO.has(ctx.tokens[index + 1]?.text);
}

function endsClause(ctx, index) {
  return index >= ctx.tokens.length || isBoundary(ctx, index) || SENTENCE_LINKS.has(ctx.tokens[index].text);
}

/**
 * Polski przyimek „do”, a nie angielski czasownik („what can I do”, „things to do”).
 * Samo „to do” jest niejednoznaczne, więc rozstrzyga `lang`.
 */
export function isPolishDo({ tokens, lang }, index) {
  if (tokens[index]?.text !== 'do') return false;
  const previous = tokens[index - 1]?.text;
  const beforePrevious = tokens[index - 2]?.text;
  if (previous === 'to') return lang !== 'en' && !TO_DO_OPENERS.has(beforePrevious);
  return !EN_AUXILIARIES.has(previous)
    && !(['i', 'we', 'you'].includes(previous) && EN_AUXILIARIES.has(beforePrevious));
}
