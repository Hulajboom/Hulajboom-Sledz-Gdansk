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
