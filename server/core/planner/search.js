import { MINUTE_MS } from '../time.js';
import {
  BEAM_WIDTH, MAX_ACTIVITIES, MAX_IMPROVEMENTS, MIN_GAP, MIN_PER_GROUP, SHORTLIST_SIZE,
} from './constants.js';
import { canAdd } from './rules.js';
import { schedule } from './schedule.js';
import { compareRated, ratePlan } from './score.js';

const HOUR_MS = 60 * MINUTE_MS;

/**
 * Szuka najlepszego planu. Liczba kroków jest ograniczona, a wynik nie zależy od czasu działania.
 *
 * 1. Z kandydatów wybieramy zróżnicowaną, krótką listę (`pickShortlist`).
 * 2. Zaczynamy od pojedynczych punktów i dokładamy kolejne w dowolnym miejscu planu. Po każdej
 *    rundzie zostaje `BEAM_WIDTH` najlepszych planów.
 * 3. Najlepszy plan próbujemy jeszcze poprawić, dodając lub podmieniając jeden punkt. Tu
 *    sprawdzamy wszystkich kandydatów, więc skrócona lista nie ukryje jedynego pasującego
 *    terminu (najwyżej `MAX_IMPROVEMENTS` razy).
 *
 * @param {import('./day.js').Day} day
 * @returns {import('./score.js').RatedPlan | null}
 */
export function findBestPlan(day) {
  const singles = day.candidates.map((candidate) => ratePlan(schedule([candidate], day), day));
  if (singles.length === 0) return null;

  const shortlist = pickShortlist(singles.sort(compareRated), day);
  let beam = shortlist;
  let best = singles[0];
  for (let size = 2; size <= MAX_ACTIVITIES && beam.length > 0; size += 1) {
    const found = new Map();
    for (const { plan } of beam) {
      const sequence = plan.steps.map(({ candidate }) => candidate);
      for (const { plan: single } of shortlist) {
        for (const next of insertions(sequence, single.steps[0].candidate, day)) {
          const key = next.map(({ index }) => index).join(',');
          if (found.has(key)) continue;
          const extended = schedule(next, day);
          found.set(key, extended && ratePlan(extended, day));
        }
      }
    }
    beam = [...found.values()].filter(Boolean).sort(compareRated).slice(0, BEAM_WIDTH);
    if (beam.length > 0 && compareRated(beam[0], best) < 0) [best] = beam;
  }
  return improve(best, day);
}

/** Kolejności po dodaniu punktu. Pomija te, które na pewno nie zmieszczą się w czasie. */
function* insertions(sequence, candidate, day) {
  if (!canAdd(sequence, candidate, day)) return;
  for (let position = 0; position <= sequence.length; position += 1) {
    const previous = sequence[position - 1];
    const next = sequence[position];
    const fits = (!previous || previous.earliestEnd + MIN_GAP <= candidate.latestStart)
      && (!next || candidate.earliestEnd + MIN_GAP <= next.latestStart);
    if (fits) yield sequence.toSpliced(position, 0, candidate);
  }
}

function improve(initial, day) {
  let best = initial;
  for (let round = 0; round < MAX_IMPROVEMENTS; round += 1) {
    const sequence = best.plan.steps.map(({ candidate }) => candidate);
    const bases = [sequence, ...sequence.map((_, index) => sequence.toSpliced(index, 1))];
    let improved = best;
    for (const base of bases) {
      for (const candidate of day.candidates) {
        for (const next of insertions(base, candidate, day)) {
          const plan = schedule(next, day);
          const rated = plan && ratePlan(plan, day);
          if (rated && compareRated(rated, improved) < 0) improved = rated;
        }
      }
    }
    if (improved === best) break;
    best = improved;
  }
  return best;
}

/**
 * Krótka, zróżnicowana lista. Tworzymy grupę dla każdego wybranego zainteresowania i każdej
 * pozostałej kategorii. Wybrane zainteresowania mają razem 3/4 miejsc, a każda grupa co najmniej
 * `MIN_PER_GROUP`. W grupie wybieramy na zmianę pozycje najlepsze, najlepsze o każdej pełnej
 * godzinie i najtańsze. Punkty do zachowania są na liście zawsze.
 *
 * @param {import('./score.js').RatedPlan[]} singles jednopunktowe plany, od najlepszego
 * @param {import('./day.js').Day} day
 */
export function pickShortlist(singles, day) {
  if (singles.length <= SHORTLIST_SIZE) return singles;

  const requested = new Map();
  const others = new Map();
  const kept = [];
  for (const single of singles) {
    const { activity, interests } = single.plan.steps[0].candidate;
    if (day.keepIds.has(activity.id)) kept.push(single);
    for (const interest of interests) addTo(requested, interest, single);
    if (interests.length === 0) addTo(others, activity.category, single);
  }

  const requestedShare = others.size > 0 ? 0.75 : 1;
  const share = requested.size > 0 ? requestedShare : 0;
  const pick = (groups, size) => [...groups.values()].flatMap((group) => (
    pickFromGroup(group, Math.max(MIN_PER_GROUP, Math.floor(size / groups.size)))
  ));
  return [...new Set([
    ...kept,
    ...pick(requested, SHORTLIST_SIZE * share),
    ...pick(others, SHORTLIST_SIZE * (1 - share)),
  ])];
}

function addTo(groups, key, value) {
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(value);
}

function pickFromGroup(group, size) {
  const hours = new Map();
  const hourly = group
    .map((single) => {
      const hour = Math.floor(single.plan.steps[0].start / HOUR_MS);
      hours.set(hour, (hours.get(hour) ?? 0) + 1);
      return { single, round: hours.get(hour) };
    })
    .sort((a, b) => a.round - b.round)
    .map(({ single }) => single);
  // Nieznana cena nie jest najtańsza.
  const price = ({ plan }) => plan.steps[0].candidate.cost ?? Number.MAX_SAFE_INTEGER;
  const cheapest = group.toSorted((a, b) => price(a) - price(b));

  const picked = new Set();
  for (let i = 0; i < group.length && picked.size < size; i += 1) {
    for (const list of [group, hourly, cheapest]) {
      if (picked.size < size) picked.add(list[i]);
    }
  }
  return picked.size > 0 ? [...picked] : [];
}
