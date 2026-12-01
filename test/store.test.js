import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { HttpError } from '../server/core/errors.js';
import { readJson, writeJson } from '../server/core/jsonFile.js';
import { acquireLock } from '../server/core/lock.js';
import { createStore } from '../server/core/store.js';
import { makeActivity, makeLogger, makeTempDir, makeTimed, silentLogger } from './helpers.js';

const now = new Date('2026-12-01T10:00:00Z');
const later = new Date('2026-12-01T13:00:00Z');
const sourceOf = (id) => ({ id, name: `Źródło ${id}`, homepage: `https://${id}.example/` });
const success = (id, activities, rejected = 0) => ({ source: sourceOf(id), activities, rejected, error: null });
const failure = (id, error = new Error('C:\\tajne\\plik.js:10')) => ({ source: sourceOf(id), activities: null, rejected: 0, error });
const activityOf = (id, fields = {}) => makeActivity({
  id, title: `Wydarzenie ${id}`, source: { name: 'Źródło', url: `https://x.example/${id}` }, ...fields,
});
const idsOf = (store, when = now) => store.getActivities(when).map(({ id }) => id).sort();

async function setup(t) {
  const dir = await makeTempDir(t);
  const file = path.join(dir, 'activities.json');
  return { dir, file, store: createStore({ file, logger: silentLogger }) };
}

test('zapis i odczyt snapshotu z wersją schematu i statusem źródeł', async (t) => {
  const { dir, file, store } = await setup(t);
  assert.deepEqual(await store.load(), { status: 'missing', changed: false });
  assert.deepEqual(store.getStatus(), { lastUpdated: null, sources: [] });
  const statuses = await store.applyResults([success('b', [activityOf('1')], 2), success('a', [])], { now });
  assert.deepEqual(statuses.map(({ id }) => id), ['b', 'a']);

  const copy = createStore({ file });
  assert.deepEqual(await copy.load(), { status: 'ok', changed: true });
  assert.deepEqual(idsOf(copy), ['1']);
  const time = '2026-12-01T11:00:00+01:00';
  assert.deepEqual(copy.getStatus(), {
    lastUpdated: time,
    sources: [
      { ...sourceOf('a'), ok: true, lastSuccess: time, lastAttempt: time, count: 0, rejected: 0, lastError: null },
      { ...sourceOf('b'), ok: true, lastSuccess: time, lastAttempt: time, count: 1, rejected: 2, lastError: null },
    ],
  });
  assert.equal(JSON.parse(await readFile(file, 'utf8')).schemaVersion, 1);
  assert.deepEqual(await readdir(dir), ['activities.json'], 'bez plików tymczasowych');
});

test('błąd i pusty wynik zachowują ostatnie dobre rekordy, a komunikat nie zdradza szczegółów', async (t) => {
  const { file, store } = await setup(t);
  await store.applyResults([success('a', [activityOf('1')]), success('b', [activityOf('2')])], { now });
  const [a, b] = await store.applyResults([failure('a'), success('b', [])], { now: later });
  assert.deepEqual(idsOf(store), ['1', '2']);
  for (const status of [a, b]) {
    assert.deepEqual([status.ok, status.count], [false, 1]);
    assert.equal(status.lastSuccess, '2026-12-01T11:00:00+01:00');
    assert.equal(status.lastAttempt, '2026-12-01T14:00:00+01:00');
  }
  assert.equal(a.lastError, 'Nie udało się przetworzyć danych z tego źródła.');
  assert.match(b.lastError, /wcześniej je miało/);
  assert.equal(store.getStatus().lastUpdated, '2026-12-01T11:00:00+01:00');
  assert.doesNotMatch(await readFile(file, 'utf8'), /tajne/);

  const [http] = await store.applyResults([failure('a', new HttpError('HTTP_STATUS', 'x', { upstreamStatus: 503 }))], { now: later });
  assert.equal(http.lastError, 'Źródło odpowiedziało kodem 503.');
  const [fixed] = await store.applyResults([success('a', [activityOf('3')])], { now: later });
  assert.deepEqual([fixed.ok, fixed.lastError], [true, null]);
  assert.deepEqual(idsOf(store), ['2', '3']);
});

test('odświeżenie jednego źródła nie zmienia innych, także rekordów ukrytych przez deduplikację', async (t) => {
  const { store } = await setup(t);
  const same = { title: 'Koncert', venueName: 'Klub Przykład', start: '2026-12-05T18:00:00+01:00' };
  const a = makeTimed(same.start, null, { ...same, id: 'a', source: { name: 'A', url: 'https://a.example/1' } });
  const b = makeTimed(same.start, null, { ...same, id: 'b', source: { name: 'B', url: 'https://b.example/1' } });
  await store.applyResults([success('a', [a]), success('b', [b])], { now });
  assert.deepEqual(idsOf(store), ['a']);
  assert.deepEqual(store.getActivities(now)[0].alsoIn, [{ name: 'B', url: 'https://b.example/1' }]);

  await store.applyResults([success('a', [activityOf('nowy')])], { now: later });
  assert.deepEqual(idsOf(store), ['b', 'nowy']);
});

test('knownIds usuwa dane nieistniejących źródeł, a bez niego zostają', async (t) => {
  const { store } = await setup(t);
  await store.applyResults([success('a', [activityOf('1')]), success('b', [activityOf('2')])], { now });
  await store.applyResults([success('a', [activityOf('1')])], { now: later });
  assert.deepEqual(idsOf(store), ['1', '2']);
  await store.applyResults([success('a', [activityOf('1')])], { now: later, knownIds: ['a'] });
  assert.deepEqual(idsOf(store), ['1']);
});

test('zakończone wydarzenia znikają przy odczycie, ale zostają w pliku', async (t) => {
  const { file, store } = await setup(t);
  await store.applyResults([success('a', [activityOf('1')])], { now });
  assert.deepEqual(idsOf(store, new Date('2026-12-06T10:00:00Z')), []);
  assert.deepEqual(idsOf(store), ['1']);
  assert.match(await readFile(file, 'utf8'), /"id": "1"/);
});

test('godziny otwarcia starsze niż 3 dni są przy odczycie nieznane, ale zostają w pliku (PLAN 8b)', async (t) => {
  const { file, store } = await setup(t);
  const hours = [{ day: 1, open: '10:00', close: '18:00' }];
  const place = activityOf('filia', { kind: 'place', dateStart: null, openingHours: hours });
  const exhibition = activityOf('wystawa', { dateStart: '2026-12-01', dateEnd: '2027-01-31', openingHours: hours });
  // Źródło pobrało się 1.12 o 10:00 UTC (fetchedAt z makeActivity), a potem tylko błędy.
  await store.applyResults([success('a', [place, exhibition])], { now });
  await store.applyResults([failure('a')], { now: later });

  const hoursAt = (when) => Object.fromEntries(store.getActivities(when).map(({ id, openingHours }) => [id, openingHours]));
  const threeDays = new Date(now.getTime() + 3 * 24 * 3600_000);
  assert.deepEqual(hoursAt(threeDays), { filia: hours, wystawa: hours }, 'dokładnie 3 dni to jeszcze aktualne');
  assert.deepEqual(hoursAt(new Date(threeDays.getTime() + 1)), { filia: null, wystawa: null });
  assert.equal((await readJson(file)).data.sources.a.activities[0].openingHours.length, 1, 'plik się nie zmienia');

  // Nowe udane pobranie przywraca godziny.
  const fresh = (record) => ({ ...record, source: { ...record.source, fetchedAt: '2026-12-05T11:00:00+01:00' } });
  await store.applyResults([success('a', [fresh(place), fresh(exhibition)])], { now: new Date('2026-12-05T10:00:00Z') });
  assert.deepEqual(hoursAt(new Date('2026-12-05T12:00:00Z')), { filia: hours, wystawa: hours });

  // Bez daty pobrania nie wiadomo, czy godziny są aktualne.
  const unknown = createStore({ logger: silentLogger });
  const noDate = { ...place, source: { ...place.source, fetchedAt: null } };
  await unknown.applyResults([success('b', [noDate])], { now });
  assert.equal(unknown.getActivities(now)[0].openingHours, null);
});

test('uszkodzonego albo nieobsługiwanego pliku nie wczytuje i nie nadpisuje pustymi danymi', async (t) => {
  const { dir, file } = await setup(t);
  const valid = {
    schemaVersion: 1, savedAt: '2026-12-01T11:00:00+01:00',
    sources: { a: { status: { ...sourceOf('a'), lastAttempt: '2026-12-01T11:00:00+01:00', lastSuccess: null }, activities: [] } },
  };
  const withActivity = (activity) => ({ ...valid, sources: { a: { ...valid.sources.a, activities: [activity] } } });
  const cases = [
    ['', 'corrupt'], ['{"schemaVersion":1', 'corrupt'], ['null', 'corrupt'], ['[]', 'corrupt'],
    ['{"schemaVersion":1,"savedAt":"x","sources":{}}', 'corrupt'],
    [JSON.stringify({ ...valid, schemaVersion: 2 }), 'unsupported'],
    [JSON.stringify(withActivity({ id: '1' })), 'corrupt'],
    [JSON.stringify(withActivity(makeActivity({ source: { url: 'javascript:alert(1)' } }))), 'corrupt'],
    [JSON.stringify(withActivity(makeActivity({ start: 'jutro' }))), 'corrupt'],
  ];
  for (const [content, expected] of cases) {
    await writeFile(file, content);
    const logger = makeLogger();
    const store = createStore({ file, logger });
    assert.deepEqual(await store.load(), { status: expected, changed: false }, content);
    assert.equal(logger.messages.length, 1);
    assert.deepEqual(idsOf(store), []);

    await store.applyResults([failure('a'), success('b', [])], { now });
    assert.equal(await readFile(file, 'utf8'), content);

    await store.applyResults([success('a', [activityOf('1')])], { now: later });
    assert.equal((await readJson(file)).data.sources.a.activities.length, 1);
    const backups = (await readdir(dir)).filter((name) => name.includes('.corrupt-') && name.endsWith('.tmp'));
    assert.equal(backups.length, 1);
    assert.equal(await readFile(path.join(dir, backups[0]), 'utf8'), content);
    assert.match(logger.messages.at(-1), /corrupt-/);
    await rm(path.join(dir, backups[0]));
  }
  await writeFile(file, JSON.stringify(valid));
  assert.equal((await createStore({ file }).load()).status, 'ok');
});

test('uszkodzenie pliku w trakcie pracy nie kasuje danych z pamięci', async (t) => {
  const { file, store } = await setup(t);
  await store.applyResults([success('a', [activityOf('1')])], { now });
  await writeFile(file, '{');
  assert.equal(await store.reloadIfChanged(), false);
  assert.deepEqual(idsOf(store), ['1']);
  await rm(file);
  assert.equal(await store.reloadIfChanged(), false);
  assert.deepEqual(idsOf(store), ['1']);
});

test('serwer wczytuje nowszy snapshot z CLI i pomija starszy', async (t) => {
  const { file, store } = await setup(t);
  await store.applyResults([success('a', [activityOf('1')])], { now });
  const old = await readFile(file, 'utf8');
  assert.equal(await store.reloadIfChanged(), false);

  const cli = createStore({ file });
  await cli.load();
  // Ten sam czas i cofnięty zegar nadal dają nowszy zapis.
  await cli.applyResults([success('b', [activityOf('2')])], { now });
  assert.equal(await store.reloadIfChanged(), true);
  assert.deepEqual(idsOf(store), ['1', '2']);
  await cli.applyResults([success('b', [activityOf('3')])], { now: new Date('2026-11-01T10:00:00Z') });
  assert.equal(await store.reloadIfChanged(), true);
  assert.deepEqual(idsOf(store), ['1', '3']);

  await writeFile(file, old);
  assert.equal(await store.reloadIfChanged(), false);
  assert.deepEqual(idsOf(store), ['1', '3']);
});

test('isStale sprawdza ostatnią próbę każdego źródła', async () => {
  const store = createStore();
  const stale = (ids, when = now) => store.isStale(ids, { now: when, maxAgeMs: 3 * 3600_000 });
  assert.equal(stale([]), false);
  assert.equal(stale(['a']), true);
  await store.applyResults([failure('a')], { now });
  assert.equal(stale(['a']), false);
  assert.equal(stale(['a', 'b']), true);
  assert.equal(stale(['a'], new Date(later.getTime() - 1)), false);
  assert.equal(stale(['a'], later), true);
});

test('store bez pliku działa tylko w pamięci', async () => {
  const store = createStore();
  assert.deepEqual(await store.load(), { status: 'missing', changed: false });
  assert.equal(await store.reloadIfChanged(), false);
  await store.applyResults([success('a', [activityOf('1')])], { now });
  assert.deepEqual(idsOf(store), ['1']);
});

test('zapis atomowy działa przy równoległych zapisach i odczytach, a po błędzie sprząta', async (t) => {
  const dir = await makeTempDir(t);
  const file = path.join(dir, 'nowy', 'plik.json');
  await writeJson(file, { value: 0, text: 'x'.repeat(50_000) });
  let writing = true;
  const reader = (async () => {
    while (writing) {
      const { status } = await readJson(file).catch((err) => {
        // Windows może chwilowo odmówić odczytu, ale nigdy nie pokaże niepełnego pliku.
        assert.ok(['EPERM', 'EACCES', 'EBUSY'].includes(err.code), err.code);
        return { status: 'ok' };
      });
      assert.equal(status, 'ok');
      await delay(1);
    }
  })();
  try {
    await Promise.all(Array.from({ length: 8 }, (_, value) => writeJson(file, { value, text: 'x'.repeat(50_000) })));
  } finally {
    writing = false;
    await reader;
  }
  assert.deepEqual(await readdir(path.dirname(file)), ['plik.json']);

  await assert.rejects(writeJson(file, { value: 1n }), TypeError);
  assert.deepEqual(await readdir(path.dirname(file)), ['plik.json']);
  assert.equal((await readJson(file)).status, 'ok');
  assert.equal((await readJson(path.join(dir, 'brak.json'))).status, 'missing');
});

async function setupLock(t) {
  const dir = await makeTempDir(t);
  return { dir, file: path.join(dir, 'x.lock.tmp') };
}

test('blokadę ma jeden proces, a po zwolnieniu jest znów dostępna', async (t) => {
  const { dir, file } = await setupLock(t);
  const locks = await Promise.all(Array.from({ length: 10 }, () => acquireLock(file)));
  const [lock, ...rest] = locks.filter(Boolean);
  assert.equal(rest.length, 0);
  assert.equal(await lock.isHeld(), true);
  await lock.release();
  assert.equal(await lock.isHeld(), false);
  assert.deepEqual(await readdir(dir), []);
  await (await acquireLock(file)).release();
});

test('przejmuje blokadę zakończonego procesu i starą blokadę, zawsze tylko raz', async (t) => {
  const { dir, file } = await setupLock(t);
  const { stdout } = await promisify(execFile)(process.execPath, ['-p', 'process.pid']);
  const old = new Date(Date.now() - 10 * 60_000);
  const contents = [
    [JSON.stringify({ pid: Number(stdout), token: 'x' }), new Date()],
    [JSON.stringify({ pid: process.pid, token: 'x' }), old],
    ['', old],
  ];
  for (const [content, time] of contents) {
    await writeFile(file, content);
    await utimes(file, time, time);
    const locks = (await Promise.all(Array.from({ length: 10 }, () => acquireLock(file)))).filter(Boolean);
    assert.equal(locks.length, 1, content);
    assert.equal(await locks[0].isHeld(), true);
    await locks[0].release();
    assert.deepEqual(await readdir(dir), []);
  }
});

test('nie przejmuje świeżej blokady działającego procesu ani niepełnego pliku', async (t) => {
  const { file } = await setupLock(t);
  for (const content of [JSON.stringify({ pid: process.pid, token: 'x' }), '', '{']) {
    await writeFile(file, content);
    assert.equal(await acquireLock(file), null, content);
    assert.equal(await readFile(file, 'utf8'), content);
  }
});

test('sprząta przerwane przejęcie i udostępnia blokadę następnej próbie', async (t) => {
  const { file } = await setupLock(t);
  const old = new Date(Date.now() - 10 * 60_000);
  for (const name of [file, `${file}.takeover.tmp`]) {
    await writeFile(name, '');
    await utimes(name, old, old);
  }
  assert.equal(await acquireLock(file), null);
  const lock = await acquireLock(file);
  assert.ok(lock);
  await lock.release();
});

test('odświeża blokadę, a po jej przejęciu nie usuwa cudzej', async (t) => {
  const { file } = await setupLock(t);
  const lock = await acquireLock(file, { heartbeatMs: 10 });
  const old = new Date(Date.now() - 10 * 60_000);
  await utimes(file, old, old);
  const deadline = Date.now() + 2000;
  while ((await stat(file)).mtimeMs < Date.now() - 60_000) {
    assert.ok(Date.now() < deadline, 'blokada nie została odświeżona');
    await delay(10);
  }
  assert.equal(await acquireLock(file), null);
  assert.equal(await lock.isHeld(), true);

  await writeFile(file, JSON.stringify({ pid: process.pid, token: 'inny' }));
  assert.equal(await lock.isHeld(), false);
  await lock.release();
  assert.match(await readFile(file, 'utf8'), /inny/);
});
