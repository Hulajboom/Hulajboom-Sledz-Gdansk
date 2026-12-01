import { addDays, localToMs, today } from '../time.js';
import { NOW_STEP } from './constants.js';

/**
 * Okno jednego dnia w milisekundach. Reguły są takie same jak w `filter.js`: 23:59 oznacza
 * koniec dnia, a dziś okno zaczyna się najwcześniej teraz (tutaj w górę do 5 minut, żeby
 * godziny były czytelne).
 *
 * @param {Pick<import('../params.js').Params, 'date' | 'from' | 'to'>} params
 * @param {Date} now
 * @returns {{ start: number, end: number } | null} `null`, gdy okno już minęło
 */
export function planWindow({ date, from, to }, now) {
  const currentDate = today(now);
  if (date < currentDate) return null;

  const requestedStart = localToMs(date, from, { gap: 'forward' });
  const earliest = Math.ceil(now.getTime() / NOW_STEP) * NOW_STEP;
  const start = date === currentDate ? Math.max(requestedStart, earliest) : requestedStart;
  const end = to === '23:59'
    ? localToMs(addDays(date, 1), '00:00', { gap: 'forward' })
    : localToMs(date, to, { gap: 'forward', fold: 'later' });
  return start < end ? { start, end } : null;
}
