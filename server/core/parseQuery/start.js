import { NEGATION_FILLERS } from './commonWords.js';
import { findNegation, freeText, isBoundary, isPolishDo, reject, use } from './context.js';
import { DISTRICT_FORMS, FORMS_NEEDING_PREPOSITION, NOT_A_PLACE_BEFORE } from './districtForms.js';
import { createMatcher } from './phrases.js';
import {
  BE_VERBS, DESTINATION, GENITIVE_PREPOSITIONS, HOME_VERBS, MOVEMENT_VERBS, ORIGIN_PREPOSITIONS,
  PLACE_PREPOSITIONS, START_NEGATION_FILLERS, START_VERBS,
} from './startWords.js';
import { tokenize } from './tokens.js';

/** Jak wyraźnie tekst wskazuje, że dzielnica jest punktem startu. */
const LEVEL = { plain: 0, home: 1, start: 2 };
const MAX_VERB_DISTANCE = 4;
const MAX_BE_DISTANCE = 1;

const FILLERS = new Set([...NEGATION_FILLERS, ...START_NEGATION_FILLERS]);
const NOT_A_PLACE = createMatcher(NOT_A_PLACE_BEFORE);

/**
 * Ustala punkt startu. Wygrywa dzielnica najwyraźniej wskazana jako start:
 * „ruszam z…” → „z…” albo „mieszkam…” → sama nazwa. Gdy najwyższy poziom mają dwie różne
 * dzielnice, nie zgadujemy. Cele („do Oliwy”, „na Zaspę”), przeczenia i przegrane nazwy są
 * niezrozumiane, tak samo jak dzielnica bez współrzędnych.
 *
 * @param {import('./context.js').Context} ctx
 * @param {import('../places.js').District[]} districts
 * @returns {import('../params.js').Params['start']}
 */
export function extractStart(ctx, districts) {
  const mentions = findMentions(ctx, districts);
  const candidates = mentions.filter(({ level }) => level !== null);
  const best = Math.max(...candidates.map(({ level }) => level));
  const ids = new Set(candidates.filter(({ level }) => level === best).map(({ id }) => id));

  const district = ids.size === 1 ? districts.find(({ id }) => ids.has(id)) : null;
  const isUsable = Number.isFinite(district?.lat) && Number.isFinite(district?.lon);
  for (const mention of mentions) {
    if (isUsable && mention.level !== null && mention.id === district.id) use(ctx, mention, 'start');
    else reject(ctx, mention);
  }
  return isUsable ? { label: district.name, lat: district.lat, lon: district.lon } : null;
}

/** Wszystkie dzielnice w tekście. `level: null` oznacza cel albo przeczenie. */
function findMentions(ctx, districts) {
  const names = indexNames(districts);
  const mentions = [];
  for (let index = 0; index < ctx.tokens.length;) {
    const name = matchName(ctx, names, index);
    if (name) mentions.push(describe(ctx, name, mentions.at(-1)?.end ?? 0));
    index = name?.end ?? index + 1;
  }
  return mentions;
}

/**
 * Nazwy z danych i ich odmiany według pierwszego słowa, od najdłuższych. Dzięki temu
 * „Orunia Górna” wygrywa z „Orunią”.
 */
function indexNames(districts) {
  const byFirstWord = new Map();
  const add = (id, text, grammaticalCase) => {
    const words = tokenize(text).filter(({ kind }) => kind !== 'symbol').map((token) => token.text);
    if (words.length === 0) return;
    if (!byFirstWord.has(words[0])) byFirstWord.set(words[0], []);
    const entries = byFirstWord.get(words[0]);
    const existing = entries.find((entry) => entry.id === id && entry.words.join(' ') === words.join(' '));
    if (existing) existing.cases.add(grammaticalCase);
    else entries.push({ id, words, cases: new Set([grammaticalCase]) });
  };

  for (const { id, name, aliases } of districts) {
    const { names = [], ...forms } = Object.hasOwn(DISTRICT_FORMS, id) ? DISTRICT_FORMS[id] : {};
    for (const text of [name, ...aliases, ...names]) add(id, text, 'nom');
    for (const [grammaticalCase, texts] of Object.entries(forms)) {
      for (const text of texts) add(id, text, grammaticalCase);
    }
  }
  for (const entries of byFirstWord.values()) entries.sort((a, b) => b.words.length - a.words.length);
  return byFirstWord;
}

function matchName(ctx, names, start) {
  for (const { id, words, cases } of names.get(freeText(ctx, start)) ?? []) {
    const end = matchWords(ctx, words, start);
    if (end !== null && isPlace(ctx, { id, start, end })) return { id, cases, start, end };
  }
  return null;
}

/** Między słowami nazwy może stać myślnik, a po „św” kropka. */
function matchWords(ctx, words, start) {
  let index = start;
  for (const [position, word] of words.entries()) {
    if (position > 0) {
      const separator = words[position - 1] === 'sw' ? ['.', '-'] : ['-'];
      if (separator.includes(freeText(ctx, index))) index += 1;
    }
    if (freeText(ctx, index) !== word) return null;
    index += 1;
  }
  return index;
}

function isPlace(ctx, { id, start, end }) {
  const form = ctx.tokens[start].text;
  if (end === start + 1 && FORMS_NEEDING_PREPOSITION.has(form)
    && !GENITIVE_PREPOSITIONS.has(freeText(ctx, start - 1))) return false;
  // Frazy zależą od dzielnicy, dlatego sprawdzamy też jej id.
  return NOT_A_PLACE.at(ctx, end)?.value !== id;
}

/** Dołącza do nazwy przyimek i ustala, czy to start. `limit`: koniec poprzedniej dzielnicy. */
function describe(ctx, { id, cases, start, end }, limit) {
  const destination = findDestination(ctx, start);
  const preposition = freeText(ctx, start - 1);
  const isOrigin = ORIGIN_PREPOSITIONS.has(preposition);
  const hasPreposition = isOrigin || PLACE_PREPOSITIONS.has(preposition);
  const span = { start: destination?.start ?? (hasPreposition ? start - 1 : start), end };

  const negated = findNegation(ctx, span, { fillers: FILLERS });
  if (negated) return { id, ...negated, level: null };

  const isObject = cases.size === 1 && cases.has('acc');
  const isDirection = hasPreposition && !isOrigin && !cases.has('loc') && followsMovementVerb(ctx, span.start);
  if (destination || isObject || isDirection) return { id, ...span, level: null };
  return { id, ...span, level: findLevel(ctx, span.start, limit, isOrigin) };
}

function findDestination(ctx, start) {
  const match = DESTINATION.before(ctx, start);
  if (match) return ctx.tokens[match.start].text !== 'do' || isPolishDo(ctx, match.start) ? match : null;
  // „To” po polsku to zaimek („to Oliwa”), a po angielsku przyimek. Rozstrzyga `lang` lub kontekst.
  if (freeText(ctx, start - 1) !== 'to') return null;
  const isEnglish = ctx.lang === 'en' || MOVEMENT_VERBS.has(freeText(ctx, start - 2))
    || ctx.tokens.slice(Math.max(0, start - 5), start).some(({ text }) => text === 'from');
  return isEnglish ? { start: start - 1, end: start } : null;
}

function followsMovementVerb(ctx, start) {
  const previous = freeText(ctx, start - 1) === 'sie' ? start - 2 : start - 1;
  return MOVEMENT_VERBS.has(freeText(ctx, previous));
}

/** Szuka czasownika przed nazwą w tej samej części zdania. Dwukropek jej nie kończy („start: Oliwa”). */
function findLevel(ctx, start, limit, isOrigin) {
  let level = isOrigin ? LEVEL.home : LEVEL.plain;
  for (let distance = 0; distance <= MAX_VERB_DISTANCE; distance += 1) {
    const index = start - 1 - distance;
    if (index < limit || (isBoundary(ctx, index) && ctx.tokens[index].text !== ':')) break;
    const word = freeText(ctx, index);
    if (START_VERBS.has(word) && (isOrigin || !MOVEMENT_VERBS.has(word))) return LEVEL.start;
    if (HOME_VERBS.has(word) || (BE_VERBS.has(word) && distance <= MAX_BE_DISTANCE)) level = LEVEL.home;
  }
  return level;
}
