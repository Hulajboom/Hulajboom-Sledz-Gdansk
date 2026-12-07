import { load } from 'cheerio/slim';
import { SourceError } from '../core/errors.js';
import { fold } from '../core/text.js';

/**
 * Teatr Wybrzeże (`wybrzeze`). Repertuar `/repertuar` (jedno zapytanie GET, HTML renderowany
 * po stronie serwera): każdy `<article>` to jeden termin z `<time dateTime="2026-12-08T19:00">`,
 * sceną i miastem („Duża Scena | Gdańsk”) oraz tytułem z linkiem do strony spektaklu
 * lub wydarzenia. Z `/api/*` nie korzystamy (robots.txt). Warunki: docs/sources.md.
 *
 * - Bez pełnego terminu (data + godzina) rekord pomijamy; odwołane pomijamy.
 * - Miejsce: adresy scen ze strony `/kontakt` teatru – Duża Scena: ul. Św. Ducha 2;
 *   Scena Malarnia i Stara Apteka: ul. Teatralna 2. Inna scena w Gdańsku zostaje samą
 *   nazwą bez adresu. Spektakle poza Gdańskiem (Scena Kameralna w Sopocie) pomijamy.
 * - Cena tylko z „wstęp wolny”; „Kup bilet” bez kwoty to cena nieznana. Opisów nie kopiujemy.
 */
const HOMEPAGE = 'https://teatrwybrzeze.pl/';
const HOST = new URL(HOMEPAGE).host;
export const LIST_URL = `${HOMEPAGE}repertuar`;
export const THEATRE = 'Teatr Wybrzeże';
/** Sceny w Gdańsku z adresami ze strony /kontakt (klucz: nazwa sceny po `fold`). */
export const STAGES = {
  'duza scena': 'ul. Św. Ducha 2, Gdańsk',
  'scena malarnia': 'ul. Teatralna 2, Gdańsk',
  'stara apteka': 'ul. Teatralna 2, Gdańsk',
};
const START = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/;
const CANCELLED = /\bodwolan\w*\b|\bnie odbedzie sie\b/;
const FREE = /\bwstep wolny|\bbezplatn/;

export default {
  id: 'wybrzeze',
  name: 'Teatr Wybrzeże',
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
      if (!card.start || card.cancelled || fold(card.city ?? '') !== 'gdansk') return [];
      const address = STAGES[fold(card.stage ?? '')];
      const venueName = card.stage ? `${THEATRE} – ${card.stage}` : THEATRE;
      return [{
        kind: 'event',
        title: card.title,
        start: card.start,
        end: null,
        ...(address ? { venueName, address } : { placeText: venueName }),
        ...(card.free ? { priceText: 'wstęp wolny' } : {}),
        tags: [card.kind],
        source: { url: card.url },
      }];
    });
  },
};

/**
 * Terminy z repertuaru. `start` jest `null`, gdy brak pełnego terminu.
 * @returns {{ title: string, url: string, start: string | null, stage: string | null, city: string | null,
 *   kind: string, free: boolean, cancelled: boolean }[]}
 */
export function readList(html) {
  const $ = load(html ?? '');
  const cards = $('article').toArray();
  if (cards.length === 0) throw layoutError('brak terminów w repertuarze');
  return cards.flatMap((element) => {
    const card = $(element);
    const link = card.find('h3 a[href]').first();
    const url = siteUrl(link.attr('href'));
    const title = link.text().replace(/\s+/g, ' ').trim();
    if (!url || !title) return [];
    const match = START.exec(card.find('time[datetime]').first().attr('datetime') ?? '');
    const [stage, city] = card.find('p').first().find('span').toArray()
      .map((span) => clean($(span).text())).filter((text) => text && text !== '|');
    const text = fold(clean(card.text()));
    return [{
      title,
      url,
      start: match ? `${match[1]}T${match[2]}:${match[3]}:00` : null,
      stage: stage || null,
      city: city || null,
      kind: new URL(url).pathname.startsWith('/spektakle/') ? 'spektakl' : 'wydarzenie',
      free: FREE.test(text),
      cancelled: CANCELLED.test(text),
    }];
  });
}

function clean(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

function siteUrl(href) {
  if (!href || !URL.canParse(href, HOMEPAGE)) return null;
  const url = new URL(href, HOMEPAGE);
  return url.protocol === 'https:' && url.host === HOST && /^\/(spektakle|wydarzenia)\//.test(url.pathname) ? url.href : null;
}

function layoutError(message) {
  return new SourceError('INVALID_RESULT', `Teatr Wybrzeże: ${message}.`);
}
