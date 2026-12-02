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
import { getLanguage, translate } from './i18n.js';
import { chooseLanguage } from './language.js';
import { ageGroupForAge, AGE_GROUPS, BUDGETS, canUseElevenLabs, EMPTY_PROFILE, INTERESTS, SLOW_SPEED_KMH } from './profile.js';
import { isPoint } from './query.js';
import { state } from './state.js';
import { saveProfile } from './userData.js';

const SDK_URL = '/vendor/elevenlabs/client.js';
/** Biblioteka pobrałaby ten plik z CDN, a przeglądarka ma się łączyć tylko z naszym serwerem i ElevenLabs. */
const LIBSAMPLERATE_URL = '/vendor/libsamplerate/libsamplerate.worklet.js';
/** Tyle pozycji opisujemy agentowi. Reszta jest na ekranie; dłuższy wynik spowalnia rozmowę. */
export const MAX_TOOL_ITEMS = 8;
/** Tyle najlepszych propozycji agent przedstawia od razu do wyboru. */
export const TOP_CHOICES_COUNT = 3;
const MAX_TEXT = 500;
const MAX_COMMAND = 300;
const MAX_ID = 100;
const MAX_TRANSCRIPT = 100;
const VIEWS = ['list', 'map', 'plan'];
const SPEECH_LANGS = { pl: 'pl-PL', uk: 'uk-UA', en: 'en-US' };
const CLEAR_ACTIVITY_RE = /\b(cokolwiek|obojetn\w*|dowoln\w*|wszystko|bez filtra|inna aktywnosc|anything|any activity)\b/i;
const AGE_MENTION_RE = /\b(?:mam\s+(\d{1,3})\s*lat\w*|(\d{1,3})\s*lat(?:a)?\b|i\s*(?:am|'m)\s+(\d{1,3})\b|(\d{1,3})\s*years?\s*old|meni\s+(\d{1,3})\s*rok\w*)/i;

/** Lokalnie zamienia wzmiankę o wieku (np. „mam 20 lat”) na kategorię wieku; liczby nie zapisujemy. */
export function extractAgeGroupFromText(text) {
  const match = AGE_MENTION_RE.exec(foldAscii(text));
  if (!match) return null;
  const raw = match.slice(1).find(Boolean);
  if (!raw) return null;
  const age = Number.parseInt(raw, 10);
  return ageGroupForAge(age);
}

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
    lat: typeof activity.lat === 'number' ? activity.lat : null,
    lon: typeof activity.lon === 'number' ? activity.lon : null,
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
      lat: typeof activity.lat === 'number' ? activity.lat : null,
      lon: typeof activity.lon === 'number' ? activity.lon : null,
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

function foldAscii(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0141\u0142]/g, 'l');
}

function isDistrictStart(start) {
  return isPoint(start)
    && start.kind === 'district'
    && typeof start.id === 'string'
    && typeof start.label === 'string';
}

/**
 * Dopasowuje punkt startu z `/api/parse` lub `mergeTextWithForm` (np. `{ label: 'Wrzeszcz', lat, lon }`)
 * do dzielnicy z listy, żeby profil zapisywał pełny obiekt `{ kind: 'district', id, label, lat, lon }`.
 */
export function resolveDistrictStart(start, districts = state.districts?.items ?? []) {
  if (isDistrictStart(start)) return start;
  if (!isPoint(start) || typeof start.label !== 'string') return null;
  const target = foldAscii(start.label).trim().toLowerCase();
  if (!target || !Array.isArray(districts)) return null;
  const match = districts.find((item) => (
    typeof item?.id === 'string'
    && typeof item?.name === 'string'
    && (foldAscii(item.name).trim().toLowerCase() === target || item.id.toLowerCase() === target)
  ));
  if (!match || !isPoint(match)) return null;
  return { kind: 'district', id: match.id, label: match.name, lat: match.lat, lon: match.lon };
}

function toMinutes(hhmm) {
  if (!isValidTime(hhmm)) return null;
  const [hours, minutes] = hhmm.split(':').map(Number);
  return hours * 60 + minutes;
}

/** Wylicza długość okna czasowego w minutach (tylko gdy okno nie jest całym dniem). */
export function computeDurationMinutes(from, to) {
  const start = toMinutes(from);
  const end = toMinutes(to);
  if (start === null || end === null || end <= start) return null;
  const diff = end - start;
  return diff >= 18 * 60 ? null : diff;
}

/**
 * Kluczowe preferencje śledzone podczas rozmowy z asystentem:
 * dzielnica, godzina, ile czasu chce poświęcić użytkownik, aktywność, budżet i potrzeby.
 */
export function extractPreferences(params = null, profile = EMPTY_PROFILE, previous = null) {
  const interests = Array.isArray(params?.interests) && params.interests.length > 0
    ? params.interests.filter((name) => INTERESTS.includes(name))
    : (Array.isArray(profile?.interests) ? profile.interests.filter((name) => INTERESTS.includes(name)) : []);
  const from = isValidTime(params?.from) ? params.from : (isValidTime(previous?.from) ? previous.from : null);
  const to = isValidTime(params?.to) ? params.to : (isValidTime(previous?.to) ? previous.to : null);
  const budget = typeof params?.budget === 'number'
    ? params.budget
    : (typeof profile?.budget === 'number'
      ? profile.budget
      : (typeof previous?.budget === 'number' ? previous.budget : null));
  const slow = params?.speedKmh === SLOW_SPEED_KMH || profile?.slow === true || previous?.slow === true;
  const stepFree = params?.stepFree === true || profile?.stepFree === true || previous?.stepFree === true;
  const indoorOnly = params?.indoorOnly === true || profile?.indoorOnly === true || previous?.indoorOnly === true;
  return {
    district: params?.start?.label ?? profile?.start?.label ?? previous?.district ?? null,
    from,
    to,
    durationMinutes: computeDurationMinutes(from, to),
    interests,
    budget,
    slow,
    stepFree,
    indoorOnly,
  };
}

/** Zwraca nazwy brakujących pól z 4 kluczowych preferencji rozmowy. */
export function missingPreferences(prefs) {
  const missing = [];
  if (!prefs?.district) missing.push('district');
  if (!prefs?.from) missing.push('hours');
  if (!prefs?.durationMinutes) missing.push('duration');
  if (!Array.isArray(prefs?.interests) || prefs.interests.length === 0) missing.push('activity');
  return missing;
}

function sameStart(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.kind === b.kind && a.id === b.id && a.label === b.label && a.lat === b.lat && a.lon === b.lon;
}

function sameList(a, b) {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

/**
 * Automatycznie aktualizuje profil użytkownika na podstawie wyłapanych w rozmowie informacji
 * (dzielnica `start`, aktywność `interests`, opcjonalnie budżet i potrzeby), zachowując
 * pozostałe ustawienia profilu i walidację `parseProfile`.
 */
export function syncProfileFromParams(
  params,
  currentProfile = EMPTY_PROFILE,
  persistProfile = saveProfile,
  { clearInterests = false, stated = null, districts = state.districts?.items ?? [] } = {},
) {
  const base = { ...EMPTY_PROFILE, ...(currentProfile ?? {}) };
  const next = { ...base };
  let changed = false;

  const districtStart = resolveDistrictStart(params?.start, districts);
  if (districtStart && !sameStart(base.start, districtStart)) {
    next.start = districtStart;
    changed = true;
  }

  const validInterests = Array.isArray(params?.interests)
    ? [...new Set(params.interests.filter((name) => INTERESTS.includes(name)))]
    : [];
  if (clearInterests && base.interests.length > 0) {
    next.interests = [];
    changed = true;
  } else if (validInterests.length > 0) {
    // Kumulujemy unikalne zainteresowania podane w kolejnych wypowiedziach (nie nadpisujemy wcześniejszych).
    const mergedInterests = [...new Set([...base.interests, ...validInterests])];
    if (!sameList(base.interests, mergedInterests)) {
      next.interests = mergedInterests;
      changed = true;
    }
  }

  // Wiek podaje się raz: ustawionej kategorii nie zmieniamy i nie zgłaszamy błędu.
  if (base.ageGroup === null && typeof params?.ageGroup === 'string' && AGE_GROUPS.includes(params.ageGroup)) {
    next.ageGroup = params.ageGroup;
    changed = true;
  }

  const budgetStated = !stated || stated.has('budget');
  if (budgetStated && params?.budget !== undefined) {
    if (params.budget === null && stated?.has('budget') && base.budget !== null) {
      next.budget = null;
      changed = true;
    } else if (BUDGETS.includes(params.budget) && base.budget !== params.budget) {
      next.budget = params.budget;
      changed = true;
    }
  }

  if (params?.speedKmh === SLOW_SPEED_KMH && !base.slow) {
    next.slow = true;
    changed = true;
  }
  if (params?.stepFree === true && !base.stepFree) {
    next.stepFree = true;
    changed = true;
  }
  if (params?.indoorOnly === true && !base.indoorOnly) {
    next.indoorOnly = true;
    changed = true;
  }

  if (changed && typeof persistProfile === 'function') {
    persistProfile(next);
  }
  return { profile: next, changed };
}

/**
 * Łączy wynik `/api/parse` dla pojedynczej wypowiedzi użytkownika z bieżącymi preferencjami
 * rozmowy i od razu zapisuje wyłapane pola profilu (`start`, `interests`, budżet, potrzeby).
 */
export function mergeParsedPreferences(
  parsed,
  {
    currentPrefs = null,
    currentProfile = EMPTY_PROFILE,
    text = '',
    persistProfile = saveProfile,
    districts = state.districts?.items ?? [],
  } = {},
) {
  const stated = new Set((parsed?.understood ?? []).map(({ field }) => field));
  const raw = parsed?.params ?? {};
  const wantsClearActivity = CLEAR_ACTIVITY_RE.test(foldAscii(text));
  const hasTime = stated.has('from') || stated.has('to')
    || (Array.isArray(parsed?.missing) && !parsed.missing.includes('time'));

  const patch = {};
  const districtStart = resolveDistrictStart(raw.start, districts);
  if (districtStart) patch.start = districtStart;
  if (Array.isArray(raw.interests) && raw.interests.length > 0) patch.interests = raw.interests;
  const detectedAgeGroup = extractAgeGroupFromText(text);
  if (detectedAgeGroup) patch.ageGroup = detectedAgeGroup;
  if (hasTime) {
    patch.from = isValidTime(raw.from) ? raw.from : null;
    patch.to = isValidTime(raw.to) ? raw.to : null;
  }
  if (stated.has('budget')) patch.budget = raw.budget ?? null;
  if (raw.speedKmh === SLOW_SPEED_KMH) patch.speedKmh = SLOW_SPEED_KMH;
  if (raw.stepFree === true) patch.stepFree = true;
  if (raw.indoorOnly === true) patch.indoorOnly = true;

  const { profile, changed: profileChanged } = syncProfileFromParams(
    patch,
    currentProfile,
    persistProfile,
    { clearInterests: wantsClearActivity, stated, districts },
  );

  const prev = currentPrefs ?? extractPreferences(null, currentProfile);
  const from = hasTime ? patch.from : prev.from;
  const to = hasTime ? patch.to : prev.to;
  const budget = stated.has('budget') ? (raw.budget ?? null) : (profile.budget ?? prev.budget ?? null);
  const preferences = {
    district: profile.start?.label ?? (typeof raw.start?.label === 'string' ? raw.start.label : null) ?? prev.district ?? null,
    from,
    to,
    durationMinutes: computeDurationMinutes(from, to),
    interests: wantsClearActivity ? [] : (profile.interests.length > 0 ? [...profile.interests] : []),
    budget,
    slow: profile.slow === true || prev.slow === true,
    stepFree: profile.stepFree === true || prev.stepFree === true,
    indoorOnly: profile.indoorOnly === true || prev.indoorOnly === true,
  };
  const changed = profileChanged || JSON.stringify(preferences) !== JSON.stringify(prev);
  return { preferences, profile, changed };
}

/** Formatuje aktualne preferencje rozmowy jako zwięzły kontekst dla agenta ElevenLabs. */
export function formatPreferencesContext(prefs, today = null) {
  const hours = prefs?.from ? (prefs.to ? `${prefs.from}-${prefs.to}` : `from ${prefs.from}`) : 'unknown';
  const duration = prefs?.durationMinutes ? `${prefs.durationMinutes} min` : 'unknown';
  const activity = prefs?.interests?.length ? prefs.interests.join(', ') : 'any/unknown';
  const budget = prefs?.budget === 0 ? 'free' : (typeof prefs?.budget === 'number' ? `up_to_${prefs.budget}_PLN` : null);
  const needs = [
    prefs?.slow && 'slow_pace',
    prefs?.stepFree && 'step_free',
    prefs?.indoorOnly && 'indoor_only',
  ].filter(Boolean);
  const parts = [
    ...(today ? [`today=${today}`] : []),
    `district=${prefs?.district ?? 'unknown'}`,
    `hours=${hours}`,
    `duration=${duration}`,
    `activity=${activity}`,
    ...(budget ? [`budget=${budget}`] : []),
    ...(needs.length > 0 ? [`needs=${needs.join(',')}`] : []),
  ];
  return `live_preferences(${parts.join('; ')})`;
}

/**
 * Narzędzia agenta. Każde zwraca tekst JSON (tego wymaga biblioteka) i nigdy nie rzuca:
 * błąd jest wynikiem, który agent może opisać.
 *
 * @param {{ actions?: Partial<typeof actions>, getState?: () => typeof state,
 *   confirmView?: ((proposal: { view: 'list' | 'map' | 'plan', id: string | null }) => void) | null,
 *   persistProfile?: ((profile: import('./profile.js').Profile) => boolean) | null,
 *   onPreferencesChange?: ((prefs: ReturnType<typeof extractPreferences>) => void) | null,
 *   onProfileUpdate?: (patch: Record<string, unknown>, finished: boolean) => void }} [deps]
 *   `confirmView`: zamiast przełączać widok, narzędzia zgłaszają propozycję, a ekran pyta użytkownika
 */
export function createClientTools({
  actions: act = actions,
  getState = () => state,
  confirmView = null,
  persistProfile = saveProfile,
  onPreferencesChange = null,
  onProfileUpdate,
} = {}) {
  /** Gdy ekran ma pytać o zgodę, narzędzie nie przełącza widoku, tylko zgłasza propozycję. */
  const propose = (proposal) => {
    try {
      confirmView(proposal);
    } catch {
      // Propozycja jest tylko podpowiedzią dla ekranu.
    }
    return JSON.stringify({ status: 'needs_confirmation', view: proposal.view });
  };
  const reply = (value) => JSON.stringify(value);
  /**
   * Przy pustym wyniku: najbliższy dzień z wydarzeniami przy tych samych filtrach. Agent podaje
   * tylko tę datę i te pozycje; `none` znaczy, że w sprawdzonym okresie nic nie ma.
   */
  const findNext = async (params) => {
    try {
      const next = await act.nextDate(params ? { params } : {});
      if (!next?.date) return { status: 'none', searchedTo: next?.searchedTo ?? null };
      return {
        status: 'found',
        date: next.date,
        total: next.total,
        items: next.items.slice(0, MAX_TOOL_ITEMS).map(summarizeActivity),
      };
    } catch {
      return { status: 'unavailable' };
    }
  };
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
        const wantsClearActivity = CLEAR_ACTIVITY_RE.test(foldAscii(question));
        if (wantsClearActivity) {
          syncProfileFromParams(null, getState().profile, persistProfile, { clearInterests: true });
        }
        const searchInput = confirmView ? { text: question, navigate: false } : { text: question };
        const found = await act.search(searchInput);
        const current = getState();
        const activeParams = found?.results?.params ?? found?.query?.params ?? current.pending?.params ?? null;
        const districts = current.districts?.items ?? state.districts?.items ?? [];
        const { profile: updatedProfile } = activeParams
          ? syncProfileFromParams(activeParams, current.profile, persistProfile, { districts })
          : { profile: current.profile };
        const preferences = extractPreferences(activeParams, updatedProfile);
        if (onPreferencesChange) {
          try {
            onPreferencesChange(preferences);
          } catch {
            // Powiadomienie kontekstowe nie przerywa wyszukiwania.
          }
        }
        if (!found?.results) {
          return reply({ status: current.view === 'where' || current.pending ? 'need_start' : 'cancelled' });
        }
        const { results, query } = found;
        if (results.status !== 'ready') return reply({ status: 'error', reason: 'SEARCH_FAILED' });
        const summarized = results.items.slice(0, MAX_TOOL_ITEMS).map(summarizeActivity);
        const dataMissing = results.isDataMissing === true;
        const noResults = results.total === 0 && !dataMissing;
        let weatherSummary = null;
        const weatherDate = results.params?.date ?? activeParams?.date ?? current.today ?? null;
        if (!dataMissing && typeof act.weather === 'function' && weatherDate) {
          try {
            const forecast = await act.weather({
              date: weatherDate,
              ...(results.params?.from && { from: results.params.from }),
              ...(results.params?.to && { to: results.params.to }),
            });
            weatherSummary = summarizeWeather(forecast);
          } catch {
            weatherSummary = null;
          }
        }
        const rainDetected = weatherSummary?.rainRisk === true;
        const indoorSummarized = rainDetected ? summarized.filter((item) => item.indoor === true) : summarized;
        const chosenItems = rainDetected ? indoorSummarized : summarized;
        return reply({
          status: 'ok',
          total: results.total,
          shown: chosenItems.length,
          topChoices: chosenItems.slice(0, TOP_CHOICES_COUNT),
          items: chosenItems,
          preferences,
          missingPreferences: missingPreferences(preferences),
          noResults,
          ...(noResults && { askToChange: ['hours', 'district', 'activity'] }),
          ...(weatherSummary && { weather: weatherSummary }),
          ...(rainDetected && {
            rainDetected: true,
            indoorOnlyRecommended: true,
            ...(indoorSummarized.length === 0 && { noIndoorMatches: true }),
          }),
          notUnderstood: query?.notUnderstood ?? [],
          dataMissing,
          ...(noResults && { next: await findNext(results.params) }),
        });
      } catch {
        return reply({ status: 'error', reason: 'SEARCH_FAILED' });
      }
    },

    /** Podświetla propozycję na mapie. Tylko pozycje, które są teraz na ekranie. */
    show_on_map(input) {
      const { id } = readObject(input);
      const items = getState().results?.items ?? [];
      const found = typeof id === 'string' ? items.find((item) => item.id === id) : null;
      if (!found) {
        return reply({ status: 'error', reason: 'UNKNOWN_ID' });
      }
      if (confirmView) return propose({ view: 'map', id, title: found.title ?? null });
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
      if (confirmView) return propose({ view, id: null, title: null });
      try {
        act.switchView(view);
        return reply({ status: 'ok' });
      } catch {
        return reply({ status: 'error', reason: 'FAILED' });
      }
    },

    /** Układa plan dnia z bieżących parametrów i wyników (albo wyłącznie z wybranych przez użytkownika pozycji). */
    async build_day_plan(input) {
      const { selected_event_ids: rawIds, selected_titles: rawTitles } = readObject(input);
      try {
        const current = getState();
        if (current.view === 'where') return reply({ status: 'need_start' });
        const params = current.results?.params ?? current.search?.params ?? null;
        if (!params) return reply({ status: 'error', reason: 'NO_SEARCH' });
        const items = current.results?.items ?? [];
        const selectedIds = [];
        const pushId = (id) => {
          if (typeof id === 'string' && id.trim() && !selectedIds.includes(id.trim())) selectedIds.push(id.trim());
        };
        if (Array.isArray(rawIds)) {
          for (const id of rawIds) pushId(id);
        }
        if (Array.isArray(rawTitles)) {
          for (const title of rawTitles) {
            if (typeof title !== 'string' || !title.trim()) continue;
            const needle = foldAscii(title).trim().toLowerCase();
            const match = items.find((item) => {
              const hay = foldAscii(item?.title ?? '').toLowerCase();
              return hay === needle || hay.includes(needle) || needle.includes(hay);
            });
            if (match?.id) pushId(match.id);
          }
        }
        const seq = ++planSeq;
        const searchId = current.search?.id ?? null;
        const buildOptions = {
          ...(confirmView && { navigate: false }),
          ...(selectedIds.length > 0 && { selectedIds }),
        };
        const plan = await (Object.keys(buildOptions).length > 0 ? act.buildPlan(buildOptions) : act.buildPlan());
        if (!plan || seq !== planSeq || (getState().search?.id ?? null) !== searchId) {
          return reply({ status: 'cancelled' });
        }
        const summary = summarizePlan(plan);
        const scheduledIds = new Set(summary.items.filter((item) => item.type === 'activity').map((item) => item.id));
        const missingFromPlanIds = selectedIds.filter((id) => !scheduledIds.has(id));
        const extra = selectedIds.length > 0 ? { requestedIds: selectedIds, missingFromPlanIds } : {};
        if (confirmView && summary.status === 'ok') {
          try {
            confirmView({ view: 'plan', id: null, title: null });
          } catch {
            // Propozycja jest tylko podpowiedzią dla ekranu.
          }
          return reply({ ...summary, ...extra, viewProposalShown: 'plan' });
        }
        return reply({ ...summary, ...extra });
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
        if (current.plan && typeof current.plan === 'object') {
          const hasActivePlan = Array.isArray(current.plan.data?.items)
            && current.plan.data.items.some((item) => item.type === 'activity');
          if (!hasActivePlan) return reply({ status: 'error', reason: 'NO_ACTIVE_PLAN' });
        }
        const params = current.plan?.data?.params ?? current.results?.params ?? current.search?.params ?? null;
        if (!params) return reply({ status: 'error', reason: 'NO_SEARCH' });
        const seq = ++planSeq;
        const searchId = current.search?.id ?? null;
        const payload = cleanItemId !== undefined ? { command: text, itemId: cleanItemId } : { command: text };
        const plan = await act.modifyPlan(confirmView ? { ...payload, navigate: false } : payload);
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

/** Tempo odsłaniania napisów agenta podczas mówienia (ok. 16 znaków na sekundę, jak mowa syntezatora). */
export const REVEAL_CHAR_MS = 60;
/** Lokalny bezpiecznik czasu pojedynczej sesji głosowej (3 minuty) — chroni kredyty przed wiszącą kartą. */
export const MAX_SESSION_MS = 180_000;
const INPUT_METER_MS = 70;

/**
 * Jedna rozmowa z asystentem. Stan zmienia się tylko przez `onChange`, który dostaje kopię.
 *
 * Napisy na bieżąco:
 * - `liveUser`: wstępna transkrypcja tego, co użytkownik właśnie mówi (`tentative_user_transcript`);
 *   po zakończeniu wypowiedzi trafia do `transcript` jako ostateczny tekst.
 * - `liveAgent`: odpowiedź agenta budowana z części strumienia, zanim przyjdzie całość.
 * - `agentReveal`: ile znaków ostatniej odpowiedzi agenta pokazać. Tekst odsłania się słowo po słowie
 *   w tempie mowy, a gdy agent skończy mówić, pokazuje się cały. `null` = cały tekst.
 *
 * @param {object} options
 * @param {(snapshot: { status: VoiceStatus, mode: 'speaking' | 'listening' | null,
 *   error: VoiceError | null, transcript: { role: 'user' | 'agent', text: string }[],
 *   liveUser: string, liveAgent: string, agentReveal: number | null }) => void} options.onChange
 * @param {string | (() => string)} [options.context] lokalny kontekst wysyłany przez sendContextualUpdate
 * @param {object} [deps] podmieniane w testach
 */
export function createVoiceAssistant({ onChange, context } = {}, deps = {}) {
  const {
    load = loadSdk,
    getToken = getAgentToken,
    tools: suppliedTools,
    language = getLanguage,
    media = () => globalThis.navigator?.mediaDevices,
    revealMs = REVEAL_CHAR_MS,
    maxDurationMs = MAX_SESSION_MS,
    timer = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) },
    profileMode = false,
    onProfileUpdate,
    canStart = () => (profileMode ? false : canUseElevenLabs(state.profile?.ageGroup)),
  } = deps;
  const tools = suppliedTools ?? createClientTools({ onProfileUpdate });

  let conversation = null;
  let attempt = 0;
  let liveAgentBuffer = '';
  let pendingText = '';
  let revealTimer = null;
  let sessionTimer = null;
  let meterTimer = null;
  let micMutedBeforePause = false;
  const snapshot = {
    status: 'idle',
    mode: null,
    error: null,
    transcript: [],
    liveUser: '',
    liveAgent: '',
    agentReveal: null,
    inputLevel: 0,
    micMuted: false,
    paused: false,
  };

  const emit = () => onChange({ ...snapshot, transcript: [...snapshot.transcript] });
  const set = (patch) => {
    Object.assign(snapshot, patch);
    emit();
  };

  const lastAgentText = () => {
    const last = snapshot.transcript.at(-1);
    return last?.role === 'agent' ? last.text : '';
  };

  function stopReveal() {
    if (revealTimer !== null) timer.clear(revealTimer);
    revealTimer = null;
  }

  /** Pokazuje całą ostatnią odpowiedź agenta. */
  function finishReveal({ silent = false } = {}) {
    stopReveal();
    if (snapshot.agentReveal === null) return;
    snapshot.agentReveal = null;
    if (!silent) emit();
  }

  /** Odsłania ostatnią odpowiedź agenta słowo po słowie. */
  function startReveal() {
    stopReveal();
    const text = lastAgentText();
    if (!text || !(revealMs > 0)) {
      snapshot.agentReveal = null;
      return;
    }
    const firstSpace = text.indexOf(' ');
    if (firstSpace === -1) {
      snapshot.agentReveal = null;
      return;
    }
    snapshot.agentReveal = firstSpace;
    const step = () => {
      const full = lastAgentText();
      const shown = snapshot.agentReveal;
      if (shown === null || !full) return;
      const nextSpace = full.indexOf(' ', shown + 1);
      const next = nextSpace === -1 ? full.length : nextSpace;
      if (next >= full.length) {
        finishReveal();
        return;
      }
      snapshot.agentReveal = next;
      emit();
      revealTimer = timer.set(step, Math.max(1, next - shown) * revealMs);
      revealTimer?.unref?.();
    };
    revealTimer = timer.set(step, Math.max(1, firstSpace) * revealMs);
    revealTimer?.unref?.();
  }

  const addMessage = (role, text) => {
    const clean = typeof text === 'string' ? text.trim() : '';
    if (!clean) return;
    finishReveal({ silent: true });
    snapshot.transcript = [...snapshot.transcript, { role, text: clean }].slice(-MAX_TRANSCRIPT);
    if (role === 'user') snapshot.liveUser = '';
    emit();
  };

  const setLive = (key, text) => {
    const clean = typeof text === 'string' ? text.trim() : '';
    if (clean === snapshot[key]) return;
    snapshot[key] = clean;
    emit();
  };

  const replaceLastAgent = (text) => {
    const clean = typeof text === 'string' ? text.trim() : '';
    if (!clean) return;
    const index = snapshot.transcript.findLastIndex(({ role }) => role === 'agent');
    if (index === -1 || snapshot.transcript[index].text === clean) return;
    snapshot.transcript = snapshot.transcript.map((item, i) => (i === index ? { role: 'agent', text: clean } : item));
    if (snapshot.agentReveal !== null) snapshot.agentReveal = Math.min(snapshot.agentReveal, clean.length);
    emit();
  };

  function stopSessionTimer() {
    if (sessionTimer !== null) timer.clear(sessionTimer);
    sessionTimer = null;
  }

  function stopMeter() {
    if (meterTimer !== null) timer.clear(meterTimer);
    meterTimer = null;
  }

  function setInputLevel(raw) {
    const clamped = typeof raw === 'number' && Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0;
    const rounded = Math.round(clamped * 20) / 20;
    if (Math.abs(rounded - snapshot.inputLevel) < 0.04 && (rounded !== 0 || snapshot.inputLevel === 0)) return;
    snapshot.inputLevel = rounded;
    emit();
  }

  function startMeter(session, current) {
    stopMeter();
    if (typeof session?.getInputVolume !== 'function') return;
    const poll = () => {
      if (current !== attempt || conversation !== session) return;
      try {
        const level = snapshot.mode === 'speaking' ? 0 : session.getInputVolume() * 2.5;
        setInputLevel(level);
      } catch {
        // Brak analizatora audio — zostajemy przy onVadScore.
      }
      meterTimer = timer.set(poll, INPUT_METER_MS);
      meterTimer?.unref?.();
    };
    meterTimer = timer.set(poll, INPUT_METER_MS);
    meterTimer?.unref?.();
  }

  function resetLive() {
    stopReveal();
    stopSessionTimer();
    stopMeter();
    liveAgentBuffer = '';
    pendingText = '';
    snapshot.liveUser = '';
    snapshot.liveAgent = '';
    snapshot.agentReveal = null;
    snapshot.inputLevel = 0;
    snapshot.micMuted = false;
    snapshot.paused = false;
    micMutedBeforePause = false;
  }

  function unlockAudio() {
    try {
      const AudioCtx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      ctx.resume?.().catch(() => {});
      const id = timer.set(() => ctx.close?.().catch(() => {}), 250);
      id?.unref?.();
    } catch {
      // Środowisko bez Web Audio (np. testy w Node).
    }
  }

  function setAudioMuted(session, muted) {
    try {
      session?.setVolume?.({ volume: muted ? 0 : 1 });
      if (typeof document === 'undefined') return;
      for (const el of document.querySelectorAll('audio')) {
        el.muted = muted;
        el.volume = muted ? 0 : 1;
        if (!muted) el.play?.().catch(() => {});
      }
    } catch {
      // Ignorujemy ograniczenia środowiska bez audio.
    }
  }

  function ensureAudioPlayback(session) {
    setAudioMuted(session, snapshot.paused);
  }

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
    async start({ muted = false, firstMessage = null } = {}) {
      if (conversation || snapshot.status === 'connecting') return;
      if (!canStart()) {
        pendingText = '';
        set({ status: 'error', mode: null, error: 'age' });
        return;
      }
      unlockAudio();
      const current = ++attempt;
      const queued = pendingText;
      resetLive();
      pendingText = queued;
      snapshot.micMuted = Boolean(muted);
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
        const overrideFirstMessage = typeof firstMessage === 'string' && firstMessage.trim()
          ? firstMessage.trim()
          : (profileMode ? translate(language(), 'setup.firstMessage') : null);
        const session = await sdk.Conversation.startSession({
          conversationToken,
          connectionType: 'webrtc',
          clientTools: tools,
          ...(overrideFirstMessage && { overrides: { agent: {
            firstMessage: overrideFirstMessage,
          } } }),
          libsampleratePath: LIBSAMPLERATE_URL,
          onConnect: () => {
            ensureAudioPlayback(conversation);
            set({ status: 'connected', mode: 'listening' });
          },
          onDisconnect: () => {
            conversation = null;
            resetLive();
            if (snapshot.status !== 'error') set({ status: 'idle', mode: null });
            else emit();
          },
          onError: () => {
            resetLive();
            set({ status: 'error', error: 'connection' });
          },
          onModeChange: ({ mode }) => {
            if (mode === 'speaking') {
              ensureAudioPlayback(conversation);
              snapshot.inputLevel = 0;
            }
            // Agent skończył mówić: pokazujemy całą odpowiedź, nawet jeśli mówił szybciej niż nasze tempo.
            if (snapshot.mode === 'speaking' && mode !== 'speaking') finishReveal({ silent: true });
            set({ mode });
          },
          onVadScore: ({ vadScore } = {}) => {
            try {
              if (snapshot.micMuted || snapshot.mode === 'speaking') return;
              if (typeof conversation?.getInputVolume === 'function') return;
              setInputLevel(vadScore);
            } catch {
              // Nie przerywamy obsługi zdarzeń SDK.
            }
          },
          onIncomingEvent: (event) => {
            try {
              if (event?.type === 'interruption') {
                stopReveal();
                liveAgentBuffer = '';
                snapshot.liveAgent = '';
                snapshot.agentReveal = null;
                set({ mode: 'listening' });
                return;
              }
              if (event?.type !== 'tentative_user_transcript') return;
              const userPartial = event.tentative_user_transcription_event?.user_transcript;
              if (typeof userPartial === 'string' && userPartial.trim() && snapshot.mode === 'speaking') {
                stopReveal();
                liveAgentBuffer = '';
                snapshot.liveAgent = '';
                snapshot.agentReveal = null;
                snapshot.mode = 'listening';
              }
              setLive('liveUser', userPartial);
            } catch {
              // Nie przerywamy obsługi zdarzeń SDK.
            }
          },
          onAgentChatResponsePart: (part) => {
            try {
              const chunk = typeof part?.text === 'string' ? part.text : '';
              if (part?.type === 'start') liveAgentBuffer = chunk;
              else if (part?.type === 'delta') liveAgentBuffer += chunk;
              else if (part?.type === 'stop' && chunk && !liveAgentBuffer) liveAgentBuffer = chunk;
              setLive('liveAgent', captionOf(liveAgentBuffer));
            } catch {
              // Nie przerywamy obsługi strumienia SDK.
            }
          },
          onDebug: (event) => {
            try {
              if (event?.type === 'audio_element_ready') {
                ensureAudioPlayback(conversation);
                return;
              }
              if (event?.type === 'tentative_agent_response' && typeof event.response === 'string') {
                liveAgentBuffer = event.response;
                setLive('liveAgent', captionOf(liveAgentBuffer));
              }
            } catch {
              // Nie przerywamy diagnostyki SDK.
            }
          },
          onAgentResponseCorrection: (event) => {
            try {
              const corrected = event?.corrected_agent_response;
              if (typeof corrected === 'string') replaceLastAgent(captionOf(corrected));
            } catch {
              // Nie przerywamy korekty odpowiedzi SDK.
            }
          },
          onMessage: ({ role, message }) => {
            if (role === 'user') {
              addMessage('user', message);
              return;
            }
            liveAgentBuffer = '';
            snapshot.liveAgent = '';
            const clean = typeof message === 'string' ? captionOf(message).trim() : '';
            if (!clean) {
              emit();
              return;
            }
            finishReveal({ silent: true });
            snapshot.transcript = [...snapshot.transcript, { role: 'agent', text: clean }].slice(-MAX_TRANSCRIPT);
            startReveal();
            emit();
          },
        });
        if (current !== attempt) {
          await session.endSession();
          return;
        }
        conversation = session;
        ensureAudioPlayback(session);
        if (snapshot.micMuted) {
          session.setMicMuted?.(true);
        } else {
          session.setMicMuted?.(false);
          startMeter(session, current);
        }
        if (maxDurationMs > 0) {
          stopSessionTimer();
          sessionTimer = timer.set(() => {
            if (current === attempt && conversation === session) {
              attempt += 1;
              conversation = null;
              resetLive();
              set({ status: 'idle', mode: null, error: null });
              session.endSession().catch(() => {});
            }
          }, maxDurationMs);
          sessionTimer?.unref?.();
        }
        if (snapshot.status === 'connecting') set({ status: 'connected', mode: 'listening' });
        // Kontekst dla agenta (nie tekst interfejsu): język ekranu; agent i tak rozpoznaje język rozmówcy.
        session.sendContextualUpdate?.(`ui_language: ${language()}`);
        const extraContext = typeof context === 'function' ? context() : context;
        if (typeof extraContext === 'string' && extraContext.trim()) {
          session.sendContextualUpdate?.(extraContext.trim());
        }
        if (pendingText) {
          const text = pendingText;
          pendingText = '';
          session.sendUserMessage(text);
          addMessage('user', text);
        }
      } catch (err) {
        if (current !== attempt) return;
        conversation = null;
        resetLive();
        set({ status: 'error', mode: null, error: err?.kind ?? 'connection' });
      }
    },

    /** Kończy rozmowę. Działa też w trakcie łączenia. */
    async stop() {
      attempt += 1;
      const session = conversation;
      conversation = null;
      resetLive();
      set({ status: 'idle', mode: null, error: null });
      await session?.endSession().catch(() => {});
    },

    /** Wiadomość wpisana zamiast powiedzianej (tylko w trakcie rozmowy). */
    sendText(text) {
      const clean = typeof text === 'string' ? text.trim().slice(0, MAX_TEXT) : '';
      if (!clean || !conversation) return false;
      if (snapshot.mode === 'speaking' || snapshot.liveAgent) {
        finishReveal({ silent: true });
        liveAgentBuffer = '';
        snapshot.liveAgent = '';
        snapshot.mode = 'listening';
      }
      conversation.sendUserMessage(clean);
      addMessage('user', clean);
      return true;
    },

    /** Wycisza lub odcisza mikrofon podczas aktywnej rozmowy (pisanie nie wymusza mówienia). */
    setMicMuted(muted) {
      const nextMuted = Boolean(muted);
      if (!conversation) return false;
      conversation.setMicMuted?.(nextMuted);
      if (nextMuted) {
        stopMeter();
        snapshot.inputLevel = 0;
      } else {
        startMeter(conversation, attempt);
      }
      if (snapshot.micMuted !== nextMuted || nextMuted) {
        snapshot.micMuted = nextMuted;
        emit();
      }
      return true;
    },

    /**
     * Wysyła wiadomość tekstową; jeśli rozmowa nie trwa, uruchamia ją.
     * `muted: true` (domyślnie, wiadomość wpisana): mikrofon zostaje wyciszony, czyli tryb pisania.
     * `muted: false` (wiadomość powiedziana, np. z dyktowania): mikrofon zostaje włączony, więc
     * rozmowa dalej toczy się głosem bez klikania „Wyślij”.
     * @param {string} text
     * @param {{ muted?: boolean }} [options]
     */
    async startWithText(text, { muted = true } = {}) {
      const clean = typeof text === 'string' ? text.trim().slice(0, MAX_TEXT) : '';
      if (!clean) return false;
      if (conversation) {
        this.setMicMuted(muted);
        return this.sendText(clean);
      }
      pendingText = clean;
      if (snapshot.status !== 'connecting') await this.start({ muted });
      return true;
    },

    /** Wstrzymuje i wycisza rozmowę (np. na czas przeglądania mapy) albo wznawia po powrocie do czatu. */
    setPaused(paused) {
      const nextPaused = Boolean(paused);
      if (!conversation || snapshot.paused === nextPaused) return false;
      snapshot.paused = nextPaused;
      if (nextPaused) {
        micMutedBeforePause = snapshot.micMuted;
        conversation.setMicMuted?.(true);
        stopMeter();
        snapshot.inputLevel = 0;
        snapshot.micMuted = true;
        setAudioMuted(conversation, true);
        conversation.sendContextualUpdate?.(
          'user_browsing_map: stay completely silent, do not speak or send silence prompts until user returns to chat',
        );
      } else {
        setAudioMuted(conversation, false);
        if (!micMutedBeforePause) {
          conversation.setMicMuted?.(false);
          startMeter(conversation, attempt);
          snapshot.micMuted = false;
        }
        conversation.sendContextualUpdate?.(
          'user_returned_to_chat: user is back from the map and ready to continue',
        );
      }
      emit();
      return true;
    },

    /** Kontekst dla agenta (np. decyzja użytkownika o przełączeniu widoku). Nie pojawia się w napisach. */
    sendContext(text) {
      const clean = typeof text === 'string' ? text.trim().slice(0, MAX_TEXT) : '';
      if (!clean || !conversation) return false;
      conversation.sendContextualUpdate?.(clean);
      return true;
    },

    get snapshot() {
      return { ...snapshot, transcript: [...snapshot.transcript] };
    },
  };
}

/** Pauza ciszy (ms), po której dyktowana wypowiedź zostaje automatycznie wysłana. */
export const DICTATION_SILENCE_MS = 1000;
const SPEECH_ACTIVE_LEVEL = 0.12;

/**
 * Lokalne dyktowanie głosem do pola tekstowego (przed zatwierdzeniem i wysłaniem wiadomości).
 * Nie wysyła niczego do ElevenLabs — tylko wpisuje na żywo słowa do chmurki użytkownika,
 * mierzy poziom głośności mikrofonu i automatycznie zatwierdza wypowiedź po 1 s pauzy ciszy.
 *
 * @param {object} options
 * @param {(state: { active: boolean, text: string, level: number, error: 'microphone' | 'dictation' | null, autoSubmitted?: boolean }) => void} options.onChange
 * @param {(text: string) => void} [options.onAutoSubmit]
 * @param {() => string} [options.language]
 * @param {number} [options.silenceMs] próg ciszy do automatycznego wysłania (domyślnie 1000 ms)
 * @param {object} [deps] podmieniane w testach
 */
export function createDictation(
  { onChange, onAutoSubmit, language = getLanguage, silenceMs = DICTATION_SILENCE_MS } = {},
  deps = {},
) {
  const {
    recognition = () => globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition,
    media = () => globalThis.navigator?.mediaDevices,
    audioContext = () => globalThis.AudioContext ?? globalThis.webkitAudioContext,
    timer = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) },
  } = deps;

  let active = false;
  let rec = null;
  let stream = null;
  let ctx = null;
  let meterId = null;
  let silenceTimer = null;
  let hasSpeech = false;
  let prefix = '';
  let text = '';
  let level = 0;

  const emit = (error = null, { autoSubmitted = false } = {}) => onChange({
    active,
    text,
    level,
    error,
    ...(autoSubmitted && { autoSubmitted: true }),
  });

  function clearSilenceTimer() {
    if (silenceTimer !== null) timer.clear(silenceTimer);
    silenceTimer = null;
  }

  function armSilenceTimer() {
    clearSilenceTimer();
    if (!active || !(silenceMs > 0) || !hasSpeech) return;
    silenceTimer = timer.set(() => {
      silenceTimer = null;
      if (!active) return;
      const finalText = text.trim();
      if (!finalText) return;
      finish(null, { autoSubmitted: true });
      onAutoSubmit?.(finalText);
    }, silenceMs);
    silenceTimer?.unref?.();
  }

  function cleanupAudio() {
    clearSilenceTimer();
    if (meterId !== null) timer.clear(meterId);
    meterId = null;
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      stream = null;
    }
    if (ctx) {
      ctx.close?.().catch(() => {});
      ctx = null;
    }
    level = 0;
  }

  async function startAudioMeter() {
    const devices = media();
    const AudioCtx = audioContext();
    if (!devices?.getUserMedia || !AudioCtx) return;
    try {
      const captured = await devices.getUserMedia({ audio: true });
      if (!active) {
        for (const track of captured.getTracks()) track.stop();
        return;
      }
      stream = captured;
      ctx = new AudioCtx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      const source = ctx.createMediaStreamSource(captured);
      source.connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const poll = () => {
        if (!active || !ctx) return;
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (let i = 0; i < samples.length; i += 1) {
          const centered = (samples[i] - 128) / 128;
          sum += centered * centered;
        }
        const rms = Math.sqrt(sum / samples.length);
        const nextLevel = Math.round(Math.min(1, rms * 4.5) * 20) / 20;
        if (hasSpeech && nextLevel >= SPEECH_ACTIVE_LEVEL) {
          armSilenceTimer();
        }
        if (Math.abs(nextLevel - level) >= 0.04 || (nextLevel === 0 && level !== 0)) {
          level = nextLevel;
          emit();
        }
        meterId = timer.set(poll, INPUT_METER_MS);
        meterId?.unref?.();
      };
      meterId = timer.set(poll, INPUT_METER_MS);
      meterId?.unref?.();
    } catch {
      // Sam analizator głośności jest opcjonalny; dyktowanie nadal działa.
    }
  }

  function finish(error = null, { autoSubmitted = false } = {}) {
    const wasActive = active;
    active = false;
    hasSpeech = false;
    const currentRec = rec;
    rec = null;
    cleanupAudio();
    if (currentRec) {
      try {
        currentRec.onresult = null;
        currentRec.onerror = null;
        currentRec.onend = null;
        currentRec.stop();
      } catch {
        // Rozpoznawanie mogło już się zakończyć.
      }
    }
    if (wasActive || error) emit(error, { autoSubmitted });
  }

  return {
    get active() {
      return active;
    },

    start(initialText = '') {
      if (active) return true;
      const Ctor = recognition();
      if (!Ctor) {
        emit('dictation');
        return false;
      }
      prefix = typeof initialText === 'string' ? initialText.trim() : '';
      text = prefix;
      active = true;
      hasSpeech = false;
      level = 0;

      const instance = new Ctor();
      rec = instance;
      instance.lang = SPEECH_LANGS[language()] ?? 'pl-PL';
      instance.continuous = true;
      instance.interimResults = true;

      instance.onresult = (event) => {
        if (!active || rec !== instance) return;
        const parts = [];
        const results = event?.results ?? [];
        for (let i = 0; i < results.length; i += 1) {
          const phrase = results[i]?.[0]?.transcript?.trim();
          if (phrase) parts.push(phrase);
        }
        const spoken = parts.join(' ').trim();
        text = [prefix, spoken].filter(Boolean).join(' ').slice(0, MAX_TEXT);
        if (spoken) {
          hasSpeech = true;
          armSilenceTimer();
        }
        emit();
      };

      instance.onerror = (event) => {
        if (rec !== instance) return;
        const code = event?.error;
        if (code === 'no-speech' || code === 'aborted') return;
        finish(code === 'not-allowed' || code === 'service-not-allowed' ? 'microphone' : 'dictation');
      };

      instance.onend = () => {
        if (rec !== instance) return;
        finish();
      };

      try {
        instance.start();
      } catch {
        finish('dictation');
        return false;
      }
      emit();
      startAudioMeter();
      return true;
    },

    stop() {
      finish();
    },
  };
}
