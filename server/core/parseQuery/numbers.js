import { findNegatorBefore, freeText, isCurrencySign, isPolishDo } from './context.js';
import { CURRENCY, LIMIT_MARKERS, LIMIT_NEGATION_FILLERS, UNITS } from './numberWords.js';

const LITERAL_SEPARATORS = new Set(['.', ',', ':', '/']);
const MAX_MARKERS = 3;
const MAX_DIGITS = 6;

/**
 * @typedef {object} NumberLiteral liczby bez odstępów, np. `20,50`, `12:30` i `05.12.2026`
 * @property {number} start
 * @property {number} end
 * @property {string[]} parts
 * @property {string} separators np. `..` dla `05.12.2026`
 */

/**
 * Czyta cały zapis, więc „5.12.2026” nigdy nie jest osobnym „5.12”, a „12:75” samym „12”.
 * @returns {NumberLiteral | null}
 */
export function readLiteral({ tokens, claims }, start) {
  if (tokens[start]?.kind !== 'number' || claims[start]) return null;
  const parts = [tokens[start].text];
  let separators = '';
  let end = start + 1;
  while (
    LITERAL_SEPARATORS.has(tokens[end]?.text) && tokens[end].glued && !claims[end]
      && tokens[end + 1]?.kind === 'number' && tokens[end + 1].glued && !claims[end + 1]
  ) {
    separators += tokens[end].text;
    parts.push(tokens[end + 1].text);
    end += 2;
  }
  return { start, end, parts, separators };
}

/** Czy od tego tokenu zaczyna się samodzielna liczba, a nie część „B12”, „covid-19” lub „12:30”. */
export function isLiteralStart({ tokens }, index) {
  const token = tokens[index];
  if (token?.kind !== 'number') return false;
  const previous = tokens[index - 1];
  if (!token.glued || !previous) return true;
  if (previous.kind === 'word') return false;
  const beforePrevious = tokens[index - 2];
  if (!previous.glued || !beforePrevious) return true;
  if (LITERAL_SEPARATORS.has(previous.text)) return beforePrevious.kind !== 'number';
  return !(previous.text === '-' && beforePrevious.kind === 'word' && !CURRENCY.has(beforePrevious.text));
}

/** Minus przed liczbą. Myślnik w zakresie („12 -20”) i półpauza to nie minus. */
function hasMinus({ text, tokens }, index) {
  const dash = tokens[index - 1];
  return dash?.text === '-' && '-−'.includes(text[dash.start])
    && tokens[index].glued && !dash.glued && tokens[index - 2]?.kind !== 'number';
}

/** @returns {number | null} wartość `20`, `20,5` i `20.50`; `null` dla innych zapisów, np. `007` */
export function toDecimal({ parts: [whole, fraction = ''], separators }) {
  const isDecimal = separators === '' || ((separators === ',' || separators === '.') && fraction.length <= 2);
  const hasLeadingZero = whole.length > 1 && whole.startsWith('0');
  return isDecimal && !hasLeadingZero && whole.length <= MAX_DIGITS ? Number(`${whole}.${fraction || 0}`) : null;
}

/** Czy po liczbie stoi jednostka albo doklejone słowo („12a”, „4-latek”), więc to nie godzina. */
export function hasUnitAfter({ tokens }, end) {
  const next = tokens[end];
  if (!next) return false;
  if (UNITS.has(next.text) || isCurrencySign(next)) return true;
  if (next.kind === 'word') return next.glued;
  return next.text === '-' && next.glued && tokens[end + 1]?.kind === 'word' && tokens[end + 1].glued;
}

/**
 * Czyta słowa limitu stojące przed liczbą („maksymalnie do”). „Nie chcę wydać więcej niż”
 * to górny limit.
 *
 * @returns {{ start: number, kind: 'max' | 'min' | 'negative' | null }} `start` z tymi słowami
 */
export function readLimit(ctx, numberStart) {
  if (hasMinus(ctx, numberStart)) {
    return { start: readLimit(ctx, numberStart - 1).start, kind: 'negative' };
  }
  const kinds = new Set();
  let start = numberStart;
  for (let count = 0; count < MAX_MARKERS; count += 1) {
    const marker = LIMIT_MARKERS.before(ctx, start);
    if (!marker || (freeText(ctx, marker.start) === 'do' && !isPolishDo(ctx, marker.start))) break;
    kinds.add(marker.value);
    start = marker.start;
  }

  if (kinds.has('negative')) return { start, kind: 'negative' };
  if (kinds.has('min')) {
    const negator = findNegatorBefore(ctx, start, LIMIT_NEGATION_FILLERS);
    return negator === null ? { start, kind: 'min' } : { start: negator, kind: 'max' };
  }
  return { start, kind: kinds.has('max') ? 'max' : null };
}
