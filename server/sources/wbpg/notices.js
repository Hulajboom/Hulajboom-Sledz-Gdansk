/** Komunikaty o zmianie godzin lub zamknięciu filii. W razie wątpliwości uznajemy, że obowiązują. */
import { parsePolishDateTime } from '../../core/polishDate.js';
import { fold } from '../../core/text.js';
import { addDays, makeDate, today } from '../../core/time.js';
import { namePatterns } from './branches.js';

/** Najdłuższy zakres dat w aplikacji. */
const HORIZON_DAYS = 31;

const MONTHS = [
  'stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca',
  'lipca', 'sierpnia', 'wrzesnia', 'pazdziernika', 'listopada', 'grudnia',
];
const DAY_LIST = '\\d{1,2}\\.?(?:\\s*(?:[-–—,/]|i|oraz|do)\\s*\\d{1,2}\\.?)*';
const DATES = new RegExp([
  '(?<iso>\\d{4}-\\d{2}-\\d{2})(?!\\d)',
  `(?<![\\d.:])(?<days>${DAY_LIST})\\s*(?<month>${MONTHS.join('|')})(?:\\s*(?<year>20\\d{2}))?`,
  '(?<![\\d.:/])(?:(?<firstDay>\\d{1,2})\\s*[-–—]\\s*)?(?<day>\\d{1,2})[./](?<number>\\d{1,2})(?:[./](?<fullYear>\\d{4}))?(?![\\d:])',
].join('|'), 'g');
/** Godziny, które po usunięciu nie mogą udawać dat („czynna od 10.12” staje się terminem nieznanym). */
const HOURS = /\b(?:godz\w*\.?(?:\s+od)?|czynn\w+ (?:od|do))\s*\d{1,2}[.:]\d{2}(?![.\d])(?:\s*(?:[-–—]|do)\s*\d{1,2}[.:]\d{2}(?![.\d]))?|\b\d{1,2}[.:]00\b/g;
const OPEN_ENDED = new RegExp(
  `\\b(?:do odwolania|bezterminowo|na stale|do konca|(?:od|do) (?:poczatku |polowy )?(?:${MONTHS.join('|')}))\\b`,
);

/**
 * Wszystkie dni podane w tekście. Brakujący rok ustala `parsePolishDateTime`.
 * @param {string} text
 * @param {Date} now
 * @returns {{ date: string, hasYear: boolean, single: boolean, before: string, after: string }[]}
 */
export function findDates(text, now) {
  const folded = fold(text).replace(HOURS, ' ');
  return [...folded.matchAll(DATES)].flatMap((match) => {
    const { iso, days, month, year, firstDay, day, number, fullYear } = match.groups;
    const monthNumber = month ? MONTHS.indexOf(month) + 1 : Number(number);
    const knownYear = year ?? fullYear;
    const dayNumbers = (days ?? [firstDay, day].filter(Boolean).join(' ')).match(/\d+/g) ?? [];
    const dates = iso
      ? [makeDate(...iso.split('-').map(Number))]
      : dayNumbers.map((value) => (knownYear
        ? makeDate(Number(knownYear), monthNumber, Number(value))
        : parsePolishDateTime(`${value} ${MONTHS[monthNumber - 1]}`, { now }).dateStart));
    return dates.filter(Boolean).map((date) => ({
      date,
      hasYear: Boolean(iso || knownYear),
      single: dates.length === 1,
      before: folded.slice(0, match.index),
      after: folded.slice(match.index + match[0].length),
    }));
  });
}

/**
 * Okres od najwcześniejszej do najpóźniejszej daty z tekstu. `null` w polu oznacza brak granicy:
 * „do odwołania”, „od czerwca”, „od 5 grudnia” bez końca, „do 5 grudnia” bez początku.
 * Przy „od 5 września” bez roku nie wiadomo, czy to już minęło, więc początek też jest nieznany.
 *
 * @returns {{ start: string | null, end: string | null } | null} `null`, gdy w tekście nie ma dat
 */
function textPeriod(text, now) {
  const dates = findDates(text, now);
  const folded = fold(text);
  if (dates.length === 0) {
    // „W 1945 roku bibliotekę zamknięto” to historia, ale „od 2025 nieczynna” już nie.
    const years = [...folded.matchAll(/(?<!\d)(?:1[5-9]|20)\d{2}(?!\d)/g)].map(([year]) => year);
    const isHistory = years.length > 0 && !/\bod\b/.test(folded) && !OPEN_ENDED.test(folded)
      && years.every((year) => year < today(now).slice(0, 4));
    return isHistory ? { start: `${years[0]}-01-01`, end: `${years.at(-1)}-12-31` } : null;
  }

  const sorted = dates.map(({ date }) => date).sort();
  const opening = dates.find(({ single, before, after }) => (
    single && /\bod(?: dnia)?\s*$/.test(before)
      && !/^[\s,]*(?:r\b\.?|roku)?\s*(?:\([^)]*\))?[\s,]*(?:do\b|[-–—])/.test(after)
  ));
  const onlyEnd = dates.length === 1 && /\b(?:do|az do)(?: dnia)?\s*$/.test(dates[0].before);
  const unknownStart = onlyEnd || (opening && !opening.hasYear);
  return {
    start: unknownStart ? null : sorted[0],
    end: opening || OPEN_ENDED.test(folded) ? null : sorted.at(-1),
  };
}

/**
 * Daty z tekstu mają pierwszeństwo przed polami strony, bo pole może być datą publikacji.
 * Koniec to najpóźniejsza ze znanych dat. Bez dat w tekście brak „daty zakończenia” oznacza,
 * że komunikat nadal obowiązuje. Bez żadnych dat też tak zakładamy.
 *
 * @param {string} text
 * @param {{ date?: string | null, dateEnd?: string | null }} fields
 * @param {Date} now
 * @returns {'ended' | 'active' | 'later'} `active` = trwa albo zacznie się w ciągu 31 dni
 */
export function noticeStatus(text, { date = null, dateEnd = null }, now) {
  const period = textPeriod(text, now);
  const start = period ? period.start : date;
  let end = dateEnd;
  if (period) end = period.end && [period.end, date, dateEnd].filter(Boolean).sort().at(-1);

  const currentDate = today(now);
  if (end && end < currentDate) return 'ended';
  return start && start > addDays(currentDate, HORIZON_DAYS) ? 'later' : 'active';
}

const LIBRARY = '\\b(?:bibliote\\w+|fili(?:a|i|e|o)|placowk\\w+|punkt|wypozyczaln\\w+|czyteln\\w+)\\b';
const HOURS_OF_WORK = 'godzin\\w* (?:otwarcia|pracy|dzialania|funkcjonowania)';
const CLOSURES = [
  '\\bnieczynn\\w+',
  '\\bnie bedzie czynn\\w+',
  `${LIBRARY}.{0,80}\\b(?:zamkniet\\w+|zamykamy|bedzie czynn\\w+|czynn\\w+ (?:bedzie|tylko|krocej|dluzej|wyjatkowo))`,
  `\\b(?:zmian\\w*|zmienion\\w+|skrocon\\w+|wydluzon\\w+|now\\w+|inn\\w+) ${HOURS_OF_WORK}`,
  `\\b${HOURS_OF_WORK}\\b.{0,60}\\b(?:w okresie|w dniu|w dniach|swiat|swieta|swieteczn\\w+|wakac\\w+|feri\\w+)`,
  '\\bprzerw\\w+ (?:[\\w-]+ )?(?:w pracy|w dzialaniu|w dzialalnosci|w funkcjonowaniu)',
  '\\bprzerwa (?:swiateczn|noworoczn|urlopow|wakacyjn|techniczn|remontow)\\w*',
  '\\b(?:w czasie|z powodu|ze wzgledu na) (?:remont|awari|inwentaryzacj|urlop)\\w*',
  '\\bzawiesz\\w+ dzialalnosc',
];
const CLOSURE = new RegExp(CLOSURES.join('|'));
const LIBRARY_WORD = new RegExp(LIBRARY);

/** Czy wiersz mówi o zamknięciu albo zmianie godzin. */
export function isClosureLine(line) {
  return CLOSURE.test(fold(line));
}

const EVENT_WORD = /\b(?:spotkani|warsztat|koncert|spektakl|zajeci|wyklad|seans|film|klub|dkk\b|wystaw|wernisaz|teatr|gry\b|gier\b|planszow|konsultacj|konwersacj|premier|lekcj|spacer|konkurs|quiz|bajk|czytani)/;
const CERTAIN_NOTICE = new RegExp(`${LIBRARY}.{0,80}\\b(?:nieczynn\\w+|nie bedzie czynn\\w+|bedzie zamkniet\\w+)`);
const NOTICE_TITLES = new RegExp([
  CLOSURE.source,
  `\\b${HOURS_OF_WORK}`,
  `^\\W*(?:biblioteka|filia)\\b.*\\bw (?:okresie|dniu|dniach|swieta|wigilie|sylwestra|wakacje|ferie)\\b`,
  `\\b(?:remont|inwentaryzacja|awaria)\\b.*${LIBRARY}`,
].join('|'));
/** Cały tytuł nic nie mówi, więc o rodzaju wpisu decyduje treść. */
const VAGUE_TITLE = /^\W*(?:(?:wazn[aey]|pilne|pilna)\W+)?(?:informacj[ae]|komunikat|uwaga|ogloszenie|drodzy czytelnicy|szanowni czytelnicy)(?: dla czytelnikow)?\W*$/;

/**
 * @param {string} title
 * @returns {'notice' | 'vague' | null} `null` dla zwykłego wydarzenia, także takiego jak
 *   „Godziny otwarcia wyobraźni – warsztaty”
 */
export function noticeKind(title) {
  const text = fold(title);
  if (VAGUE_TITLE.test(text)) return 'vague';
  if (CERTAIN_NOTICE.test(text)) return 'notice';
  return NOTICE_TITLES.test(text) && !EVENT_WORD.test(text) ? 'notice' : null;
}

const ALL_BRANCHES = /\b(?:wszystk\w+|calej sieci) (?:\w+ )?(?:fili\w*|bibliote\w+|placow\w+)|\b(?:nasze|naszych|naszej sieci) (?:filie|filii|biblioteki|bibliotek|placowki|placowek)\b/;
const PLURAL = /\b(?:bibliotek(?:ach|om|ami)?|fili(?:ach|om|ami)|placow(?:kach|kom|ek))\b/;

/**
 * Których filii dotyczy tekst. Suma linków i nazw, bo mogą wskazywać różne filie.
 *
 * @param {string} text
 * @param {string[]} linked adresy z linku „Filia” albo adres filii, na której stronie jest tekst
 * @param {{ url: string, title: string | null }[]} known wszystkie wpisy z sitemapy; `title` to
 *   `null`, gdy nie udało się pobrać strony
 * @returns {string[] | null} `null` = wszystkie (tekst tak mówi albo nie wiadomo które)
 */
export function affectedBranches(text, linked, known) {
  const folded = fold(text);
  if (ALL_BRANCHES.test(folded)) return null;
  const named = known.filter(({ title }) => {
    if (!title) return false;
    const { name, tail } = namePatterns(title);
    return name.test(folded) || tail.test(folded);
  });
  const urls = new Set(known.map(({ url }) => url));
  const found = new Set([...linked.filter((url) => urls.has(url)), ...named.map(({ url }) => url)]);
  // „Godziny otwarcia bibliotek…” z jedną rozpoznaną nazwą może dotyczyć też innych filii.
  if (found.size === 0 || (PLURAL.test(folded) && found.size === 1 && linked.length === 0)) return null;
  return [...found];
}

/**
 * @typedef {object} Notice
 * @property {string} url strona, na której jest komunikat
 * @property {string} text
 * @property {'ended' | 'active' | 'later'} status
 * @property {string[] | null} branches `null` = wszystkie
 */

/**
 * Szuka komunikatów w czterech miejscach: na liście wydarzeń, w kafelkach na stronach filii
 * (lista pomija wpisy, które zaczęły się przed dziś), w tekście stron filii i w opisach
 * zwykłych wydarzeń. W ostatnim przypadku samo wydarzenie zostaje.
 *
 * @param {object} data
 * @param {import('./pages.js').EventBox[]} data.boxes pozycje z listy
 * @param {Map<string, import('./pages.js').BranchPage | null>} data.branchPages `null` = nieudane
 * @param {Map<string, import('./pages.js').EventPage | null>} data.eventPages
 * @param {Date} data.now
 * @returns {Notice[]}
 */
export function findNotices({ boxes, branchPages, eventPages, now }) {
  const known = [...branchPages].map(([url, page]) => ({ url, title: page?.title ?? null }));
  const notices = [];

  for (const { box, branches } of noticeBoxes({ boxes, branchPages }).values()) {
    const page = eventPages.get(box.url) ?? null;
    const lines = page ? [...page.intro, ...page.body] : [];
    const isOther = noticeKind(box.title) === 'vague' && lines.length > 0 && !lines.some(isClosureLine);
    if (isOther) continue;

    const closures = lines.filter(isClosureLine);
    const fields = page?.date ? page : box;
    notices.push({
      url: box.url,
      text: box.title,
      status: noticeStatus([box.title, ...lines].join('\n'), fields, now),
      branches: affectedBranches(
        [box.title, ...(page?.intro ?? []), ...closures].join('\n'),
        [...branches, ...(page?.branches ?? [])],
        known,
      ),
    });
  }

  for (const [url, page] of branchPages) {
    for (const line of page?.lines.filter(isClosureLine) ?? []) {
      const general = affectedBranches(line, [url], known) === null;
      notices.push({ url, text: line, status: noticeStatus(line, {}, now), branches: general ? null : [url] });
    }
  }

  for (const [url, page] of eventPages) {
    if (!page || noticeKind(page.title)) continue;
    const lines = [...page.intro, ...page.body]
      .filter((line) => isClosureLine(line) && LIBRARY_WORD.test(fold(line)));
    for (const line of lines) {
      notices.push({
        url,
        text: line,
        status: noticeStatus(line, {}, now),
        branches: affectedBranches(line, page.branches, known),
      });
    }
  }
  return notices;
}

/**
 * Kafelki komunikatów z listy i stron filii, każdy adres raz. `branches` to filie, na których
 * stronach jest dany komunikat.
 */
function noticeBoxes({ boxes, branchPages }) {
  /** @type {Map<string, { box: import('./pages.js').EventBox, branches: string[] }>} */
  const found = new Map();
  const add = (box, branch) => {
    if (!noticeKind(box.title)) return;
    const item = found.get(box.url) ?? { box, branches: [] };
    // Zakres dat jest tylko w kafelkach na stronach filii.
    if (!item.box.dateEnd && box.dateEnd) item.box = box;
    if (branch && !item.branches.includes(branch)) item.branches.push(branch);
    found.set(box.url, item);
  };
  for (const box of boxes) add(box, null);
  for (const [url, page] of branchPages) for (const box of page?.boxes ?? []) add(box, url);
  return found;
}

/**
 * Adresy komunikatów, których treść trzeba pobrać. Pomijamy tylko te, których zakres dat
 * w kafelku na pewno minął.
 *
 * @param {Pick<Parameters<typeof findNotices>[0], 'boxes' | 'branchPages' | 'now'>} data
 * @returns {string[]}
 */
export function noticeUrls({ boxes, branchPages, now }) {
  return [...noticeBoxes({ boxes, branchPages }).values()]
    .filter(({ box }) => !(box.dateEnd && box.dateEnd < today(now)))
    .map(({ box }) => box.url);
}

/**
 * @param {Notice[]} notices
 * @returns {(url: string) => boolean} czy nie można ufać godzinom tej filii
 */
export function makeHoursCheck(notices) {
  const active = notices.filter(({ status }) => status === 'active');
  const all = active.some(({ branches }) => branches === null);
  const urls = new Set(active.flatMap(({ branches }) => branches ?? []));
  return (url) => all || urls.has(url);
}
