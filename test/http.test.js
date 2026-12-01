import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RobotsDisallowedError } from '../server/core/errors.js';
import { createHttp, createOfflineHttp, USER_AGENT } from '../server/core/http.js';
import { makeClock, makeFetch, redirect, status, text } from './helpers.js';

const HOST = 'https://a.example';
const ROBOTS = `${HOST}/robots.txt`;
const PAGE = `${HOST}/strona`;

function setup(pages, options = {}) {
  const time = makeClock();
  const network = makeFetch(pages, time.clock);
  const http = createHttp({ fetch: network.fetch, clock: time.clock, sleep: time.sleep, ...options });
  return { http, time, ...network };
}

const hasCode = (code) => (err) => {
  assert.equal(err.code, code);
  assert.doesNotMatch(err.message, /\?|sekret/);
  return true;
};

function assertGaps(calls, minimum) {
  for (let i = 1; i < calls.length; i += 1) {
    const gap = calls[i].at - calls[i - 1].at;
    assert.ok(gap >= minimum, `${calls[i - 1].url} → ${calls[i].url}: ${gap} ms`);
  }
}

test('najpierw pobiera robots.txt, raz na serwis, i wysyła tylko nasz User-Agent', async () => {
  const { http, urls, calls } = setup({ [PAGE]: text('ok') });
  await http.getText(PAGE, { headers: { 'user-agent': 'Przeglądarka', 'X-Klucz': 'abc' } });
  await http.getText(`${PAGE}#fragment`);
  assert.deepEqual(urls(), [ROBOTS, PAGE, PAGE]);
  for (const { headers } of calls) {
    assert.equal(headers['User-Agent'], USER_AGENT);
    assert.equal(new Headers(headers).get('user-agent'), USER_AGENT);
  }
  assert.equal(calls[1].headers['X-Klucz'], 'abc');
  assert.equal(USER_AGENT, 'HackathonCityGuide/0.1');
});

test('zakaz w robots.txt kończy się RobotsDisallowedError bez zapytania o stronę', async () => {
  const { http, urls } = setup({ [ROBOTS]: text('User-agent: *\nDisallow: /strona') });
  await assert.rejects(http.get(`${PAGE}?q=sekret`), (err) => (
    err instanceof RobotsDisallowedError && hasCode('ROBOTS_DISALLOWED')(err)
  ));
  assert.deepEqual(urls(), [ROBOTS]);
});

test('robots.txt z kodem 4xx niczego nie zabrania, a 429, 5xx i błąd sieci blokują pobieranie', async () => {
  for (const code of [401, 403, 404, 410]) {
    const { http } = setup({ [ROBOTS]: status(code), [PAGE]: text('ok') });
    assert.equal(await http.getText(PAGE), 'ok', String(code));
  }
  const failures = [status(429), status(500), status(503), () => { throw new TypeError('fetch failed'); }];
  for (const failure of failures) {
    const { http, urls } = setup({ [ROBOTS]: failure, [PAGE]: text('ok') });
    await assert.rejects(http.get(PAGE), hasCode('ROBOTS_UNAVAILABLE'));
    // Błąd jest zapamiętany, więc kolejne wywołania nie obciążają serwera.
    await assert.rejects(http.get(PAGE), hasCode('ROBOTS_UNAVAILABLE'));
    assert.deepEqual(urls(), [ROBOTS, ROBOTS, ROBOTS]);
  }
});

test('zapamiętany błąd robots.txt wygasa', async () => {
  const { http, time } = setup({ [ROBOTS]: [status(500), status(500), status(500), text('')], [PAGE]: text('ok') });
  await assert.rejects(http.get(PAGE), hasCode('ROBOTS_UNAVAILABLE'));
  time.advance(10 * 60_000 + 1);
  assert.equal(await http.getText(PAGE), 'ok');
});

test('równoległe zapytania: jeden robots.txt i najwyżej jedno zapytanie na sekundę na host', async () => {
  const pages = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`${HOST}/${n}`, text(String(n))]));
  const { http, calls } = setup(pages);
  const results = await Promise.all(Object.keys(pages).map((url) => http.getText(url)));
  assert.deepEqual(results, ['1', '2', '3', '4', '5']);
  assert.equal(calls.length, 6);
  assert.equal(calls[0].url, ROBOTS);
  assertGaps(calls, 1000);
});

test('limit jest wspólny dla http i https, a różne hosty na siebie nie czekają', async () => {
  const pages = { [PAGE]: text(''), 'http://a.example/x': text(''), 'https://b.example/x': text('') };
  const { http, calls } = setup(pages);
  await Promise.all(Object.keys(pages).map((url) => http.get(url)));
  assertGaps(calls.filter(({ url }) => url.includes('a.example')), 1000);
  const start = calls[0].at;
  assert.equal(calls.find(({ url }) => url === 'https://b.example/robots.txt').at, start);
});

test('prawdziwy zegar: kolejne starty dzieli co najmniej ustalony odstęp', async () => {
  const times = [];
  const http = createHttp({
    minIntervalMs: 40,
    fetch: async () => {
      times.push(performance.now());
      return new Response('');
    },
  });
  await Promise.all(['/1', '/2', '/3'].map((path) => http.get(HOST + path)));
  for (let i = 1; i < times.length; i += 1) assert.ok(times[i] - times[i - 1] >= 39.5, String(times[i] - times[i - 1]));
});

test('Crawl-delay wydłuża odstęp także po robots.txt, a zbyt długi kończy pobieranie', async () => {
  const { http, calls } = setup({
    [ROBOTS]: text('User-agent: *\nCrawl-delay: 4'), [PAGE]: text('1'), [`${HOST}/2`]: text('2'),
  });
  await Promise.all([http.get(PAGE), http.get(`${HOST}/2`)]);
  assert.equal(calls.length, 3);
  assertGaps(calls, 4000);

  const slow = setup({ [ROBOTS]: text('User-agent: *\nCrawl-delay: 3600'), [PAGE]: text('1') });
  await assert.rejects(slow.http.get(PAGE), hasCode('CRAWL_DELAY_TOO_LONG'));
  assert.deepEqual(slow.urls(), [ROBOTS]);

  const short = setup({ [ROBOTS]: text('User-agent: *\nCrawl-delay: 0.1'), [PAGE]: text('1') });
  await short.http.get(PAGE);
  assertGaps(short.calls, 1000);
});

test('każde przekierowanie sprawdza robots.txt i limit oraz nie przenosi nagłówków na inny host', async () => {
  const target = 'https://b.example/cel';
  const { http, calls, urls } = setup({
    [PAGE]: redirect('/dalej', 301), [`${HOST}/dalej`]: redirect(target), [target]: text('cel'),
  });
  const response = await http.get(PAGE, { headers: { 'X-Klucz': 'sekret' } });
  assert.equal(response.url, target);
  assert.equal(response.text, 'cel');
  assert.deepEqual(urls(), [ROBOTS, PAGE, `${HOST}/dalej`, 'https://b.example/robots.txt', target]);
  assertGaps(calls.filter(({ url }) => url.startsWith(HOST)), 1000);
  assertGaps(calls.filter(({ url }) => url.startsWith('https://b.example')), 1000);
  assert.equal(calls[2].headers['X-Klucz'], 'sekret');
  assert.equal(calls[4].headers['X-Klucz'], undefined);
});

test('zakaz na docelowym hoście lub pod docelową ścieżką zatrzymuje przekierowanie', async () => {
  const other = setup({
    [PAGE]: redirect('https://b.example/cel'),
    'https://b.example/robots.txt': text('User-agent: *\nDisallow: /'),
    'https://b.example/cel': text('cel'),
  });
  await assert.rejects(other.http.get(PAGE), hasCode('ROBOTS_DISALLOWED'));
  assert.ok(!other.urls().includes('https://b.example/cel'));

  const same = setup({ [ROBOTS]: text('User-agent: *\nDisallow: /tajne'), [PAGE]: redirect('/tajne') });
  await assert.rejects(same.http.get(PAGE), hasCode('ROBOTS_DISALLOWED'));
  assert.ok(!same.urls().includes(`${HOST}/tajne`));
});

test('odrzuca złe przekierowania: inny protokół, sieć lokalna, dane logowania, brak adresu', async () => {
  for (const location of [
    'file:///etc/passwd', 'ftp://b.example/', 'javascript:alert(1)', 'http://localhost/x', 'http://127.0.0.1:3000/',
    'http://2130706433/', 'http://10.0.0.1/', 'http://169.254.169.254/latest', 'http://192.168.1.1/',
    'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[fd00::1]/', 'http://router.local/', 'http://localhost./',
    'https://jan:haslo@b.example/', 'http://',
  ]) {
    const { http, urls } = setup({ [PAGE]: redirect(location) });
    await assert.rejects(http.get(PAGE), hasCode('BAD_REDIRECT'), location);
    assert.deepEqual(urls(), [ROBOTS, PAGE], location);
  }
  const { http } = setup({ [PAGE]: status(302) });
  await assert.rejects(http.get(PAGE), hasCode('BAD_REDIRECT'));
});

test('ogranicza liczbę przekierowań także dla robots.txt', async () => {
  const loop = setup({ [PAGE]: redirect('/strona') });
  await assert.rejects(loop.http.get(PAGE), hasCode('TOO_MANY_REDIRECTS'));
  assert.equal(loop.urls().filter((url) => url === PAGE).length, 6);

  const robots = setup({ [ROBOTS]: redirect('/robots.txt') });
  await assert.rejects(robots.http.get(PAGE), hasCode('ROBOTS_UNAVAILABLE'));

  const moved = setup({
    [ROBOTS]: redirect('https://www.a.example/robots.txt'),
    'https://www.a.example/robots.txt': text('User-agent: *\nDisallow: /strona'),
  });
  await assert.rejects(moved.http.get(PAGE), hasCode('ROBOTS_DISALLOWED'));
});

test('ponawia najwyżej 2 razy przy 429, 5xx i błędach sieci, w granicach limitu', async () => {
  const networkError = () => { throw new TypeError('fetch failed'); };
  const good = setup({ [PAGE]: [status(503), networkError, text('ok')] });
  assert.equal(await good.http.getText(PAGE), 'ok');
  assertGaps(good.calls, 1000);

  for (const [failure, code] of [[status(500), 'HTTP_STATUS'], [networkError, 'NETWORK'], [status(429), 'HTTP_STATUS']]) {
    const { http, urls } = setup({ [PAGE]: failure });
    await assert.rejects(http.get(`${PAGE}`), hasCode(code));
    assert.deepEqual(urls(), [ROBOTS, PAGE, PAGE, PAGE]);
  }
});

test('limit ponowień jest wspólny dla całego łańcucha przekierowań', async () => {
  const { http, urls } = setup({ [PAGE]: [status(500), redirect('/dalej')], [`${HOST}/dalej`]: status(500) });
  await assert.rejects(http.get(PAGE), hasCode('HTTP_STATUS'));
  assert.deepEqual(urls(), [ROBOTS, PAGE, PAGE, `${HOST}/dalej`, `${HOST}/dalej`]);
});

test('nie ponawia po 401, 403 i innych błędach 4xx', async () => {
  for (const code of [400, 401, 403, 404]) {
    const { http, urls } = setup({ [`${PAGE}?q=sekret`]: status(code) });
    await assert.rejects(http.get(`${PAGE}?q=sekret`), (err) => (
      hasCode('HTTP_STATUS')(err) && err.upstreamStatus === code && err.status === undefined
    ));
    assert.equal(urls().length, 2, String(code));
  }
});

test('czeka tyle, ile podaje Retry-After w sekundach lub jako data', async () => {
  const seconds = setup({ [PAGE]: [status(429, { 'retry-after': '20' }), text('ok')] });
  assert.equal(await seconds.http.getText(PAGE), 'ok');
  assert.ok(seconds.calls[2].at - seconds.calls[1].at >= 20_000);

  const time = makeClock();
  const date = new Date(time.clock() + 31_000).toUTCString();
  const network = makeFetch({ [PAGE]: [status(503, { 'retry-after': date }), text('ok')] }, time.clock);
  const http = createHttp({ ...network, clock: time.clock, sleep: time.sleep });
  assert.equal(await http.getText(PAGE), 'ok');
  assert.ok(network.calls[2].at >= Date.parse(date));
});

test('zbyt długi Retry-After: nie pyta za wcześnie, a przerwa dotyczy całego hosta', async () => {
  const { http, time, urls } = setup({
    [PAGE]: [status(429, { 'retry-after': '3600' }), text('ok')], [`${HOST}/inna`]: text('inna'),
  });
  await assert.rejects(http.get(PAGE), hasCode('HOST_PAUSED'));
  await assert.rejects(http.get(`${HOST}/inna`), hasCode('HOST_PAUSED'));
  assert.deepEqual(urls(), [ROBOTS, PAGE]);

  time.advance(3600_000);
  assert.equal(await http.getText(`${HOST}/inna`), 'inna');
});

test('Retry-After z ostatniej nieudanej próby nadal obowiązuje, a niepoprawny jest pomijany', async () => {
  const { http, calls } = setup({
    [PAGE]: status(503, { 'retry-after': '30' }), [`${HOST}/inna`]: text('inna'),
  });
  await assert.rejects(http.get(PAGE), hasCode('HTTP_STATUS'));
  await http.get(`${HOST}/inna`);
  assert.ok(calls.at(-1).at - calls.at(-2).at >= 30_000);

  for (const value of ['-5', 'jutro', '1.5']) {
    const invalid = setup({ [PAGE]: [status(503, { 'retry-after': value }), text('ok')] });
    assert.equal(await invalid.http.getText(PAGE), 'ok', value);
  }
});

test('limit czasu obejmuje też treść odpowiedzi', async () => {
  const hanging = () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array([65])); },
  }));
  const never = () => new Promise(() => {});
  for (const page of [hanging, never]) {
    const { http, urls } = setup({ [`${PAGE}?q=sekret`]: page }, { timeoutMs: 20 });
    await assert.rejects(http.get(`${PAGE}?q=sekret`), hasCode('TIMEOUT'));
    assert.equal(urls().length, 4);
  }
});

test('odrzuca zbyt duże odpowiedzi z Content-Length i bez niego, bez ponawiania', async () => {
  const chunked = () => new Response(new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(1000)); },
  }));
  for (const page of [chunked, text('x', { 'content-length': '999999' })]) {
    const { http, urls } = setup({ [PAGE]: page });
    await assert.rejects(http.get(PAGE, { maxBytes: 5000 }), hasCode('TOO_LARGE'));
    assert.deepEqual(urls(), [ROBOTS, PAGE]);
  }
  const exact = setup({ [PAGE]: text('12345') });
  assert.equal(await exact.http.getText(PAGE, { maxBytes: 5 }), '12345');
});

test('za duży robots.txt jest czytany do limitu, bez ostatniej uciętej reguły', async () => {
  const head = 'User-agent: *\nDisallow: /strona\n';
  const padding = '#'.repeat(512 * 1024 - head.length - 'Allow: /str'.length - 1);
  const { http } = setup({ [ROBOTS]: text(`${head}${padding}\nAllow: /strona-inna-bardzo-dluga`), [PAGE]: text('ok') });
  await assert.rejects(http.get(PAGE), hasCode('ROBOTS_DISALLOWED'));
});

test('dekoduje treść według charset', async () => {
  const latin2 = Buffer.from([0x47, 0x64, 0x61, 0xf1, 0x73, 0x6b]);
  for (const [body, type] of [
    [latin2, 'text/html; charset=iso-8859-2'], [latin2, 'text/html; Charset="windows-1250"'],
    [Buffer.from('Gdańsk'), 'text/html'], [Buffer.from('Gdańsk'), 'text/html; charset=nieznany'],
    [Buffer.from('Gdańsk'), undefined],
  ]) {
    const { http } = setup({ [PAGE]: () => new Response(body, { headers: type ? { 'content-type': type } : {} }) });
    const response = await http.get(PAGE);
    assert.equal(response.text, 'Gdańsk', type);
    assert.deepEqual(response.body, Buffer.from(body));
  }
});

test('getJson zwraca dane albo INVALID_JSON bez treści i parametrów w komunikacie', async () => {
  const { http, calls } = setup({
    [PAGE]: text('\uFEFF{"a":1}'), [`${HOST}/zly?q=sekret`]: text('<html>sekret'),
  });
  assert.deepEqual(await http.getJson(PAGE), { a: 1 });
  assert.equal(calls[1].headers.Accept, 'application/json');
  await assert.rejects(http.getJson(`${HOST}/zly?q=sekret`), hasCode('INVALID_JSON'));
});

test('cache działa do końca TTL i można go wyłączyć; błędów i odpowiedzi z nagłówkami nie zapisuje', async () => {
  const { http, time, urls } = setup({ [PAGE]: text('ok'), [`${HOST}/blad`]: [status(404), text('już jest')] });
  const count = () => urls().filter((url) => url === PAGE).length;
  await http.get(PAGE, { ttlMs: 5000 });
  assert.equal((await http.get(PAGE)).text, 'ok');
  assert.equal(count(), 1);
  time.advance(5001);
  await http.get(PAGE, { ttlMs: 0 });
  await http.get(PAGE, { ttlMs: 0 });
  assert.equal(count(), 3);
  await http.get(PAGE, { headers: { 'X-Klucz': '1' } });
  await http.get(PAGE, { headers: { 'X-Klucz': '2' } });
  assert.equal(count(), 5);

  await assert.rejects(http.get(`${HOST}/blad`), hasCode('HTTP_STATUS'));
  assert.equal(await http.getText(`${HOST}/blad`), 'już jest');
});

test('przyjmuje tylko pełne adresy http i https bez danych logowania', async () => {
  const { http, calls } = setup({});
  for (const url of ['', '/sciezka', 'file:///etc/passwd', 'ftp://a.example/', 'https://jan:haslo@a.example/']) {
    await assert.rejects(http.get(url), hasCode('INVALID_URL'), url);
  }
  assert.equal(calls.length, 0);
});

test('klient bez sieci odrzuca każde zapytanie', async () => {
  const http = createOfflineHttp();
  for (const method of ['get', 'getText', 'getJson']) {
    await assert.rejects(http[method](PAGE), hasCode('NETWORK'));
  }
});

test('minIntervalMs wydłuża odstęp dla robots.txt, ponowień i przekierowań w obrębie hosta', async () => {
  const other = 'https://b.example/cel';
  const { http, calls } = setup({
    [PAGE]: [status(503), redirect('/dalej')], [`${HOST}/dalej`]: redirect(other), [other]: text('ok'),
    [`${HOST}/inna`]: text('inna'),
  });
  assert.equal(await http.getText(PAGE, { minIntervalMs: 3000 }), 'ok');
  const own = calls.filter(({ url }) => url.startsWith(HOST));
  assert.deepEqual(own.map(({ url }) => url), [ROBOTS, PAGE, PAGE, `${HOST}/dalej`]);
  assertGaps(own, 3000);
  // Inny host ma zwykły odstęp: jego robots.txt i strona idą co sekundę.
  const foreign = calls.filter(({ url }) => url.startsWith('https://b.example'));
  assert.equal(foreign[1].at - foreign[0].at, 1000);

  // Kolejne zapytanie bez opcji znów czeka tylko zwykły odstęp.
  await http.get(`${HOST}/inna`);
  assert.ok(calls.at(-1).at - own.at(-1).at < 3000);
});

test('minIntervalMs nie skraca odstępu ani Crawl-delay', async () => {
  const { http, calls } = setup({ [PAGE]: text('1'), [`${HOST}/2`]: text('2') });
  await http.get(PAGE, { minIntervalMs: 10 });
  await http.get(`${HOST}/2`, { minIntervalMs: 0 });
  assertGaps(calls, 1000);

  const slow = setup({ [ROBOTS]: text('User-agent: *\nCrawl-delay: 5'), [PAGE]: text('1') });
  await slow.http.get(PAGE, { minIntervalMs: 2000 });
  assertGaps(slow.calls, 5000);
});

test('maxRetries może tylko zmniejszyć liczbę ponowień, także dla robots.txt', async () => {
  for (const [maxRetries, attempts] of [[0, 1], [1, 2], [2, 3], [5, 3]]) {
    const { http, urls } = setup({ [PAGE]: status(500) });
    await assert.rejects(http.get(PAGE, { maxRetries }), hasCode('HTTP_STATUS'));
    assert.equal(urls().filter((url) => url === PAGE).length, attempts, String(maxRetries));
  }
  const robots = setup({ [ROBOTS]: status(503), [PAGE]: text('ok') });
  await assert.rejects(robots.http.get(PAGE, { maxRetries: 1 }), hasCode('ROBOTS_UNAVAILABLE'));
  assert.deepEqual(robots.urls(), [ROBOTS, ROBOTS]);
});

test('retryRateLimited: false kończy od razu po 429 lub Retry-After, a przerwa dla hosta zostaje', async () => {
  const limited = setup({ [PAGE]: [status(429), text('ok')] });
  await assert.rejects(limited.http.get(PAGE, { retryRateLimited: false }), (err) => (
    hasCode('HTTP_STATUS')(err) && err.upstreamStatus === 429 && err.retryAfterMs === null
  ));
  assert.deepEqual(limited.urls(), [ROBOTS, PAGE]);

  const { http, calls, urls } = setup({
    [PAGE]: [status(503, { 'retry-after': '30' }), text('ok')], [`${HOST}/inna`]: text('inna'),
  });
  await assert.rejects(http.get(PAGE, { retryRateLimited: false }), (err) => (
    err.upstreamStatus === 503 && err.retryAfterMs === 30_000
  ));
  assert.deepEqual(urls(), [ROBOTS, PAGE]);
  await http.get(`${HOST}/inna`);
  assert.ok(calls.at(-1).at - calls.at(-2).at >= 30_000);

  // Zwykły 5xx bez Retry-After nadal jest ponawiany.
  const plain = setup({ [PAGE]: [status(500), text('ok')] });
  assert.equal(await plain.http.getText(PAGE, { retryRateLimited: false }), 'ok');
});

test('onAttempt zgłasza każde wysłane zapytanie, ale nie odpowiedź z cache', async () => {
  const networkError = () => { throw new TypeError('fetch failed'); };
  const { http } = setup({ [`${PAGE}?q=sekret`]: [status(502), networkError, text('ok')] });
  const attempts = [];
  const onAttempt = (attempt) => attempts.push(attempt);
  await http.get(`${PAGE}?q=sekret`, { onAttempt, ttlMs: 60_000 });
  assert.deepEqual(attempts, [
    { address: 'a.example/robots.txt', status: 404, error: null },
    { address: 'a.example/strona', status: 502, error: null },
    { address: 'a.example/strona', status: null, error: 'NETWORK' },
    { address: 'a.example/strona', status: 200, error: null },
  ]);
  await http.get(`${PAGE}?q=sekret`, { onAttempt });
  assert.equal(attempts.length, 4);
});

test('wyjątek z onAttempt kończy wywołanie bez kolejnych prób', async () => {
  const { http, urls } = setup({ [PAGE]: [status(500), text('ok')] });
  const stop = new Error('stop');
  const onAttempt = ({ status: code }) => { if (code >= 500) throw stop; };
  await assert.rejects(http.get(PAGE, { onAttempt }), stop);
  assert.deepEqual(urls(), [ROBOTS, PAGE]);
});

test('błędne ustawienia wywołania są błędem programu, bez zapytań', async () => {
  const { http, calls } = setup({ [PAGE]: text('ok') });
  for (const options of [
    { minIntervalMs: -1 }, { minIntervalMs: Number.NaN }, { maxRetries: 1.5 }, { maxRetries: -1 },
    { onAttempt: 'tak' },
  ]) {
    await assert.rejects(http.get(PAGE, options), TypeError, JSON.stringify(options));
  }
  assert.equal(calls.length, 0);
});

test('cacheIf: odrzucona strona z kodem 200 nie trafia do cache, przyjęta trafia', async () => {
  const { http, urls } = setup({ [PAGE]: [text('błąd krytyczny'), text('dobra strona'), text('nowsza')] });
  const isGood = ({ text: body }) => body.startsWith('dobra');
  const count = () => urls().filter((url) => url === PAGE).length;

  assert.equal((await http.get(PAGE, { ttlMs: 60_000, cacheIf: isGood })).text, 'błąd krytyczny');
  assert.equal((await http.get(PAGE, { ttlMs: 60_000, cacheIf: isGood })).text, 'dobra strona');
  assert.equal(count(), 2, 'odrzucona strona nie wróciła z cache');
  assert.equal((await http.get(PAGE, { ttlMs: 60_000, cacheIf: isGood })).text, 'dobra strona');
  assert.equal(count(), 2, 'przyjęta strona jest w cache');

  const throwing = setup({ [PAGE]: text('x') });
  const thrower = () => { throw new Error('zły układ'); };
  assert.equal((await throwing.http.get(PAGE, { ttlMs: 60_000, cacheIf: thrower })).text, 'x');
  await throwing.http.get(PAGE, { ttlMs: 60_000 });
  assert.equal(throwing.urls().filter((url) => url === PAGE).length, 2, 'wyjątek liczy się jak odrzucenie');
  await assert.rejects(throwing.http.get(PAGE, { cacheIf: 'tak' }), TypeError);
});
