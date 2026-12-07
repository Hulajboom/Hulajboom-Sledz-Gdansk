/** Adapter Teatru Wybrzeże na próbce z test/fixtures/wybrzeze (bez sieci). */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { HttpError } from '../../server/core/errors.js';
import { normalizeActivity } from '../../server/core/normalize.js';
import wybrzeze, { LIST_URL, readList, STAGES } from '../../server/sources/wybrzeze.js';

const list = await readFile(path.resolve(import.meta.dirname, '../fixtures/wybrzeze/repertuar.html'), 'utf8');
const NOW = new Date('2026-12-07T01:00:00Z');
const LIS = 'https://teatrwybrzeze.pl/spektakle/szelmostwa-lisa-witalisa';
const KLUB = 'https://teatrwybrzeze.pl/wydarzenia/98-dyskusyjny-klub-teatralny-do-spektaklu-wszystko-szwindel';
/** Jedna karta repertuaru z podmienioną sceną, miastem lub terminem – do reguł bez nowych pobrań. */
const card = ({ stage = 'Duża Scena', city = 'Gdańsk', time = '2026-12-08T19:00', extra = '' } = {}) => `<article>
  <time dateTime="${time}">19:00</time><p><span>${stage}</span><span aria-hidden="true">|</span><span>${city}</span></p>
  <h3><a href="/spektakle/upiory">Upiory</a></h3>${extra}</article>`;

test('lista: 89 terminów ze sceną, miastem i rodzajem; nieznany układ to błąd', () => {
  const items = readList(list);
  assert.equal(items.length, 89);
  const lis = items.find(({ url, start }) => url === LIS && start === '2026-12-08T10:00:00');
  assert.deepEqual([lis.title, lis.stage, lis.city, lis.kind, lis.free], ['Szelmostwa Lisa Witalisa', 'Stara Apteka', 'Gdańsk', 'spektakl', false]);
  assert.equal(items.find(({ url }) => url === KLUB).free, true);
  assert.equal(items.filter(({ city }) => city === 'Sopot').length, 17);
  assert.throws(() => readList('<main>Przerwa</main>'), { code: 'INVALID_RESULT' });
});

test('parse: sceny w Gdańsku z adresem, Sopot pominięty, „wstęp wolny” jako cena', () => {
  const records = wybrzeze.parse({ list });
  assert.equal(records.length, 72);
  const lis = records.find(({ source, start }) => source.url === LIS && start === '2026-12-08T10:00:00');
  assert.deepEqual([lis.venueName, lis.address, lis.priceText, lis.tags], ['Teatr Wybrzeże – Stara Apteka', STAGES['stara apteka'], undefined, ['spektakl']]);
  const klub = records.find(({ source }) => source.url === KLUB);
  assert.deepEqual([klub.start, klub.priceText, klub.address], ['2027-01-15T21:30:00', 'wstęp wolny', STAGES['duza scena']]);
  const one = normalizeActivity(klub, { source: wybrzeze, now: NOW });
  assert.ok(one);
  assert.equal(one.price.free, true);
  assert.equal(normalizeActivity(lis, { source: wybrzeze, now: NOW }).price.free, null, 'brak kwoty to cena nieznana');
});

test('parse: nieznana scena bez adresu, bez godziny i odwołane pomijamy', () => {
  const parseOne = (options) => wybrzeze.parse({ list: card(options) });
  const other = parseOne({ stage: 'Foyer' })[0];
  assert.deepEqual([other.placeText, other.address], ['Teatr Wybrzeże – Foyer', undefined]);
  assert.equal(parseOne({ city: 'Sopot', stage: 'Scena Kameralna' }).length, 0);
  assert.equal(parseOne({ time: '2026-12-08' }).length, 0);
  assert.equal(parseOne({ extra: '<div>Spektakl odwołany</div>' }).length, 0);
});

test('fetch: jedno zapytanie o repertuar; odmowa przerywa', async () => {
  const calls = [];
  const http = { getText: async (url, options) => { calls.push({ url, options }); return list; } };
  assert.equal((await wybrzeze.fetch({ http, now: NOW })).length, 72);
  assert.deepEqual(calls.map(({ url }) => url), [LIST_URL]);
  const refusing = { getText: async () => { throw Object.assign(new HttpError('HTTP_STATUS', 'Odmowa'), { upstreamStatus: 403 }); } };
  await assert.rejects(wybrzeze.fetch({ http: refusing, now: NOW }), { upstreamStatus: 403 });
});
