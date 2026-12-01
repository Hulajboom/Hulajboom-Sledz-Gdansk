import { MAX_ACTIVITIES, MAX_PLACES, MAX_UNKNOWN_COSTS } from './constants.js';

/**
 * Czy punkt można dodać do planu. To reguły niezależne od godzin:
 * - najwyżej 4 punkty, w tym najwyżej 2 miejsca stałe, każde innej kategorii;
 * - suma znanych cen mieści się w budżecie, a nieznana cena jest najwyżej jedna (także bez limitu
 *   budżetu). Budżet 0 sprawdza już `filterActivities`;
 * - nic się nie powtarza.
 *
 * @param {import('./day.js').Candidate[]} sequence dozwolony zestaw
 * @param {import('./day.js').Candidate} candidate
 * @param {Pick<import('./day.js').Day, 'budget'>} day
 */
export function canAdd(sequence, candidate, { budget }) {
  if (sequence.length >= MAX_ACTIVITIES || sequence.some((other) => isSameThing(other, candidate))) return false;

  if (candidate.cost === null) {
    if (sequence.filter(({ cost }) => cost === null).length >= MAX_UNKNOWN_COSTS) return false;
  } else if (budget !== null) {
    if (sequence.reduce((sum, { cost }) => sum + (cost ?? 0), candidate.cost) > budget) return false;
  }

  if (candidate.activity.kind !== 'place') return true;
  const places = sequence.filter(({ activity }) => activity.kind === 'place');
  return places.length < MAX_PLACES
    && places.every(({ activity }) => activity.category !== candidate.activity.category);
}

/** Czy cały zestaw spełnia reguły z `canAdd`. */
export function isAllowed(sequence, day) {
  return sequence.every((candidate, index) => canAdd(sequence.slice(0, index), candidate, day));
}

/**
 * Ten sam rekord, ten sam tytuł w tym samym miejscu albo dwa wpisy o miejscu stałym pod tymi
 * samymi współrzędnymi. Dwa nieznane miejsca nie są tym samym miejscem.
 */
export function isSameThing(a, b) {
  if (a.activity.id === b.activity.id) return true;
  const samePoint = a.pointKey === b.pointKey;
  if (samePoint && a.activity.kind === 'place' && b.activity.kind === 'place') return true;
  return a.titleKey === b.titleKey && (samePoint || (a.venueKey !== '' && a.venueKey === b.venueKey));
}
