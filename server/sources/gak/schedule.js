import { fold } from '../../core/text.js';
import { addDays, diffDays, isValidDate, isValidTime, makeDate, weekday } from '../../core/time.js';

/**
 * Terminy z tekstów GAK. Czyste funkcje. Cały tekst musi pasować do jednego ze znanych
 * zapisów. Inaczej wynikiem jest `null` i nie zgadujemy, bo zła data wyśle kogoś pod
 * zamknięte drzwi.
 */

/** Terminy z reguły tworzymy najwyżej tyle dni naprzód. */
const MAX_GENERATED_DAYS = 31;
/** „28 grudnia, 4 stycznia 2027”: cofamy rok tylko przy małej różnicy miesięcy. */
const MAX_YEAR_CHANGE_MONTHS = 6;
/** Stałe święta (MM-DD). Nie tworzymy w nie terminów z reguły, nawet gdy strona o nich milczy. */
const PUBLIC_HOLIDAYS = new Set([
  '01-01', '01-06', '05-01', '05-03', '08-15', '11-01', '11-11', '12-24', '12-25', '12-26',
]);

const MONTHS = [
  'stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca',
  'lipca', 'sierpnia', 'wrzesnia', 'pazdziernika', 'listopada', 'grudnia',
];
/** Od niedzieli, jak w `weekday()`. */
const WEEKDAYS = [
  ['niedziela', 'niedziele', 'niedzieli'],
  ['poniedzialek', 'poniedzialki', 'poniedzialku'],
  ['wtorek', 'wtorki', 'wtorku'],
  ['sroda', 'srode', 'srody'],
  ['czwartek', 'czwartki', 'czwartku'],
  ['piatek', 'piatki', 'piatku'],
  ['sobota', 'sobote', 'soboty'],
];

const MONTH = `(?:${MONTHS.join('|')})(?![a-z])`;
const YEAR = '20\\d{2}(?!\\d)';
const DAY_NAME = `(?:${WEEKDAYS.flat().join('|')})(?![a-z])`;
const SEPARATOR = '(?:\\s*,\\s*|\\s+(?:i|oraz)\\s+)';
const ONE_DATE = `\\d{1,2} ${MONTH}(?: ${YEAR}(?: r\\b\\.?)?)?`;
/** „7 i 14 grudnia 2026”: dni z jednym miesiącem i rokiem. */
const GROUP = `(?<!\\d)\\d{1,2}(?:${SEPARATOR}\\d{1,2})* ${MONTH}(?: ${YEAR}(?: r\\b\\.?)?)?`;
const DATE_LIST = `${GROUP}(?:${SEPARATOR}${GROUP})*`;
const DATE_RANGE = `(?:od )?(\\d{1,2})(?: (${MONTH}))?(?: (${YEAR}))?(?: ?- ?| do )(\\d{1,2}) (${MONTH})(?: (${YEAR}))?`;
const TIME = '\\d{1,2}(?:[:.]\\d{2})?';
const TIME_RANGE = `${TIME}(?: ?- ?${TIME})?`;

const GROUP_PATTERN = new RegExp(GROUP, 'g');
const LIST_WHEN = new RegExp(`^(${DATE_LIST})(?: \\((${DAY_NAME})\\))?(?:,? (.+))?$`);
const RANGE_WHEN = new RegExp(`^${DATE_RANGE}(?:,? (.+))?$`);
const TIMES = new RegExp(`^((?:w )?godz(?:inach|\\.)? ?)?(${TIME_RANGE}(?:${SEPARATOR}${TIME_RANGE})*)$`);
/** Godziny nie da się ustalić, ale sama data jest pewna. */
const UNCLEAR_TIME = new RegExp(`^(?:rozne godziny|(?:od|do) (?:godz\\. ?)?${TIME}|wernisaz:? (?:godz\\. ?)?${TIME})$`);
/** „6 października 2026 i w każdy pierwszy wtorek miesiąca, …”: pewna jest tylko podana data. */
const PLUS_SERIES = new RegExp(`^(?:i|oraz) w kazd[yae] (?:pierwsz[yae] )?${DAY_NAME}`);
const RULE = new RegExp(
  '^(?:(?:treningi|zajecia|spotkania|warsztaty) (?:beda sie odbywac|odbywaja sie) )?(?:w )?'
  + `kazd[yae] (${DAY_NAME})(?: od (${ONE_DATE}))?(?: do (${ONE_DATE}))?,? (.+)$`,
);
const SOMETIMES_LONGER = new RegExp(` \\(czasem do ${TIME}\\)$`);
const EXHIBITION = new RegExp(`^(?:od (${ONE_DATE}) )?do (${ONE_DATE})(?:,? (.+))?$`);
const WEEKDAY_HOURS = new RegExp(`^od (${DAY_NAME}) do (${DAY_NAME}), (.+)$`);

/**
 * Wzmianka o miesiącu, także bez dnia („w listopadzie”). Tekst po `fold()`, w którym „mają”
 * wygląda jak „maja”, więc „maja” liczy się tylko po liczbie, „od” albo „do”.
 */
export const MONTH_WORD = /\b(?:stycz(?:en|ni)|lut(?:y|ego|ym)\b|marc[au]|marzec|kwie(?:cien|tni)|maju?\b|(?<=(?:\d|\bod|\bdo) )maja\b|czerw(?:iec|c[au])|lip(?:iec|c[au])|sierp(?:ien|ni)|wrzes(?:ien|ni)|pazdziern|listopad|grud(?:zien|ni))/;
const ANY_DAY_NAME = new RegExp(`\\b${DAY_NAME}`);

/** Te słowa mogą oznaczać przerwę lub zmianę terminu cyklu. */
const EXCEPTION = /wyjatk|\boprocz\b|\bpoza\b|przerw|\bnie (?:odb|ma\b|bedzie|beda|spotyka|dziala|prowadz)|odwol|zawies|zamiast|przenies|przeloz|przesun|zmian\w* termin|\bswi[ae]t(?:a|o|ami|ach|eczn\w+)?\b|wigili|sylwestr|nowy rok|\bferi[ei]|wakac|nieczynn|zamkni|niektor|wybran|\bco drug/;
/** Zdanie o wyjątku rozumiemy tylko wtedy, gdy poza datami ma wyłącznie te słowa. */
const EXCEPTION_WORDS = new Set((
  'z wyjatkiem oprocz poza przerwa swiateczna w we dnia dniu dni dniach nie odbedzie odbeda sie '
  + 'trening treningi spotkanie spotkania zajecia warsztaty jest sa odwolane odwolany odwolana i oraz'
).split(' '));

/**
 * @typedef {{ days: number[], month: number, year: number | null }} DateGroup
 * @typedef {{ start: string, end: string | null }} Times godziny `HH:MM`
 * @typedef {{ weekday: number, from: string | null, until: string | null, times: Times | null }} Rule
 */

/** Tekst do porównań: bez diakrytyków, z jednym rodzajem myślnika i bez kropki na końcu. */
export function plain(text) {
  return fold(text ?? '').replace(/\p{Pd}|−/gu, '-').replace(/\s+/g, ' ').trim().replace(/[.,;]+$/, '');
}

/**
 * Wszystkie daty słowne z tekstu, w kolejności zapisu.
 * @param {string} text po `plain()`
 * @returns {DateGroup[]}
 */
export function findDates(text) {
  return [...text.matchAll(GROUP_PATTERN)].map(([group]) => {
    const [, days, month, year] = new RegExp(`^(.+?) (${MONTH})(?: (${YEAR}))?`).exec(group);
    return { days: days.match(/\d+/g).map(Number), month: monthNumber(month), year: year ? Number(year) : null };
  });
}

/**
 * Ustala rok każdej daty. Niepewna data to `null`.
 *
 * - Rok na końcu listy dotyczy też wcześniejszych dat. Gdy miesiąc jest późniejszy niż
 *   następny na liście, data należy do poprzedniego roku (przełom roku, do 6 miesięcy różnicy).
 * - Bez roku na liście używamy `anchor`, czyli pełnej daty z pola „data”. Na liście musi być
 *   ten sam dzień i miesiąc. Wtedy daty od tego dnia do końca roku mają ten sam rok.
 *
 * @param {DateGroup[]} groups
 * @param {string | null} [anchor] `YYYY-MM-DD`
 * @param {DateGroup[]} [context] lista, na której szukamy `anchor` (domyślnie `groups`)
 * @returns {(string | null)[]}
 */
export function resolveDates(groups, anchor = null, context = groups) {
  const anchored = anchor !== null && context.some(({ days, month, year }) => (
    year === null && days.some((day) => makeDate(anchor.slice(0, 4), month, day) === anchor)
  ));
  const dates = [];
  let next = null;
  for (const { days, month, year: stated } of groups.toReversed()) {
    const year = stated ?? (next && yearBefore(month, next));
    dates.unshift(...days.map((day) => {
      if (year) return makeDate(year, month, day);
      const date = anchored && !next ? makeDate(anchor.slice(0, 4), month, day) : null;
      return date && date >= anchor ? date : null;
    }));
    next = year ? { month, year } : null;
  }
  return dates;
}

function yearBefore(month, next) {
  if (month <= next.month) return next.year;
  return 12 - month + next.month <= MAX_YEAR_CHANGE_MONTHS ? next.year - 1 : null;
}

/**
 * Jedna lub kilka godzin („17:30–18:30 oraz 19:00–20:00”). Sama godzina bez minut albo zapis
 * z kropką wymaga słowa „godz.”, bo „10.12” to też data.
 *
 * @param {string} text po `plain()`
 * @returns {Times[]} pusta lista, gdy godzina jest niejasna
 */
export function readTimes(text) {
  const [, label, list] = TIMES.exec(text) ?? [];
  if (!list) return [];
  const times = list.match(new RegExp(TIME_RANGE, 'g')).map((range) => {
    const [start, end = null] = range.split(/ ?- ?/).map((time) => readTime(time, Boolean(label)));
    return { start, end };
  });
  const valid = times.every(({ start, end }, index) => (
    isValidTime(start) && (end === null || isValidTime(end))
      && times.findIndex((other) => other.start === start) === index
  ));
  return valid ? times : [];
}

/** @returns {string} `HH:MM`, a przy niejasnym zapisie pusty tekst, którego `isValidTime` nie przyjmie */
function readTime(text, labelled) {
  if (!labelled && !text.includes(':')) return '';
  const [hour, minute = '00'] = text.split(/[:.]/);
  return `${hour.padStart(2, '0')}:${minute}`;
}

/**
 * Odczytuje wartość „Kiedy:”.
 *
 * @param {string} value
 * @returns {{ kind: 'dates', groups: DateGroup[], weekday: number | null, times: Times[] }
 *   | { kind: 'range', groups: DateGroup[], plain: boolean } | null}
 *   `plain` = po zakresie dat nie ma nic oprócz godzin
 */
export function readWhen(value) {
  const text = plain(value);
  const range = RANGE_WHEN.exec(text);
  if (range) {
    const [, firstDay, firstMonth, firstYear, , lastMonth, lastYear, rest] = range;
    const lastDay = Number(range[4]);
    const month = monthNumber(lastMonth);
    const year = lastYear ? Number(lastYear) : null;
    const first = firstMonth
      ? { days: [Number(firstDay)], month: monthNumber(firstMonth), year: firstYear ? Number(firstYear) : null }
      : { days: [Number(firstDay)], month, year };
    // „4 2026-6 grudnia” nie jest datą.
    if (firstYear && !firstMonth) return null;
    return {
      kind: 'range',
      groups: [first, { days: [lastDay], month, year }],
      plain: !rest || readTimes(rest).length > 0 || UNCLEAR_TIME.test(rest),
    };
  }

  const [, list, dayName, rest = ''] = LIST_WHEN.exec(text) ?? [];
  if (!list) return null;
  const times = readTimes(rest);
  if (rest && times.length === 0 && !UNCLEAR_TIME.test(rest) && !PLUS_SERIES.test(rest)) return null;
  return { kind: 'dates', groups: findDates(list), weekday: dayName ? dayNumber(dayName) : null, times };
}

/**
 * Łączy daty z godzinami. Data sprzeczna z podanym dniem tygodnia odpada. Kilka godzin
 * rozdzielamy na osobne terminy tylko przy jednej dacie. Przy kilku nie wiadomo, która
 * godzina do której należy, więc godziny nie ma.
 *
 * @param {(string | null)[]} dates
 * @param {{ weekday?: number | null, times: Times[] }} when
 * @returns {{ date: string, start: string | null, end: string | null }[]}
 */
export function combine(dates, { weekday: day = null, times }) {
  const known = [...new Set(dates)].filter((date) => date !== null && (day === null || weekday(date) === day));
  const linked = times.length === 1 || dates.length === 1 ? times : [];
  return known.flatMap((date) => (
    linked.length > 0
      ? linked.map(({ start, end }) => ({ date, start, end }))
      : [{ date, start: null, end: null }]
  ));
}

/**
 * Reguła cyklu: „[Treningi będą się odbywać] w każdą środę [od DATY] [do DATY] w godzinach
 * 18:00–20:00 [(czasem do 21:00)]”. Dopisek o dłuższym spotkaniu oznacza nieznany koniec.
 * Innych reguł („w każdy pierwszy wtorek miesiąca”, „co drugi poniedziałek”, „wtorki,
 * 12:00–14:00”) nie obsługujemy.
 *
 * @param {string} sentence
 * @returns {Rule | null}
 */
export function readRule(sentence) {
  const [, dayName, fromText, untilText, rest] = RULE.exec(plain(sentence)) ?? [];
  if (!dayName) return null;

  const texts = [fromText, untilText].filter(Boolean);
  const dates = resolveDates(texts.flatMap(findDates));
  if (dates.includes(null)) return null;
  const until = untilText ? dates.at(-1) : null;
  const from = fromText ? dates[0] : null;

  const times = readTimes(rest.replace(SOMETIMES_LONGER, ''));
  const [time] = times.length === 1 ? times : [null];
  return {
    weekday: dayNumber(dayName),
    from,
    until,
    times: time && SOMETIMES_LONGER.test(rest) ? { ...time, end: null } : time,
  };
}

/**
 * Tworzy terminy z reguły, o ile wszystko jest pewne: dzień tygodnia, początek, koniec
 * i godzina, każdy wyjątek na stronie jest zrozumiały, a poza regułą i wyjątkami nie ma
 * wzmianek o dniach tygodnia ani miesiącach. Pomija wyjątki i stałe święta. Nie wychodzi
 * poza podany koniec ani 31 dni od dziś.
 *
 * @param {Rule} rule
 * @param {object} context
 * @param {string | null} context.anchor data z pola „data”. Jest początkiem cyklu, gdy reguła
 *   go nie podaje, a dzień tygodnia się zgadza
 * @param {string[]} context.sentences cały tekst strony bez pola „data”
 * @param {string} context.today `YYYY-MM-DD`
 * @returns {{ dates: string[], reason: string | null }}
 */
export function generateDates(rule, { anchor, sentences, today }) {
  const nothing = (reason) => ({ dates: [], reason });
  if (!rule.until) return nothing('RULE_WITHOUT_END');
  if (!rule.times) return nothing('RULE_WITHOUT_CLEAR_TIME');
  const from = rule.from ?? (anchor && weekday(anchor) === rule.weekday ? anchor : null);
  if (!from) return nothing('RULE_WITHOUT_START');
  const isException = readExceptions(sentences);
  if (!isException) return nothing('UNCLEAR_EXCEPTION');
  if (sentences.some(isOtherSchedule)) return nothing('OTHER_SCHEDULE');

  const limit = addDays(today, MAX_GENERATED_DAYS);
  const last = rule.until < limit ? rule.until : limit;
  const dates = [];
  for (let date = from > today ? from : today; date <= last; date = addDays(date, 1)) {
    const skipped = weekday(date) !== rule.weekday || PUBLIC_HOLIDAYS.has(date.slice(5)) || isException(date);
    if (!skipped) dates.push(date);
  }
  return { dates, reason: null };
}

function isOtherSchedule(sentence) {
  const text = plain(sentence);
  const isRule = readRule(text.replace(/^kiedy: /, '')) !== null;
  return !isRule && !EXCEPTION.test(text) && (ANY_DAY_NAME.test(text) || MONTH_WORD.test(text));
}

/**
 * Czyta wyjątki z całej strony. Data bez roku wyklucza ten dzień w każdym roku. Zakres
 * („przerwa od 21 grudnia 2026 do 3 stycznia 2027”) musi mieć pewny rok.
 *
 * @param {string[]} sentences
 * @returns {((date: string) => boolean) | null} `null`, gdy choć jednego wyjątku nie rozumiemy
 */
export function readExceptions(sentences) {
  const ranges = [];
  const groups = [];
  for (const text of sentences.map(plain).filter((sentence) => EXCEPTION.test(sentence))) {
    let clear = true;
    const withoutRanges = text.replace(new RegExp(`(?<!\\d)${DATE_RANGE}`, 'g'), (match) => {
      const { groups: limits } = readWhen(match) ?? { groups: [] };
      const [from, to] = resolveDates(limits);
      if (from && to && from <= to) ranges.push([from, to]);
      else clear = false;
      return ' ';
    });
    const found = findDates(withoutRanges);
    const words = withoutRanges.replace(GROUP_PATTERN, ' ').match(/[\p{L}\d]+/gu) ?? [];
    const hasDates = found.length > 0 || withoutRanges !== text;
    if (!clear || !hasDates || !words.every((word) => EXCEPTION_WORDS.has(word))) return null;
    groups.push(...found);
  }
  return (date) => ranges.some(([from, to]) => from <= date && date <= to) || includesDate(groups, date);
}

/** Czy data jest na liście. Data bez roku pasuje do każdego roku. */
export function includesDate(groups, date) {
  return groups.some(({ days, month, year }) => (
    days.some((day) => makeDate(year ?? date.slice(0, 4), month, day) === date)
  ));
}

/**
 * „Wystawa czynna: [od DATY] do DATY[, od poniedziałku do piątku, godz. 12:00–20:00]”.
 * Inny dopisek o dniach lub godzinach („w dni powszednie do godz. 16:00”) daje `null`, bo
 * bez pełnych godzin wystawa wyglądałaby na otwartą także wtedy, gdy jest zamknięta.
 *
 * @param {string} value
 * @param {string | null} anchor data z pola „data”, używana, gdy tekst nie podaje początku
 * @returns {{ dateStart: string, dateEnd: string, openingHours: object[] | null } | null}
 */
export function readExhibition(value, anchor) {
  const [, fromText, untilText, rest] = EXHIBITION.exec(plain(value)) ?? [];
  if (!untilText) return null;
  const dates = resolveDates([fromText, untilText].filter(Boolean).flatMap(findDates));
  const dateEnd = dates.at(-1);
  const dateStart = fromText ? dates[0] : anchor;
  if (!dateStart || !dateEnd || dateStart > dateEnd) return null;
  const openingHours = rest ? readWeekdayHours(rest) : null;
  return rest && !openingHours ? null : { dateStart, dateEnd, openingHours };
}

function readWeekdayHours(text) {
  const [, first, last, hours] = WEEKDAY_HOURS.exec(text) ?? [];
  const [time, ...others] = hours ? readTimes(hours) : [];
  if (!time?.end || others.length > 0) return null;
  const from = dayNumber(first);
  const count = (dayNumber(last) - from + 7) % 7 + 1;
  return Array.from({ length: count }, (_, index) => (
    { day: (from + index) % 7, open: time.start, close: time.end }
  ));
}

/** Krótki zakres (do 7 dni) obejmuje każdy dzień, więc nie może być cyklem cotygodniowym. */
export function isShortRange(from, to) {
  return isValidDate(from) && isValidDate(to) && from <= to && diffDays(from, to) < 7;
}

function monthNumber(name) {
  return MONTHS.indexOf(name) + 1;
}

function dayNumber(name) {
  return WEEKDAYS.findIndex((names) => names.includes(name));
}
