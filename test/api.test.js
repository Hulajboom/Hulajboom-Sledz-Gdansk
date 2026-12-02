import assert from 'node:assert/strict';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { ApiError, HttpError } from '../server/core/errors.js';
import { createStore } from '../server/core/store.js';
import { createApp } from '../server/index.js';
import { makeActivity, makeTimed } from './helpers.js';

const now = new Date('2026-12-01T10:00:00Z');
const DAY = '2026-12-05';

async function startApp(t, services = {}) {
  const app = await createApp({ now: () => now, ...services });
  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, '127.0.0.1', (err) => (err ? reject(err) : resolve(instance)));
  });
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return (url) => fetch(`http://127.0.0.1:${server.address().port}${url}`);
}

async function makeStore(activities, error = null) {
  const store = createStore();
  const source = { id: 'a', name: 'Źródło A', homepage: 'https://a.example/' };
  await store.applyResults([{ source, activities, rejected: 1, error: null }], { now });
  if (error) await store.applyResults([{ source, activities: null, rejected: 0, error }], { now });
  return store;
}

async function assertError(res, status, code) {
  assert.equal(res.status, status);
  assert.match(res.headers.get('content-type'), /^application\/json/);
  const { error } = await res.json();
  assert.deepEqual(Object.keys(error).sort(), ['code', 'message']);
  assert.equal(error.code, code);
  return error.message;
}

test('bez danych API zwraca puste listy, bez przykładowych rekordów', async (t) => {
  const get = await startApp(t);
  assert.deepEqual(await (await get('/api/sources')).json(), { lastUpdated: null, sources: [] });
  const res = await get('/api/activities');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), {
    items: [],
    total: 0,
    params: {
      date: '2026-12-01', dateTo: null, from: '00:00', to: '23:59', start: null, budget: null, interests: [],
      speedKmh: 4.5, maxWalkMin: null, maxKm: null, stepFree: false, indoorOnly: false,
    },
  });
});

test('GET /api/sources ma pola z kontraktu i bezpieczny komunikat błędu', async (t) => {
  const error = Object.assign(new Error('C:\\Users\\tajne\\a.js:10 https://a.example/?klucz=abc'), { stack: 'stos' });
  const get = await startApp(t, { store: await makeStore([makeActivity()], error) });
  const body = await (await get('/api/sources')).json();
  const time = '2026-12-01T11:00:00+01:00';
  assert.deepEqual(body, {
    lastUpdated: time,
    sources: [{
      id: 'a', name: 'Źródło A', homepage: 'https://a.example/', ok: false, lastSuccess: time, lastAttempt: time,
      count: 1, rejected: 0, lastError: 'Nie udało się przetworzyć danych z tego źródła.', enabled: true,
    }],
  });
});

test('GET /api/sources pokazuje wyłączone źródło z powodem, a jego dawny status ukrywa', async (t) => {
  const sources = {
    adapters: [],
    disabled: [{ id: 'a', name: 'Źródło A', homepage: 'https://a.example/', reason: 'czeka na zgodę' }],
    errors: [],
  };
  const get = await startApp(t, { store: await makeStore([makeActivity()]), sources });
  const body = await (await get('/api/sources')).json();
  assert.deepEqual(body.sources, [{
    id: 'a', name: 'Źródło A', homepage: 'https://a.example/', enabled: false, disabledReason: 'czeka na zgodę',
    ok: null, count: 0, lastSuccess: null, lastAttempt: null, lastError: null,
  }]);
});

test('GET /api/activities: filtry, odległość, limit i total', async (t) => {
  const store = await makeStore([
    makeTimed(`${DAY}T18:00:00+01:00`, null, {
      id: 'muzyka', category: 'muzyka', lat: 54.36, lon: 18.65, price: { free: true, min: 0, max: 0 },
      source: { url: 'https://a.example/1' },
    }),
    makeActivity({ id: 'film', category: 'film', title: 'Film', source: { url: 'https://a.example/2' } }),
    makeActivity({ id: 'minione', dateStart: '2026-11-01', title: 'Minione', source: { url: 'https://a.example/3' } }),
  ]);
  const get = await startApp(t, { store });
  const activities = async (query) => (await get(`/api/activities?date=${DAY}&${query}`)).json();

  const all = await activities('lat=54.35&lon=18.65&limit=1');
  assert.deepEqual([all.total, all.items.length], [2, 1]);
  assert.deepEqual([all.items[0].id, all.items[0].distanceKm, all.items[0].walkMin], ['muzyka', 1.11, 20]);
  assert.equal(all.items[0].end, null);
  assert.deepEqual(all.params.start, { label: null, lat: 54.35, lon: 18.65 });

  const ids = async (query) => (await activities(query)).items.map(({ id }) => id);
  assert.deepEqual(await ids('interests=film'), ['film']);
  assert.deepEqual(await ids('budget=0'), ['muzyka']);
  assert.deepEqual(await ids('indoorOnly=false&stepFree=false'), ['muzyka', 'film']);
  assert.deepEqual(await ids('indoorOnly=true'), []);
  assert.deepEqual(await ids('from=19:00&to=22:00'), ['film']);
  const [withoutStart] = (await activities('interests=muzyka')).items;
  assert.deepEqual([withoutStart.distanceKm, withoutStart.walkMin], [null, null]);
});

test('GET /api/activities/next: najbliższy dzień z wydarzeniami przy tych samych filtrach', async (t) => {
  const store = await makeStore([
    makeTimed('2026-12-07T10:00:00+01:00', null, { id: 'rano', source: { url: 'https://a.example/1' } }),
    makeTimed('2026-12-09T19:00:00+01:00', null, { id: 'wieczor', source: { url: 'https://a.example/2' } }),
  ]);
  const get = await startApp(t, { store });
  const res = await get(`/api/activities/next?date=${DAY}&from=18:00&to=22:00`);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.deepEqual([body.date, body.total, body.items.map(({ id }) => id)], ['2026-12-09', 1, ['wieczor']]);
  assert.deepEqual([body.searchedFrom, body.params.date], ['2026-12-06', DAY]);

  const none = await (await get(`/api/activities/next?date=${DAY}&interests=film`)).json();
  assert.deepEqual([none.date, none.items], [null, []]);
  await assertError(await get('/api/activities/next?date=jutro'), 400, 'INVALID_PARAM');
});

test('GET /api/activities odrzuca niepoprawne parametry kodem 400', async (t) => {
  const get = await startApp(t);
  for (const query of [
    'date=2026-02-31', 'date=jutro', 'date=', 'date=2026-12-05&date=2026-12-06', 'date[]=2026-12-05&date[]=x&date=1',
    'date=2026-12-05&dateTo=2026-12-04', 'date=2026-12-05&dateTo=2027-12-05', 'dateTo=2026-13-01',
    'from=9:00', 'to=24:00', 'from=20:00&to=12:00', 'from=12:00&to=12:00', 'lat=54.35', 'lon=18.65', 'lat=&lon=',
    'lat=91&lon=18', 'lat=54&lon=181', 'lat=NaN&lon=18', 'lat=54,3&lon=18', 'lat=54&lat=55&lon=18',
    'budget=-1', 'budget=', 'budget=abc', 'budget=Infinity', 'budget=1e3', 'budget=0x10', 'budget=%2050', 'budget=999999',
    'maxKm=0', 'maxKm=-1', 'maxKm=1000', 'speed=10', 'speed=0', 'limit=0', 'limit=1.5', 'limit=501', 'limit=-5',
    'interests=sport', 'interests=muzyka,', 'interests=muzyka&interests=film', `interests=${'muzyka,'.repeat(60)}film`,
    'indoorOnly=tak', 'indoorOnly=', 'stepFree=TRUE', 'stepFree=true&stepFree=false',
  ]) {
    const res = await get(`/api/activities?${query}`);
    assert.equal(res.headers.get('cache-control'), 'no-store', query);
    const message = await assertError(res, 400, 'INVALID_PARAM');
    assert.match(message, /^[A-ZŚŻŹĆŁ].*\.$/, query);
  }
});

test('GET /api/districts zwraca tylko pola z kontraktu', async (t) => {
  const get = await startApp(t);
  const { items } = await (await get('/api/districts')).json();
  assert.ok(items.length > 35);
  for (const item of items) assert.deepEqual(Object.keys(item), ['id', 'name', 'aliases', 'lat', 'lon']);
});

test('GET /api/geocode: dzielnica działa bez sieci, a inne zapytanie kończy się 503 bez danych użytkownika', async (t) => {
  const get = await startApp(t);
  const found = await get('/api/geocode?q=Zaspa');
  assert.equal(found.status, 200);
  assert.equal(found.headers.get('cache-control'), 'no-store');
  const { items } = await found.json();
  assert.deepEqual(items.map(({ label, kind }) => [label, kind]), [['Zaspa', 'district']]);
  assert.deepEqual(Object.keys(items[0]), ['label', 'lat', 'lon', 'kind']);

  const logged = t.mock.method(console, 'error', () => {});
  const res = await get(`/api/geocode?q=${encodeURIComponent('ul. Sekretna 11')}`);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.doesNotMatch(await assertError(res, 503, 'GEOCODER_UNAVAILABLE'), /sekretna/i);
  assert.equal(logged.mock.callCount(), 0);
});

test('GET /api/geocode sprawdza zapytanie, zanim je wyśle', async (t) => {
  const search = t.mock.fn(async () => []);
  const get = await startApp(t, { userGeocoder: { search } });
  for (const query of ['', 'q=', 'q=%20%20', 'q=a', `q=${'a'.repeat(121)}`, `q=${'a'.repeat(400)}`, 'q=ab&q=cd', 'q=%3Cb%3E%3C/b%3E']) {
    await assertError(await get(`/api/geocode?${query}`), 400, 'INVALID_PARAM');
  }
  assert.equal(search.mock.callCount(), 0);
  assert.deepEqual(await (await get('/api/geocode?q=%20Klub%20')).json(), { items: [] });
  assert.deepEqual(search.mock.calls[0].arguments, ['Klub']);
});

test('klient widzi komunikat ApiError, a nieoczekiwany błąd i kod obcego serwera pozostają ukryte', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  let error = new ApiError(503, 'TEST', 'Komunikat dla użytkownika.');
  const get = await startApp(t, { userGeocoder: { search: async () => { throw error; } } });
  assert.equal(await assertError(await get('/api/geocode?q=test'), 503, 'TEST'), 'Komunikat dla użytkownika.');
  assert.equal(logged.mock.callCount(), 0);

  for (error of [new Error('C:\\tajne\\a.js:5'), new HttpError('HTTP_STATUS', 'a.example/tajne', { upstreamStatus: 404 })]) {
    assert.doesNotMatch(await assertError(await get('/api/geocode?q=test'), 500, 'INTERNAL_ERROR'), /tajne/);
  }
});

test('createApp() nie używa sieci ani nie zmienia data/', async (t) => {
  const dataDir = path.resolve(import.meta.dirname, '../data');
  const snapshot = async () => {
    const names = (await readdir(dataDir, { recursive: true })).sort();
    const times = await Promise.all(names.map(async (name) => {
      const info = await stat(path.join(dataDir, name));
      return info.isFile() ? `${name} ${info.mtimeMs} ${info.size}` : name;
    }));
    return times;
  };
  const before = await snapshot();
  const realFetch = globalThis.fetch;
  const outside = [];
  t.mock.method(globalThis, 'fetch', (url, options) => {
    if (!String(url).startsWith('http://127.0.0.1')) outside.push(String(url));
    return realFetch(url, options);
  });

  const get = await startApp(t);
  t.mock.method(console, 'error', () => {});
  for (const url of ['/api/sources', '/api/activities', '/api/districts', '/api/geocode?q=Testowa%201']) {
    await (await get(url)).text();
  }
  assert.deepEqual(outside, []);
  assert.deepEqual(await snapshot(), before);
});
