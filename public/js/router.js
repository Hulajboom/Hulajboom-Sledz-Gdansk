/**
 * Widoki i historia przeglądarki. We wpisie historii jest tylko nazwa widoku i id pytania,
 * a adres strony się nie zmienia. Krok „Skąd ruszasz?” dodaje wpis, który wyniki zastępują,
 * więc od ekranu startowego do wyników prowadzi zawsze jeden wpis.
 */
import { lastDay } from './query.js';
import { state, update } from './state.js';

function show(view) {
  update({ view, visits: state.visits + 1 });
}

/**
 * @param {'start' | 'where' | 'results'} view
 * @param {{ id?: string | null, replace?: boolean }} [options]
 */
export function navigate(view, { id = null, replace = false } = {}) {
  const entry = { view, id };
  if (replace) history.replaceState(entry, '');
  else history.pushState(entry, '');
  show(view);
}

/** Wraca do ekranu startowego tak samo jak przycisk „Wstecz” w przeglądarce. */
export function goBack() {
  history.back();
}

/**
 * Widok dla wpisu historii. Gdy nie mamy już tego pytania albo jego dzień minął, wracamy na
 * ekran startowy. Daty nie zmieniamy sami.
 */
function resolve(entry) {
  const { pending, search, today } = state;
  const query = { where: pending, results: search }[entry?.view];
  if (!query || query.id !== entry.id) return 'start';
  if (lastDay(query.params) >= today) return entry.view;

  const { date, dateTo } = query.params;
  update({ dayNotice: { type: 'expired', date, dateTo } });
  return 'start';
}

function open(entry) {
  const view = resolve(entry);
  if (view === 'start') history.replaceState({ view, id: null }, '');
  show(view);
}

/** Odtwarza widok po wczytaniu strony i reaguje na „Wstecz” i „Dalej” w przeglądarce. */
export function startRouter() {
  history.scrollRestoration = 'manual';
  addEventListener('popstate', (event) => open(event.state));
  open(history.state);
}
