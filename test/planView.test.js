import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCommand } from '../server/core/planner/commands.js';
import { translate } from '../public/js/i18n.js';
import { planMapSegments, planNotice, planStopNumbers } from '../public/js/ui/planHelpers.js';

test('numery przystanków pomijają przejazdy i przerwy i zachowują kolejność planu', () => {
  assert.deepEqual(planStopNumbers([
    { type: 'activity', id: 'a' },
    { type: 'travel' },
    { type: 'break' },
    { type: 'activity', id: 'b' },
  ]), { a: 1, b: 2 });
});

test('brakujące identyfikatory nie tworzą fikcyjnego przystanku', () => {
  assert.deepEqual(planStopNumbers([
    null,
    { type: 'activity' },
    { type: 'activity', id: '' },
    { type: 'activity', id: 'a' },
  ]), { a: 1 });
});

test('mapa dostaje osobne schematyczne odcinki pieszo i komunikacją tylko ze współrzędnymi', () => {
  assert.deepEqual(planMapSegments([
    { type: 'travel', mode: 'walk', from: { lat: 54.3, lon: 18.6 }, to: { lat: 54.31, lon: 18.61 } },
    { type: 'travel', mode: 'transit', from: { lat: 54.31, lon: 18.61 }, to: { lat: 54.32, lon: 18.62 } },
    { type: 'travel', mode: 'walk', from: { lat: null, lon: 18.6 }, to: { lat: 54.31, lon: 18.61 } },
    { type: 'break', mode: 'walk', from: { lat: 1, lon: 2 }, to: { lat: 3, lon: 4 } },
  ]), [
    { mode: 'walk', points: [[54.3, 18.6], [54.31, 18.61]] },
    { mode: 'transit', points: [[54.31, 18.61], [54.32, 18.62]] },
  ]);
});

test('pusty plan nie tworzy żadnych numerów ani odcinków', () => {
  assert.deepEqual(planStopNumbers([]), {});
  assert.deepEqual(planMapSegments([]), []);
});

test('każdy kod ostrzeżenia planu ma tłumaczenie zamiast surowego kodu API', () => {
  const codes = [
    'NO_START', 'DAY_CHOSEN', 'NO_INTEREST_MATCH', 'OTHER_INTERESTS_ADDED', 'UNKNOWN_PRICE',
    'STEP_FREE_UNCONFIRMED', 'WEATHER_UNKNOWN', 'ALREADY_INDOOR', 'NO_INDOOR_ALTERNATIVE',
    'OUTDOOR_TRAVEL', 'EMPTY_PLAN',
  ];
  for (const code of codes) assert.notEqual(planNotice({ code, data: {} }).key, 'plan.warning.generic', code);
});

test('każdy kod zmiany planu ma tłumaczenie zamiast surowego kodu API', () => {
  const codes = [
    'UNKNOWN_COMMAND', 'NEGATED', 'CONFLICT', 'COMMAND_SKIPPED', 'PARAM_CHANGED', 'ALREADY_SET',
    'LIMIT_REACHED', 'NEEDS_START', 'WINDOW_IN_EVENING', 'ALREADY_FREE', 'CANNOT_BE_CHEAPER',
    'ITEM_REQUIRED', 'ITEM_NOT_FOUND', 'ITEM_UNAVAILABLE', 'ITEM_REPLACED', 'NO_REPLACEMENT',
    'ITEM_REMOVED', 'ITEM_ADDED', 'ITEM_TIME_CHANGED', 'PLAN_UNCHANGED',
  ];
  for (const code of codes) assert.notEqual(planNotice({ code, data: {} }, 'change').key, 'plan.change.generic', code);
});

test('ostrzeżenia wykorzystują pola data bez ujawniania identyfikatorów', () => {
  assert.deepEqual(planNotice({ code: 'UNKNOWN_PRICE', data: { ids: ['private-1', 'private-2'] } }), {
    key: 'plan.warning.price', params: { count: 2 },
  });
  assert.deepEqual(planNotice({ code: 'NO_INTEREST_MATCH', data: { interests: ['muzyka'] } }), {
    key: 'plan.warning.interests', params: { interests: ['muzyka'] },
  });
  assert.deepEqual(planNotice({ code: 'EMPTY_PLAN', data: { suggestions: [{ code: 'REMOVE_BUDGET', params: { budget: null } }] } }), {
    key: 'plan.warning.emptySuggestions', params: { suggestions: ['REMOVE_BUDGET'] },
  });
});

test('zmiany pokazują tytuły punktów, a nie ich identyfikatory', () => {
  assert.deepEqual(planNotice({ code: 'ITEM_REPLACED', data: {
    removed: { id: 'old-id', title: 'Stare wydarzenie' },
    added: { id: 'new-id', title: 'Nowe wydarzenie' },
  } }, 'change'), {
    key: 'plan.change.replaced', params: { removed: 'Stare wydarzenie', added: 'Nowe wydarzenie' },
  });
});

test('nieznany kod dostaje bezpieczny ogólny tekst i nie przenosi data', () => {
  assert.deepEqual(planNotice({ code: '<script>', data: { title: '<script>' } }, 'change'), {
    key: 'plan.change.generic', params: {},
  });
});

test('polecenia wysyłane przez przyciski są rozpoznawane po polsku, ukraińsku i angielsku', () => {
  const commands = [
    ['plan.command.closer', 'closer'],
    ['plan.command.noEvening', 'noEvening'],
    ['plan.command.cheaper', 'cheaper'],
    ['plan.command.indoor', 'indoor'],
    ['plan.command.swap', 'swap'],
  ];
  for (const language of ['pl', 'uk', 'en']) {
    for (const [key, expected] of commands) {
      assert.ok(parseCommand(translate(language, key)).commands.includes(expected), `${language}: ${key}`);
    }
  }
});
