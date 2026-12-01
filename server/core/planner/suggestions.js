import { addDays, minutesToTime, timeToMinutes, today } from '../time.js';
import { LONGER_WINDOW_MINUTES, OTHER_DAYS } from './constants.js';
import { createDay } from './day.js';

const LAST_MINUTE = timeToMinutes('23:59');
const MAX_KM = 100;

/**
 * Zmiany, po których plan na pewno nie będzie pusty. Każdą sprawdzamy osobno, na tych samych
 * danych i zasadach co plan. Wystarczy jeden kandydat, który mieści się w dniu, bo wtedy
 * planer zwraca co najmniej jeden punkt.
 *
 * W każdym rodzaju zwracamy najmniejszą zmianę, która działa. Nie proponujemy wyłączenia
 * `stepFree`, bo to potrzeba, a nie preferencja do poświęcenia.
 *
 * `params` to zmiany do nałożenia na `params` z odpowiedzi. Gdy pytanie dotyczyło zakresu dat,
 * mogą zawierać też `date`. `RESTORE_EXCLUDED` ma puste `params` i oznacza wyczyszczenie
 * `excludeIds`.
 *
 * @param {import('./day.js').PlanRequest} request
 * @param {import('../params.js').Params[]} days te same parametry dla każdego dnia zakresu
 * @returns {{ code: string, params: Partial<import('../params.js').Params> }[]}
 */
export function findSuggestions(request, days) {
  const [params] = days;
  const hasPlan = (dayParams, changes) => createDay(request, { ...dayParams, ...changes }).candidates.length > 0;

  /** Najmniejsza działająca zmiana z listy; najpierw dla dnia z odpowiedzi. */
  const firstWorking = (options) => {
    for (const changes of options) {
      const day = days.find((dayParams) => hasPlan(dayParams, changes));
      if (day) return day.date === params.date ? changes : { date: day.date, ...changes };
    }
    return null;
  };

  const suggestions = optionsFor(params, request.now).flatMap(([code, options]) => {
    const changes = firstWorking(options);
    return changes ? [{ code, params: changes }] : [];
  });
  if (request.excludeIds?.length > 0 && createDay({ ...request, excludeIds: [] }, params).candidates.length > 0) {
    suggestions.push({ code: 'RESTORE_EXCLUDED', params: {} });
  }
  return suggestions;
}

function optionsFor({ date, from, to, start, maxKm, budget, indoorOnly }, now) {
  const firstDay = date < today(now) ? today(now) : addDays(date, 1);
  return [
    ['INCREASE_MAX_KM', start && maxKm !== null ? [{ maxKm: Math.min(maxKm * 2, MAX_KM) }, { maxKm: null }] : []],
    ['REMOVE_BUDGET', budget !== null ? [{ budget: null }] : []],
    ['ALLOW_OUTDOOR', indoorOnly ? [{ indoorOnly: false }] : []],
    ['LONGER_WINDOW', longerWindows(from, to)],
    ['OTHER_DAY', Array.from({ length: OTHER_DAYS }, (_, index) => ({ date: addDays(firstDay, index) }))],
  ];
}

function longerWindows(from, to) {
  const later = minutesToTime(Math.min(timeToMinutes(to) + LONGER_WINDOW_MINUTES, LAST_MINUTE));
  const earlier = minutesToTime(Math.max(timeToMinutes(from) - LONGER_WINDOW_MINUTES, 0));
  return [{ to: later }, { to: '23:59' }, { from: earlier }, { from: '00:00', to: '23:59' }]
    .filter((changes) => Object.entries(changes).some(([name, value]) => value !== { from, to }[name]));
}
