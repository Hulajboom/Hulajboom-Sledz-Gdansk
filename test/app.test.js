import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createApp, DEFAULT_HOST, startServer } from '../server/index.js';
import { loadRoutes } from '../server/loadRoutes.js';

const LIMIT_BYTES = 32 * 1024;
let server;
let baseUrl;

before(async () => {
  const app = await createApp();
  await new Promise((resolve, reject) => {
    server = app.listen(0, '127.0.0.1', (err) => (err ? reject(err) : resolve()));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (!server) return;
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
});

function postJson(url, body) {
  return fetch(baseUrl + url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
}

/** Wysyła ścieżkę bez zmian; fetch sam usunąłby z niej „..”. */
function getRaw(rawPath) {
  const options = { host: '127.0.0.1', port: server.address().port, path: rawPath, agent: false };
  return new Promise((resolve, reject) => {
    const req = http.get(options, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}

async function assertApiError(res, status, code) {
  assert.equal(res.status, status);
  assert.match(res.headers.get('content-type'), /^application\/json/);
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ['error']);
  assert.deepEqual(Object.keys(body.error).sort(), ['code', 'message']);
  assert.equal(body.error.code, code);
  assert.ok(body.error.message);
  assert.doesNotMatch(JSON.stringify(body), /node_modules|\.js:\d+/);
}

test('GET /api/health zwraca ok i nie zdradza frameworka', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.deepEqual(await res.json(), { ok: true });
});

test('strona główna jest po polsku i ma nazwę aplikacji', async () => {
  const res = await fetch(`${baseUrl}/`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<html lang="pl">/);
  assert.match(html, /<title>Śledź Gdańsk<\/title>/);
  assert.match(html, /<h1>Śledź Gdańsk<\/h1>/);
});

test('nieznany adres API zwraca 404 w formacie JSON', async () => {
  await assertApiError(await fetch(`${baseUrl}/api/nie-ma`), 404, 'NOT_FOUND');
  await assertApiError(await fetch(`${baseUrl}/api`), 404, 'NOT_FOUND');
  await assertApiError(await postJson('/api/nie-ma', '{}'), 404, 'NOT_FOUND');
});

test('niepoprawny JSON zwraca 400', async () => {
  await assertApiError(await postJson('/api/nie-ma', '{"text":'), 400, 'INVALID_JSON');
});

test('treść o rozmiarze 32 KB przechodzi, a większa zwraca 413', async () => {
  const exact = JSON.stringify(['a'.repeat(LIMIT_BYTES - 4)]);
  assert.equal(Buffer.byteLength(exact), LIMIT_BYTES);
  await assertApiError(await postJson('/api/nie-ma', exact), 404, 'NOT_FOUND');
  await assertApiError(await postJson('/api/nie-ma', `${exact} `), 413, 'PAYLOAD_TOO_LARGE');
});

test('Leaflet i font są dostępne lokalnie', async () => {
  for (const file of ['leaflet.js', 'leaflet.css', 'images/marker-icon.png']) {
    const res = await fetch(`${baseUrl}/vendor/leaflet/${file}`);
    assert.equal(res.status, 200, file);
    await res.arrayBuffer();
  }

  const cssUrl = `${baseUrl}/vendor/font/wght.css`;
  const cssRes = await fetch(cssUrl);
  assert.equal(cssRes.status, 200);
  const css = await cssRes.text();
  for (const subset of ['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext']) {
    const file = `./files/noto-sans-${subset}-wght-normal.woff2`;
    assert.ok(css.includes(file), file);
    const res = await fetch(new URL(file, cssUrl));
    assert.equal(res.status, 200, file);
    assert.equal(res.headers.get('content-type'), 'font/woff2');
    await res.arrayBuffer();
  }
});

test('pliki spoza public/ i wybranych zasobów nie są dostępne', async () => {
  const paths = [
    '/.env', '/.env.example', '/.git/config', '/package.json', '/server/index.js',
    '/data/cache/.gitkeep', '/css/.gitkeep', '/node_modules/express/package.json',
    '/vendor/leaflet/package.json', '/vendor/leaflet/../package.json',
    '/vendor/font/package.json', '/vendor/font/files/../package.json',
    '/../package.json', '/%2e%2e/package.json', '/..%2fpackage.json', '/%2e%2e%2fpackage.json',
    '/..%5cpackage.json', '/..\\package.json', '/%252e%252e%252fpackage.json',
    '/..%2f.env', '/%2e%2e%5c.env', '/..%2f.env.example', '/%2e%2e%5c.env.example',
    '/vendor/leaflet/..%2fpackage.json', '/vendor/leaflet/%2e%2e%5cpackage.json',
    '/vendor/font/files/..%2fpackage.json', '/vendor/font/files/%2e%2e%5cpackage.json',
    '/%00', '/%E0%A4%A',
  ];
  for (const rawPath of paths) {
    const { status, body } = await getRaw(rawPath);
    assert.ok(status >= 400 && status < 500, `${rawPath}: ${status}`);
    assert.doesNotMatch(body, /"dependencies"|ELEVENLABS|\.js:\d+/, rawPath);
  }
});

test('loadRoutes wczytuje moduły według nazw i odrzuca niepoprawne', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'gdansk-routes-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const add = (name, code) => writeFile(path.join(dir, name), code);
  const route = (routePath) => `export default { path: '${routePath}', router: { handle() {} } };`;

  await add('package.json', '{"type":"module"}');
  await add('b.js', route('/api/b'));
  await add('a.js', route('/api/a'));
  assert.deepEqual((await loadRoutes(dir)).map((item) => item.path), ['/api/a', '/api/b']);

  await add('c.js', route('/api/a'));
  await assert.rejects(loadRoutes(dir), /c\.js: ścieżka \/api\/a jest już używana/);
  await rm(path.join(dir, 'c.js'));

  await add('d.js', route('/poza-api'));
  await assert.rejects(loadRoutes(dir), /d\.js: wymagany jest export default/);
  await rm(path.join(dir, 'd.js'));

  await add('e.js', 'export const router = {};');
  await assert.rejects(loadRoutes(dir), /e\.js: wymagany jest export default/);
});

test('startServer nasłuchuje domyślnie wyłącznie na 127.0.0.1 bez sieci, .env i pobierania danych', async (t) => {
  const logs = [];
  const errors = [];
  const started = await startServer({
    port: 0,
    autoRefresh: false,
    services: {},
    useEnv: false,
    startScheduler: false,
    log: (text) => logs.push(text),
    errorLog: (text) => errors.push(text),
  });
  t.after(() => new Promise((resolve) => {
    started.close(resolve);
    started.closeAllConnections();
  }));

  assert.equal(DEFAULT_HOST, '127.0.0.1');
  assert.equal(started.address().address, '127.0.0.1');
  assert.deepEqual(errors, []);
  assert.ok(logs.includes(`Śledź Gdańsk: http://127.0.0.1:${started.address().port}`));
  assert.ok(logs.includes('AUTO_REFRESH=off: serwer nie pobiera danych w tle.'));
});
