import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { createActivityGeocoder } from '../server/core/geocode.js';
import { createOfflineHttp } from '../server/core/http.js';
import { acquireLock } from '../server/core/lock.js';
import { discoverSources, runPipeline } from '../server/core/pipeline.js';
import { createStore } from '../server/core/store.js';
import { createScheduler } from '../server/scheduler.js';
import { createDataScheduler } from '../server/services.js';
import { makeClock, makeLogger, makeTempDir, silentLogger } from './helpers.js';

const now = new Date('2026-12-01T10:00:00Z');
const http = createOfflineHttp();
const noGeocoding = { locate: async (activities) => ({ activities, lookups: 0, error: null }) };

const raw = (id, fields = {}) => ({
  title: `Wydarzenie ${id}`, dateStart: '2026-12-05', source: { url: `https://x.example/${id}` }, ...fields,
});
const adapter = (id, fetch) => ({
  id, name: `Źródło ${id}`, homepage: 'https://x.example/', parse: (payload) => payload,
  fetch: typeof fetch === 'function' ? fetch : async () => fetch,
});
const sourcesOf = (...adapters) => ({ adapters, errors: [] });

function run(options) {
  return runPipeline({ http, geocoder: noGeocoding, now: () => now, logger: silentLogger, ...options });
}

const titles = (store) => store.getActivities(now).map(({ title }) => title).sort();

test('discoverSources: sortuje po id i pomija niepoprawne pliki bez zatrzymywania pozostałych', async (t) => {
  const dir = await makeTempDir(t);
  const add = (name, code) => writeFile(path.join(dir, name), code);
  const code = (id, extra = 'fetch() {}, parse() {}') => (
    `export default { id: '${id}', name: 'N', homepage: 'https://x.example/', ${extra} };`
  );
  await add('package.json', '{"type":"module"}');
  await add('1.js', code('z-zrodlo'));
  await add('2.js', code('a'));
  await add('3.js', code('a'));
  await add('4.js', code('Złe Id'));
  await add('5.js', code('b', 'fetch() {}'));
  await add('6.js', 'throw new Error("awaria importu");');
  await add('7.js', 'const x = ;');
  await add('8.js', 'export const inne = 1;');
  await add('9.js', 'throw null;');
  await add('notatki.txt', 'x');
  await mkdir(path.join(dir, 'katalog'));

  const { adapters, errors } = await discoverSources(dir);
  assert.deepEqual(adapters.map(({ id }) => id), ['a', 'z-zrodlo']);
  assert.deepEqual(errors.map(({ file }) => file), ['3.js', '4.js', '5.js', '6.js', '7.js', '8.js', '9.js']);
  assert.match(errors[0].message, /„a” jest już używane/);
  assert.match(errors[2].message, /parse\(\)/);
  assert.match(errors[3].message, /awaria importu/);
});

test('discoverSources: adapter z enabled: false jest odłożony z powodem i nie trafia do pobierania', async (t) => {
  const dir = await makeTempDir(t);
  const add = (name, code) => writeFile(path.join(dir, name), code);
  await add('package.json', '{"type":"module"}');
  await add('a.js', "export default { id: 'a', name: 'A', homepage: 'https://a.example/', fetch() {}, parse() {} };");
  await add('b.js', "export default { id: 'b', name: 'B', homepage: 'https://b.example/', enabled: false, disabledReason: 'czeka na zgodę', fetch() { throw new Error('nie wolno wołać'); }, parse() {} };");
  await add('c.js', "export default { id: 'c', name: 'C', homepage: 'https://c.example/', enabled: 'nie', fetch() {}, parse() {} };");
  await add('d.js', "export default { id: 'b', name: 'B2', homepage: 'https://b.example/', fetch() {}, parse() {} };");

  const sources = await discoverSources(dir);
  assert.deepEqual(sources.adapters.map(({ id }) => id), ['a']);
  assert.deepEqual(sources.disabled, [{ id: 'b', name: 'B', homepage: 'https://b.example/', reason: 'czeka na zgodę' }]);
  assert.deepEqual(sources.errors.map(({ file }) => file), ['c.js', 'd.js'], 'zły typ enabled i powtórzone id wyłączonego');

  // Ani pełne pobieranie, ani prośba o samo wyłączone źródło nie wywołują jego fetch().
  const store = createStore();
  const all = await run({ store, sources });
  assert.deepEqual(all.results.map(({ source }) => source.id), ['a']);
  const onlyOff = await run({ store, sources, only: 'b' });
  assert.equal(onlyOff.status, 'no-adapters');
});

test('odświeżanie w tle pilnuje tylko włączonych źródeł', () => {
  let staleIds = null;
  const store = { isStale: (ids) => { staleIds = ids; return false; }, reloadIfChanged: async () => {} };
  const sources = { adapters: [{ id: 'a' }], disabled: [{ id: 'b' }], errors: [] };
  const scheduler = createDataScheduler({ store, sources, run: async () => ({ status: 'done' }) });
  scheduler.start({ autoRefresh: true });
  scheduler.stop();
  assert.deepEqual(staleIds, ['a']);
});

test('pobiera, normalizuje i liczy odrzucone rekordy z powodami', async () => {
  const store = createStore();
  const broken = { source: { url: 'https://x.example/x' }, get title() { throw new Error('zły rekord'); } };
  const records = [raw(1), raw(2), raw(1), raw(3, { title: '' }), raw(4, { source: { url: 'https://x.example/' } }), null, broken];
  const { status, results: [result], statuses } = await run({ store, sources: sourcesOf(adapter('a', records)) });
  assert.equal(status, 'done');
  assert.deepEqual(
    [result.fetched, result.activities.length, result.rejected],
    [7, 2, 5],
  );
  assert.deepEqual(result.reasons, { DUPLICATE_ID: 1, NO_TITLE: 1, HOMEPAGE_URL: 1, INVALID_RECORD: 2 });
  assert.deepEqual([statuses[0].ok, statuses[0].count, statuses[0].rejected], [true, 2, 5]);
});

test('błąd, zły wynik i zawieszenie jednego źródła nie wpływają na inne', async () => {
  const store = createStore();
  let late;
  const logger = makeLogger();
  const { statuses } = await run({
    store,
    logger,
    sourceTimeoutMs: 30,
    http: { ...http, getText: async () => 'za późno' },
    sources: sourcesOf(
      adapter('blad', () => { throw new Error('awaria'); }),
      adapter('dobre', [raw(1)]),
      adapter('odrzucone', [raw(2, { title: null })]),
      adapter('tekst', 'nie tablica'),
      adapter('wartosc', () => Promise.reject(null)),
      adapter('wisi', async (ctx) => {
        await new Promise((resolve) => { setTimeout(resolve, 60); });
        late = ctx.http.getText('https://x.example/').then(() => 'wysłano', (err) => err.code);
        return [raw(9)];
      }),
    ),
  });
  assert.deepEqual(statuses.map(({ id, ok }) => [id, ok]), [
    ['blad', false], ['dobre', true], ['odrzucone', false], ['tekst', false], ['wartosc', false], ['wisi', false],
  ]);
  assert.deepEqual(titles(store), ['Wydarzenie 1']);
  assert.match(statuses[5].lastError, /zbyt długo/);
  assert.ok(logger.messages.some((message) => /blad: awaria/.test(message)));

  await new Promise((resolve) => { setTimeout(resolve, 60); });
  assert.equal(await late, 'SOURCE_TIMEOUT', 'po limicie czasu adapter nie może już pytać');
  assert.deepEqual(titles(store), ['Wydarzenie 1']);
});

test('adapter dostaje tylko http i kopię czasu', async () => {
  let keys;
  await run({
    store: createStore(),
    sources: sourcesOf(
      adapter('a', async (ctx) => { keys = Object.keys(ctx).sort(); ctx.now.setFullYear(2000); return [raw(1)]; }),
      adapter('b', async (ctx) => { assert.equal(ctx.now.getTime(), now.getTime()); return [raw(2)]; }),
    ),
  });
  assert.deepEqual(keys, ['http', 'now']);
  assert.equal(now.getUTCFullYear(), 2026);
});

test('--source odświeża tylko jedno źródło, a pusty wynik zachowuje dane', async () => {
  const store = createStore();
  const first = sourcesOf(adapter('a', [raw('a1')]), adapter('b', [raw('b1')]));
  await run({ store, sources: first });
  const second = sourcesOf(adapter('a', [raw('a2')]), adapter('b', () => { throw new Error('nie powinno się uruchomić'); }));
  const { results } = await run({ store, sources: second, only: 'a' });
  assert.deepEqual(results.map(({ source }) => source.id), ['a']);
  assert.deepEqual(titles(store), ['Wydarzenie a2', 'Wydarzenie b1']);

  const { statuses } = await run({ store, sources: sourcesOf(adapter('a', []), adapter('b', [])), only: 'a' });
  assert.equal(statuses[0].ok, false);
  assert.deepEqual(titles(store), ['Wydarzenie a2', 'Wydarzenie b1']);
});

test('usuwa dane skasowanego adaptera, ale nie adaptera, który się nie wczytał', async () => {
  const store = createStore();
  const a = adapter('a', [raw('a1')]);
  await run({ store, sources: sourcesOf(a, adapter('b', [raw('b1')])) });
  await run({ store, sources: { adapters: [a], errors: [{ file: 'b.js', message: 'C:\\x: błąd składni' }] } });
  assert.deepEqual(titles(store), ['Wydarzenie a1', 'Wydarzenie b1']);
  const { lastError } = store.getStatus().sources.find(({ id }) => id === 'b');
  assert.equal(lastError, 'Moduł tego źródła nie działa poprawnie.');

  await run({ store, sources: sourcesOf(a) });
  assert.deepEqual(titles(store), ['Wydarzenie a1']);
});

test('błąd geokodera nie traci pobranych danych', async () => {
  const store = createStore();
  const geocoder = { locate: async () => { throw new Error('awaria geokodera'); } };
  const { geocoding, statuses } = await run({ store, geocoder, sources: sourcesOf(adapter('a', [raw(1)])) });
  assert.match(geocoding.error.message, /awaria/);
  assert.equal(statuses[0].ok, true);
  assert.deepEqual(titles(store), ['Wydarzenie 1']);
});

test('współrzędne z geokodera trafiają do zapisanych rekordów', async () => {
  const store = createStore();
  const geocoder = {
    async locate(activities, context) {
      assert.equal(context.now, now);
      return { activities: activities.map((item) => ({ ...item, lat: 54.35, lon: 18.65 })), lookups: 1, error: null };
    },
  };
  await run({ store, geocoder, sources: sourcesOf(adapter('a', [raw(1)]), adapter('b', () => { throw new Error('x'); })) });
  assert.deepEqual(store.getActivities(now).map(({ lat, lon }) => [lat, lon]), [[54.35, 18.65]]);
});

async function setupFiles(t) {
  const dir = path.join(await makeTempDir(t), 'cache');
  const file = path.join(dir, 'activities.json');
  return { dir, file, lockFile: path.join(dir, 'activities.lock.tmp'), store: createStore({ file, logger: silentLogger }) };
}

test('dry-run i brak adapterów niczego nie zapisują, nie geokodują i nie zakładają blokady', async (t) => {
  const { dir, lockFile, store } = await setupFiles(t);
  const geocoder = { locate: async () => assert.fail('dry-run nie może geokodować') };
  const sources = sourcesOf(adapter('a', [raw(1)]));
  const result = await run({ store, geocoder, lockFile, sources, dryRun: true });
  assert.equal(result.status, 'done');
  assert.equal(result.results[0].activities.length, 1);
  assert.deepEqual([result.statuses, result.geocoding], [[], null]);
  assert.deepEqual(store.getStatus().sources, []);

  for (const empty of [{ sources: sourcesOf() }, { sources, only: 'brak' }]) {
    assert.equal((await run({ store, geocoder, lockFile, ...empty })).status, 'no-adapters');
  }
  await assert.rejects(readdir(dir), { code: 'ENOENT' });
});

test('zajęta blokada daje busy bez pobierania, a po przebiegu blokada jest zwolniona', async (t) => {
  const { dir, lockFile, store } = await setupFiles(t);
  let fetched = 0;
  const sources = sourcesOf(adapter('a', async () => { fetched += 1; return [raw(1)]; }));
  const lock = await acquireLock(lockFile);
  assert.equal((await run({ store, lockFile, sources })).status, 'busy');
  assert.equal(fetched, 0);
  await lock.release();
  assert.equal((await run({ store, lockFile, sources })).status, 'done');
  assert.deepEqual(await readdir(dir), ['activities.json']);
});

test('serwer i CLI nie nadpisują sobie danych', async (t) => {
  const { file, lockFile, store: server } = await setupFiles(t);
  await run({ store: server, lockFile, sources: sourcesOf(adapter('a', [raw('a1')]), adapter('b', [raw('b1')])) });

  const cli = createStore({ file });
  await run({ store: cli, lockFile, sources: sourcesOf(adapter('a', [raw('a2')]), adapter('b', [])), only: 'a' });
  // Serwer nie przeczytał jeszcze zapisu z CLI, a odświeża tylko drugie źródło.
  await run({ store: server, lockFile, sources: sourcesOf(adapter('a', []), adapter('b', [raw('b2')])), only: 'b' });
  assert.deepEqual(titles(server), ['Wydarzenie a2', 'Wydarzenie b2']);
  assert.equal(await cli.reloadIfChanged(), true);
  assert.deepEqual(titles(cli), ['Wydarzenie a2', 'Wydarzenie b2']);
});

test('po utracie blokady niczego nie zapisuje i nie usuwa cudzej blokady', async (t) => {
  const { dir, lockFile, store } = await setupFiles(t);
  const takeLock = async () => {
    await writeFile(lockFile, JSON.stringify({ pid: process.pid, token: 'inny' }));
    return [raw(1)];
  };
  await assert.rejects(run({ store, lockFile, sources: sourcesOf(adapter('a', takeLock)) }), /przejął blokadę/);
  assert.deepEqual(await readdir(dir), ['activities.lock.tmp']);
  assert.match(await readFile(lockFile, 'utf8'), /inny/);
  assert.deepEqual(titles(store), []);
});

test('pełny przebieg z geokoderem zapisuje tylko snapshot i cache geokodowania', async (t) => {
  const { dir, lockFile, store } = await setupFiles(t);
  const geocoder = createActivityGeocoder({
    http: { getJson: async () => [] }, venues: [], districts: [], cacheFile: path.join(dir, 'geocode.json'),
  });
  await run({ store, lockFile, geocoder, sources: sourcesOf(adapter('a', [raw(1, { placeText: 'Klub Przykład' })])) });
  assert.deepEqual((await readdir(dir)).sort(), ['activities.json', 'geocode.json']);
});

const tick = (ms = 20) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * Czeka na warunek, a nie przez stały czas. Ile razy timer zadziała w danym czasie, zależy
 * od systemu: na Windows timery mają rozdzielczość ok. 15,6 ms, więc timer „co 5 ms” w 20 ms
 * może zadziałać tylko raz. Limit 5 s wykrywa tylko zawieszenie.
 */
async function waitFor(condition, message) {
  const deadline = Date.now() + 5000;
  while (!condition()) {
    assert.ok(Date.now() < deadline, message);
    await tick(5);
  }
}

function setupScheduler(t, options = {}) {
  const logger = makeLogger();
  const state = { runs: 0, reloads: 0, stale: true, ...options.state };
  const scheduler = createScheduler({
    run: async () => { state.runs += 1; return { status: 'done' }; },
    isStale: () => state.stale,
    reload: async () => { state.reloads += 1; },
    checkMs: 5, pollMs: 5, logger,
    ...options,
  });
  t.after(() => scheduler.stop());
  return { scheduler, state, logger };
}

test('scheduler: po starcie odświeża tylko nieaktualne dane i nie częściej niż co 3 godziny', async (t) => {
  const time = makeClock();
  const { scheduler, state } = setupScheduler(t, { clock: time.clock, state: { stale: false } });
  scheduler.start();
  scheduler.start();
  await tick();
  assert.equal(state.runs, 0);
  assert.ok(state.reloads > 0);

  state.stale = true;
  await tick();
  assert.equal(state.runs, 1);
  time.advance(3 * 3600_000 - 1);
  await tick();
  assert.equal(state.runs, 1);
  time.advance(1);
  await tick();
  assert.equal(state.runs, 2);
});

test('scheduler: łączy równoległe przebiegi w jeden', async (t) => {
  let finish;
  let runs = 0;
  const { scheduler } = setupScheduler(t, {
    run: () => { runs += 1; return new Promise((resolve) => { finish = resolve; }); },
  });
  scheduler.start();
  const first = scheduler.refresh();
  const second = scheduler.refresh();
  assert.equal(first, second);
  finish({ status: 'done' });
  assert.deepEqual(await first, { status: 'done' });
  assert.equal(runs, 1);
  const third = scheduler.refresh();
  finish({ status: 'done' });
  await third;
  assert.equal(runs, 2);
});

test('scheduler: błędy nie zatrzymują procesu ani kolejnych prób, a po busy próbuje wcześniej', async (t) => {
  // Zegar liczy sprawdzenia: każde sprawdzenie bez trwającego przebiegu odczytuje czas.
  let clockReads = 0;
  const failing = setupScheduler(t, {
    run: () => { throw new Error('awaria przebiegu'); },
    reload: async () => { throw new Error('awaria odczytu'); },
    clock: () => { clockReads += 1; return Date.now(); },
  });
  const count = (pattern) => failing.logger.messages.filter((message) => pattern.test(message)).length;
  failing.scheduler.start();
  assert.equal(await failing.scheduler.refresh(), null);
  // Start to 2 odczyty czasu (sprawdzenie i przebieg), więc > 5 oznacza co najmniej 4 kolejne sprawdzenia.
  await waitFor(() => count(/awaria odczytu/) > 1 && clockReads > 5, 'po błędzie odczytu nie było kolejnych prób');
  assert.equal(count(/awaria przebiegu/), 1, 'nieudany przebieg nie może być powtarzany częściej niż co 3 h');

  const broken = setupScheduler(t, { isStale: () => { throw new Error('awaria sprawdzania'); } });
  broken.scheduler.start();
  assert.match(broken.logger.messages[0], /awaria sprawdzania/);

  let runs = 0;
  const busy = setupScheduler(t, { run: async () => { runs += 1; return { status: 'busy' }; } });
  busy.scheduler.start();
  await waitFor(() => runs > 1, 'po wyniku busy nie było kolejnej próby');
});

test('scheduler: stop() zatrzymuje timery i czeka na trwający przebieg', async (t) => {
  let finish;
  const { scheduler, state } = setupScheduler(t, { run: () => new Promise((resolve) => { finish = resolve; }) });
  scheduler.start();
  let stopped = false;
  const stopping = scheduler.stop().then(() => { stopped = true; });
  await tick();
  assert.equal(stopped, false);
  finish({ status: 'done' });
  await stopping;
  const { reloads } = state;
  await tick();
  assert.equal(state.reloads, reloads);
  assert.equal(await scheduler.refresh(), null);
});

test('scheduler: timery nie utrzymują procesu przy życiu', async () => {
  const url = JSON.stringify(new URL('../server/scheduler.js', import.meta.url).href);
  const script = `
    const { createScheduler } = await import(${url});
    createScheduler({ run: async () => ({ status: 'done' }), isStale: () => true, reload: async () => {} }).start();
    console.log('koniec');
  `;
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], { timeout: 5000 });
  assert.equal(stdout.trim(), 'koniec');
});

test('bez adapterów scheduler niczego nie uruchamia', async (t) => {
  let runs = 0;
  const scheduler = createDataScheduler({
    store: createStore(), sources: sourcesOf(), run: async () => { runs += 1; return { status: 'no-adapters' }; },
  });
  t.after(() => scheduler.stop());
  scheduler.start();
  await tick();
  assert.equal(runs, 0);
});

const SCRAPE = path.resolve(import.meta.dirname, '../scripts/scrape.js');

test('CLI: nieznane argumenty i źródła kończą się polskim komunikatem i kodem 1', async () => {
  for (const [args, message] of [
    [['--zle'], /Nieznany lub niepoprawny argument.*Użycie/],
    [['plik.json'], /Nieznany lub niepoprawny argument/],
    [['--source='], /Nieznany lub niepoprawny argument/],
    [['--dry-run=tak'], /Nieznany lub niepoprawny argument/],
    // Z adapterami: „Nie ma źródła…”, a bez nich: „Brak poprawnych adapterów…”.
    [['--source=zrodlo-ktorego-nie-ma', '--dry-run'], /Nie ma źródła „zrodlo-ktorego-nie-ma”|Brak poprawnych adapterów/],
  ]) {
    await assert.rejects(promisify(execFile)(process.execPath, [SCRAPE, ...args]), (err) => {
      assert.equal(err.code, 1, args.join(' '));
      assert.match(err.stderr, message);
      assert.doesNotMatch(err.stderr, /node:internal|\.js:\d+/);
      return true;
    });
  }
});
