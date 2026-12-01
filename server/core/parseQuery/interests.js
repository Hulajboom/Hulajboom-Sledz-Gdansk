import { CATEGORIES } from '../classify.js';
import { PREPOSITIONS, SENTENCE_LINKS, STRICT_NEGATION_FILLERS } from './commonWords.js';
import { findNegation, freeText, isBoundary, isNegator, reject, use } from './context.js';
import {
  ADJECTIVE_ENDINGS, CHILD_BEFORE_AGE, DISLIKE, ENGLISH_EXCLUSIONS, EXCLUSION_PREPOSITIONS, FAMILY,
  GROWN_UP_AFTER, INTERESTS, LIST_LINKS, PIVOTS,
} from './interestWords.js';
import { foldWord } from './tokens.js';

const MAX_DISLIKE_DISTANCE = 4;
const FOLDED_ENDINGS = ADJECTIVE_ENDINGS.map(foldWord);

/**
 * Zamienia słowa na kategorie, w kolejności z `CATEGORIES` i bez powtórzeń.
 *
 * Wykluczeń nie ma w parametrach API, więc zaprzeczone zainteresowanie jest niezrozumiane
 * razem z przeczeniem i resztą wyliczenia („nie lubię teatru ani kina”). Po „nie lubię”
 * wyliczenie może zawierać przecinki, ale po „bez” przecinek je kończy („bez koncertów, spacer”).
 *
 * @param {import('./context.js').Context} ctx
 * @param {Set<number>} ageStarts wynik `rejectAges`
 * @returns {import('../classify.js').Category[]}
 */
export function extractInterests(ctx, ageStarts) {
  const mentions = findMentions(ctx, ageStarts);
  const found = new Set();
  for (let index = 0; index < mentions.length; index += 1) {
    const mention = mentions[index];
    const negated = findExclusion(ctx, mention);
    if (!negated) {
      use(ctx, mention, 'interests');
      mention.value.forEach((category) => found.add(category));
      continue;
    }
    let { end } = negated;
    while (index + 1 < mentions.length && continuesList(ctx, end, mentions[index + 1], negated)) {
      index += 1;
      ({ end } = mentions[index]);
    }
    reject(ctx, { start: negated.start, end });
  }
  return CATEGORIES.filter((category) => found.has(category));
}

function findMentions(ctx, ageStarts) {
  const mentions = [];
  for (let index = 0; index < ctx.tokens.length;) {
    const match = findFamily(ctx, index, ageStarts) ?? INTERESTS.at(ctx, index);
    if (match) mentions.push(match);
    index = match?.end ?? index + 1;
  }
  return mentions;
}

function findFamily(ctx, start, ageStarts) {
  const family = FAMILY.at(ctx, start);
  if (family) return GROWN_UP_AFTER.at(ctx, family.end) ? null : family;
  if (!CHILD_BEFORE_AGE.has(freeText(ctx, start))) return null;
  const next = [':', '('].includes(freeText(ctx, start + 1)) ? start + 2 : start + 1;
  return ageStarts.has(next) ? { start, end: start + 1, value: ['rodzina_dzieci'] } : null;
}

/**
 * @returns {{ start: number, end: number, allowsCommas: boolean } | null} zainteresowanie
 *   razem z przeczeniem
 */
function findExclusion(ctx, { start, end }) {
  const negated = findNegation(ctx, { start, end }, { fillers: STRICT_NEGATION_FILLERS });
  if (negated) return { ...negated, allowsCommas: false };

  const exclusion = findExclusionWithAdjective(ctx, start);
  if (exclusion !== null) return { start: exclusion, end, allowsCommas: false };

  for (let index = start; index >= start - MAX_DISLIKE_DISTANCE; index -= 1) {
    const dislike = DISLIKE.before(ctx, index);
    if (dislike) return { start: dislike.start, end, allowsCommas: true };
    if (isBoundary(ctx, index - 1) || PIVOTS.has(freeText(ctx, index - 1))) return null;
  }
  return null;
}

function findExclusionWithAdjective(ctx, start) {
  const adjective = freeText(ctx, start - 1);
  const preposition = freeText(ctx, start - 2);
  if (!adjective || ctx.tokens[start - 1].kind !== 'word') return null;
  if (!EXCLUSION_PREPOSITIONS.has(preposition) || !isNegator(ctx, start - 2)) return null;
  const isAdjective = ENGLISH_EXCLUSIONS.has(preposition) || FOLDED_ENDINGS.some((ending) => adjective.endsWith(ending));
  return isAdjective ? start - 2 : null;
}

function continuesList(ctx, end, next, { allowsCommas }) {
  let index = end;
  let hasLink = false;
  let hasComma = false;
  for (; index < next.start; index += 1) {
    const word = freeText(ctx, index);
    if (LIST_LINKS.has(word)) hasLink = true;
    else if (word === ',') hasComma = true;
    else if (!PREPOSITIONS.has(word)) return false;
  }
  if (hasLink) return true;
  return hasComma && allowsCommas && endsListItem(ctx, next.end);
}

/** „Nie lubię teatru, kina i opery”, ale nie „nie lubię teatru, kino jest w porządku”. */
function endsListItem(ctx, index) {
  if (index >= ctx.tokens.length || isBoundary(ctx, index)) return true;
  const word = ctx.tokens[index].text;
  return LIST_LINKS.has(word) || SENTENCE_LINKS.has(word);
}
