/** Rekordy, tokeny i biblioteka ElevenLabs w tym pliku są zmyślone; testy nie łączą się z siecią. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeDurationMinutes, createClientTools, createDictation, createVoiceAssistant,
  DICTATION_SILENCE_MS, extractPreferences, formatPreferencesContext, MAX_TOOL_ITEMS,
  mergeParsedPreferences, missingPreferences, summarizeActivity, syncProfileFromParams,
  TOP_CHOICES_COUNT,
} from '../public/js/voice.js';
import { makeActivity } from './helpers.js';

const parse = (text) => JSON.parse(text);

test('skrót propozycji dla agenta: tylko nasze pola, brak danych to null', () => {
  const free = summarizeActivity({
    ...makeActivity({ id: 'a', title: 'Koncert', category: 'muzyka', venueName: 'Plama', price: { free: true } }),
    distanceKm: 1.2, walkMin: 20,
  });
  assert.equal(free.price, 'free');
  assert.equal(free.place, 'Plama');
  assert.equal(free.walkMin, 20);
  assert.ok(!('description' in free) && !('source' in free), 'bez opisu i linku');

  const paid = summarizeActivity(makeActivity({ price: { free: false, min: 20, max: 40 } }));
  assert.deepEqual(paid.price, { min: 20, max: 40, currency: 'PLN' });
  const unknown = summarizeActivity(makeActivity());
  assert.equal(unknown.price, null);
  assert.equal(unknown.address, null);
  assert.equal(unknown.stepFree, null);
  assert.equal(unknown.distanceKm, null);
});

function fakeActions(searchResult) {
  const calls = [];
  return {
    calls,
    search: async (input) => {
      calls.push(['search', input]);
      if (searchResult instanceof Error) throw searchResult;
      return searchResult;
    },
    showOnMap: (id) => calls.push(['showOnMap', id]),
    switchView: (view) => calls.push(['switchView', view]),
  };
}

test('narzędzie search_activities: tekst użytkownika do naszego parsera i krótki wynik', async () => {
  const items = Array.from({ length: 12 }, (_, i) => makeActivity({ id: `a${i}`, title: `Wydarzenie ${i}` }));
  const actions = fakeActions({
    query: { notUnderstood: ['coś'] },
    results: { status: 'ready', total: 12, items, isDataMissing: false },
  });
  const tools = createClientTools({ actions, getState: () => ({ view: 'results', results: { items } }) });

  const reply = parse(await tools.search_activities({ text: '  wieczorem za darmo we Wrzeszczu ' }));
  assert.deepEqual(actions.calls, [['search', { text: 'wieczorem za darmo we Wrzeszczu' }]]);
  assert.equal(reply.status, 'ok');
  assert.equal(reply.total, 12);
  assert.equal(reply.items.length, MAX_TOOL_ITEMS);
  assert.deepEqual(reply.notUnderstood, ['coś']);

  assert.deepEqual(parse(await tools.search_activities({ text: ' ' })), { status: 'error', reason: 'TEXT_REQUIRED' });
  assert.deepEqual(parse(await tools.search_activities({})), { status: 'error', reason: 'TEXT_REQUIRED' });
  assert.equal(actions.calls.length, 1, 'pusty tekst nie uruchamia wyszukiwania');
});

test('narzędzie search_activities: brak punktu startu, błąd i odrzucone wyszukiwanie', async () => {
  const where = createClientTools({ actions: fakeActions({ query: {}, results: null }), getState: () => ({ view: 'where' }) });
  assert.deepEqual(parse(await where.search_activities({ text: 'koncert' })), { status: 'need_start' });

  const cancelled = createClientTools({ actions: fakeActions(null), getState: () => ({ view: 'start' }) });
  assert.deepEqual(parse(await cancelled.search_activities({ text: 'koncert' })), { status: 'cancelled' });

  const failed = createClientTools({ actions: fakeActions(new Error('sieć')), getState: () => ({}) });
  assert.deepEqual(parse(await failed.search_activities({ text: 'koncert' })), { status: 'error', reason: 'SEARCH_FAILED' });

  const errorResults = createClientTools({
    actions: fakeActions({ query: {}, results: { status: 'error', items: [] } }), getState: () => ({ view: 'results' }),
  });
  assert.equal(parse(await errorResults.search_activities({ text: 'koncert' })).reason, 'SEARCH_FAILED');
});

test('narzędzie search_activities: przy pustym wyniku podaje najbliższy termin z danych', async () => {
  const params = { date: '2026-12-05', dateTo: null };
  const empty = { query: {}, results: { status: 'ready', total: 0, items: [], params, isDataMissing: false } };
  const later = makeActivity({ id: 'b', title: 'Koncert', dateStart: '2026-12-09' });

  const found = fakeActions(empty);
  found.nextDate = async (input) => {
    found.calls.push(['nextDate', input]);
    return { date: '2026-12-09', total: 1, items: [later], searchedFrom: '2026-12-06', searchedTo: '2027-01-05' };
  };
  const reply = parse(await createClientTools({ actions: found, getState: () => ({}) }).search_activities({ text: 'koncert' }));
  assert.deepEqual(found.calls.at(-1), ['nextDate', { params }]);
  assert.equal(reply.total, 0);
  assert.deepEqual(reply.next, { status: 'found', date: '2026-12-09', total: 1, items: [summarizeActivity(later)] });

  const none = fakeActions(empty);
  none.nextDate = async () => ({ date: null, total: 0, items: [], searchedFrom: '2026-12-06', searchedTo: '2027-01-05' });
  const noneReply = parse(await createClientTools({ actions: none, getState: () => ({}) }).search_activities({ text: 'koncert' }));
  assert.deepEqual(noneReply.next, { status: 'none', searchedTo: '2027-01-05' });

  const broken = fakeActions(empty);
  broken.nextDate = async () => { throw new Error('sieć'); };
  const brokenReply = parse(await createClientTools({ actions: broken, getState: () => ({}) }).search_activities({ text: 'x' }));
  assert.deepEqual(brokenReply.next, { status: 'unavailable' });

  const missing = fakeActions({ query: {}, results: { ...empty.results, isDataMissing: true } });
  missing.nextDate = async () => assert.fail('bez danych nie szukamy kolejnych dni');
  const missingReply = parse(await createClientTools({ actions: missing, getState: () => ({}) }).search_activities({ text: 'x' }));
  assert.equal(missingReply.dataMissing, true);
  assert.ok(!('next' in missingReply));
});

test('narzędzia show_on_map i switch_view: tylko pozycje z ekranu i znane widoki', () => {
  const actions = fakeActions(null);
  const tools = createClientTools({ actions, getState: () => ({ results: { items: [makeActivity({ id: 'a1' })] } }) });
  assert.deepEqual(parse(tools.show_on_map({ id: 'a1' })), { status: 'ok' });
  assert.deepEqual(parse(tools.show_on_map({ id: 'zmyslone' })), { status: 'error', reason: 'UNKNOWN_ID' });
  assert.deepEqual(parse(tools.switch_view({ view: 'map' })), { status: 'ok' });
  assert.deepEqual(parse(tools.switch_view({ view: 'kalendarz' })), { status: 'error', reason: 'UNKNOWN_VIEW' });
  assert.deepEqual(actions.calls, [['showOnMap', 'a1'], ['switchView', 'map']]);
});

const START = { kind: 'district', id: 'zaspa', label: 'Zaspa', lat: 54.392, lon: 18.597 };
const PARAMS = { date: '2026-12-01', dateTo: null, from: '12:00', to: '20:00', start: START };

function samplePlan(overrides = {}) {
  const activity = makeActivity({
    id: 'act-1',
    title: 'Koncert w Plamie',
    category: 'muzyka',
    venueName: 'GAK Plama',
    address: 'Pilotów 11',
    district: 'Zaspa',
    price: { free: true },
    indoor: true,
    access: { stepFree: true },
    description: 'Długi opis ze źródła, którego nie wysyłamy.',
    source: { id: 'gak', name: 'GAK', url: 'https://gak.gda.pl/koncert' },
  });
  return {
    params: PARAMS,
    items: [
      {
        type: 'travel',
        start: '2026-12-01T12:00:00+01:00',
        end: '2026-12-01T12:15:00+01:00',
        mode: 'walk',
        minutes: 15,
        estimated: true,
        distanceKm: 1.1,
        from: { label: 'Zaspa', lat: 54.392, lon: 18.597 },
        to: { label: 'GAK Plama', lat: 54.395, lon: 18.601 },
        transitUrl: null,
      },
      {
        type: 'activity',
        id: 'act-1',
        start: '2026-12-01T12:15:00+01:00',
        end: '2026-12-01T13:45:00+01:00',
        endEstimated: true,
        flexible: false,
        cost: 0,
        activity,
      },
      {
        type: 'break',
        kind: 'meal',
        start: '2026-12-01T13:45:00+01:00',
        end: '2026-12-01T14:30:00+01:00',
      },
    ],
    totalKnownCost: 0,
    unknownCostCount: 0,
    warnings: [{ code: 'ALREADY_INDOOR', data: {} }],
    weather: {
      date: '2026-12-01',
      hours: [{ time: '12:00', temp: 4, precipProb: 20, precip: 0, code: 3 }],
      rainRisk: false,
      rainFrom: null,
      source: { name: 'MET Norway', url: 'https://api.met.no/doc/License' },
      message: null,
    },
    planB: null,
    ...overrides,
  };
}

test('narzędzie build_day_plan: zwraca skrót z linkiem źródłowym, pusty plan, brak startu, anulowanie i błąd', async () => {
  const calls = [];
  let planResult = samplePlan();
  let currentState = { view: 'results', search: { id: 'q1', params: PARAMS }, results: { params: PARAMS } };
  const actions = {
    buildPlan: async () => {
      calls.push('buildPlan');
      if (planResult instanceof Error) throw planResult;
      return planResult;
    },
  };
  const tools = createClientTools({ actions, getState: () => currentState });

  const ok = parse(await tools.build_day_plan());
  assert.equal(ok.status, 'ok');
  assert.equal(ok.date, '2026-12-01');
  assert.equal(ok.items.length, 3);
  assert.equal(ok.items[1].id, 'act-1');
  assert.equal(ok.items[1].sourceUrl, 'https://gak.gda.pl/koncert');
  assert.equal(ok.items[1].endEstimated, true);
  assert.ok(!('description' in ok.items[1]) && !('activity' in ok.items[1]));
  assert.equal(ok.weather.rainRisk, false);
  assert.deepEqual(ok.warnings, [{ code: 'ALREADY_INDOOR' }]);

  planResult = samplePlan({ items: [], warnings: [{ code: 'EMPTY_PLAN', data: { suggestions: [] } }] });
  const empty = parse(await tools.build_day_plan());
  assert.equal(empty.status, 'empty');
  assert.deepEqual(empty.items, []);

  planResult = null;
  assert.deepEqual(parse(await tools.build_day_plan()), { status: 'cancelled' });

  planResult = new Error('sieć');
  assert.deepEqual(parse(await tools.build_day_plan()), { status: 'error', reason: 'PLAN_FAILED' });

  currentState = { view: 'where', search: null, results: { params: null } };
  assert.deepEqual(parse(await tools.build_day_plan()), { status: 'need_start' });

  currentState = { view: 'start', search: null, results: { params: null } };
  assert.deepEqual(parse(await tools.build_day_plan()), { status: 'error', reason: 'NO_SEARCH' });
  assert.equal(calls.length, 4, 'brak startu i brak wyszukiwania nie wołają actions.buildPlan');
});

test('narzędzie build_day_plan: spóźniony wynik nie jest zwracany jako nowy', async () => {
  let releaseFirst;
  let calls = 0;
  const currentState = { view: 'results', search: { id: 'q1', params: PARAMS }, results: { params: PARAMS } };
  const actions = {
    buildPlan: () => {
      calls += 1;
      if (calls === 1) return new Promise((resolve) => { releaseFirst = resolve; });
      return Promise.resolve(samplePlan({ totalKnownCost: 30 }));
    },
  };
  const tools = createClientTools({ actions, getState: () => currentState });

  const firstPromise = tools.build_day_plan();
  const second = parse(await tools.build_day_plan());
  releaseFirst(samplePlan({ totalKnownCost: 99 }));
  const first = parse(await firstPromise);

  assert.equal(second.status, 'ok');
  assert.equal(second.totalKnownCost, 30);
  assert.deepEqual(first, { status: 'cancelled' });
});

test('narzędzie modify_plan: walidacja parametrów, przekazanie do actions.modifyPlan i stany wyniku', async () => {
  const calls = [];
  let modifyResult = {
    ...samplePlan(),
    understood: true,
    changes: [{ code: 'PARAM_CHANGED', data: { field: 'maxKm', before: 5, after: 3 } }],
    excludeIds: ['act-old'],
  };
  let currentState = { view: 'results', search: { id: 'q1', params: PARAMS }, results: { params: PARAMS } };
  const actions = {
    modifyPlan: async (payload) => {
      calls.push(payload);
      if (modifyResult instanceof Error) throw modifyResult;
      return modifyResult;
    },
  };
  const tools = createClientTools({ actions, getState: () => currentState });

  assert.deepEqual(parse(await tools.modify_plan(null)), { status: 'error', reason: 'COMMAND_REQUIRED' });
  assert.deepEqual(parse(await tools.modify_plan({ command: '   ' })), { status: 'error', reason: 'COMMAND_REQUIRED' });
  assert.deepEqual(parse(await tools.modify_plan({ command: 'zamień', itemId: ' ' })), { status: 'error', reason: 'INVALID_ITEM_ID' });
  assert.deepEqual(parse(await tools.modify_plan({ command: 'zamień', itemId: 123 })), { status: 'error', reason: 'INVALID_ITEM_ID' });
  assert.equal(calls.length, 0);

  const ok = parse(await tools.modify_plan({ command: '  bliżej ', itemId: 'act-1' }));
  assert.deepEqual(calls, [{ command: 'bliżej', itemId: 'act-1' }]);
  assert.equal(ok.status, 'ok');
  assert.equal(ok.understood, true);
  assert.deepEqual(ok.changes, [{ code: 'PARAM_CHANGED', data: { field: 'maxKm', before: 5, after: 3 } }]);
  assert.equal(ok.items[1].sourceUrl, 'https://gak.gda.pl/koncert');

  modifyResult = { ...samplePlan({ items: [] }), understood: true, changes: [{ code: 'NO_REPLACEMENT', data: {} }] };
  assert.equal(parse(await tools.modify_plan({ command: 'zamień', itemId: 'act-1' })).status, 'empty');

  modifyResult = null;
  assert.deepEqual(parse(await tools.modify_plan({ command: 'taniej' })), { status: 'cancelled' });

  modifyResult = new Error('500');
  assert.deepEqual(parse(await tools.modify_plan({ command: 'taniej' })), { status: 'error', reason: 'MODIFY_FAILED' });

  currentState = { view: 'where', search: null, results: { params: null } };
  assert.deepEqual(parse(await tools.modify_plan({ command: 'bliżej' })), { status: 'need_start' });

  currentState = {
    view: 'ai',
    search: { id: 'q1', params: PARAMS },
    results: { params: PARAMS },
    plan: { status: 'idle', data: null, error: null },
  };
  assert.deepEqual(parse(await tools.modify_plan({ command: 'bliżej' })), {
    status: 'error',
    reason: 'NO_ACTIVE_PLAN',
  });
});

test('narzędzie get_travel: walidacja współrzędnych, start z wyszukiwania, brak startu, anulowanie i błąd', async () => {
  const calls = [];
  let travelResult = {
    mode: 'transit', minutes: 22, estimated: true, distanceKm: 4.5, transitUrl: 'https://example.test/route',
  };
  let currentState = { view: 'results', search: { id: 'q1', params: PARAMS }, results: { params: PARAMS } };
  const actions = {
    travel: async (payload) => {
      calls.push(payload);
      if (travelResult instanceof Error) throw travelResult;
      return travelResult;
    },
  };
  const tools = createClientTools({ actions, getState: () => currentState });

  assert.deepEqual(parse(await tools.get_travel(null)), { status: 'error', reason: 'INVALID_TO' });
  assert.deepEqual(parse(await tools.get_travel({ to: { lat: 99, lon: 18 } })), { status: 'error', reason: 'INVALID_TO' });
  assert.deepEqual(parse(await tools.get_travel({ from: { lat: 'x', lon: 18 }, to: { lat: 54.35, lon: 18.65 } })), {
    status: 'error', reason: 'INVALID_FROM',
  });
  assert.deepEqual(parse(await tools.get_travel({ to: { lat: 54.35, lon: 18.65 }, speedKmh: 0 })), {
    status: 'error', reason: 'INVALID_SPEED',
  });
  assert.equal(calls.length, 0);

  const okDefaultFrom = parse(await tools.get_travel({ to: { lat: 54.35, lon: 18.65 }, speedKmh: 3.5 }));
  assert.deepEqual(calls[0], { to: { lat: 54.35, lon: 18.65 }, speedKmh: 3.5 });
  assert.deepEqual(okDefaultFrom, {
    status: 'ok', mode: 'transit', minutes: 22, estimated: true, distanceKm: 4.5, transitUrl: 'https://example.test/route',
  });

  currentState = { view: 'results', search: { id: 'q1', params: { ...PARAMS, start: null } }, results: { params: null } };
  assert.deepEqual(parse(await tools.get_travel({ to: { lat: 54.35, lon: 18.65 } })), { status: 'need_start' });

  const okExplicitFrom = parse(await tools.get_travel({
    from: { lat: 54.39, lon: 18.6 }, to: { lat: 54.35, lon: 18.65 },
  }));
  assert.equal(okExplicitFrom.status, 'ok');
  assert.deepEqual(calls[1], { from: { lat: 54.39, lon: 18.6 }, to: { lat: 54.35, lon: 18.65 } });

  travelResult = null;
  assert.deepEqual(parse(await tools.get_travel({
    from: { lat: 54.39, lon: 18.6 }, to: { lat: 54.35, lon: 18.65 },
  })), { status: 'cancelled' });

  travelResult = new Error('sieć');
  assert.deepEqual(parse(await tools.get_travel({
    from: { lat: 54.39, lon: 18.6 }, to: { lat: 54.35, lon: 18.65 },
  })), { status: 'error', reason: 'TRAVEL_FAILED' });
});

test('narzędzie get_weather: prognoza, brak pogody, walidacja, anulowanie i błąd', async () => {
  const calls = [];
  let weatherResult = {
    date: '2026-12-01',
    hours: [
      { time: '12:00', temp: 5, precipProb: 10, precip: 0, code: 1 },
      { time: '15:00', temp: 2, precipProb: 75, precip: 1.4, code: 61 },
    ],
    rainRisk: true,
    rainFrom: '15:00',
    source: { name: 'MET Norway', url: 'https://api.met.no/doc/License' },
    message: null,
  };
  let currentState = { view: 'results', search: { id: 'q1', params: PARAMS }, results: { params: PARAMS } };
  const actions = {
    weather: async (payload) => {
      calls.push(payload);
      if (weatherResult instanceof Error) throw weatherResult;
      return weatherResult;
    },
  };
  const tools = createClientTools({ actions, getState: () => currentState });

  assert.deepEqual(parse(await tools.get_weather({ date: '2026-02-30' })), { status: 'error', reason: 'INVALID_DATE' });
  assert.deepEqual(parse(await tools.get_weather({ from: '25:00' })), { status: 'error', reason: 'INVALID_TIME' });
  assert.deepEqual(parse(await tools.get_weather({ from: '18:00', to: '12:00' })), { status: 'error', reason: 'INVALID_TIME' });
  assert.equal(calls.length, 0);

  const ok = parse(await tools.get_weather({ from: '12:00', to: '18:00' }));
  assert.deepEqual(calls[0], { from: '12:00', to: '18:00' });
  assert.deepEqual(ok, {
    status: 'ok',
    date: '2026-12-01',
    rainRisk: true,
    rainFrom: '15:00',
    tempMin: 2,
    tempMax: 5,
    maxPrecipProb: 75,
    reason: null,
    source: 'MET Norway',
  });

  weatherResult = {
    date: '2026-12-01',
    hours: [],
    rainRisk: null,
    rainFrom: null,
    source: { name: 'MET Norway', url: 'https://api.met.no/doc/License' },
    message: { code: 'WEATHER_BLOCKED', data: {} },
  };
  const unavailable = parse(await tools.get_weather({ date: '2026-12-01' }));
  assert.equal(unavailable.status, 'unavailable');
  assert.equal(unavailable.reason, 'WEATHER_BLOCKED');
  assert.equal(unavailable.rainRisk, null);
  assert.equal(unavailable.tempMin, null);

  weatherResult = null;
  assert.deepEqual(parse(await tools.get_weather(null)), { status: 'cancelled' });

  weatherResult = new Error('sieć');
  assert.deepEqual(parse(await tools.get_weather()), { status: 'error', reason: 'WEATHER_FAILED' });

  currentState = { view: 'start', search: null, results: { params: null } };
  assert.deepEqual(parse(await tools.get_weather()), { status: 'error', reason: 'DATE_REQUIRED' });
});

/** Udawana biblioteka ElevenLabs i mikrofon. */
function setupAssistant({ micDenied = false, token = async () => 'tok_1', sdk } = {}) {
  const snapshots = [];
  const stopped = [];
  const sessions = [];
  const session = {
    ended: false,
    updates: [],
    messages: [],
    sendContextualUpdate(text) { this.updates.push(text); },
    sendUserMessage(text) { this.messages.push(text); },
    async endSession() { this.ended = true; },
  };
  const fakeSdk = sdk ?? {
    Conversation: {
      async startSession(options) {
        sessions.push(options);
        options.onConnect({ conversationId: 'conv_1' });
        return session;
      },
    },
  };
  const tools = { search_activities: () => '{}' };
  const assistant = createVoiceAssistant({ onChange: (value) => snapshots.push(value) }, {
    canStart: () => true,
    load: async () => fakeSdk,
    getToken: token,
    tools,
    language: () => 'uk',
    media: () => ({
      getUserMedia: async () => {
        if (micDenied) throw new Error('NotAllowedError');
        return { getTracks: () => [{ stop: () => stopped.push('track') }] };
      },
    }),
  });
  return { assistant, snapshots, stopped, sessions, session, tools };
}

test('napisy agenta nie pokazują znaczników głosu, a słowa użytkownika zostają bez zmian', async () => {
  let options;
  const { assistant } = setupAssistant({
    sdk: {
      stripAudioTags: (text) => text.replace(/\s*\[[a-z]+\]/g, '').trim(),
      Conversation: {
        async startSession(given) {
          options = given;
          return { sendContextualUpdate() {}, async endSession() {} };
        },
      },
    },
  });
  await assistant.start();
  options.onMessage({ role: 'agent', message: 'Niestety [sad] brak danych.' });
  options.onMessage({ role: 'agent', message: '[slow]' });
  options.onMessage({ role: 'user', message: 'Napis [slow]' });
  assert.deepEqual(assistant.snapshot.transcript, [
    { role: 'agent', text: 'Niestety brak danych.' }, { role: 'user', text: 'Napis [slow]' },
  ]);
});

test('rozmowa: mikrofon, token, narzędzia, napisy, tekst i zakończenie', async () => {
  const { assistant, snapshots, stopped, sessions, session, tools } = setupAssistant();
  await assistant.start();
  assert.deepEqual(stopped, ['track'], 'zgoda na mikrofon bez trzymania go otwartego');
  const [options] = sessions;
  assert.equal(options.conversationToken, 'tok_1');
  assert.equal(options.connectionType, 'webrtc');
  assert.equal(options.clientTools, tools);
  assert.equal(options.libsampleratePath, '/vendor/libsamplerate/libsamplerate.worklet.js');
  assert.deepEqual(session.updates, ['ui_language: uk']);
  assert.equal(assistant.snapshot.status, 'connected');
  assert.equal(snapshots[0].status, 'connecting');

  options.onModeChange({ mode: 'speaking' });
  options.onMessage({ role: 'agent', message: 'Dzień dobry! Skąd ruszasz?' });
  options.onMessage({ role: 'user', message: 'Z Oliwy' });
  options.onMessage({ role: 'agent', message: '  ' });
  assert.equal(assistant.snapshot.mode, 'speaking');
  assert.deepEqual(assistant.snapshot.transcript, [
    { role: 'agent', text: 'Dzień dobry! Skąd ruszasz?' }, { role: 'user', text: 'Z Oliwy' },
  ]);

  assert.equal(assistant.sendText('  coś bliżej  '), true);
  assert.deepEqual(session.messages, ['coś bliżej']);
  assert.equal(assistant.sendText(''), false);

  await assistant.stop();
  assert.equal(session.ended, true);
  assert.equal(assistant.snapshot.status, 'idle');
  assert.equal(assistant.sendText('po zakończeniu'), false);
});

test('rozmowa: brak mikrofonu, tokenu albo biblioteki to zrozumiały błąd', async () => {
  let tokenAsked = false;
  const denied = setupAssistant({ micDenied: true, token: async () => { tokenAsked = true; return 'tok'; } });
  await denied.assistant.start();
  assert.equal(denied.assistant.snapshot.status, 'error');
  assert.equal(denied.assistant.snapshot.error, 'microphone');
  assert.equal(tokenAsked, false, 'bez zgody na mikrofon nie pobieramy tokenu');

  const noToken = setupAssistant({ token: async () => { throw new Error('503'); } });
  await noToken.assistant.start();
  assert.equal(noToken.assistant.snapshot.error, 'connection');

  const brokenSdk = createVoiceAssistant({ onChange() {} }, {
    canStart: () => true,
    load: async () => { throw new Error('404'); },
    getToken: async () => 'tok',
    tools: {},
    language: () => 'pl',
    media: () => ({ getUserMedia: async () => ({ getTracks: () => [] }) }),
  });
  await brokenSdk.start();
  assert.equal(brokenSdk.snapshot.error, 'sdk');

  const noMedia = createVoiceAssistant({ onChange() {} }, { canStart: () => true, media: () => undefined, tools: {} });
  await noMedia.start();
  assert.equal(noMedia.snapshot.error, 'microphone');
});

test('rozmowa: „Zakończ” w trakcie łączenia zamyka spóźnioną sesję', async () => {
  let releaseToken;
  const { assistant, session } = setupAssistant({ token: () => new Promise((resolve) => { releaseToken = resolve; }) });
  const starting = assistant.start();
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.equal(assistant.snapshot.status, 'connecting');
  await assistant.stop();
  releaseToken('tok_late');
  await starting;
  assert.equal(assistant.snapshot.status, 'idle');
  assert.equal(session.ended, false, 'sesja nie została nawet otwarta');
});

test('rozmowa: transkrypcja na bieżąco, korekta po przerwaniu, lokalny kontekst i start z tekstu', async () => {
  const updates = [];
  const messages = [];
  let options;
  const assistant = createVoiceAssistant(
    { onChange() {}, context: () => 'Persona: Inspektor Śledź' },
    {
      canStart: () => true,
      load: async () => ({
        stripAudioTags: (text) => text.replace(/\s*\[[a-z]+\]/g, '').trim(),
        Conversation: {
          async startSession(given) {
            options = given;
            given.onConnect({ conversationId: 'conv_live' });
            return {
              sendContextualUpdate(text) { updates.push(text); },
              sendUserMessage(text) { messages.push(text); },
              async endSession() {},
            };
          },
        },
      }),
      getToken: async () => 'tok_live',
      tools: {},
      language: () => 'pl',
      media: () => ({ getUserMedia: async () => ({ getTracks: () => [] }) }),
    },
  );

  assert.equal(await assistant.startWithText('   '), false);
  assert.equal(await assistant.startWithText('  Mam 25 lat, szukam koncertu wieczorem  '), true);
  assert.deepEqual(updates, ['ui_language: pl', 'Persona: Inspektor Śledź']);
  assert.deepEqual(messages, ['Mam 25 lat, szukam koncertu wieczorem']);
  assert.deepEqual(assistant.snapshot.transcript, [
    { role: 'user', text: 'Mam 25 lat, szukam koncertu wieczorem' },
  ]);

  options.onAgentChatResponsePart({ type: 'start', text: 'Cześć! [happy] ' });
  assert.equal(assistant.snapshot.liveAgent, 'Cześć!');
  options.onAgentChatResponsePart({ type: 'delta', text: 'Już szukam koncertów.' });
  assert.equal(assistant.snapshot.liveAgent, 'Cześć! Już szukam koncertów.');

  options.onDebug({ type: 'tentative_agent_response', response: 'Już sprawdzam koncerty na wieczór.' });
  assert.equal(assistant.snapshot.liveAgent, 'Już sprawdzam koncerty na wieczór.');

  options.onMessage({ role: 'agent', message: 'Już sprawdzam koncerty na wieczór.' });
  assert.equal(assistant.snapshot.liveAgent, '');
  assert.deepEqual(assistant.snapshot.transcript, [
    { role: 'user', text: 'Mam 25 lat, szukam koncertu wieczorem' },
    { role: 'agent', text: 'Już sprawdzam koncerty na wieczór.' },
  ]);

  options.onAgentResponseCorrection({ corrected_agent_response: 'Już sprawdzam…' });
  assert.deepEqual(assistant.snapshot.transcript[1], { role: 'agent', text: 'Już sprawdzam…' });

  assert.equal(await assistant.startWithText('Na Zaspie'), true);
  assert.deepEqual(messages, ['Mam 25 lat, szukam koncertu wieczorem', 'Na Zaspie']);
});

test('narzędzia w trybie confirmView nie przełączają sekcji i zgłaszają propozycję', async () => {
  const proposals = [];
  const actions = fakeActions({
    query: { notUnderstood: [] },
    results: { status: 'ready', total: 1, items: [makeActivity({ id: 'a1', title: 'Koncert' })], isDataMissing: false },
  });
  const tools = createClientTools({
    actions,
    getState: () => ({ results: { items: [makeActivity({ id: 'a1', title: 'Koncert' })] } }),
    confirmView: (proposal) => proposals.push(proposal),
  });

  const found = parse(await tools.search_activities({ text: 'koncert we Wrzeszczu' }));
  assert.equal(found.status, 'ok');
  assert.deepEqual(actions.calls, [['search', { text: 'koncert we Wrzeszczu', navigate: false }]]);

  assert.deepEqual(parse(tools.show_on_map({ id: 'a1' })), { status: 'needs_confirmation', view: 'map' });
  assert.deepEqual(parse(tools.switch_view({ view: 'list' })), { status: 'needs_confirmation', view: 'list' });
  assert.equal(actions.calls.length, 1, 'showOnMap i switchView nie uruchamiają się automatycznie');
  assert.deepEqual(proposals, [
    { view: 'map', id: 'a1', title: 'Koncert' },
    { view: 'list', id: null, title: null },
  ]);
});

test('rozmowa: liveUser podczas mówienia, odsłanianie agenta słowo po słowie i sendContext', async () => {
  const updates = [];
  const scheduled = [];
  let options;
  const assistant = createVoiceAssistant(
    { onChange() {} },
    {
      canStart: () => true,
      load: async () => ({
        Conversation: {
          async startSession(given) {
            options = given;
            given.onConnect({ conversationId: 'conv_reveal' });
            return {
              sendContextualUpdate(text) { updates.push(text); },
              sendUserMessage() {},
              async endSession() {},
            };
          },
        },
      }),
      getToken: async () => 'tok_reveal',
      tools: {},
      language: () => 'pl',
      media: () => ({ getUserMedia: async () => ({ getTracks: () => [] }) }),
      revealMs: 50,
      maxDurationMs: 0,
      timer: {
        set(fn) {
          const id = scheduled.length + 1;
          scheduled.push(fn);
          return id;
        },
        clear() {},
      },
    },
  );

  await assistant.start();
  options.onIncomingEvent({
    type: 'tentative_user_transcript',
    tentative_user_transcription_event: { user_transcript: 'Szukam dzisiaj' },
  });
  assert.equal(assistant.snapshot.liveUser, 'Szukam dzisiaj');
  options.onMessage({ role: 'user', message: 'Szukam dzisiaj koncertu' });
  assert.equal(assistant.snapshot.liveUser, '');
  assert.deepEqual(assistant.snapshot.transcript, [{ role: 'user', text: 'Szukam dzisiaj koncertu' }]);

  options.onModeChange({ mode: 'speaking' });
  options.onMessage({ role: 'agent', message: 'Mam dwa koncerty wieczorem.' });
  assert.equal(assistant.snapshot.agentReveal, 3, 'od razu pokazuje pierwsze słowo');
  scheduled.shift()();
  assert.equal(assistant.snapshot.agentReveal, 7, 'kolejne słowo po kroku timera');
  options.onModeChange({ mode: 'listening' });
  assert.equal(assistant.snapshot.agentReveal, null, 'po zakończeniu mówienia pokazuje cały tekst');

  assert.equal(assistant.sendContext('user_stayed_in_chat'), true);
  assert.deepEqual(updates, ['ui_language: pl', 'user_stayed_in_chat']);
});

test('rozmowa: lokalny limit czasu automatycznie kończy sesję i chroni kredyty', async () => {
  let timeoutFn = null;
  let timeoutMs = null;
  let ended = false;
  const assistant = createVoiceAssistant(
    { onChange() {} },
    {
      canStart: () => true,
      load: async () => ({
        Conversation: {
          async startSession(given) {
            given.onConnect({ conversationId: 'conv_limit' });
            return {
              sendContextualUpdate() {},
              sendUserMessage() {},
              async endSession() { ended = true; },
            };
          },
        },
      }),
      getToken: async () => 'tok_limit',
      tools: {},
      language: () => 'pl',
      media: () => ({ getUserMedia: async () => ({ getTracks: () => [] }) }),
      revealMs: 0,
      maxDurationMs: 180_000,
      timer: {
        set(fn, ms) {
          timeoutFn = fn;
          timeoutMs = ms;
          return 1;
        },
        clear() {},
      },
    },
  );

  await assistant.start();
  assert.equal(assistant.snapshot.status, 'connected');
  assert.equal(timeoutMs, 180_000);
  timeoutFn();
  assert.equal(ended, true);
  assert.equal(assistant.snapshot.status, 'idle');
});

test('przepływ planu głosowego na atrapach: plan, modyfikacja, propozycja widoku plan, brak współrzędnych i brak pogody', async () => {
  const proposals = [];
  const actionsCalls = [];
  const state = { view: 'ai', search: { id: 'q1', params: PARAMS }, results: { params: PARAMS, items: [] } };
  const tools = createClientTools({
    actions: {
      buildPlan: async (opts) => {
        actionsCalls.push(['buildPlan', opts]);
        return samplePlan();
      },
      modifyPlan: async (opts) => {
        actionsCalls.push(['modifyPlan', opts]);
        return {
          ...samplePlan(),
          understood: true,
          changes: [{ code: 'PARAM_CHANGED', data: { field: 'budget', before: 50, after: 0 } }],
        };
      },
      weather: async () => ({
        date: '2026-12-01',
        hours: [],
        rainRisk: null,
        rainFrom: null,
        source: { name: 'MET Norway', url: 'https://api.met.no/doc/License' },
        message: { code: 'WEATHER_BLOCKED', data: {} },
      }),
    },
    getState: () => state,
    confirmView: (proposal) => proposals.push(proposal),
  });

  const built = parse(await tools.build_day_plan());
  assert.equal(built.status, 'ok');
  assert.equal(built.viewProposalShown, 'plan');
  assert.deepEqual(actionsCalls[0], ['buildPlan', { navigate: false }]);
  assert.deepEqual(proposals, [{ view: 'plan', id: null, title: null }]);

  const modified = parse(await tools.modify_plan({ command: 'taniej' }));
  assert.equal(modified.status, 'ok');
  assert.equal(modified.understood, true);
  assert.deepEqual(actionsCalls[1], ['modifyPlan', { command: 'taniej', navigate: false }]);

  assert.deepEqual(parse(tools.switch_view({ view: 'plan' })), { status: 'needs_confirmation', view: 'plan' });
  assert.equal(proposals.length, 2);

  assert.deepEqual(parse(await tools.get_travel({ to: { lat: null, lon: null } })), {
    status: 'error', reason: 'INVALID_TO',
  });
  const noWeather = parse(await tools.get_weather({ date: '2026-12-01' }));
  assert.equal(noWeather.status, 'unavailable');
  assert.equal(noWeather.reason, 'WEATHER_BLOCKED');
});

test('rozmowa: start z tekstu wycisza mikrofon, a setMicMuted przełącza mówienie bez robienia obu naraz', async () => {
  const mutedCalls = [];
  const assistant = createVoiceAssistant(
    { onChange() {} },
    {
      canStart: () => true,
      load: async () => ({
        Conversation: {
          async startSession(given) {
            given.onConnect({ conversationId: 'conv_mute' });
            return {
              sendContextualUpdate() {},
              sendUserMessage() {},
              setMicMuted(flag) { mutedCalls.push(flag); },
              async endSession() {},
            };
          },
        },
      }),
      getToken: async () => 'tok_mute',
      tools: {},
      language: () => 'pl',
      media: () => ({ getUserMedia: async () => ({ getTracks: () => [] }) }),
      revealMs: 0,
      maxDurationMs: 0,
    },
  );

  assert.equal(await assistant.startWithText('Szukam wystawy na dziś'), true);
  assert.equal(assistant.snapshot.micMuted, true);
  assert.deepEqual(mutedCalls, [true]);

  assert.equal(assistant.setMicMuted(false), true);
  assert.equal(assistant.snapshot.micMuted, false);
  assert.deepEqual(mutedCalls, [true, false]);

  assert.equal(await assistant.startWithText('A jednak wolę napisać'), true);
  assert.equal(assistant.snapshot.micMuted, true);
  assert.deepEqual(mutedCalls, [true, false, true]);

  // Wiadomość powiedziana (z dyktowania) włącza mikrofon z powrotem, więc rozmowa dalej idzie głosem.
  assert.equal(await assistant.startWithText('Powiedziane po przerwie', { muted: false }), true);
  assert.equal(assistant.snapshot.micMuted, false);
  assert.deepEqual(mutedCalls, [true, false, true, false]);
});

test('dyktowanie: wpisuje słowa na bieżąco do pola, zatrzymuje się i obsługuje brak wsparcia', () => {
  const unsupportedStates = [];
  const unsupported = createDictation(
    { onChange: (s) => unsupportedStates.push(s) },
    { recognition: () => null },
  );
  assert.equal(unsupported.start(''), false);
  assert.equal(unsupportedStates.at(-1).error, 'dictation');

  const states = [];
  let recInstance = null;
  let stopped = false;
  class FakeRecognition {
    constructor() {
      recInstance = this;
    }

    start() {}

    stop() {
      stopped = true;
    }
  }
  const dictation = createDictation(
    { onChange: (s) => states.push(s), language: () => 'pl' },
    { recognition: () => FakeRecognition, media: () => null, audioContext: () => null },
  );

  assert.equal(dictation.start('Cześć'), true);
  assert.equal(dictation.active, true);
  assert.equal(recInstance.lang, 'pl-PL');
  assert.equal(recInstance.interimResults, true);

  recInstance.onresult({ results: [[{ transcript: 'szukam koncertu' }]] });
  assert.equal(states.at(-1).text, 'Cześć szukam koncertu');

  recInstance.onresult({ results: [[{ transcript: 'szukam koncertu' }], [{ transcript: 'wieczorem' }]] });
  assert.equal(states.at(-1).text, 'Cześć szukam koncertu wieczorem');

  dictation.stop();
  assert.equal(dictation.active, false);
  assert.equal(stopped, true);
  assert.equal(states.at(-1).text, 'Cześć szukam koncertu wieczorem', 'tekst zostaje w chmurce do zatwierdzenia');
});

test('preferencje rozmowy: 4 kluczowe pola, automatyczna aktualizacja profilu, TOP 3 i ścieżka braku wyników', async () => {
  const wrzeszcz = { kind: 'district', id: 'wrzeszcz', label: 'Wrzeszcz', lat: 54.38, lon: 18.61 };
  const srodmiescie = { kind: 'district', id: 'srodmiescie', label: 'Śródmieście', lat: 54.35, lon: 18.65 };

  assert.equal(computeDurationMinutes('17:00', '19:00'), 120);
  assert.equal(computeDurationMinutes('00:00', '23:59'), null, 'cały dzień nie jest krótkim czasem trwania');

  const savedProfiles = [];
  let profile = { start: null, budget: 50, interests: [], slow: true, stepFree: false, indoorOnly: false };
  const persistProfile = (next) => {
    profile = next;
    savedProfiles.push(next);
    return true;
  };
  const prefUpdates = [];

  // 1. Brak wyników dla teatru we Wrzeszczu 19:00-20:00 -> aktualizacja profilu + pytanie co zmienić.
  const emptyTools = createClientTools({
    actions: fakeActions({
      query: {
        params: { start: wrzeszcz, from: '19:00', to: '20:00', interests: ['teatr'] },
        notUnderstood: [],
      },
      results: { status: 'ready', total: 0, items: [], isDataMissing: false },
    }),
    getState: () => ({ view: 'ai', profile, results: { items: [] } }),
    confirmView: () => {},
    persistProfile,
    onPreferencesChange: (prefs) => prefUpdates.push(prefs),
  });

  const emptyReply = parse(await emptyTools.search_activities({ text: 'Teatr we Wrzeszczu od 19:00 na godzinę' }));
  assert.equal(emptyReply.status, 'ok');
  assert.equal(emptyReply.noResults, true);
  assert.deepEqual(emptyReply.askToChange, ['hours', 'district', 'activity']);
  assert.deepEqual(emptyReply.topChoices, []);
  assert.deepEqual(emptyReply.preferences, {
    district: 'Wrzeszcz',
    from: '19:00',
    to: '20:00',
    durationMinutes: 60,
    interests: ['teatr'],
    budget: 50,
    slow: true,
    stepFree: false,
    indoorOnly: false,
  });
  assert.deepEqual(emptyReply.missingPreferences, []);
  assert.equal(savedProfiles.length, 1);
  assert.equal(profile.start.id, 'wrzeszcz');
  assert.deepEqual(profile.interests, ['teatr']);
  assert.equal(profile.budget, 50, 'pozostałe pola profilu zostają bez zmian');
  assert.equal(profile.slow, true);
  assert.equal(prefUpdates.length, 1);
  assert.match(formatPreferencesContext(emptyReply.preferences, '2026-12-01'), /district=Wrzeszcz; hours=19:00-20:00; duration=60 min; activity=teatr/);

  // 2. Użytkownik zmienia dzielnicę na Śródmieście i aktywność na „cokolwiek” -> czyści stare zainteresowanie i daje TOP 3.
  const fiveItems = Array.from({ length: 5 }, (_, i) => makeActivity({ id: `s${i}`, title: `Propozycja ${i + 1}` }));
  const updatedTools = createClientTools({
    actions: fakeActions({
      query: {
        params: { start: srodmiescie, from: '19:00', to: '21:00', interests: [] },
        notUnderstood: [],
      },
      results: { status: 'ready', total: 5, items: fiveItems, isDataMissing: false },
    }),
    getState: () => ({ view: 'ai', profile, results: { items: fiveItems } }),
    confirmView: () => {},
    persistProfile,
  });

  const topReply = parse(await updatedTools.search_activities({ text: 'To może Śródmieście, w sumie cokolwiek od 19:00 na 2 godziny' }));
  assert.equal(topReply.noResults, false);
  assert.equal(topReply.askToChange, undefined);
  assert.equal(topReply.topChoices.length, TOP_CHOICES_COUNT);
  assert.deepEqual(topReply.topChoices.map(({ title }) => title), ['Propozycja 1', 'Propozycja 2', 'Propozycja 3']);
  assert.equal(profile.start.id, 'srodmiescie');
  assert.deepEqual(profile.interests, []);

  // 3. Brak danych (dataMissing: true) nie udaje „braku dopasowań” i nie pyta o zmianę filtrów.
  const missingDataTools = createClientTools({
    actions: fakeActions({
      query: { params: { start: srodmiescie, from: null, to: null, interests: [] }, notUnderstood: [] },
      results: { status: 'ready', total: 0, items: [], isDataMissing: true },
    }),
    getState: () => ({ view: 'ai', profile, results: { items: [] } }),
    persistProfile,
  });
  const missingReply = parse(await missingDataTools.search_activities({ text: 'Śródmieście' }));
  assert.equal(missingReply.dataMissing, true);
  assert.equal(missingReply.noResults, false);
  assert.equal(missingReply.askToChange, undefined);
  assert.deepEqual(missingPreferences(extractPreferences(null, { start: null, interests: [] })), ['district', 'hours', 'duration', 'activity']);

  // 3b. Wiek podaje się raz: rozmowa nie zmienia ustawionej kategorii i nie zgłasza błędu.
  const withAge = { ...profile, ageGroup: 'dorośli' };
  const ageKept = syncProfileFromParams({ ageGroup: 'seniorzy' }, withAge, persistProfile);
  assert.equal(ageKept.changed, false);
  assert.equal(ageKept.profile.ageGroup, 'dorośli');
  assert.equal(syncProfileFromParams({ ageGroup: 'seniorzy' }, { ...profile, ageGroup: null }, persistProfile).profile.ageGroup, 'seniorzy');

  // 4. syncProfileFromParams pomija nieznane kategorie i nie zapisuje bez zmian.
  const beforeCount = savedProfiles.length;
  const unchanged = syncProfileFromParams({ start: srodmiescie, interests: ['zmyslona'] }, profile, persistProfile);
  assert.equal(unchanged.changed, false);
  assert.equal(savedProfiles.length, beforeCount);

  // 5. mergeParsedPreferences aktualizuje na żywo profil i wszystkie pola z wypowiedzi (dzielnica, godziny, czas, aktywność, budżet, potrzeby).
  let liveProfile = { start: null, budget: null, interests: [], slow: false, stepFree: false, indoorOnly: false };
  const persistLive = (next) => { liveProfile = next; return true; };
  const turn1 = mergeParsedPreferences(
    { params: { start: wrzeszcz, from: null, to: null, interests: [] }, understood: [{ field: 'start', text: 'Wrzeszcz' }], missing: ['time'] },
    { currentPrefs: null, currentProfile: liveProfile, text: 'Ruszam z Wrzeszcza', persistProfile: persistLive },
  );
  assert.equal(turn1.changed, true);
  assert.equal(turn1.preferences.district, 'Wrzeszcz');
  assert.equal(liveProfile.start.id, 'wrzeszcz');

  const turn2 = mergeParsedPreferences(
    {
      params: { start: null, from: '17:00', to: '19:00', interests: ['muzyka'], budget: 50, indoorOnly: true },
      understood: [
        { field: 'from', text: '17:00' },
        { field: 'to', text: '19:00' },
        { field: 'interests', text: 'koncert' },
        { field: 'budget', text: 'do 50 zł' },
        { field: 'indoorOnly', text: 'pod dachem' },
      ],
      missing: [],
    },
    { currentPrefs: turn1.preferences, currentProfile: liveProfile, text: 'Chcę na koncert od 17:00 na 2 godziny do 50 zł pod dachem', persistProfile: persistLive },
  );
  assert.equal(turn2.changed, true);
  assert.equal(turn2.preferences.district, 'Wrzeszcz', 'zachowuje wcześniejszą dzielnicę');
  assert.equal(turn2.preferences.from, '17:00');
  assert.equal(turn2.preferences.to, '19:00');
  assert.equal(turn2.preferences.durationMinutes, 120);
  assert.deepEqual(turn2.preferences.interests, ['muzyka']);
  assert.equal(turn2.preferences.budget, 50);
  assert.equal(turn2.preferences.indoorOnly, true);
  assert.equal(liveProfile.budget, 50);
  assert.equal(liveProfile.indoorOnly, true);
  assert.deepEqual(liveProfile.interests, ['muzyka']);

  // 6. Prawdziwy kształt startu z `/api/parse` (`{ label, lat, lon }` bez `kind` i `id`) dopasowuje się do listy dzielnic i zapisuje w profilu.
  let parsedProfile = { start: null, budget: null, interests: [], slow: false, stepFree: false, indoorOnly: false };
  const districtList = [{ id: 'wrzeszcz', name: 'Wrzeszcz', lat: 54.383, lon: 18.615 }];
  const fromParseApi = mergeParsedPreferences(
    {
      params: { start: { label: 'Wrzeszcz', lat: 54.383, lon: 18.615 }, from: '18:00', to: '23:59', interests: ['sport_ruch'] },
      understood: [{ field: 'start', text: 'z Wrzeszcza' }, { field: 'from', text: '18:00' }, { field: 'interests', text: 'na rowerze' }],
      missing: ['budget'],
    },
    {
      currentPrefs: null,
      currentProfile: parsedProfile,
      text: 'Chcę dzisiaj pojechać na rowerze od 18:00 z Wrzeszcza',
      persistProfile: (next) => { parsedProfile = next; return true; },
      districts: districtList,
    },
  );
  assert.equal(fromParseApi.changed, true);
  assert.equal(fromParseApi.preferences.district, 'Wrzeszcz');
  assert.equal(parsedProfile.start?.kind, 'district');
  assert.equal(parsedProfile.start?.id, 'wrzeszcz');
});

test('rozmowa: bez potwierdzonej pełnoletności nie ma mikrofonu, tokenu ani zaległej wiadomości', async () => {
  const calls = [];
  const sent = [];
  let allowed = false;
  const assistant = createVoiceAssistant({ onChange() {} }, {
    canStart: () => allowed,
    load: async () => {
      calls.push('sdk');
      return {
        Conversation: {
          async startSession() {
            return {
              sendUserMessage: (text) => sent.push(text),
              endSession: async () => {},
            };
          },
        },
      };
    },
    getToken: async () => { calls.push('token'); return 'tok'; },
    tools: {},
    language: () => 'pl',
    media: () => {
      calls.push('microphone');
      return { getUserMedia: async () => ({ getTracks: () => [] }) };
    },
  });

  await assistant.startWithText('koncert');
  assert.equal(assistant.snapshot.status, 'error');
  assert.equal(assistant.snapshot.error, 'age');
  assert.deepEqual(calls, []);

  allowed = true;
  await assistant.start();
  assert.equal(assistant.snapshot.status, 'connected');
  assert.deepEqual(sent, []);
  await assistant.stop();
});

test('update_profile: sprawdza dane i przekazuje do kreatora tylko poprawne pola', () => {
  const updates = [];
  const tools = createClientTools({
    getState: () => ({ districts: { items: [{ id: 'wrzeszcz', name: 'Wrzeszcz', lat: 54.38, lon: 18.6 }] } }),
    onProfileUpdate: (...args) => updates.push(args),
  });
  assert.equal(parse(tools.update_profile({ interests: ['nieznane'] })).reason, 'INVALID_INTERESTS');
  assert.deepEqual(updates, []);

  const result = parse(tools.update_profile({
    preferredName: ' Tadeusz ', interests: ['muzyka'], district: 'wrzeszcz', age: 40, finish: true,
  }));
  assert.equal(result.status, 'ok');
  assert.deepEqual(updates, [[{
    preferredName: 'Tadeusz',
    interests: ['muzyka'],
    start: { kind: 'district', id: 'wrzeszcz', label: 'Wrzeszcz', lat: 54.38, lon: 18.6 },
  }, true]]);
  assert.equal(parse(createClientTools().update_profile({})).reason, 'PROFILE_SETUP_UNAVAILABLE');
});

test('poprawki asystenta: wybrane wydarzenia w build_day_plan, kumulacja zainteresowań/wieku i pauza na mapie', async () => {
  // 1. build_day_plan przekazuje wybrane id i tytuły do actions.buildPlan jako selectedIds.
  const planCalls = [];
  const items = [
    makeActivity({ id: 'evt-kino', title: 'KINO IKM: Pokaz' }),
    makeActivity({ id: 'evt-laka', title: 'Łąka siedmiu kolorów' }),
    makeActivity({ id: 'evt-auty', title: 'AUTY-BIOGRAFIA' }),
  ];
  const tools = createClientTools({
    actions: {
      buildPlan: async (opts) => {
        planCalls.push(opts);
        return samplePlan();
      },
    },
    getState: () => ({ view: 'ai', search: { id: 'q1', params: PARAMS }, results: { params: PARAMS, items } }),
    confirmView: () => {},
  });
  const reply = parse(await tools.build_day_plan({
    selected_event_ids: ['evt-kino'],
    selected_titles: ['Łąka siedmiu kolorów', 'AUTY-BIOGRAFIA'],
  }));
  assert.equal(reply.status, 'ok');
  assert.deepEqual(planCalls, [{ navigate: false, selectedIds: ['evt-kino', 'evt-laka', 'evt-auty'] }]);
  assert.deepEqual(reply.requestedIds, ['evt-kino', 'evt-laka', 'evt-auty']);

  // 2. Kolejne wypowiedzi kumulują zainteresowania (bez nadpisywania) i zapisują kategorię wieku.
  let liveProfile = { start: null, budget: null, interests: [], slow: false, stepFree: false, indoorOnly: false, ageGroup: null };
  const persist = (next) => { liveProfile = next; return true; };
  const t1 = mergeParsedPreferences(
    { params: { interests: ['film'] }, understood: [{ field: 'interests', text: 'kino' }], missing: ['time'] },
    { currentPrefs: null, currentProfile: liveProfile, text: 'Mam 20 lat, interesuje mnie kino', persistProfile: persist },
  );
  assert.deepEqual(t1.preferences.interests, ['film']);
  assert.equal(liveProfile.ageGroup, 'dorośli');

  const t2 = mergeParsedPreferences(
    { params: { interests: ['wystawa', 'teatr'] }, understood: [{ field: 'interests', text: 'sztuka, teatr' }], missing: ['time'] },
    { currentPrefs: t1.preferences, currentProfile: liveProfile, text: 'I jeszcze sztuka oraz teatr', persistProfile: persist },
  );
  assert.deepEqual(t2.preferences.interests, ['film', 'wystawa', 'teatr']);
  assert.deepEqual(liveProfile.interests, ['film', 'wystawa', 'teatr']);

  // 3. setPaused(true/false) wycisza mikrofon i głośność oraz wysyła kontekst mapy/powrotu.
  const volumes = [];
  const muted = [];
  const contexts = [];
  const assistant = createVoiceAssistant(
    { onChange() {} },
    {
      load: async () => ({
        Conversation: {
          async startSession(given) {
            given.onConnect({ conversationId: 'conv_pause' });
            return {
              setVolume({ volume }) { volumes.push(volume); },
              setMicMuted(flag) { muted.push(flag); },
              sendContextualUpdate(msg) { contexts.push(msg); },
              sendUserMessage() {},
              async endSession() {},
            };
          },
        },
      }),
      getToken: async () => 'tok_pause',
      tools: {},
      language: () => 'pl',
      media: () => ({ getUserMedia: async () => ({ getTracks: () => [] }) }),
      canStart: () => true,
      revealMs: 0,
      maxDurationMs: 0,
    },
  );
  await assistant.start();
  assert.equal(assistant.setPaused(true), true);
  assert.equal(assistant.snapshot.paused, true);
  assert.equal(assistant.snapshot.micMuted, true);
  assert.equal(volumes.at(-1), 0);
  assert.match(contexts.at(-1), /user_browsing_map/);

  assert.equal(assistant.setPaused(false), true);
  assert.equal(assistant.snapshot.paused, false);
  assert.equal(assistant.snapshot.micMuted, false);
  assert.equal(volumes.at(-1), 1);
  assert.match(contexts.at(-1), /user_returned_to_chat/);
  assert.ok(muted.includes(true) && muted.at(-1) === false);
  await assistant.stop();
});

test('dyktowanie: automatycznie wysyła wypowiedź po 1 s ciszy, a kolejne słowo resetuje licznik', () => {
  assert.equal(DICTATION_SILENCE_MS, 1000);
  const scheduled = [];
  const cleared = new Set();
  const fakeTimer = {
    set(fn, ms) {
      const id = scheduled.length + 1;
      scheduled.push({ id, fn, ms });
      return id;
    },
    clear(id) {
      cleared.add(id);
    },
  };
  let recInstance = null;
  class FakeRecognition {
    constructor() { recInstance = this; }
    start() {}
    stop() {}
  }
  const states = [];
  const submitted = [];
  const dictation = createDictation(
    { onChange: (s) => states.push(s), onAutoSubmit: (text) => submitted.push(text), language: () => 'pl' },
    { recognition: () => FakeRecognition, media: () => null, audioContext: () => null, timer: fakeTimer },
  );

  dictation.start();
  assert.equal(scheduled.length, 0, 'cisza przed rozpoczęciem mówienia nie ucina wypowiedzi');

  recInstance.onresult({ results: [[{ transcript: 'Chciałbym iść' }]] });
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].ms, 1000);

  // Krótka pauza i ciąg dalszy zdania resetuje timer ciszy
  recInstance.onresult({ results: [[{ transcript: 'Chciałbym iść' }], [{ transcript: 'do kina' }]] });
  assert.equal(cleared.has(scheduled[0].id), true, 'poprzedni timer ciszy został zresetowany');
  assert.equal(scheduled.length, 2);
  assert.equal(submitted.length, 0);

  // Po 1 s ciszy wypowiedź jest zatwierdzana i wysyłana automatycznie
  scheduled[1].fn();
  assert.deepEqual(submitted, ['Chciałbym iść do kina']);
  assert.equal(dictation.active, false);
  assert.equal(states.at(-1).autoSubmitted, true);
});

test('search_activities: sprawdza pogodę przed propozycją i przy deszczu zostawia wyłącznie miejsca pod dachem', async () => {
  const outdoor = makeActivity({ id: 'out-1', title: 'Spacer w parku', indoor: false });
  const indoor1 = makeActivity({ id: 'in-1', title: 'Kino w IKM', indoor: true });
  const indoor2 = makeActivity({ id: 'in-2', title: 'Wystawa w NCK', indoor: true });
  const actions = fakeActions({
    query: { params: { date: '2026-12-02', from: '17:00', to: '20:00' }, notUnderstood: [] },
    results: { status: 'ready', total: 3, items: [outdoor, indoor1, indoor2], params: { date: '2026-12-02', from: '17:00', to: '20:00' }, isDataMissing: false },
  });
  actions.weather = async () => ({
    date: '2026-12-02',
    rainRisk: true,
    rainFrom: '17:00',
    hours: [{ temp: 5, precipProb: 85 }],
    source: { name: 'MET Norway' },
  });
  const tools = createClientTools({
    actions,
    getState: () => ({ view: 'ai', today: '2026-12-02', results: { items: [outdoor, indoor1, indoor2] } }),
  });

  const reply = parse(await tools.search_activities({ text: 'coś dziś po południu' }));
  assert.equal(reply.rainDetected, true);
  assert.equal(reply.indoorOnlyRecommended, true);
  assert.equal(reply.weather.rainRisk, true);
  assert.deepEqual(reply.topChoices.map(({ id }) => id), ['in-1', 'in-2']);
});

test('rozmowa: przerwanie (barge-in) natychmiast kończy mówienie agenta i wraca do słuchania', async () => {
  let handlers = null;
  const snapshots = [];
  const assistant = createVoiceAssistant(
    { onChange: (s) => snapshots.push(s) },
    {
      load: async () => ({
        Conversation: {
          async startSession(given) {
            handlers = given;
            given.onConnect({ conversationId: 'conv_barge' });
            return {
              setVolume() {},
              setMicMuted() {},
              sendContextualUpdate() {},
              sendUserMessage() {},
              async endSession() {},
            };
          },
        },
      }),
      getToken: async () => 'tok_barge',
      tools: {},
      language: () => 'pl',
      media: () => ({ getUserMedia: async () => ({ getTracks: () => [] }) }),
      canStart: () => true,
      revealMs: 0,
      maxDurationMs: 0,
    },
  );
  await assistant.start();
  handlers.onModeChange({ mode: 'speaking' });
  handlers.onAgentChatResponsePart({ type: 'start', text: 'Oto bardzo długa odpowiedź...' });
  assert.equal(assistant.snapshot.mode, 'speaking');
  assert.equal(assistant.snapshot.liveAgent, 'Oto bardzo długa odpowiedź...');

  handlers.onIncomingEvent({ type: 'interruption' });
  assert.equal(assistant.snapshot.mode, 'listening');
  assert.equal(assistant.snapshot.liveAgent, '');
  await assistant.stop();
});
