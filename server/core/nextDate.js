import { filterActivities } from './filter.js';
import { addDays } from './time.js';

/** Ile kolejnych dni sprawdzamy. Tyle samo co najdłuższy zakres w `/api/activities`. */
export const NEXT_DATE_DAYS = 31;

/**
 * Najbliższy dzień po wyszukiwanym zakresie, w którym są wydarzenia pasujące do tych samych
 * filtrów (godziny, budżet, odległość, zainteresowania, potrzeby). Liczą się tylko wydarzenia:
 * otwarte miejsca stałe nie są „terminem”. Czysta funkcja, `now` jest argumentem.
 *
 * @template {import('./normalize.js').Activity} T
 * @param {T[]} activities
 * @param {import('./params.js').Params} params
 * @param {{ now: Date, days?: number }} options
 * @returns {{ date: string | null, items: ReturnType<typeof filterActivities<T>>, total: number,
 *   searchedFrom: string, searchedTo: string }}
 */
export function findNextDate(activities, params, { now, days = NEXT_DATE_DAYS }) {
  const searchedFrom = addDays(params.dateTo ?? params.date, 1);
  const searchedTo = addDays(searchedFrom, days - 1);
  for (let day = searchedFrom; day <= searchedTo; day = addDays(day, 1)) {
    const items = filterActivities(activities, { ...params, date: day, dateTo: null }, { now })
      .filter(({ kind }) => kind === 'event');
    if (items.length > 0) return { date: day, items, total: items.length, searchedFrom, searchedTo };
  }
  return { date: null, items: [], total: 0, searchedFrom, searchedTo };
}
