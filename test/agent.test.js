/** Klucze i tokeny w tym pliku są zmyślone; sieć zastępuje atrapa `fetch`. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createAgentService, createElevenLabsClient, ElevenLabsError, readAgentConfig,
} from '../server/core/elevenlabs.js';
import { createApp } from '../server/index.js';

const KEY = 'sk_test_tajny_klucz';
const AGENT = 'agent_test123';

async function startApp(t, services = {}) {
  const app = await createApp(services);
  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, '127.0.0.1', (err) => (err ? reject(err) : resolve(instance)));
  });
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return (url) => fetch(`http://127.0.0.1:${server.address().port}${url}`);
}

/** Atrapa `fetch` ElevenLabs: zapisuje zapytania i zwraca podaną odpowiedź. */
function fakeFetch(answer = () => Response.json({ token: 'tok_1', conversation_id: 'conv_1' })) {
  const calls = [];
  return {
    calls,
    fetch: async (url, options) => {
      calls.push({ url: String(url), options });
      return answer();
    },
  };
}

test('ustawienia z .env: asystent tylko z kluczem i poprawnym ID agenta', () => {
  assert.deepEqual(readAgentConfig({ ELEVENLABS_API_KEY: ` ${KEY} `, ELEVENLABS_AGENT_ID: AGENT }), {
    apiKey: KEY, agentId: AGENT,
  });
  for (const env of [{}, { ELEVENLABS_API_KEY: KEY }, { ELEVENLABS_AGENT_ID: AGENT }, {
    ELEVENLABS_API_KEY: '', ELEVENLABS_AGENT_ID: '',
  }]) assert.equal(readAgentConfig(env), null);
  assert.throws(() => readAgentConfig({ ELEVENLABS_API_KEY: KEY, ELEVENLABS_AGENT_ID: 'agent?x=1' }), /ELEVENLABS_AGENT_ID/);
});

test('bez ustawień: przycisk ukryty, a token zwraca 503', async (t) => {
  const get = await startApp(t);
  const config = await get('/api/agent/config');
  assert.deepEqual(await config.json(), { enabled: false });
  const token = await get('/api/agent/token');
  assert.equal(token.status, 503);
  assert.equal((await token.json()).error.code, 'AGENT_DISABLED');
});

test('token: właściwy adres i nagłówek, a klucz nie trafia do odpowiedzi', async (t) => {
  const network = fakeFetch();
  const get = await startApp(t, { agent: createAgentService({ apiKey: KEY, agentId: AGENT }, { fetch: network.fetch }) });
  assert.deepEqual(await (await get('/api/agent/config')).json(), { enabled: true });

  const res = await get('/api/agent/token');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.text();
  assert.deepEqual(JSON.parse(body), { token: 'tok_1' });
  assert.ok(!body.includes(KEY) && !body.includes(AGENT));

  const [{ url, options }] = network.calls;
  assert.equal(url, `https://api.elevenlabs.io/v1/convai/conversation/token?agent_id=${AGENT}`);
  assert.equal(options.method, 'GET');
  assert.equal(options.headers['xi-api-key'], KEY);
  assert.equal(options.redirect, 'error');
});

test('błąd ElevenLabs daje 502 bez szczegółów i bez klucza', async (t) => {
  const answers = [
    () => new Response('{"detail":"invalid key sk_test_tajny_klucz"}', { status: 401 }),
    () => Response.json({ conversation_id: 'x' }),
    () => new Response('<html>', { status: 200 }),
    () => { throw new TypeError('fetch failed'); },
  ];
  for (const answer of answers) {
    const errors = [];
    t.mock.method(console, 'error', (message) => errors.push(String(message)));
    const network = fakeFetch(answer);
    const get = await startApp(t, { agent: createAgentService({ apiKey: KEY, agentId: AGENT }, { fetch: network.fetch }) });
    const res = await get('/api/agent/token');
    assert.equal(res.status, 502);
    const body = await res.text();
    assert.equal(JSON.parse(body).error.code, 'AGENT_UNAVAILABLE');
    assert.ok(![body, ...errors].some((text) => text.includes(KEY)), 'klucz nie wycieka do odpowiedzi ani logów');
    t.mock.restoreAll();
  }
});

test('limit tokenów na minutę chroni przed pętlą', async () => {
  let now = 0;
  const network = fakeFetch();
  const agent = createAgentService({ apiKey: KEY, agentId: AGENT }, { fetch: network.fetch, clock: () => now, tokensPerMinute: 2 });
  assert.deepEqual(await agent.getToken(), { token: 'tok_1' });
  assert.deepEqual(await agent.getToken(), { token: 'tok_1' });
  assert.equal(await agent.getToken(), 'limit');
  assert.equal(network.calls.length, 2);
  now = 60_000;
  assert.deepEqual(await agent.getToken(), { token: 'tok_1' });
});

test('trasa zwraca 429 po przekroczeniu limitu', async (t) => {
  const agent = { enabled: true, getToken: async () => 'limit' };
  const get = await startApp(t, { agent });
  const res = await get('/api/agent/token');
  assert.equal(res.status, 429);
  assert.equal((await res.json()).error.code, 'AGENT_RATE_LIMIT');
});

test('klient ElevenLabs: tylko ścieżki /v1/, JSON w treści, limit czasu i błędy bez klucza', async () => {
  const network = fakeFetch(() => Response.json({ agent_id: 'agent_new' }));
  const client = createElevenLabsClient({ apiKey: KEY, fetch: network.fetch });
  for (const path of ['https://evil.example/v1/x', '/v2/x', '/v1/../x', '//evil.example/v1/x']) {
    await assert.rejects(client.request('GET', path), TypeError, path);
  }
  assert.equal(network.calls.length, 0);

  assert.deepEqual(await client.request('POST', '/v1/convai/agents/create', { body: { name: 'Test' } }), { agent_id: 'agent_new' });
  const [{ options }] = network.calls;
  assert.equal(options.headers['Content-Type'], 'application/json');
  assert.equal(options.body, '{"name":"Test"}');

  const slow = createElevenLabsClient({
    // Timer AbortSignal.timeout nie trzyma procesu przy życiu, więc atrapa trzyma go sama.
    apiKey: KEY, timeoutMs: 10, fetch: (url, { signal }) => new Promise((resolve, reject) => {
      const keepAlive = setTimeout(() => {}, 5000);
      signal.addEventListener('abort', () => { clearTimeout(keepAlive); reject(signal.reason); });
    }),
  });
  await assert.rejects(slow.getConversationToken(AGENT), (err) => (
    err instanceof ElevenLabsError && /nie odpowiedziało na czas/.test(err.message) && !err.message.includes(KEY)
  ));
  await assert.rejects(client.getConversationToken('zły id'), TypeError);
  assert.throws(() => createElevenLabsClient({ apiKey: ' ' }), TypeError);
});

test('serwer podaje bibliotekę ElevenLabs i worklet libsamplerate z node_modules', async (t) => {
  const get = await startApp(t);
  for (const url of ['/vendor/elevenlabs/client.js', '/vendor/libsamplerate/libsamplerate.worklet.js']) {
    const res = await get(url);
    assert.equal(res.status, 200, url);
    assert.match(res.headers.get('content-type'), /javascript/, url);
  }
  const sdk = await (await get('/vendor/elevenlabs/client.js')).text();
  assert.match(sdk, /^var ElevenLabsClient = /, 'gotowy plik IIFE dla przeglądarki');
});
