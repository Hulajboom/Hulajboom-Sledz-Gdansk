/** Odczyt stron wbpg.org.pl: sama struktura, bez decyzji, co pokazujemy. */
import { load } from 'cheerio';
import { makeDate } from '../../core/time.js';

export const HOST = 'https://wbpg.org.pl';
export const LIST_URL = `${HOST}/nadchodzace-wydarzenia/`;
export const SITEMAP_URL = `${HOST}/filia-sitemap.xml`;

const EVENT_PATH = /^\/wydarzenia\/[^/]+\/$/;
const BRANCH_PATH = /^\/filia\/[^/]+\/$/;
/** Pełne zdania WordPressa. Samo „krytyczne” jest też w tytułach wydarzeń. */
const CRITICAL_ERROR = /wystąpił krytyczny błąd|there has been a critical error/i;
const BLOCKS = 'p,div,li,h1,h2,h3,h4,h5,h6,tr,dt,dd,blockquote';

/** Strona ma kod 200, ale nie da się jej zaufać albo ma inny układ niż znany. */
export class LayoutError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(`wbpg: ${message}`);
    this.name = 'LayoutError';
    this.code = 'WBPG_LAYOUT';
  }
}

/**
 * Jedna spacja, bez znaków niewidocznych. Ozdobne litery Unicode („𝗕𝗶𝗯𝗹𝗶𝗼𝘁𝗲𝗸𝗮”, używane też
 * w komunikatach o zamknięciu) zamienia na zwykłe. Innych znaków, np. „…”, nie zmienia.
 */
export function clean(text) {
  return String(text ?? '')
    .replace(/[\u{1D400}-\u{1D7FF}]+/gu, (letters) => letters.normalize('NFKC'))
    .normalize('NFC')
    .replace(/\p{Cf}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** @returns {string | null} adres strony wydarzenia w tym serwisie */
export function eventUrl(href) {
  return pageUrl(href, EVENT_PATH);
}

/** @returns {string | null} adres strony filii w tym serwisie (bez listy `/filia/`) */
export function branchUrl(href) {
  return pageUrl(href, BRANCH_PATH);
}

function pageUrl(href, path) {
  if (!href || !URL.canParse(href, HOST)) return null;
  const url = new URL(href, HOST);
  return url.origin === HOST && !url.username && path.test(url.pathname) ? HOST + url.pathname : null;
}

/**
 * Wczytuje HTML bez skryptów (są w nich zakodowane adresy e-mail). Ucięta strona jest błędem,
 * bo mogłoby w niej brakować kolejnych wydarzeń albo komunikatu o zamknięciu.
 */
function loadPage(html, name) {
  if (typeof html !== 'string' || !/<\/html>\s*(?:<!--[\s\S]*-->\s*)?$/i.test(html)) {
    throw new LayoutError(`niepełna strona: ${name}`);
  }
  const $ = load(html);
  $('script,style,noscript,template,iframe,svg').remove();
  if (CRITICAL_ERROR.test($('body').text())) throw new LayoutError(`błąd krytyczny WordPressa: ${name}`);
  return $;
}

/** Wiersze tekstu: każdy akapit, punkt listy i `<br>` zaczyna nowy. */
function textLines($, elements) {
  const copy = elements.clone();
  // „eeb-…” to adres e-mail odsłaniany skryptem, a tagi pod opisem nie są jego częścią.
  copy.find('[id^="eeb-"], .single-tag-box').remove();
  copy.find('br').replaceWith('\n');
  copy.find(BLOCKS).prepend('\n').append('\n');
  return copy.toArray().flatMap((element) => $(element).text().split('\n')).map(clean).filter(Boolean);
}

/**
 * @typedef {object} EventBox kafelek wydarzenia z listy albo ze strony filii
 * @property {string} url
 * @property {string} title
 * @property {string | null} date
 * @property {string | null} dateEnd tylko z jawnego zakresu dat
 * @property {string} timeText
 */

/** @returns {EventBox | null} */
function readBox($, element) {
  const box = $(element);
  const url = box.find('a').toArray().map((link) => eventUrl($(link).attr('href'))).find(Boolean);
  const title = clean(box.find('h2, h3').first().text());
  if (!url || !title) return null;
  const [dateText = '', timeText = ''] = box.find('.meta span').toArray().map((span) => clean($(span).text()));
  const dates = [...dateText.matchAll(/\d{1,2}[./]\d{1,2}[./]\d{4}/g)].map(([text]) => readDate(text));
  return { url, title, date: dates[0] ?? null, dateEnd: dates[1] ?? null, timeText };
}

/** @returns {string | null} `YYYY-MM-DD` z `DD.MM.RRRR` albo `DD/MM/RRRR` */
export function readDate(text) {
  const match = /^(\d{1,2})([./])(\d{1,2})\2(\d{4})$/.exec(clean(text));
  return match ? makeDate(Number(match[4]), Number(match[3]), Number(match[1])) : null;
}

/**
 * Strona listy. Zgłasza błąd, gdy nie ma kafelków, większość nie ma linku, tytułu lub daty
 * albo gdy są dalsze strony, ale nie ma do nich przycisku „dalej”.
 *
 * @param {string} html
 * @param {string} url
 * @returns {{ boxes: EventBox[], next: string | null }}
 */
export function parseListPage(html, url) {
  const $ = loadPage(html, 'lista wydarzeń');
  const elements = $('.event-box').toArray();
  const boxes = elements.map((element) => readBox($, element)).filter(Boolean);
  const dated = boxes.filter(({ date }) => date !== null);
  if (dated.length === 0 || dated.length * 2 < elements.length) {
    throw new LayoutError('nie rozpoznano pozycji na liście wydarzeń');
  }

  const current = listPageNumber(url) ?? 1;
  const pages = $('a[href*="paged1="]').toArray()
    .map((link) => listPageNumber(new URL($(link).attr('href'), url).href)).filter(Boolean);
  const hasMore = pages.some((page) => page > current);
  const href = $('a.next.page-numbers').first().attr('href');
  if (!href) {
    if (hasMore) throw new LayoutError('brak linku do następnej strony listy');
    return { boxes, next: null };
  }
  const next = new URL(href, url);
  if (listPageNumber(next.href) !== current + 1) throw new LayoutError('nieoczekiwany link do następnej strony listy');
  return { boxes, next: next.href };
}

/** Numer strony tylko dla adresu listy w tym serwisie. */
function listPageNumber(href) {
  const url = new URL(href);
  if (url.origin + url.pathname !== LIST_URL) return null;
  return /^\d{1,3}$/.test(url.searchParams.get('paged1') ?? '') ? Number(url.searchParams.get('paged1')) : null;
}

/**
 * Adresy stron filii z sitemapy, bez listy `/filia/`.
 * @param {string} xml
 * @returns {string[]}
 */
export function parseSitemap(xml) {
  if (typeof xml !== 'string' || !/<\/urlset>\s*(?:<!--[\s\S]*-->\s*)?$/.test(xml)) {
    throw new LayoutError('niepełna sitemapa filii');
  }
  const $ = load(xml, { xml: true });
  const urls = $('url > loc').toArray().map((loc) => branchUrl(clean($(loc).text()))).filter(Boolean);
  if (urls.length === 0) throw new LayoutError('sitemapa nie zawiera filii');
  return [...new Set(urls)];
}

/**
 * @typedef {object} EventPage
 * @property {string} title
 * @property {string[]} labels etykiety nad tytułem
 * @property {string[]} branches adresy podlinkowanych filii
 * @property {string[]} intro wiersze krótkiego opisu
 * @property {string[]} body wiersze opisu
 * @property {string | null} date
 * @property {string | null} dateEnd „Data zakończenia wydarzenia”
 * @property {string} timeText
 */

/** @param {string} html @returns {EventPage} */
export function parseEventPage(html) {
  const $ = loadPage(html, 'wydarzenie');
  const title = clean($('h1.post-title').first().text());
  const side = $('.content-place-right').first();
  if (!title || side.length === 0) throw new LayoutError('nie rozpoznano strony wydarzenia');

  // Wartość jest zaraz po etykiecie. Data początku i końca mają tę samą klasę.
  const field = (label) => {
    const matches = side.children('span').filter((_, span) => clean($(span).text()) === label);
    return matches.length === 1 ? clean(matches.next('div').text()) : '';
  };
  const links = side.find('.sidebar-post-filia a').toArray().map((link) => branchUrl($(link).attr('href')));
  return {
    title,
    labels: $('.post-taxonomy-for').toArray().map((label) => clean($(label).text())).filter(Boolean),
    branches: [...new Set(links.filter(Boolean))],
    intro: textLines($, $('.post-short-desc').first()),
    body: textLines($, $('.content-place-left').first()),
    date: readDate(field('Data wydarzenia')),
    dateEnd: readDate(field('Data zakończenia wydarzenia')),
    timeText: field('Godzina wydarzenia'),
  };
}

/**
 * @typedef {object} BranchPage
 * @property {string} title
 * @property {string} addressText
 * @property {string} phoneText tylko z etykiety „Numer telefonu”
 * @property {{ day: string, hours: string }[]} days
 * @property {boolean} hasHoursNote dodatkowy tekst obok tabeli godzin
 * @property {string[]} directions adresy z bloku „Jak dojechać?”
 * @property {EventBox[]} boxes
 * @property {string[]} lines pozostały tekst strony (do szukania komunikatów, nie do pokazywania)
 */

/**
 * Z danych kontaktowych czyta tylko telefon i adres. Nazwisko kierownika i e-mail pomija.
 * @param {string} html
 * @returns {BranchPage}
 */
export function parseBranchPage(html) {
  const $ = loadPage(html, 'filia');
  const title = clean($('.branch-title h1').first().text());
  const field = (label) => {
    const rows = $('.details-row').filter((_, row) => clean($(row).text()) === label);
    return rows.length === 1 ? clean(rows.next('span').text()) : '';
  };
  const addressText = field('Adres');
  if (!title || !addressText) throw new LayoutError('nie rozpoznano strony filii');

  const table = $('.days');
  const days = table.find('.days-row').toArray().map((row) => ({
    day: clean($(row).find('.day').text()),
    hours: clean($(row).find('.hour').text()),
  }));
  const note = table.parent().clone();
  note.find('.detail-title, .days-row').remove();
  const directions = $('.how-to-get a').toArray().map((link) => $(link).attr('href') ?? '');
  const boxes = $('.event-box, .upcoming-box').toArray().map((element) => readBox($, element)).filter(Boolean);

  // Usuwamy to, co nie jest tekstem tej filii albo zostało już odczytane wyżej.
  const rest = $('body').clone();
  rest.find('header,footer,nav,form,.event-box,.upcoming-box,.recommended-book-list,.details-row,.details-row + span')
    .remove();
  rest.find('.recommended-mobile,.days,.detail-title,.how-to-get,.equipments,.branch-title,.wbpg-access').remove();
  return {
    title,
    addressText,
    phoneText: field('Numer telefonu'),
    days,
    hasHoursNote: table.length !== 1 || clean(note.text()) !== '',
    directions,
    boxes,
    lines: textLines($, rest),
  };
}
