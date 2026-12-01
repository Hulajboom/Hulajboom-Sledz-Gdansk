import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../server/index.js';

const now = new Date('2026-12-01T10:00:00Z');

async function startApp(t, services = {}) {
  const app = await createApp({ now: () => now, ...services });
  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, '127.0.0.1', (err) => (err ? reject(err) : resolve(instance)));
  });
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const send = (body, headers = { 'content-type': 'application/json' }) => (
    fetch(`http://127.0.0.1:${server.address().port}/api/parse`, { method: 'POST', headers, body })
  );
  return { send, post: (body) => send(JSON.stringify(body)) };
}

async function assertError(res, status, code) {
  assert.equal(res.status, status);
  assert.match(res.headers.get('content-type'), /^application\/json/);
  const { error } = await res.json();
  assert.deepEqual(Object.keys(error).sort(), ['code', 'message']);
  assert.equal(error.code, code);
  return error.message;
}

test('POST /api/parse zwraca wynik w formacie z kontraktu', async (t) => {
  const { post } = await startApp(t);
  const res = await post({ text: 'Mieszkam na Zaspie, mam wolne od 12 do 20, do 50 zł, lubię muzykę i Pokazy Dronów' });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^application\/json/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), {
    params: {
      date: '2026-12-01', dateTo: null, from: '12:00', to: '20:00',
      start: { label: 'Zaspa', lat: 54.3919941, lon: 18.5974085 }, budget: 50, interests: ['muzyka'],
      speedKmh: 4.5, maxWalkMin: null, maxKm: null, stepFree: false, indoorOnly: false,
    },
    understood: [
      { field: 'start', text: 'na Zaspie' }, { field: 'from', text: 'od 12 do 20' },
      { field: 'budget', text: 'do 50 zł' }, { field: 'interests', text: 'muzykę' },
    ],
    notUnderstood: ['Pokazy Dronów'],
    missing: [],
  });
});

test('trasa korzysta z dzielnic, zegara i języka przy każdym żądaniu', async (t) => {
  let current = now;
  const districts = [{ id: 'nowa', name: 'Nowa', aliases: [], kind: 'colloquial', lat: 54.3, lon: 18.6, sourceUrl: null }];
  const { post } = await startApp(t, { districts, now: () => current });
  const parse = async (body) => (await post(body)).json();

  assert.deepEqual((await parse({ text: 'Nowa' })).params.start, { label: 'Nowa', lat: 54.3, lon: 18.6 });
  assert.equal((await parse({ text: 'jutro' })).params.date, '2026-12-02');
  current = new Date('2026-12-31T23:30:00Z');
  assert.equal((await parse({ text: 'jutro' })).params.date, '2027-01-02');

  assert.deepEqual((await parse({ text: 'no jazz' })).params.interests, ['muzyka']);
  assert.deepEqual((await parse({ text: 'no jazz', lang: 'en' })).params.interests, []);
  assert.equal((await parse({ text: 'завтра', lang: 'uk' })).params.date, '2027-01-02');

  current = now;
  const duration = await parse({ text: 'na 3 godziny', selectedDate: '2026-12-02' });
  assert.deepEqual([duration.params.date, duration.params.from, duration.params.to], ['2026-12-02', '11:00', '14:00']);
  assert.deepEqual(duration.understood, [{ field: 'from', text: 'na 3 godziny' }]);
  const textDateWins = await parse({ text: 'jutro na 3 godziny', selectedDate: '2026-12-03' });
  assert.deepEqual([textDateWins.params.date, textDateWins.params.from, textDateWins.params.to], ['2026-12-02', '11:00', '14:00']);
});

test('pusty tekst i tekst o maksymalnej długości są poprawne', async (t) => {
  const { post } = await startApp(t);
  for (const text of ['', '   ', 'a'.repeat(500), 'od 1 do '.repeat(62)]) {
    const res = await post({ text, extra: true });
    assert.equal(res.status, 200, JSON.stringify(text.slice(0, 20)));
    assert.equal(res.headers.get('cache-control'), 'no-store');
  }
  const { params, understood, notUnderstood, missing } = await (await post({ text: '' })).json();
  assert.deepEqual([params.date, params.from, params.to], ['2026-12-01', '09:00', '21:00']);
  assert.deepEqual([understood, notUnderstood], [[], []]);
  assert.deepEqual(missing, ['start', 'time', 'budget', 'interests']);
});

test('niepoprawne dane dają 400 bez cytowania tekstu', async (t) => {
  const { post, send } = await startApp(t);
  const invalid = [
    {}, [], { text: null }, { text: 12 }, { text: ['jutro'] }, { text: { a: 1 } }, { lang: 'pl' },
    { text: 'a'.repeat(501) }, { text: 'jutro', lang: 'de' }, { text: 'jutro', lang: 'PL' }, { text: 'jutro', lang: '' },
    { text: 'jutro', selectedDate: null }, { text: 'jutro', selectedDate: '2026-02-31' },
    { text: 'jutro', selectedDate: '2026-11-30' },
    { text: 'jutro', lang: null }, { text: 'jutro', lang: ['pl'] }, { text: 'jutro', lang: 'toString' },
  ];
  for (const body of invalid) {
    const res = await post(body);
    assert.equal(res.headers.get('cache-control'), 'no-store', JSON.stringify(body).slice(0, 60));
    const message = await assertError(res, 400, 'INVALID_PARAM');
    assert.doesNotMatch(message, /jutro|aaaa/);
  }
  await assertError(await send('tajne', { 'content-type': 'text/plain' }), 400, 'INVALID_PARAM');
  await assertError(await send(undefined, {}), 400, 'INVALID_PARAM');
  assert.doesNotMatch(await assertError(await send('{tajne'), 400, 'INVALID_JSON'), /tajne/);
  await assertError(await post({ text: 'a'.repeat(40_000) }), 413, 'PAYLOAD_TOO_LARGE');
});

test('trasa nie zapisuje tekstu użytkownika w logach', async (t) => {
  const messages = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
    t.mock.method(console, method, (...args) => messages.push(args));
  }
  const { post } = await startApp(t);
  await post({ text: 'tajny tekst' });
  await post({ text: 'tajny tekst', lang: 'xx' });
  assert.deepEqual(messages, []);
});
