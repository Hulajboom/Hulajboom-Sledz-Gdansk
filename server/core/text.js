import { load } from 'cheerio/slim';

const BLOCKS = 'p,div,li,ul,ol,tr,td,th,dt,dd,section,article,header,footer,h1,h2,h3,h4,h5,h6,blockquote';

/** Małe litery bez znaków diakrytycznych („Łódź” → „lodz”). Nie zmienia interpunkcji. */
export function fold(text) {
  return String(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ł/g, 'l');
}

/** Klucz do porównywania nazw: bez wielkości liter, diakrytyków i interpunkcji. */
export function nameKey(text) {
  return fold(text ?? '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Porównanie niezależne od języka systemu, żeby kolejność była zawsze taka sama. */
export function compareText(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Zamienia HTML na zwykły tekst: usuwa znaczniki i skrypty, dekoduje encje.
 * @param {unknown} value
 * @param {{ maxLength?: number, multiline?: boolean }} [options]
 * @returns {string | null} `null`, gdy to nie tekst albo nic w nim nie zostało
 */
export function toPlainText(value, { maxLength = 300, multiline = false } = {}) {
  if (typeof value !== 'string') return null;
  let text = /[<&]/.test(value) ? htmlToText(value) : value;

  text = text
    .normalize('NFC')
    .replace(/\r\n?|[\p{Zl}\p{Zp}]/gu, '\n')
    // Znaki sterujące i niewidoczne znaki formatujące (np. zmiana kierunku tekstu).
    .replace(/(?![\n\t])[\p{Cc}\p{Cf}]/gu, '')
    .replace(/[^\S\n]+/g, ' ');
  text = multiline
    ? text.replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    : text.replace(/\s+/g, ' ').trim();

  if (!text) return null;
  return text.length > maxLength ? `${text.slice(0, maxLength - 1).toWellFormed().trimEnd()}…` : text;
}

function htmlToText(html) {
  const $ = load(html, null, false);
  $('script,style,noscript,template,iframe,svg').remove();
  $('br').replaceWith('\n');
  $(BLOCKS).append('\n');
  return $.root().text();
}
