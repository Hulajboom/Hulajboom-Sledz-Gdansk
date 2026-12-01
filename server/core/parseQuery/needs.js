import { SLOW_SPEED_KMH } from '../geo.js';
import { VERB_NEGATION_FILLERS } from './commonWords.js';
import { claim, findNegation, freeText, reject, use } from './context.js';
import { INTERESTS } from './interestWords.js';
import {
  CHOICE_WORDS, INDOOR, NEARBY, OUTDOOR, RAIN_IS_FINE_AFTER, RAIN_IS_FINE_BEFORE, SHORT_WALKS, SLOW_WALK,
  STEP_FREE,
} from './needWords.js';
import { STOP_WORDS } from './stopWords.js';

/** Najdłuższe dojście przy wolnym tempie i prośbie o krótkie dojścia. */
const SHORT_WALK_MINUTES = 15;
/** „Niedaleko domu”: ok. 35 minut pieszo w zwykłym tempie (według wzoru z `geo.js`). */
const NEARBY_KM = 2;

/**
 * Czyta potrzeby. Konkretne limity z tekstu („do 3 km”) są ważniejsze niż domyślne 2 km
 * i 15 minut, ale fraza nadal jest zrozumiana. Przeczenia i frazy „nawet gdy pada”,
 * „na świeżym powietrzu” oraz „pod dachem albo na zewnątrz” są niezrozumiane.
 *
 * @param {import('./context.js').Context} ctx
 * @param {{ maxWalkMin: number | null, maxKm: number | null }} limits
 * @returns {Partial<import('../params.js').Params>} tylko pola ustawione przez potrzeby
 */
export function extractNeeds(ctx, { maxWalkMin, maxKm }) {
  const params = {};
  if (extract(ctx, SHORT_WALKS, 'maxWalkMin')) params.maxWalkMin = maxWalkMin ?? SHORT_WALK_MINUTES;
  if (extract(ctx, SLOW_WALK, 'needs')) {
    params.speedKmh = SLOW_SPEED_KMH;
    params.maxWalkMin = maxWalkMin ?? SHORT_WALK_MINUTES;
  }
  if (extract(ctx, STEP_FREE, 'stepFree')) params.stepFree = true;
  if (extractIndoor(ctx)) params.indoorOnly = true;
  const isNearStart = ({ value, end }) => value === 'home' || !isUnknownWord(ctx, end);
  if (extract(ctx, NEARBY, 'maxKm', isNearStart)) params.maxKm = maxKm ?? NEARBY_KM;
  return params;
}

function extract(ctx, matcher, field, isRelevant = () => true) {
  let isFound = false;
  for (const match of matcher.all(ctx).filter(isRelevant)) {
    const negated = findNegation(ctx, match, { fillers: VERB_NEGATION_FILLERS });
    if (negated) {
      reject(ctx, negated);
    } else {
      use(ctx, match, field);
      isFound = true;
    }
  }
  return isFound;
}

/** Czy dalej stoi słowo, którego nie znamy, np. miejsce spoza listy („niedaleko morza”). */
function isUnknownWord(ctx, index) {
  const word = freeText(ctx, index);
  return word !== '' && ctx.tokens[index].kind === 'word' && !STOP_WORDS.has(word) && !INTERESTS.at(ctx, index);
}

function extractIndoor(ctx) {
  const outdoor = OUTDOOR.all(ctx);
  outdoor.forEach((match) => claim(ctx, match));
  let isFound = false;
  for (const match of INDOOR.all(ctx)) {
    const rejected = findRainException(ctx, match)
      ?? findNegation(ctx, match, { fillers: VERB_NEGATION_FILLERS })
      ?? (outdoor.some((other) => isChoice(ctx, match, other)) ? match : null);
    if (rejected) {
      reject(ctx, rejected);
    } else {
      use(ctx, match, 'indoorOnly');
      isFound = true;
    }
  }
  for (const match of outdoor) reject(ctx, findNegation(ctx, match) ?? match);
  return isFound;
}

function findRainException(ctx, { start, end }) {
  const before = RAIN_IS_FINE_BEFORE.before(ctx, start);
  const after = RAIN_IS_FINE_AFTER.at(ctx, end);
  return before || after ? { start: before?.start ?? start, end: after?.end ?? end } : null;
}

function isChoice({ tokens }, a, b) {
  const [left, right] = a.start < b.start ? [a, b] : [b, a];
  const between = tokens.slice(left.end, right.start);
  return between.length > 0 && between.every(({ text }) => CHOICE_WORDS.has(text));
}
