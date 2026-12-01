/** Wybór języka: zapis na urządzeniu i powiadomienie aplikacji o zmianie. */
import { DEFAULT_LANGUAGE, LANGUAGES, setLanguage } from './i18n.js';

const LANGUAGE_KEY = 'gdansk-na-dzis.lang';
const listeners = new Set();

/**
 * Zapisany wybór jest najważniejszy. Bez niego bierzemy pierwszy znany język przeglądarki, żeby
 * nie trzeba było szukać ustawień w obcym języku.
 *
 * @param {string | null} saved
 * @param {readonly string[]} preferred np. `navigator.languages`
 */
export function detectLanguage(saved, preferred) {
  if (LANGUAGES.includes(saved)) return saved;
  const codes = preferred.map((tag) => tag.toLowerCase().split('-')[0]);
  return codes.find((code) => LANGUAGES.includes(code)) ?? DEFAULT_LANGUAGE;
}

export function startLanguage() {
  let saved = null;
  try {
    saved = localStorage.getItem(LANGUAGE_KEY);
  } catch {
    // Zablokowana pamięć: zostaje język przeglądarki.
  }
  const lang = detectLanguage(saved, navigator.languages ?? []);
  setLanguage(lang);
  document.documentElement.lang = lang;
}

/** @param {() => void} listener */
export function onLanguageChange(listener) {
  listeners.add(listener);
}

/** Zmienia język od razu. @returns {boolean} czy wybór udało się zapisać */
export function chooseLanguage(lang) {
  setLanguage(lang);
  document.documentElement.lang = lang;
  let isSaved = true;
  try {
    localStorage.setItem(LANGUAGE_KEY, lang);
  } catch {
    // Wybór działa do zamknięcia strony.
    isSaved = false;
  }
  for (const listener of listeners) listener();
  return isSaved;
}
