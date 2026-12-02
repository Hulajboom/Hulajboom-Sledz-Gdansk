import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { parseEnv } from 'node:util';
import { readAutoRefresh } from '../server/index.js';
import { createScheduler } from '../server/scheduler.js';
import { createDataScheduler } from '../server/services.js';
import { createStore } from '../server/core/store.js';
import { makeLogger } from './helpers.js';

const ROOT = path.resolve(import.meta.dirname, '..');

test('AUTO_REFRESH: tylko „off” wyłącza pobieranie, brak lub puste działa jak dotąd', () => {
  for (const value of [undefined, '', '  ', 'on', 'ON']) assert.equal(readAutoRefresh(value), true, String(value));
  for (const value of ['off', ' OFF ', 'Off']) assert.equal(readAutoRefresh(value), false, value);
  for (const value of ['of', 'false', '0', 'nie']) {
    assert.throws(() => readAutoRefresh(value), new RegExp(`Nieprawidłowe AUTO_REFRESH: „${value}”`));
  }
});

test('AUTO_REFRESH w .env.example to off (lokalnie bez pobierania w tle), a pusta wartość nadal oznacza „włączone”', () => {
  const env = parseEnv(readFileSync(path.join(ROOT, '.env.example'), 'utf8'));
  assert.equal(env.AUTO_REFRESH, 'off');
  assert.equal(readAutoRefresh(env.AUTO_REFRESH), false);
  assert.equal(readAutoRefresh(''), true);
});

/** Czeka na warunek zamiast na stały czas, żeby wynik nie zależał od szybkości komputera. */
async function waitFor(condition) {
  for (let i = 0; i < 1000 && !condition(); i += 1) await delay(1);
  assert.ok(condition(), 'warunek nie został spełniony');
}

function setup(t) {
  const state = { runs: 0, reloads: 0 };
  const scheduler = createScheduler({
    run: async () => { state.runs += 1; return { status: 'done' }; },
    isStale: () => true,
    reload: async () => { state.reloads += 1; },
    logger: makeLogger(),
    checkMs: 1,
    pollMs: 1,
  });
  t.after(() => scheduler.stop());
  return { scheduler, state };
}

test('scheduler z autoRefresh: false nie pobiera danych, ale wczytuje pliki z CLI', async (t) => {
  const off = setup(t);
  off.scheduler.start({ autoRefresh: false });
  // Przy sprawdzaniu co 1 ms kilka wczytań oznacza, że sprawdzanie też miałoby okazję zadziałać.
  await waitFor(() => off.state.reloads >= 5);
  assert.equal(off.state.runs, 0);

  // Ten sam układ z domyślnym ustawieniem pobiera dane od razu.
  const on = setup(t);
  on.scheduler.start();
  await waitFor(() => on.state.runs >= 1 && on.state.reloads >= 1);
});

test('createDataScheduler przekazuje autoRefresh: false', async (t) => {
  let runs = 0;
  const store = createStore();
  const scheduler = createDataScheduler({
    store, sources: { adapters: [{ id: 'zrodlo' }], errors: [] },
    run: async () => { runs += 1; return { status: 'done' }; },
  });
  t.after(() => scheduler.stop());
  assert.equal(store.isStale(['zrodlo'], { now: new Date(), maxAgeMs: 1 }), true);
  scheduler.start({ autoRefresh: false });
  await delay(20);
  assert.equal(runs, 0);
});
