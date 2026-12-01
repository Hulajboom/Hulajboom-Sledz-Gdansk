/**
 * Asystent głosowy ElevenLabs (PROMPT §7, SPEC §6). Ten moduł nie buduje interfejsu: panel jest
 * w ui/pages/aiPage.js.
 *
 * - Biblioteka `@elevenlabs/client` to gotowy plik IIFE z serwera (`/vendor/elevenlabs/client.js`,
 *   globalne `ElevenLabsClient`). Wczytujemy ją dopiero przy pierwszej rozmowie (ok. 1,1 MB).
 * - Rozmowę otwiera jednorazowy token z `/api/agent/token`; klucz API zostaje na serwerze.
 * - Narzędzia agenta (client tools) wołają te same akcje co przyciski (`actions.js`), więc ekran
 *   i rozmowa mają ten sam stan. Agent dostaje tylko skrót naszych danych: pola, których nie ma
 *   w źródle, mają wartość `null`, a agent nazywa je „brak danych”. Nic nie dopisujemy.
 * - Nazwy narzędzi i parametrów muszą się zgadzać z konfiguracją agenta (`npm run agent:setup`).
 */
import * as actions from './actions.js';
import { getAgentToken } from './api.js';
import { getLanguage } from './i18n.js';
import { state } from './state.js';

const SDK_URL = '/vendor/elevenlabs/client.js';
/** Biblioteka pobrałaby ten plik z CDN, a przeglądarka ma się łączyć tylko z naszym serwerem i ElevenLabs. */
const LIBSAMPLERATE_URL = '/vendor/libsamplerate/libsamplerate.worklet.js';
/** Tyle pozycji opisujemy agentowi. Reszta jest na ekranie; dłuższy wynik spowalnia rozmowę. */
export const MAX_TOOL_ITEMS = 8;
const MAX_TEXT = 500;
const MAX_TRANSCRIPT = 100;
const VIEWS = ['list', 'map', 'plan'];

/** @typedef {'idle' | 'connecting' | 'connected' | 'error'} VoiceStatus */
/** @typedef {'microphone' | 'sdk' | 'connection'} VoiceError */

let sdkPromise = null;

/** Wczytuje bibliotekę raz. Błąd pozwala spróbować ponownie. */
function loadSdk() {
  if (globalThis.ElevenLabsClient) return Promise.resolve(globalThis.ElevenLabsClient);
  sdkPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SDK_URL;
    script.async = true;
    script.addEventListener('load', () => {
      if (globalThis.ElevenLabsClient?.Conversation) resolve(globalThis.ElevenLabsClient);
      else reject(new Error('SDK'));
    });
    script.addEventListener('error', () => reject(new Error('SDK')));
    document.head.append(script);
  }).catch((err) => {
    sdkPromise = null;
    throw err;
  });
  return sdkPromise;
}

/** Cena tak, jak ją znamy: za darmo, kwoty albo `null` (brak danych). */
function priceOf(price) {
  if (price?.free === true) return 'free';
  const known = [price?.min, price?.max].filter((value) => typeof value === 'number');
  if (known.length === 0) return null;
  return { min: Math.min(...known), max: Math.max(...known), currency: price.currency ?? 'PLN' };
}

/**
 * Skrót propozycji dla agenta: tylko pola z naszych danych, bez opisów i linków.
 * @param {object} activity element z `/api/activities`
 */
export function summarizeActivity(activity) {
  return {
    id: activity.id,
    kind: activity.kind,
    title: activity.title,
    category: activity.category ?? null,
    start: activity.start ?? null,
    end: activity.end ?? null,
    date: activity.dateStart ?? null,
    dateEnd: activity.dateEnd ?? null,
    place: activity.venueName ?? null,
    address: activity.address ?? null,
    district: activity.district ?? null,
    price: priceOf(activity.price),
    indoor: activity.indoor ?? null,
    stepFree: activity.access?.stepFree ?? null,
    distanceKm: activity.distanceKm ?? null,
    walkMin: activity.walkMin ?? null,
  };
}

/**
 * Narzędzia agenta. Każde zwraca tekst JSON (tego wymaga biblioteka) i nigdy nie rzuca:
 * błąd jest wynikiem, który agent może opisać.
 *
 * @param {{ actions?: Pick<typeof actions, 'search' | 'showOnMap' | 'switchView'>, getState?: () => typeof state }} [deps]
 */
export function createClientTools({ actions: act = actions, getState = () => state } = {}) {
  const reply = (value) => JSON.stringify(value);

  return {
    /** Prośba użytkownika jego słowami; rozumie ją nasz parser, a nie model językowy. */
    async search_activities({ text } = {}) {
      const question = typeof text === 'string' ? text.trim().slice(0, MAX_TEXT) : '';
      if (!question) return reply({ status: 'error', reason: 'TEXT_REQUIRED' });
      try {
        const found = await act.search({ text: question });
        const current = getState();
        if (!found?.results) {
          return reply({ status: current.view === 'where' ? 'need_start' : 'cancelled' });
        }
        const { results, query } = found;
        if (results.status !== 'ready') return reply({ status: 'error', reason: 'SEARCH_FAILED' });
        return reply({
          status: 'ok',
          total: results.total,
          shown: Math.min(results.items.length, MAX_TOOL_ITEMS),
          items: results.items.slice(0, MAX_TOOL_ITEMS).map(summarizeActivity),
          notUnderstood: query?.notUnderstood ?? [],
          dataMissing: results.isDataMissing === true,
        });
      } catch {
        return reply({ status: 'error', reason: 'SEARCH_FAILED' });
      }
    },

    /** Podświetla propozycję na mapie. Tylko pozycje, które są teraz na ekranie. */
    show_on_map({ id } = {}) {
      const items = getState().results.items ?? [];
      if (typeof id !== 'string' || !items.some((item) => item.id === id)) {
        return reply({ status: 'error', reason: 'UNKNOWN_ID' });
      }
      try {
        act.showOnMap(id);
        return reply({ status: 'ok' });
      } catch {
        return reply({ status: 'error', reason: 'FAILED' });
      }
    },

    /** Przełącza widok wyników: lista, mapa albo plan dnia. */
    switch_view({ view } = {}) {
      if (!VIEWS.includes(view)) return reply({ status: 'error', reason: 'UNKNOWN_VIEW' });
      try {
        act.switchView(view);
        return reply({ status: 'ok' });
      } catch {
        return reply({ status: 'error', reason: 'FAILED' });
      }
    },
  };
}

/**
 * Jedna rozmowa z asystentem. Stan zmienia się tylko przez `onChange`, który dostaje kopię.
 *
 * @param {object} options
 * @param {(snapshot: { status: VoiceStatus, mode: 'speaking' | 'listening' | null,
 *   error: VoiceError | null, transcript: { role: 'user' | 'agent', text: string }[] }) => void} options.onChange
 * @param {object} [deps] podmieniane w testach
 */
export function createVoiceAssistant({ onChange }, deps = {}) {
  const {
    load = loadSdk,
    getToken = getAgentToken,
    tools = createClientTools(),
    language = getLanguage,
    media = () => globalThis.navigator?.mediaDevices,
  } = deps;

  let conversation = null;
  let attempt = 0;
  const snapshot = { status: 'idle', mode: null, error: null, transcript: [] };

  const emit = () => onChange({ ...snapshot, transcript: [...snapshot.transcript] });
  const set = (patch) => {
    Object.assign(snapshot, patch);
    emit();
  };
  const addMessage = (role, text) => {
    const clean = typeof text === 'string' ? text.trim() : '';
    if (!clean) return;
    snapshot.transcript = [...snapshot.transcript, { role, text: clean }].slice(-MAX_TRANSCRIPT);
    emit();
  };

  async function askForMicrophone() {
    const devices = media();
    if (!devices?.getUserMedia) throw Object.assign(new Error('mic'), { kind: 'microphone' });
    try {
      const stream = await devices.getUserMedia({ audio: true });
      // Zgoda jest zapamiętana; mikrofon otworzy biblioteka.
      for (const track of stream.getTracks()) track.stop();
    } catch {
      throw Object.assign(new Error('mic'), { kind: 'microphone' });
    }
  }

  return {
    /** Prosi o mikrofon (po kliknięciu użytkownika), pobiera token i zaczyna rozmowę. */
    async start() {
      if (conversation || snapshot.status === 'connecting') return;
      const current = ++attempt;
      set({ status: 'connecting', mode: null, error: null });
      try {
        await askForMicrophone();
        const [sdk, conversationToken] = await Promise.all([
          load().catch(() => { throw Object.assign(new Error('sdk'), { kind: 'sdk' }); }),
          getToken().catch(() => { throw Object.assign(new Error('token'), { kind: 'connection' }); }),
        ]);
        if (current !== attempt) return;
        const session = await sdk.Conversation.startSession({
          conversationToken,
          connectionType: 'webrtc',
          clientTools: tools,
          libsampleratePath: LIBSAMPLERATE_URL,
          onConnect: () => set({ status: 'connected', mode: 'listening' }),
          onDisconnect: () => {
            conversation = null;
            if (snapshot.status !== 'error') set({ status: 'idle', mode: null });
          },
          onError: () => set({ status: 'error', error: 'connection' }),
          onModeChange: ({ mode }) => set({ mode }),
          onMessage: ({ role, message }) => addMessage(role === 'user' ? 'user' : 'agent', message),
        });
        if (current !== attempt) {
          await session.endSession();
          return;
        }
        conversation = session;
        if (snapshot.status === 'connecting') set({ status: 'connected', mode: 'listening' });
        // Kontekst dla agenta (nie tekst interfejsu): język ekranu; agent i tak rozpoznaje język rozmówcy.
        session.sendContextualUpdate?.(`ui_language: ${language()}`);
      } catch (err) {
        if (current !== attempt) return;
        conversation = null;
        set({ status: 'error', mode: null, error: err?.kind ?? 'connection' });
      }
    },

    /** Kończy rozmowę. Działa też w trakcie łączenia. */
    async stop() {
      attempt += 1;
      const session = conversation;
      conversation = null;
      set({ status: 'idle', mode: null, error: null });
      await session?.endSession().catch(() => {});
    },

    /** Wiadomość wpisana zamiast powiedzianej (tylko w trakcie rozmowy). */
    sendText(text) {
      const clean = typeof text === 'string' ? text.trim().slice(0, MAX_TEXT) : '';
      if (!clean || !conversation) return false;
      conversation.sendUserMessage(clean);
      addMessage('user', clean);
      return true;
    },

    get snapshot() {
      return { ...snapshot, transcript: [...snapshot.transcript] };
    },
  };
}
