import { load } from 'cheerio/slim';
import { SourceError } from '../core/errors.js';
import { fold } from '../core/text.js';

/**
 * Opera Bałtycka (`opera`). Repertuar z listy `/repertuar` i strona każdego spektaklu
 * („Informacje szczegółowe”: czas trwania, cena). Tylko GET; strony w cache na 12 h.
 * Warunki: docs/sources.md („Nowe źródła”).
 *
 * - Termin jest w adresie spektaklu: `/wydarzenie/<slug>/2026-12-05_18:00` (czas w Warszawie).
 * - Koniec tylko wtedy, gdy strona podaje „Czas trwania” w minutach.
 * - Strony nie podają miejsca; to repertuar Opery, więc miejscem jest jej budynek przy
 *   al. Zwycięstwa 15 (adres ze stopki każdej strony Opery).
 * - Cena tylko z pola „Cena” z kwotą; opisu nie kopiujemy.
 */
const HOMEPAGE = 'https://operabaltycka.pl/';
const HOST = new URL(HOMEPAGE).host;
export const LIST_URL = `${HOMEPAGE}repertuar`;
export const VENUE_NAME = 'Opera Bałtycka';
export const VENUE_ADDRESS = 'al. Zwycięstwa 15, Gdańsk';
const DETAIL_TTL_MS = 12 * 3600_000;
const TERM = /\/wydarzenie\/[^/]+\/(\d{4}-\d{2}-\d{2})_(\d{2}):(\d{2})$/;
const CANCELLED = /\bodwolan[aeyo]\b|\bnie odbedzie sie\b/;
const MAX_FAILED_SHARE = 0.1;
const MIN_ALLOWED_FAILURES = 2;
const PAGE_ERRORS = new Set(['HTTP_STATUS', 'NETWORK', 'TIMEOUT', 'TOO_LARGE', 'TOO_MANY_REDIRECTS', 'BAD_REDIRECT']);
const REFUSALS = new Set([401, 403, 429]);
const MINUTE_MS = 60_000;

export default {
  id: 'opera',
  name: 'Opera Bałtycka',
  homepage: HOMEPAGE,

  async fetch({ http }) {
    const list = await http.getText(LIST_URL, { accept: 'text/html' });
    const items = readList(list);
    const pages = [];
    for (const { url } of items) {
      pages.push(await getPage(http, url));
      checkFailures(pages.filter(({ html }) => html === null).length, items.length);
    }
    return this.parse({ list, pages });
  },

  /**
   * @param {{ list: string, pages: { url: string, html: string | null }[] }} payload
   * @returns {import('../core/normalize.js').RawActivity[]}
   */
  parse({ list, pages = [] }) {
    const byUrl = new Map(pages.map((page) => [page.url, page.html]));
    return readList(list).flatMap((item) => {
      if (CANCELLED.test(fold(item.title))) return [];
      const html = byUrl.get(item.url);
      const details = html ? readPage(html) : null;
      return [{
        kind: 'event',
        title: item.title,
        start: item.start,
        end: details?.minutes ? addMinutes(item.start, details.minutes) : null,
        venueName: VENUE_NAME,
        address: VENUE_ADDRESS,
        ...(details?.price ? { priceText: details.price } : {}),
        tags: item.label ? [item.label] : [],
        source: { url: item.url },
      }];
    });
  },
};

/** Karty repertuaru: tytuł, rodzaj i termin z adresu spektaklu. */
export function readList(html) {
  const $ = load(html ?? '');
  const cards = $('.repertoire-list-item').toArray();
  if (cards.length === 0) throw layoutError('brak kart repertuaru');
  const seen = new Set();
  return cards.flatMap((element) => {
    const card = $(element);
    const title = card.find('.repertoire-list-item__title').first().text().replace(/\s+/g, ' ').trim();
    const href = card.find('a[href*="/wydarzenie/"]').first().attr('href');
    const url = siteUrl(href);
    const term = url ? TERM.exec(new URL(url).pathname) : null;
    if (!title || !term || seen.has(url)) return [];
    seen.add(url);
    const [, date, hour, minute] = term;
    return [{
      title,
      url,
      start: `${date}T${hour}:${minute}:00`,
      label: card.find('.repertoire-list-item__label').first().text().trim() || null,
    }];
  });
}

/**
 * „Informacje szczegółowe”: czas trwania w minutach i cena z kwotą. `null` przy nieznanym układzie.
 * @returns {{ minutes: number | null, price: string | null } | null}
 */
export function readPage(html) {
  const $ = load(html ?? '');
  const cards = $('.event-detail__card').toArray();
  if (cards.length === 0) return null;
  const field = (label) => {
    const card = cards.find((element) => fold($(element).find('.event-detail__card-title').text().trim()) === label);
    if (!card) return null;
    const node = $(card).clone();
    node.find('.event-detail__card-title').remove();
    return node.text().replace(/\s+/g, ' ').trim() || null;
  };
  const duration = /^(\d{1,3})\s*min/.exec(field('czas trwania') ?? '');
  const price = field('cena');
  return {
    minutes: duration ? Number(duration[1]) : null,
    price: price && /\d/.test(price) ? price : null,
  };
}

/** Czas w Warszawie bez przesunięcia + minuty (lokalnie, więc działa też przy zmianie czasu). */
function addMinutes(local, minutes) {
  const [date, time] = local.split('T');
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d, hh, mm) + minutes * MINUTE_MS);
  return shifted.toISOString().slice(0, 19);
}

function siteUrl(href) {
  if (!href || !URL.canParse(href, HOMEPAGE)) return null;
  const url = new URL(href, HOMEPAGE);
  return /^https?:$/.test(url.protocol) && url.host === HOST ? url.href : null;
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
  if (failed > allowed) throw layoutError(`nie udało się odczytać ${failed} z ${total} stron spektakli`);
}

function layoutError(message) {
  return new SourceError('INVALID_RESULT', `Opera: ${message}.`);
}
