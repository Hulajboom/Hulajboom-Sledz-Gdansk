/** Adapter Europejskiego Centrum Solidarności na próbkach z test/fixtures/ecs (bez sieci). */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { HttpError } from '../../server/core/errors.js';
import { normalizeActivity } from '../../server/core/normalize.js';
import ecs, {
  LIST_URL, readList, readPage, readTerm, VENUE_ADDRESS, VENUE_NAME,
} from '../../server/sources/ecs.js';

const FIXTURES = path.resolve(import.meta.dirname, '../fixtures/ecs');
const read = (name) => readFile(path.join(FIXTURES, name), 'utf8');
const list = await read('list.html');
const page = await read('event-hatalska.html');
const PAGE_URL = 'https://ecs.gda.pl/wydarzenia/natalia-hatalska-i-jej-rzecz/';
const NOW = new Date('2026-12-02T18:00:00Z');
/** Ta sama strona z innym terminem i miejscem – do sprawdzenia reguł bez nowych pobrań. */
const variant = (term, place) => page.replace('3/12/2026, 18.00', term).replace('<span>biblioteka ECS (1 piętro)</span>', `<span>${place}</span>`);

test('lista: 28 wydarzeń z rodzajem, miejscem i ceną; nieznany układ to błąd', () => {
  const items = readList(list);
  assert.equal(items.length, 28);
  const hatalska = items.find(({ url }) => url === PAGE_URL);
  assert.deepEqual(
    [hatalska.title, hatalska.kind, hatalska.place, hatalska.price],
    ['Natalia Hatalska i jej „Rzecz” / gdańska premiera', 'spotkanie autorskie', 'biblioteka ECS (1 piętro)', 'wstęp wolny'],
  );
  assert.throws(() => readList('<main>Przerwa</main>'), { code: 'INVALID_RESULT' });
});

test('strona wydarzenia i formaty terminu', () => {
  assert.deepEqual(readPage(page), {
    terms: [{ start: '2026-12-03T18:00:00', end: null }],
    place: 'biblioteka ECS (1 piętro)',
    price: 'wstęp wolny',
  });
  assert.equal(readPage('<main></main>'), null);
  assert.deepEqual(readTerm('3/12/2026, 18.00–20.30'), { start: '2026-12-03T18:00:00', end: '2026-12-03T20:30:00' });
  assert.deepEqual(readTerm('3/12/2026 – 4/12/2026'), { start: null, end: null, dateStart: '2026-12-03', dateEnd: '2026-12-04' });
  assert.equal(readTerm('wkrótce'), null);
});

test('parse: sala ECS to budynek ECS, samo „Gdańsk” bez adresu, inne miasto pomijamy, bez strony nie zgadujemy terminu', () => {
  const records = ecs.parse({ list, pages: [{ url: PAGE_URL, html: page }] });
  assert.equal(records.length, 1, 'tylko wydarzenie z odczytaną stroną');
  const [hatalska] = records;
  assert.deepEqual(
    [hatalska.start, hatalska.venueName, hatalska.address, hatalska.priceText],
    ['2026-12-03T18:00:00', VENUE_NAME, VENUE_ADDRESS, 'wstęp wolny'],
  );
  const one = normalizeActivity(hatalska, { source: ecs, now: NOW });
  assert.ok(one);
  assert.equal(one.price.free, true);

  const parseWith = (html) => ecs.parse({ list, pages: [{ url: PAGE_URL, html }] });
  assert.equal(parseWith(variant('3/12/2026, 18.00', 'Sala Małych Stoczniowców (3 piętro)'))[0].address, VENUE_ADDRESS);
  const city = parseWith(variant('3/12/2026, 18.00', 'Gdańsk'))[0];
  assert.deepEqual([city.placeText, city.address], ['Gdańsk', undefined]);
  assert.equal(parseWith(variant('3/12/2026, 18.00', 'Wejherowo')).length, 0);
  assert.equal(parseWith(variant('wkrótce', 'ECS')).length, 0);
});

test('fetch: lista i każda strona wydarzenia, strony z cache na 12 h; odmowa przerywa', async () => {
  const calls = [];
  const http = {
    getText: async (url, options) => { calls.push({ url, options }); return list; },
    get: async (url, options) => { calls.push({ url, options }); return { url, text: url === PAGE_URL ? page : '<main></main>' }; },
  };
  const records = await ecs.fetch({ http, now: NOW });
  assert.equal(records.length, 1);
  assert.equal(calls[0].url, LIST_URL);
  assert.equal(calls.length, 29);
  assert.ok(calls.slice(1).every(({ options }) => options.ttlMs === 12 * 3600_000));
  const refusing = {
    getText: async () => list,
    get: async () => { throw Object.assign(new HttpError('HTTP_STATUS', 'Odmowa'), { upstreamStatus: 403 }); },
  };
  await assert.rejects(ecs.fetch({ http: refusing, now: NOW }), { upstreamStatus: 403 });
});
