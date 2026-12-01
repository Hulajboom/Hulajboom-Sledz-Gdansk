/**
 * Nadbałtyckie Centrum Kultury: lista wydarzeń i strony wydarzeń (HTML).
 * Opis źródła i jego pułapek: docs/sources.md §2. Linków iCal i Google nie czytamy.
 */
import { load } from 'cheerio';
import { SourceError } from '../core/errors.js';
import { parsePolishDateTime } from '../core/polishDate.js';
import { parsePrice } from '../core/price.js';
import { fold, toPlainText } from '../core/text.js';
import { MINUTE_MS, makeDate, parseIso, today } from '../core/time.js';

const ORIGIN = 'https://www.nck.org.pl';
const LIST_URL = `${ORIGIN}/pl/kalendarium`;
const EVENT_PATH = /^\/pl\/wydarzenie\/(\d+)\/[^/]+$/;
/**
 * Lista jest ułożona od najpóźniejszej daty ROZPOCZĘCIA, więc trwająca wystawa może być dalej niż
 * minione wydarzenia. Nadal pominiemy wydarzenie, które zaczęło się wcześniej niż ostatnia
 * pozycja na 3. stronie, nawet jeśli wciąż trwa.
 */
const LIST_PAGES = 3;
const DETAIL_TTL_MS = 12 * 60 * MINUTE_MS;
const MAX_SESSION_MS = 12 * 60 * MINUTE_MS;
const MAX_DESCRIPTION = 300;
/** Krótszy opis po ucięciu na końcu zdania jest mało przydatny, więc wtedy tniemy na słowie. */
const MIN_DESCRIPTION = 80;
/** Od tylu stron niezakończonych wydarzeń brak choćby jednego „Termin:” oznacza zmianę układu. */
const MIN_PAGES_FOR_LABEL_CHECK = 3;

/** Odmowa dostępu: kończymy całe pobieranie i nie pytamy o kolejne strony. */
const REFUSED = new Set([401, 403, 429]);
const TEMPORARY_ERRORS = new Set(['TIMEOUT', 'NETWORK']);
const PAGE_ERRORS = new Set(['TOO_LARGE', 'BAD_REDIRECT', 'TOO_MANY_REDIRECTS']);

/**
 * Kategorie źródła, które mają jednoznaczny odpowiednik. Tagi tematyczne („Bałtyk”) i tagi
 * cen pomijamy. „Spotkania” to ogólny tag, więc bardziej konkretny ma pierwszeństwo.
 */
const CATEGORY_TAGS = new Map([
  ['koncerty', 'muzyka'], ['wystawy', 'wystawa'], ['warsztaty', 'warsztaty'],
  ['wyklad', 'wyklad_nauka'], ['konferencje', 'wyklad_nauka'], ['spotkania', 'spotkania'],
]);
const FREE_TAG = 'wydarzenia bezplatne';
const PAID_TAG = 'wydarzenia platne';
/** Ogólne etykiety, które obok wydarzenia wprowadzałyby w błąd („zewnętrzne” = innego organizatora). */
const HIDDEN_TAGS = new Set([FREE_TAG, PAID_TAG, 'wydarzenie dostepne', 'wydarzenie zewnetrzne']);

/** Oczywiste literówki w nazwach miejsc. Nie dodajemy tu żadnych informacji. */
const PLACE_TYPOS = new Map([['Satromiejski', 'Staromiejski']]);
/** Budynki NCK, po których poznajemy sprzeczne miejsce na liście i na stronie wydarzenia. */
const BUILDINGS = ['ratusz staromiejski', 'centrum sw. jana'];

/** Inne miejscowości po `fold()`: mianownik i miejscownik. */
const OTHER_TOWNS = [
  ['gdynia', 'gdyni'], ['sopot', 'sopocie'], ['ustka', 'ustce'], ['kwidzyn', 'kwidzynie'],
  ['slupsk', 'slupsku'], ['tczew', 'tczewie'], ['malbork', 'malborku'], ['elblag', 'elblagu'],
  ['wejherowo', 'wejherowie'], ['rumia', 'rumi'], ['reda', 'redzie'], ['puck', 'pucku'],
  ['hel', 'helu'], ['jastarnia', 'jastarni'], ['wladyslawowo', 'wladyslawowie'],
  ['kartuzy', 'kartuzach'], ['zukowo', 'zukowie'], ['koscierzyna', 'koscierzynie'],
  ['bytow', 'bytowie'], ['chojnice', 'chojnicach'], ['czluchow', 'czluchowie'],
  ['lebork', 'leborku'], ['leba', 'lebie'], ['miastko', 'miastku'], ['sztum', 'sztumie'],
  ['pelplin', 'pelplinie'], ['gniew', 'gniewie'], ['starogard gdanski', 'starogardzie'],
  ['pruszcz gdanski', 'pruszczu'], ['nowy dwor gdanski', 'nowym dworze'],
  ['frombork', 'fromborku'], ['torun', 'toruniu'], ['bydgoszcz', 'bydgoszczy'],
  ['olsztyn', 'olsztynie'], ['szczecin', 'szczecinie'], ['warszawa', 'warszawie'],
  ['krakow', 'krakowie'], ['lodz', 'lodzi'], ['poznan', 'poznaniu'], ['wroclaw', 'wroclawiu'],
  ['wilno', 'wilnie'], ['kowno', 'kownie'], ['klajpeda', 'klajpedzie'], ['ryga', 'rydze'],
  ['tallinn', 'tallinnie'], ['sztokholm', 'sztokholmie'], ['berlin', 'berlinie'],
];
const OTHER_TOWN_NAMES = new Set(OTHER_TOWNS.map(([name]) => name));
const IN_OTHER_TOWN = new RegExp(`\\b(?:w|we|na)\\s+(?:${OTHER_TOWNS.map(([, where]) => where).join('|')})\\b`);

const KIND_OF_EVENT = '(?:(?:wydarzenie|koncert|spotkanie|wyklad|warsztaty|wystawa|seans|spektakl)\\s+)?';
const CANCELLED = `${KIND_OF_EVENT}(?:odwolan|przelozon)[yae]`;
/** Tylko osobna adnotacja w tytule, a nie samo słowo („Odwołany bal”). */
const CANCELLED_TITLE = new RegExp(
  `^\\W*${CANCELLED}\\s*(?:$|[!:|\\])\\p{Pd}])|[|:([!\\p{Pd}]\\s*${CANCELLED}\\W*$|[([]\\s*${CANCELLED}\\s*[)\\]]`, 'u',
);
const CANCELLED_DATE = /\b(?:odwolan[yae]|odwolano|przelozon[yae])\b/;
const NOT_EVENT_TITLE = /^\W*(?:(?:otwarty )?nabor|open call|ankieta|komunikat|zmiana godzin|godziny otwarcia)\b/;
const ONLINE_PLACE = /^(?:(?:wydarzenie|spotkanie|transmisja|wyklad)\s+)?(?:on-?line|internet|zoom|facebook|youtube|ms teams)$/;
const ONLINE_TITLE = /\b(?:on-?line|webinar\w*)\b/;
const OPENING = /\b(?:wernisaz|finisaz|otwarci)/;

const LABEL = /^(Termin|Miejsce wydarzenia|Wstęp|Udogodnienia|Dla kogo)\s*\??\s*:\s*(.*)$/iu;
/** Dowolna krótka etykieta, np. „Cykl: …” albo „Więcej informacji: …”. */
const ANY_LABEL = /^\p{Lu}[\p{L}-]*(?:\s[\p{L}-]+){0,3}\s*\??\s*:/u;
/** Przerwa między terminami, z których każdy ma pełną datę („5.12.2026, …; 6.12.2026, …”). */
const BETWEEN_DATES = /(?<=\d[^]*)\s*(?:\n|[;,]|(?<!\p{L})(?:oraz|i)(?!\p{L}))\s*(?:(?:oraz|i)\s+)?(?=\d{1,2}(?:\.\d{1,2}\.|\s+\p{L}+\s+)\d{4})/u;

const EMAIL = '[\\p{L}\\d._%+-]+\\s?(?:@|[([]at[)\\]])\\s?[\\p{L}\\d-]+(?:\\.[\\p{L}\\d-]+)+';
const PHONE = '(?<![\\d\\p{L}])(?:(?:\\+|00)48[\\s-]?)?(?:\\d{3}[\\s.-]?\\d{3}[\\s.-]?\\d{3}|\\(?\\d{2}\\)?[\\s-]\\d{3}[\\s-]\\d{2}[\\s-]\\d{2})(?!\\d)';
const CONTACT = new RegExp(`${EMAIL}|${PHONE}|(?<![\\p{L}\\d])@[\\w.]+`, 'iu');
const CONTACT_INTRO = '(?:na adres(?:\\s+(?:e-?mail|mailowy|e-mailowy))?|pod (?:adresem|numerem(?: telefonu)?|nr)|mailowo|telefonicznie|e-?mail(?:em)?|tel(?:efon)?\\.?|kontakt|lub|oraz|i)';
const CONTACT_PHRASE = new RegExp(
  `(?:[\\s,;]*(?<!\\p{L})${CONTACT_INTRO}(?!\\p{L})\\s*:?)*\\s*(?:${CONTACT.source})`, 'giu',
);
const ABBREVIATION_END = /(?:^|[\s(„"])(?:św|im|ul|al|pl|dr|hab|prof|mgr|ks|np|m\.in|tzw|godz|nr|r|ok|tel|\p{Lu})\.$/u;

const normalizeSpaces = (text) => text.replace(/\s+/g, ' ').trim();
const layoutError = (detail) => new SourceError('INVALID_RESULT', `nck: ${detail}`);

/**
 * @typedef {object} ListItem
 * @property {string} url
 * @property {string} title
 * @property {string | null} place
 * @property {string | null} date pojedyncza data; `null` przy zakresie, bo rok bywa w nim błędny
 *
 * @typedef {object} Payload
 * @property {string[]} lists HTML kolejnych stron listy
 * @property {Record<string, string | null>} details adres wydarzenia → HTML. `null` = błąd
 *   przejściowy (5xx, sieć). Brak klucza = strona niedostępna (np. 404)
 */

/** Adres wydarzenia w tym serwisie bez parametrów, albo `null` dla każdego innego linku. */
function eventUrl(href, base = LIST_URL) {
  if (!href || !URL.canParse(href, base)) return null;
  const url = new URL(href, base);
  const path = url.pathname.replace(/\/$/, '');
  const allowed = /^https?:$/.test(url.protocol) && url.host === new URL(ORIGIN).host
    && !url.username && !url.password && EVENT_PATH.test(path);
  return allowed ? ORIGIN + path : null;
}

const eventNumber = (url) => EVENT_PATH.exec(new URL(url).pathname)[1];

/**
 * Odczytuje stronę listy. Zgłasza błąd, gdy większość pozycji nie ma tytułu i poprawnego linku
 * albo żadna nie ma daty w znanym formacie.
 * @returns {ListItem[]}
 */
function parseList(html) {
  const $ = load(html);
  const rows = $('.c-events-list-view > li').toArray();
  let knownDates = 0;

  const items = rows.flatMap((row) => {
    const text = (selector) => toPlainText($(row).find(selector).first().text());
    const url = eventUrl($(row).find('h2 a').first().attr('href'));
    const title = text('h2 a');
    const dateText = text('.c-event--teaser__date') ?? '';
    if (/^\d{1,2}[\d.\s\p{Pd}]*\/(?:\d{1,2}\/)?\d{4}$/u.test(dateText)) knownDates += 1;
    if (!url || !title) return [];

    const single = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(dateText);
    const date = single ? makeDate(Number(single[3]), Number(single[2]), Number(single[1])) : null;
    return [{ url, title, place: cleanPlace(text('.c-event--teaser__place')), date }];
  });

  if (items.length === 0 || items.length < rows.length / 2) throw layoutError('brak pozycji na liście wydarzeń');
  if (knownDates === 0) throw layoutError('brak dat na liście wydarzeń');
  return items;
}

const isPast = (item, now) => item.date !== null && item.date < today(now);

/** Pozycje, których strony trzeba pobrać: bez powtórzeń, minionych i na pewno niepasujących. */
function selectCandidates(items, now) {
  const unique = new Map();
  for (const item of items) if (!unique.has(item.url)) unique.set(item.url, item);
  return [...unique.values()].filter((item) => (
    !isPast(item, now) && !isExcludedTitle(item.title) && !isOutsideGdansk(item.place)
  ));
}

function isExcludedTitle(title) {
  const text = fold(title);
  return CANCELLED_TITLE.test(text) || NOT_EVENT_TITLE.test(text);
}

/** Miejsce decyduje; tytuł („webinar”) liczy się tylko wtedy, gdy źródło nie podaje miejsca. */
function isOnlineOnly(title, place) {
  return place ? ONLINE_PLACE.test(fold(place)) : ONLINE_TITLE.test(fold(title));
}

/**
 * Sprawdza tylko pole miejsca. Nazwa musi stać w miejscowniku („w Ustce”), w osobnym fragmencie
 * („…, Gdynia”) albo po kodzie pocztowym, więc „ul. Obrońców Helu” nie oznacza Helu.
 * Gdy źródło wymienia też Gdańsk, nie odrzucamy wydarzenia.
 */
function isOutsideGdansk(place) {
  const text = fold(place ?? '');
  const postalTown = /\b\d{2}-\d{3}\s+([a-z]+)/.exec(text)?.[1];
  const parts = text.split(/[,;()|]|\s\p{Pd}\s/u).map((part) => part.replace(/^\s*\d{2}-\d{3}\s+/, '').trim());
  if (/\bgdansku\b/.test(text) || parts.includes('gdansk')) return false;
  return Boolean(postalTown && postalTown !== 'gdansk')
    || IN_OTHER_TOWN.test(text) || parts.some((part) => OTHER_TOWN_NAMES.has(part));
}

/** Jeden zapis tej samej nazwy: „NCK - …” i „NCK – …”, znane literówki, bez kontaktów. */
function cleanPlace(value) {
  let place = stripContacts(value);
  for (const [typo, correct] of PLACE_TYPOS) place = place?.replaceAll(typo, correct);
  return place?.replace(/(?<!\p{L})NCK\s*\p{Pd}\s*/gu, 'NCK – ') || null;
}

/** Strona wydarzenia jest dokładniejsza (podaje salę). Przy sprzecznych budynkach nie wybieramy. */
function choosePlace(detailPlace, listPlace) {
  if (!detailPlace || !listPlace) return detailPlace ?? listPlace;
  const [detail, list] = [detailPlace, listPlace].map((place) => (
    BUILDINGS.filter((building) => fold(place).includes(building))
  ));
  const conflict = detail.length > 0 && list.length > 0 && !detail.some((building) => list.includes(building));
  return conflict ? null : detailPlace;
}

/** Usuwa adresy e-mail, telefony i nazwy kont razem ze zwrotem, który je zapowiada. */
function stripContacts(value) {
  const text = toPlainText(value, { maxLength: 1000 });
  if (!text || !CONTACT.test(text)) return text;
  return normalizeSpaces(text.replace(CONTACT_PHRASE, '')).replace(/[\s,;:(\p{Pd}]+$/u, '') || null;
}

/** Wiersze opisu. Znaczniki końca wiersza bierzemy z HTML, a nie z formatowania kodu strony. */
function readLines(html) {
  const $ = load(html.replace(/\s+/g, ' '), null, false);
  $('strong,b').each((_, element) => {
    if (LABEL.test($(element).text().trim())) $(element).before('\n');
  });
  const text = toPlainText($.html(), { maxLength: 100_000, multiline: true }) ?? '';
  return text.split('\n').map((line) => line.trim());
}

/** Pola „Etykieta: wartość”. Wartość może stać w następnym wierszu, a termin zająć kilka. */
function readFields(lines) {
  const fields = {};
  lines.forEach((line, index) => {
    const match = LABEL.exec(line);
    if (!match) return;
    const name = fold(match[1]);
    const values = match[2] ? [match[2]] : [];
    let next = index + 1;
    if (!match[2] && lines[next] && !ANY_LABEL.test(lines[next])) values.push(lines[next++]);
    while (name === 'termin' && /^\d{1,2}(?:\.\d{1,2}\.|\s+\p{L}+\s+)\d{4}/u.test(lines[next] ?? '')) {
      values.push(lines[next++]);
    }
    const value = values.join('\n');
    if (value && !fields[name]?.includes(value)) fields[name] = [...(fields[name] ?? []), value];
  });
  const get = (name, separator = '; ') => fields[name]?.join(separator) ?? null;
  return {
    hasDateLabel: 'termin' in fields,
    dateText: get('termin', '\n'),
    place: get('miejsce wydarzenia'),
    admission: get('wstep'),
    facilities: get('udogodnienia'),
    audience: get('dla kogo'),
  };
}

/**
 * Data z nagłówka strony wydarzenia.
 * @returns {{ start: string, end: string | null, isReversed: boolean } | null | undefined}
 *   `undefined` = brak daty w znanym formacie, `null` = nie ma takiej daty w kalendarzu
 */
function parseHeaderDate(text) {
  const match = /^(\d{1,2}\.\d{1,2}\.\d{4})(?:\s*\p{Pd}\s*(\d{1,2}\.\d{1,2}\.\d{4}))?$/u.exec(normalizeSpaces(text));
  if (!match) return undefined;
  const toDate = (value) => {
    const [day, month, year] = value.split('.').map(Number);
    return makeDate(year, month, day);
  };
  const start = toDate(match[1]);
  const end = match[2] ? toDate(match[2]) : null;
  if (!start || (match[2] && !end)) return null;
  return { start, end, isReversed: end !== null && end < start };
}

/**
 * Gdy koniec w nagłówku jest przed początkiem, bierzemy daty z „Termin:”, ale tylko z podanym
 * rokiem i tym samym początkiem. W innym razie nie ma wiarygodnej daty.
 */
function reliableDates({ header, fields }) {
  if (!header?.isReversed) return header;
  const term = parsePolishDateTime(fields.dateText);
  return term.dateStart === header.start ? { start: term.dateStart, end: term.dateEnd } : null;
}

/** Jeden dzień albo noc: termin, w którym godzina nie może dotyczyć wielu dni naraz. */
function isSingleSession({ start, end, dateStart, dateEnd }) {
  if (!dateEnd || dateEnd === dateStart) return true;
  return Boolean(start && end) && parseIso(end) - parseIso(start) <= MAX_SESSION_MS;
}

/**
 * Terminy wydarzenia. Daty ustala nagłówek strony, a godziny „Termin:”.
 *
 * - Kilka pełnych dat w „Termin:” daje osobne terminy, jeśli wszystkie mieszczą się w nagłówku.
 * - Godzina przy zakresie dni i godzina wernisażu nie są godziną wystawy ani festiwalu.
 * - Gdy nagłówek i „Termin:” nie mają wspólnego dnia, data jest niewiarygodna i zwracamy [].
 */
function readOccurrences(detail, now) {
  const { title, fields: { dateText } } = detail;
  const header = reliableDates(detail);
  if (!header) return [];
  const whole = { dateStart: header.start, dateEnd: header.end };
  if (!dateText) return [whole];

  const isOpening = OPENING.test(fold(dateText)) && !OPENING.test(fold(title));
  const parts = dateText.split(BETWEEN_DATES).map((part) => parsePolishDateTime(part, { now }));
  if (parts.length > 1) {
    const inHeader = ({ dateStart }) => dateStart >= header.start && (!header.end || dateStart <= header.end);
    const isList = parts.every((part) => part.dateStart && isSingleSession(part) && inHeader(part))
      && (header.end || parts.some(({ dateStart }) => dateStart === header.start));
    if (!isList || isOpening) return [whole];
    return [...new Map(parts.map((part) => [part.start ?? part.dateStart, part])).values()];
  }

  const [term] = parts;
  if (!term.dateStart) return [whole];
  const termEnd = term.dateEnd ?? term.dateStart;
  if (termEnd < header.start || term.dateStart > (header.end ?? header.start)) return [];
  if (term.dateStart !== header.start) return [whole];

  const sameEnd = !header.end || header.end === term.dateStart || header.end === termEnd;
  if (term.start && !isOpening && sameEnd && isSingleSession(term)) return [term];
  return [{ dateStart: header.start, dateEnd: header.end ?? term.dateEnd }];
}

/**
 * Tekst z pola „Wstęp:” razem z etykietą, bo samo „wolny” nic nie mówi o cenie. Tagi cen
 * nie ustalają ceny, ale gdy przeczą tekstowi, zostaje sam tekst.
 */
function readPrice(admission, tags) {
  const value = stripContacts(admission);
  if (!value) return {};
  const priceText = `Wstęp: ${value}`;
  const { free } = parsePrice(priceText);
  const conflict = (free === true && tags.includes(PAID_TAG)) || (free === false && tags.includes(FREE_TAG));
  return conflict ? { price: { raw: priceText } } : { priceText };
}

function readCategory(tags) {
  const found = new Set(tags.map((tag) => CATEGORY_TAGS.get(tag)).filter(Boolean));
  if (found.size > 1) found.delete('spotkania');
  return found.size === 1 ? [...found][0] : null;
}

/** Przecinek w nawiasie nie rozdziela grup odbiorców. */
function readAudience(value) {
  const text = stripContacts(value);
  if (!text) return [];
  return (/[()]/.test(text) ? [text] : text.split(/[,;]/)).map((part) => part.trim()).filter(Boolean);
}

function hasInductionLoop(facilities) {
  return fold(facilities ?? '').split(/[,;\n]|\s(?:i|oraz)\s/)
    .some((item) => item.replace(/[\s.]+$/, '').trim() === 'petla indukcyjna');
}

/**
 * Pierwsze pełne zdania opisu. Pomija etykiety, podpisy zdjęć (z „*”) i krótkie nagłówki,
 * a zdania z kontaktem usuwa w całości.
 */
function readDescription(lines) {
  const isProse = (line) => /[.?!…]["”»)]*$/u.test(line) && !ANY_LABEL.test(line) && !line.startsWith('*');
  const first = lines.findIndex((line) => isProse(line) && line.length >= 40);
  if (first === -1) return null;
  const prose = lines.slice(first).filter(Boolean);
  const end = prose.findIndex((line) => !isProse(line));
  const text = prose.slice(0, end === -1 ? undefined : end).join(' ');
  const sentences = splitSentences(text).filter((sentence) => !CONTACT.test(sentence));

  let result = '';
  for (const sentence of sentences) {
    const longer = result ? `${result} ${sentence}` : sentence;
    if (longer.length > MAX_DESCRIPTION) {
      return result.length >= MIN_DESCRIPTION ? result : cutAtWord(longer);
    }
    result = longer;
  }
  return result || null;
}

/** Kropka po skrócie („św. Jana”) nie kończy zdania. */
function splitSentences(text) {
  const sentences = [];
  for (const part of text.split(/(?<=[.?!…]["”»)]*)\s+(?=["„«(]?[\p{Lu}\d])/u)) {
    if (ABBREVIATION_END.test(sentences.at(-1) ?? '')) sentences.push(`${sentences.pop()} ${part}`);
    else sentences.push(part);
  }
  return sentences;
}

function cutAtWord(text) {
  const cut = text.slice(0, MAX_DESCRIPTION - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,;:\p{Pd}]+$/u, '')}…`;
}

/**
 * Fakty ze strony wydarzenia.
 * @returns {object | null} `null`, gdy to nie jest strona tego wydarzenia albo zmienił się układ
 */
function parseDetail(html, item) {
  const $ = load(html);
  const article = $('article.node--type-events-news.node--view-mode-full').first();
  const title = toPlainText(article.find('h1').first().text());
  const header = parseHeaderDate(article.find('.c-event--full__date--day').first().text());
  const body = article.find('.c-event--full__desc').first();
  if (!title || header === undefined || body.length === 0) return null;

  const canonical = eventUrl($('link[rel="canonical"]').attr('href'));
  if (canonical && eventNumber(canonical) !== eventNumber(item.url)) return null;
  const lines = readLines(body.html() ?? '');
  const tags = article.find('.c-event--full__tags li').toArray()
    .map((tag) => normalizeSpaces($(tag).text())).filter(Boolean);
  return { url: canonical ?? item.url, title, header, lines, tags, fields: readFields(lines) };
}

/** @returns {import('../core/normalize.js').RawActivity[]} */
function toRecords(detail, item, occurrences) {
  const { url, lines, fields } = detail;
  const detailPlace = cleanPlace(fields.place);
  const title = stripContacts(detail.title);
  const place = choosePlace(detailPlace, item.place);
  const skipped = !title || isExcludedTitle(title) || isOutsideGdansk(detailPlace)
    || isOnlineOnly(title, detailPlace ?? item.place) || CANCELLED_DATE.test(fold(fields.dateText ?? ''));
  if (skipped) return [];

  const tagKeys = detail.tags.map((tag) => fold(tag));
  const record = {
    title,
    description: readDescription(lines),
    category: readCategory(tagKeys),
    tags: detail.tags.filter((tag) => !HIDDEN_TAGS.has(fold(tag))),
    placeText: place,
    audience: readAudience(fields.audience),
    ...readPrice(fields.admission, tagKeys),
    ...(hasInductionLoop(fields.facilities) && { access: { inductionLoop: true, sourceUrl: url } }),
    source: { url },
  };
  return occurrences.map((dates) => ({ ...record, ...dates }));
}

/** Gdy strona chwilowo nie działa, zostaje tytuł, link, miejsce i pojedyncza data z listy. */
function listRecord({ url, title, place, date }) {
  if (!date || isOnlineOnly(title, place)) return [];
  return [{ title: stripContacts(title), placeText: place, dateStart: date, source: { url } }];
}

/**
 * Próg błędów: wszystkie strony albo więcej niż jedna i zarazem ponad 1/3. Wtedy zgłaszamy
 * błąd, a w aplikacji zostają ostatnie dobre dane. Do 1/3 nie liczymy poprawnie odczytanych
 * zakończonych wydarzeń, bo przy wielu starych zakresach ukryłyby błędy pozostałych stron.
 */
function tooManyFailures(failed, total, finished = 0) {
  return failed > 0 && (failed === total || failed > Math.max(1, (total - finished) / 3));
}

/**
 * @param {Payload} payload
 * @param {{ now: Date }} ctx
 * @returns {import('../core/normalize.js').RawActivity[]}
 */
function parse({ lists, details }, { now }) {
  const candidates = selectCandidates(lists.flatMap(parseList), now);
  const records = new Map();
  let failed = 0;
  let finished = 0;
  let withDateLabel = 0;

  for (const item of candidates) {
    const html = Object.hasOwn(details, item.url) ? details[item.url] : undefined;
    const detail = html ? parseDetail(html, item) : null;
    let found = [];
    if (detail) {
      const occurrences = readOccurrences(detail, now);
      const current = occurrences.filter(({ dateStart, dateEnd }) => (dateEnd ?? dateStart) >= today(now));
      if (occurrences.length > 0 && current.length === 0) finished += 1;
      else if (detail.fields.hasDateLabel) withDateLabel += 1;
      found = toRecords(detail, item, current);
    } else {
      failed += 1;
      if (html === null) found = listRecord(item);
    }
    // Dwa adresy z listy mogą prowadzić do tej samej strony kanonicznej.
    for (const record of found) {
      records.set(`${record.source.url} ${record.start ?? record.dateStart}`, record);
    }
  }

  if (tooManyFailures(failed, candidates.length, finished)) {
    throw layoutError(`nie udało się odczytać ${failed} z ${candidates.length} stron wydarzeń`);
  }
  const unfinished = candidates.length - failed - finished;
  if (unfinished >= MIN_PAGES_FOR_LABEL_CHECK && withDateLabel === 0) {
    throw layoutError('brak pola „Termin:” na stronach wydarzeń');
  }
  return [...records.values()];
}

/**
 * Czy to na pewno ostatnia strona listy: jest jej numer i nie ma linku do dalszej. Brak całej
 * nawigacji może oznaczać zmianę układu, więc nie jest dowodem.
 */
function isLastPage(html, page) {
  const $ = load(html);
  const pager = $('.js-pager__items').first();
  const active = normalizeSpaces(pager.find('li.active').first().text());
  const hasLater = pager.find('a').toArray().some((link) => {
    const number = /[?&]page=(\d+)/.exec($(link).attr('href') ?? '')?.[1];
    return Number(number) > page || $(link).attr('rel') === 'next';
  });
  return active === String(page + 1) && !hasLater;
}

/**
 * Pobiera po kolei pierwsze strony listy. Błąd dowolnej z nich przerywa pobieranie. Pozycje
 * mogą się między stronami przesunąć, ale strona z samymi powtórzeniami oznacza, że serwis
 * nie reaguje na `?page=`.
 */
async function fetchLists({ http }) {
  const lists = [];
  const seen = new Set();
  for (let page = 0; page < LIST_PAGES; page += 1) {
    const response = await http.get(page === 0 ? LIST_URL : `${LIST_URL}?page=${page}`, { accept: 'text/html' });
    if (new URL(response.url).host !== new URL(ORIGIN).host) throw layoutError('lista przekierowuje na inny serwer');
    const items = parseList(response.text);
    if (items.every(({ url }) => seen.has(url))) throw layoutError(`strona ${page + 1} listy powtarza poprzednie`);
    for (const { url } of items) seen.add(url);
    lists.push(response.text);
    if (isLastPage(response.text, page)) break;
  }
  return lists;
}

/** @returns {Promise<string | null | undefined>} jak wartości `Payload.details` */
async function fetchDetail(http, url) {
  const isSameEvent = (address) => {
    const finalUrl = eventUrl(address);
    return Boolean(finalUrl) && eventNumber(finalUrl) === eventNumber(url);
  };
  // Strona, którą odrzucamy (inne wydarzenie, nieznany układ), nie może zostać w cache.
  const cacheIf = (response) => isSameEvent(response.url) && parseDetail(response.text, { url }) !== null;
  const response = await http.get(url, { accept: 'text/html', ttlMs: DETAIL_TTL_MS, cacheIf });
  return isSameEvent(response.url) ? response.text : undefined;
}

/**
 * Odmowa (401, 403, 429), robots.txt, przerwa na prośbę serwera i nieznane błędy przerywają
 * pobieranie. Reszta dotyczy jednej strony.
 */
function isPageError({ code, upstreamStatus }) {
  if (code === 'HTTP_STATUS') return upstreamStatus >= 400 && !REFUSED.has(upstreamStatus);
  return TEMPORARY_ERRORS.has(code) || PAGE_ERRORS.has(code);
}

async function fetchActivities({ http, now }) {
  const lists = await fetchLists({ http });
  const candidates = selectCandidates(lists.flatMap(parseList), now);
  const details = {};
  let failed = 0;

  for (const { url } of candidates) {
    try {
      const html = await fetchDetail(http, url);
      if (html === undefined) failed += 1;
      else details[url] = html;
    } catch (err) {
      if (!isPageError(err)) throw err;
      failed += 1;
      if (err.upstreamStatus >= 500 || TEMPORARY_ERRORS.has(err.code)) details[url] = null;
      // Nie pytamy dalej, gdy wynik i tak byłby odrzucony.
      if (tooManyFailures(failed, candidates.length)) throw err;
    }
  }
  return parse({ lists, details }, { now });
}

export default {
  id: 'nck',
  name: 'Nadbałtyckie Centrum Kultury',
  homepage: 'https://www.nck.org.pl/pl',
  fetch: fetchActivities,
  parse,
};
