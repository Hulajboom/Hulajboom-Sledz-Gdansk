/** Adapter Gdańskiego Teatru Szekspirowskiego na próbce z test/fixtures/szekspir (bez sieci). */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { HttpError } from '../../server/core/errors.js';
import { normalizeActivity } from '../../server/core/normalize.js';
import szekspir, {
  LIST_URL, readList, VENUE_ADDRESS, VENUE_NAME,
} from '../../server/sources/szekspir.js';

const list = await readFile(path.resolve(import.meta.dirname, '../fixtures/szekspir/kalendarium.html'), 'utf8');
const NOW = new Date('2026-12-02T08:00:00Z');

test('kalendarium: 24 karty, 20 z dokładnym terminem; zakresy wystaw i stałe zwiedzanie bez terminu', () => {
  const cards = readList(list);
  assert.equal(cards.length, 24);
  assert.equal(cards.filter(({ start }) => start).length, 20);
  const majewska = cards.find(({ url }) => url.endsWith('/alicja-majewska-wlodzimierz-korcz-z-warsaw-string-quartet/'));
  assert.deepEqual([majewska.start, majewska.kinds], ['2026-12-12T18:00:00', ['koncert', 'premiera', 'zlota-estrada']]);
  assert.throws(() => readList('<main>Przerwa</main>'), { code: 'INVALID_RESULT' });
});

test('parse: koniec z „Czas:”, „wstęp wolny” jako cena, miejsce to budynek teatru, bez linków do sprzedaży', () => {
  const records = szekspir.parse({ list });
  assert.equal(records.length, 20);
  assert.ok(records.every(({ source }) => source.url.startsWith('https://teatrszekspirowski.pl/event/')));
  const game = records.find(({ title }) => title === 'Game Over');
  assert.deepEqual([game.start, game.end, game.venueName, game.address], ['2026-12-02T10:00:00', '2026-12-02T11:30:00', VENUE_NAME, VENUE_ADDRESS]);
  const play = records.find(({ title, start }) => title === '1989' && start === '2026-12-29T19:00:00');
  assert.equal(play.end, '2026-12-29T21:45:00');
  const ralph = records.find(({ title }) => title.startsWith('Ralph Kaminski'));
  assert.deepEqual([ralph.end, ralph.priceText], [null, undefined], 'bez czasu i ceny nic nie zgadujemy');

  const normalized = records.map((record) => normalizeActivity(record, { source: szekspir, now: NOW }));
  assert.ok(normalized.every(Boolean), 'każdy rekord przechodzi normalizację');
  const ids = new Set(normalized.map(({ id }) => id));
  assert.equal(ids.size, normalized.length, 'kolejne terminy tego samego spektaklu mają osobne id');
  const free = normalized.find(({ title }) => title === 'Teatr między odwagą a troską');
  assert.equal(free.price.free, true);
});

test('fetch: jedno zapytanie o kalendarium; błąd albo odmowa przerywa', async () => {
  const calls = [];
  const records = await szekspir.fetch({ http: { getText: async (url, options) => { calls.push({ url, options }); return list; } }, now: NOW });
  assert.equal(records.length, 20);
  assert.deepEqual(calls.map(({ url }) => url), [LIST_URL]);
  const refusing = { getText: async () => { throw Object.assign(new HttpError('HTTP_STATUS', 'Odmowa'), { upstreamStatus: 403 }); } };
  await assert.rejects(szekspir.fetch({ http: refusing, now: NOW }), { upstreamStatus: 403 });
});
