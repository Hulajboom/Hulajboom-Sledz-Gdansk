/** Jedyne miejsce, które wysyła zapytania do naszego serwera. */
import { isParams, isPoint, toActivityQuery } from './query.js';

const TIMEOUT_MS = 15_000;

/** Błąd zapytania. `kind` wybiera komunikat; tekstu z serwera nie pokazujemy. */
export class RequestError extends Error {
  /** @param {'offline' | 'network' | 'client' | 'server'} kind */
  constructor(kind) {
    super(kind);
    this.name = 'RequestError';
    this.kind = kind;
  }
}

/**
 * @param {string} url
 * @param {{ signal?: AbortSignal, body?: object, isValid: (data: any) => boolean }} options
 *   `isValid` sprawdza kształt odpowiedzi, zanim użyje jej interfejs
 * @throws {RequestError} a po przerwaniu przez `signal` zwykły `AbortError`
 */
async function request(url, { signal, body, isValid }) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, TIMEOUT_MS);
  signal?.addEventListener('abort', abort, { once: true });

  try {
    signal?.throwIfAborted();
    const response = await fetch(url, {
      signal: controller.signal,
      ...(body && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
    if (!response.ok) throw new RequestError(response.status < 500 ? 'client' : 'server');
    const data = await response.json().catch((err) => {
      if (controller.signal.aborted) throw err;
      throw new RequestError('server');
    });
    if (!isValid(data)) throw new RequestError('server');
    return data;
  } catch (err) {
    signal?.throwIfAborted();
    if (err instanceof RequestError) throw err;
    throw new RequestError(navigator.onLine === false ? 'offline' : 'network');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

/**
 * Dzielnice ze współrzędnymi. Bez nich dzielnica nie może być punktem startu.
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ id: string, name: string, lat: number, lon: number }[]>}
 */
export async function getDistricts(signal) {
  const { items } = await request('/api/districts', { signal, isValid: (data) => Array.isArray(data?.items) });
  return items.filter((item) => isPoint(item) && typeof item.name === 'string');
}

/**
 * Zamienia tekst na parametry. Zapytanie używa POST, więc tekstu nie ma w adresie.
 * @param {{ text: string, lang: string }} question
 * @param {AbortSignal} [signal]
 */
export function parseQuestion({ text, lang, selectedDate }, signal) {
  return request('/api/parse', {
    signal,
    body: { text, lang, ...(selectedDate && { selectedDate }) },
    isValid: (data) => isParams(data?.params)
      && Array.isArray(data.understood) && data.understood.every((item) => typeof item?.text === 'string')
      && Array.isArray(data.notUnderstood) && data.notUnderstood.every((item) => typeof item === 'string')
      && Array.isArray(data.missing) && data.missing.every((item) => typeof item === 'string'),
  });
}

/**
 * Propozycje dla podanych parametrów.
 * @param {import('./query.js').Params} params
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ items: import('./facts.js').Activity[], total: number, params: import('./query.js').Params }>}
 */
export function getActivities(params, signal) {
  return request(`/api/activities?${toActivityQuery(params)}`, {
    signal,
    isValid: (data) => Array.isArray(data?.items) && Number.isInteger(data.total) && isParams(data.params),
  });
}

/**
 * Najbliższy dzień z wydarzeniami po wyszukiwanym zakresie, przy tych samych filtrach.
 * `date: null` oznacza, że w sprawdzanym okresie nic nie ma.
 * @param {import('./query.js').Params} params
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ date: string | null, items: import('./facts.js').Activity[], total: number,
 *   searchedFrom: string, searchedTo: string }>}
 */
export function getNextDate(params, signal) {
  return request(`/api/activities/next?${toActivityQuery(params, { limit: 8 })}`, {
    signal,
    isValid: (data) => Array.isArray(data?.items) && Number.isInteger(data.total)
      && (data.date === null || typeof data.date === 'string') && typeof data.searchedTo === 'string',
  });
}

/**
 * Stan źródeł danych. `lastUpdated: null` oznacza, że danych jeszcze nie ma.
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ lastUpdated: string | null, sources: object[] }>}
 */
export function getSources(signal) {
  return request('/api/sources', {
    signal,
    isValid: (data) => data?.lastUpdated === null || typeof data?.lastUpdated === 'string',
  });
}

/**
 * Czy serwer ma ustawionego asystenta głosowego (klucz i ID agenta).
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ enabled: boolean }>}
 */
export function getAgentConfig(signal) {
  return request('/api/agent/config', { signal, isValid: (data) => typeof data?.enabled === 'boolean' });
}

/**
 * Jednorazowy token rozmowy z asystentem. Klucz API zostaje na serwerze.
 * @param {AbortSignal} [signal]
 * @returns {Promise<string>}
 */
export async function getAgentToken(signal) {
  const { token } = await request('/api/agent/token', {
    signal,
    isValid: (data) => typeof data?.token === 'string' && data.token !== '',
  });
  return token;
}

const isWarning = (item) => typeof item?.code === 'string' && item.data !== undefined;
const isWeather = (value) => value === null || (typeof value === 'object'
  && (typeof value.rainRisk === 'boolean' || value.rainRisk === null));
const isPlanB = (value) => value === null || (typeof value === 'object'
  && Array.isArray(value.items) && typeof value.totalKnownCost === 'number'
  && Number.isInteger(value.unknownCostCount) && Array.isArray(value.warnings)
  && value.warnings.every(isWarning));
const isPlan = (data) => Array.isArray(data?.items) && typeof data.totalKnownCost === 'number'
  && Number.isInteger(data.unknownCostCount) && Array.isArray(data.warnings)
  && data.warnings.every(isWarning) && isWeather(data.weather) && isParams(data.params)
  && isPlanB(data.planB);

/** @param {import('./query.js').Params} params @param {AbortSignal} [signal] @param {{ selectedIds?: string[] }} [options] */
export function buildDayPlan(params, signal, { selectedIds = [] } = {}) {
  const body = selectedIds.length > 0 ? { ...params, selectedIds } : params;
  return request('/api/plan', { signal, body, isValid: isPlan });
}

const NOT_PLACED_REASONS = ['unknown', 'noLocation', 'unavailable', 'conflict'];
const isNotPlaced = (value) => Array.isArray(value) && value.every((entry) => typeof entry?.id === 'string'
  && NOT_PLACED_REASONS.includes(entry.reason));

/**
 * Plan z wydarzeń zapisanych w kalendarzu na jeden dzień.
 * @param {{ date: string, ids: string[], start?: { label: string | null, lat: number, lon: number } | null,
 *   speedKmh?: number, stepFree?: boolean }} body
 * @param {AbortSignal} [signal]
 */
export function buildSavedDayPlan(body, signal) {
  return request('/api/plan/saved', { signal, body, isValid: (data) => isPlan(data) && isNotPlaced(data.notPlaced) });
}

/** @param {{ params: import('./query.js').Params, command: string, itemId?: string | null,
 * currentItemIds?: string[], excludeIds?: string[] }} input @param {AbortSignal} [signal] */
export function modifyDayPlan(input, signal) {
  return request('/api/plan/modify', {
    signal,
    body: input,
    isValid: (data) => isPlan(data) && Array.isArray(data.changes)
      && data.changes.every(isWarning) && typeof data.understood === 'boolean'
      && Array.isArray(data.excludeIds) && data.excludeIds.every((id) => typeof id === 'string'),
  });
}

/** @param {{ date: string, from?: string | null, to?: string | null }} params @param {AbortSignal} [signal] */
export function getWeather(params, signal) {
  const query = new URLSearchParams({ date: params.date });
  if (params.from) query.set('from', params.from);
  if (params.to) query.set('to', params.to);
  return request(`/api/weather?${query}`, {
    signal,
    isValid: (data) => typeof data?.date === 'string' && Array.isArray(data.hours)
      && (typeof data.rainRisk === 'boolean' || data.rainRisk === null),
  });
}

/** @param {{ lat: number, lon: number }} from @param {{ lat: number, lon: number }} to
 * @param {number | null} [speedKmh] @param {AbortSignal} [signal] */
export function getTravel(from, to, speedKmh, signal) {
  const query = new URLSearchParams({ from: `${from.lat},${from.lon}`, to: `${to.lat},${to.lon}` });
  if (speedKmh !== null && speedKmh !== undefined) query.set('speed', String(speedKmh));
  return request(`/api/travel?${query}`, {
    signal,
    isValid: (data) => ['walk', 'transit'].includes(data?.mode)
      && Number.isInteger(data.minutes) && data.estimated === true
      && typeof data.distanceKm === 'number' && (data.transitUrl === null || typeof data.transitUrl === 'string'),
  });
}
