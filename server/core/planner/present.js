import { activityCost } from '../filter.js';
import { transitUrl } from '../geo.js';
import { MINUTE_MS, msToIso } from '../time.js';
import { MEAL } from './constants.js';

/**
 * @typedef {object} ActivityItem
 * @property {'activity'} type
 * @property {string} id
 * @property {string} start ISO 8601
 * @property {string} end ISO 8601
 * @property {boolean} endEstimated czy `end` to szacunek, bo źródło nie podaje końca wydarzenia
 * @property {boolean} flexible `true`: `start` i `end` to nasza propozycja wizyty w godzinach
 *   otwarcia, a nie termin ze źródła. `false`: wydarzenie zaczyna się o `start`
 * @property {import('../normalize.js').Activity} activity rekord ze źródła, bez zmian
 * @property {number | null} cost w złotych; `null` = cena nieznana
 *
 * @typedef {{ label: string | null, lat: number, lon: number }} Place
 *
 * @typedef {object} TravelItem
 * @property {'travel'} type
 * @property {string} start
 * @property {string} end
 * @property {'walk' | 'transit'} mode
 * @property {number} minutes szacunek
 * @property {true} estimated
 * @property {number} distanceKm w linii prostej
 * @property {Place} from nazwa startu od użytkownika albo miejsce, adres lub tytuł aktywności
 * @property {Place} to
 * @property {string | null} transitUrl tylko dla `transit`
 *
 * @typedef {{ type: 'break', start: string, end: string, kind: 'meal' | 'buffer' }} BreakItem
 * @typedef {ActivityItem | TravelItem | BreakItem} PlanItem
 */

/**
 * Oś czasu bez luk: każda minuta między pierwszym a ostatnim elementem to aktywność, dojazd,
 * posiłek albo wolny czas (`buffer`). Krótkich resztek nie ukrywamy ani nie doliczamy do
 * dojazdu, więc `buffer` może mieć nawet kilka minut (np. 5 przed pierwszym wydarzeniem).
 *
 * @param {import('./schedule.js').Schedule | null} plan
 * @param {import('./day.js').Day} day
 * @returns {PlanItem[]}
 */
export function toItems(plan, { params }) {
  if (!plan) return [];
  const items = [];
  let time = plan.start;
  const add = (start, end, item) => {
    if (start > time) items.push({ type: 'break', ...range(time, start), kind: 'buffer' });
    if (item) items.push({ type: item.type, ...range(start, end), ...item });
    time = end;
  };

  plan.steps.forEach((step, index) => {
    const origin = index === 0 ? params.start : placeOf(plan.steps[index - 1].candidate.activity);
    const blocks = step.meals.map((start) => ({ start, end: start + MEAL, item: { type: 'break', kind: 'meal' } }));
    if (step.leg.ms > 0) {
      blocks.push({ start: step.departAt, end: step.departAt + step.leg.ms, item: travelItem(step, origin) });
    }
    for (const { start, end, item } of blocks.sort((a, b) => a.start - b.start)) add(start, end, item);
    add(step.start, step.end, activityItem(step));
  });
  return items;
}

function range(start, end) {
  return { start: msToIso(start), end: msToIso(end) };
}

function activityItem({ candidate: { activity, fixed } }) {
  return {
    type: 'activity',
    id: activity.id,
    endEstimated: fixed?.estimated ?? false,
    flexible: fixed === null,
    activity,
    cost: activityCost(activity),
  };
}

function travelItem({ candidate, leg }, from) {
  const to = placeOf(candidate.activity);
  return {
    type: 'travel',
    mode: leg.mode,
    minutes: leg.ms / MINUTE_MS,
    estimated: true,
    distanceKm: leg.distanceKm,
    from: { label: from.label ?? null, lat: from.lat, lon: from.lon },
    to,
    transitUrl: leg.mode === 'transit' ? transitUrl(from, to) : null,
  };
}

function placeOf({ venueName, address, title, lat, lon }) {
  return { label: venueName ?? address ?? title, lat, lon };
}

/**
 * Elementy planu, koszty i ostrzeżenia dotyczące samych punktów.
 *
 * @param {import('./schedule.js').Schedule | null} plan
 * @param {import('./day.js').Day} day
 */
export function summarize(plan, day) {
  const candidates = plan?.steps.map(({ candidate }) => candidate) ?? [];
  const known = candidates.reduce((sum, { cost }) => sum + (cost ?? 0), 0);
  return {
    items: toItems(plan, day),
    totalKnownCost: known / 100,
    unknownCostCount: candidates.filter(({ cost }) => cost === null).length,
    warnings: contentWarnings(candidates, day.params),
  };
}

function contentWarnings(candidates, { interests, stepFree }) {
  const warnings = [];
  const ids = (matches) => candidates.filter(matches).map(({ activity }) => activity.id);
  const warn = (code, list) => {
    if (list.length > 0) warnings.push({ code, data: { ids: list } });
  };

  if (candidates.length > 0 && interests.length > 0) {
    const matched = new Set(candidates.flatMap((candidate) => candidate.interests));
    const missing = interests.filter((interest) => !matched.has(interest));
    if (missing.length > 0) warnings.push({ code: 'NO_INTEREST_MATCH', data: { interests: missing } });
    warn('OTHER_INTERESTS_ADDED', ids((candidate) => candidate.interests.length === 0));
  }
  warn('UNKNOWN_PRICE', ids(({ cost }) => cost === null));
  if (stepFree) warn('STEP_FREE_UNCONFIRMED', ids(({ activity }) => activity.access.stepFree !== true));
  return warnings;
}
