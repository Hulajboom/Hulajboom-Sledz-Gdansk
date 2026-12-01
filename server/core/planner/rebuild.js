import { MAX_ACTIVITIES } from './constants.js';
import { isAllowed } from './rules.js';
import { arrange, schedule } from './schedule.js';
import { compareRated, ratePlan } from './score.js';

/**
 * Układa podane punkty w tej samej kolejności. Jeśli wszystkie się już nie mieszczą (np. minęła
 * godzina albo zmieniły się dane), zostawia jak najwięcej, a przy równej liczbie najlepszy zestaw.
 *
 * @param {import('./day.js').Candidate[]} sequence
 * @param {import('./day.js').Day} day
 * @returns {import('./schedule.js').Schedule | null}
 */
export function arrangeMost(sequence, day) {
  for (let size = Math.min(sequence.length, MAX_ACTIVITIES); size > 0; size -= 1) {
    const [best] = subsets(sequence, size)
      .filter((subset) => isAllowed(subset, day))
      .map((subset) => schedule(subset, day))
      .filter(Boolean)
      .map((plan) => ratePlan(plan, day))
      .sort(compareRated);
    if (best) return arrange(best.plan.steps.map(({ candidate }) => candidate), day);
  }
  return null;
}

/** Podzbiory danej wielkości z zachowaniem kolejności. */
function subsets(items, size) {
  if (size === 0) return [[]];
  return items.flatMap((item, index) => (
    subsets(items.slice(index + 1), size - 1).map((rest) => [item, ...rest])
  ));
}

/**
 * Kandydaci o podanych id w tej samej kolejności, bez powtórzeń. Pomija nieznane id i pozycje,
 * których nie można już zaplanować. Korzysta tylko z naszych danych.
 *
 * @param {string[]} ids
 * @param {import('./day.js').Day} day
 */
export function pickCandidates(ids, day) {
  const byId = new Map(day.candidates.map((candidate) => [candidate.activity.id, candidate]));
  return [...new Set(ids)].map((id) => byId.get(id)).filter(Boolean);
}
