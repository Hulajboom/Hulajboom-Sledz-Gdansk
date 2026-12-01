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
export function parseQuestion({ text, lang }, signal) {
  return request('/api/parse', {
    signal,
    body: { text, lang },
    isValid: (data) => isParams(data?.params)
      && Array.isArray(data.understood) && data.understood.every((item) => typeof item?.text === 'string')
      && Array.isArray(data.notUnderstood) && data.notUnderstood.every((item) => typeof item === 'string'),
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
