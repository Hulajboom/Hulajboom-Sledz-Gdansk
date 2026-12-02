import { compareText } from '../text.js';
import { MINUTE_MS } from '../time.js';
import { COMFORT_ACTIVITIES, POINTS } from './constants.js';

/**
 * Ocena planu: suma punktów z `POINTS`, wyłącznie liczby całkowite. Zastosowane reguły:
 * 1. różne wybrane zainteresowania;
 * 2. zachowane punkty (tylko przy zmianie planu);
 * 3. drugi punkt dla tego samego zainteresowania;
 * 4. potwierdzone `stepFree`, potem „pod dachem” przy ryzyku deszczu, potem znana cena;
 * 5. wydarzenie z godziną przed wydarzeniem z godzinami otwarcia i miejscem stałym;
 * 6. minus za dojazdy, czekanie, każdy punkt od czwartego oraz powtórzone kategorie i miejsca.
 *
 * @param {import('./schedule.js').Schedule} plan
 * @param {import('./day.js').Day} day
 * @returns {number}
 */
export function scorePlan({ steps, waiting }, day) {
  const candidates = steps.map(({ candidate }) => candidate);
  const matches = countBy(candidates.flatMap(({ interests }) => interests));
  const categories = countBy(candidates.map(({ activity }) => activity.category));
  const venues = countBy(candidates.map(({ pointKey }) => pointKey));

  let score = matches.size * POINTS.interest
    + [...matches.values()].filter((count) => count > 1).length * POINTS.secondMatch
    + (candidates.length - categories.size) * POINTS.repeatedCategory
    + (candidates.length - venues.size) * POINTS.repeatedVenue
    + Math.max(0, candidates.length - COMFORT_ACTIVITIES) * POINTS.extraActivity
    + Math.floor(waiting / (10 * MINUTE_MS)) * POINTS.tenMinutesOfWaiting;

  for (const { candidate, leg } of steps) {
    score += scoreCandidate(candidate, day)
      + leg.minutes * POINTS.travelMinute
      + (leg.mode === 'transit' ? POINTS.transitLeg : 0);
  }
  return score;
}

function scoreCandidate({ activity, fixed, cost }, { params, rain, keepIds }) {
  const { id, kind, indoor, access } = activity;
  let score = kind === 'place' ? POINTS.place : POINTS.eventWithHours;
  if (fixed) score = POINTS.timedEvent;
  if (keepIds.has(id)) score += POINTS.kept;
  if (params.stepFree && access.stepFree === true) score += POINTS.stepFree;
  if (rain && indoor !== null) score += indoor ? POINTS.indoorInRain : -POINTS.indoorInRain;
  if (cost !== null) score += POINTS.knownCost;
  return score;
}

function countBy(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

/**
 * @typedef {object} RatedPlan
 * @property {import('./schedule.js').Schedule} plan
 * @property {number} score
 * @property {number} cost suma znanych cen w groszach
 * @property {string} key id punktów w kolejności
 */

/** @returns {RatedPlan} */
export function ratePlan(plan, day) {
  return {
    plan,
    score: scorePlan(plan, day),
    cost: plan.steps.reduce((sum, { candidate }) => sum + (candidate.cost ?? 0), 0),
    key: plan.steps.map(({ candidate }) => candidate.activity.id).join('\n'),
  };
}

/** Najlepszy plan pierwszy. Przy remisie: tańszy, kończący się wcześniej, a na końcu według id. */
export function compareRated(a, b) {
  return b.score - a.score || a.cost - b.cost || a.plan.end - b.plan.end || compareText(a.key, b.key);
}
