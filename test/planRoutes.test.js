import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from '../server/core/store.js';
import { FORECAST_URL } from '../server/core/weather.js';
import { createApp } from '../server/index.js';
import {
  codes, DAY, find, ids, NOW, north, regulationActivities, regulationParams, START,
} from './plannerHelpers.js';

const SECRET = { label: 'ul. Sekretna 11', lat: 54.391234, lon: 18.601234 };

async function startApp(t, { activities = regulationActivities(), ...services } = {}) {
  const store = createStore();
  const source = { id: 'a', name: 'Źródło A', homepage: 'https://a.example/' };
  // Każdy rekord ma własny adres, żeby nie połączyła ich deduplikacja.
  const unique = activities.map((activity) => (
    { ...activity, source: { ...activity.source, url: `https://a.example/${activity.id}` } }
  ));
  await store.applyResults([{ source, activities: unique, rejected: 0, error: null }], { now: NOW });
  const app = await createApp({ store, now: () => NOW, ...services });
  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, '127.0.0.1', (err) => (err ? reject(err) : resolve(instance)));
  });
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    get: (url) => fetch(base + url),
    post: (url, body, headers = { 'Content-Type': 'application/json' }) => fetch(base + url, {
      method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  };
}

/** Klient HTTP ze zmyśloną prognozą MET Norway: w każdym oknie to samo prawdopodobieństwo opadu. */
function forecastHttp(probability) {
  const calls = [];
  const first = Date.parse('2026-12-01T00:00:00Z');
  return {
    calls,
    getJson: async (url, options) => {
      calls.push([url, options]);
      return {
        properties: {
          timeseries: Array.from({ length: 216 }, (_, index) => ({
            time: new Date(first + index * 3_600_000).toISOString().replace('.000Z', 'Z'),
            data: {
              instant: { details: { air_temperature: 2 } },
              next_1_hours: { summary: { symbol_code: 'rain' }, details: { precipitation_amount: 0.4 } },
              next_6_hours: { details: { probability_of_precipitation: probability } },
            },
          })),
        },
      };
    },
  };
}

async function assertError(res, status, code) {
  assert.equal(res.status, status);
  const { error } = await res.json();
  assert.deepEqual(Object.keys(error).sort(), ['code', 'message']);
  assert.equal(error.code, code);
}

async function assertInvalid(res, label) {
  assert.equal(res.headers.get('cache-control'), 'no-store', label);
  await assertError(res, 400, 'INVALID_PARAM');
}

test('POST /api/plan zwraca plan z pogodą i planem B, a prognozę pobiera raz, bez danych użytkownika', async (t) => {
  const http = forecastHttp(70);
  const { post } = await startApp(t, { http });
  const res = await post('/api/plan', { ...regulationParams(), start: SECRET });
  assert.deepEqual([res.status, res.headers.get('cache-control')], [200, 'no-store']);
  const plan = await res.json();
  assert.deepEqual(Object.keys(plan).sort(), [
    'items', 'params', 'planB', 'totalKnownCost', 'unknownCostCount', 'warnings', 'weather',
  ]);
  assert.deepEqual([ids(plan), plan.totalKnownCost], [['gimnastyka', 'warsztaty', 'koncert'], 45]);
  assert.deepEqual([plan.weather.rainRisk, plan.weather.rainFrom, plan.weather.hours.length], [true, '12:00', 8]);
  assert.deepEqual(ids(plan.planB), ['biblioteka', 'warsztaty', 'koncert']);
  assert.deepEqual(plan.params.start, SECRET);
  assert.deepEqual(http.calls, [[FORECAST_URL, { ttlMs: 30 * 60 * 1000, untilExpires: true }]]);

  const excluded = await (await post('/api/plan', { ...regulationParams(), excludeIds: ['koncert'] })).json();
  assert.ok(!ids(excluded).includes('koncert'));
  assert.equal(excluded.params.excludeIds, undefined);
});

test('POST /api/plan działa bez pogody, dla zakresu dat i bez danych', async (t) => {
  const { post } = await startApp(t);
  const plan = await (await post('/api/plan', { date: DAY, start: START })).json();
  assert.ok(ids(plan).length > 0);
  assert.deepEqual(find(plan.warnings, 'WEATHER_UNKNOWN'), { reason: 'WEATHER_UNAVAILABLE' });
  assert.deepEqual([plan.weather.rainRisk, plan.weather.hours, plan.planB], [null, [], null]);

  const range = await (await post('/api/plan', { date: '2026-12-03', dateTo: '2026-12-06', start: START })).json();
  assert.deepEqual([range.params.date, range.params.dateTo, range.weather.date], [DAY, null, DAY]);
  assert.deepEqual(find(range.warnings, 'DAY_CHOSEN'), { date: DAY, rangeFrom: '2026-12-03', rangeTo: '2026-12-06' });

  const empty = await startApp(t, { activities: [] });
  const res = await empty.post('/api/plan', {});
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual([body.items, codes(body.warnings)], [[], ['NO_START', 'WEATHER_UNKNOWN', 'EMPTY_PLAN']]);
});

test('POST /api/plan/modify zmienia plan i zwraca changes, understood i excludeIds', async (t) => {
  const { post } = await startApp(t, { http: forecastHttp(0) });
  const params = regulationParams();
  const currentItemIds = ['gimnastyka', 'warsztaty', 'koncert'];
  const modify = async (body) => (await post('/api/plan/modify', { params, currentItemIds, ...body })).json();

  const evening = await modify({ command: 'bez wieczoru', itemId: null, excludeIds: null });
  assert.deepEqual([evening.understood, evening.excludeIds, evening.params.to], [true, [], '18:00']);
  assert.deepEqual(codes(evening.changes), ['PARAM_CHANGED', 'ITEM_REMOVED']);
  assert.deepEqual([ids(evening), evening.weather.hours.length], [['gimnastyka', 'warsztaty'], 6]);

  const swapped = await modify({ command: 'Odpada? Zamień', itemId: 'gimnastyka', excludeIds: ['x'] });
  assert.deepEqual(swapped.excludeIds, ['x', 'gimnastyka']);
  assert.deepEqual(codes(swapped.changes), ['NO_REPLACEMENT']);
  const unknown = await post('/api/plan/modify', { params, command: 'opowiedz dowcip' });
  assert.deepEqual([unknown.status, unknown.headers.get('cache-control')], [200, 'no-store']);
  assert.equal((await unknown.json()).understood, false);
});

test('trasy planu odrzucają niepoprawne dane', async (t) => {
  const { post } = await startApp(t);
  const many = (length) => Array.from({ length }, (_, index) => `id${index}`);
  for (const body of [
    [], { params: regulationParams() }, { date: 'jutro' }, { from: '20:00', to: '12:00' }, { budget: '50' },
    { start: { lat: 91, lon: 18 } }, { excludeIds: 'a' }, { excludeIds: [1] }, { excludeIds: [null] }, { excludeIds: [''] },
    { excludeIds: ['a'.repeat(101)] }, { excludeIds: many(101) },
  ]) {
    await assertInvalid(await post('/api/plan', body), JSON.stringify(body).slice(0, 80));
  }
  await assertInvalid(await post('/api/plan', 'tekst', { 'Content-Type': 'text/plain' }));

  const valid = { params: {}, command: 'taniej' };
  for (const changes of [
    { params: undefined }, { params: [] }, { params: { date: '2026-02-31' } }, { command: undefined }, { command: '' },
    { command: '   ' }, { command: 5 }, { command: ['taniej'] }, { command: 'a'.repeat(301) }, { itemId: 5 }, { itemId: '' },
    { itemId: 'a'.repeat(101) }, { itemId: {} }, { currentItemIds: 'a' }, { currentItemIds: many(11) },
    { currentItemIds: [{ id: 'a', title: 'zmyślone' }] }, { excludeIds: many(101) }, { excludeIds: {} },
  ]) {
    await assertInvalid(await post('/api/plan/modify', { ...valid, ...changes }), JSON.stringify(changes).slice(0, 80));
  }
  const limits = { ...valid, command: 'a'.repeat(300), excludeIds: many(100), currentItemIds: many(10) };
  assert.equal((await post('/api/plan/modify', limits)).status, 200);
  await assertError(await post('/api/plan', '{'), 400, 'INVALID_JSON');
  await assertError(await post('/api/plan', { excludeIds: ['a'.repeat(40_000)] }), 413, 'PAYLOAD_TOO_LARGE');
});

test('trasy nie zapisują danych użytkownika w logach', async (t) => {
  const logged = ['log', 'error', 'warn', 'info'].map((name) => t.mock.method(console, name, () => {}));
  const { get, post } = await startApp(t);
  await post('/api/plan', { start: SECRET });
  await post('/api/plan/modify', { params: { start: SECRET }, command: 'mieszkam na Sekretnej, coś bliżej' });
  await post('/api/plan', { start: { ...SECRET, lat: 'x' } });
  await get(`/api/travel?from=${SECRET.lat},${SECRET.lon}&to=x`);
  for (const method of logged) assert.equal(method.mock.callCount(), 0);
});

test('GET /api/weather: kształt, awaria i walidacja', async (t) => {
  const { get } = await startApp(t, { http: forecastHttp(50) });
  const res = await get(`/api/weather?date=${DAY}&from=12:30&to=14:00&lat=54`);
  assert.deepEqual([res.status, res.headers.get('cache-control')], [200, 'no-store']);
  const hour = { temp: 2, precipProb: 50, precip: 0.4, code: 'rain' };
  assert.deepEqual(await res.json(), {
    date: DAY,
    hours: [{ time: '12:00', ...hour }, { time: '13:00', ...hour }],
    rainRisk: true,
    rainFrom: '12:00',
    source: { name: 'MET Norway', url: 'https://api.met.no/doc/License' },
    message: null,
  });
  assert.deepEqual((await (await get('/api/weather')).json()).date, '2026-12-01');

  const offline = await startApp(t);
  const failed = await offline.get(`/api/weather?date=${DAY}`);
  assert.equal(failed.status, 200);
  const body = await failed.json();
  assert.deepEqual([body.rainRisk, body.hours, body.message.code], [null, [], 'WEATHER_UNAVAILABLE']);
  for (const query of ['date=jutro', 'date=', 'date=2026-12-05&date=2026-12-06', 'from=9:00', 'to=24:00', 'from=20:00&to=12:00']) {
    await assertInvalid(await get(`/api/weather?${query}`), query);
  }
});

test('GET /api/travel: dojście albo komunikacja, zawsze z linkiem, i walidacja', async (t) => {
  const { get } = await startApp(t);
  const travel = async (to, query = '') => {
    const res = await get(`/api/travel?from=${START.lat},${START.lon}&to=${to.lat},${to.lon}${query}`);
    assert.deepEqual([res.status, res.headers.get('cache-control')], [200, 'no-store']);
    return res.json();
  };
  assert.deepEqual(await travel(north(1)), {
    mode: 'walk', minutes: 20, estimated: true, distanceKm: 1,
    transitUrl: 'https://www.google.com/maps/dir/?api=1'
      + `&origin=${START.lat},${START.lon}&destination=${north(1).lat},${START.lon}&travelmode=transit`,
  });
  const modeOf = ({ mode, minutes }) => [mode, minutes];
  assert.deepEqual(modeOf(await travel(north(1), '&speed=3')), ['transit', 15]);
  assert.deepEqual(modeOf(await travel(north(5))), ['transit', 35]);
  assert.deepEqual(modeOf(await travel(START)), ['walk', 0]);

  for (const query of [
    '', 'from=54,18', 'to=54,18', 'from=54,18&to=', 'from=54&to=54,18', 'from=54,18,1&to=54,18', 'from=54;18&to=54,18',
    'from=91,18&to=54,18', 'from=54,18&to=54,181', 'from=54,18&to=-91,18', 'from=54,18&to=NaN,18', 'from=54,18&to=1e1,18',
    'from=54, 18&to=54,18', 'from=54,18&from=54,18&to=54,18', 'from=54,18&to=54,18&speed=5', 'from=54,18&to=54,18&speed=x',
    'from=54,18&to=54,18&speed=',
  ]) {
    await assertInvalid(await get(`/api/travel?${query}`), query);
  }
});
