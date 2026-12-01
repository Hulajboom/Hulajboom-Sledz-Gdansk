/** Profil użytkownika. Czyste funkcje, bez DOM-u i zapisu. */
import { isPoint } from './query.js';

export const SLOW_SPEED_KMH = 3;
export const BUDGETS = [0, 20, 50, 100];
export const INTERESTS = [
  'muzyka', 'teatr', 'film', 'wystawa', 'warsztaty', 'rekodzielo', 'sport_ruch', 'spotkania',
  'rodzina_dzieci', 'wyklad_nauka', 'impreza', 'miasto_spacer',
];

/**
 * @typedef {object} Profile
 * @property {import('./query.js').Start | null} start dzielnica z listy
 * @property {number | null} budget `null` oznacza brak limitu
 * @property {string[]} interests
 * @property {boolean} slow wolniejsze tempo
 * @property {boolean} stepFree
 * @property {boolean} indoorOnly
 */

/** @type {Readonly<Profile>} */
export const EMPTY_PROFILE = Object.freeze({
  start: null, budget: null, interests: [], slow: false, stepFree: false, indoorOnly: false,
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
  const { start, budget, interests, slow, stepFree, indoorOnly } = data ?? {};
  const isValid = (start === null || isDistrict(start))
    && (budget === null || BUDGETS.includes(budget))
    && Array.isArray(interests) && interests.every((name) => INTERESTS.includes(name))
    && [slow, stepFree, indoorOnly].every((value) => typeof value === 'boolean');
  return isValid ? { start, budget, interests, slow, stepFree, indoorOnly } : EMPTY_PROFILE;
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
  return { params: { ...params, ...patch }, profileUsed: Object.keys(patch).length > 0 };
}
