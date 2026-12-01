/**
 * Klient API ElevenLabs Agents. Łączy się wyłącznie z `https://api.elevenlabs.io`.
 *
 * **Wyjątek od zasady robots.txt (decyzja zespołu, wariant A).** robots.txt hosta API zabrania
 * robotom wszystkiego (`Disallow: /`). To jednak płatne API wywoływane naszym kluczem, tak jak
 * pokazuje dokumentacja ElevenLabs (token rozmowy pobiera serwer), a nie przeglądanie stron.
 * Dlatego tylko ten host nie idzie przez `core/http.js`. Wszystkie źródła danych nadal idą przez
 * `core/http.js` i respektują robots.txt.
 *
 * - Klucz jest tylko w nagłówku `xi-api-key`. Nie trafia do błędów, logów ani odpowiedzi.
 * - Bez cache, z limitem czasu i rozmiaru odpowiedzi; bez ponowień (token jest jednorazowy).
 * - Ścieżka musi zaczynać się od `/v1/`, więc klient nie wyśle klucza pod inny adres.
 *
 * Dokumentacja: https://elevenlabs.io/docs/eleven-agents/api-reference/conversations/get-webrtc-token
 * i https://elevenlabs.io/docs/api-reference/authentication (stan z 1.12.2026).
 */
export const ELEVENLABS_API = 'https://api.elevenlabs.io';

const TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const API_PATH = /^\/v1\/[a-z0-9/_-]+$/;
/** Identyfikator agenta z panelu (np. `agent_…`). Tylko bezpieczne znaki, bo trafia do adresu. */
const AGENT_ID = /^[A-Za-z0-9_-]{1,100}$/;

/** Błąd ElevenLabs bez szczegółów odpowiedzi i bez klucza. */
export class ElevenLabsError extends Error {
  /**
   * @param {string} message
   * @param {{ upstreamStatus?: number | null, cause?: unknown }} [details]
   */
  constructor(message, { upstreamStatus = null, cause } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'ElevenLabsError';
    this.code = 'ELEVENLABS_ERROR';
    this.upstreamStatus = upstreamStatus;
  }
}

/** @param {unknown} value @returns {string | null} pusta albo brakująca wartość daje `null` */
function readText(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  return text === '' ? null : text;
}

/**
 * Ustawienia asystenta z `.env`. Asystent działa tylko wtedy, gdy są klucz i poprawne ID agenta.
 * @param {Record<string, string | undefined>} env
 * @returns {{ apiKey: string, agentId: string } | null}
 */
export function readAgentConfig(env) {
  const apiKey = readText(env.ELEVENLABS_API_KEY);
  const agentId = readText(env.ELEVENLABS_AGENT_ID);
  if (!apiKey || !agentId) return null;
  if (!AGENT_ID.test(agentId)) {
    throw new Error('Nieprawidłowe ELEVENLABS_AGENT_ID. Wklej ID agenta z panelu ElevenLabs (np. agent_…).');
  }
  return { apiKey, agentId };
}

/**
 * @param {object} options
 * @param {string} options.apiKey
 * @param {typeof globalThis.fetch} [options.fetch]
 * @param {number} [options.timeoutMs]
 */
export function createElevenLabsClient({ apiKey, fetch = globalThis.fetch, timeoutMs = TIMEOUT_MS }) {
  if (!readText(apiKey)) throw new TypeError('Brak klucza ElevenLabs.');

  /**
   * Jedno zapytanie JSON do API. Używa go też skrypt `agent:setup`.
   * @param {'GET' | 'POST' | 'PATCH' | 'DELETE'} method
   * @param {string} path np. `/v1/convai/conversation/token`
   * @param {{ query?: Record<string, string>, body?: unknown }} [options]
   * @returns {Promise<any>}
   */
  async function request(method, path, { query, body } = {}) {
    if (!API_PATH.test(path)) throw new TypeError(`Niedozwolona ścieżka API ElevenLabs: ${path}`);
    const url = new URL(path, ELEVENLABS_API);
    for (const [name, value] of Object.entries(query ?? {})) url.searchParams.set(name, value);

    let response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          'xi-api-key': apiKey,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const reason = err?.name === 'TimeoutError' ? 'nie odpowiedziało na czas' : 'jest nieosiągalne';
      throw new ElevenLabsError(`API ElevenLabs ${reason} (${method} ${path}).`, { cause: err });
    }

    if (!response.ok) {
      response.body?.cancel().catch(() => {});
      throw new ElevenLabsError(`API ElevenLabs odpowiedziało kodem ${response.status} (${method} ${path}).`, {
        upstreamStatus: response.status,
      });
    }
    const text = await response.text();
    if (text.length > MAX_RESPONSE_BYTES) throw new ElevenLabsError(`Zbyt duża odpowiedź API ElevenLabs (${path}).`);
    try {
      return text === '' ? null : JSON.parse(text);
    } catch {
      throw new ElevenLabsError(`API ElevenLabs zwróciło niepoprawny JSON (${path}).`);
    }
  }

  return {
    request,

    /**
     * Jednorazowy token rozmowy WebRTC dla przeglądarki. Klucz zostaje na serwerze.
     * @param {string} agentId
     * @returns {Promise<{ token: string }>}
     */
    async getConversationToken(agentId) {
      if (!AGENT_ID.test(agentId ?? '')) throw new TypeError('Nieprawidłowe ID agenta.');
      const data = await request('GET', '/v1/convai/conversation/token', { query: { agent_id: agentId } });
      const token = readText(data?.token);
      if (!token) throw new ElevenLabsError('API ElevenLabs nie zwróciło tokenu rozmowy.');
      return { token };
    },
  };
}

/** Domyślny bezpiecznik: tyle tokenów na minutę dla całego serwera (np. przed pętlą w kodzie). */
const TOKENS_PER_MINUTE = 20;

/**
 * Asystent głosowy dla tras `/api/agent/*`. Bez ustawień jest wyłączony.
 *
 * @param {{ apiKey: string, agentId: string } | null} config wynik `readAgentConfig`
 * @param {{ fetch?: typeof globalThis.fetch, clock?: () => number, tokensPerMinute?: number }} [options]
 */
export function createAgentService(config, { fetch, clock = Date.now, tokensPerMinute = TOKENS_PER_MINUTE } = {}) {
  if (!config) return { enabled: false, getToken: async () => null };
  const client = createElevenLabsClient({ apiKey: config.apiKey, fetch });
  /** @type {number[]} czasy wydanych tokenów z ostatniej minuty */
  let issued = [];

  return {
    enabled: true,
    /** @returns {Promise<{ token: string } | 'limit'>} */
    async getToken() {
      const now = clock();
      issued = issued.filter((time) => now - time < 60_000);
      if (issued.length >= tokensPerMinute) return 'limit';
      issued.push(now);
      return client.getConversationToken(config.agentId);
    },
  };
}
