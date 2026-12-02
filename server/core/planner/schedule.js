import {
  ARRIVE_EARLY, MEAL, MEAL_AFTER, MEAL_MIN_ELAPSED, MEAL_MIN_REST, MEAL_REQUIRED_REST, MIN_GAP, SHIFT_STEP, STAYS,
} from './constants.js';
import { isAllowed } from './rules.js';

/**
 * @typedef {object} Step punkt z ustalonymi godzinami i wszystkim, co jest przed nim
 * @property {import('./day.js').Candidate} candidate
 * @property {number} start
 * @property {number} end
 * @property {ReturnType<import('./day.js').Day['leg']>} leg dojazd do tego punktu
 * @property {number} departAt początek dojazdu
 * @property {number[]} meals początki posiłków przed tym punktem
 *
 * @typedef {object} Schedule
 * @property {Step[]} steps
 * @property {number} start początek dojazdu do pierwszego punktu, a bez dojazdu pierwszego punktu
 * @property {number} end
 * @property {number} waiting czekanie ponad wymagane przerwy
 */

/**
 * Układa punkty w podanej kolejności. Pobyty zaczynają się najwcześniej, jak można.
 *
 * - Przed pierwszym wydarzeniem wychodzimy tak, żeby dotrzeć 5 minut przed początkiem.
 * - Między punktami jest dojazd i jeszcze co najmniej 15 minut wolnego, a przed wydarzeniem
 *   z godziną kolejne 5 minut. Tych 5 minut nie wliczamy do 15.
 * - Dojazd zaczyna się zaraz po poprzednim punkcie, a czekamy już na miejscu. To bezpieczniejsze,
 *   bo czas dojazdu jest tylko szacunkiem.
 * - Posiłki opisuje `gapOptions`. Jeśli wymagany posiłek się nie mieści, taki układ odpada.
 *
 * @param {import('./day.js').Candidate[]} sequence
 * @param {import('./day.js').Day} day
 * @param {{ startAt?: number, stays?: number[], mealsOptional?: boolean }} [options] `stays`: długości
 *   kolejnych pobytów; `mealsOptional`: posiłek dodajemy, gdy się mieści, ale jego brak nie usuwa
 *   punktu (plan z kalendarza, gdzie punkty wybrał użytkownik)
 * @returns {Schedule | null} `null`, gdy punkty się nie mieszczą
 */
export function schedule(sequence, day, { startAt = day.window.start, stays = [], mealsOptional = false } = {}) {
  const [first] = sequence;
  const leg = day.leg(null, first);
  const visit = findVisit(first, startAt + leg.ms + earlyFor(first), stays[0] ?? first.stay);
  if (!visit) return null;

  const start = leg.ms > 0 ? visit.start - earlyFor(first) - leg.ms : visit.start;
  const steps = [{ candidate: first, ...visit, leg, departAt: start, meals: [] }];

  /** Gdy dalsza część się nie mieści, próbuje drugiego miejsca na posiłek. */
  function addNext(index, lastMeal) {
    if (index === sequence.length) return true;
    const candidate = sequence[index];
    const previous = steps[index - 1];
    const options = gapOptions({
      candidate,
      stay: stays[index] ?? candidate.stay,
      from: previous.end,
      leg: day.leg(previous.candidate, candidate),
      lastMeal,
      isLast: index === sequence.length - 1,
      mealsOptional,
    });
    for (const { step, lastMeal: nextMeal } of options) {
      steps[index] = step;
      if (addNext(index + 1, nextMeal)) return true;
    }
    return false;
  }

  if (!addNext(1, start)) return null;
  return { steps, start, end: steps.at(-1).end, waiting: countWaiting(steps) };
}

const earlyFor = ({ fixed }) => (fixed ? ARRIVE_EARLY : 0);

/** Wymagany wolny czas między punktami, bez dojazdu i posiłku. */
const waitFor = (candidate) => MIN_GAP + earlyFor(candidate);

/** Wydarzenie ma stały termin. Pobyt musi się zmieścić w jednym przedziale godzin otwarcia. */
function findVisit({ fixed, intervals }, earliest, stay) {
  if (fixed) return fixed.start >= earliest ? { start: fixed.start, end: fixed.end } : null;
  for (const interval of intervals) {
    const start = Math.max(interval.start, earliest);
    if (start + stay <= interval.end) return { start, end: start + stay };
  }
  return null;
}

/**
 * Możliwości przerwy przed kolejnym punktem, od najlepszej.
 *
 * Pora posiłku wypada 3 godziny po początku planu albo po poprzednim posiłku:
 * - punkt kończy się przed tą porą albo jest ostatni i po niej zostaje mniej niż godzina:
 *   bez posiłku;
 * - pora minęła w trakcie poprzedniego punktu: posiłek zaraz po nim, jeszcze przed dojazdem;
 * - pora wypada w przerwie: posiłek o tej porze, po dojeździe. Dla reszty przerwy
 *   obowiązują te same reguły, więc w bardzo długiej może być kilka posiłków;
 * - pora wypada w trakcie kolejnego punktu: posiłek tuż przed nim albo tuż po nim, zależnie
 *   od tego, co jest bliżej tej pory (przy remisie przed). Po ostatnim punkcie posiłku nie ma;
 * - przed ostatnim punktem posiłek jest obowiązkowy, gdy po jego porze zostają co najmniej
 *   2 godziny planu. Gdy zostaje od 1 do 2 godzin, dodajemy go tylko, jeśli się mieści;
 * - posiłek nigdy nie wypada przed upływem godziny. Jeśli przed ostatnim punktem dałoby się
 *   zjeść tylko wcześniej, posiłku nie ma.
 */
function gapOptions(gap) {
  const { candidate, stay, from, leg, lastMeal, isLast, mealsOptional = false } = gap;
  const wait = waitFor(candidate);
  const plain = findVisit(candidate, from + leg.ms + wait, stay);
  if (!plain) return [];

  const withoutMeal = { step: { candidate, ...plain, leg, departAt: from, meals: [] }, lastMeal };
  const due = lastMeal + MEAL_AFTER;
  const rest = plain.end - Math.max(due, from);
  if (plain.end <= due || (isLast && rest < MEAL_MIN_REST)) return [withoutMeal];

  const mealFirst = from >= due;
  const canEatLater = !isLast && !mealFirst;
  const canSkip = isLast && rest < MEAL_REQUIRED_REST;
  const fallback = canEatLater || canSkip || mealsOptional ? [withoutMeal] : [];
  const visit = findVisit(candidate, from + leg.ms + MEAL + wait, stay);
  // Wydarzenia z godziną nie da się przesunąć, więc sprawdzamy też termin bez miejsca na posiłek.
  const latest = (visit ?? (candidate.fixed ? plain : { start: Infinity })).start - wait - MEAL;
  if (latest < lastMeal + MEAL_MIN_ELAPSED) return [withoutMeal];
  if (!visit) return fallback;

  const meal = mealFirst ? from : chooseMealStart({ due, earliest: from + leg.ms, latest, lastMeal });
  const mealEnd = meal + MEAL;
  // Dla reszty przerwy obowiązują te same reguły. Po posiłku na miejscu dojazd jest już za nami.
  const withMeal = gapOptions({
    ...gap, from: mealEnd, leg: mealFirst ? leg : { ...leg, ms: 0 }, lastMeal: mealEnd,
  }).map((option) => ({
    ...option,
    step: { ...option.step, leg, departAt: mealFirst ? mealEnd : from, meals: [meal, ...option.step.meals] },
  }));
  const isAfterCloser = due > plain.start && plain.end - due < due - meal;
  return isAfterCloser && canEatLater ? [...fallback, ...withMeal] : [...withMeal, ...fallback];
}

/** Zamiast czekać na posiłek krócej niż 15 minut, jemy od razu. */
function chooseMealStart({ due, earliest, latest, lastMeal }) {
  const start = Math.max(earliest, Math.min(due, latest));
  return start - earliest < MIN_GAP && earliest >= lastMeal + MEAL_MIN_ELAPSED ? earliest : start;
}

function countWaiting(steps) {
  return steps.slice(1).reduce((sum, { candidate, start, leg, meals }, index) => (
    sum + start - steps[index].end - leg.ms - meals.length * MEAL - waitFor(candidate)
  ), 0);
}

/**
 * Najlepsze godziny dla wybranych punktów. Wydłuża pobyty do 75 lub 90 minut i opóźnia początek
 * planu, jeśli dzięki temu jest mniej czekania. Kolejność wyboru: najmniej czekania, najdłuższe
 * pobyty, najwcześniejszy początek. Przypiętych pobytów nie zmienia.
 *
 * @param {import('./day.js').Candidate[]} sequence
 * @param {import('./day.js').Day} day
 * @returns {Schedule | null} `null` także wtedy, gdy zestaw łamie reguły z `rules.js`
 */
export function arrange(sequence, day) {
  if (sequence.length === 0 || !isAllowed(sequence, day)) return null;
  const [first] = sequence;
  const canShift = !first.fixed && !first.pinned && sequence.length > 1;

  let best = null;
  for (const stays of stayOptions(sequence)) {
    const total = stays.reduce((sum, stay) => sum + stay, 0);
    let startAt = day.window.start;
    do {
      const plan = schedule(sequence, day, { startAt, stays });
      if (plan && isBetter({ plan, total }, best)) best = { plan, total };
      startAt += SHIFT_STEP;
    } while (canShift && startAt <= first.latestStart);
  }
  return best?.plan ?? null;
}

function isBetter(next, best) {
  if (!best) return true;
  return (next.plan.waiting - best.plan.waiting
    || best.total - next.total
    || next.plan.start - best.plan.start) < 0;
}

function stayOptions(sequence) {
  return sequence.reduce((all, { fixed, pinned, stay }) => {
    const options = fixed || pinned ? [stay] : STAYS;
    return all.flatMap((stays) => options.map((option) => [...stays, option]));
  }, [[]]);
}
