import { BlockList, isIP } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { HttpError, RobotsDisallowedError } from './errors.js';
import { createHostLimiter } from './hostLimiter.js';
import { parseRobots, robotsFor } from './robots.js';

export const USER_AGENT = 'HackathonCityGuide/0.1';

const SECOND = 1000;
const MEGABYTE = 1024 * 1024;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const ROBOTS_MAX_BYTES = MEGABYTE / 2;
const ROBOTS_TTL_MS = 24 * 3600 * SECOND;
const ROBOTS_ERROR_TTL_MS = 10 * 60 * SECOND;
const MAX_REDIRECTS = 5;
const MAX_CACHE_ENTRIES = 200;
const MAX_CACHE_BYTES = 50 * MEGABYTE;

/**
 * @typedef {object} HttpOptions
 * @property {string} [accept] nagłówek Accept
 * @property {Record<string, string>} [headers] dodatkowe nagłówki (np. klucz API); nie przechodzą
 *   na inny host przy przekierowaniu i wyłączają cache. User-Agent nie można zmienić.
 * @property {number} [ttlMs] czas życia w cache w pamięci (domyślnie 10 min, 0 = bez cache).
 * @property {boolean} [untilExpires] trzyma odpowiedź w cache co najmniej do jej nagłówka
 *   `Expires` (najwyżej `MAX_EXPIRES_MS`), gdy usługa zabrania pytać wcześniej.
 *   Zapytania z danymi użytkownika zawsze wysyłaj z `ttlMs: 0`.
 * @property {number} [maxBytes] limit rozmiaru odpowiedzi po rozpakowaniu (domyślnie 5 MB)
 * @property {(response: HttpResponse) => boolean} [cacheIf] odpowiedź trafia do cache tylko wtedy,
 *   gdy zwróci `true`. Adapter podaje tu kontrolę strony, żeby odrzucona strona z kodem 200
 *   (np. komunikat o błędzie albo inny układ) nie wróciła z cache przy następnym pobraniu.
 *   Wyjątek liczy się jak `false`. Sama odpowiedź wraca bez zmian.
 * @property {number} [minIntervalMs] najkrótszy odstęp między startami zapytań do tego hosta, także
 *   robots.txt, ponowień i przekierowań w obrębie hosta. Może tylko wydłużyć odstęp ustawiony
 *   w kliencie lub przez `Crawl-delay`; mniejsza wartość nic nie zmienia.
 * @property {number} [maxRetries] limit ponowień tego wywołania (także dla robots.txt). Może tylko
 *   zmniejszyć limit klienta; większa wartość nic nie zmienia.
 * @property {boolean} [retryRateLimited] `false`: po 429 albo po odpowiedzi z `Retry-After` nie
 *   ponawiamy, tylko od razu kończymy (przerwa dla hosta i tak obowiązuje). Domyślnie `true`.
 * @property {(attempt: HttpAttempt) => void} [onAttempt] wywoływane po każdym zapytaniu wysłanym
 *   w ramach tego wywołania (także robots.txt, ponowienia i przekierowania). Odpowiedź z cache
 *   nie wysyła zapytania. Wyjątek z tej funkcji od razu kończy wywołanie, bez kolejnych prób.
 *
 * @typedef {object} HttpAttempt
 * @property {string} address host i ścieżka, bez parametrów
 * @property {number | null} status kod odpowiedzi; `null` przy błędzie sieci, timeoucie itp.
 * @property {string | null} error kod błędu (`TIMEOUT`, `NETWORK`, `TOO_LARGE`) albo `null`
 *
 * @typedef {object} HttpResponse
 * @property {string} url adres po przekierowaniach
 * @property {number} status
 * @property {string | null} contentType
 * @property {Buffer} body
 * @property {string} text treść odkodowana według `charset` z Content-Type (domyślnie UTF-8)
 *
 * @typedef {object} Http
 * @property {(url: string | URL, options?: HttpOptions) => Promise<HttpResponse>} get
 * @property {(url: string | URL, options?: HttpOptions) => Promise<string>} getText
 * @property {(url: string | URL, options?: HttpOptions) => Promise<any>} getJson
 */

/**
 * Jedyne wyjście do sieci (zasady: SPEC §2). W aplikacji używaj wspólnego `http` z tego pliku,
 * bo limit zapytań działa w obrębie jednej instancji. Fabryka jest dla testów.
 *
 * - robots.txt sprawdzamy przed każdym zapytaniem i każdym przekierowaniem. 4xx = brak
 *   ograniczeń, ale 429, 5xx, błąd sieci albo błędne przekierowanie = nie pobieramy;
 * - limit obejmuje też robots.txt, przekierowania i ponowienia;
 * - ponowienia (łącznie maks. 2 na wywołanie) tylko przy 429, 5xx i błędach sieci;
 * - wywołanie może wydłużyć odstęp i zmniejszyć liczbę ponowień (`HttpOptions`), ale nigdy odwrotnie;
 * - po `Retry-After` czekają wszystkie zapytania do hosta. Gdy przerwa jest dłuższa niż
 *   `maxRetryAfterMs`, kończymy błędem zamiast pytać za wcześnie;
 * - cache jest tylko w pamięci. Nic nie zapisujemy na dysku.
 *
 * @param {object} [options]
 * @param {typeof globalThis.fetch} [options.fetch]
 * @param {() => number} [options.clock] milisekundy epoki; zegar nie może się cofać
 * @param {(ms: number) => Promise<unknown>} [options.sleep]
 * @returns {Http}
 */
export function createHttp({
  fetch = globalThis.fetch,
  clock = () => performance.timeOrigin + performance.now(),
  sleep = delay,
  minIntervalMs = SECOND,
  timeoutMs = 15 * SECOND,
  maxRetries = 2,
  maxRetryAfterMs = 60 * SECOND,
  maxCrawlDelayMs = 60 * SECOND,
  defaultTtlMs = 600 * SECOND,
  defaultMaxBytes = 5 * MEGABYTE,
} = {}) {
  const limiter = createHostLimiter({
    clock,
    sleep,
    minIntervalMs,
    maxPauseMs: maxRetryAfterMs,
    makePauseError: (host) => new HttpError('HOST_PAUSED', `${host} poprosił o dłuższą przerwę.`),
  });
  const cache = createMemoryCache(clock);
  /** @type {Map<string, { rules: Promise<object>, expiresAt: number }>} */
  const robotsByOrigin = new Map();

  /** Jedna próba: kolejka, zapytanie i cała treść w limicie czasu. */
  async function attempt(url, headers, { maxBytes, truncate = false }, request) {
    await limiter.acquire(url.hostname, url.hostname === request.host ? request.minIntervalMs : 0);
    const controller = new AbortController();
    const address = safeAddress(url);
    let timer;
    const timeout = new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        reject(new HttpError('TIMEOUT', `Przekroczony czas odpowiedzi: ${address}`));
        controller.abort();
      }, timeoutMs);
    });

    const exchange = async () => {
      const response = await fetch(url.href, { headers, redirect: 'manual', signal: controller.signal });
      const { status } = response;
      const result = {
        status,
        location: response.headers.get('location'),
        contentType: response.headers.get('content-type'),
        retryAfter: response.headers.get('retry-after'),
        expires: response.headers.get('expires'),
        body: null,
      };
      if (status >= 200 && status < 300) {
        result.body = await readBody(response, { maxBytes, truncate, address });
      } else {
        // Nie czekamy na zamknięcie strumienia, bo mogłoby nigdy nie nastąpić.
        response.body?.cancel().catch(() => {});
      }
      return result;
    };

    let result = null;
    let failure = null;
    try {
      result = await Promise.race([exchange(), timeout]);
    } catch (err) {
      controller.abort();
      failure = err instanceof HttpError
        ? err
        : new HttpError('NETWORK', `Błąd połączenia: ${address}`, { cause: err });
    } finally {
      clearTimeout(timer);
    }
    request.onAttempt?.({ address, status: result?.status ?? null, error: failure?.code ?? null });
    if (failure) throw failure;
    return result;
  }

  async function attemptWithRetries(url, headers, limits, budget, request) {
    for (;;) {
      let response = null;
      let error = null;
      try {
        response = await attempt(url, headers, limits, request);
        if (response.status !== 429 && response.status < 500) return response;
      } catch (err) {
        if (err.code !== 'TIMEOUT' && err.code !== 'NETWORK') throw err;
        error = err;
      }

      const retryAfter = parseRetryAfter(response?.retryAfter, clock());
      const pause = Math.max(retryAfter ?? 0, 0);
      if (pause > 0) limiter.pause(url.hostname, pause);
      const rateLimited = response?.status === 429 || retryAfter !== null;
      if (budget.retries <= 0 || (rateLimited && !request.retryRateLimited)) {
        if (error) throw error;
        return response;
      }
      const backoff = SECOND * 2 ** budget.used;
      budget.retries -= 1;
      budget.used += 1;
      if (pause <= maxRetryAfterMs) limiter.pause(url.hostname, backoff);
    }
  }

  /** Przechodzi przekierowania. `beforeHop` może odmówić wejścia na dany adres. */
  async function follow(startUrl, headers, limits, request, beforeHop) {
    const budget = { retries: Math.min(maxRetries, request.maxRetries), used: 0 };
    let url = startUrl;
    let hopHeaders = headers;

    for (let redirects = 0; ; redirects += 1) {
      await beforeHop?.(url);
      const response = await attemptWithRetries(url, hopHeaders, limits, budget, request);
      if (!REDIRECT_STATUSES.has(response.status)) return { ...response, url };

      if (redirects >= MAX_REDIRECTS) {
        throw new HttpError('TOO_MANY_REDIRECTS', `Zbyt wiele przekierowań: ${safeAddress(startUrl)}`);
      }
      const next = redirectTarget(url, response.location);
      if (next.origin !== url.origin) hopHeaders = baseHeaders(headers.Accept);
      url = next;
    }
  }

  async function loadRobots(origin, request) {
    const url = new URL('/robots.txt', origin);
    const limits = { maxBytes: ROBOTS_MAX_BYTES, truncate: true };
    const response = await follow(url, baseHeaders('text/plain,*/*;q=0.5'), limits, request);
    const { status, body } = response;
    if (status >= 400 && status < 500 && status !== 429) return robotsFor([], USER_AGENT);
    if (!body) throw new HttpError('HTTP_STATUS', `robots.txt: kod ${status}`, { upstreamStatus: status });
    return robotsFor(parseRobots(robotsText(body)), USER_AGENT);
  }

  /** robots.txt pobiera się z ustawieniami wywołania, które go potrzebowało jako pierwsze. */
  function getRobots(origin, request) {
    const known = robotsByOrigin.get(origin);
    if (known && known.expiresAt > clock()) return known.rules;

    const entry = { rules: loadRobots(origin, request), expiresAt: Infinity };
    robotsByOrigin.set(origin, entry);
    entry.rules.then(
      () => { entry.expiresAt = clock() + ROBOTS_TTL_MS; },
      () => { entry.expiresAt = clock() + ROBOTS_ERROR_TTL_MS; },
    );
    return entry.rules;
  }

  async function assertAllowed(url, request) {
    let robots;
    try {
      robots = await getRobots(url.origin, request);
    } catch (err) {
      throw new HttpError('ROBOTS_UNAVAILABLE', `Nie udało się pobrać robots.txt: ${url.host}`, { cause: err });
    }
    if (!robots.isAllowed(url.pathname + url.search)) {
      throw new RobotsDisallowedError(safeAddress(url));
    }
    if (robots.crawlDelay !== null) {
      const interval = robots.crawlDelay * SECOND;
      if (interval > maxCrawlDelayMs) {
        throw new HttpError('CRAWL_DELAY_TOO_LONG', `Zbyt długi Crawl-delay: ${url.host}`);
      }
      limiter.raiseInterval(url.hostname, interval);
    }
  }

  async function get(input, options = {}) {
    const { accept = '*/*', headers: extra, maxBytes = defaultMaxBytes } = options;
    const ttlMs = extra ? 0 : options.ttlMs ?? defaultTtlMs;
    const url = parseUrl(input);
    const cacheKey = `${accept} ${url.href}`;
    const request = { host: url.hostname, ...requestLimits(options, maxRetries) };

    const cached = ttlMs > 0 ? cache.get(cacheKey) : null;
    if (cached && cached.body.length <= maxBytes) return toResponse(cached);

    const headers = { ...dropUserAgent(extra), ...baseHeaders(accept) };
    const result = await follow(url, headers, { maxBytes }, request, (hop) => assertAllowed(hop, request));
    if (!result.body) {
      throw new HttpError('HTTP_STATUS', `Kod ${result.status}: ${safeAddress(result.url)}`, {
        upstreamStatus: result.status,
        retryAfterMs: parseRetryAfter(result.retryAfter, clock()),
      });
    }
    const entry = {
      url: result.url.href, status: result.status, contentType: result.contentType, body: result.body,
    };
    const response = toResponse(entry);
    const lifetime = options.untilExpires ? Math.max(ttlMs, expiresIn(result.expires, clock())) : ttlMs;
    if (lifetime > 0 && isCacheable(response, options.cacheIf)) cache.set(cacheKey, entry, lifetime);
    return response;
  }

  return {
    get,
    async getText(url, options = {}) {
      return (await get(url, options)).text;
    },
    async getJson(url, options = {}) {
      const response = await get(url, { accept: 'application/json', ...options });
      try {
        return JSON.parse(response.text);
      } catch {
        throw new HttpError('INVALID_JSON', `Niepoprawny JSON: ${safeAddress(new URL(response.url))}`);
      }
    },
  };
}

/** Najdłużej trzymamy odpowiedź według `Expires`, gdyby serwer podał odległą datę. */
export const MAX_EXPIRES_MS = 6 * 60 * 60 * SECOND;

/** Ile ms zostało do `Expires`; 0 dla braku, błędnej albo minionej daty. */
export function expiresIn(header, now) {
  const at = typeof header === 'string' ? Date.parse(header) : NaN;
  return Number.isFinite(at) ? Math.min(Math.max(at - now, 0), MAX_EXPIRES_MS) : 0;
}

/** Wspólna instancja dla całego procesu. Samo utworzenie nie łączy się z siecią. */
export const http = createHttp();

/** @returns {Http} klient, który odrzuca każde zapytanie (domyślny w `createApp()`, np. w testach) */
export function createOfflineHttp() {
  const refuse = async () => {
    throw new HttpError('NETWORK', 'Sieć jest wyłączona.');
  };
  return { get: refuse, getText: refuse, getJson: refuse };
}

/** Host i ścieżka do logów. Parametry zapytania mogą zawierać dane użytkownika. */
export function safeAddress(url) {
  return `${url.host}${url.pathname}`;
}

function isCacheable(response, cacheIf) {
  if (cacheIf === undefined) return true;
  try {
    return cacheIf(response) === true;
  } catch {
    return false;
  }
}

/** Ustawienia jednego wywołania. Błędna wartość to błąd programu, a nie odpowiedź serwera. */
function requestLimits(options, clientRetries) {
  const { minIntervalMs = 0, maxRetries = clientRetries, retryRateLimited = true, onAttempt } = options;
  if (!Number.isFinite(minIntervalMs) || minIntervalMs < 0) throw new TypeError('minIntervalMs: liczba ≥ 0');
  if (!Number.isInteger(maxRetries) || maxRetries < 0) throw new TypeError('maxRetries: liczba całkowita ≥ 0');
  if (onAttempt !== undefined && typeof onAttempt !== 'function') throw new TypeError('onAttempt: funkcja');
  if (options.cacheIf !== undefined && typeof options.cacheIf !== 'function') throw new TypeError('cacheIf: funkcja');
  return { minIntervalMs, maxRetries, retryRateLimited: retryRateLimited !== false, onAttempt };
}

function baseHeaders(accept) {
  return { Accept: accept, 'User-Agent': USER_AGENT };
}

function dropUserAgent(headers = {}) {
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => !['user-agent', 'accept'].includes(name.toLowerCase())),
  );
}

function parseUrl(input) {
  const url = URL.canParse(input) ? new URL(input) : null;
  if (!url || !isAllowedUrl(url)) {
    throw new HttpError('INVALID_URL', 'Dozwolone są tylko pełne adresy http i https.');
  }
  url.hash = '';
  return url;
}

function isAllowedUrl(url) {
  return /^https?:$/.test(url.protocol) && !url.username && !url.password;
}

function redirectTarget(from, location) {
  const url = location && URL.canParse(location, from) ? new URL(location, from) : null;
  const leavesForPrivateHost = url && url.hostname !== from.hostname && isPrivateHost(url.hostname);
  if (!url || !isAllowedUrl(url) || leavesForPrivateHost) {
    throw new HttpError('BAD_REDIRECT', `Niedozwolone przekierowanie z: ${safeAddress(from)}`);
  }
  url.hash = '';
  return url;
}

const privateNetworks = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16],
]) privateNetworks.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [['::', 127], ['fc00::', 7], ['fe80::', 10]]) {
  privateNetworks.addSubnet(address, prefix, 'ipv6');
}

/** Obca strona nie może przekierować serwera do sieci lokalnej. */
function isPrivateHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  const version = isIP(host);
  if (version) return privateNetworks.check(host, version === 6 ? 'ipv6' : 'ipv4');
  return host === 'localhost' || /\.(localhost|local|internal)$/.test(host);
}

async function readBody(response, { maxBytes, truncate, address }) {
  const tooLarge = () => new HttpError('TOO_LARGE', `Zbyt duża odpowiedź: ${address}`);
  if (!truncate && Number(response.headers.get('content-length')) > maxBytes) {
    response.body?.cancel().catch(() => {});
    throw tooLarge();
  }
  if (!response.body) return Buffer.alloc(0);

  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
    if (size > maxBytes) {
      reader.cancel().catch(() => {});
      if (!truncate) throw tooLarge();
      break;
    }
  }
  return Buffer.concat(chunks);
}

/** Z uciętego pliku usuwa ostatnią, być może niepełną linię, żeby nie zmienić znaczenia reguły. */
function robotsText(body) {
  const text = body.toString('utf8');
  return body.length > ROBOTS_MAX_BYTES ? text.slice(0, text.lastIndexOf('\n') + 1) : text;
}

/** @returns {number | null} milisekundy przerwy */
function parseRetryAfter(value, now) {
  const text = value?.trim() ?? '';
  if (/^\d+$/.test(text)) return Number(text) * SECOND;
  // Data HTTP zawsze kończy się na GMT; inne teksty ignorujemy.
  const date = /GMT$/.test(text) ? Date.parse(text) : Number.NaN;
  return Number.isNaN(date) ? null : date - now;
}

function toResponse({ url, status, contentType, body }) {
  return { url, status, contentType, body, text: decodeBody(body, contentType) };
}

function decodeBody(body, contentType) {
  const charset = /charset\s*=\s*["']?([^\s"';]+)/i.exec(contentType ?? '')?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}

/** Cache w pamięci z TTL oraz limitem liczby wpisów i rozmiaru. Najstarsze wpisy usuwa pierwsze. */
function createMemoryCache(clock) {
  const entries = new Map();
  let totalBytes = 0;

  function remove(key) {
    const item = entries.get(key);
    if (!item) return;
    totalBytes -= item.value.body.length;
    entries.delete(key);
  }

  return {
    get(key) {
      const item = entries.get(key);
      if (!item) return null;
      if (item.expiresAt > clock()) return item.value;
      remove(key);
      return null;
    },
    set(key, value, ttlMs) {
      remove(key);
      entries.set(key, { value, expiresAt: clock() + ttlMs });
      totalBytes += value.body.length;
      for (const oldest of entries.keys()) {
        if (entries.size <= MAX_CACHE_ENTRIES && totalBytes <= MAX_CACHE_BYTES) break;
        remove(oldest);
      }
    },
  };
}
