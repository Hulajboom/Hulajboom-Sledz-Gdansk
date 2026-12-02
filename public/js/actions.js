/**
 * Wspólny interfejs działań dla kontrolek i narzędzi głosowych. Przejścia ekranu i wyszukiwanie
 * pozostają w flow.js; ten moduł dokłada operacje API planu, pogody i podróży.
 */
import * as api from './api.js';
import * as flow from './flow.js';
import { SLOW_SPEED_KMH } from './profile.js';
import { navigate } from './router.js';
import { state, subscribe, update, updateForm } from './state.js';

const requests = new Map();

/** @param {string} key */
function beginRequest(key) {
  requests.get(key)?.abort();
  const controller = new AbortController();
  requests.set(key, controller);
  return controller;
}

/** @param {string} key @param {AbortController} controller */
function isCurrent(key, controller) {
  return requests.get(key) === controller && !controller.signal.aborted;
}

/**
 * Czeka na wynik tego konkretnego wyszukiwania. Jeśli użytkownik uruchomi inne, nie zwróci
 * odpowiedzi poprzedniego zapytania jako wyniku nowego.
 * @param {string} id
 */
function waitForResults(id) {
  if (state.search?.id !== id) return Promise.resolve(null);
  if (state.results.status !== 'loading') return Promise.resolve(state.results);
  return new Promise((resolve) => {
    const unsubscribe = subscribe(['results', 'search'], () => {
      if (state.search?.id !== id || state.results.status !== 'loading') {
        unsubscribe();
        resolve(state.search?.id === id ? state.results : null);
      }
    });
  });
}

/**
 * Czyta pole tekstowe przez flow.js, a potem zwraca parsowanie i wyniki tego wyszukiwania.
 * Przycisk formularza i narzędzie głosowe korzystają z tej samej funkcji.
 * @param {{ text?: string, navigate?: boolean }} [input]
 */
export async function search({ text, navigate: shouldNavigate = true } = {}) {
  if (typeof text === 'string') updateForm({ text });
  const query = await flow.submitQuestion({ navigate: shouldNavigate });
  if (!query) return null;
  const results = await waitForResults(query.id);
  return { query, results };
}

function currentParams(params, { preferPlan = false } = {}) {
  if (params) return params;
  if (preferPlan && state.plan.data?.params) return state.plan.data.params;
  const value = state.results.params ?? state.search?.params;
  if (!value) throw new TypeError('Najpierw wyszukaj propozycje albo podaj params.');
  return value;
}

/**
 * Plan z wydarzeń zapisanych w kalendarzu na wybrany dzień. Start, tempo i potrzebę „bez schodów”
 * bierzemy z profilu, a bez dzielnicy w profilu ze startu ostatniego wyszukiwania.
 * Nie przełącza widoku. Dla tego samego dnia i zestawu wydarzeń nie pyta serwera ponownie.
 * @param {{ date: string, ids: string[], force?: boolean }} input
 */
export async function buildSavedPlan({ date, ids, force = false }) {
  const key = `${date}:${[...ids].sort().join(',')}`;
  if (!force && state.savedPlan.key === key && ['loading', 'ready'].includes(state.savedPlan.status)) return state.savedPlan.data;
  const controller = beginRequest('savedPlan');
  if (ids.length === 0) {
    update({ savedPlan: { status: 'idle', data: null, error: null, key } });
    return null;
  }
  const { profile } = state;
  const point = profile.start ?? state.search?.params?.start ?? null;
  const start = point && { label: point.label ?? null, lat: point.lat, lon: point.lon };
  const body = {
    date, ids, start,
    ...(profile.slow && { speedKmh: SLOW_SPEED_KMH }),
    ...(profile.stepFree && { stepFree: true }),
  };
  update({ savedPlan: { status: 'loading', data: null, error: null, key } });
  try {
    const plan = await api.buildSavedDayPlan(body, controller.signal);
    if (!isCurrent('savedPlan', controller)) return null;
    update({ savedPlan: { status: 'ready', data: plan, error: null, key } });
    return plan;
  } catch (error) {
    if (!isCurrent('savedPlan', controller)) return null;
    const kind = error instanceof api.RequestError ? error.kind : 'network';
    update({ savedPlan: { status: 'error', data: null, error: kind, key } });
    return null;
  }
}

/**
 * @param {{ params?: import('./query.js').Params, navigate?: boolean, selectedIds?: string[] }} [input]
 *   `selectedIds`: wydarzenia, które asystent wybrał do planu
 */
export async function buildPlan({ params, navigate: shouldNavigate = true, selectedIds = [] } = {}) {
  const selectedParams = currentParams(params);
  const queryId = state.search?.id ?? null;
  const controller = beginRequest('plan');
  update({ plan: { status: 'loading', data: state.plan.data, error: null }, resultsView: 'plan' });
  if (shouldNavigate && state.view !== 'results' && state.search) navigate('results', { id: state.search.id, replace: true });
  try {
    const plan = await api.buildDayPlan(selectedParams, controller.signal, { selectedIds });
    if (!isCurrent('plan', controller) || (state.search?.id ?? null) !== queryId) return null;
    update({ plan: { status: 'ready', data: plan, error: null } });
    return plan;
  } catch (error) {
    if (!isCurrent('plan', controller) || (state.search?.id ?? null) !== queryId) return null;
    const kind = error instanceof api.RequestError ? error.kind : 'network';
    update({ plan: { status: 'error', data: state.plan.data, error: kind } });
    throw error;
  }
}

/** @param {{ command: string, itemId?: string | null, params?: import('./query.js').Params, navigate?: boolean }} input */
export async function modifyPlan({ command, itemId = null, params, navigate: shouldNavigate = true } = {}) {
  const selectedParams = currentParams(params, { preferPlan: true });
  const queryId = state.search?.id ?? null;
  const previous = state.plan.data;
  const currentItemIds = previous?.items
    ?.filter(({ type }) => type === 'activity')
    .map(({ id }) => id) ?? [];
  const controller = beginRequest('plan');
  update({ plan: { status: 'loading', data: previous, error: null }, resultsView: 'plan' });
  if (shouldNavigate && state.view !== 'results' && state.search) navigate('results', { id: state.search.id, replace: true });
  try {
    const plan = await api.modifyDayPlan({
      params: selectedParams,
      command,
      itemId,
      currentItemIds,
      excludeIds: previous?.excludeIds ?? [],
    }, controller.signal);
    if (!isCurrent('plan', controller) || (state.search?.id ?? null) !== queryId) return null;
    update({ plan: { status: 'ready', data: plan, error: null } });
    return plan;
  } catch (error) {
    if (!isCurrent('plan', controller) || (state.search?.id ?? null) !== queryId) return null;
    const kind = error instanceof api.RequestError ? error.kind : 'network';
    update({ plan: { status: 'error', data: previous, error: kind } });
    throw error;
  }
}

/** @param {{ params?: import('./query.js').Params, date?: string, from?: string | null, to?: string | null }} [input] */
export async function weather({ params, date, from, to } = {}) {
  const selected = params ?? state.results.params ?? state.search?.params;
  const selectedDate = date ?? selected?.date;
  if (!selectedDate) throw new TypeError('Brak wybranej daty pogody.');
  const queryId = state.search?.id ?? null;
  const controller = beginRequest('weather');
  update({ weather: { status: 'loading', data: state.weather.data, error: null } });
  try {
    const forecast = await api.getWeather({
      date: selectedDate,
      from: from ?? selected?.from,
      to: to ?? selected?.to,
    }, controller.signal);
    if (!isCurrent('weather', controller) || (state.search?.id ?? null) !== queryId) return null;
    update({ weather: { status: 'ready', data: forecast, error: null } });
    return forecast;
  } catch (error) {
    if (!isCurrent('weather', controller) || (state.search?.id ?? null) !== queryId) return null;
    const kind = error instanceof api.RequestError ? error.kind : 'network';
    update({ weather: { status: 'error', data: state.weather.data, error: kind } });
    throw error;
  }
}

/** @param {{ from?: { lat: number, lon: number }, to: { lat: number, lon: number },
 * speedKmh?: number | null }} input */
export async function travel({ from = state.search?.params.start, to, speedKmh = state.search?.params.speedKmh } = {}) {
  if (!from || !to) throw new TypeError('TRAVEL_POINTS_REQUIRED');
  const queryId = state.search?.id ?? null;
  const controller = beginRequest('travel');
  update({ travel: { status: 'loading', data: state.travel.data, error: null } });
  try {
    const estimate = await api.getTravel(from, to, speedKmh, controller.signal);
    if (!isCurrent('travel', controller) || (state.search?.id ?? null) !== queryId) return null;
    update({ travel: { status: 'ready', data: estimate, error: null } });
    return estimate;
  } catch (error) {
    if (!isCurrent('travel', controller) || (state.search?.id ?? null) !== queryId) return null;
    const kind = error instanceof api.RequestError ? error.kind : 'network';
    update({ travel: { status: 'error', data: state.travel.data, error: kind } });
    throw error;
  }
}

/**
 * Najbliższy termin po bieżącym wyszukiwaniu (te same filtry, kolejne dni). Nie zmienia ekranu.
 * @param {{ params?: import('./query.js').Params }} [input]
 */
export function nextDate({ params } = {}) {
  return api.getNextDate(currentParams(params));
}

/** Zaznacza wynik i przełącza na mapę przez istniejącą logikę flow.js. @param {string} id */
export function showOnMap(id) {
  const item = flow.showOnMap(id);
  update({ resultsView: 'map' });
  return item;
}

/** @param {'plan' | 'list' | 'map'} view */
export function switchView(view) {
  if (!['plan', 'list', 'map'].includes(view)) throw new TypeError('UNKNOWN_RESULTS_VIEW');
  if (view === 'map' || view === 'list') flow.switchLayout(view);
  else update({ resultsView: 'plan', layout: 'list' });
  return view === 'plan' ? state.plan.data : view === 'map' ? state.results.items : state.results;
}

/** Otwiera ekran wyników w wybranym widoku (po potwierdzeniu propozycji w czacie AI). */
export function openResults(view, id = null) {
  // Najpierw przełączamy ekran: na ukrytej mapie nie da się zaznaczyć punktu ani otworzyć kafelka.
  if (state.view !== 'results' && state.search) navigate('results', { id: state.search.id });
  if (id) showOnMap(id);
  else switchView(view);
}

/** Skrót ekranu startowego również jest dostępny przez wspólny moduł działań. @param {string} id */
export function runShortcut(id) {
  return flow.runShortcut(id);
}
