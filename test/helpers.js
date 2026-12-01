/** Pomoc dla testów. Rekordy poniżej są zmyślone i nie mogą trafić do API ani do data/. */
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const silentLogger = { error() {}, log() {} };

export async function makeTempDir(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'gdansk-test-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return dir;
}

export function makeLogger() {
  const messages = [];
  return { messages, error: (message) => messages.push(String(message)) };
}

/** Zegar, w którym `sleep` od razu przesuwa czas. */
export function makeClock(start = Date.parse('2026-12-01T10:00:00Z')) {
  let time = start;
  return {
    clock: () => time,
    sleep: async (ms) => { time += ms; },
    advance: (ms) => { time += ms; },
  };
}

/**
 * Zastępuje `fetch`. Wartość w `pages` to funkcja zwracająca `Response`, a tablica funkcji
 * oznacza kolejne odpowiedzi (ostatnia się powtarza). Nieznany adres zwraca 404.
 */
export function makeFetch(pages, clock = () => 0) {
  const calls = [];
  const counts = new Map();
  const fetch = async (url, options) => {
    calls.push({ url, at: clock(), headers: options.headers });
    const count = counts.get(url) ?? 0;
    counts.set(url, count + 1);
    const page = [pages[url] ?? (() => new Response('', { status: 404 }))].flat();
    return page[Math.min(count, page.length - 1)](options);
  };
  return { fetch, calls, urls: () => calls.map(({ url }) => url) };
}

export function redirect(location, status = 302) {
  return () => new Response(null, { status, headers: { location } });
}

export function text(body, headers = {}) {
  return () => new Response(body, { headers });
}

export function status(code, headers = {}) {
  return () => new Response('', { status: code, headers });
}

/** Kompletny rekord po normalizacji. */
export function makeActivity(overrides = {}) {
  return {
    id: 'test-1',
    kind: 'event',
    title: 'Testowe wydarzenie',
    description: null,
    category: 'inne',
    tags: [],
    start: null,
    end: null,
    dateStart: '2026-12-05',
    dateEnd: null,
    openingHours: null,
    venueId: null,
    venueName: null,
    address: null,
    district: null,
    lat: null,
    lon: null,
    indoor: null,
    audience: [],
    phone: null,
    alsoIn: [],
    ...overrides,
    price: { free: null, min: null, max: null, currency: 'PLN', raw: null, ...overrides.price },
    access: {
      stepFree: null, elevator: null, accessibleToilet: null, inductionLoop: null, sourceUrl: null,
      ...overrides.access,
    },
    source: {
      name: 'Źródło A', url: 'https://a.example/wydarzenie/1', fetchedAt: '2026-12-01T11:00:00+01:00',
      ...overrides.source,
    },
  };
}

/** Wydarzenie z godziną; koniec jest opcjonalny. */
export function makeTimed(start, end = null, overrides = {}) {
  return makeActivity({
    start, end, dateStart: start.slice(0, 10), dateEnd: end?.slice(0, 10) ?? null, ...overrides,
  });
}
