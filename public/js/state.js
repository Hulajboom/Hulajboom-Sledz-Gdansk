/**
 * Stan aplikacji, powiadomienia o zmianach i zapis w `sessionStorage`. Pytania ani położenia
 * nie ma w adresie strony i historii (SPEC §5).
 */
import { EMPTY_PROFILE } from './profile.js';
import { isParams, isPoint, MAX_TEXT_LENGTH } from './query.js';

const STORAGE_KEY = 'gdansk-na-dzis';
/** Zwiększ po zmianie kształtu zapisu. Starszy zapis zostanie pominięty. */
const STORAGE_VERSION = 1;
const SAVED_KEYS = ['today', 'form', 'pending', 'search'];
const DAYS = ['today', 'tomorrow', 'weekend', 'date'];
const START_KINDS = ['district', 'location', 'text'];

/**
 * @typedef {object} Query pytanie gotowe do wyszukania
 * @property {string} id
 * @property {import('./query.js').Params} params
 * @property {string[]} notUnderstood
 * @property {string[]} unclear zrozumiane przez parser fragmenty o nieznanym polu
 * @property {boolean} noDetails czy w tekście nie było żadnych szczegółów
 * @property {import('./query.js').Params | null} [base] parametry bez profilu; `null`, gdy profil nic nie zmienił
 *
 * @typedef {object} Results
 * @property {'idle' | 'loading' | 'ready' | 'error'} status
 * @property {import('./facts.js').Activity[]} items
 * @property {number} total
 * @property {import('./query.js').Params | null} params parametry odesłane przez serwer
 * @property {boolean} isDataMissing czy serwer nie ma jeszcze żadnych danych
 * @property {string | null} error
 *
 * @typedef {object} State
 * @property {string} view `start`, `where`, `results` albo nazwa innej sekcji (sections.js)
 * @property {number} visits rośnie przy każdym przejściu, także do tego samego widoku
 * @property {string} today dzisiejsza data w Warszawie
 * @property {import('./query.js').Form} form
 * @property {Query | null} pending pytanie, które czeka na punkt startu
 * @property {Query | null} search ostatnie wyszukiwanie
 * @property {{ status: 'idle' | 'busy' | 'error', error: string | null }} question odczyt tekstu
 * @property {'empty' | 'past' | null} dayError
 * @property {{ type: 'rollover' } | { type: 'expired', date: string, dateTo: string | null } | null} dayNotice
 * @property {{ status: 'idle' | 'busy' | 'error', error: string | null }} location
 * @property {{ status: 'loading' | 'ready' | 'error', items: { id: string, name: string, lat: number, lon: number }[] }} districts
 * @property {Results} results
 * @property {'list' | 'map'} layout `map`: mapa wyników rozwinięta (domyślnie), `list`: złożona
 * @property {'plan' | 'list' | 'map'} resultsView aktywna zakładka wyników
 * @property {{ status: 'idle' | 'loading' | 'ready' | 'error', data: object | null, error: string | null }} plan
 * @property {boolean} planBVisible czy widoczny jest wariant planu B
 * @property {{ status: 'idle' | 'loading' | 'ready' | 'error', data: object | null, error: string | null, key: string | null }} savedPlan
 *   plan z wydarzeń zapisanych w kalendarzu; `key` to dzień i id, dla których powstał
 * @property {{ status: 'idle' | 'loading' | 'ready' | 'error', data: object | null, error: string | null }} weather
 * @property {{ status: 'idle' | 'loading' | 'ready' | 'error', data: object | null, error: string | null }} travel
 * @property {import('./profile.js').Profile} profile z tego urządzenia (userData.js)
 * @property {import('./calendar.js').SavedEvent[]} calendar z tego urządzenia (userData.js)
 * @property {string | null} selectedId pozycja wybrana na liście lub mapie
 * @property {{ target: 'map' | 'card', id: string } | null} reveal co trzeba teraz pokazać
 */

/** @returns {import('./query.js').Form} */
const emptyForm = () => ({ text: '', day: 'today', customDate: '', start: null });

/** @type {Results} */
export const NO_RESULTS = {
  status: 'idle', items: [], total: 0, params: null, isDataMissing: false, error: null,
};

/** @type {State} Czytaj bezpośrednio, a zmieniaj tylko przez `update`. */
export const state = {
  view: 'start',
  visits: 0,
  today: '',
  form: emptyForm(),
  pending: null,
  search: null,
  question: { status: 'idle', error: null },
  dayError: null,
  dayNotice: null,
  location: { status: 'idle', error: null },
  districts: { status: 'loading', items: [] },
  results: NO_RESULTS,
  layout: 'map',
  resultsView: 'list',
  plan: { status: 'idle', data: null, error: null },
  planBVisible: false,
  savedPlan: { status: 'idle', data: null, error: null, key: null },
  weather: { status: 'idle', data: null, error: null },
  travel: { status: 'idle', data: null, error: null },
  profile: EMPTY_PROFILE,
  calendar: [],
  selectedId: null,
  reveal: null,
};

const subscribers = new Set();

/**
 * Wywołuje `listener` po zmianie któregoś z podanych pól.
 * @param {(keyof State)[]} keys
 * @param {() => void} listener
 * @returns {() => void} funkcja, która kończy subskrypcję
 */
export function subscribe(keys, listener) {
  const entry = { keys, listener };
  subscribers.add(entry);
  return () => subscribers.delete(entry);
}

/**
 * Zmienia stan, zapisuje jego trwałą część i powiadamia subskrybentów.
 * @param {Partial<State>} patch
 */
export function update(patch) {
  Object.assign(state, patch);
  const changed = Object.keys(patch);
  if (changed.some((key) => SAVED_KEYS.includes(key))) save();
  for (const { keys, listener } of [...subscribers]) {
    if (keys.some((key) => changed.includes(key))) listener();
  }
}

/** @param {Partial<import('./query.js').Form>} patch */
export function updateForm(patch) {
  update({ form: { ...state.form, ...patch } });
}

/** Zablokowana lub pełna pamięć nie może zatrzymać aplikacji. */
function save() {
  const data = Object.fromEntries(SAVED_KEYS.map((key) => [key, state[key]]));
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, ...data }));
  } catch {
    // Stan zostaje tylko w pamięci strony.
  }
}

/** @returns {ReturnType<typeof parseSaved>} */
export function loadSaved() {
  try {
    return parseSaved(sessionStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

/**
 * Odczytuje zapisany stan. Zapis o innej wersji lub kształcie pomija w całości.
 * @param {string | null} json
 * @returns {Pick<State, 'today' | 'form' | 'pending' | 'search'> | null}
 */
export function parseSaved(json) {
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  if (data?.version !== STORAGE_VERSION || typeof data.today !== 'string') return null;
  const { today, form, pending, search } = data;
  return isForm(form) && isQueryOrNull(pending) && isQueryOrNull(search)
    ? { today, form, pending, search }
    : null;
}

function isStartOrNull(start) {
  if (start === null) return true;
  const { kind, id, label } = start ?? {};
  return isPoint(start) && START_KINDS.includes(kind)
    && (id === null || typeof id === 'string')
    && (label === null ? kind === 'location' : typeof label === 'string');
}

function isForm(form) {
  return typeof form?.text === 'string' && form.text.length <= MAX_TEXT_LENGTH
    && DAYS.includes(form.day) && typeof form.customDate === 'string' && isStartOrNull(form.start);
}

function isQueryOrNull(query) {
  if (query === null) return true;
  const isTextList = (list) => Array.isArray(list) && list.every((item) => typeof item === 'string');
  return typeof query?.id === 'string' && isParams(query.params) && isStartOrNull(query.params.start)
    && isTextList(query.notUnderstood) && isTextList(query.unclear) && typeof query.noDetails === 'boolean'
    && ((query.base ?? null) === null || (isParams(query.base) && isStartOrNull(query.base.start)));
}
