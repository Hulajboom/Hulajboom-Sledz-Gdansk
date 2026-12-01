/** Profil użytkownika. Czyste funkcje, bez DOM-u i zapisu. */
import { isPoint } from './query.js';

export const SLOW_SPEED_KMH = 3;
export const BUDGETS = [0, 20, 50, 100];
export const INTERESTS = [
  'muzyka', 'teatr', 'film', 'wystawa', 'warsztaty', 'rekodzielo', 'sport_ruch', 'spotkania',
  'rodzina_dzieci', 'wyklad_nauka', 'impreza', 'miasto_spacer',
];
export const AGE_GROUPS = ['dzieci', 'młodzież', 'dorośli', 'seniorzy'];

/** Wiek służy wyłącznie do wyliczenia kategorii; nie zapisujemy liczby w profilu. */
export function ageGroupForAge(age) {
  if (!Number.isInteger(age) || age < 0 || age > 120) return null;
  if (age <= 12) return 'dzieci';
  if (age <= 17) return 'młodzież';
  if (age <= 59) return 'dorośli';
  return 'seniorzy';
}

/** Wiek pełnoletni pozwala uruchomić ElevenLabs; wiek liczbowy nie jest potrzebny. */
export function canUseElevenLabs(ageGroup) {
  return ageGroup === 'dorośli' || ageGroup === 'seniorzy';
}

/**
 * @typedef {object} Profile
 * @property {import('./query.js').Start | null} start dzielnica z listy
 * @property {number | null} budget `null` oznacza brak limitu
 * @property {string[]} interests
 * @property {boolean} slow wolniejsze tempo
 * @property {boolean} stepFree
 * @property {boolean} indoorOnly
 * @property {string | null} ageGroup
 * @property {string} preferredName
 * @property {boolean} simpleMode
 * @property {boolean} setupComplete
 * @property {string[]} otherInterests
 */

/** @type {Readonly<Profile>} */
export const EMPTY_PROFILE = Object.freeze({
  start: null, budget: null, interests: [], slow: false, stepFree: false, indoorOnly: false,
  ageGroup: null, preferredName: '', simpleMode: false, setupComplete: false, otherInterests: [],
});

function isDistrict(start) {
  return isPoint(start) && start.kind === 'district'
    && typeof start.id === 'string' && typeof start.label === 'string';
}

/** Odczytuje zapis. Niepoprawny pomija w całości. @param {string | null} json @returns {Profile} */
export function parseProfile(json) {
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    return EMPTY_PROFILE;
  }
  const {
    start, budget, interests, slow, stepFree, indoorOnly,
    ageGroup = null, preferredName = '', simpleMode = false, setupComplete = false, otherInterests = [],
  } = data ?? {};
  const isValid = (start === null || isDistrict(start))
    && (budget === null || BUDGETS.includes(budget))
    && Array.isArray(interests) && interests.every((name) => INTERESTS.includes(name))
    && [slow, stepFree, indoorOnly, simpleMode, setupComplete].every((value) => typeof value === 'boolean')
    && (ageGroup === null || AGE_GROUPS.includes(ageGroup))
    && Array.isArray(otherInterests) && otherInterests.every((value) => typeof value === 'string' && value.trim().length <= 80)
    && typeof preferredName === 'string' && preferredName.trim().length <= 60;
  const hasSetupFields = ['ageGroup', 'preferredName', 'simpleMode', 'setupComplete', 'otherInterests']
    .some((key) => Object.hasOwn(data ?? {}, key));
  return isValid ? {
    start, budget, interests, slow, stepFree, indoorOnly,
    ...(hasSetupFields && {
      ageGroup, preferredName: preferredName.trim(), simpleMode,
      setupComplete: setupComplete && ageGroup !== null,
      otherInterests: otherInterests.map((value) => value.trim()).filter(Boolean),
    }),
  } : EMPTY_PROFILE;
}

const AGE_AUDIENCE = {
  dzieci: ['dzieci', 'rodziny', 'rodzice', 'children', 'families', 'parents'],
  'młodzież': ['młodzież', 'youth', 'young people'],
  dorośli: ['dorośli', 'adults'],
  seniorzy: ['seniorzy', 'seniors', 'older adults'],
};

/** Wyróżnia wydarzenia, których źródło jawnie wskazuje grupę wieku; brak danych nie wyklucza. */
export function prioritizeForProfile(items, profile) {
  const normalize = (value) => String(value).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const preferred = new Set((AGE_AUDIENCE[profile.ageGroup] ?? []).map(normalize));
  if (!preferred.size) return items;
  return items.map((item, index) => ({
    item,
    index,
    matches: item.audience?.some((audience) => preferred.includes(normalize(audience))) ?? false,
  })).sort((a, b) => Number(b.matches) - Number(a.matches) || a.index - b.index).map(({ item }) => item);
}

/**
 * Uzupełnia tylko to, czego nie ma w pytaniu. Samo `null` nie wystarcza do sprawdzenia, bo
 * „bez limitu” to też podany budżet. Potrzeby dotyczą każdego wyszukiwania, bo pytanie może
 * je tylko dodać.
 *
 * @param {import('./query.js').Params} params
 * @param {Profile} profile
 * @param {Set<string>} [stated] pola podane w pytaniu albo ustawione przez skrót
 * @returns {{ params: import('./query.js').Params, profileUsed: boolean }}
 */
export function applyProfile(params, profile, stated = new Set()) {
  const patch = {
    ...(!params.start && profile.start && { start: profile.start }),
    ...(params.budget === null && !stated.has('budget') && profile.budget !== null && { budget: profile.budget }),
    ...(params.interests.length === 0 && !stated.has('interests') && profile.interests.length > 0 && { interests: profile.interests }),
    ...(profile.slow && params.speedKmh !== SLOW_SPEED_KMH && { speedKmh: SLOW_SPEED_KMH }),
    ...(profile.stepFree && !params.stepFree && { stepFree: true }),
    ...(profile.indoorOnly && !params.indoorOnly && { indoorOnly: true }),
  };
  return {
    params: { ...params, ...patch },
    profileUsed: Object.keys(patch).length > 0 || (profile.ageGroup ?? null) !== null,
  };
}
