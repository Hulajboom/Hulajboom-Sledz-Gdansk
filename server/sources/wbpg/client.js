/**
 * Zapytania do wbpg.org.pl z ochroną serwera biblioteki. Podczas rekonesansu strona zwróciła
 * 41 błędów 500 na 147 zapytań (`docs/HANDOFF.md`), więc pytamy rzadziej i szybko się wycofujemy.
 *
 * - Każde zapytanie: co najmniej 3 s od startu poprzedniego (także robots.txt, ponowienie
 *   i przekierowanie), najwyżej 1 ponowienie, a po 429 lub `Retry-After` żadnego.
 * - Przerywamy po 3 kolejnych stronach z błędem 5xx, sieci albo timeoutem. Strona z cache
 *   nie przerywa serii, bo nie mówi nic o stanie serwera.
 * - Przerywamy po 10 odpowiedziach 5xx łącznie, także tych, po których ponowienie się udało.
 * - Przerywamy po 429, `Retry-After` albo prośbie o przerwę (`HOST_PAUSED`).
 * - Przerywamy, gdy jedna strona wymaga więcej niż 4 zapytań (robots.txt i strona, każde
 *   z ponowieniem). Więcej oznacza łańcuch przekierowań, a takiej strony i tak nie przyjmujemy.
 * - Nowe zapytanie zaczynamy tylko przez pierwsze 10 minut pobierania (patrz niżej).
 * Po przerwaniu nie wysyłamy już żadnych zapytań. Adapter kończy się błędem, więc pipeline
 * zostawia ostatnie dobre dane tego źródła.
 *
 * Najgorszy przypadek czasu (limit pipeline: 15 min na źródło). Jedno wywołanie `get` wysyła
 * najwyżej 5 zapytań (po piątym przerywamy). Zapytanie trwa najwyżej 15 s (timeout
 * `core/http.js`), a następne zaczyna się najpóźniej po max(3 s, czas poprzedniego) + 1 s przerwy
 * przed ponowieniem, czyli co najwyżej 16 s później. Jedno wywołanie trwa więc najwyżej
 * 5 × 16 s = 80 s. Ostatnie zaczyna się przed upływem 10 min, więc całość kończy się przed
 * 11 min 20 s. Założenie: robots.txt nie podaje `Crawl-delay` dłuższego niż 3 s (dziś nie podaje
 * żadnego); przy dłuższym pobieranie zatrzyma limit pipeline, a dane i tak zostaną.
 */
import { HttpError } from '../../core/errors.js';

export const REQUEST_OPTIONS = Object.freeze({ minIntervalMs: 3000, maxRetries: 1, retryRateLimited: false });
export const MAX_FAILED_IN_ROW = 3;
export const MAX_SERVER_ERRORS = 10;
export const MAX_ATTEMPTS_PER_PAGE = 4;
export const TIME_BUDGET_MS = 10 * 60_000;

/** Błędy, po których seria nieudanych stron rośnie. */
const SERVER_FAILURES = new Set(['TIMEOUT', 'NETWORK']);

/** Pobieranie przerwane, żeby nie obciążać serwera. Pipeline zostawia ostatnie dobre dane. */
export class OverloadError extends Error {
  /** @param {string} message @param {unknown} [cause] */
  constructor(message, cause) {
    super(`wbpg: przerwano pobieranie, ${message}`, cause === undefined ? undefined : { cause });
    this.name = 'OverloadError';
    this.code = 'WBPG_OVERLOAD';
  }
}

function isServerFailure(err) {
  return SERVER_FAILURES.has(err?.code) || (err?.code === 'HTTP_STATUS' && err.upstreamStatus >= 500);
}

function isSlowDown(err) {
  return err?.code === 'HOST_PAUSED' || err?.upstreamStatus === 429
    || (err instanceof HttpError && err.retryAfterMs !== null);
}

/**
 * @param {import('../../core/http.js').Http} http
 * @param {() => number} [clock] milisekundy; domyślnie zegar monotoniczny
 * @returns {(url: string, ttlMs: number, cacheIf?: (response: import('../../core/http.js').HttpResponse) => boolean)
 *   => Promise<import('../../core/http.js').HttpResponse>} `cacheIf` jak w `core/http.js`
 */
export function createClient(http, clock = () => performance.now()) {
  const startedAt = clock();
  let serverErrors = 0;
  let failedInRow = 0;
  /** @type {OverloadError | null} */
  let stopped = null;

  const stop = (message, cause) => {
    stopped ??= new OverloadError(message, cause);
    return stopped;
  };

  return async function get(url, ttlMs, cacheIf) {
    if (stopped) throw stopped;
    if (clock() - startedAt >= TIME_BUDGET_MS) {
      throw stop(`bo minęło ${TIME_BUDGET_MS / 60_000} min, a strona odpowiada zbyt wolno`);
    }

    let sent = 0;
    const onAttempt = ({ status }) => {
      sent += 1;
      if (status !== null && status >= 500) serverErrors += 1;
      if (serverErrors >= MAX_SERVER_ERRORS) throw stop(`po ${serverErrors} odpowiedziach z błędem 5xx`);
      if (sent > MAX_ATTEMPTS_PER_PAGE) throw stop('bo jedna strona wymagała zbyt wielu zapytań');
    };

    try {
      const response = await http.get(url, { ttlMs, ...REQUEST_OPTIONS, onAttempt, ...(cacheIf && { cacheIf }) });
      if (sent > 0) failedInRow = 0;
      return response;
    } catch (err) {
      // Wyjątek z `onAttempt` mógł zostać opakowany (np. przy robots.txt).
      if (stopped) throw stopped;
      if (isSlowDown(err)) throw stop('bo serwer poprosił o przerwę', err);
      if (sent > 0) failedInRow = isServerFailure(err) ? failedInRow + 1 : 0;
      if (failedInRow >= MAX_FAILED_IN_ROW) throw stop(`po ${failedInRow} kolejnych stronach z błędem serwera`);
      throw err;
    }
  };
}
