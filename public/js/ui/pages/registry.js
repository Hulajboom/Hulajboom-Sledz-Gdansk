/**
 * Strony z menu. Żeby zbudować stronę, zmień tylko jej plik i dodaj teksty w jej grupie
 * w i18n.js. Nie trzeba zmieniać app.js, routera ani tego pliku.
 *
 * Funkcja `create…Page()` działa raz, przy starcie aplikacji, i zwraca `{ element, refresh? }`:
 * - `element` to cała strona z jednym `h2` z `tabindex="-1"`. Dostaje on fokus po otwarciu
 *   strony, a jego tekst trafia do tytułu karty przeglądarki;
 * - `refresh` (opcjonalna) działa po zmianie języka. Teksty podane jako funkcje (patrz `h`
 *   w dom.js) odświeżają się same.
 *
 * Aplikacja sama ukrywa i pokazuje `element`. Nazwy sekcji są w sections.js.
 */
import { createAiPage } from './aiPage.js';
import { createCalendarPage } from './calendarPage.js';
import { createProfilePage } from './profilePage.js';
import { createSettingsPage } from './settingsPage.js';

export const PAGES = {
  ai: createAiPage,
  profile: createProfilePage,
  calendar: createCalendarPage,
  settings: createSettingsPage,
};
