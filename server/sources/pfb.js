import { load } from 'cheerio/slim';
import { SourceError } from '../core/errors.js';
import { fold } from '../core/text.js';

/**
 * Polska Filharmonia Bałtycka (`pfb`). Repertuar z oficjalnego RSS (`?format=feed&type=rss`)
 * i strona każdego wydarzenia z tabelą „Informacje o wydarzeniu” (data, cena, miejsce).
 * Tylko GET; strony wydarzeń w cache na 12 h. Warunki: docs/sources.md („Nowe źródła”).
 *
 * - Termin bierzemy ze strony („piątek, 4/12/2026, 19:00”, czas w Warszawie). Gdy strona nie
 *   działa, zostaje `pubDate` z RSS, które w tym źródle jest początkiem wydarzenia.
 * - Sale Filharmonii („Sala Koncertowa”, „Sala Kameralna”) to budynek przy ul. Ołowianka 1
 *   (adres ze stopki strony Filharmonii). Inne miejsce zostaje samą nazwą, bez adresu.
 * - Cena tylko z pola „Cena”; „Wyprzedany” i brak pola to nieznana cena.
 */
const HOMEPAGE = 'https://filharmonia.gda.pl/';
const HOST = new URL(HOMEPAGE).host;
export const RSS_URL = `${HOMEPAGE}repertuar?format=feed&type=rss`;
export const VENUE_NAME = 'Polska Filharmonia Bałtycka';
export const VENUE_ADDRESS = 'ul. Ołowianka 1, Gdańsk';
const DETAIL_TTL_MS = 12 * 3600_000;
const OWN_HALL = /^(?:sala (?:koncertowa|kameralna)|foyer|filharmonia|polska filharmonia baltycka)\b/;
const CANCELLED = /\bodwolan[aeyo]\b|\bnie odbedzie sie\b/;
const MAX_FAILED_SHARE = 0.1;
const MIN_ALLOWED_FAILURES = 2;
const PAGE_ERRORS = new Set(['HTTP_STATUS', 'NETWORK', 'TIMEOUT', 'TOO_LARGE', 'TOO_MANY_REDIRECTS', 'BAD_REDIRECT']);
const REFUSALS = new Set([401, 403, 429]);

export default {
  id: 'pfb',
  name: 'Polska Filharmonia Bałtycka',
  homepage: HOMEPAGE,

  async fetch({ http }) {
    const rss = await http.getText(RSS_URL, { accept: 'application/rss+xml' });
    const items = readRss(rss);
    const pages = [];
    for (const { url } of items) {
      pages.push(await getPage(http, url));
      checkFailures(pages.filter(({ html }) => html === null).length, items.length);
    }
    return this.parse({ rss, pages });
  },

  /**
   * @param {{ rss: string, pages: { url: string, html: string | null }[] }} payload
   * @returns {import('../core/normalize.js').RawActivity[]}
   */
  parse({ rss, pages = [] }) {
    const items = readRss(rss);
    const byUrl = new Map(pages.map((page) => [page.url, page.html]));
    return items.flatMap((item) => {
      const page = byUrl.get(item.url) ? readPage(byUrl.get(item.url)) : null;
      if (CANCELLED.test(fold(item.title))) return [];
      const start = page?.start ?? item.start;
      if (!start) return [];
      return [{
        kind: 'event',
        title: item.title,
        start,
        end: null,
        ...place(page?.place ?? null),
        ...(page?.price ? { priceText: page.price } : {}),
        tags: page?.categories ?? (item.category ? [item.category] : []),
        source: { url: item.url },
      }];
    });
  },
};

/** Pozycje RSS: tytuł, link w serwisie Filharmonii, kategoria i `pubDate` jako czas w Warszawie. */
export function readRss(xml) {
  if (typeof xml !== 'string' || !/<rss[\s>]/.test(xml)) throw layoutError('odpowiedź nie jest kanałem RSS');
  const $ = load(xml, { xml: true });
  return $('item').toArray().flatMap((element) => {
    const item = $(element);
    const title = item.find('title').first().text().replace(/\s+/g, ' ').trim();
    const url = siteUrl(item.find('link').first().text().trim());
    if (!title || !url) return [];
    return [{
      title,
      url,
      category: item.find('category').first().text().trim() || null,
      start: warsawTime(item.find('pubDate').first().text().trim()),
    }];
  });
}

/**
 * Tabela „Informacje o wydarzeniu”. `null`, gdy strona ma nieznany układ.
 * @returns {{ start: string | null, price: string | null, place: string | null, categories: string[] } | null}
 */
export function readPage(html) {
  if (typeof html !== 'string') return null;
  const $ = load(html);
  const rows = $('tr.eb-event-property').toArray();
  if (rows.length === 0) return null;
  const field = (label) => {
    const row = rows.find((element) => fold($(element).find('.eb-event-property-label').text().trim()) === label);
    return row ? $(row).find('.eb-event-property-value') : null;
  };
  const text = (cell) => (cell ? cell.text().replace(/\s+/g, ' ').trim() || null : null);
  const price = text(field('cena'));
  return {
    start: pageDate(text(field('data wydarzenia'))),
    price: price && /\d/.test(price) ? price : null,
    place: text(field('miejsce')),
    categories: field('kategorie')?.find('a').toArray().map((a) => $(a).text().trim()).filter(Boolean) ?? [],
  };
}

/** „piątek, 4/12/2026, 19:00” → `2026-12-04T19:00` (czas w Warszawie, bez przesunięcia). */
export function pageDate(text) {
  const match = /(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})/.exec(text ?? '');
  if (!match) return null;
  const [, day, month, year, hour, minute] = match;
  const pad = (value) => value.padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${minute}:00`;
}

/** `pubDate` (RFC 822 z przesunięciem) → czas w Warszawie bez przesunięcia. */
function warsawTime(text) {
  const instant = Date.parse(text);
  if (Number.isNaN(instant)) return null;
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(instant);
  return `${parts.replace(' ', 'T')}:00`;
}

function place(name) {
  if (!name) return { venueName: VENUE_NAME, address: VENUE_ADDRESS };
  return OWN_HALL.test(fold(name))
    ? { venueName: VENUE_NAME, address: VENUE_ADDRESS }
    : { venueName: name };
}

function siteUrl(href) {
  if (!href || !URL.canParse(href)) return null;
  const url = new URL(href);
  return /^https?:$/.test(url.protocol) && url.host.replace(/^www\./, '') === HOST ? url.href : null;
}

async function getPage(http, url) {
  try {
    const isSameHost = (address) => new URL(address).host.replace(/^www\./, '') === HOST;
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
  return new SourceError('INVALID_RESULT', `PFB: ${message}.`);
}
