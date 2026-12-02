import { createDay } from './planner/day.js';
import { summarize } from './planner/present.js';
import { arrange } from './planner/schedule.js';
import { findBestPlan } from './planner/search.js';
import { findSuggestions } from './planner/suggestions.js';
import { addDays, today } from './time.js';

/**
 * Kody ostrzeżeń planu i ich `data`. Zdania układa frontend.
 * Plan B ma własne ostrzeżenia, ale tylko te oznaczone [B].
 */
export const WARNING_CODES = /** @type {const} */ ({
  /** Brak punktu startu: plan zaczyna się przy pierwszym punkcie, a `maxKm` nie działa. `{ maxKmIgnored: boolean }` */
  NO_START: 'NO_START',
  /** Wybrany dzień z zakresu. `{ date, rangeFrom, rangeTo }` */
  DAY_CHOSEN: 'DAY_CHOSEN',
  /** [B] Wybrane zainteresowania bez żadnego punktu. `{ interests: Category[] }` */
  NO_INTEREST_MATCH: 'NO_INTEREST_MATCH',
  /** [B] Punkty spoza wybranych zainteresowań, które uzupełniają plan. `{ ids }` */
  OTHER_INTERESTS_ADDED: 'OTHER_INTERESTS_ADDED',
  /** [B] Punkt z nieznaną ceną, niewliczony do sumy. `{ ids }` */
  UNKNOWN_PRICE: 'UNKNOWN_PRICE',
  /** [B] Punkty bez potwierdzonego wejścia bez schodów. `{ ids }` */
  STEP_FREE_UNCONFIRMED: 'STEP_FREE_UNCONFIRMED',
  /** Nie wiadomo, czy będzie padać, więc nie ma planu B. `{ reason: string | null }` (kod z pogody) */
  WEATHER_UNKNOWN: 'WEATHER_UNKNOWN',
  /** Może padać, ale wszystkie punkty planu są pod dachem, więc plan B nie jest potrzebny. `{}` */
  ALREADY_INDOOR: 'ALREADY_INDOOR',
  /** Może padać, ale żaden punkt pod dachem się nie mieści. `{}` */
  NO_INDOOR_ALTERNATIVE: 'NO_INDOOR_ALTERNATIVE',
  /** [B] Może padać, a dojazdy i dojścia nadal są na zewnątrz. `{ count }` */
  OUTDOOR_TRAVEL: 'OUTDOOR_TRAVEL',
  /** Nic nie pasuje. `{ suggestions: [{ code, params }] }`, patrz `planner/suggestions.js` */
  EMPTY_PLAN: 'EMPTY_PLAN',
});

/**
 * @typedef {{ code: string, data: object }} Message
 *
 * @typedef {object} PlanPart
 * @property {import('./planner/present.js').PlanItem[]} items
 * @property {number} totalKnownCost suma znanych cen w złotych
 * @property {number} unknownCostCount
 * @property {Message[]} warnings
 *
 * @typedef {PlanPart & {
 *   weather: import('./weather.js').Weather | null,
 *   params: import('./params.js').Params,
 *   planB: PlanPart | null,
 * }} Plan
 *
 * @typedef {import('./weather.js').Weather | null
 *   | ((params: import('./params.js').Params) => import('./weather.js').Weather | null)} WeatherInput
 *   pogoda albo czysta funkcja, która zwraca ją dla wybranego dnia i okna
 */

/**
 * Układa plan dnia. Czysta funkcja: bez sieci, plików, zegara i losowości, nie zmienia wejścia.
 * Te same dane dają ten sam plan niezależnie od ich kolejności.
 *
 * Filtry są wspólne z `/api/activities` (`filterActivities`). Reguły czasu opisują
 * `planner/day.js` i `planner/schedule.js`, zestawu punktów `planner/rules.js`, a oceny
 * `planner/score.js`.
 *
 * **Zakres dat:** najpierw, bez pogody, wybieramy dzień z najlepiej ocenionym planem (przy
 * remisie wcześniejszy). Dopiero potem sprawdzamy pogodę tego jednego dnia i układamy jego plan.
 * Deszcz nie zmienia więc wybranego dnia. Jeśli nic nie pasuje, zwracamy pusty plan pierwszego
 * dnia, który jeszcze nie minął.
 *
 * **Deszcz** (`rainRisk: true`): plan główny woli punkty pod dachem, ale innych nie wyklucza.
 * Plan B ma tylko `indoor: true` i w miarę możliwości zachowuje punkty planu głównego. Nie
 * powstaje, gdy plan główny jest pusty albo w całości pod dachem, bo niczego by nie zmieniał.
 * To nie jest obietnica, że użytkownik nie zmoknie: dojścia są na zewnątrz (`OUTDOOR_TRAVEL`).
 *
 * @param {import('./planner/day.js').PlanRequest & {
 *   params: import('./params.js').Params,
 *   weather?: WeatherInput,
 * }} input `params` po `validateParams`
 * @returns {Plan}
 */
export function buildPlan({ activities, params, now, weather = null, excludeIds = [], selectedIds = [] }) {
  const request = { activities, now, excludeIds, selectedIds };
  const choice = chooseDay(request, params);
  const dayWeather = weatherFor(weather, choice.params);
  const day = createDay(request, choice.params, { rain: dayWeather?.rainRisk === true });
  const plan = findBestPlan(day)?.plan;
  return completePlan({
    request, day, choice, weather: dayWeather, plan: plan ? arrangePlan(plan, day) : null,
  });
}

/**
 * Wybiera dzień z zakresu dat bez użycia pogody.
 *
 * @param {import('./planner/day.js').PlanRequest} request
 * @param {import('./params.js').Params} params
 * @param {{ keepIds?: string[] }} [options]
 * @returns {{ params: import('./params.js').Params, days: import('./params.js').Params[], warnings: Message[] }}
 *   `params`: wybrany dzień, `days`: wszystkie dni, które wchodziły w grę (pierwszy to ten
 *   zwracany, gdy żaden nie ma planu)
 */
export function chooseDay(request, params, { keepIds = [] } = {}) {
  const { date, dateTo } = params;
  const days = listDays(params, request.now).map((day) => ({ ...params, date: day, dateTo: null }));
  if (dateTo === null || dateTo === date) return { params: days[0], days, warnings: [] };

  let best = null;
  for (const dayParams of days) {
    const score = findBestPlan(createDay(request, dayParams, { keepIds }))?.score;
    if (score !== undefined && (!best || score > best.score)) best = { params: dayParams, score };
  }
  if (!best) return { params: days[0], days, warnings: [] };
  const data = { date: best.params.date, rangeFrom: date, rangeTo: dateTo };
  return { params: best.params, days, warnings: [{ code: WARNING_CODES.DAY_CHOSEN, data }] };
}

/** Dni od dziś. Gdy minął cały zakres, zostaje jego pierwszy dzień. */
function listDays({ date, dateTo }, now) {
  const days = [];
  const last = dateTo ?? date;
  const currentDate = today(now);
  for (let day = date < currentDate ? currentDate : date; day <= last; day = addDays(day, 1)) days.push(day);
  return days.length > 0 ? days : [date];
}

/** @param {WeatherInput} weather */
export function weatherFor(weather, params) {
  return (typeof weather === 'function' ? weather(params) : weather) ?? null;
}

/** Ustala ostateczne godziny bez zmiany kolejności punktów. */
export function arrangePlan(plan, day) {
  return arrange(plan.steps.map(({ candidate }) => candidate), day);
}

/**
 * Dodaje do ułożonego planu ostrzeżenia, pogodę i plan B.
 *
 * @param {object} input
 * @param {import('./planner/day.js').PlanRequest} input.request
 * @param {import('./planner/day.js').Day} input.day
 * @param {ReturnType<typeof chooseDay>} input.choice
 * @param {import('./weather.js').Weather | null} input.weather
 * @param {import('./planner/schedule.js').Schedule | null} input.plan
 * @returns {Plan}
 */
export function completePlan({ request, day, choice, weather, plan }) {
  const { params } = day;
  const main = summarize(plan, day);
  const warnings = [...choice.warnings];
  if (!params.start) {
    warnings.push({ code: WARNING_CODES.NO_START, data: { maxKmIgnored: params.maxKm !== null } });
  }
  warnings.push(...main.warnings);

  const rainRisk = weather?.rainRisk ?? null;
  if (rainRisk === null) {
    warnings.push({ code: WARNING_CODES.WEATHER_UNKNOWN, data: { reason: weather?.message?.code ?? null } });
  }
  let planB = null;
  if (rainRisk && plan) {
    if (plan.steps.every(({ candidate }) => candidate.activity.indoor === true)) {
      warnings.push({ code: WARNING_CODES.ALREADY_INDOOR, data: {} });
    } else {
      planB = buildIndoorPlan(request, params, plan);
      if (!planB) warnings.push({ code: WARNING_CODES.NO_INDOOR_ALTERNATIVE, data: {} });
    }
    warnings.push(...travelWarnings(main.items));
  }
  if (!plan) {
    const days = choice.days.map((dayParams) => ({ ...params, date: dayParams.date }));
    // Pierwszy musi być dzień z odpowiedzi, bo na niego nakłada się proponowane zmiany.
    const ordered = [params, ...days.filter(({ date }) => date !== params.date)];
    warnings.push({ code: WARNING_CODES.EMPTY_PLAN, data: { suggestions: findSuggestions(request, ordered) } });
  }
  return { ...main, warnings, weather, params, planB };
}

/** @returns {PlanPart | null} */
function buildIndoorPlan(request, params, mainPlan) {
  const keepIds = mainPlan.steps.map(({ candidate }) => candidate.activity.id);
  const day = createDay(request, { ...params, indoorOnly: true }, { rain: true, keepIds });
  const plan = findBestPlan(day)?.plan;
  if (!plan) return null;
  const part = summarize(arrangePlan(plan, day), day);
  return { ...part, warnings: [...part.warnings, ...travelWarnings(part.items)] };
}

function travelWarnings(items) {
  const count = items.filter(({ type }) => type === 'travel').length;
  return count > 0 ? [{ code: WARNING_CODES.OUTDOOR_TRAVEL, data: { count } }] : [];
}
