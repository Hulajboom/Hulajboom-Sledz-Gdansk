import { load } from 'cheerio/slim';
import { SourceError } from '../core/errors.js';
import { fold } from '../core/text.js';

/**
 * Gdański Teatr Szekspirowski (`szekspir`). Kalendarium `/kalendarium/` (jedno zapytanie GET):
 * każda karta `type-bilety` to jeden termin z datą („12 gru 2026”), godziną („18.00”),
 * tytułem, rodzajem (klasy `wydarzenie-…`) i czasem trwania („Czas:1h30”).
 * Warunki: docs/sources.md („Nowe źródła”).
 *
 * - Karty bez dokładnego terminu (zakresy wystaw, stałe zwiedzanie) pomijamy – nie zgadujemy.
 * - Koniec tylko z „Czas:” (godziny i minuty).
 * - Cena: tylko oznaczenie „wstęp wolny” (klasa `wydarzenie-wstep-wolny`); inaczej nieznana.
 * - Miejsce: kalendarium teatru, więc budynek przy ul. Wojciecha Bogusławskiego 1 (adres ze
 *   stopki strony teatru). Opisów nie kopiujemy.
 */
const HOMEPAGE = 'https://teatrszekspirowski.pl/';
const HOST = new URL(HOMEPAGE).host;
export const LIST_URL = `${HOMEPAGE}kalendarium/`;
export const VENUE_NAME = 'Gdański Teatr Szekspirowski';
export const VENUE_ADDRESS = 'ul. Wojciecha Bogusławskiego 1, Gdańsk';
const MONTHS = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
const DATE = new RegExp(`^(\\d{1,2}) (${MONTHS.join('|')}) (\\d{4})$`);
const TIME = /^(\d{1,2})[.:](\d{2})$/;
const DURATION = /^czas:\s*(\d{1,2})\s*h\s*(\d{1,2})?/i;
const CANCELLED = /\bodwolan[aeyo]\b|\bnie odbedzie sie\b/;
const MINUTE_MS = 60_000;

export default {
  id: 'szekspir',
  name: 'Gdański Teatr Szekspirowski',
  homepage: HOMEPAGE,

  async fetch({ http }) {
    return this.parse({ list: await http.getText(LIST_URL, { accept: 'text/html' }) });
  },

  /**
   * @param {{ list: string }} payload
   * @returns {import('../core/normalize.js').RawActivity[]}
   */
  parse({ list }) {
    return readList(list).flatMap((card) => {
      if (!card.start || CANCELLED.test(fold(card.title))) return [];
      return [{
        kind: 'event',
        title: card.title,
        start: card.start,
        end: card.minutes ? addMinutes(card.start, card.minutes) : null,
        venueName: VENUE_NAME,
        address: VENUE_ADDRESS,
        ...(card.kinds.includes('wstep-wolny') ? { priceText: 'wstęp wolny' } : {}),
        tags: card.kinds.filter((kind) => kind !== 'wstep-wolny'),
        source: { url: card.url },
      }];
    });
  },
};

/**
 * Karty kalendarium. `start` jest `null`, gdy karta nie ma dokładnej daty i godziny.
 * @returns {{ title: string, url: string, start: string | null, minutes: number | null, kinds: string[] }[]}
 */
export function readList(html) {
  const $ = load(html ?? '');
  const cards = $('[class*="type-bilety"]').toArray();
  if (cards.length === 0) throw layoutError('brak kart kalendarium');
  return cards.flatMap((element) => {
    const card = $(element);
    const title = card.find('.elementor-widget-dyncontel-acf').first().text().replace(/\s+/g, ' ').trim();
    const url = card.find('a[href]').toArray().map((a) => siteUrl($(a).attr('href'))).find(Boolean);
    if (!title || !url) return [];
    const texts = card.find('p').toArray().map((p) => $(p).text().replace(/\u00a0/g, ' ').trim());
    const date = texts.map((text) => DATE.exec(text)).find(Boolean);
    const time = texts.map((text) => TIME.exec(text)).find(Boolean);
    const duration = texts.map((text) => DURATION.exec(text)).find(Boolean);
    const pad = (value) => String(value).padStart(2, '0');
    const start = date && time
      ? `${date[3]}-${pad(MONTHS.indexOf(date[2]) + 1)}-${pad(date[1])}T${pad(time[1])}:${time[2]}:00`
      : null;
    return [{
      title,
      url,
      start,
      minutes: duration ? Number(duration[1]) * 60 + Number(duration[2] ?? 0) : null,
      kinds: (card.attr('class')?.match(/\bwydarzenie-[a-z0-9-]+/g) ?? []).map((kind) => kind.slice('wydarzenie-'.length)),
    }];
  });
}

/** Czas w Warszawie bez przesunięcia + minuty. */
function addMinutes(local, minutes) {
  const [date, time] = local.split('T');
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm) + minutes * MINUTE_MS).toISOString().slice(0, 19);
}

/** Tylko strony wydarzeń w serwisie teatru (bez linków do sprzedaży biletów). */
function siteUrl(href) {
  if (!href || !URL.canParse(href, HOMEPAGE)) return null;
  const url = new URL(href, HOMEPAGE);
  return /^https?:$/.test(url.protocol) && url.host === HOST && url.pathname.startsWith('/event/') ? url.href : null;
}

function layoutError(message) {
  return new SourceError('INVALID_RESULT', `Teatr Szekspirowski: ${message}.`);
}
