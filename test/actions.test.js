import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildPlan, modifyPlan, search, showOnMap, switchView, travel, weather,
} from '../public/js/actions.js';
import {
  exploreToday, runShortcut, searchWithoutProfile, showInList,
} from '../public/js/flow.js';
import { EMPTY_PROFILE } from '../public/js/profile.js';
import { state, update } from '../public/js/state.js';
import { makeParams } from '../public/js/query.js';

const TODAY = '2026-12-01';
const START = { kind: 'district', id: 'zaspa', label: 'Zaspa', lat: 54.3919941, lon: 18.5974085 };

function parseResponse(selectedDate) {
  return {
    params: makeParams({ date: selectedDate, from: '09:00', to: '21:00' }),
    understood: [],
    notUnderstood: ['na 3 godziny'],
    missing: ['time'],
  };
}

function activitiesResponse(params) {
  return { items: [], total: 0, params: makeParams(params) };
}

function setupState(t, form) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-01T10:00:00Z') });
  Object.defineProperty(globalThis, 'history', {
    configurable: true,
    value: { pushState() {}, replaceState() {}, back() {} },
  });
  update({
    today: TODAY,
    form,
    pending: null,
    search: null,
    question: { status: 'idle', error: null },
    results: { status: 'idle', items: [], total: 0, params: null, isDataMissing: false, error: null },
  });
}

function mockSearchFetch(t) {
  const bodies = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    if (url === '/api/parse') {
      const body = JSON.parse(options.body);
      bodies.push(body);
      return Response.json(parseResponse(body.selectedDate));
    }
    if (String(url).startsWith('/api/activities?')) {
      const query = new URLSearchParams(String(url).split('?')[1]);
      return Response.json(activitiesResponse({
        date: query.get('date'), dateTo: query.get('dateTo') || null,
        from: null, to: null, start: START,
      }));
    }
    throw new Error(`Nieoczekiwany adres: ${url}`);
  });
  return bodies;
}

test('wyszukiwanie wysyła wybrany jutro, nie zgaduje godzin i pokazuje niezrozumiany czas trwania', async (t) => {
  setupState(t, { text: 'na 3 godziny', day: 'tomorrow', customDate: '', start: START });
  const bodies = mockSearchFetch(t);

  const result = await search();

  assert.deepEqual(bodies, [{ text: 'na 3 godziny', lang: 'pl', selectedDate: '2026-12-02' }]);
  assert.equal(result.query.params.date, '2026-12-02');
  assert.equal(result.query.params.dateTo, null);
  assert.deepEqual([result.query.params.from, result.query.params.to], [null, null]);
  assert.deepEqual(result.query.notUnderstood, ['na 3 godziny']);
  assert.deepEqual(result.results.params && [result.results.params.date, result.results.params.dateTo], ['2026-12-02', null]);
});

test('wybrany weekend wysyła pierwszy dzień, a dateTo pozostaje w wynikach', async (t) => {
  setupState(t, { text: 'na 3 godziny', day: 'weekend', customDate: '', start: START });
  const bodies = mockSearchFetch(t);

  const result = await search();

  assert.equal(bodies[0].selectedDate, '2026-12-05');
  assert.deepEqual([result.query.params.date, result.query.params.dateTo], ['2026-12-05', '2026-12-06']);
  assert.deepEqual([result.query.params.from, result.query.params.to], [null, null]);
  assert.deepEqual(result.query.notUnderstood, ['na 3 godziny']);
});

test('spóźniona odpowiedź planu nie zastępuje planu z nowszego żądania', async (t) => {
  const params = makeParams({ date: '2026-12-02', start: START });
  update({ today: TODAY, search: { id: 'q1', params }, results: { status: 'ready', items: [], total: 0, params, isDataMissing: false, error: null } });
  let releaseFirst;
  const first = new Promise((resolve) => { releaseFirst = resolve; });
  let releasePreviousSearch;
  const previousSearch = new Promise((resolve) => { releasePreviousSearch = resolve; });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1;
    if (calls === 1) return first;
    if (calls === 3) return previousSearch;
    return Response.json({
      items: [], totalKnownCost: 0, unknownCostCount: 0, warnings: [], weather: { rainRisk: null },
      params, planB: null,
    });
  });

  const stale = buildPlan();
  const latest = await buildPlan();
  releaseFirst(Response.json({
    items: [{ type: 'activity', id: 'stary' }], totalKnownCost: 0, unknownCostCount: 0,
    warnings: [], weather: { rainRisk: null }, params, planB: null,
  }));

  assert.equal(await stale, null);
  assert.deepEqual(await latest, state.plan.data);
  assert.deepEqual(state.plan.data.items, []);

  const pendingPlan = buildPlan();
  update({ search: { id: 'q-new', params }, plan: { status: 'idle', data: null, error: null } });
  releasePreviousSearch(Response.json({
    items: [{ type: 'activity', id: 'stary-wynik' }], totalKnownCost: 0, unknownCostCount: 0,
    warnings: [], weather: { rainRisk: null }, params, planB: null,
  }));
  assert.equal(await pendingPlan, null);
  assert.equal(state.plan.data, null);
});

test('działania planu, modyfikacji, pogody, podróży i widoku korzystają ze wspólnego stanu', async (t) => {
  const params = makeParams({ date: '2026-12-02', start: START });
  const plan = {
    items: [{ type: 'activity', id: 'wydarzenie' }], totalKnownCost: 0, unknownCostCount: 0,
    warnings: [], weather: { rainRisk: null }, params, planB: null,
  };
  const bodies = [];
  const urls = [];
  update({
    today: TODAY,
    search: { id: 'q2', params },
    results: { status: 'ready', items: [{ id: 'wydarzenie' }], total: 1, params, isDataMissing: false, error: null },
    plan: { status: 'idle', data: null, error: null },
  });
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    urls.push(String(url));
    if (url === '/api/plan') {
      bodies.push(JSON.parse(options.body));
      return Response.json(plan);
    }
    if (url === '/api/plan/modify') {
      bodies.push(JSON.parse(options.body));
      return Response.json({ ...plan, changes: [], understood: true, excludeIds: ['odrzucone'] });
    }
    if (String(url).startsWith('/api/weather?')) {
      return Response.json({ date: '2026-12-02', hours: [], rainRisk: null, rainFrom: null, source: null });
    }
    if (String(url).startsWith('/api/travel?')) {
      return Response.json({ mode: 'walk', minutes: 10, estimated: true, distanceKm: 0.4, transitUrl: 'https://maps.example/route' });
    }
    throw new Error(`Nieoczekiwany adres: ${url}`);
  });

  assert.deepEqual(await buildPlan(), plan);
  const modified = await modifyPlan({ command: 'coś bliżej', itemId: 'wydarzenie' });
  assert.equal(modified.understood, true);
  assert.deepEqual(bodies[1], {
    params,
    command: 'coś bliżej',
    itemId: 'wydarzenie',
    currentItemIds: ['wydarzenie'],
    excludeIds: [],
  });
  assert.equal((await weather()).rainRisk, null);
  assert.match(urls.at(-1), /\/api\/weather\?date=2026-12-02/);
  assert.deepEqual(await travel({ to: { lat: 54.4, lon: 18.6 } }), {
    mode: 'walk', minutes: 10, estimated: true, distanceKm: 0.4, transitUrl: 'https://maps.example/route',
  });
  assert.match(urls.at(-1), /\/api\/travel\?from=54\.3919941%2C18\.5974085&to=54\.4%2C18\.6/);
  assert.equal(showOnMap('wydarzenie').id, 'wydarzenie');
  assert.equal(state.resultsView, 'map');
  assert.equal(switchView('plan'), state.plan.data);
  assert.equal(state.resultsView, 'plan');
  assert.equal(switchView('list'), state.results);
  assert.equal(state.resultsView, 'list');
});

test('karta wybrana na mapie zamyka plan, żeby była widoczna i przyjęła fokus', () => {
  update({ resultsView: 'plan', layout: 'map' });
  showInList('karta');
  assert.equal(state.resultsView, 'list');
  assert.equal(state.layout, 'list');
  assert.deepEqual(state.reveal, { target: 'card', id: 'karta' });
});

test('profil uzupełnia wyszukiwanie, nie zmienia „0 zł” ze skrótu i można go pominąć', async (t) => {
  setupState(t, { text: '', day: 'today', customDate: '', start: START });
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('brak sieci w teście'); });
  t.after(() => update({ profile: EMPTY_PROFILE }));
  update({ profile: { ...EMPTY_PROFILE, budget: 50, interests: ['muzyka'], stepFree: true } });

  runShortcut('free');
  assert.equal(state.search.params.budget, 0);
  assert.deepEqual(state.search.params.interests, ['muzyka']);
  assert.equal(state.search.params.stepFree, true);
  assert.deepEqual(state.search.base.interests, []);

  await searchWithoutProfile();
  assert.equal(state.search.params.budget, 0);
  assert.deepEqual(state.search.params.interests, []);
  assert.equal(state.search.params.stepFree, false);
  assert.equal(state.search.base, null);
  assert.equal(state.profile.budget, 50, 'zapisany profil się nie zmienia');
  assert.equal(searchWithoutProfile(), null);
});

test('mapa po wejściu: punkty na dziś bez pytania o start, a panel z listą jest zamknięty', async (t) => {
  setupState(t, { text: '', day: 'today', customDate: '', start: null });
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(String(url));
    return Response.json(activitiesResponse({ date: TODAY }));
  });
  update({ profile: EMPTY_PROFILE, resultsView: 'list', view: 'start' });

  await exploreToday();
  assert.equal(state.pending, null, 'bez kroku „Skąd ruszasz?”');
  assert.equal(state.search.params.date, TODAY);
  assert.equal(state.search.params.start, null, 'startu nie zgadujemy');
  assert.equal(state.resultsView, 'map', 'lista schowana do kliknięcia strzałki');
  assert.equal(urls.length, 1);
  assert.doesNotMatch(urls[0], /lat=|lon=/);

  switchView('list');
  assert.equal(state.resultsView, 'list');
  switchView('map');
  assert.equal(state.resultsView, 'map');
});
