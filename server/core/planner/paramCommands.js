import { haversineKm } from '../geo.js';
import { minutesToTime, timeToMinutes, toLocal } from '../time.js';
import {
  CHEAPER_FACTOR, CLOSER_FACTOR, DEFAULT_MAX_KM, EVENING_START, MIN_MAX_KM, MIN_WINDOW_MINUTES,
  WINDOW_STEP_MINUTES,
} from './constants.js';
import { planWindow } from './window.js';

const DAY_MINUTES = 24 * 60;
const MAX_KM = 100;

/**
 * Polecenia, które zmieniają parametry, w kolejności stosowania. „Bez wieczoru” jest ostatnie,
 * więc „dłużej, ale bez wieczoru” skończy się najpóźniej o 18:00.
 * Każda funkcja zwraca zmiany parametrów albo powód, dla którego nic nie zmieniła.
 *
 * @type {Record<string, (input: {
 *   params: import('../params.js').Params,
 *   plan: import('./schedule.js').Schedule | null,
 *   now: Date,
 * }) => { changes: Partial<import('../params.js').Params> } | { reason: import('../planner.js').Message }>}
 */
export const PARAM_COMMANDS = {
  /**
   * Nowy budżet to 70% znanego kosztu planu, w dół do pełnych złotych, więc zawsze jest od niego
   * niższy. Gdy znany koszt to 0, ale jedna cena jest nieznana, budżet 0 zostawia tylko
   * darmowe punkty.
   */
  cheaper({ plan }) {
    const costs = plan?.steps.map(({ candidate }) => candidate.cost) ?? [];
    if (costs.every((cost) => cost === 0)) return because('ALREADY_FREE');
    const known = costs.reduce((sum, cost) => sum + (cost ?? 0), 0);
    return { changes: { budget: Math.floor((known * CHEAPER_FACTOR) / 100) } };
  },

  /** `maxKm` × 0,6, w zaokrągleniu do 0,01 km, najmniej 0,5 km. Bez `maxKm` podstawą jest najdalszy punkt planu. */
  closer({ params: { start, maxKm }, plan }) {
    if (!start) return because('NEEDS_START');
    if (maxKm !== null && maxKm <= MIN_MAX_KM) return because('LIMIT_REACHED', { field: 'maxKm', value: maxKm });
    const distances = plan?.steps.map(({ candidate }) => haversineKm(start, candidate.activity)) ?? [];
    const base = maxKm ?? (distances.length > 0 ? Math.max(...distances) : DEFAULT_MAX_KM);
    const next = Math.round(base * CLOSER_FACTOR * 100) / 100;
    return { changes: { maxKm: Math.min(Math.max(next, MIN_MAX_KM), MAX_KM) } };
  },

  indoor({ params: { indoorOnly } }) {
    return indoorOnly
      ? because('ALREADY_SET', { field: 'indoorOnly', value: true })
      : { changes: { indoorOnly: true } };
  },

  /** Koniec okna o godzinę później, najdalej do końca dnia. */
  longer({ params: { to } }) {
    const end = endMinutes(to);
    return end === DAY_MINUTES
      ? because('LIMIT_REACHED', { field: 'to', value: to })
      : { changes: { to: formatEnd(end + WINDOW_STEP_MINUTES) } };
  },

  /** Koniec okna o godzinę wcześniej, jeśli zostanie jeszcze co najmniej godzina. */
  shorter({ params, now }) {
    const end = endMinutes(params.to) - WINDOW_STEP_MINUTES;
    return end - startMinutes(params, now) < MIN_WINDOW_MINUTES
      ? because('LIMIT_REACHED', { field: 'to', value: params.to })
      : { changes: { to: formatEnd(end) } };
  },

  /** Koniec okna najpóźniej o 18:00. Okno, które zaczyna się później, zostaje bez zmian. */
  noEvening({ params, now }) {
    const start = startMinutes(params, now);
    if (start >= timeToMinutes(EVENING_START)) {
      return because('WINDOW_IN_EVENING', { from: minutesToTime(Math.min(start, DAY_MINUTES - 1)) });
    }
    return params.to <= EVENING_START
      ? because('ALREADY_SET', { field: 'to', value: params.to })
      : { changes: { to: EVENING_START } };
  },
};

function because(code, data = {}) {
  return { reason: { code, data } };
}

/** 23:59 oznacza koniec dnia. */
function endMinutes(to) {
  return to === '23:59' ? DAY_MINUTES : timeToMinutes(to);
}

function formatEnd(minutes) {
  return minutes >= DAY_MINUTES ? '23:59' : minutesToTime(minutes);
}

/** Początek okna, dziś najwcześniej teraz. Gdy okno minęło, jest to jego koniec. */
function startMinutes(params, now) {
  const window = planWindow(params, now);
  return window ? timeToMinutes(toLocal(window.start).time) : endMinutes(params.to);
}
