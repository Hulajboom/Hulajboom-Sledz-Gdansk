/** Profil użytkownika. Czyste funkcje, bez DOM-u i zapisu. */
import { isPoint } from './query.js';

export const SLOW_SPEED_KMH = 3;
export const BUDGETS = [0, 20, 50, 100];
/** Budżety do wyboru w profilu: co 10 zł do 100 zł. Zawiera wszystkie `BUDGETS`, więc stare zapisy są poprawne. */
export const PROFILE_BUDGETS = Array.from({ length: 11 }, (_, index) => index * 10);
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

/**
 * Wiek podaje się raz: gdy profil ma już kategorię wieku, nowy profil jej nie zmienia ani nie
 * czyści. Usunięcie całego profilu w Ustawieniach (`clearUserData`) nie przechodzi przez tę regułę.
 * @param {{ ageGroup?: string | null } | null | undefined} previous
 * @param {Profile} next
 * @returns {Profile}
 */
export function keepAgeGroup(previous, next) {
  const locked = previous?.ageGroup ?? null;
  return locked !== null && next.ageGroup !== locked ? { ...next, ageGroup: locked } : next;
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
 * @property {boolean} [inductionLoop] potrzebna pętla indukcyjna; wyszukiwanie jeszcze tego nie filtruje
 * @property {string | null} ageGroup
 * @property {string} preferredName
 * @property {boolean} simpleMode
 * @property {boolean} setupComplete
 * @property {string[]} otherInterests
 */

/** @type {Readonly<Profile>} */
export const EMPTY_PROFILE = Object.freeze({
  start: null, budget: null, interests: [], slow: false, stepFree: false, indoorOnly: false,
  inductionLoop: false, ageGroup: null, preferredName: '', simpleMode: false, setupComplete: false, otherInterests: [],
});

/** Potrzeby dodane później niż reszta profilu. */
const NEW_NEEDS = ['inductionLoop'];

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
  // Nowsze potrzeby. Starsze zapisy ich nie mają i zostają bez zmian.
  const extraNeeds = Object.fromEntries(NEW_NEEDS.filter((key) => Object.hasOwn(data ?? {}, key)).map((key) => [key, data[key]]));
  const isValid = (start === null || isDistrict(start))
    && (budget === null || PROFILE_BUDGETS.includes(budget))
    && Array.isArray(interests) && interests.every((name) => INTERESTS.includes(name))
    && [slow, stepFree, indoorOnly, simpleMode, setupComplete, ...Object.values(extraNeeds)]
      .every((value) => typeof value === 'boolean')
    && (ageGroup === null || AGE_GROUPS.includes(ageGroup))
    && Array.isArray(otherInterests) && otherInterests.every((value) => typeof value === 'string' && value.trim().length <= 80)
    && typeof preferredName === 'string' && preferredName.trim().length <= 60;
  const hasSetupFields = ['ageGroup', 'preferredName', 'simpleMode', 'setupComplete', 'otherInterests']
    .some((key) => Object.hasOwn(data ?? {}, key));
  return isValid ? {
    start, budget, interests, slow, stepFree, indoorOnly, ...extraNeeds,
    ...(hasSetupFields && {
      ageGroup, preferredName: preferredName.trim(), simpleMode,
      setupComplete: setupComplete && ageGroup !== null,
      otherInterests: otherInterests.map((value) => value.trim()).filter(Boolean),
    }),
  } : EMPTY_PROFILE;
}

/**
 * Znajomi dodani przez użytkownika. Zapisujemy tylko imię, kategorię wieku i zainteresowania.
 * @typedef {{ id: string, name: string, ageGroup: string | null, interests: string[] }} Friend
 * @typedef {{ friends: Friend[] }} Friends
 */

/** @type {Readonly<Friends>} */
export const EMPTY_FRIENDS = Object.freeze({ friends: [] });

/** Odczytuje zapis znajomych. Niepoprawny pomija w całości. @param {string | null} json @returns {Friends} */
export function parseFriends(json) {
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    return EMPTY_FRIENDS;
  }
  if (data === null || typeof data !== 'object') return EMPTY_FRIENDS;
  const { friends = [] } = data;
  const isFriend = (friend) => friend !== null && typeof friend === 'object'
    && typeof friend.id === 'string' && friend.id !== ''
    && typeof friend.name === 'string' && friend.name.trim() !== '' && friend.name.trim().length <= 60
    && (friend.ageGroup === null || AGE_GROUPS.includes(friend.ageGroup))
    && Array.isArray(friend.interests) && friend.interests.every((name) => INTERESTS.includes(name));
  if (!Array.isArray(friends) || !friends.every(isFriend)) return EMPTY_FRIENDS;
  return {
    friends: friends.map(({ id, name, ageGroup, interests }) => ({ id, name: name.trim(), ageGroup, interests })),
  };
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
    matches: item.audience?.some((audience) => preferred.has(normalize(audience))) ?? false,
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
