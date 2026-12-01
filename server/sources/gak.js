import { load } from 'cheerio/slim';
import { categorize } from '../core/classify.js';
import { SourceError } from '../core/errors.js';
import { isFinished } from '../core/filter.js';
import { parsePolishDateTime } from '../core/polishDate.js';
import { fold } from '../core/text.js';
import { addDays, makeDate, today } from '../core/time.js';
import { normalizeUrl } from '../core/values.js';
import {
  combine, findDates, generateDates, includesDate, isShortRange, plain, readExhibition, readRule,
  readTimes, readWhen, resolveDates,
  MONTH_WORD,
} from './gak/schedule.js';

const HOMEPAGE = 'https://gak.gda.pl/';
const CALENDAR_URL = `${HOMEPAGE}kalendarz-wydarzen/`;
const HOST = new URL(HOMEPAGE).host;
const DETAIL_TTL_MS = 12 * 3600_000;
/** Od tego dnia miesiąca pobieramy też następny. */
const NEXT_MONTH_FROM_DAY = 20;
/**
 * Dopuszczamy brak 10% stron wydarzeń, a przy małej liczbie do 2. Nigdy wszystkich. Powyżej
 * progu zgłaszamy błąd, żeby zostały ostatnie dobre dane.
 */
const MAX_FAILED_SHARE = 0.1;
const MIN_ALLOWED_FAILURES = 2;
/** Błędy jednej strony. Inne (odmowa, robots.txt, limit czasu źródła) przerywają pobieranie. */
const PAGE_ERRORS = new Set(['HTTP_STATUS', 'NETWORK', 'TIMEOUT', 'TOO_LARGE', 'TOO_MANY_REDIRECTS', 'BAD_REDIRECT']);
const REFUSALS = new Set([401, 403, 429]);
const MAX_DESCRIPTION = 300;
const MIN_DESCRIPTION = 60;

const CARD_MONTHS = [
  'styczen', 'luty', 'marzec', 'kwiecien', 'maj', 'czerwiec',
  'lipiec', 'sierpien', 'wrzesien', 'pazdziernik', 'listopad', 'grudzien',
];
const AUDIENCE = {
  dzieci: 'dzieci', familijne: 'rodziny', famillijne: 'rodziny', familijny: 'rodziny',
  mlodziez: 'młodzież', dorosli: 'dorośli', seniorzy: 'seniorzy',
};
/** Etykiety bez jednoznacznego odpowiednika („literatura”, „taniec”) zostawiamy regułom rdzenia. */
const CATEGORIES = {
  kino: 'film', muzyka: 'muzyka', spotkanie: 'spotkania', teatr: 'teatr', warsztat: 'warsztaty', wystawa: 'wystawa',
};
/** Domy kultury GAK. Strona zapisuje je na przemian: „GAK. Plama”, „GAK Plama”, „Plama GAK”. */
const HOUSES = {
  'dom sztuki': 'GAK Dom Sztuki', gama: 'GAK Gama', plama: 'GAK Plama', projektornia: 'GAK Projektornia',
  'scena muzyczna': 'GAK Scena Muzyczna', 'stacja orunia': 'GAK Stacja Orunia', winda: 'GAK Winda',
};
const HOUSE_NAMES = Object.keys(HOUSES).join('|');
const HOUSE = new RegExp(`^(?:gak\\.? )?(${HOUSE_NAMES})(?: gak)?(?: (?:na|w|we) .+)?$`);
const ANY_HOUSE = new RegExp(`\\b(?:${HOUSE_NAMES})\\b`, 'g');
const STREET = /^(?!(?:[Ss]ala|[Kk]lasa|[Bb]udynek|[Pp]oziom|[Pp]iętro)\s)(?:(?:ul|al|pl|os)\.\s*)?\p{Lu}[\p{L}. -]*\s\d+\s?\p{L}?(?:\/\d+\p{L}?)?$/u;
const SEVERAL_PLACES = /^(?:domy|rozne|kilka|wybrane)\b|\b(?:oraz|lub|albo)\b| i (?=\p{L})|[;|]/u;
const OTHER_TOWN = /^(?:\d{2}-\d{3} )?(?:sopot|gdynia|rumia|reda|wejherowo|pruszcz gdanski|tczew|kolbudy|zukowo|straszyn)\b|\bw (?:sopocie|gdyni|rumi|redzie|wejherowie|pruszczu|tczewie|kolbudach|zukowie|straszynie)\b/;
/** Na stronie nie wiadomo, gdzie trzeba przyjść („Miejsce zbiórki zostanie podane osobom zapisanym”). */
const PLACE_LATER = /\bmiejsce (?:zbiorki|spotkania) (?:zostanie|bedzie) podane\b/;

const CONDITIONAL = /\b(?:jesli|jezeli|gdy|gdyby|w razie|w przypadku|moze|moga)\b/;
const CANCELLED = /\bodwolan[aeyo]\b|\bnie odbed(?:zie|a) sie\b|\bprzelozon[aeyo]\b|\bprzeniesion[aeyo] na (?:inny|nowy) termin\b/;
const FULL = /\bbrak (?:juz )?(?:wolnych )?miejsc\b(?! (?:parking|postoj|siedz))|\b(?:zapisy|rejestracja|nabor) (?:(?:jest|sa|zostaly|zostala|zostal) )?(?:juz )?(?:zakonczon|zamkniet)|\blista (?:\w+ )?(?:jest )?(?:juz )?(?:pelna|zamknieta)\b|\bwszystkie miejsca (?:sa |zostaly )?(?:juz )?zajete\b|\bwyprzedan[aey]\b|\bsold out\b/;
const DEADLINE = /\b(?:zapisy|zgloszenia|rejestracja|nabor)(?: (?:trwaja|trwa|przyjmujemy|czekamy))?:? do (\d{1,2} [a-z]+(?: 20\d{2})?)/;
const NOT_AN_EVENT = /^(?:nabor|rekrutacja|ankieta|godziny otwarcia|zmiana godzin|otwarty nabor|open call)\b/;
const ONLINE = /\bon-?line\b|\bzoom\w*|\bwebinar\w*|\bzdalnie\b|\btransmisj\w+/;
/** „Formularz online” czy „zakupy online” nie mówią, jak odbywa się wydarzenie. */
const ONLINE_SIGNUP = /\b(?:formularz\w*|zapis\w*|zgloszen\w*|zgloszeniow\w*|bilet\w*|rejestracj\w*|zakup\w*|sprzedaz\w*)(?: zgloszeniow\w*)? on-?line\b/g;
const EVENT_WORD = /\b(?:wydarzeni\w+|spotkani\w+|warsztat\w*|zajecia|koncert\w*|wyklad\w*|spektakl\w*|seans\w*|odbed\w+|odbywa\w*|udzial\w*|prowadzon\w+|transmisj\w+|webinar\w*)\b/;

const LABEL = /^(\p{L}[\p{L} ]{1,40}):\s*(.*)$/u;
const PROGRAM_HEADING = /^(?:program|terminy)\b/;
const SIGNUP_REQUIRED = /\bobowiazuja zapisy\b/;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const PHONE = /(?:\+\d{1,2}[\s-]?)?(?:\(?\d[\s()-]*){8}\d/g;
/** W opisie wystarczy podejrzenie kontaktu. Wzmianki o terminach bywają nieaktualne. */
const OMIT_SENTENCE = new RegExp([
  '@', '(?:\\d[\\s()-]*){7}', 'https?:|www\\.', '\\b(?:link|formularz\\w*|zapis\\w*|zglos\\w*|zglosz\\w*|miejsc|tel|telefon\\w*|e-?mail\\w*)\\b',
  '\\d{1,2}[:.]\\d{2}', MONTH_WORD.source,
].join('|'));
const ABBREVIATION = /(?:^|[\s(])(?:godz|ul|al|pl|os|im|św|prof|dr|hab|reż|m\.in|tel|r|ok|np|J\.K|\p{Lu})\.$/u;

const WHEELCHAIR_USERS = 'dla osob (?:(?:poruszajacych sie )?na wozkach|z alternatywna motoryka)';
const ROOM = /\b(?:sal[aei]|galeri\w+|budyn\w+|miejsce|pracowni\w*|wystawa)\b/;
const ROOM_INACCESSIBLE = new RegExp(
  `\\bniedostepn[aey] ${WHEELCHAIR_USERS}|\\bnie (?:jest|sa) dostepn[aey] ${WHEELCHAIR_USERS}`
  + `|\\bnie ma dostepu ${WHEELCHAIR_USERS}|\\bna pietrze,? bez windy\\b`,
);
const ROOM_ACCESSIBLE = new RegExp(`(?<!nie (?:jest|sa) )\\b(?:dostepn|dostosowan)[aey] (?:do |${WHEELCHAIR_USERS})`);
const NO_STEPS = /\b(?:nie (?:posiada|ma)|brak) barier architektonicznych w postaci schodow\b/;
const TOILET = /\btoalet[ae] (?:jest )?(?:(?:dostepna|dostosowana|przystosowana) )?(?:do potrzeb |dla )(?:ozn\b|osob (?:z niepelnosprawnosci|ze szczegolnymi potrzebami))/;
const NO_TOILET = /\bbrak (?:\w+ )?toalety (?:dla (?:ozn|osob)|dostosowanej)/;
const LOOP = /\b(?:jest|znajduje sie|dziala) petla indukcyjna\b/;
/** Takie słowo w zdaniu oznacza zastrzeżenie, więc udogodnienia nie potwierdzamy. */
const QUALIFIED = /\b(?:ale|jednak|lecz|tylko|wylacznie|czesciow\w+|ograniczon\w+|utrudnion\w+|zagracon\w+|nieczynn\w+|remon\w+|mobiln\w+|mozliw\w+|po zgloszeniu|niedostepn\w+|nie (?:jest|ma|dziala))\b/;

/**
 * Gdański Archipelag Kultury: kalendarz miesiąca i strony wydarzeń (HTML).
 *
 * **Terminy.** Każdy to osobny rekord. Kolejność źródeł, dalsze tylko gdy wcześniejszych brak:
 * 1. Wystawa: „Wystawa czynna: … do DATY”, czyli `dateStart`/`dateEnd` bez godziny. Godzina
 *    wernisażu to nie godziny wystawy. `openingHours` tylko z pełnego zapisu dni i godzin,
 *    a przy niepełnym („w dni powszednie do godz. 16:00”) pomijamy całą wystawę.
 * 2. „Kiedy:” z datami. Wygrywa z polem „data”, które w cyklach bywa nieaktualne. Przy kilku
 *    takich polach każde korzysta tylko z „Gdzie:” obok. Jedna data, inna niż w polu „data”,
 *    to sprzeczność i pomijamy wydarzenie. Inna godzina tego samego dnia daje `start: null`.
 * 3. „Kiedy:” z zakresem do 7 dni bez reguły: ciągłe wydarzenie bez godziny.
 * 4. Część „Program” lub „Terminy”: wiersze „data, godz.” albo nagłówek z datą i pod nim
 *    nagłówki z godzinami. Miejsce z „Gdzie:” przy danej pozycji.
 * 5. Reguła „w każdą środę … do DATY, godz. …”: patrz `readRule` i `generateDates`.
 * 6. Pola „data” i „godzina”, ale tylko gdy na stronie nie ma innego opisu terminów,
 *    a karta pokazuje wyłącznie tę samą datę.
 *
 * - Pole „data” (`DD.MM.RR`) oznacza rok 20RR. Datę bez roku przyjmujemy tylko zgodnie
 *   z `resolveDates`, a w razie wątpliwości ją pomijamy.
 * - Godzina musi być jednoznaczna, inaczej `start: null`. Kilka godzin daje kilka rekordów
 *   tylko przy jednej dacie i jednym miejscu. `end` tylko z podanego zakresu godzin.
 * - Daty z kart są mylące w cyklach, więc używamy ich tylko w punkcie 6 i wtedy, gdy strona
 *   wydarzenia chwilowo nie działa, a karta ma jedną datę w miesiącu z kalendarza.
 * - Odwołane i zapełnione terminy odpadają. Jeśli komunikat nie wskazuje terminu, odpada
 *   całe wydarzenie. Zakończone terminy pomijamy osobno, więc cykl zachowuje przyszłe.
 *
 * **Kategoria.** Jedna etykieta ma odpowiednik z `CATEGORIES`, ale warsztat i spotkanie to
 * tylko forma, więc gdy tytuł wskazuje rękodzieło, wybieramy „rekodzielo”. Przy kilku wygrywa
 * ta, na którą wskazuje tytuł (reguły rdzenia), a inaczej pierwsza na stronie.
 *
 * **Dostępność.** Tylko zdania ze strony wydarzenia. Dla Plamy `stepFree` to zawsze `null`,
 * bo jej źródła są sprzeczne, a dla Stacji Orunia toaleta to `null`, bo jest zagracona
 * (docs/sources.md).
 */
export default {
  id: 'gak',
  name: 'Gdański Archipelag Kultury',
  homepage: HOMEPAGE,

  async fetch({ http, now }) {
    const date = today(now);
    const calendars = [await getCalendar(http, CALENDAR_URL, date.slice(0, 7))];
    if (Number(date.slice(8)) >= NEXT_MONTH_FROM_DAY) {
      const month = addDays(`${date.slice(0, 7)}-01`, 31).slice(0, 7);
      const url = nextMonthUrl(calendars[0], month);
      if (url) calendars.push(await getCalendar(http, url, month));
    }

    const urls = [...readCards(calendars).keys()];
    const pages = [];
    for (const url of urls) {
      pages.push(await getPage(http, url));
      checkFailures(pages.filter(({ html }) => html === null).length, urls.length);
    }
    return parse({ calendars, pages }, { now });
  },

  parse,
};

/**
 * @param {{ calendars: string[], pages: { url: string, html: string | null, temporary?: boolean }[] }} payload
 *   `html: null` = nie udało się pobrać strony; `temporary` = strona istnieje, ale chwilowo nie działa
 * @param {{ now: Date }} ctx
 * @returns {import('../core/normalize.js').RawActivity[]}
 */
function parse({ calendars, pages }, { now }) {
  const cards = readCards(calendars);
  const byUrl = new Map(pages.map((page) => [page.url, page]));
  const records = new Map();
  let failed = 0;

  for (const [url, card] of cards) {
    const { html = null, temporary = false } = byUrl.get(url) ?? {};
    const result = html === null ? null : readEvent(html, { url, card, now });
    if (!result) failed += 1;
    const found = result?.records ?? (temporary ? readCardOnly(url, card, now) : []);
    for (const record of found) {
      records.set(JSON.stringify([record.source.url, record.start ?? record.dateStart]), record);
    }
  }
  checkFailures(failed, cards.size);
  return [...records.values()];
}

async function getCalendar(http, url, month) {
  const { text } = await http.get(url, { accept: 'text/html' });
  if (readCalendarMonth(load(text)) !== month) throw layoutError(`kalendarz nie pokazuje miesiąca ${month}`);
  return text;
}

async function getPage(http, url) {
  try {
    const isSameHost = (address) => new URL(address).host === HOST;
    // Strona, której nie umiemy odczytać, nie może wrócić z cache przy następnym pobraniu.
    const cacheIf = (response) => isSameHost(response.url) && readPage(response.text, url) !== null;
    const response = await http.get(url, { accept: 'text/html', ttlMs: DETAIL_TTL_MS, cacheIf });
    const sameHost = isSameHost(response.url);
    return { url, html: sameHost ? response.text : null, temporary: false };
  } catch (err) {
    if (!PAGE_ERRORS.has(err?.code) || REFUSALS.has(err.upstreamStatus)) throw err;
    const temporary = err.upstreamStatus >= 500 || err.code === 'NETWORK' || err.code === 'TIMEOUT';
    return { url, html: null, temporary };
  }
}

function checkFailures(failed, total) {
  const allowed = Math.min(Math.max(Math.floor(total * MAX_FAILED_SHARE), MIN_ALLOWED_FAILURES), total - 1);
  if (failed > allowed) {
    throw layoutError(`nie udało się odczytać ${failed} z ${total} stron wydarzeń`);
  }
}

function layoutError(message) {
  return new SourceError('INVALID_RESULT', `GAK: ${message}.`);
}

/** Link do następnego miesiąca. Strona bez żadnych linków do miesięcy ma inny układ niż znany. */
function nextMonthUrl(html, month) {
  const $ = load(html);
  const expected = month.split('-').toReversed().join('-');
  const links = $('a[href*="msc="]').toArray().map((link) => siteUrl($(link).attr('href'))).filter(Boolean);
  if (links.length === 0) throw layoutError('brak linków do innych miesięcy');
  return links.find((link) => {
    const { pathname, searchParams } = new URL(link);
    return pathname === new URL(CALENDAR_URL).pathname && searchParams.get('msc') === expected;
  }) ?? null;
}

/** @returns {string | null} adres https w serwisie GAK */
function siteUrl(href) {
  const url = href && URL.canParse(href, CALENDAR_URL) ? new URL(href, CALENDAR_URL) : null;
  if (url?.host !== HOST) return null;
  url.protocol = 'https:';
  url.hash = '';
  return normalizeUrl(url.href);
}

function readCalendarMonth($) {
  const [, name, year] = /^(\S+) (20\d{2})$/.exec(plain($('.gak-month-date').first().text())) ?? [];
  const month = CARD_MONTHS.indexOf(name) + 1;
  return month > 0 ? makeDate(year, month, 1).slice(0, 7) : null;
}

/**
 * Karty ze wszystkich kalendarzy bez powtórzeń. Adresy wydarzeń są w katalogu głównym tak jak
 * zwykłe strony, więc rozpoznajemy je po budowie karty. Następny miesiąc może nie mieć wydarzeń.
 *
 * @returns {Map<string, { title: string, date: string | null, online: boolean }>}
 *   `date` tylko wtedy, gdy karta ma jedną datę, w miesiącu z kalendarza
 */
function readCards(calendars) {
  const cards = new Map();
  for (const [index, html] of calendars.entries()) {
    const $ = load(html);
    const month = readCalendarMonth($);
    if (!month) throw layoutError('brak nazwy miesiąca w kalendarzu');
    if ($('.gak-event-cal-box').length === 0) throw layoutError('brak listy wydarzeń w kalendarzu');

    for (const link of $('.gak-event-cal-box a.gak-news-card__link').toArray()) {
      const card = $(link);
      const url = siteUrl(card.attr('href'));
      const title = cleanText(card.find('.gak-news-card-box__title').text());
      if (!url || !title || url === HOMEPAGE || url.startsWith(CALENDAR_URL) || cards.has(url)) continue;
      const online = card.find('.gak-news-category-color--online').length > 0;
      cards.set(url, { title, date: readCardDate(card, month), online });
    }
    if (index === 0 && cards.size === 0) throw layoutError('brak kart wydarzeń w kalendarzu');
  }
  return cards;
}

function readCardDate(card, month) {
  const [, day, name] = /^(\d{1,2}) ([a-z]+)$/.exec(plain(card.find('.gak-black-date').text())) ?? [];
  if (CARD_MONTHS.indexOf(name) + 1 !== Number(month.slice(5))) return null;
  return makeDate(month.slice(0, 4), month.slice(5), day);
}

/** Tylko przy chwilowym błędzie: link do usuniętej strony by nie działał. */
function readCardOnly(url, { title, date, online }, now) {
  const usable = date && !online && !isExcludedTitle(title);
  const record = { kind: 'event', title, start: null, end: null, dateStart: date, dateEnd: null, source: { url } };
  return usable && !isFinished(record, now) ? [record] : [];
}

function isExcludedTitle(title) {
  const text = plain(title);
  return CANCELLED.test(text) || FULL.test(text) || NOT_AN_EVENT.test(text) || ONLINE.test(text);
}

/**
 * Odczytuje stronę wydarzenia.
 *
 * @param {string} html
 * @param {{ url: string, card?: { date: string | null } | null, now: Date }} options
 * @returns {{ records: import('../core/normalize.js').RawActivity[], skipped: string | null } | null}
 *   `null`, gdy strona nie ma znanej budowy. `skipped` to powód, dla którego nie ma rekordów
 */
export function readEvent(html, { url, card = null, now }) {
  const page = readPage(html, url);
  if (!page) return null;
  const excluded = exclusionReason(page, now);
  if (excluded) return { records: [], skipped: excluded };

  const { occurrences, reason } = readSchedule(page, { card, now });
  if (reason) return { records: [], skipped: reason };
  const { active, notice } = applyNotices(occurrences, page.sentences);
  if (notice) return { records: [], skipped: notice };

  const local = active.filter(({ place }) => !place.otherTown);
  const records = local.map((occurrence) => toRecord(page, occurrence));
  const current = records.filter((record) => !isFinished(record, now));
  const emptyReason = active.length > local.length ? 'OTHER_TOWN' : 'FINISHED';
  return { records: current, skipped: current.length > 0 ? null : emptyReason };
}

function readPage(html, url) {
  const $ = load(html);
  const title = cleanText($('h1.gak-event-header__text').first().text());
  const content = $('.gak-event-editable').first();
  const fields = new Map($('.gak-event-details__element').toArray().flatMap((element) => {
    const [label, value] = $(element).children('p').toArray().map((item) => cleanText($(item).text()) ?? '');
    return label && value !== undefined ? [[plain(label), value]] : [];
  }));
  if (!title || content.length === 0 || !fields.has('data')) return null;

  const lines = readLines(content.get(0));
  const labels = lines.map(({ text }) => readLabel(text));
  const textValues = (name) => labels.filter((label) => label?.name === name).map(({ value }) => value);
  const fieldTexts = [...fields].filter(([name]) => name !== 'data').map(([, value]) => value);
  const sentences = [title, ...fieldTexts, ...lines.map(({ text }) => text)].flatMap(splitSentences);
  const where = textValues('gdzie');
  const page = {
    title,
    url: siteUrl($('link[rel="canonical"]').attr('href')) ?? url,
    fields,
    categories: $('.gak-category-box .gak-event-category').toArray()
      .map((element) => cleanText($(element).text())).filter(Boolean),
    anchor: readFieldDate(fields.get('data')),
    lines,
    labels,
    textValues,
    sentences,
  };
  // Gdy „Gdzie:” występuje kilka razy, każde dotyczy innej pozycji, a nie całej strony.
  const hasSeveralPlaces = where.length > 1;
  const address = fields.get('adres');
  const places = [
    ...where.map((text) => readPlace(text)),
    ...(address ? [readPlace(address, { isVenueField: false })] : []),
  ];
  const place = hasSeveralPlaces ? unknownPlace({ ambiguous: true }) : mergePlaces(places);
  return { ...page, place, hasSeveralPlaces };
}

/** Pole „data”: `DD.MM.RR` i dzień tygodnia. Kilka dat jest niejednoznacznych. */
function readFieldDate(text) {
  const dates = [...text.matchAll(/(?<!\d)(\d{2})\.(\d{2})\.(\d{2})(?!\d)/g)];
  const [, day, month, year] = dates.length === 1 ? dates[0] : [];
  return day ? makeDate(`20${year}`, month, day) : null;
}

function readLabel(text) {
  const [, name, value] = LABEL.exec(text) ?? [];
  return name ? { name: plain(name), value } : null;
}

/**
 * Wiersze opisu: bloki i fragmenty rozdzielone `<br>`.
 * @returns {{ text: string, original: string, heading: number, extra: boolean }[]}
 *   `original`: tekst z danymi kontaktowymi, tylko do wykrywania zdań, które pomijamy w opisie;
 *   `heading`: poziom nagłówka albo 0; `extra`: dodatki na końcu strony (dofinansowanie, dostępność, kontakt)
 */
function readLines(root) {
  const lines = [];
  let buffer = '';
  const flush = ({ heading, extra }) => {
    const text = cleanText(buffer);
    if (text) lines.push({ text, original: buffer.replace(/\s+/g, ' ').trim(), heading, extra });
    buffer = '';
  };
  const walk = (node, state) => {
    if (node.type === 'text') buffer += node.data;
    if (node.type !== 'tag' || node.name === 'noscript') return;
    if (node.name === 'br') {
      flush(state);
      return;
    }
    const isBlock = /^(?:h[1-6]|p|div|ul|ol|li|table|tr|td|th|blockquote|section|hr)$/.test(node.name);
    if (!isBlock) {
      for (const child of node.children) walk(child, state);
      return;
    }
    flush(state);
    const heading = /^h[1-6]$/.test(node.name) ? Number(node.name[1]) : state.heading;
    const inner = { heading, extra: state.extra || /\bgak-event-extra-info\b/.test(node.attribs.class ?? '') };
    for (const child of node.children) walk(child, inner);
    flush(inner);
  };
  walk(root, { heading: 0, extra: false });
  return lines;
}

/** Tekst w jednym wierszu, bez adresów e-mail i numerów telefonów. */
function cleanText(text) {
  return text?.replace(EMAIL, ' ').replace(PHONE, ' ').replace(/\s+/g, ' ').trim() || null;
}

/** Kropka po skrócie lub inicjale nie kończy zdania. */
function splitSentences(text) {
  const sentences = [];
  for (const part of text.split(/(?<=[.!?…]”?)\s+(?=[\p{Lu}„"\d])/u)) {
    if (sentences.length > 0 && ABBREVIATION.test(sentences.at(-1))) sentences.push(`${sentences.pop()} ${part}`);
    else sentences.push(part);
  }
  return sentences;
}

function exclusionReason({ title, categories, fields, textValues, sentences }, now) {
  const text = plain(title);
  if (CANCELLED.test(text)) return 'CANCELLED';
  if (FULL.test(text)) return 'FULL';
  if (NOT_AN_EVENT.test(text)) return 'NOT_AN_EVENT';

  const places = [...textValues('gdzie'), fields.get('adres') ?? ''].map(plain);
  const onlineLabel = [text, ...places, ...categories.map(plain)].some((value) => ONLINE.test(value));
  const onlineSentence = sentences.map((sentence) => plain(sentence).replace(ONLINE_SIGNUP, ' '))
    .some((sentence) => ONLINE.test(sentence) && EVENT_WORD.test(sentence));
  if (onlineLabel || onlineSentence) return 'ONLINE_OR_UNCLEAR';

  return sentences.some((sentence) => isDeadlineOver(plain(sentence), now)) ? 'SIGNUP_CLOSED' : null;
}

function isDeadlineOver(sentence, now) {
  const deadline = DEADLINE.exec(sentence)?.[1];
  const date = deadline ? parsePolishDateTime(`do ${deadline}`, { now }).dateEnd : null;
  return date !== null && date < today(now);
}

/**
 * Komunikat o odwołaniu albo braku miejsc usuwa tylko wskazane w nim terminy. Przy braku
 * miejsc data musi stać przed komunikatem, bo po nim („zapisy zakończone 1 grudnia”) bywa
 * terminem zapisów. Komunikat bez daty dotyczy całego wydarzenia, podobnie jak komunikat
 * z inną datą, gdy termin jest tylko jeden. W cyklu inna data to zwykle miniony termin.
 */
function applyNotices(occurrences, sentences) {
  const isSeries = new Set(occurrences.map(({ date }) => date)).size > 1 || occurrences.some(({ generated }) => generated);
  let active = occurrences;
  for (const sentence of sentences.map(plain)) {
    const cancelled = CANCELLED.test(sentence);
    const match = cancelled ? null : FULL.exec(sentence);
    if ((!cancelled && !match) || CONDITIONAL.test(sentence)) continue;
    const groups = findDates(cancelled ? sentence : sentence.slice(0, match.index));
    const isAffected = ({ date, dateEnd }) => !dateEnd && includesDate(groups, date);
    const pointsToOther = isSeries && groups.length > 0;
    if (!pointsToOther && !occurrences.some(isAffected)) {
      return { active: [], notice: cancelled ? 'CANCELLED' : 'FULL' };
    }
    active = active.filter((occurrence) => !isAffected(occurrence));
  }
  const allRemoved = occurrences.length > 0 && active.length === 0;
  return { active, notice: allRemoved ? 'CANCELLED_OR_FULL' : null };
}

/** @returns {{ occurrences: object[], reason: string | null }} `reason`, gdy nie ma pewnego terminu */
function readSchedule(page, { card, now }) {
  const { anchor, categories, fields, hasSeveralPlaces, labels, sentences, textValues } = page;
  const place = sentences.some((text) => PLACE_LATER.test(plain(text))) ? unknownPlace() : page.place;
  const found = (items) => ({ occurrences: items.map((item) => ({ place, ...item })), reason: null });
  const unknown = (reason) => ({ occurrences: [], reason });

  const exhibitionText = categories.map(plain).includes('wystawa') ? textValues('wystawa czynna') : [];
  if (exhibitionText.length > 0) {
    const exhibition = exhibitionText.length === 1 ? readExhibition(exhibitionText[0], anchor) : null;
    if (!exhibition) return unknown('UNCLEAR_EXHIBITION_HOURS');
    const { dateStart, dateEnd, openingHours } = exhibition;
    return found([{ date: dateStart, dateEnd, openingHours, start: null, end: null }]);
  }

  const whenIndexes = labels.flatMap((label, index) => (label?.name === 'kiedy' ? [index] : []));
  const whens = whenIndexes.map((index) => ({ index, when: readWhen(labels[index].value) }));
  const explicit = whens.filter(({ when }) => when?.kind === 'dates').flatMap(({ index, when }) => (
    combine(resolveDates(when.groups, anchor), when)
      .map((item) => ({ ...item, place: whens.length > 1 || hasSeveralPlaces ? nearbyPlace(labels, index) : place }))
  ));
  if (explicit.length > 0) return reconcile(explicit, page);

  if (whens.length === 1 && whens[0].when?.kind === 'range') {
    const [from, to] = resolveDates(whens[0].when.groups, anchor);
    if (whens[0].when.plain && isShortRange(from, to)) {
      return found([{ date: from, dateEnd: to, start: null, end: null }]);
    }
  }

  const program = readProgram(page);
  if (program.length > 0) return reconcile(program, page);

  const rules = [...new Map([...whenIndexes.map((index) => labels[index].value), ...sentences]
    .map((text) => [plain(text), readRule(text)]).filter(([, rule]) => rule)).values()];
  if (rules.length > 1) return unknown('SEVERAL_RULES');
  if (rules.length === 1) return fromRule(rules[0], page, now, { found, unknown });

  const simple = whens.length === 0 && !sentences.some((text) => /\bkazd[yae]\b|\bco (?:drug|tydzien|tygodn)/.test(plain(text)));
  if (simple && anchor && card?.date === anchor) {
    return found(combine([anchor], { times: singleTime(fields) }));
  }
  return unknown('UNSUPPORTED_SCHEDULE');
}

function fromRule(rule, { anchor, sentences, fields }, now, { found, unknown }) {
  const [fieldTime] = singleTime(fields);
  if (fieldTime && rule.times && fieldTime.start !== rule.times.start) return unknown('TIME_CONFLICT');
  const { dates, reason } = generateDates(rule, { anchor, sentences, today: today(now) });
  if (reason) return unknown(reason);
  return found(combine(dates, { times: [rule.times] }).map((item) => ({ ...item, generated: true })));
}

/** Jednoznaczna godzina z pola „godzina” albo pusta lista. */
function singleTime(fields) {
  const times = readTimes(plain(`godz. ${fields.get('godzina') ?? ''}`));
  return times.length === 1 ? times : [];
}

/**
 * Porównuje terminy z polami „data” i „godzina”. Pola opisują tylko jeden dzień, więc przy
 * innych terminach cyklu nie mają znaczenia.
 */
function reconcile(occurrences, { anchor, fields }) {
  const dates = new Set(occurrences.map(({ date }) => date));
  if (dates.size === 1 && anchor && !dates.has(anchor)) return { occurrences: [], reason: 'DATE_CONFLICT' };

  const [fieldTime = null] = singleTime(fields);
  const checked = occurrences.map((item) => {
    const sameDay = occurrences.filter(({ date }) => date === item.date);
    if (!fieldTime || item.date !== anchor || sameDay.length > 1) return item;
    if (!item.start) return dates.size === 1 ? { ...item, ...fieldTime } : item;
    if (item.start !== fieldTime.start) return { ...item, start: null, end: null };
    return item.end && fieldTime.end && item.end !== fieldTime.end ? { ...item, end: null } : item;
  });
  return { occurrences: separatePlaces(checked), reason: null };
}

/** Przy kilku niepowiązanych miejscach nie wiadomo, gdzie jest który termin, więc godziny odpadają. */
function separatePlaces(occurrences) {
  const items = occurrences.map((item) => {
    const sameDay = occurrences.filter(({ date }) => date === item.date);
    return item.place.ambiguous && sameDay.length > 1 ? { ...item, start: null, end: null } : item;
  });
  return [...new Map(items.map((item) => [`${item.date} ${item.start}`, item])).values()];
}

/** „Gdzie:” z tej samej grupy sąsiednich wierszy z etykietami. */
function nearbyPlace(labels, index) {
  let first = index;
  let last = index;
  while (labels[first - 1] && labels[first - 1].name !== 'kiedy') first -= 1;
  while (labels[last + 1] && labels[last + 1].name !== 'kiedy') last += 1;
  const where = labels.slice(first, last + 1).filter(({ name }) => name === 'gdzie');
  return where.length === 1 ? readPlace(where[0].value) : unknownPlace({ ambiguous: true });
}

/** Pozycje z części „Program” lub „Terminy”, do następnego nagłówka tego samego albo wyższego poziomu. */
function readProgram(page) {
  const { lines, labels, anchor } = page;
  const first = lines.findIndex(({ text, heading }) => heading > 0 && PROGRAM_HEADING.test(plain(text)));
  if (first === -1) return [];
  const level = lines[first].heading;
  const length = lines.slice(first + 1).findIndex(({ heading, extra }) => extra || (heading > 0 && heading <= level));
  const last = length === -1 ? lines.length : first + 1 + length;

  const entries = [];
  let day = null;
  for (let index = first + 1; index < last; index += 1) {
    const { text, heading } = lines[index];
    const when = readWhen(text);
    const times = heading > 0 && day ? readTimes(plain(text)) : [];
    if (when?.kind === 'dates') {
      day = heading > 0 && when.times.length === 0 ? when : null;
      if (when.times.length > 0) entries.push({ ...when, index });
    } else if (times.length > 0) {
      entries.push({ ...day, times, index });
    }
  }

  const hasOwnPlaces = labels.slice(first, last).some((label) => label?.name === 'gdzie');
  const context = entries.flatMap(({ groups }) => groups);
  return entries.flatMap((entry, position) => {
    const end = entries[position + 1]?.index ?? last;
    const place = entryPlace(lines.slice(entry.index, end), labels.slice(entry.index, end))
      ?? (hasOwnPlaces ? unknownPlace({ ambiguous: true }) : page.place);
    return combine(resolveDates(entry.groups, anchor, context), entry).map((item) => ({ ...item, place }));
  });
}

/** @returns {object | null} `null`, gdy pozycja nie podaje własnego miejsca */
function entryPlace(lines, labels) {
  if (lines.some(({ text }) => PLACE_LATER.test(plain(text)))) return unknownPlace();
  const where = labels.filter((label) => label?.name === 'gdzie');
  if (where.length === 1) return readPlace(where[0].value);
  return where.length > 1 ? unknownPlace({ ambiguous: true }) : null;
}

const unknownPlace = (details = {}) => (
  { venueName: null, address: null, street: null, ambiguous: false, otherTown: false, ...details }
);

/**
 * Nazwa i adres z „Gdzie:” albo z pola „adres”. Nazwą jest jedyny fragment przed ulicą z numerem.
 * Dzielnica przed ulicą („Orunia, Dworcowa 9”) wygląda tak samo jak nazwa, więc poza znanymi
 * domami kultury zostaje w adresie. Opis wejścia i sali pomijamy.
 */
function readPlace(text, { isVenueField = true } = {}) {
  const clean = text.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/,?\s*wejście od\s.*$/i, '');
  const parts = clean.split(/\s*,\s*|\s+(?=ul\.\s)/).filter(Boolean);
  const folded = parts.map(plain);
  const otherTown = folded.some((part) => OTHER_TOWN.test(part));
  const houses = new Set(plain(clean).match(ANY_HOUSE));
  const streets = parts.filter((part) => STREET.test(part));
  const ambiguous = houses.size > 1 || streets.length > 1 || SEVERAL_PLACES.test(folded[0] ?? '');
  if (ambiguous || parts.length === 0) return unknownPlace({ ambiguous, otherTown });

  const [street = null] = streets;
  const streetIndex = parts.indexOf(street);
  const before = street ? parts.slice(0, streetIndex) : parts.slice(0, 1);
  const house = HOUSES[HOUSE.exec(plain(before[0] ?? ''))?.[1]] ?? null;
  const hasName = house || (isVenueField && before.length === 1);
  const venueName = hasName ? house ?? before[0] : null;
  const locality = street && /^\p{Lu}[^\d]*$/u.test(parts[streetIndex + 1] ?? '') ? parts[streetIndex + 1] : null;
  const address = street && [venueName ? null : before.join(', '), street, locality].filter(Boolean).join(', ');
  return { venueName, address, street, ambiguous, otherTown };
}

/** Łączy „Gdzie:” i „adres”. Dwa różne miejsca to sprzeczność, więc nie wybieramy żadnego. */
function mergePlaces([first = unknownPlace(), second = null]) {
  if (!second) return first;
  const otherTown = first.otherTown || second.otherTown;
  const streets = [first, second].map(({ street }) => street && plain(street).replace(/^(?:ul|al|pl|os)\. ?|[\s.]/g, ''));
  const differ = (a, b) => Boolean(a && b && a !== b);
  const ambiguous = first.ambiguous || second.ambiguous
    || differ(...streets) || differ(first.venueName, second.venueName);
  if (ambiguous) return unknownPlace({ ambiguous, otherTown });

  const full = [first, second].find(({ address }) => address?.includes(',')) ?? (first.address ? first : second);
  return {
    venueName: first.venueName ?? second.venueName,
    address: full.address,
    street: full.street,
    ambiguous: false,
    otherTown,
  };
}

function toRecord(page, { date, dateEnd = null, start, end, openingHours = null, place }) {
  // Przecinek po dacie jest potrzebny: „2026-12-07 15:00-17:00” rdzeń czyta jako strefę -17:00.
  const times = start
    ? parsePolishDateTime(`${date}, godz. ${start}${end ? `-${end}` : ''}`)
    : { start: null, end: null, dateStart: date, dateEnd };
  return {
    kind: 'event',
    title: page.title,
    description: readDescription(page.lines),
    ...readCategory(page),
    ...times,
    openingHours,
    venueName: place.venueName,
    address: place.address,
    ...readPrice(page),
    audience: readAudience(page.fields.get('dla kogo?')),
    access: readAccess(page, place),
    source: { url: page.url },
  };
}

/** Pierwszy akapit, bez zdań z kontaktem, zapisami i terminami, do 300 znaków. */
function readDescription(lines) {
  for (const { text, original, heading, extra } of lines) {
    if (heading > 0 || extra || text.length < MIN_DESCRIPTION || LABEL.test(text) || !/^[\p{Lu}„"]/u.test(text)) continue;
    const sentences = splitSentences(original)
      .filter((sentence) => !OMIT_SENTENCE.test(fold(sentence)) && /[.!?…]”?$/.test(sentence));
    let description = '';
    for (const sentence of sentences) {
      const longer = `${description} ${sentence}`.trim();
      if (longer.length > MAX_DESCRIPTION) break;
      description = longer;
    }
    if (description.length >= MIN_DESCRIPTION) return description;
    if (!description && sentences[0]) return cutAtWord(sentences[0]);
  }
  return null;
}

function cutAtWord(text) {
  return `${text.slice(0, MAX_DESCRIPTION - 1).replace(/[\s,;:–-]*\S*$/u, '')}…`;
}

function readCategory({ categories, title }) {
  const mapped = categories.map((name) => CATEGORIES[plain(name)]).filter(Boolean);
  const fromTitle = categorize({ title });
  let [category] = mapped;
  if (mapped.length > 1 && mapped.includes(fromTitle)) category = fromTitle;
  if (['warsztaty', 'spotkania'].includes(category) && fromTitle === 'rekodzielo') category = fromTitle;
  return { category, tags: categories };
}

/**
 * Pole „wstęp” z etykietą, bo samo „wolny” nie mówi, że chodzi o cenę. Kwota tylko w opisie
 * też jest potrzebna, żeby płatne wydarzenie nie wyglądało na darmowe.
 */
function readPrice({ fields, textValues }) {
  const details = [...textValues('wstep'), ...textValues('zapisy')];
  let value = fields.get('wstep') || textValues('wstep')[0] || '';
  // Gdy opis wymaga zapisów, a pole mówi „bez zapisów”, nie powtarzamy sprzecznej informacji.
  if (details.some((text) => SIGNUP_REQUIRED.test(plain(text)))) value = value.replace(/,\s*bez zapisów\b/iu, '');

  const hasAmount = (text) => /\d\s*(?:zł|pln)/iu.test(text);
  const extra = hasAmount(value) ? [] : ['wstep', 'bilety'].flatMap((name) => (
    textValues(name).filter(hasAmount).map((text) => `${name === 'wstep' ? 'wstęp' : name}: ${text}`)
  ));
  return { priceText: [value && `wstęp: ${value}`, ...extra].filter(Boolean).join('; ') || null };
}

function readAudience(text = '') {
  return [...new Set(text.split(',').map((name) => AUDIENCE[plain(name)]).filter(Boolean))];
}

/**
 * Zdania o wernisażu nie opisują sali wystawy. Gdy strona podaje kilka miejsc, nie wiadomo,
 * którego dotyczy opis. Sprzeczne zdania dają `null`.
 */
function readAccess({ url, categories, sentences, fields, textValues, hasSeveralPlaces }, place) {
  if (hasSeveralPlaces || place.ambiguous) return null;
  const isExhibition = categories.map(plain).includes('wystawa');
  const texts = sentences.map(plain).filter((sentence) => !(isExhibition && sentence.startsWith('wernisaz')));
  const where = plain([place.venueName, place.address, fields.get('adres'), ...textValues('gdzie')].join(' '));
  const isPlama = /\bplama\b|\bpilotow 11\b/.test(where);
  const isStacja = /\bstacja orunia\b|\bdworcowa 9\b/.test(where);

  const some = (pattern, filter = () => true) => texts.some((text) => pattern.test(text) && filter(text));
  const aboutRoom = (text) => ROOM.test(text) && !/\btoalet/.test(text);
  const blocked = some(ROOM_INACCESSIBLE, aboutRoom);
  const open = some(ROOM_ACCESSIBLE, aboutRoom);
  const noSteps = some(NO_STEPS);
  const unqualified = (text) => !QUALIFIED.test(text);

  const access = {
    stepFree: isPlama ? null : agree(open && noSteps, blocked, open || noSteps),
    elevator: some(/\bbez windy\b/) ? false : null,
    accessibleToilet: isStacja ? null : agree(
      some(TOILET, unqualified), some(NO_TOILET), some(TOILET), some(/toalet/, (text) => !unqualified(text)),
    ),
    // „W budynku jest pętla” nie mówi, czy działa w sali tego wydarzenia.
    inductionLoop: some(LOOP, (text) => unqualified(text) && !/\bw budynku\b/.test(text)) ? true : null,
  };
  return Object.values(access).some((value) => value !== null) ? { ...access, sourceUrl: url } : null;
}

/** `false` tylko bez choćby częściowego potwierdzenia, a `true` tylko bez zaprzeczenia i zastrzeżeń. */
function agree(yes, no, partlyYes, doubtful = false) {
  if (no) return partlyYes ? null : false;
  return yes && !doubtful ? true : null;
}
