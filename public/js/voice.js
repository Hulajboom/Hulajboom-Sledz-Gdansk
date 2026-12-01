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
import { isValidDate, isValidTime } from './dates.js';
import { getLanguage } from './i18n.js';
import { chooseLanguage } from './language.js';
import { canUseElevenLabs, INTERESTS } from './profile.js';
import { isPoint } from './query.js';
import { state } from './state.js';

const SDK_URL = '/vendor/elevenlabs/client.js';
/** Biblioteka pobrałaby ten plik z CDN, a przeglądarka ma się łączyć tylko z naszym serwerem i ElevenLabs. */
const LIBSAMPLERATE_URL = '/vendor/libsamplerate/libsamplerate.worklet.js';
/** Tyle pozycji opisujemy agentowi. Reszta jest na ekranie; dłuższy wynik spowalnia rozmowę. */
export const MAX_TOOL_ITEMS = 8;
const MAX_TEXT = 500;
const MAX_COMMAND = 300;
const MAX_ID = 100;
const MAX_TRANSCRIPT = 100;
const VIEWS = ['list', 'map', 'plan'];

/** @typedef {'idle' | 'connecting' | 'connected' | 'error'} VoiceStatus */
/** @typedef {'microphone' | 'sdk' | 'connection' | 'age'} VoiceError */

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
 * Skrót pogody dla agenta: tylko fakty z API; brakujące wartości to `null`.
 * @param {object | null | undefined} forecast
 */
function summarizeWeather(forecast) {
  if (!forecast || typeof forecast !== 'object') return null;
  const hours = Array.isArray(forecast.hours) ? forecast.hours : [];
  const temps = hours.map((hour) => hour?.temp).filter((value) => typeof value === 'number');
  const probs = hours.map((hour) => hour?.precipProb).filter((value) => typeof value === 'number');
  return {
    date: forecast.date ?? null,
    rainRisk: typeof forecast.rainRisk === 'boolean' ? forecast.rainRisk : null,
    rainFrom: forecast.rainFrom ?? null,
    tempMin: temps.length > 0 ? Math.min(...temps) : null,
    tempMax: temps.length > 0 ? Math.max(...temps) : null,
    maxPrecipProb: probs.length > 0 ? Math.max(...probs) : null,
    reason: forecast.message?.code ?? null,
    source: forecast.source?.name ?? null,
  };
}

function summarizeMessages(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((entry) => typeof entry?.code === 'string')
    .map(({ code, data }) => (data && Object.keys(data).length > 0 ? { code, data } : { code }));
}

function summarizePlanItem(item) {
  if (item?.type === 'activity') {
    const activity = item.activity ?? {};
    return {
      type: 'activity',
      id: item.id ?? activity.id ?? null,
      title: activity.title ?? null,
      start: item.start ?? null,
      end: item.end ?? null,
      endEstimated: item.endEstimated === true,
      flexible: item.flexible === true,
      category: activity.category ?? null,
      place: activity.venueName ?? null,
      address: activity.address ?? null,
      district: activity.district ?? null,
      price: priceOf(activity.price),
      cost: typeof item.cost === 'number' ? item.cost : null,
      indoor: activity.indoor ?? null,
      stepFree: activity.access?.stepFree ?? null,
      sourceUrl: activity.source?.url ?? null,
    };
  }
  if (item?.type === 'travel') {
    return {
      type: 'travel',
      start: item.start ?? null,
      end: item.end ?? null,
      mode: item.mode ?? null,
      minutes: typeof item.minutes === 'number' ? item.minutes : null,
      estimated: item.estimated === true,
      distanceKm: typeof item.distanceKm === 'number' ? item.distanceKm : null,
      from: item.from?.label ?? null,
      to: item.to?.label ?? null,
      transitUrl: item.transitUrl ?? null,
    };
  }
  return {
    type: 'break',
    kind: item?.kind ?? null,
    start: item?.start ?? null,
    end: item?.end ?? null,
  };
}

function summarizePlanPart(part) {
  const items = Array.isArray(part.items) ? part.items.map(summarizePlanItem) : [];
  return {
    items,
    totalKnownCost: typeof part.totalKnownCost === 'number' ? part.totalKnownCost : 0,
    unknownCostCount: Number.isInteger(part.unknownCostCount) ? part.unknownCostCount : 0,
    warnings: summarizeMessages(part.warnings),
  };
}

function summarizePlan(plan, { includeChanges = false } = {}) {
  const main = summarizePlanPart(plan);
  const hasActivities = main.items.some((item) => item.type === 'activity');
  return {
    status: hasActivities ? 'ok' : 'empty',
    date: plan.params?.date ?? null,
    from: plan.params?.from ?? null,
    to: plan.params?.to ?? null,
    ...main,
    weather: summarizeWeather(plan.weather),
    planB: plan.planB ? summarizePlanPart(plan.planB) : null,
    ...(includeChanges && {
      understood: plan.understood === true,
      changes: summarizeMessages(plan.changes),
    }),
  };
}

function readObject(value) {
  return value && typeof value === 'object' ? value : {};
}

/**
 * Narzędzia agenta. Każde zwraca tekst JSON (tego wymaga biblioteka) i nigdy nie rzuca:
 * błąd jest wynikiem, który agent może opisać.
 *
 * @param {{ actions?: Partial<typeof actions>, getState?: () => typeof state,
 *   onProfileUpdate?: (patch: Record<string, unknown>, finished: boolean) => void }} [deps]
 */
export function createClientTools({ actions: act = actions, getState = () => state, onProfileUpdate } = {}) {
  const reply = (value) => JSON.stringify(value);
  let planSeq = 0;
  let travelSeq = 0;
  let weatherSeq = 0;

  return {
    /** Przenosi odpowiedzi konfiguracyjne do kreatora profilu, bez zapisywania wieku. */
    update_profile(input) {
      const { preferredName, interests, district, simpleMode, language, finish } = readObject(input);
      if (typeof onProfileUpdate !== 'function') return reply({ status: 'error', reason: 'PROFILE_SETUP_UNAVAILABLE' });
      const patch = {};
      if (preferredName !== undefined) {
        if (typeof preferredName !== 'string' || preferredName.trim().length > 60) return reply({ status: 'error', reason: 'INVALID_NAME' });
        patch.preferredName = preferredName.trim();
      }
      if (interests !== undefined) {
        if (!Array.isArray(interests) || interests.some((name) => !INTERESTS.includes(name))) return reply({ status: 'error', reason: 'INVALID_INTERESTS' });
        patch.interests = [...new Set(interests)];
      }
      if (district !== undefined) {
        if (typeof district !== 'string') return reply({ status: 'error', reason: 'INVALID_DISTRICT' });
        const fold = (value) => String(value).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pl');
        const found = getState().districts.items.find((item) => fold(item.id) === fold(district) || fold(item.name) === fold(district));
        if (!found) return reply({ status: 'error', reason: 'UNKNOWN_DISTRICT' });
        patch.start = { kind: 'district', id: found.id, label: found.name, lat: found.lat, lon: found.lon };
      }
      if (simpleMode !== undefined) {
        if (typeof simpleMode !== 'boolean') return reply({ status: 'error', reason: 'INVALID_SIMPLE_MODE' });
        patch.simpleMode = simpleMode;
      }
      if (language !== undefined) {
        if (!['pl', 'uk', 'en'].includes(language)) return reply({ status: 'error', reason: 'INVALID_LANGUAGE' });
        chooseLanguage(language);
      }
      onProfileUpdate(patch, finish === true);
      return reply({ status: 'ok', fields: Object.keys(patch), finished: finish === true });
    },

    /** Prośba użytkownika jego słowami; rozumie ją nasz parser, a nie model językowy. */
    async search_activities(input) {
      const { text } = readObject(input);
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
    show_on_map(input) {
      const { id } = readObject(input);
      const items = getState().results?.items ?? [];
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
    switch_view(input) {
      const { view } = readObject(input);
      if (!VIEWS.includes(view)) return reply({ status: 'error', reason: 'UNKNOWN_VIEW' });
      try {
        act.switchView(view);
        return reply({ status: 'ok' });
      } catch {
        return reply({ status: 'error', reason: 'FAILED' });
      }
    },

    /** Układa plan dnia z bieżących parametrów i wyników aplikacji. */
    async build_day_plan() {
      try {
        const current = getState();
        if (current.view === 'where') return reply({ status: 'need_start' });
        const params = current.results?.params ?? current.search?.params ?? null;
        if (!params) return reply({ status: 'error', reason: 'NO_SEARCH' });
        const seq = ++planSeq;
        const searchId = current.search?.id ?? null;
        const plan = await act.buildPlan();
        if (!plan || seq !== planSeq || (getState().search?.id ?? null) !== searchId) {
          return reply({ status: 'cancelled' });
        }
        return reply(summarizePlan(plan));
      } catch {
        return reply({ status: 'error', reason: 'PLAN_FAILED' });
      }
    },

    /** Zmienia bieżący plan zgodnie z poleceniem użytkownika. */
    async modify_plan(input) {
      const { command, itemId } = readObject(input);
      const text = typeof command === 'string' ? command.trim().slice(0, MAX_COMMAND) : '';
      if (!text) return reply({ status: 'error', reason: 'COMMAND_REQUIRED' });
      let cleanItemId;
      if (itemId !== undefined && itemId !== null) {
        if (typeof itemId !== 'string') return reply({ status: 'error', reason: 'INVALID_ITEM_ID' });
        const trimmed = itemId.trim();
        if (!trimmed || trimmed.length > MAX_ID) return reply({ status: 'error', reason: 'INVALID_ITEM_ID' });
        cleanItemId = trimmed;
      }
      try {
        const current = getState();
        if (current.view === 'where') return reply({ status: 'need_start' });
        const params = current.plan?.data?.params ?? current.results?.params ?? current.search?.params ?? null;
        if (!params) return reply({ status: 'error', reason: 'NO_SEARCH' });
        const seq = ++planSeq;
        const searchId = current.search?.id ?? null;
        const payload = cleanItemId !== undefined ? { command: text, itemId: cleanItemId } : { command: text };
        const plan = await act.modifyPlan(payload);
        if (!plan || seq !== planSeq || (getState().search?.id ?? null) !== searchId) {
          return reply({ status: 'cancelled' });
        }
        return reply(summarizePlan(plan, { includeChanges: true }));
      } catch {
        return reply({ status: 'error', reason: 'MODIFY_FAILED' });
      }
    },

    /** Oblicza przybliżony czas podróży między punktami z aplikacji. */
    async get_travel(input) {
      const { from, to, speedKmh } = readObject(input);
      if (!isPoint(to)) return reply({ status: 'error', reason: 'INVALID_TO' });
      if (from !== undefined && from !== null && !isPoint(from)) {
        return reply({ status: 'error', reason: 'INVALID_FROM' });
      }
      if (speedKmh !== undefined && speedKmh !== null
        && (typeof speedKmh !== 'number' || !Number.isFinite(speedKmh) || speedKmh <= 0)) {
        return reply({ status: 'error', reason: 'INVALID_SPEED' });
      }
      try {
        const current = getState();
        const fallbackStart = current.search?.params?.start ?? current.results?.params?.start ?? null;
        if (from === undefined || from === null) {
          if (!isPoint(fallbackStart)) return reply({ status: 'need_start' });
        }
        const seq = ++travelSeq;
        const searchId = current.search?.id ?? null;
        const payload = { to: { lat: to.lat, lon: to.lon } };
        if (from !== undefined && from !== null) {
          payload.from = { lat: from.lat, lon: from.lon };
        } else if (!isPoint(current.search?.params?.start)) {
          payload.from = { lat: fallbackStart.lat, lon: fallbackStart.lon };
        }
        if (speedKmh !== undefined && speedKmh !== null) payload.speedKmh = speedKmh;
        const estimate = await act.travel(payload);
        if (!estimate || seq !== travelSeq || (getState().search?.id ?? null) !== searchId) {
          return reply({ status: 'cancelled' });
        }
        return reply({
          status: 'ok',
          mode: estimate.mode ?? null,
          minutes: typeof estimate.minutes === 'number' ? estimate.minutes : null,
          estimated: estimate.estimated === true,
          distanceKm: typeof estimate.distanceKm === 'number' ? estimate.distanceKm : null,
          transitUrl: estimate.transitUrl ?? null,
        });
      } catch {
        return reply({ status: 'error', reason: 'TRAVEL_FAILED' });
      }
    },

    /** Pobiera pogodę dla wybranej daty i godzin, o ile prognoza jest dostępna. */
    async get_weather(input) {
      const { date, from, to } = readObject(input);
      if (date !== undefined && date !== null && !isValidDate(date)) {
        return reply({ status: 'error', reason: 'INVALID_DATE' });
      }
      if (from !== undefined && from !== null && !isValidTime(from)) {
        return reply({ status: 'error', reason: 'INVALID_TIME' });
      }
      if (to !== undefined && to !== null && !isValidTime(to)) {
        return reply({ status: 'error', reason: 'INVALID_TIME' });
      }
      if (from && to && from >= to) return reply({ status: 'error', reason: 'INVALID_TIME' });
      try {
        const current = getState();
        const selectedDate = date ?? current.results?.params?.date ?? current.search?.params?.date ?? null;
        if (!selectedDate) return reply({ status: 'error', reason: 'DATE_REQUIRED' });
        const seq = ++weatherSeq;
        const searchId = current.search?.id ?? null;
        const payload = {};
        if (date !== undefined && date !== null) payload.date = date;
        if (from !== undefined && from !== null) payload.from = from;
        if (to !== undefined && to !== null) payload.to = to;
        const forecast = await act.weather(payload);
        if (!forecast || seq !== weatherSeq || (getState().search?.id ?? null) !== searchId) {
          return reply({ status: 'cancelled' });
        }
        const summary = summarizeWeather(forecast);
        if (summary.rainRisk === null) {
          return reply({
            status: 'unavailable',
            ...summary,
            reason: summary.reason ?? 'WEATHER_UNAVAILABLE',
          });
        }
        return reply({ status: 'ok', ...summary });
      } catch {
        return reply({ status: 'error', reason: 'WEATHER_FAILED' });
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
    tools: suppliedTools,
    language = getLanguage,
    media = () => globalThis.navigator?.mediaDevices,
    profileMode = false,
    onProfileUpdate,
    canStart = () => (profileMode ? false : canUseElevenLabs(state.profile?.ageGroup)),
  } = deps;
  const tools = suppliedTools ?? createClientTools({ onProfileUpdate });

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
      if (!canStart()) {
        set({ status: 'error', mode: null, error: 'age' });
        return;
      }
      const current = ++attempt;
      set({ status: 'connecting', mode: null, error: null });
      try {
        await askForMicrophone();
        const [sdk, conversationToken] = await Promise.all([
          load().catch(() => { throw Object.assign(new Error('sdk'), { kind: 'sdk' }); }),
          getToken().catch(() => { throw Object.assign(new Error('token'), { kind: 'connection' }); }),
        ]);
        if (current !== attempt) return;
        // Znaczniki sposobu mówienia, np. „[slow]”, są dla głosu, a nie do czytania. Słów użytkownika nie zmieniamy.
        const captionOf = (message) => (
          typeof message === 'string' && sdk.stripAudioTags ? sdk.stripAudioTags(message) : message
        );
        const session = await sdk.Conversation.startSession({
          conversationToken,
          connectionType: 'webrtc',
          clientTools: tools,
          ...(profileMode && { overrides: { agent: {
            firstMessage: ({
              pl: 'Cześć! Skonfigurujmy Twój profil. Jak mam się do Ciebie zwracać?',
              uk: 'Вітаю! Налаштуймо ваш профіль. Як до вас звертатися?',
              en: 'Hi! Let’s set up your profile. What should I call you?',
            })[language()] ?? 'Cześć! Skonfigurujmy Twój profil. Jak mam się do Ciebie zwracać?',
          } } }),
          libsampleratePath: LIBSAMPLERATE_URL,
          onConnect: () => set({ status: 'connected', mode: 'listening' }),
          onDisconnect: () => {
            conversation = null;
            if (snapshot.status !== 'error') set({ status: 'idle', mode: null });
          },
          onError: () => set({ status: 'error', error: 'connection' }),
          onModeChange: ({ mode }) => set({ mode }),
          onMessage: ({ role, message }) => (
            role === 'user' ? addMessage('user', message) : addMessage('agent', captionOf(message))
          ),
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
