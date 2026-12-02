/**
 * Widoki, sekcje i historia przeglądarki. Wpis (patrz sections.js) ma tylko nazwy widoków
 * i id pytania, a adres strony się nie zmienia. Krok „Skąd ruszasz?” dodaje wpis, który
 * wyniki zastępują, więc od ekranu startowego do wyników prowadzi zawsze jeden wpis.
 */
import { lastDay } from './query.js';
import {
  canGoBackToStart, chooseSection, defaultEntry, homeEntry, readEntry, sectionOf,
} from './sections.js';
import { state, update } from './state.js';

let current = defaultEntry();
/** Chroni przed drugim `history.back()`, zanim przeglądarka obsłuży pierwsze. */
let isGoingBack = false;

function show(entry) {
  current = entry;
  update({ view: entry.view, visits: state.visits + 1 });
}

function push(entry) {
  history.pushState(entry, '');
  show(entry);
}

/**
 * Otwiera widok sekcji głównej.
 * @param {'start' | 'where' | 'results'} view
 * @param {{ id?: string | null, replace?: boolean }} [options]
 */
export function navigate(view, { id = null, replace = false } = {}) {
  if (!replace) {
    push(homeEntry(view, id, current.view));
    return;
  }
  const entry = homeEntry(view, id, current.from);
  history.replaceState(entry, '');
  show(entry);
}

/**
 * Otwiera sekcję z menu. Ponowny wybór tej samej sekcji niczego nie zmienia. „Mapa” prowadzi
 * na mapę z ostatnim wyszukiwaniem (także z pytania i po starcie na AI), a nie do pytania.
 * @param {string} section
 */
export function openSection(section) {
  let next = chooseSection(section, current);
  const opensQuestion = next === null ? current.view !== 'results' : next.view === 'start';
  if (section === 'home' && opensQuestion && state.search) {
    next = homeEntry('results', state.search.id, current.view);
  }
  if (next) push(resolve(next));
}

/** Pokazuje ekran startowy. Cofa się w historii tylko wtedy, gdy na pewno tam prowadzi. */
export function goToStart() {
  if (isGoingBack) return;
  if (canGoBackToStart(current)) {
    isGoingBack = true;
    history.back();
  } else if (current.view !== 'start') {
    navigate('start');
  }
}

/**
 * Sprawdza pytanie z wpisu. Gdy go już nie mamy albo jego dzień minął, zamienia widok na
 * ekran startowy. Daty nie zmieniamy sami.
 */
function resolve(entry) {
  const { pending, search, today } = state;
  if (sectionOf(entry.view) !== 'home' || entry.view === 'start') return entry;
  const query = entry.view === 'where' ? pending : search;
  const start = homeEntry('start', null, entry.from);
  if (!query || query.id !== entry.id) return start;
  if (lastDay(query.params) >= today) return entry;

  const { date, dateTo } = query.params;
  update({ dayNotice: { type: 'expired', date, dateTo } });
  return start;
}

/** Odtwarza widok po wczytaniu strony i reaguje na „Wstecz” i „Dalej” w przeglądarce. */
export function startRouter() {
  history.scrollRestoration = 'manual';
  addEventListener('popstate', ({ state: saved }) => {
    isGoingBack = false;
    const entry = resolve(readEntry(saved));
    // „Główna” ma wracać do widoku, który był ostatnio, a nie do zapisanego w starym wpisie.
    const { home, id } = sectionOf(entry.view) === 'home' ? entry : current;
    const next = { ...entry, home, id };
    history.replaceState(next, '');
    show(next);
  });
  const first = resolve(readEntry(history.state));
  history.replaceState(first, '');
  show(first);
}
