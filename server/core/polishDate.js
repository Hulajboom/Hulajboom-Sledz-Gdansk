import { fold } from './text.js';
import {
  addDays, diffDays, isoTimeRange, makeDate, minutesToTime, msToIso, parseIso, toIso, toLocal, today, weekday,
} from './time.js';

/** Data bez roku, która minęła więcej dni temu, oznacza przyszły rok. */
const RECENT_PAST_DAYS = 60;
/** Dalej w przyszłość nie zgadujemy roku (dotyczy w praktyce 29 lutego). */
const MAX_FUTURE_DAYS = 310;
/** Godzina końca wcześniejsza niż początek to następny dzień tylko przy takim czasie trwania. */
const MAX_OVERNIGHT_MINUTES = 12 * 60;
const DAY_MINUTES = 24 * 60;

const MONTHS = [
  'stycznia|styczen|sty', 'lutego|luty|lut', 'marca|marzec|mar', 'kwietnia|kwiecien|kwi',
  'maja|maj', 'czerwca|czerwiec|cze', 'lipca|lipiec|lip', 'sierpnia|sierpien|sie',
  'wrzesnia|wrzesien|wrz', 'pazdziernika|pazdziernik|paz', 'listopada|listopad|lis',
  'grudnia|grudzien|gru',
].map((names) => names.split('|'));

const WEEKDAYS = [
  'niedziela|niedziele|niedzieli|niedz|nd', 'poniedzialek|poniedzialku|poniedzialki|pon|pn',
  'wtorek|wtorku|wtorki|wt', 'sroda|srode|srody|sr', 'czwartek|czwartku|czwartki|czw',
  'piatek|piatku|piatki|pt', 'sobota|sobote|soboty|sob',
].map((names) => names.split('|'));

const TOKENS = [
  // Daty pełne i słowne
  /(?<isoYear>\d{4})-(?<isoMonth>\d{2})-(?<isoDay>\d{2})(?!\d)(?:t(?=\d))?/,
  /(?<day>\d{1,2})(?<separator>[./-])(?<month>\d{1,2})\k<separator>(?<year>\d{4})(?!\d)/,
  new RegExp(`(?<wordDay>\\d{1,2})\\.?\\s*(?<wordMonth>${MONTHS.flat().join('|')})(?![a-z])\\.?(?:\\s*(?<wordYear>20\\d{2})(?![\\d:.]\\d|\\d))?`),
  // Godziny, niepełne zapisy z kropkami i zwykłe liczby
  /(?<hour>\d{1,2}):(?<minute>\d{2})(?::\d{2})?(?!\d)/,
  /(?<unclear>\d+(?:\.\d+){2,})/,
  /(?<left>\d{1,2})\.(?<right>\d{1,2})(?!\d)\.?/,
  /(?<number>\d+)\.?/,
  // Słowa i znaki
  /(?<word>[a-z]+)\.?/,
  /(?<comma>,)/,
  /(?<dash>-)/,
  /(?<slash>[/&])/,
  /(?<other>[^\s()])/,
];
const TOKEN_PATTERN = new RegExp(TOKENS.map(({ source }) => source).join('|'), 'g');
/** Po słowie „godz.” także „18” i „18.30” są godzinami. */
const HOUR_PATTERN = /(\d{1,2})(?:[.:](\d{2}))?(?!\d|[.:]\d)/y;

const IGNORED_WORDS = /^(r|roku|w|we|o|dnia|dniu|dniach)$/;
const HOUR_WORDS = /^godz/;
const LIST_WORDS = /^(i|oraz|lub|albo|a)$/;
/** „ok. 18:00” albo „po 18:00” nie podaje godziny rozpoczęcia. */
const VAGUE_WORDS = /^(ok|okolo|po|przed|najpozniej|najwczesniej)$/;
/** Godzina może dotyczyć wejścia albo zapisów, a nie wydarzenia. */
const OTHER_HOUR_WORDS = /^(drzwi|bram\w*|kas\w|zapisy|zapisow|rejestracja|rejestracji|zbiorka|wejscie|wpuszczanie)$/;

const empty = () => ({ start: null, end: null, dateStart: null, dateEnd: null });

/**
 * Odczytuje polski zapis terminu, np. „1 grudnia 2026, godz. 18:00” albo „1.12, 18:00–20:00”.
 * Gdy zapis jest niejednoznaczny, zwraca `null` zamiast zgadywać. Dotyczy to m.in. kilku dat
 * („1 i 8 grudnia”), kilku godzin („17:00 i 19:00”) i dnia tygodnia, który nie pasuje do daty.
 *
 * - **Brak godziny:** `start` i `end` to `null`, a data jest w `dateStart` / `dateEnd`.
 * - **Brak roku:** wybieramy pierwszy termin nie wcześniejszy niż 60 dni przed `now`. W grudniu
 *   „5.01” to styczeń przyszłego roku, a w styczniu „28.12” to miniony grudzień. Przy zakresie
 *   regułę stosujemy do daty końca, więc trwająca od miesięcy wystawa dostanie właściwy rok.
 *   Jeśli rok ma jedna z dat zakresu, drugą dopasowujemy do niej. Bez `now` nie zgadujemy roku.
 * - **Koniec wcześniej niż początek:** oznacza następny dzień, jeśli całość trwa do 12 godzin.
 *   W innym razie `end` to `null`.
 * - **Godziny przy zakresie dat** („1–3 grudnia, 10:00–18:00”) mogą dotyczyć każdego dnia osobno,
 *   więc ich nie używamy. Wyjątek: każda data ma własną godzinę.
 * - **Zmiana czasu:** jak w `time.js`.
 *
 * @param {unknown} text
 * @param {{ now?: Date }} [options]
 * @returns {{ start: string | null, end: string | null, dateStart: string | null, dateEnd: string | null }}
 */
export function parsePolishDateTime(text, { now } = {}) {
  if (typeof text !== 'string' || !text.trim() || text.length > 500) return empty();
  // „2026-12-07 15:00-17:00” to data i przedział godzin, a nie godzina ze strefą -17:00.
  const range = isoTimeRange(text);
  if (range) return parsePolishDateTime(`${range.date}, ${range.from}-${range.to}`);
  // Ujemna strefa bez dwukropka i sekund („10:00-0500”) nie jest ani chwilą, ani przedziałem.
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}-\d{4}$/i.test(text.trim())) return empty();
  const isoMs = parseIso(text);
  if (isoMs !== null) return machineRange(text, null);

  const { tokens, weekdays, invalid, unclearHours } = tokenize(fold(text).replace(/\p{Pd}|−/gu, '-'));
  if (invalid || !expandDayRanges(tokens) || hasDayList(tokens)) return empty();

  const dates = tokens.filter(({ type }) => type === 'date');
  const currentDate = now ? today(now) : null;
  if (dates.length === 1) {
    return singleDate(tokens, dates[0], { currentDate, weekdays, unclearHours });
  }
  return dates.length === 2
    ? dateRange(tokens, dates, { currentDate, unclearHours })
    : empty();
}

/**
 * Termin z pól maszynowych (API, iCal, JSON-LD): ISO 8601 albo sama data. Początek dokładnie
 * o 00:00 jest zwykle znacznikiem „cały dzień”, więc zostawiamy wtedy tylko daty. Jeśli źródło
 * naprawdę podaje północ, adapter powinien przekazać tekst w `dateText`.
 *
 * @param {unknown} startValue
 * @param {unknown} endValue
 */
export function machineRange(startValue, endValue) {
  const range = isoTimeRange(startValue);
  if (range && (endValue === null || endValue === undefined)) {
    return parsePolishDateTime(`${range.date}, ${range.from}-${range.to}`);
  }
  const start = machineValue(startValue);
  const end = machineValue(endValue);
  if (!start) return empty();

  const allDay = start.ms === null || start.time === '00:00';
  if (allDay) {
    // Koniec o północy może, ale nie musi obejmować ten dzień, więc nie używamy go jako daty.
    const unclearEnd = end?.ms !== null && end?.time === '00:00' && end?.date !== start.date;
    const dateEnd = end && !unclearEnd && end.date >= start.date ? end.date : null;
    return { ...empty(), dateStart: start.date, dateEnd };
  }
  const result = { ...empty(), start: msToIso(start.ms), dateStart: start.date };
  if (end?.ms > start.ms) return { ...result, end: msToIso(end.ms), dateEnd: end.date };
  return { ...result, dateEnd: end?.ms === null && end.date >= start.date ? end.date : null };
}

function machineValue(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? makeDate(...text.split('-').map(Number)) : null;
  if (date) return { ms: null, date, time: null };
  const ms = parseIso(text);
  return ms === null ? null : { ms, ...toLocal(ms) };
}

function tokenize(text) {
  const tokens = [];
  const weekdays = new Set();
  let invalid = false;
  let unclearHours = false;
  let hourMode = false;
  let afterHourWord = false;

  TOKEN_PATTERN.lastIndex = 0;
  for (let match; (match = TOKEN_PATTERN.exec(text)); ) {
    const groups = match.groups;
    const isFullDate = groups.isoYear || groups.year || groups.wordMonth;

    if (hourMode && !isFullDate && /^\d/.test(match[0])) {
      HOUR_PATTERN.lastIndex = match.index;
      const hour = HOUR_PATTERN.exec(text);
      if (hour) {
        const time = makeTime(hour[1], hour[2] ?? '00');
        // „18.00-20.10” może oznaczać godzinę 20:10 albo 20 października.
        const maybeDate = !afterHourWord && hour[0].includes('.') && makeDate(2000, hour[2], hour[1]);
        if (maybeDate || time.minutes === null) unclearHours = true;
        tokens.push(time);
        afterHourWord = false;
        TOKEN_PATTERN.lastIndex = HOUR_PATTERN.lastIndex;
        continue;
      }
    }

    const token = readToken(groups);
    if (token.type === 'hourWord') {
      hourMode = true;
      afterHourWord = true;
      continue;
    }
    const keepsHourMode = ['dash', 'to', 'from', 'list', 'ignored'].includes(token.type);
    hourMode = token.dotted || (hourMode && keepsHourMode);
    afterHourWord = false;

    if (token.type === 'weekday') weekdays.add(token.day);
    else if (token.type === 'unclearHour') unclearHours = true;
    else if (token.type === 'invalid') invalid = true;
    else if (token.type !== 'ignored') tokens.push(token);
    if (token.type === 'time' && token.minutes === null) unclearHours = true;
  }
  return { tokens, weekdays, invalid, unclearHours };
}

function readToken(groups) {
  if (groups.isoYear) return makeDateToken(groups.isoYear, groups.isoMonth, groups.isoDay);
  if (groups.year) return makeDateToken(groups.year, groups.month, groups.day);
  if (groups.wordMonth) {
    const month = MONTHS.findIndex((names) => names.includes(groups.wordMonth)) + 1;
    return makeDateToken(groups.wordYear, month, groups.wordDay);
  }
  if (groups.hour) return makeTime(groups.hour, groups.minute);
  if (groups.unclear) return { type: 'invalid' };
  if (groups.left) return readDotted(groups.left, groups.right);
  if (groups.number) return readNumber(Number(groups.number));
  if (groups.word) return readWord(groups.word);
  if (groups.comma) return { type: 'comma' };
  if (groups.dash) return { type: 'dash' };
  if (groups.slash) return { type: 'list' };
  return { type: 'other' };
}

/** Rok zapisany osobno („5 stycznia, 2025”) mógłby być sprzeczny z rokiem, który sami ustalamy. */
function readNumber(value) {
  return value >= 1900 && value <= 2100 ? { type: 'invalid' } : { type: 'number', value };
}

/** „5.12” to data, a „18.30” godzina, o ile nie ma takiej daty. */
function readDotted(left, right) {
  if (makeDate(2000, right, left)) return makeDateToken(undefined, right, left);
  const time = makeTime(left, right);
  return right.length === 2 && time.minutes !== null ? { ...time, dotted: true } : { type: 'invalid' };
}

function readWord(word) {
  const day = WEEKDAYS.findIndex((names) => names.includes(word));
  if (day !== -1) return { type: 'weekday', day };
  if (HOUR_WORDS.test(word)) return { type: 'hourWord' };
  if (IGNORED_WORDS.test(word)) return { type: 'ignored' };
  if (word === 'do') return { type: 'to' };
  if (word === 'od') return { type: 'from' };
  if (LIST_WORDS.test(word)) return { type: 'list' };
  if (VAGUE_WORDS.test(word)) return { type: 'vague' };
  if (OTHER_HOUR_WORDS.test(word)) return { type: 'unclearHour' };
  return { type: 'word' };
}

function makeDateToken(year, month, day) {
  const token = { type: 'date', year: year ? Number(year) : null, month: Number(month), day: Number(day) };
  // Rok 2000 jest przestępny, więc bez podanego roku dopuszczamy 29 lutego.
  return makeDate(token.year ?? 2000, token.month, token.day) ? token : { type: 'invalid' };
}

function makeTime(hour, minute) {
  const [hours, minutes] = [Number(hour), Number(minute)];
  const valid = (hours < 24 && minutes < 60) || (hours === 24 && minutes === 0);
  return { type: 'time', minutes: valid ? hours * 60 + minutes : null };
}

/** Zamienia „1-3 grudnia” na dwie daty. Zwraca `false`, gdy zakres jest niemożliwy. */
function expandDayRanges(tokens) {
  for (let i = 0; i + 2 < tokens.length; i += 1) {
    const [first, separator, date] = tokens.slice(i, i + 3);
    if (first.type !== 'number' || date.type !== 'date' || !isRange(separator)) continue;
    if (first.value < 1 || first.value >= date.day) return false;
    tokens[i] = { ...date, day: first.value };
  }
  return true;
}

/** „1 i 8 grudnia”, „1, 8 grudnia” albo „1-2-3 grudnia” to kilka terminów. */
function hasDayList(tokens) {
  return tokens.some(({ type }, i) => (
    type === 'date' && tokens[i - 2]?.type === 'number'
      && (isListSeparator(tokens[i - 1]) || isRange(tokens[i - 1]))
  ));
}

function isRange(token) {
  return token?.type === 'dash' || token?.type === 'to';
}

function isListSeparator(token) {
  return token?.type === 'comma' || token?.type === 'list';
}

function singleDate(tokens, token, { currentDate, weekdays, unclearHours }) {
  const date = resolveDate(token, currentDate);
  if (!date) return empty();
  if (weekdays.size === 1 && !weekdays.has(weekday(date))) return empty();
  if (tokens[tokens.indexOf(token) - 1]?.type === 'to') return { ...empty(), dateEnd: date };

  const result = { ...empty(), dateStart: date };
  if (unclearHours || weekdays.size > 1) return result;
  const [startMinutes, endMinutes] = readHours(tokens);
  return addTimes(result, startMinutes, endMinutes);
}

/** @returns {[number | null, number | null]} minuty początku i końca */
function readHours(tokens) {
  const times = tokens.filter(({ type }) => type === 'time');
  const index = tokens.indexOf(times[0]);
  const before = tokens[index - 1]?.type;
  const after = tokens.slice(index + 1);
  if (times.length === 0 || times.length > 2 || before === 'to' || before === 'vague') return [null, null];

  if (times.length === 1) {
    const listed = (isListSeparator(after[0]) && after[1]?.type === 'number')
      || (isListSeparator(tokens[index - 1]) && tokens[index - 2]?.type === 'number');
    return [listed ? null : times[0].minutes, null];
  }
  return isRange(after[0]) && after[1] === times[1] ? [times[0].minutes, times[1].minutes] : [null, null];
}

function addTimes(result, startMinutes, endMinutes) {
  const start = startMinutes === null ? null : toIso(result.dateStart, minutesToTime(startMinutes));
  if (!start) return result;
  if (endMinutes === null) return { ...result, start };

  const overnight = endMinutes <= startMinutes;
  const total = overnight ? endMinutes + DAY_MINUTES : endMinutes;
  const allowed = endMinutes !== startMinutes && (!overnight || total - startMinutes <= MAX_OVERNIGHT_MINUTES);
  const endDate = addDays(result.dateStart, Math.floor(total / DAY_MINUTES));
  const end = allowed ? toIso(endDate, minutesToTime(total % DAY_MINUTES)) : null;
  if (!end || parseIso(end) <= parseIso(start)) return { ...result, start };
  return { ...result, start, end, dateEnd: endDate };
}

function dateRange(tokens, [first, second], { currentDate, unclearHours }) {
  const firstIndex = tokens.indexOf(first);
  const secondIndex = tokens.indexOf(second);
  const between = tokens.slice(firstIndex + 1, secondIndex);
  const middle = between.slice(0, -1).filter(({ type }) => type !== 'comma');
  const isSingleRange = isRange(between.at(-1)) && tokens[firstIndex - 1]?.type !== 'to'
    && middle.every(({ type }) => type === 'time') && middle.length <= 1;
  const [dateStart, dateEnd] = resolveRange(first, second, currentDate);
  if (!isSingleRange || !dateStart || !dateEnd || dateStart > dateEnd) return empty();

  const result = { ...empty(), dateStart, dateEnd };
  const times = tokens.filter(({ type }) => type === 'time');
  const after = tokens.slice(secondIndex + 1).filter(({ type }) => type !== 'comma');
  const startMinutes = middle[0]?.minutes ?? null;
  if (unclearHours || startMinutes === null || startMinutes === DAY_MINUTES) return result;

  const start = toIso(dateStart, minutesToTime(startMinutes));
  if (!start) return result;
  if (times.length === 1) return { ...result, start };
  if (times.length > 2 || after[0] !== times[1]) return result;

  const endMinutes = times[1].minutes;
  const endDate = addDays(dateEnd, Math.floor(endMinutes / DAY_MINUTES));
  const end = toIso(endDate, minutesToTime(endMinutes % DAY_MINUTES));
  return end && parseIso(end) > parseIso(start)
    ? { ...result, start, end, dateEnd: endDate }
    : { ...result, start };
}

function withYear({ month, day }, year) {
  return makeDate(year, month, day);
}

function resolveDate(token, currentDate) {
  if (token.year) return withYear(token, token.year);
  if (!currentDate) return null;
  const year = Number(currentDate.slice(0, 4));
  return [year - 1, year, year + 1]
    .map((candidate) => withYear(token, candidate))
    .find((date) => {
      const days = date && diffDays(currentDate, date);
      return date && days >= -RECENT_PAST_DAYS && days <= MAX_FUTURE_DAYS;
    }) ?? null;
}

/** @returns {[string | null, string | null]} */
function resolveRange(first, second, currentDate) {
  const firstIsLater = first.month * 100 + first.day > second.month * 100 + second.day;
  if (first.year && !second.year) {
    return [withYear(first, first.year), withYear(second, first.year + (firstIsLater ? 1 : 0))];
  }
  const end = resolveDate(second, currentDate);
  if (first.year || !end) return [first.year && withYear(first, first.year), end];
  return [withYear(first, Number(end.slice(0, 4)) - (firstIsLater ? 1 : 0)), end];
}
