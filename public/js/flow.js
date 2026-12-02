/**
 * Działania aplikacji: zmieniają stan i zwracają dane, a nic nie wiedzą o zdarzeniach DOM.
 * Przyciski wywołują te same funkcje, których w etapie B użyje `actions.js` (SPEC §6).
 */
import * as api from './api.js';
import { resolveDay, todayInWarsaw } from './dates.js';
import { getPosition, LocationError } from './geo.js';
import { getLanguage } from './i18n.js';
import { applyProfile, prioritizeForProfile } from './profile.js';
import {
  makeParams, mergeTextWithForm, paramsFromForm, paramsFromShortcut, SHORTCUTS,
} from './query.js';
import { goToStart, navigate, openSection } from './router.js';
import { NO_RESULTS, state, update, updateForm } from './state.js';

/** Stan źródeł tylko objaśnia brak wyników, więc długo na niego nie czekamy. */
const SOURCES_WAIT_MS = 3000;

let questionRequest = new AbortController();
let resultsRequest = new AbortController();
let locationAttempt = 0;
let queryCount = 0;

function makeQuery(params, { notUnderstood = [], unclear = [], noDetails = false, base = null } = {}) {
  queryCount += 1;
  return { id: `${Date.now().toString(36)}-${queryCount}`, params, notUnderstood, unclear, noDetails, base };
}

/**
 * Sprawdza, czy w Warszawie nie zaczął się nowy dzień (strona mogła być długo otwarta).
 * @returns {boolean} czy dzień się zmienił
 */
export function syncToday() {
  const today = todayInWarsaw(new Date());
  if (today === state.today) return false;
  update({ today, ...(state.form.day !== 'date' && { dayNotice: { type: 'rollover' } }) });
  return true;
}

/** Wczytuje dzielnice i uzgadnia z nimi zapisany punkt startu. */
export async function loadDistricts() {
  update({ districts: { status: 'loading', items: [] } });
  try {
    const items = await api.getDistricts();
    update({ districts: { status: 'ready', items } });
    const { start } = state.form;
    if (start?.kind === 'district') updateForm({ start: findDistrict(start.id) });
    return items;
  } catch {
    update({ districts: { status: 'error', items: [] } });
    return null;
  }
}

/** @param {string} id @returns {import('./query.js').Start | null} */
export function findDistrict(id) {
  const district = state.districts.items.find((item) => item.id === id);
  return district
    ? { kind: 'district', id, label: district.name, lat: district.lat, lon: district.lon }
    : null;
}

/** Ustawia punkt startu. Zastępuje poprzedni i pomija lokalizację, na którą jeszcze czekamy. */
export function chooseStart(start) {
  cancelLocation();
  updateForm({ start });
  return start;
}

/** @param {string} id id dzielnicy; pusty usuwa wybór */
export function chooseDistrict(id) {
  return chooseStart(findDistrict(id));
}

export function cancelLocation() {
  locationAttempt += 1;
  update({ location: { status: 'idle', error: null } });
}

/** Ustala położenie. Wywołuj tylko po kliknięciu. @returns {Promise<import('./query.js').Start | null>} */
export async function locate() {
  if (state.location.status === 'busy') return null;
  locationAttempt += 1;
  const attempt = locationAttempt;
  update({ location: { status: 'busy', error: null } });
  try {
    const point = await getPosition({ geolocation: navigator.geolocation, isSecure: window.isSecureContext });
    if (attempt !== locationAttempt) return null;
    return chooseStart({ kind: 'location', id: null, label: null, ...point });
  } catch (err) {
    if (attempt !== locationAttempt) return null;
    const error = err instanceof LocationError ? err.code : 'unavailable';
    update({ location: { status: 'error', error } });
    return null;
  }
}

/** Przerywa odczyt tekstu, gdy użytkownik wybrał coś innego. */
export function cancelQuestion() {
  questionRequest.abort();
  if (state.question.status === 'busy') update({ question: { status: 'idle', error: null } });
}

/**
 * Wysyła pytanie z ekranu startowego.
 * @returns {Promise<import('./state.js').Query | null>} `null`, gdy trzeba coś poprawić albo
 *   pytanie zostało zastąpione nowszym
 */
/** @param {{ navigate?: boolean }} [options] */
export async function submitQuestion({ navigate: shouldNavigate = true } = {}) {
  if (state.question.status === 'busy' || syncToday()) return null;
  cancelQuestion();
  const { form, today } = state;
  const text = form.text.trim();
  if (!text) return begin(paramsFromForm(form, today), {}, new Set(), { navigate: shouldNavigate });

  questionRequest = new AbortController();
  const { signal } = questionRequest;
  update({ question: { status: 'busy', error: null }, dayError: null });
  try {
    const selected = resolveDay(form, today);
    const parsed = await api.parseQuestion({
      text,
      lang: getLanguage(),
      ...(selected.error ? {} : { selectedDate: selected.date }),
    }, signal);
    signal.throwIfAborted();
    update({ question: { status: 'idle', error: null } });
    const { notUnderstood, understood } = parsed;
    const noDetails = understood.length === 0 && notUnderstood.length === 0;
    const stated = new Set(understood.map(({ field }) => field));
    return begin(
      mergeTextWithForm(parsed, form, today),
      { notUnderstood, noDetails },
      stated,
      { navigate: shouldNavigate },
    );
  } catch (err) {
    if (signal.aborted) return null;
    if (!(err instanceof api.RequestError)) throw err;
    update({ question: { status: 'error', error: err.kind } });
    return null;
  }
}

/**
 * Uruchamia skrót. Tekst zostaje w polu, ale nie wpływa na wyniki.
 * @param {keyof typeof import('./query.js').SHORTCUTS} id
 */
export function runShortcut(id) {
  if (syncToday()) return null;
  return begin(paramsFromShortcut(id, state.form, state.today), {}, new Set(Object.keys(SHORTCUTS[id])));
}

/**
 * Wyszukuje wydarzenia na dziś, uzupełniając kryteria zapisanym profilem.
 * @param {{ askStart?: boolean, replace?: boolean }} [options] przekazywane do `begin`
 */
export function searchFromProfile(options = {}) {
  if (!state.profile.setupComplete) return null;
  if (state.profile.otherInterests?.length) {
    const text = state.profile.otherInterests.join(', ');
    return api.parseQuestion({ text, lang: getLanguage(), selectedDate: state.today })
      .then((parsed) => {
        const form = { ...state.form, text: '', day: 'today', customDate: '', start: null };
        const merged = mergeTextWithForm(parsed, form, state.today);
        if (merged.error) return null;
        const stated = new Set(parsed.understood.map(({ field }) => field));
        return begin(merged, { notUnderstood: parsed.notUnderstood }, stated, options);
      })
      .catch(() => begin(
        { params: makeParams({ date: state.today }) },
        { notUnderstood: [text], unclear: [text] },
        new Set(),
        options,
      ));
  }
  return begin({ params: makeParams({ date: state.today }) }, {}, new Set(), options);
}

/**
 * Mapa po wejściu do aplikacji: punkty na dziś. Z profilem według profilu, bez profilu bez
 * jego filtrów i bez punktu startu (środek mapy to Śródmieście). Nie pyta „Skąd ruszasz?”,
 * a wpis historii zastępuje ekran startowy.
 */
export function exploreToday() {
  const options = { askStart: false, replace: true };
  if (state.profile.setupComplete) return searchFromProfile(options);
  return begin({ params: makeParams({ date: state.today }) }, {}, new Set(), options);
}

/**
 * Pokazuje wyniki, a gdy nie ma punktu startu, najpierw pyta „Skąd ruszasz?” (chyba że
 * `askStart` jest wyłączone: wtedy szuka bez startu).
 */
function begin({ params, error, unclear }, notes = {}, stated = new Set(), {
  navigate: shouldNavigate = true, askStart = true, replace = false,
} = {}) {
  cancelQuestion();
  update({
    dayError: error ?? null,
    question: { status: 'idle', error: null },
    ...(!error && { dayNotice: null }),
  });
  if (error) return null;

  cancelLocation();
  const applied = applyProfile(params, state.profile, stated);
  const query = makeQuery(applied.params, { ...notes, unclear, base: applied.profileUsed ? params : null });
  if (query.params.start || !askStart) {
    search(query, { navigate: shouldNavigate, replace });
    return query;
  }
  update({ pending: query });
  if (shouldNavigate) navigate('where', { id: query.id });
  return query;
}

/**
 * Kończy krok „Skąd ruszasz?”.
 * @param {import('./query.js').Start | null} start `null` pomija wybór
 */
export function continueWithStart(start) {
  const { pending } = state;
  if (!pending) return null;
  if (start) chooseStart(start);
  else cancelLocation();
  const base = pending.base ? { ...pending.base, start } : null;
  return search({ ...pending, params: { ...pending.params, start }, base }, { replace: true });
}

/**
 * Pokazuje widok wyników i pobiera propozycje.
 * @param {import('./state.js').Query} query
 * @param {{ replace?: boolean, navigate?: boolean }} [options] `replace` nie dodaje wpisu historii
 */
export function search(query, { replace = false, navigate: shouldNavigate = true } = {}) {
  update({
    search: query,
    pending: null,
    selectedId: null,
    reveal: null,
    // Mapa jest główna: panel z listą jest po nowym wyszukiwaniu zamknięty.
    layout: 'map',
    resultsView: 'map',
    plan: { status: 'idle', data: null, error: null },
    weather: { status: 'idle', data: null, error: null },
    travel: { status: 'idle', data: null, error: null },
  });
  const loading = loadResults();
  if (shouldNavigate) navigate('results', { id: query.id, replace });
  return loading;
}

/** Powtarza wyszukiwanie z jedną zmianą, np. bez limitu ceny. */
export function changeSearch(patch) {
  const { params, base, ...notes } = state.search;
  const nextBase = base ? { ...base, ...patch } : null;
  return search(makeQuery({ ...params, ...patch }, { ...notes, base: nextBase }), { replace: true });
}

/** Powtarza wyszukiwanie tylko z tym, co było w pytaniu. Zapisany profil się nie zmienia. */
export function searchWithoutProfile() {
  if (!state.search?.base) return null;
  const { base, ...notes } = state.search;
  return search(makeQuery(base, { ...notes, base: null }), { replace: true });
}

/** Powtarza to samo wyszukiwanie. */
export function retrySearch() {
  return changeSearch({});
}

/**
 * Pobiera propozycje dla bieżącego wyszukiwania. Nowsze zapytanie przerywa starsze, więc
 * spóźniona odpowiedź niczego nie zmieni.
 *
 * @returns {Promise<import('./state.js').Results | null>}
 */
export async function loadResults() {
  resultsRequest.abort();
  resultsRequest = new AbortController();
  const { signal } = resultsRequest;
  update({ results: { ...NO_RESULTS, status: 'loading' } });
  try {
    const { items: fetchedItems, total, params } = await api.getActivities(state.search.params, signal);
    const items = state.search.base ? prioritizeForProfile(fetchedItems, state.profile) : fetchedItems;
    const isDataMissing = total === 0 && await checkDataMissing(signal);
    signal.throwIfAborted();
    update({ results: { ...NO_RESULTS, status: 'ready', items, total, params, isDataMissing } });
  } catch (err) {
    if (signal.aborted) return null;
    if (!(err instanceof api.RequestError)) throw err;
    update({ results: { ...NO_RESULTS, status: 'error', error: err.kind } });
  }
  return state.results;
}

async function checkDataMissing(signal) {
  const status = api.getSources(signal).then(({ lastUpdated }) => lastUpdated === null).catch(() => false);
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(resolve, SOURCES_WAIT_MS, false); });
  try {
    return await Promise.race([status, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Wraca do pytania z zachowaniem ustawień. */
export function showQuestion() {
  goToStart();
}

/** Otwiera sekcję z menu. @param {string} section */
export function showSection(section) {
  openSection(section);
  return section;
}

/** @param {'list' | 'map'} layout */
export function switchLayout(layout) {
  update({ layout, resultsView: layout === 'map' ? 'map' : 'list' });
  return layout;
}

function findActivity(id) {
  return state.results.items.find((item) => item.id === id) ?? null;
}

/** Zaznacza pozycję na liście i mapie. @param {string | null} id */
export function selectActivity(id) {
  update({ selectedId: id });
  return findActivity(id);
}

/** Zaznacza pozycję i pokazuje ją na mapie. @param {string} id */
export function showOnMap(id) {
  update({ selectedId: id, layout: 'map', resultsView: 'map', reveal: { target: 'map', id } });
  return findActivity(id);
}

/** Zaznacza pozycję, przewija do jej karty i przenosi na nią fokus. @param {string} id */
export function showInList(id) {
  // Przy otwartym planie karta jest ukryta i nie przyjęłaby fokusu.
  update({ selectedId: id, layout: 'list', resultsView: 'list', reveal: { target: 'card', id } });
  return findActivity(id);
}
