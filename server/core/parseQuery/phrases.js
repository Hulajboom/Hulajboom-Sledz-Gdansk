import { foldWord } from './tokens.js';

/**
 * Dopasowuje frazy do tokenów, bez wyrażeń regularnych. Frazy oddziela średnik, a słowa spacja.
 * - `a|b`: jedno z kilku słów
 * - `koncert*`: słowo o takim początku
 * - `się?`: element opcjonalny (najwyżej kilka w jednej frazie, bo każdy podwaja liczbę wariantów)
 * - `!z|ze` na końcu: następny token nie może być żadnym z tych słów
 *
 * Myślnik i kropka są osobnymi tokenami, więc „stand-up” to `stand -? up`. Wygrywa najdłuższa
 * fraza, a przy równej długości ta zapisana wcześniej.
 *
 * @template T
 * @param {[T, string][]} entries wartość i jej frazy
 */
export function createMatcher(entries) {
  const byFirstWord = new Map();
  const byFirstPrefix = [];
  let maxLength = 0;

  for (const [value, text] of entries) {
    for (const phrase of splitPhrases(text).flatMap((source) => compile(source, value))) {
      maxLength = Math.max(maxLength, phrase.elements.length);
      for (const { word, prefix } of phrase.elements[0]) {
        if (prefix) {
          byFirstPrefix.push({ word, phrase });
        } else {
          if (!byFirstWord.has(word)) byFirstWord.set(word, []);
          byFirstWord.get(word).push(phrase);
        }
      }
    }
  }

  /**
   * Najdłuższa fraza zaczynająca się od tokenu `start`.
   * @param {import('./context.js').Context} ctx
   * @param {number} start
   * @param {{ end?: number | null }} [options] `end`: fraza musi się tu skończyć
   * @returns {{ start: number, end: number, value: T } | null}
   */
  function at({ tokens, claims }, start, { end = null } = {}) {
    const first = tokens[start];
    if (!first || claims[start]) return null;

    let best = null;
    const consider = ({ elements, forbidden, value }) => {
      const phraseEnd = start + elements.length;
      if (phraseEnd > tokens.length || (end !== null && phraseEnd !== end)) return;
      if (best && phraseEnd <= best.end) return;
      const matches = elements.every((options, offset) => (
        !claims[start + offset] && matchesAny(options, tokens[start + offset].text)
      ));
      const isForbidden = forbidden && phraseEnd < tokens.length && matchesAny(forbidden, tokens[phraseEnd].text);
      if (matches && !isForbidden) best = { start, end: phraseEnd, value };
    };
    byFirstWord.get(first.text)?.forEach(consider);
    for (const { word, phrase } of byFirstPrefix) {
      if (first.text.startsWith(word)) consider(phrase);
    }
    return best;
  }

  return {
    at,

    /** Najdłuższa fraza kończąca się tuż przed tokenem `end`. */
    before(ctx, end) {
      for (let start = Math.max(0, end - maxLength); start < end; start += 1) {
        const match = at(ctx, start, { end });
        if (match) return match;
      }
      return null;
    },

    /** Wszystkie rozłączne frazy, od lewej do prawej. */
    all(ctx) {
      const matches = [];
      for (let index = 0; index < ctx.tokens.length;) {
        const match = at(ctx, index);
        if (match) matches.push(match);
        index = match?.end ?? index + 1;
      }
      return matches;
    },
  };
}

/** Zbiór pojedynczych słów rozdzielonych spacjami. */
export function wordSet(text) {
  return new Set(text.split(/\s+/).filter(Boolean).map(foldWord));
}

function splitPhrases(text) {
  return text.split(';').map((item) => item.trim()).filter(Boolean);
}

/** Rozwija elementy opcjonalne, więc samo dopasowanie nie wymaga nawrotów. */
function compile(source, value) {
  const parts = source.split(/\s+/);
  const forbidden = parts.at(-1).startsWith('!') ? parseOptions(parts.pop().slice(1)) : null;
  let variants = [[]];
  for (const part of parts) {
    const optional = part.endsWith('?');
    const options = parseOptions(optional ? part.slice(0, -1) : part);
    const extended = variants.map((variant) => [...variant, options]);
    variants = optional ? [...extended, ...variants] : extended;
  }
  return variants
    .filter((elements) => elements.length > 0)
    .map((elements) => ({ elements, forbidden, value }));
}

function parseOptions(text) {
  return text.split('|').map((option) => {
    const prefix = option.endsWith('*');
    return { word: foldWord(prefix ? option.slice(0, -1) : option), prefix };
  });
}

function matchesAny(options, text) {
  return options.some(({ word, prefix }) => (prefix ? text.startsWith(word) : text === word));
}
