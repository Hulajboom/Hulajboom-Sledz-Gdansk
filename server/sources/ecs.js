import { load } from 'cheerio/slim';
import { SourceError } from '../core/errors.js';
import { fold } from '../core/text.js';

/**
 * Europejskie Centrum Solidarności (`ecs`). Lista `/wydarzenia` (karty `l-calendar__item`:
 * data bez roku, rodzaj, miejsce, cena) i strona każdego wydarzenia, której nagłówek ma pełny
 * termin w `<time>` („3/12/2026, 18.00”). Tylko GET; strony w cache na 12 h.
 * Warunki: docs/sources.md („Nowe źródła”).
 *
 * - Termin tylko ze strony wydarzenia; bez rozpoznanego terminu rekord pomijamy (nie zgadujemy).
 *   „18.00–20.00” daje koniec, zakres dat bez godziny – same daty.
 * - Miejsce: „ECS” albo sala z kalendarza ECS (piętro, sala, ogród zimowy, mediateka…) to budynek przy
 *   pl. Solidarności 1 (adres ze stopki strony ECS). Inne miejsce (np. samo „Gdańsk”) zostaje
 *   samą nazwą, bez adresu. Wydarzenia w innych miastach i online pomijamy.
 * - Cena tylko z „wstęp wolny”/„bezpłatne” albo kwoty; opisu nie kopiujemy.
 */
const HOMEPAGE = 'https://ecs.gda.pl/';
const HOST = new URL(HOMEPAGE).host;
export const LIST_URL = `${HOMEPAGE}wydarzenia`;
export const VENUE_NAME = 'Europejskie Centrum Solidarności';
export const VENUE_ADDRESS = 'pl. Solidarności 1, Gdańsk';
const DETAIL_TTL_MS = 12 * 3600_000;
const DAY = String.raw`(\d{1,2})\/(\d{1,2})\/(\d{4})`;
const TIME = String.raw`(\d{1,2})[.:](\d{2})`;
const DASH = String.raw`\s*[-–—]\s*`;
const AT_TIME = new RegExp(`^${DAY},?\\s+${TIME}(?:${DASH}${TIME})?$`);
const RANGE = new RegExp(`^${DAY}${DASH}${DAY}$`);
const ONLY_DAY = new RegExp(`^${DAY}$`);
// Sale z kalendarza ECS (piętra, sale, ogród zimowy, mediateka, biblioteka, wystawa stała, plac przed budynkiem).
const OWN_PLACE = /\becs\b|europejsk\w* centrum solidarnosci|\bpietr|\bsala\b|\bsale\b|ogrod zimowy|mediatek|bibliotek|wystawa stala|plac solidarnosci|foyer|audytorium/;
const OTHER_TOWN = /\b(?:sopot\w*|gdyni\w*|wejherow\w*|rumi\w*|redzi\w*|pruszcz\w*|tczew\w*|kartuz\w*|malbork\w*|elbl\w*|slupsk\w*|warszaw\w*|online|on-line|transmisja)\b/;
const CANCELLED = /\bodwolan[aeyo]\b|\bnie odbedzie sie\b/;
const FREE = /\bwstep wolny\b|\bbezplatn\w*\b|\bwstep bezplatny\b/;
const MAX_FAILED_SHARE = 0.1;
const MIN_ALLOWED_FAILURES = 2;
const PAGE_ERRORS = new Set(['HTTP_STATUS', 'NETWORK', 'TIMEOUT', 'TOO_LARGE', 'TOO_MANY_REDIRECTS', 'BAD_REDIRECT']);
const REFUSALS = new Set([401, 403, 429]);

export default {
  id: 'ecs',
  name: 'Europejskie Centrum Solidarności',
  homepage: HOMEPAGE,

  async fetch({ http }) {
    const list = await http.getText(LIST_URL, { accept: 'text/html' });
    const urls = [...new Set(readList(list).map(({ url }) => url))];
    const pages = [];
    for (const url of urls) {
      pages.push(await getPage(http, url));
      checkFailures(pages.filter(({ html }) => html === null).length, urls.length);
    }
    return this.parse({ list, pages });
  },

  /**
   * @param {{ list: string, pages: { url: string, html: string | null }[] }} payload
   * @returns {import('../core/normalize.js').RawActivity[]}
   */
  parse({ list, pages = [] }) {
    const byUrl = new Map(pages.map((page) => [page.url, page.html]));
    const seen = new Set();
    return readList(list).flatMap((item) => {
      if (seen.has(item.url)) return [];
      seen.add(item.url);
      const html = byUrl.get(item.url);
      const page = html ? readPage(html) : null;
      if (!page || page.terms.length === 0) return [];
      const placeName = page.place ?? item.place;
      const priceText = page.price ?? item.price;
      const placeKey = fold(placeName ?? '');
      if (CANCELLED.test(fold(item.title)) || OTHER_TOWN.test(placeKey)) return [];
      const where = !placeName || OWN_PLACE.test(placeKey)
        ? { venueName: VENUE_NAME, address: VENUE_ADDRESS }
        : { placeText: placeName };
      return page.terms.map((term) => ({
        kind: 'event',
        title: item.title,
        ...term,
        ...where,
        ...(priceText ? { priceText } : {}),
        tags: item.kind ? [item.kind] : [],
        source: { url: item.url },
      }));
    });
  },
};

/** Karty listy: tytuł, link, rodzaj, miejsce i cena (termin jest dopiero na stronie wydarzenia). */
export function readList(html) {
  const $ = load(html ?? '');
  const cards = $('.l-calendar__item').toArray();
  if (cards.length === 0) throw layoutError('brak kart kalendarza');
  return cards.flatMap((element) => {
    const card = $(element);
    const link = card.find('.l-calendar__item__info h3 a').first();
    const url = siteUrl(link.attr('href'));
    const title = link.text().replace(/\s+/g, ' ').replace(/\s*\/\s*$/, '').trim();
    if (!url || !title) return [];
    const labels = card.find('.l-calendar__item__info p > span').toArray().map((span) => clean($(span).text()));
    const price = clean(card.find('.l-calendar__item__info > span').last().text());
    return [{ title, url, kind: labels[0] || null, place: labels[1] || null, price: isPrice(price) ? price : null }];
  });
}

/**
 * Nagłówek strony wydarzenia: terminy z `<time>` oraz miejsce i cena z listy obok.
 * `null`, gdy strona ma nieznany układ.
 */
export function readPage(html) {
  const $ = load(html ?? '');
  const header = $('.l-header__info').first();
  if (header.length === 0) return null;
  const time = header.find('time').first();
  const lines = time.find('div').length
    ? time.find('div').toArray().map((div) => clean($(div).text()))
    : [clean(time.text())];
  const items = header.find('ul li').toArray().map((li) => clean($(li).text()));
  return {
    terms: lines.map(readTerm).filter(Boolean),
    place: items[1] || null,
    price: items.find(isPrice) ?? null,
  };
}

/** Jeden termin: data z godziną (i godziną końca), zakres dat albo sama data. */
export function readTerm(text) {
  const pad = (value) => String(value).padStart(2, '0');
  const day = (d, m, y) => `${y}-${pad(m)}-${pad(d)}`;
  let match = AT_TIME.exec(text);
  if (match) {
    const [, d, m, y, h, min, h2, min2] = match;
    return {
      start: `${day(d, m, y)}T${pad(h)}:${min}:00`,
      end: h2 ? `${day(d, m, y)}T${pad(h2)}:${min2}:00` : null,
    };
  }
  match = RANGE.exec(text);
  if (match) {
    const [, d, m, y, d2, m2, y2] = match;
    return { start: null, end: null, dateStart: day(d, m, y), dateEnd: day(d2, m2, y2) };
  }
  match = ONLY_DAY.exec(text);
  if (match) {
    const [, d, m, y] = match;
    return { start: null, end: null, dateStart: day(d, m, y), dateEnd: null };
  }
  return null;
}

function isPrice(text) {
  return Boolean(text) && (FREE.test(fold(text)) || /\d+\s*(?:zl|zł|pln)\b/i.test(text));
}

function clean(text) {
  return String(text ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function siteUrl(href) {
  if (!href || !URL.canParse(href, HOMEPAGE)) return null;
  const url = new URL(href, HOMEPAGE);
  return /^https?:$/.test(url.protocol) && url.host === HOST && url.pathname.startsWith('/wydarzenia/') ? url.href : null;
}

async function getPage(http, url) {
  try {
    const isSameHost = (address) => new URL(address).host === HOST;
    // Strona, której nie umiemy odczytać, nie może wrócić z cache przy następnym pobraniu.
    const cacheIf = (response) => isSameHost(response.url) && readPage(response.text) !== null;
    const response = await http.get(url, { accept: 'text/html', ttlMs: DETAIL_TTL_MS, cacheIf });
    return { url, html: isSameHost(response.url) ? response.text : null };
  } catch (err) {
    if (!PAGE_ERRORS.has(err?.code) || REFUSALS.has(err.upstreamStatus)) throw err;
    return { url, html: null };
  }
}

function checkFailures(failed, total) {
  const allowed = Math.min(Math.max(Math.floor(total * MAX_FAILED_SHARE), MIN_ALLOWED_FAILURES), total - 1);
  if (failed > allowed) throw layoutError(`nie udało się odczytać ${failed} z ${total} stron wydarzeń`);
}

function layoutError(message) {
  return new SourceError('INVALID_RESULT', `ECS: ${message}.`);
}
