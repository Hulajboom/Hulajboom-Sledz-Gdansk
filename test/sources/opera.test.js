/** Adapter Opery Bałtyckiej na próbkach z test/fixtures/opera (bez sieci). */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { HttpError } from '../../server/core/errors.js';
import { normalizeActivity } from '../../server/core/normalize.js';
import opera, {
  LIST_URL, readList, readPage, VENUE_ADDRESS, VENUE_NAME,
} from '../../server/sources/opera.js';

const FIXTURES = path.resolve(import.meta.dirname, '../fixtures/opera');
const read = (name) => readFile(path.join(FIXTURES, name), 'utf8');
const list = await read('list.html');
const page = await read('event-pomposo.html');
const PAGE_URL = 'https://operabaltycka.pl/wydarzenie/pomposo-i/2026-12-08_11:00';
const NOW = new Date('2026-12-02T18:00:00Z');

test('lista: 20 terminów, termin z adresu spektaklu, rodzaj z etykiety', () => {
  const items = readList(list);
  assert.equal(items.length, 20);
  assert.deepEqual(items[0], {
    title: 'Straszny dwór',
    url: 'https://operabaltycka.pl/wydarzenie/straszny-dwor-1/2026-12-05_18:00',
    start: '2026-12-05T18:00:00',
    label: 'opera',
  });
  assert.throws(() => readList('<main>Przerwa</main>'), { code: 'INVALID_RESULT' });
});

test('strona spektaklu: czas trwania i cena z „Informacji szczegółowych”', () => {
  assert.deepEqual(readPage(page), { minutes: 55, price: '40 zł' });
  assert.equal(readPage('<main></main>'), null);
});

test('parse: koniec = początek + czas trwania, miejsce to budynek Opery, rekordy przechodzą normalizację', () => {
  const records = opera.parse({ list, pages: [{ url: PAGE_URL, html: page }] });
  assert.equal(records.length, 20);
  const pomposo = records.find(({ source }) => source.url === PAGE_URL);
  assert.deepEqual(
    [pomposo.start, pomposo.end, pomposo.venueName, pomposo.address, pomposo.priceText],
    ['2026-12-08T11:00:00', '2026-12-08T11:55:00', VENUE_NAME, VENUE_ADDRESS, '40 zł'],
  );
  const withoutPage = records.find(({ source }) => source.url !== PAGE_URL);
  assert.deepEqual([withoutPage.end, withoutPage.priceText], [null, undefined], 'bez strony nie zgadujemy końca ani ceny');
  const normalized = records.map((record) => normalizeActivity(record, { source: opera, now: NOW }));
  assert.ok(normalized.every(Boolean));
  const one = normalized.find(({ source }) => source.url === PAGE_URL);
  assert.deepEqual([one.price.min, one.price.max], [40, 40]);
});

test('fetch: lista i każda strona spektaklu, strony z cache na 12 h; odmowa przerywa', async () => {
  const calls = [];
  const http = {
    getText: async (url, options) => { calls.push({ url, options }); return list; },
    get: async (url, options) => { calls.push({ url, options }); return { url, text: url === PAGE_URL ? page : '<main></main>' }; },
  };
  const records = await opera.fetch({ http, now: NOW });
  assert.equal(records.length, 20);
  assert.equal(calls[0].url, LIST_URL);
  assert.equal(calls.length, 21);
  assert.ok(calls.slice(1).every(({ options }) => options.ttlMs === 12 * 3600_000));

  const refusing = {
    getText: async () => list,
    get: async () => { throw Object.assign(new HttpError('HTTP_STATUS', 'Odmowa'), { upstreamStatus: 429 }); },
  };
  await assert.rejects(opera.fetch({ http: refusing, now: NOW }), { upstreamStatus: 429 });
});
