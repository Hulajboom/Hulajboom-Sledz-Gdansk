/** Adapter Polskiej Filharmonii Bałtyckiej na próbkach z test/fixtures/pfb (bez sieci). */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { HttpError } from '../../server/core/errors.js';
import { normalizeActivity } from '../../server/core/normalize.js';
import pfb, {
  pageDate, readPage, readRss, RSS_URL, VENUE_ADDRESS, VENUE_NAME,
} from '../../server/sources/pfb.js';

const FIXTURES = path.resolve(import.meta.dirname, '../fixtures/pfb');
const read = (name) => readFile(path.join(FIXTURES, name), 'utf8');
const rss = await read('rss.xml');
const page = await read('event-koncert-symfoniczny.html');
const PAGE_URL = 'https://filharmonia.gda.pl/repertuar/2014-koncert-symfoniczny-laureat-i-nagrody-konkursu-wieniawskiego';
const NOW = new Date('2026-12-02T18:00:00Z');
const normalize = (raw) => raw.map((record) => normalizeActivity(record, { source: pfb, now: NOW }));

test('RSS: 10 pozycji z tytułem, linkiem w serwisie Filharmonii i początkiem w czasie Warszawy', () => {
  const items = readRss(rss);
  assert.equal(items.length, 10);
  assert.ok(items.every(({ url }) => url.startsWith('https://filharmonia.gda.pl/')));
  const own = items.find(({ url }) => url === PAGE_URL);
  assert.equal(own.start, '2026-12-04T19:00:00');
  assert.equal(own.category, 'Wydarzenia Filharmonii');
  assert.throws(() => readRss('<html></html>'), { code: 'INVALID_RESULT' });
});

test('strona wydarzenia: data, miejsce i kategorie z tabeli; „Wyprzedany” to nieznana cena', () => {
  const info = readPage(page);
  assert.deepEqual(info, {
    start: '2026-12-04T19:00:00',
    price: null,
    place: 'Sala Koncertowa',
    categories: ['Wydarzenia Filharmonii', 'Koncert symfoniczny'],
  });
  assert.equal(readPage('<main>Inny układ</main>'), null);
  assert.equal(pageDate('piątek, 4/12/2026, 19:00'), '2026-12-04T19:00:00');
  assert.equal(pageDate('brak daty'), null);
});

test('parse: sala Filharmonii to budynek przy Ołowiance; bez strony zostaje termin z RSS', () => {
  const records = pfb.parse({ rss, pages: [{ url: PAGE_URL, html: page }] });
  assert.equal(records.length, 10);
  const concert = records.find(({ source }) => source.url === PAGE_URL);
  assert.deepEqual(
    [concert.start, concert.venueName, concert.address, concert.priceText],
    ['2026-12-04T19:00:00', VENUE_NAME, VENUE_ADDRESS, undefined],
  );
  const normalized = normalize(records);
  assert.ok(normalized.every(Boolean), 'każdy rekord przechodzi normalizację');
  const one = normalized.find(({ source }) => source.url === PAGE_URL);
  assert.equal(one.price.free, null, 'nieznana cena nie jest darmowa');
  assert.equal(one.category, 'muzyka');
  assert.equal(one.source.url, PAGE_URL);
});

test('parse: inne miejsce zostaje samą nazwą, bez zgadywania adresu; odwołane wydarzenia pomijamy', () => {
  const elsewhere = page.replace('Sala Koncertowa', 'Dwór Artusa');
  const [moved] = pfb.parse({ rss, pages: [{ url: PAGE_URL, html: elsewhere }] }).filter(({ source }) => source.url === PAGE_URL);
  assert.deepEqual([moved.venueName, moved.address], ['Dwór Artusa', undefined]);
  const cancelled = rss.replace('Koncert symfoniczny – Bohdan Luts', 'ODWOŁANY Koncert symfoniczny – Bohdan Luts');
  assert.equal(pfb.parse({ rss: cancelled, pages: [] }).length, 9);
});

test('fetch: RSS i każda strona wydarzenia raz, strony z cache na 12 h; odmowa przerywa', async () => {
  const calls = [];
  const http = {
    getText: async (url, options) => { calls.push({ url, options }); return rss; },
    get: async (url, options) => {
      calls.push({ url, options });
      return { url, text: url === PAGE_URL ? page : '<main></main>' };
    },
  };
  const records = await pfb.fetch({ http, now: NOW });
  assert.equal(records.length, 10);
  assert.equal(calls[0].url, RSS_URL);
  const pages = calls.slice(1);
  assert.equal(pages.length, 10);
  assert.ok(pages.every(({ options }) => options.ttlMs === 12 * 3600_000));

  const refusing = {
    getText: async () => rss,
    get: async () => { throw Object.assign(new HttpError('HTTP_STATUS', 'Odmowa'), { upstreamStatus: 403 }); },
  };
  await assert.rejects(pfb.fetch({ http: refusing, now: NOW }), { upstreamStatus: 403 });
});
