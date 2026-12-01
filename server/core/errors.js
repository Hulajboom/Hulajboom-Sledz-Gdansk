/** Błąd, którego kod i polski komunikat można bezpiecznie pokazać klientowi API. */
export class ApiError extends Error {
  /** @param {number} status @param {string} code @param {string} message */
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/** Błąd warstwy sieci. `message` zawiera najwyżej host i ścieżkę, nigdy parametry zapytania. */
export class HttpError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {{ upstreamStatus?: number, retryAfterMs?: number, cause?: unknown }} [details]
   *   `upstreamStatus` to kod obcego serwera. Nie nazywa się `status`, żeby Express nie odesłał go
   *   jako kodu naszej odpowiedzi. `retryAfterMs` to przerwa z nagłówka `Retry-After` (lub `null`).
   */
  constructor(code, message, { upstreamStatus = null, retryAfterMs = null, cause } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'HttpError';
    this.code = code;
    this.upstreamStatus = upstreamStatus;
    this.retryAfterMs = retryAfterMs;
  }
}

export class RobotsDisallowedError extends HttpError {
  /** @param {string} address host i ścieżka, bez parametrów */
  constructor(address) {
    super('ROBOTS_DISALLOWED', `robots.txt zabrania pobierania: ${address}`);
    this.name = 'RobotsDisallowedError';
  }
}

const PUBLIC_MESSAGES = {
  ROBOTS_DISALLOWED: 'Plik robots.txt tego źródła zabrania pobierania.',
  ROBOTS_UNAVAILABLE: 'Nie udało się sprawdzić pliku robots.txt, więc nic nie pobrano.',
  CRAWL_DELAY_TOO_LONG: 'Źródło wymaga zbyt długich przerw między zapytaniami.',
  HOST_PAUSED: 'Źródło poprosiło o dłuższą przerwę w pobieraniu.',
  TIMEOUT: 'Źródło nie odpowiedziało na czas.',
  NETWORK: 'Nie udało się połączyć ze źródłem.',
  BAD_REDIRECT: 'Źródło przekierowało pod niedozwolony adres.',
  TOO_MANY_REDIRECTS: 'Źródło przekierowało zbyt wiele razy.',
  TOO_LARGE: 'Odpowiedź źródła jest zbyt duża.',
  INVALID_JSON: 'Źródło zwróciło niepoprawny JSON.',
  EMPTY_RESULT: 'Źródło nie zwróciło żadnych pozycji, choć wcześniej je miało.',
  ALL_REJECTED: 'Żadna pozycja ze źródła nie spełniła wymagań (tytuł i link do strony).',
  INVALID_RESULT: 'Źródło zwróciło dane w nieoczekiwanym formacie.',
  INVALID_ADAPTER: 'Moduł tego źródła nie działa poprawnie.',
  SOURCE_TIMEOUT: 'Pobieranie z tego źródła trwało zbyt długo.',
};

/** Błąd pojedynczego źródła. `code` pochodzi z `PUBLIC_MESSAGES`. */
export class SourceError extends Error {
  /** @param {string} code @param {string} [message] szczegóły do logu */
  constructor(code, message = PUBLIC_MESSAGES[code]) {
    super(message);
    this.name = 'SourceError';
    this.code = code;
  }
}

/**
 * Komunikat bez ścieżek, adresów i śladu stosu, bezpieczny dla `/api/sources`.
 * @param {unknown} err
 * @returns {string}
 */
export function publicErrorMessage(err) {
  if (err?.code === 'HTTP_STATUS' && Number.isInteger(err.upstreamStatus)) {
    return `Źródło odpowiedziało kodem ${err.upstreamStatus}.`;
  }
  return Object.hasOwn(PUBLIC_MESSAGES, err?.code ?? '')
    ? PUBLIC_MESSAGES[err.code]
    : 'Nie udało się przetworzyć danych z tego źródła.';
}
