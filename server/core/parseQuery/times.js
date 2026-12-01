import { localToMs, MINUTE_MS, minutesToTime, timeToMinutes, toLocal } from '../time.js';
import { areJoined, claim, findNegation, reject, use } from './context.js';
import { readDuration, readWindow } from './readTime.js';
import { DAY_PARTS, DEFAULT_WINDOW, END_OF_DAY } from './timeWords.js';

/**
 * Ustala okno godzin w obrębie jednego dnia.
 * - Godziny z tekstu są ważniejsze niż pora dnia, która uzupełnia tylko brakujący koniec
 *   („wieczorem od 19” → 19:00–23:00). Pora, która nie pasuje do godzin, jest niezrozumiana.
 * - Przy sprzecznych godzinach wygrywa wcześniejsza w tekście. Sąsiednie pory połączone
 *   spójnikiem tworzą jedno okno („po południu i wieczorem”).
 * - Bez końca okno trwa do 23:59, a bez początku od 09:00 (od 00:00, gdy kończy się do 09:00).
 * - Część po północy jest niezrozumiana („od 20 do 2” → 20:00–23:59 i „do 2”).
 * - Czas trwania liczymy od podanej godziny, a gdy nie ma godzin ani pory i chodzi o dziś,
 *   od teraz. Koniec po północy obcinamy do 23:59. W innych przypadkach jest niezrozumiany.
 * - Bez informacji o godzinach: 09:00–21:00, a dziś od 21:00 do 23:59.
 *
 * @param {import('./context.js').Context} ctx
 * @param {{ date: string, dateTo: string | null, parts: string[], now: Date }} options
 * @returns {{ from: string, to: string, isStated: boolean }}
 */
export function extractTimes(ctx, { date, dateTo, parts, now }) {
  const mentions = findMentions(ctx);
  const ofKind = (kind) => mentions.filter((mention) => mention.kind === kind);
  const local = toLocal(now);
  const isToday = date === local.date && dateTo === null;

  const hours = combineWindows(ctx, ofKind('window'));
  const part = combineParts(ctx, ofKind('part'), hours, parts);
  const durationField = hours.from === null ? 'from' : 'to';
  const duration = chooseDuration(ctx, ofKind('duration'), durationField, (minutes) => {
    if (hours.to !== null) return null;
    if (hours.from !== null) return addDuration(date, formatTime(hours.from), minutes);
    return isToday && !part ? addDuration(date, local.time, minutes, now.getTime()) : null;
  });

  if (duration) return { ...duration, isStated: true };
  if (hours.from === null && hours.to === null && !part) {
    const hasEnded = isToday && timeToMinutes(local.time) >= DEFAULT_WINDOW.to;
    return {
      from: formatTime(DEFAULT_WINDOW.from),
      to: formatTime(hasEnded ? END_OF_DAY : DEFAULT_WINDOW.to),
      isStated: false,
    };
  }
  const to = hours.to ?? part?.to ?? END_OF_DAY;
  const from = hours.from ?? part?.from ?? (to > DEFAULT_WINDOW.from ? DEFAULT_WINDOW.from : 0);
  return { from: formatTime(from), to: formatTime(to), isStated: true };
}

function findMentions(ctx) {
  // Najpierw czas trwania, żeby „na 3 godziny” nie stało się godziną.
  const mentions = [...scan(ctx, readDuration), ...scan(ctx, readWindow)].sort((a, b) => a.start - b.start);
  for (const { overflow } of mentions) {
    if (overflow) reject(ctx, overflow);
  }
  return mentions;
}

/** Zajmuje znalezione fragmenty, a zaprzeczone i niepoprawne odrzuca. */
function scan(ctx, read) {
  const mentions = [];
  for (let index = 0; index < ctx.tokens.length;) {
    const mention = read(ctx, index);
    if (!mention) {
      index += 1;
      continue;
    }
    const whole = { start: mention.start, end: mention.overflow?.end ?? mention.end };
    const negated = findNegation(ctx, whole);
    if (negated || mention.kind === 'invalid') {
      reject(ctx, negated ?? whole);
    } else {
      claim(ctx, whole);
      mentions.push(mention);
    }
    index = Math.max(negated?.end ?? 0, whole.end);
  }
  return mentions;
}

function combineWindows(ctx, mentions) {
  const hours = { from: null, to: null };
  for (const { start, end, from, to } of mentions) {
    const next = { from: from ?? hours.from, to: to ?? hours.to };
    const isSame = (hours.from === null || hours.from === next.from) && (hours.to === null || hours.to === next.to);
    if (isSame && (next.from === null || next.to === null || next.from < next.to)) {
      Object.assign(hours, next);
      use(ctx, { start, end }, from === null ? 'to' : 'from');
    } else {
      reject(ctx, { start, end });
    }
  }
  return hours;
}

/** `impliedParts` pochodzą z daty (np. „tonight”), więc nie mają tu własnego fragmentu. */
function combineParts(ctx, mentions, hours, impliedParts) {
  const fitsHours = ({ from, to }) => (
    Math.max(from, hours.from ?? 0) < Math.min(to, hours.to ?? END_OF_DAY)
  );
  let current = impliedParts.map((name) => DAY_PARTS[name]).find(fitsHours) ?? null;
  let last = null;
  for (const mention of mentions) {
    const next = current === null ? mention : combineTwo(current, mention, last !== null && areJoined(ctx, last, mention));
    if (next === null || !fitsHours(next)) {
      reject(ctx, mention);
      continue;
    }
    current = { from: next.from, to: next.to };
    last = mention;
    use(ctx, mention, 'from');
  }
  return current;
}

/** Połączone spójnikiem i stykające się pory sumujemy. Inne zawężają okno. */
function combineTwo(a, b, joined) {
  const common = { from: Math.max(a.from, b.from), to: Math.min(a.to, b.to) };
  if (joined && common.from <= common.to) return { from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) };
  return common.from < common.to ? common : null;
}

function chooseDuration(ctx, mentions, field, resolve) {
  const [first] = mentions;
  const window = first ? resolve(first.minutes) : null;
  for (const mention of mentions) {
    if (window && mention.minutes === first.minutes) use(ctx, mention, field);
    else reject(ctx, mention);
  }
  return window;
}

/**
 * Liczy rzeczywisty upływ czasu, więc wynik jest poprawny także w dniu zmiany czasu.
 * @returns {{ from: string, to: string } | null} `null`, gdy po cofnięciu zegara koniec nie
 *   wypada później niż początek albo zostało za mało dnia
 */
function addDuration(date, from, minutes, startMs = localToMs(date, from, { gap: 'forward' })) {
  const end = toLocal(startMs + minutes * MINUTE_MS);
  const to = end.date === date ? end.time : formatTime(END_OF_DAY);
  return from < to ? { from, to } : null;
}

function formatTime(minutes) {
  return minutesToTime(Math.min(minutes, END_OF_DAY - 1));
}
