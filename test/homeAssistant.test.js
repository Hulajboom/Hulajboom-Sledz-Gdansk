/**
 * Propozycje asystenta na Głównej. Rekordy, token i biblioteka ElevenLabs są zmyślone; testy
 * nie łączą się z siecią ani z ElevenLabs.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_PROPOSALS, nextProposals, observeTools, pickActivities, proposalFromTool,
} from '../public/js/assistantProposals.js';
import { createClientTools, createVoiceAssistant } from '../public/js/voice.js';
import { makeActivity } from './helpers.js';

const json = (value) => JSON.stringify(value);

test('opakowane narzędzie oddaje agentowi tę samą odpowiedź, a błąd obserwatora nie przerywa rozmowy', async () => {
  const seen = [];
  const tools = observeTools({ echo: async (input) => json({ status: 'ok', input }) }, (...args) => seen.push(args));
  const reply = await tools.echo({ text: 'koncert' });
  assert.equal(reply, json({ status: 'ok', input: { text: 'koncert' } }));
  assert.deepEqual(seen, [['echo', { text: 'koncert' }, reply]]);

  const broken = observeTools({ sync: () => 'x' }, () => { throw new Error('panel'); });
  assert.equal(await broken.sync(), 'x');
});

test('propozycje biorą tylko id z udanego wyszukiwania, najpierw topChoices, najwyżej trzy', () => {
  const items = ['a', 'b', 'c', 'd'].map((id) => ({ id, title: `Tytuł ${id}` }));
  assert.deepEqual(
    proposalFromTool('search_activities', { text: 'x' }, json({ status: 'ok', topChoices: items.slice(0, 2), items })),
    { kind: 'search', ids: ['a', 'b'] },
  );
  assert.deepEqual(
    proposalFromTool('search_activities', {}, json({ status: 'ok', items: [...items, items[0]] })).ids,
    ['a', 'b', 'c'],
  );
  assert.equal(MAX_PROPOSALS, 3);
  assert.deepEqual(proposalFromTool('search_activities', {}, json({ status: 'ok', items: [] })), { kind: 'search', ids: [] });
  for (const reply of [json({ status: 'need_start' }), json({ status: 'error' }), 'to nie JSON', null]) {
    assert.equal(proposalFromTool('search_activities', {}, reply), null);
  }
});

test('wskazanie na mapie i gotowy plan; błędne id i inne narzędzia nie dają propozycji', () => {
  assert.deepEqual(
    proposalFromTool('show_on_map', { id: 'a' }, json({ status: 'needs_confirmation', view: 'map' })),
    { kind: 'focus', ids: ['a'] },
  );
  assert.equal(proposalFromTool('show_on_map', { id: 'zz' }, json({ status: 'error', reason: 'UNKNOWN_ID' })), null);
  assert.equal(proposalFromTool('show_on_map', {}, json({ status: 'ok' })), null);
  assert.deepEqual(proposalFromTool('build_day_plan', {}, json({ status: 'ok' })), { kind: 'plan' });
  assert.equal(proposalFromTool('build_day_plan', {}, json({ status: 'error' })), null);
  assert.equal(proposalFromTool('get_weather', {}, json({ status: 'ok' })), null);
});

test('id zamieniamy na rekordy z API; nieznanych nie pokazujemy', () => {
  const items = [makeActivity({ id: 'a' }), makeActivity({ id: 'b' })];
  assert.deepEqual(pickActivities(['b', 'zz', 'a', 'b'], items).map(({ id }) => id), ['b', 'a']);
  assert.deepEqual(pickActivities(['zz'], items), []);
});

test('nowe wyszukiwanie zastępuje propozycje, wskazanie dokłada na początek, odrzucone nie wracają', () => {
  assert.deepEqual(nextProposals(['a', 'b'], { kind: 'search', ids: ['c', 'd'] }), ['c', 'd']);
  assert.deepEqual(nextProposals(['a', 'b', 'c'], { kind: 'focus', ids: ['c'] }), ['c', 'a', 'b']);
  assert.deepEqual(nextProposals(['a', 'b', 'c'], { kind: 'focus', ids: ['d'] }), ['d', 'a', 'b']);
  assert.deepEqual(nextProposals([], { kind: 'search', ids: ['a', 'b'] }, new Set(['a'])), ['b']);
});

test('rozmowa na atrapie: miejsca w panelu pochodzą z wyników narzędzia, nie z tego, co powiedział asystent', async () => {
  const items = [
    makeActivity({ id: 'koncert', title: 'Koncert w Plamie' }),
    makeActivity({ id: 'wystawa', title: 'Wystawa w Łaźni' }),
  ];
  const searches = [];
  const actions = {
    search: async (input) => {
      searches.push(input);
      return { query: { notUnderstood: [] }, results: { status: 'ready', total: 2, items, isDataMissing: false } };
    },
  };
  const proposals = [];
  const tools = observeTools(
    createClientTools({
      actions,
      getState: () => ({ view: 'results', results: { items } }),
      confirmView: () => {},
      persistProfile: () => {},
    }),
    (name, input, reply) => {
      const proposal = proposalFromTool(name, input, reply);
      if (proposal) proposals.push(proposal);
    },
  );

  let options;
  const assistant = createVoiceAssistant({ onChange: () => {} }, {
    canStart: () => true,
    load: async () => ({
      Conversation: {
        async startSession(given) {
          options = given;
          given.onConnect({ conversationId: 'conv_test' });
          return { sendContextualUpdate() {}, sendUserMessage() {}, async endSession() {} };
        },
      },
    }),
    getToken: async () => 'tok_test',
    tools,
    language: () => 'pl',
    media: () => ({ getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) }),
  });
  await assistant.start();

  // Asystent mówi o miejscu, którego nie ma w wynikach: to nie tworzy propozycji.
  options.onMessage({ role: 'agent', message: 'Polecam Teatr Szekspirowski o 19:00.' });
  assert.deepEqual(proposals, []);

  // Na Głównej wyszukiwanie nie przełącza ekranu, a propozycje mają id z API.
  await options.clientTools.search_activities({ text: 'koncert wieczorem' });
  assert.deepEqual(searches, [{ text: 'koncert wieczorem', navigate: false }]);
  assert.deepEqual(proposals, [{ kind: 'search', ids: ['koncert', 'wystawa'] }]);

  // Wskazanie na mapie nie przełącza widoku (`confirmView`), tylko daje propozycję.
  await options.clientTools.show_on_map({ id: 'wystawa' });
  await options.clientTools.show_on_map({ id: 'teatr-szekspirowski' });
  assert.deepEqual(proposals.at(-1), { kind: 'focus', ids: ['wystawa'] });
  assert.equal(proposals.length, 2, 'nieznane id nie trafia do panelu');
  await assistant.stop();
});
