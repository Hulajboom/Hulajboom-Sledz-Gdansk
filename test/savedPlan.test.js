import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSavedPlan } from '../server/core/planner/saved.js';
import { createStore } from '../server/core/store.js';
import { createApp } from '../server/index.js';
import {
  codes, DAY, event, ids, north, NOW, paid, params, place, START, timeline, weather,
} from './plannerHelpers.js';

const plan = (activities, savedIds, changes = {}, extra = {}) => buildSavedPlan({
  activities, ids: savedIds, params: params(changes), now: NOW, weather: weather(false), ...extra,
});

test('plan z kalendarza: wszystkie zapisane punkty w kolejności czasu, z dojazdem', () => {
  const activities = [
    event('wieczor', '18:00', '19:30', { ...north(3) }),
    event('rano', '10:00', '11:00'),
    event('niezapisane', '12:00', '13:00'),
  ];
  const result = plan(activities, ['wieczor', 'rano']);
  assert.deepEqual(ids(result), ['rano', 'wieczor']);
  assert.deepEqual(result.notPlaced, []);
  assert.ok(result.items.some(({ type }) => type === 'travel'));
  assert.equal(result.planB, null);
  assert.equal(result.params.date, DAY);
});

test('plan z kalendarza: filtry wyszukiwania nie usuwają zapisanych punktów', () => {
  const activities = [
    event('drogie', '10:00', '11:00', { price: paid(500), indoor: false, category: 'inne', ...north(5) }),
    event('bez-ceny', '13:00', '14:00', { price: { free: null, min: null, max: null } }),
    event('tez-bez-ceny', '16:00', '17:00', { price: { free: null, min: null, max: null } }),
  ];
  const result = plan(activities, ['drogie', 'bez-ceny', 'tez-bez-ceny'], {
    budget: 10, maxKm: 1, indoorOnly: true, interests: ['muzyka'],
  });
  assert.deepEqual(ids(result), ['drogie', 'bez-ceny', 'tez-bez-ceny']);
  assert.equal(result.unknownCostCount, 2);
  assert.equal(result.totalKnownCost, 500);
});

test('plan z kalendarza: powody pominięcia są nazwane, a przy kolizji zostaje wcześniejszy', () => {
  const activities = [
    event('pierwsze', '12:00', '14:00'),
    event('kolizja', '13:30', '15:00'),
    event('bez-miejsca', '17:00', '18:00', { lat: null, lon: null }),
    event('inny-dzien', '12:00', '13:00', { start: '2026-12-06T12:00:00+01:00', end: '2026-12-06T13:00:00+01:00', dateStart: '2026-12-06' }),
  ];
  const result = plan(activities, ['kolizja', 'pierwsze', 'bez-miejsca', 'inny-dzien', 'zniknelo']);
  assert.deepEqual(ids(result), ['pierwsze']);
  assert.deepEqual(result.notPlaced, [
    { id: 'bez-miejsca', reason: 'noLocation' },
    { id: 'inny-dzien', reason: 'unavailable' },
    { id: 'zniknelo', reason: 'unknown' },
    { id: 'kolizja', reason: 'conflict' },
  ]);
});

test('plan z kalendarza: miejsce stałe trafia w wolny czas między wydarzeniami', () => {
  const activities = [
    event('a', '10:00', '11:00'),
    event('b', '15:00', '16:00'),
    place('muzeum', '10:00', '18:00', { ...north(1) }),
  ];
  const result = plan(activities, ['muzeum', 'b', 'a']);
  assert.deepEqual(ids(result), ['a', 'muzeum', 'b']);
  const visit = result.items.find(({ id }) => id === 'muzeum');
  assert.equal(visit.flexible, true);
  assert.ok(timeline(result).length > 3);
});

test('plan z kalendarza: bez startu i bez pogody są ostrzeżenia, „bez schodów” tylko ostrzega', () => {
  const activities = [event('a', '10:00', '11:00', { access: { stepFree: false } })];
  const result = plan(activities, ['a'], { start: null, stepFree: true }, { weather: null });
  assert.deepEqual(ids(result), ['a']);
  assert.deepEqual(codes(result.warnings).sort(), ['NO_START', 'STEP_FREE_UNCONFIRMED', 'WEATHER_UNKNOWN']);
});

test('plan z kalendarza: dzień, który minął, daje pusty plan i powód dla każdego punktu', () => {
  const result = plan([event('a', '10:00', '11:00')], ['a'], { date: '2026-11-30' });
  assert.deepEqual(result.items, []);
  assert.deepEqual(result.notPlaced, [{ id: 'a', reason: 'unavailable' }]);
});

async function startApp(t, activities) {
  const store = createStore();
  const source = { id: 'a', name: 'Źródło A', homepage: 'https://a.example/' };
  const unique = activities.map((activity) => (
    { ...activity, source: { ...activity.source, url: `https://a.example/${activity.id}` } }
  ));
  await store.applyResults([{ source, activities: unique, rejected: 0, error: null }], { now: NOW });
  // Bez prognozy: klient HTTP zgłasza błąd, więc pogoda jest nieznana i nic nie idzie do sieci.
  const http = { getJson: async () => { throw new Error('offline'); } };
  const app = await createApp({ store, now: () => NOW, http });
  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, '127.0.0.1', (err) => (err ? reject(err) : resolve(instance)));
  });
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const base = `http://127.0.0.1:${server.address().port}`;
  return (body) => fetch(`${base}/api/plan/saved`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

test('POST /api/plan/saved zwraca plan zapisanych punktów i listę pominiętych', async (t) => {
  const post = await startApp(t, [event('a', '10:00', '11:00'), event('b', '14:00', '15:00', { ...north(2) })]);
  const res = await post({ date: DAY, start: START, ids: ['b', 'a', 'brak'] });
  assert.deepEqual([res.status, res.headers.get('cache-control')], [200, 'no-store']);
  const body = await res.json();
  assert.deepEqual(ids(body), ['a', 'b']);
  assert.deepEqual(body.notPlaced, [{ id: 'brak', reason: 'unknown' }]);
  assert.deepEqual(Object.keys(body).sort(), [
    'items', 'notPlaced', 'params', 'planB', 'totalKnownCost', 'unknownCostCount', 'warnings', 'weather',
  ]);
});

test('POST /api/plan/saved odrzuca brak id, zbyt wiele id, „dateTo” i pole „params”', async (t) => {
  const post = await startApp(t, [event('a', '10:00', '11:00')]);
  for (const [label, body] of [
    ['brak ids', { date: DAY }],
    ['puste ids', { date: DAY, ids: [] }],
    ['za dużo', { date: DAY, ids: Array.from({ length: 11 }, (_, index) => `x${index}`) }],
    ['dateTo', { date: DAY, dateTo: '2026-12-06', ids: ['a'] }],
    ['params', { params: { date: DAY }, ids: ['a'] }],
    ['złe id', { date: DAY, ids: [7] }],
  ]) {
    const res = await post(body);
    assert.equal(res.status, 400, label);
    assert.equal((await res.json()).error.code, 'INVALID_PARAM', label);
  }
});

test('plan z kalendarza: posiłek nie wypycha zapisanego wydarzenia, tylko daje ostrzeżenie', () => {
  // Pora posiłku wypada w trakcie drugiego wydarzenia; po nim jest tylko 30 minut do trzeciego.
  const activities = [
    event('rano', '10:00', '11:30'),
    event('poludnie', '12:00', '13:30'),
    event('popoludnie', '14:00', '15:30'),
  ];
  const result = plan(activities, ['rano', 'poludnie', 'popoludnie'], { from: '09:45', to: '20:00' });
  assert.deepEqual(ids(result), ['rano', 'poludnie', 'popoludnie']);
  assert.deepEqual(result.notPlaced, []);
  assert.ok(codes(result.warnings).includes('NO_MEAL_TIME'));
  assert.ok(!result.items.some(({ type, kind }) => type === 'break' && kind === 'meal'));
});

test('plan z kalendarza: posiłek zostaje, gdy się mieści', () => {
  const activities = [event('rano', '10:00', '11:30'), event('wieczor', '17:00', '18:30')];
  const result = plan(activities, ['rano', 'wieczor'], { from: '09:45', to: '20:00' });
  assert.deepEqual(ids(result), ['rano', 'wieczor']);
  assert.ok(!codes(result.warnings).includes('NO_MEAL_TIME'));
});
