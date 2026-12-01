import { fold } from '../text.js';

/**
 * Słowo (także z apostrofem w środku), liczba albo pojedynczy znak. Każda alternatywa zużywa
 * kolejne znaki bez nawrotów, więc czas jest liniowy. U+200B traktujemy jak spację.
 */
const TOKEN = /\p{L}(?:[\p{L}\p{M}\u00AD\u2060]|\u200C|\u200D|['’ʼ`´](?=\p{L}))*|[0-9]+|[^\s\u200B]/gu;
const DASH = /^(?:\p{Pd}|−)$/u;
const IGNORED_IN_WORD = /['’ʼ`´]|\p{Cf}/gu;

/**
 * @typedef {object} Token
 * @property {string} text postać do porównań: małe litery, bez znaków diakrytycznych i apostrofów
 * @property {'word' | 'number' | 'symbol'} kind
 * @property {number} start pozycja w oryginalnym tekście
 * @property {number} end
 * @property {boolean} glued czy między nim a poprzednim tokenem nie ma odstępu
 */

/** Postać słowa do porównań. Tak samo przekształcamy słowniki, więc mogą mieć polskie znaki. */
export function foldWord(word) {
  return fold(word).replace(IGNORED_IN_WORD, '');
}

/**
 * Dzieli tekst na tokeny. Każdy pamięta pozycję w oryginale, więc cytowany fragment jest
 * poprawny także wtedy, gdy `foldWord` zmienia długość (np. NFD albo „й”).
 *
 * @param {string} text
 * @returns {Token[]}
 */
export function tokenize(text) {
  const tokens = [];
  for (const { 0: raw, index } of text.matchAll(TOKEN)) {
    const previousEnd = tokens.at(-1)?.end;
    tokens.push({
      text: DASH.test(raw) ? '-' : foldWord(raw),
      kind: kindOf(raw),
      start: index,
      end: index + raw.length,
      glued: previousEnd === index,
    });
  }
  return tokens;
}

function kindOf(raw) {
  if (/^\p{L}/u.test(raw)) return 'word';
  return /^[0-9]/.test(raw) ? 'number' : 'symbol';
}
