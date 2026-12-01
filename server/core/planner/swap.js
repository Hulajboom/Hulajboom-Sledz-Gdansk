import { haversineKm } from '../geo.js';
import { compareText } from '../text.js';
import { MINUTE_MS } from '../time.js';
import { STAYS, SWAP_MAX_EXTRA_KM, SWAP_MAX_SHIFT } from './constants.js';
import { limitVisits, pinVisit } from './day.js';
import { pickCandidates } from './rebuild.js';
import { isAllowed } from './rules.js';
import { arrange, schedule } from './schedule.js';
import { scorePlan } from './score.js';

const HALF_HOUR = 30 * MINUTE_MS;
const HALF_KM = 0.5;

/**
 * @typedef {object} SwapTarget odrzucony punkt
 * @property {import('../normalize.js').Activity} activity
 * @property {string[]} interests wybrane zainteresowania, do których pasuje
 * @property {number | null} cost w groszach
 * @property {number} start początek w dotychczasowym planie
 */

/**
 * Zamienia jeden punkt, a pozostałe zostawia w tej samej kolejności. Ich godziny też zachowuje.
 * Dopiero gdy z żadnym zamiennikiem się to nie uda, pozwala przesunąć wizyty bez stałej godziny.
 *
 * Zamiennik musi być podobny, żeby nie był przypadkowy:
 * - ta sama kategoria albo wspólne wybrane zainteresowanie. „Inne” to za mało, chyba że oba
 *   to miejsca stałe;
 * - początek najwyżej 2 godziny wcześniej lub później;
 * - najwyżej 3 km dalej od punktu startu, a bez startu najwyżej 3 km od odrzuconego punktu.
 *
 * Z podobnych wybieramy kolejno: tę samą kategorię, najbliższą godzinę (co 30 min),
 * najbliższą odległość (co 0,5 km), najwyższą ocenę planu i id.
 *
 * @param {object} input
 * @param {import('./day.js').Day} input.day bez odrzuconego punktu
 * @param {import('./schedule.js').Step[]} input.kept pozostałe punkty
 * @param {SwapTarget} input.target
 * @param {(candidate: import('./day.js').Candidate) => boolean} input.accepts dodatkowe warunki
 * @returns {import('./schedule.js').Schedule | null} `null`, gdy nie ma podobnego punktu
 */
export function findReplacement({ day, kept, target, accepts }) {
  const similar = day.candidates.filter((candidate) => isSimilar(candidate, target, day) && accepts(candidate));
  const loose = pickCandidates(kept.map(({ candidate }) => candidate.activity.id), day);

  for (const base of [pinAll(kept, day), loose]) {
    const [best] = similar.flatMap((candidate) => placements(candidate, base, target, day)).sort(compareOptions);
    if (best) return arrange(best.sequence, day);
  }
  return null;
}

/**
 * Punkty w dokładnie tych samych terminach.
 * @param {import('./schedule.js').Step[]} steps
 * @param {import('./day.js').Day} day
 */
export function pinAll(steps, day) {
  const byId = new Map(steps.map((step) => [step.candidate.activity.id, step]));
  return pickCandidates([...byId.keys()], day)
    .map((candidate) => pinVisit(candidate, byId.get(candidate.activity.id)));
}

/** Wizytę próbujemy zacząć nie wcześniej niż poprzednia, a dopiero potem wcześniej. */
function placements(candidate, base, target, day) {
  // Koniec ogranicza też opóźnianie początku w `arrange`, więc różnica zawsze jest dozwolona.
  const end = target.start + SWAP_MAX_SHIFT + STAYS[0];
  const variants = candidate.fixed
    ? [candidate]
    : [target.start, target.start - SWAP_MAX_SHIFT]
      .map((start) => limitVisits(candidate, { start, end }))
      .filter(Boolean);

  return variants.flatMap((variant) => Array.from({ length: base.length + 1 }, (_, position) => {
    const sequence = base.toSpliced(position, 0, variant);
    const plan = isAllowed(sequence, day) ? schedule(sequence, day) : null;
    const shift = plan ? Math.abs(plan.steps[position].start - target.start) : Infinity;
    if (shift > SWAP_MAX_SHIFT) return null;

    const { activity } = candidate;
    const distanceChange = Math.abs(swapDistance(activity, target, day) - swapDistance(target.activity, target, day));
    const rank = [
      activity.category === target.activity.category ? 0 : 1,
      Math.floor(shift / HALF_HOUR),
      Math.floor(distanceChange / HALF_KM),
      -scorePlan(plan, day),
      activity.id,
      position,
      shift,
    ];
    return { sequence, rank };
  })).filter(Boolean);
}

function compareOptions(a, b) {
  for (let i = 0; i < a.rank.length; i += 1) {
    const order = compareText(a.rank[i], b.rank[i]);
    if (order !== 0) return order;
  }
  return 0;
}

function isSimilar({ activity, interests }, target, day) {
  const other = target.activity;
  const sameCategory = activity.category === other.category
    && (activity.category !== 'inne' || (activity.kind === 'place' && other.kind === 'place'));
  if (!sameCategory && !interests.some((interest) => target.interests.includes(interest))) return false;
  return swapDistance(activity, target, day) <= swapDistance(other, target, day) + SWAP_MAX_EXTRA_KM;
}

/**
 * Odległość w km od punktu startu, a bez niego od odrzuconego punktu. Nieznana to `NaN`,
 * więc żadne porównanie z nią nie jest spełnione.
 *
 * @param {import('../normalize.js').Activity} activity
 * @param {SwapTarget} target
 * @param {Pick<import('./day.js').Day, 'params'>} day
 */
export function swapDistance(activity, target, { params }) {
  return haversineKm(params.start ?? target.activity, activity) ?? Number.NaN;
}
