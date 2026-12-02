/**
 * Motyw jasny albo ciemny. Wybór zapisujemy tylko na tym urządzeniu (`localStorage`), osobno
 * od profilu, więc „Wyczyść dane” go nie usuwa (tak jak języka). Bez wyboru decyduje system.
 * Pierwsze ustawienie robi theme-init.js w <head>, zanim strona się narysuje.
 */

const THEME_KEY = 'sledz-gdansk.theme';
const SYSTEM_DARK = '(prefers-color-scheme: dark)';

/** @typedef {'light' | 'dark'} Theme */

/** @returns {Theme | null} zapisany wybór albo `null`, gdy decyduje system */
function savedTheme() {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return value === 'dark' || value === 'light' ? value : null;
  } catch {
    return null;
  }
}

/**
 * Wybrany motyw. Przy przenikaniu atrybut na <html> zmienia się dopiero w następnej klatce, więc
 * szybkie kliknięcia czytają stan stąd, a nie z DOM.
 * @type {Theme}
 */
let current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';

/** @returns {Theme} */
export function getTheme() {
  return current;
}

/** Kolor paska przeglądarki na telefonie: tło strony z tokens.css. */
function updateThemeColor() {
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);
  }
  meta.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
}

/** Przenosi wybrany motyw na stronę. */
function apply() {
  // Przy kilku szybkich kliknięciach wygrywa ostatni wybór, nawet gdy przenikania kończą się później.
  document.documentElement.dataset.theme = current;
  updateThemeColor();
}

/**
 * Zmienia motyw z krótkim przenikaniem (View Transitions), o ile przeglądarka je zna, a użytkownik
 * nie ograniczył ruchu.
 * @param {Theme} theme
 */
export function setTheme(theme) {
  current = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Wybór działa do końca wizyty, nawet gdy nie da się go zapisać.
  }
  const canFade = typeof document.startViewTransition === 'function'
    && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (canFade) document.startViewTransition(apply);
  else apply();
  listeners.forEach((listener) => listener(theme));
}

const listeners = new Set();

/** @param {(theme: Theme) => void} listener */
export function onThemeChange(listener) {
  listeners.add(listener);
}

/** Uzgadnia motyw z zapisem i śledzi system, dopóki użytkownik nie wybrał sam. */
export function startTheme() {
  const system = matchMedia(SYSTEM_DARK);
  current = savedTheme() ?? (system.matches ? 'dark' : 'light');
  apply();
  system.addEventListener('change', () => {
    if (savedTheme() !== null) return;
    current = system.matches ? 'dark' : 'light';
    apply();
    listeners.forEach((listener) => listener(current));
  });
}
