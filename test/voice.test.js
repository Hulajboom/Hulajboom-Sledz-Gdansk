/** Rekordy, tokeny i biblioteka ElevenLabs w tym pliku są zmyślone; testy nie łączą się z siecią. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClientTools, createVoiceAssistant, MAX_TOOL_ITEMS, summarizeActivity } from '../public/js/voice.js';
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
      source: { name: 'Open-Meteo', url: 'https://open-meteo.com/' },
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
    source: { name: 'Open-Meteo', url: 'https://open-meteo.com/' },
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
    source: 'Open-Meteo',
  });

  weatherResult = {
    date: '2026-12-01',
    hours: [],
    rainRisk: null,
    rainFrom: null,
    source: { name: 'Open-Meteo', url: 'https://open-meteo.com/' },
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
    load: async () => { throw new Error('404'); },
    getToken: async () => 'tok',
    tools: {},
    language: () => 'pl',
    media: () => ({ getUserMedia: async () => ({ getTracks: () => [] }) }),
  });
  await brokenSdk.start();
  assert.equal(brokenSdk.snapshot.error, 'sdk');

  const noMedia = createVoiceAssistant({ onChange() {} }, { media: () => undefined, tools: {} });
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
