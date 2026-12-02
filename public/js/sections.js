/**
 * Sekcje menu i wpisy historii. Czyste funkcje, bez DOM-u. We wpisie są tylko nazwy widoków
 * i id pytania:
 * - `view`: widok z sekcji głównej albo nazwa innej sekcji,
 * - `home` i `id`: ostatni widok sekcji głównej i jego pytanie, do których wraca „Główna”,
 * - `from`: widok z poprzedniego wpisu.
 *
 * @typedef {{ view: string, home: string, id: string | null, from: string | null }} Entry
 */

/** Kolejność w menu. Każda sekcja poza `home` ma stronę w `ui/pages/registry.js`. */
export const SECTIONS = ['ai', 'home', 'profile', 'calendar', 'settings'];
const HOME_VIEWS = ['start', 'where', 'results'];
const VIEWS = [...HOME_VIEWS, ...SECTIONS.filter((name) => name !== 'home')];

/** @param {string} view @returns {string} */
export function sectionOf(view) {
  return HOME_VIEWS.includes(view) ? 'home' : view;
}

/** Domyślny widok startowy aplikacji: ekran Asystenta AI. @returns {Entry} */
export function defaultEntry() {
  return { view: 'ai', home: 'start', id: null, from: null };
}

/** @param {string} [view] @param {string | null} [id] @param {string | null} [from] @returns {Entry} */
export function homeEntry(view = 'start', id = null, from = null) {
  return { view, home: view, id, from };
}

/**
 * Odczytuje wpis historii. Nieznane nazwy pomija.
 * @param {unknown} value
 * @returns {Entry}
 */
export function readEntry(value) {
  const { view, home, id, from } = value ?? {};
  if (!VIEWS.includes(view)) return defaultEntry();
  const homeView = HOME_VIEWS.includes(view) ? view : home;
  return {
    view,
    home: HOME_VIEWS.includes(homeView) ? homeView : 'start',
    id: typeof id === 'string' ? id : null,
    from: VIEWS.includes(from) ? from : null,
  };
}

/**
 * Wpis, który otwiera wybór w menu. Ponowny wybór tej samej sekcji niczego nie zmienia: na mapie
 * pytanie otwiera pasek „Czego szukasz?”.
 * @param {string} section
 * @param {Entry} current
 * @returns {Entry | null} `null` niczego nie zmienia
 */
export function chooseSection(section, current) {
  const { view, home, id } = current;
  if (!SECTIONS.includes(section)) return null;
  if (sectionOf(view) !== section) return { view: section === 'home' ? home : section, home, id, from: view };
  return null;
}

/**
 * Czy „Wstecz” na pewno prowadzi do ekranu startowego. Po przejściu przez inne sekcje może
 * prowadzić gdzie indziej.
 * @param {Entry} current
 */
export function canGoBackToStart({ view, from }) {
  return sectionOf(view) === 'home' && view !== 'start' && from === 'start';
}
