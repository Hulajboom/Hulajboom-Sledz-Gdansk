/**
 * Rozpoznaje język wypowiedzi użytkownika w rozmowie z asystentem: polski, ukraiński albo
 * angielski. Czysta funkcja bez sieci. Wynik służy tylko do zaproponowania zmiany języka
 * aplikacji; sam niczego nie przełącza. Przy wątpliwościach zwraca `null`, żeby nie
 * proponować zmiany po krótkim „OK” czy nazwie miejsca.
 */

/** Najmniej liter, od których próbujemy rozpoznać język. */
const MIN_LETTERS = 8;
/** Najmniej słów charakterystycznych dla języka w alfabecie łacińskim. */
const MIN_WORDS = 2;

const UKRAINIAN_ONLY = /[іїєґ]/iu;
const RUSSIAN_ONLY = /[ыэъё]/iu;
const POLISH_LETTERS = /[ąćęłńśźż]/iu;

// Częste krótkie słowa. Bez słów wspólnych dla obu języków (np. „to”, „i”, „a”).
const EN_WORDS = new Set([
  'the', 'and', 'is', 'are', 'what', 'where', 'when', 'want', 'would', 'like', 'can', 'could', 'some',
  'something', 'today', 'tomorrow', 'evening', 'with', 'for', 'from', 'my', 'me', 'you', 'have', 'free',
  'time', 'near', 'closer', 'please', 'show', 'any', 'there', 'about', 'of', 'it', 'im', 'we', 'kids',
]);
const PL_WORDS = new Set([
  'jest', 'nie', 'co', 'na', 'sie', 'do', 'mam', 'chce', 'chcialbym', 'chcialabym', 'jutro', 'dzis',
  'dzisiaj', 'wieczorem', 'gdzie', 'kiedy', 'jak', 'czy', 'mnie', 'mi', 'dla', 'ale', 'tak', 'troche',
  'blizej', 'cos', 'jakies', 'dobra', 'moze', 'prosze', 'czasu', 'zl', 'od', 'po', 'ze', 'jestem',
]);

/**
 * @param {string} text ostateczna transkrypcja jednej wypowiedzi użytkownika
 * @returns {'pl' | 'uk' | 'en' | null}
 */
export function detectSpeechLanguage(text) {
  if (typeof text !== 'string') return null;
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length < MIN_LETTERS) return null;

  const cyrillic = letters.filter((letter) => /\p{Script=Cyrillic}/u.test(letter)).length;
  if (cyrillic / letters.length >= 0.6) {
    // Obsługujemy ukraiński, nie rosyjski: potrzebna jest litera typowo ukraińska.
    return UKRAINIAN_ONLY.test(text) && !RUSSIAN_ONLY.test(text) ? 'uk' : null;
  }
  if (cyrillic > 0) return null;

  const words = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/['’]/g, '')
    .match(/\p{L}+/gu) ?? [];
  const en = words.filter((word) => EN_WORDS.has(word)).length;
  // Polska litera to jeden sygnał, nie dowód: „Gdańsk” pada też w zdaniach po angielsku.
  const pl = words.filter((word) => PL_WORDS.has(word)).length + (POLISH_LETTERS.test(text) ? 1 : 0);
  if (en >= MIN_WORDS && en > pl * 2) return 'en';
  if (pl >= MIN_WORDS && pl > en * 2) return 'pl';
  return null;
}
