import { load } from 'cheerio';
import { SourceError } from '../core/errors.js';
import { parsePolishDateTime, parsePrice } from '../core/normalize.js';
import { fold, nameKey } from '../core/text.js';
import { addDays, makeDate, toLocal, today } from '../core/time.js';
import { normalizeUrl } from '../core/values.js';

const ORIGIN = 'https://ikm.gda.pl';
const LIST_URL = `${ORIGIN}/kalendarium/`;
const IKM_NAME = 'Instytut Kultury Miejskiej';

const DETAIL_DAYS = 14;
const DETAIL_TTL_MS = 12 * 3600 * 1000;
/** Po odmowie lub prośbie o przerwę nie pobieramy kolejnych stron. */
const STOP_STATUSES = new Set([401, 403, 429]);
const MAX_DESCRIPTION = 300;

const MONTHS = [
  'styczen', 'luty', 'marzec', 'kwiecien', 'maj', 'czerwiec',
  'lipiec', 'sierpien', 'wrzesien', 'pazdziernik', 'listopad', 'grudzien',
];
const BLOCKS = 'p,div,ul,ol,li,h1,h2,h3,h4,h5,h6,blockquote,section,table,tr';

// ——— Wykluczenia (teksty po `fold`) ———

const KIND = '(?:wydarzenie|spotkanie|koncert|spektakl|pokaz|seans|projekcja|warsztaty?|wyklad|spacer|wernisaz|wystawa|premiera|debata)';
const CANCELLED = '(?:zostal[aoy]? |jest |sa )?odwolan[yae]';
/** Samo słowo w tytule nie wystarczy: „Odwołany lot – spektakl” to zwykłe wydarzenie. */
const CANCELLED_TITLES = [
  new RegExp(`[[(](?:${KIND} )?${CANCELLED}!?[\\])]`),
  new RegExp(`^(?:uwaga[!:]? )?${KIND} ${CANCELLED}\\b`),
  /^odwolan[ea][!:]/,
  new RegExp(`\\s[-|] (?:${KIND} )?${CANCELLED}!?$`),
];
const CANCELLED_LINE = new RegExp(`^(?:uwaga[!:]* )?(?:${KIND} (?:\\S+ ){0,3}?${CANCELLED}|odwolane?[!.]*$)`);
const NOT_AN_EVENT = [
  /^(?:\[[^\]]*\] )?(?:otwarty )?nabor(?:$|:| (?:na|do|wnioskow|zgloszen|projektow|prac|uczestnik|chetnych|wolontariusz|artyst))/,
  /^(?:\[[^\]]*\] )?open call(?:$|:| (?:na|do|dla) )/,
  /^ankieta(?:$|:| (?:dla|dotyczaca|o) )/,
  /^(?:zmiana godzin|zmiany w godzinach|godziny) (?:otwarcia|pracy)/,
];
const ONLINE_TITLE = /[[(](?:tylko )?on-?line[\])]|\s[-|] (?:tylko )?on-?line$/;
/** Po usunięciu tych słów z nazwy miejsca online nie powinno nic zostać. */
const ONLINE_FILLERS = /(?:facebook|youtube|fb|profil|kanal|strona)\w* (?:ikm|instytutu kultury miejskiej)|\b(?:on-?line|internet\w*|zoom|teams|youtube|facebook\w*|fb|platform\w+|transmisja|live|wydarzenie|spotkanie|webinar|nabor|tylko|na|w|przez|profil\w*|kanal\w*)\b/g;

const OTHER_TOWNS = new Set([
  'sopot', 'gdynia', 'rumia', 'reda', 'wejherowo', 'pruszcz gdanski', 'tczew', 'malbork', 'kartuzy',
  'zukowo', 'koscierzyna', 'starogard gdanski', 'kwidzyn', 'sztum', 'elblag', 'slupsk', 'ustka',
  'lebork', 'leba', 'chojnice', 'czluchow', 'bytow', 'puck', 'hel', 'wladyslawowo', 'jastarnia',
  'kolbudy', 'nowy dwor gdanski', 'krynica morska', 'warszawa', 'krakow', 'lodz', 'wroclaw',
  'poznan', 'szczecin', 'bydgoszcz', 'torun', 'olsztyn', 'lublin', 'katowice', 'bialystok',
]);
const OTHER_TOWN_PHRASE = /\b(?:w gdyni|w sopocie|w rumi|w redzie|w wejherowie|w tczewie|w malborku|w pruszczu gdanskim|w kwidzynie|w ustce|w slupsku|w elblagu|w warszawie)\b/;

// ——— Treść strony wydarzenia (teksty po `fold`) ———

/** „Wstęp do filozofii” i „Udział biorą…” nie mówią o cenie. */
const PRICE_LINE = /^(?:(?:bilety?|wejsciowki|cena|ceny|koszt|oplata|wstep(?! do [a-z]))(?![a-z])|udzial (?:\S+ ){0,3}(?:bezplatn|darmow|platn|odplatn|kosztuje))/;
/** Nazwa pola, a nie część ceny. Parser uznałby „Bilety: wstęp wolny” za warunek. */
const PRICE_LABEL = /^bilety?\s*:\s*/i;
const PRICE_CONTINUATION = /\d\s*(?:zl|pln)\b/;
const NOT_PRICE_LINE = /^(?:prowadzenie|prowadzacy|prowadzaca|goscie|udogodnienia|termin|miejsce)\s*:|tlumaczon\w+ na (?:pjm|polski jezyk migowy)/;
const FIELD_LINE = /^(?:termin|data|godzina|miejsce|udogodnienia|kategoria wiekowa|prowadzenie|prowadzacy|prowadzaca|zapisy|rezerwacja|kontakt|organizator)\s*:/;
const DATE_LINE = /^(?:\d{1,2}\.\d{1,2}|\d{1,2} (?:stycz|lut|mar|kwie|maj|czerw|lip|sierp|wrze|pazdz|listop|grud)|godz|\d{1,2}[:.]\d{2}\s*-)/;
const SIGNUP_LINE = /^(?:obowiazuja|bezplatne|obowiazkowe) .*zapisy/;
const SCREENING = /^(\d{1,2}[:.]\d{2})\s*[–—-]\s*(.+)$/u;
const ABBREVIATION = /(?:^|[\s(„])(?:\p{L}|dr|hab|prof|mgr|inż|ul|al|pl|godz|reż|św|im|nr|np|tzw|ok|fot|tel|wg|red|oprac)\.$/iu;

const EMAIL = /[^\s@<>()]+\s?(?:@|[[(](?:at|małpa)[\])])\s?[^\s@<>()]+\.\p{L}{2,}/giu;
const PHONE = /(?<![\d+])(?:(?:\+|00)\s?48[\s.-]*)?(?:\(?\d{2}\)?[\s.-]*\d{3}[\s.-]*\d{2}[\s.-]*\d{2}|\d{3}[\s.-]*\d{3}[\s.-]*\d{3})(?!\d)|\+\d[\d\s().-]{7,}\d/gu;
const CONTACT_LABEL = /(?:\b(?:tel(?:efon)?|kom|e-?mail|mail)\b\.?:?\s*)(?=‹kontakt›)/giu;

const AUDIENCES = {
  dzieci: 'dzieci', mlodziez: 'młodzież', doroslych: 'dorośli', seniorow: 'seniorzy',
  rodzicow: 'rodzice', rodziny: 'rodziny', 'cale rodziny': 'rodziny',
};
const AUDIENCE = Object.keys(AUDIENCES).sort((a, b) => b.length - a.length).join('|');
const INVITATION = new RegExp(`\\bzapraszamy ((?:${AUDIENCE})(?:(?:, | i | oraz )(?:${AUDIENCE}))*)(?![a-z])`);

/**
 * @typedef {object} When
 * @property {string | null} start
 * @property {string | null} end
 * @property {string | null} dateStart
 * @property {string | null} dateEnd
 *
 * @typedef {When & { title: string, url: string, place: string | null, price: string | null }} Row
 * @typedef {{ list: string, details?: Record<string, string> }} Payload `details`: adres → HTML
 */

export default {
  id: 'ikm',
  name: IKM_NAME,
  homepage: `${ORIGIN}/`,

  /**
   * Lista, a potem po kolei strony wydarzeń z najbliższych 14 dni. Gdy nie uda się pobrać strony
   * wydarzenia, zostają fakty z listy. Błąd listy przerywa pobieranie całego źródła.
   */
  async fetch({ http, now }) {
    const list = await http.getText(LIST_URL);
    const rows = parseList(list);
    const details = {};
    for (const url of detailUrls(rows, now)) {
      const { title } = rows.find((row) => row.url === url);
      // Strona, której nie umiemy odczytać, nie może wrócić z cache przy następnym pobraniu.
      const cacheIf = ({ text }) => parseDetail(text, { url, title, now }) !== null;
      try {
        details[url] = await http.getText(url, { ttlMs: DETAIL_TTL_MS, cacheIf });
      } catch (err) {
        // Pipeline przerwał już to źródło, więc nie ma sensu go kończyć.
        if (err?.code === 'SOURCE_TIMEOUT') throw err;
        if (STOP_STATUSES.has(err?.upstreamStatus) || err?.code === 'HOST_PAUSED') break;
      }
    }
    return this.parse({ list, details }, { now });
  },

  /**
   * @param {Payload} payload
   * @param {{ now: Date }} ctx
   * @returns {import('../core/normalize.js').RawActivity[]}
   */
  parse({ list, details = {} }, { now }) {
    const rows = parseList(list);
    const pages = parseDetails(details, rows, now);
    return rows
      .filter((row) => !isExcluded(row.title, row.place))
      .flatMap((row) => {
        const isOnlyDate = rows.filter(({ url }) => url === row.url).length === 1;
        return toActivities(row, pages.get(row.url) ?? null, isOnlyDate);
      });
  },
};

// ——— Lista ———

/**
 * Zwraca wydarzenia z listy bez powtórzeń tego samego terminu.
 * @returns {Row[]}
 */
function parseList(html) {
  const $ = load(String(html ?? ''));
  const found = [];
  let header = null;
  let broken = 0;

  $('h2.month-header, .calendarium-row').each((_, element) => {
    const item = $(element);
    if (item.is('h2')) {
      header = parseHeader(item.text());
      if (!header) throw layoutError('nieznany nagłówek miesiąca');
      return;
    }
    const title = redact(item.find('.calendarium-event-title').first().text());
    const href = item.find('a:has(.calendarium-event-title)').first().attr('href');
    const dateCell = item.find('.daterow').first();
    const infoCell = item.find('.col-md-4').first();
    if (!header || !title || !href || dateCell.length === 0 || infoCell.length === 0) {
      broken += 1;
      return;
    }
    found.push({ title, url: eventUrl(href), ...parseListDate($, dateCell, header), ...parseInfo($, infoCell) });
  });

  const rows = found.filter(({ url }) => url);
  if (rows.length === 0) throw layoutError('brak wydarzeń z linkiem');
  if (broken >= found.length) throw layoutError('zbyt wiele niepełnych wierszy');
  if (rows.every(({ dateStart }) => !dateStart)) throw layoutError('nie można odczytać dat');

  const unique = new Map(rows.map((row) => [`${row.url} ${row.start ?? row.dateStart} ${row.dateEnd}`, row]));
  return [...unique.values()];
}

function layoutError(details) {
  return new SourceError('INVALID_RESULT', `Zmieniony układ kalendarza IKM: ${details}.`);
}

function parseHeader(text) {
  const [, name, year] = /^([a-z]+) (20\d{2})$/.exec(fold(squash(text))) ?? [];
  const month = MONTHS.indexOf(name) + 1;
  return month > 0 ? { month, year: Number(year) } : null;
}

/** @returns {string | null} adres strony wydarzenia na hoście źródła, https, bez parametrów */
function eventUrl(href) {
  if (!URL.canParse(href, LIST_URL)) return null;
  const url = new URL(href, LIST_URL);
  const ownHost = /^https?:$/.test(url.protocol) && url.host === new URL(ORIGIN).host;
  if (!ownHost || !/^\/wydarzenie\/[^/]+\/?$/.test(url.pathname)) return null;
  return normalizeUrl(`${ORIGIN}${url.pathname.replace(/\/?$/, '/')}`);
}

/** @returns {When} */
function parseListDate($, cell, header) {
  const strong = cell.find('strong').first();
  const label = squash(strong.text()).replace(/●/g, ' ');
  const range = /^(\d{1,2})(?:\.(\d{1,2}))?\s*[-–—]\s*(\d{1,2})\.(\d{1,2})$/.exec(label);
  if (range) return parseListRange(range.slice(1), header);

  const [, day, month, weekday] = /^(\d{1,2})\.(\d{1,2})\.?\s*(\p{L}*\.?)$/u.exec(label) ?? [];
  // Rok z nagłówka dotyczy tylko jego miesiąca. Dzień tygodnia sprawdza parser dat.
  if (!day || Number(month) !== header.month) return noWhen();

  const rest = cell.clone();
  rest.find('strong').first().remove();
  return readWhen(`${day}.${month}.${header.year} ${weekday}, ${squash(rest.text())}`);
}

/**
 * Nagłówek może być miesiącem początku, końca albo środka zakresu, więc bierzemy jedyny rok,
 * przy którym miesiąc z nagłówka mieści się w zakresie.
 */
function parseListRange([startDay, startMonthText, endDay, endMonthText], header) {
  const endMonth = Number(endMonthText);
  const startMonth = Number(startMonthText ?? endMonthText);
  const wraps = startMonth * 100 + Number(startDay) > endMonth * 100 + Number(endDay);
  const index = (year, month) => year * 12 + month;
  const current = index(header.year, header.month);

  const matches = [header.year - 1, header.year].filter((year) => (
    index(year, startMonth) <= current && current <= index(year + (wraps ? 1 : 0), endMonth)
  ));
  if (matches.length !== 1) return noWhen();
  const dateStart = makeDate(matches[0], startMonth, Number(startDay));
  const dateEnd = makeDate(matches[0] + (wraps ? 1 : 0), endMonth, Number(endDay));
  return dateStart && dateEnd ? { ...noWhen(), dateStart, dateEnd } : noWhen();
}

/** Miejsce stoi przed `<br>` między akapitami, a informacje o biletach po nim. */
function parseInfo($, cell) {
  const children = cell.children().toArray();
  const separator = children.findIndex(({ name }) => name === 'br');
  const placeEnd = separator === -1 ? 1 : separator;
  const linesOf = (elements) => elements.flatMap((element) => textBlocks($, $(element)).flat());

  const place = linesOf(children.slice(0, placeEnd));
  const price = linesOf(children.slice(placeEnd)).filter((line) => !NOT_PRICE_LINE.test(fold(line)));
  return { place: place.join(', ') || null, price: joinPrices(price) };
}

// ——— Strony wydarzeń ———

/** Adresy stron wydarzeń trwających lub zaczynających się od dziś do 14 dni później. */
function detailUrls(rows, now) {
  const first = today(now);
  const last = addDays(first, DETAIL_DAYS);
  const soon = rows.filter(({ title, place, dateStart, dateEnd }) => (
    dateStart && dateStart <= last && (dateEnd ?? dateStart) >= first && !isExcluded(title, place)
  ));
  return [...new Set(soon.map(({ url }) => url))];
}

/**
 * Nieznany układ jednej strony to brak jej szczegółów. Gdy jest taki na wszystkich stronach
 * (co najmniej dwóch), zgłaszamy błąd, żeby nie stracić po cichu cen i informacji o odwołaniu.
 */
function parseDetails(details, rows, now) {
  const urls = [...new Set(rows.map(({ url }) => url))].filter((url) => typeof details[url] === 'string');
  const pages = new Map();
  for (const url of urls) {
    const { title } = rows.find((row) => row.url === url);
    const page = parseDetail(details[url], { url, title, now });
    if (page) pages.set(url, page);
  }
  if (urls.length >= 2 && pages.size === 0) throw layoutError('nieznany układ stron wydarzeń');
  return pages;
}

function parseDetail(html, { url, title: listTitle, now }) {
  const $ = load(html);
  const root = $('.eventcontent').first();
  const content = root.find('.content-section').first();
  const title = redact(root.find('h1.title-news').first().text());
  if (!title || content.length === 0) return null;

  // Po przekierowaniu mogliśmy dostać stronę innego wydarzenia.
  const canonical = $('link[rel="canonical"]').attr('href');
  if (canonical && eventUrl(canonical) !== url && nameKey(title) !== nameKey(listTitle)) return null;

  const blocks = textBlocks($, content);
  const lines = blocks.flat();
  const field = (name) => lines
    .map((line) => (fold(line).startsWith(`${name}:`) ? line.slice(line.indexOf(':') + 1).trim() : null))
    .find(Boolean) ?? null;
  const priceLines = findPriceLines(lines);

  return {
    title,
    lines,
    dates: [readWhen(root.find('.time').first().text(), now), readWhen(field('termin'), now)],
    place: textBlocks($, root.find('.place').first()).flat().join(', ') || null,
    placeNote: field('miejsce'),
    price: joinPrices([...priceLines]),
    description: describe(blocks, priceLines),
    amenities: field('udogodnienia'),
    audience: readAudience(field('kategoria wiekowa'), lines),
    screenings: findScreenings(lines),
  };
}

/** Wiersze o biletach oraz następujące po nich kwoty i warunki („dla dzieci do lat 6”). */
function findPriceLines(lines) {
  const found = new Set();
  let previous = false;
  for (const line of lines) {
    const text = fold(line);
    const continues = previous && !FIELD_LINE.test(text)
      && (PRICE_CONTINUATION.test(text) || /^[-–(]?\s*\p{Ll}/u.test(line));
    previous = PRICE_LINE.test(text) || continues;
    if (previous) found.add(line);
  }
  return found;
}

/**
 * Seanse z bloku „Repertuar:”, każdy z godziną i tytułem. Zwykły „Program” to przebieg jednego
 * wydarzenia, więc go tu nie używamy. Godziny muszą rosnąć.
 */
function findScreenings(lines) {
  const first = lines.findIndex((line) => fold(line) === 'repertuar:') + 1;
  if (first === 0) return [];
  const screenings = [];
  for (const line of lines.slice(first)) {
    const [, time, text] = SCREENING.exec(line) ?? [];
    if (!time) break;
    // Dalej są dane o filmie: rok, reżyseria, czas trwania.
    const title = text.split(/\s*[(|]/)[0].trim();
    screenings.push({ time: time.replace('.', ':').padStart(5, '0'), title });
  }
  const valid = screenings.every(({ time, title }, i) => title && (i === 0 || time > screenings[i - 1].time));
  return valid && screenings.length > 1 ? screenings : [];
}

/** Tylko „Kategoria wiekowa: …” i bezpośrednie zaproszenie („Zapraszamy dzieci, rodziców i …”). */
function readAudience(ageCategory, lines) {
  const invited = lines.flatMap((line) => INVITATION.exec(fold(line))?.[1].split(/, | i | oraz /) ?? []);
  const audience = [ageCategory, ...invited.map((name) => AUDIENCES[name])].filter(Boolean);
  return [...new Set(audience)];
}

/** Krótki opis: pierwsze pełne akapity bez pól, terminów i biletów. */
function describe(blocks, priceLines) {
  const isProse = (line) => {
    const text = fold(line);
    const isShortLabel = line.endsWith(':') || (text.length < 60 && DATE_LINE.test(text));
    return !priceLines.has(line) && !FIELD_LINE.test(text) && !isShortLabel
      && !SIGNUP_LINE.test(text) && !SCREENING.test(line);
  };
  const paragraphs = blocks
    .map((lines) => lines.filter(isProse).join(' '))
    .filter((text) => text.length >= 80 || (text.length >= 40 && /[.!?…”)]$/.test(text)));
  const sentences = paragraphs
    .flatMap((text) => splitSentences(text.replace(/https?:\/\/\S+/g, '')))
    .filter((sentence) => !hasContact(sentence));

  let description = '';
  for (const sentence of sentences) {
    const next = `${description} ${sentence}`.trim();
    if (next.length > MAX_DESCRIPTION) break;
    description = next;
  }
  return description || shorten(sentences[0] ?? '') || null;
}

function splitSentences(text) {
  const sentences = [];
  for (const part of squash(text).split(/(?<=[.!?…][”")]?) (?=[„"(]?[\p{Lu}\d])/u)) {
    if (ABBREVIATION.test(sentences.at(-1) ?? '')) sentences.push(`${sentences.pop()} ${part}`);
    else sentences.push(part);
  }
  return sentences.filter(Boolean);
}

function shorten(text) {
  if (text.length <= MAX_DESCRIPTION) return text;
  const cut = text.slice(0, MAX_DESCRIPTION - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,;:–-]+$/, '')}…`;
}

// ——— Łączenie listy ze stroną wydarzenia ———

/** Gdy kilka wierszy prowadzi do tej samej strony, nie wiadomo, którego terminu dotyczy jej data. */
function toActivities(row, page, isOnlyDate) {
  if (page && isExcludedByPage(page)) return [];
  const when = page && isOnlyDate ? mergeWhen(row, page.dates) : pickWhen(row);
  const activity = {
    kind: 'event',
    title: row.title,
    description: page?.description ?? null,
    ...when,
    ...mergePlace(row.place, page),
    ...mergePrice(row.price, page?.price ?? null),
    audience: page?.audience ?? [],
    ...readAccess(page, row.url),
    source: { url: row.url },
  };

  const screenings = isOnlyDate && when.start && !when.end ? page?.screenings ?? [] : [];
  const { date, time } = toLocal(when.start) ?? {};
  // Pierwszy seans musi zgadzać się z terminem wydarzenia.
  if (screenings.length === 0 || screenings[0].time !== time) return [activity];
  return screenings.map((screening) => ({
    ...activity,
    title: `${row.title}: ${screening.title}`,
    ...readWhen(`${date} ${screening.time}`),
  }));
}

function isExcludedByPage({ title, place, placeNote, lines }) {
  return isExcluded(title, place) || isOnlineOnly(placeNote) || isOtherTown(placeNote)
    || lines.some((line) => line.length < 150 && CANCELLED_LINE.test(plain(line)));
}

function isExcluded(title, place) {
  const text = plain(title);
  return [...CANCELLED_TITLES, ...NOT_AN_EVENT, ONLINE_TITLE].some((pattern) => pattern.test(text))
    || isOnlineOnly(place) || isOtherTown(place);
}

function isOnlineOnly(place) {
  const text = plain(place);
  return /\b(?:on-?line|internet\w*|zoom|teams|youtube|facebook\w*)\b/.test(text)
    && nameKey(text.replace(ONLINE_FILLERS, ' ')) === '';
}

/** Porównuje całe części adresu, więc „ul. Gdyńska” ani „Hotel Sopot, Gdańsk” nie pasują. */
function isOtherTown(place) {
  const text = plain(place);
  const parts = text.split(/[,;/|()]| - /).map((part) => part.replace(/^\s*\d{2}-\d{3}\s/, '').trim());
  if (parts.some((part) => /^gdansk(?:[ -]|$)/.test(part)) || /\bw gdansku\b/.test(text)) return false;
  const postalTown = /\b\d{2}-\d{3} ([a-z]+)/.exec(text)?.[1];
  return Boolean(postalTown && postalTown !== 'gdansk')
    || parts.some((part) => OTHER_TOWNS.has(part)) || OTHER_TOWN_PHRASE.test(text);
}

const noWhen = () => ({ start: null, end: null, dateStart: null, dateEnd: null });

function pickWhen({ start, end, dateStart, dateEnd }) {
  return { start, end, dateStart, dateEnd };
}

/** Godzina 00:00 to zwykle wartość domyślna pola, więc zostawiamy samą datę. */
function readWhen(text, now) {
  const when = parsePolishDateTime(squash(text), { now });
  return toLocal(when.start)?.time === '00:00' ? { ...noWhen(), dateStart: when.dateStart } : when;
}

/** Sprzeczne daty dają brak terminu, a sprzeczne godziny samą datę. */
function mergeWhen(row, pageDates) {
  const isRange = ({ start, dateStart, dateEnd }) => !start && dateEnd !== null && dateEnd !== dateStart;
  const known = pageDates.filter(({ dateStart }) => dateStart);
  if (isRange(row)) {
    const conflict = known.some((date) => (
      isRange(date) && (date.dateStart !== row.dateStart || date.dateEnd !== row.dateEnd)
    ));
    return conflict ? noWhen() : pickWhen(row);
  }

  const single = [row, ...known].filter((date) => date.dateStart && !isRange(date));
  const values = (field) => [...new Set(single.map((date) => date[field]).filter(Boolean))];
  const only = (list) => (list.length === 1 ? list[0] : null);
  const dateStart = only(values('dateStart'));
  const start = dateStart && only(values('start'));
  const end = start && only(values('end'));
  const dateEnd = end ? toLocal(end).date : null;
  return { start, end, dateStart, dateEnd };
}

/**
 * Cena z listy i ze strony. Jeśli jedna jest nieznana, zostaje druga, ale `free: true` tylko
 * wtedy, gdy potwierdzają je oba teksty razem. Sprzeczne kwoty to `null` i oba teksty w `raw`.
 */
function mergePrice(listText, pageText) {
  const raw = joinPrices([listText, pageText]);
  if (!raw) return {};
  const [fromList, fromPage] = [readPrice(listText), readPrice(pageText)];
  const differs = (field) => (
    fromList[field] !== null && fromPage[field] !== null && fromList[field] !== fromPage[field]
  );

  if (differs('min') || differs('max') || differs('free')) {
    const free = fromList.free === false && fromPage.free === false ? false : null;
    return { price: { free, min: null, max: null, raw } };
  }
  const facts = Object.fromEntries(
    ['free', 'min', 'max'].map((field) => [field, fromList[field] ?? fromPage[field]]),
  );
  if (facts.free === true && readPrice(raw).free !== true) {
    return { price: { free: null, min: null, max: null, raw } };
  }
  const core = parsePrice(raw);
  const sameAsCore = Object.entries(facts).every(([field, value]) => core[field] === value);
  return sameAsCore ? { priceText: raw } : { price: { ...facts, raw } };
}

/** „Bezpłatne zapisy” to koszt zapisów, a nie wydarzenia, więc nie mogą dać `free: true`. */
function readPrice(text) {
  return parsePrice(text?.replace(/(?:bezpłatn|darmow)\p{L}* zapis\p{L}*/giu, 'zapisy'));
}

/** Łączy teksty o cenie, pomijając powtórzone. */
function joinPrices(texts) {
  const items = [...new Set(texts.map((text) => (
    redact(text).replace(PRICE_LABEL, '').replace(/[\s.;:–—-]+$/u, '')
  )))]
    // Z „Bilety – [kliknij tutaj]” po usunięciu linku nic nie wynika.
    .filter((text) => !['', 'bilety', 'bilet', 'wstep', 'cena', 'ceny', 'koszt'].includes(nameKey(text)));
  const keys = items.map((text) => ` ${nameKey(text)} `);
  const unique = items.filter((_, i) => !keys.some((key, j) => (
    key.includes(keys[i]) && (key !== keys[i] || j < i)
  )));
  return unique.join('; ') || null;
}

function mergePlace(listText, page) {
  const places = [listText, page?.place].map(parsePlace).filter(Boolean);
  if (places.length === 0) return {};
  const [first, second = first] = places;

  // „Miejsce: Pracownia” to sala, ale ulica inna niż Targ Rakowy oznacza sprzeczne miejsca.
  const note = fold(page?.placeNote ?? '');
  const otherStreet = /\b(?:ul|al|pl)\.|\b(?:ulica|aleja|plac) /.test(note) && !note.includes('targ rakowy');
  if (otherStreet && first.venueName) return {};
  if (first.placeText || second.placeText) {
    return nameKey(first.placeText) === nameKey(second.placeText) ? { placeText: first.placeText } : {};
  }
  const addresses = [first.address, second.address].filter(Boolean);
  const numbers = new Set(addresses.map((address) => /\d+\w?/.exec(address)?.[0]).filter(Boolean));
  const address = numbers.size > 1
    ? null
    : addresses.find((text) => /\d/.test(text)) ?? addresses[0] ?? null;
  return { venueName: first.venueName, address };
}

/**
 * Siedzibę IKM źródło zapisuje na kilka sposobów, więc ujednolicamy nazwę. Adres zostaje taki,
 * jaki podano: nie dopisujemy numeru ani miasta. Inne miejsca dzieli `normalizeActivity`.
 */
function parsePlace(text) {
  const clean = redact(text).replace(/,\s*Polska$/i, '');
  if (!clean || /^(?:rozne|kilka) (?:lokalizacj|miejsc)|^miejsce (?:zostanie|podamy|wkrotce)/.test(fold(clean))) {
    return null;
  }
  const parts = clean.split(',').map((part) => part.trim()).filter(Boolean);
  const isName = (part) => ['instytut kultury miejskiej', 'ikm'].includes(nameKey(part));
  const isStreet = (part) => /^targ rakowy(?: \d+)?$/.test(nameKey(part));
  const isCity = (part) => /^(?:\d{2} \d{3} )?gdansk$/.test(nameKey(part));
  const isHeadquarters = parts.some(isName)
    && parts.every((part) => isName(part) || isStreet(part) || isCity(part));
  if (!isHeadquarters) return { placeText: clean };

  const street = parts.find(isStreet);
  const address = street ? [street, parts.find(isCity)].filter(Boolean).join(', ') : null;
  return { venueName: IKM_NAME, address };
}

/** Schemat nie ma pola na PJM. Pętlę zapisujemy tylko z pola „Udogodnienia” tego wydarzenia. */
function readAccess(page, url) {
  const text = fold(page?.amenities ?? '');
  const hasLoop = /\bpetl[aei] indukcyjn/.test(text) && !/\b(?:brak|bez|nie)\b/.test(text);
  return hasLoop ? { access: { inductionLoop: true, sourceUrl: url } } : {};
}

// ——— Tekst ———

function squash(text) {
  return String(text ?? '').replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim();
}

/** Do porównań z regułami: bez diakrytyków, z jednym rodzajem myślnika. */
function plain(text) {
  return fold(squash(text)).replace(/\p{Pd}/gu, '-');
}

function markContacts(text) {
  return squash(text).replace(EMAIL, '‹kontakt›').replace(PHONE, '‹kontakt›');
}

function hasContact(text) {
  return markContacts(text).includes('‹kontakt›');
}

/** Usuwa numery telefonów i adresy e-mail, bo mogą należeć do konkretnych osób. */
function redact(text) {
  return squash(markContacts(text).replace(CONTACT_LABEL, '').replaceAll('‹kontakt›', ''));
}

/** Akapity jako listy wierszy rozdzielonych `<br>`. Pomija linki typu „[kliknij tutaj]”. */
function textBlocks($, element) {
  const root = element.clone();
  root.find('script,style,iframe').remove();
  root.find('a').each((_, link) => {
    const label = nameKey($(link).text());
    if (['tutaj', 'kliknij tutaj', 'kup bilet'].includes(label) || /^https? /.test(label)) $(link).remove();
  });
  root.find('*').addBack().contents().each((_, node) => {
    if (node.type === 'text') node.data = node.data.replace(/\s+/g, ' ');
  });
  root.find('br').replaceWith('\n');
  root.find(BLOCKS).prepend('\n\n').append('\n\n');
  return root.text().split(/\n{2,}/)
    .map((block) => block.split('\n').map(squash).filter(Boolean))
    .filter((lines) => lines.length > 0);
}
