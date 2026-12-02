import assert from 'node:assert/strict';
import { test } from 'node:test';
import { modifyPlan } from '../server/core/modifyPlan.js';
import { validateParams } from '../server/core/params.js';
import { buildPlan, WARNING_CODES } from '../server/core/planner.js';
import {
  checkPlan, codes, find, ids, makeRandom, NOW, randomActivity, randomParams, regulationActivities,
  regulationParams, weather,
} from './plannerHelpers.js';

const SETS = 600;
const MODIFICATIONS = 500;
const STEPS = 2;

/** Losowe dane; `now` bywa w środku planowanego dnia. */
function makeCase(seed) {
  const random = makeRandom(seed);
  const now = random.pick([NOW, new Date('2026-12-05T13:37:20Z')]);
  return {
    random,
    input: {
      activities: Array.from({ length: random.int(0, 70) }, (_, index) => randomActivity(random, index)),
      params: randomParams(random, now),
      now,
      weather: random.pick([weather(true), weather(true), weather(true), weather(false), weather(null), null]),
      excludeIds: random.chance(0.3) ? ['a1', 'a2', 'a3'] : [],
    },
  };
}

function assertPlan(plan, input, label) {
  const context = { ...input, params: plan.params };
  assert.deepEqual(checkPlan(plan, context), [], label);
  assert.equal(codes(plan.warnings).includes('EMPTY_PLAN'), plan.items.length === 0, label);
  assert.equal(codes(plan.warnings).includes('WEATHER_UNKNOWN'), (plan.weather?.rainRisk ?? null) === null, label);
  for (const code of codes(plan.warnings)) assert.ok(Object.hasOwn(WARNING_CODES, code), code);
  if (plan.planB) {
    assert.equal(plan.weather.rainRisk, true, label);
    assert.ok(plan.planB.items.length > 0, label);
    assert.notDeepEqual(ids(plan.planB), ids(plan), label);
    assert.deepEqual(checkPlan(plan.planB, { ...context, indoorOnly: true }), [], `plan B, ${label}`);
  }
}

test(`własności planu na ${SETS} losowych zestawach`, () => {
  const seen = { plans: 0, empty: 0, today: 0, planB: 0, meals: 0, fourPlus: 0, flexible: 0, transit: 0, unknown: 0 };
  for (let seed = 1; seed <= SETS; seed += 1) {
    const { input, random } = makeCase(seed);
    const before = structuredClone(input);
    const plan = buildPlan(input);
    assertPlan(plan, input, `ziarno ${seed}`);
    assert.deepEqual(input, before, `zmienione wejście, ziarno ${seed}`);
    const shuffled = { ...input, activities: random.shuffle(input.activities) };
    assert.deepEqual(buildPlan(shuffled), plan, `kolejność danych, ziarno ${seed}`);

    const count = (name, happened) => { seen[name] += happened ? 1 : 0; };
    const hasItems = plan.items.length > 0;
    count('plans', hasItems);
    count('empty', !hasItems);
    count('today', hasItems && input.now !== NOW);
    count('planB', plan.planB);
    count('meals', plan.items.some(({ kind }) => kind === 'meal'));
    count('fourPlus', ids(plan).length >= 4);
    count('flexible', plan.items.some(({ flexible }) => flexible));
    count('transit', plan.items.some(({ mode }) => mode === 'transit'));
    count('unknown', plan.unknownCostCount > 0);
  }
  for (const [name, total] of Object.entries(seen)) assert.ok(total >= 20, `${name}: tylko ${total}`);
});

test('każda podpowiedź przy pustym planie daje niepusty plan', () => {
  const seen = new Set();
  for (let seed = 1; seed <= SETS; seed += 1) {
    const { input } = makeCase(seed);
    const plan = buildPlan(input);
    for (const { code, params } of find(plan.warnings, 'EMPTY_PLAN')?.suggestions ?? []) {
      const excludeIds = code === 'RESTORE_EXCLUDED' ? [] : input.excludeIds;
      const changed = validateParams({ ...plan.params, ...params }, input);
      const next = buildPlan({ ...input, params: changed, excludeIds });
      assert.ok(next.items.length > 0, `${code}, ziarno ${seed}`);
      seen.add(code);
    }
  }
  assert.deepEqual([...seen].sort(), [
    'ALLOW_OUTDOOR', 'INCREASE_MAX_KM', 'LONGER_WINDOW', 'OTHER_DAY', 'REMOVE_BUDGET', 'RESTORE_EXCLUDED',
  ]);
});

test(`własności zmienionego planu na ${MODIFICATIONS} losowych zestawach, po kilka zmian`, () => {
  const commands = [
    'coś bliżej', 'bez wieczoru', 'taniej', 'tylko pod dachem', 'dłużej', 'krócej', 'zamień',
    'zamień na coś tańszego', 'taniej i bliżej', 'nie taniej', 'abc',
  ];
  const seen = new Set();
  for (let seed = 1; seed <= MODIFICATIONS; seed += 1) {
    const { input, random } = makeCase(seed + 10_000);
    let plan = buildPlan(input);
    let { excludeIds } = input;
    for (let step = 0; step < STEPS; step += 1) {
      const currentIds = ids(plan);
      const request = {
        ...input,
        params: plan.params,
        excludeIds,
        currentItemIds: currentIds,
        command: random.pick(commands),
        itemId: random.chance(0.8) ? currentIds[0] ?? null : 'nieznane',
      };
      const label = `ziarno ${seed}, krok ${step}, ${request.command}`;
      const next = modifyPlan(request);
      assertPlan(next, { ...input, excludeIds: next.excludeIds }, label);
      const shuffled = { ...request, activities: random.shuffle(input.activities) };
      assert.deepEqual(modifyPlan(shuffled), next, label);
      assert.deepEqual(validateParams(next.params, input), next.params, label);
      assert.ok(excludeIds.every((id) => next.excludeIds.includes(id)), label);
      assert.ok(next.changes.length > 0, label);
      const isSame = ids(next).join() === currentIds.join();
      assert.equal(codes(next.changes).includes('PLAN_UNCHANGED'), isSame, label);

      const budgetChanged = next.changes.some(({ code, data }) => code === 'PARAM_CHANGED' && data.field === 'budget');
      if (budgetChanged) {
        const isCheaper = next.totalKnownCost < plan.totalKnownCost;
        assert.ok(isCheaper || next.unknownCostCount < plan.unknownCostCount, label);
        assert.ok(next.unknownCostCount <= plan.unknownCostCount, label);
      }
      for (const code of codes(next.changes)) seen.add(code);
      ({ excludeIds } = next);
      plan = next;
    }
  }
  for (const code of [
    'ITEM_REPLACED', 'NO_REPLACEMENT', 'ITEM_REMOVED', 'ITEM_ADDED', 'ITEM_TIME_CHANGED',
    'CANNOT_BE_CHEAPER', 'PARAM_CHANGED', 'ITEM_NOT_FOUND', 'ITEM_REQUIRED',
  ]) assert.ok(seen.has(code), code);
});

test('checker wykrywa celowo zepsute plany', () => {
  const input = { activities: regulationActivities(), params: regulationParams(), now: NOW };
  const good = buildPlan(input);
  assert.deepEqual(checkPlan(good, input), []);

  const shift = (item, minutes, ...fields) => {
    for (const field of fields) {
      const local = new Date(Date.parse(item[field]) + (minutes + 60) * 60_000);
      item[field] = `${local.toISOString().slice(0, 19)}+01:00`;
    }
  };
  const activity = (items) => items.find(({ type }) => type === 'activity');
  const meal = (items) => items.find(({ kind }) => kind === 'meal');
  /** Każda funkcja psuje jedną rzecz: plan, jego elementy albo kontekst. */
  const cases = {
    'luka na osi czasu': ({ items }) => items.splice(items.indexOf(meal(items)), 1),
    'elementy się nakładają': ({ items }) => shift(activity(items), 10, 'end'),
    'element poza oknem': (plan, context) => { context.params.to = '19:00'; },
    'zły początek wydarzenia': ({ items }) => shift(activity(items), -5, 'start'),
    'zły koniec wydarzenia': ({ items }) => shift(items.at(-1), -5, 'end'),
    'złe endEstimated': ({ items }) => { activity(items).endEstimated = true; },
    'aktywność różni się od danych': ({ items }) => { activity(items).activity.title = 'Inny'; },
    'wykluczona aktywność': (plan, context) => context.excludeIds.push('koncert'),
    'aktywność nie jest pod dachem': (plan, context) => { context.indoorOnly = true; },
    'aktywność dalej niż maxKm': (plan, context) => { context.params.maxKm = 2; },
    'stepFree: false': ({ items }, context) => {
      context.params.stepFree = true;
      activity(items).activity.access.stepFree = false;
    },
    'przekroczony budżet': (plan, context) => { context.params.budget = 44.99; },
    'płatna pozycja przy budżecie 0': (plan, context) => { context.params.budget = 0; },
    'zła suma kosztów': (plan) => { plan.totalKnownCost = 10; },
    'zły koszt': ({ items }) => { activity(items).cost = null; },
    'zła liczba nieznanych cen': (plan) => { plan.unknownCostCount = 1; },
    'powtórzona aktywność': ({ items }) => items.push(structuredClone(items.at(-1))),
    'zły czas dojazdu': (plan, context) => { context.params.speedKmh = 3; },
    'zły rodzaj dojazdu': (plan, context) => { context.params.maxWalkMin = 5; },
    'zła liczba dojazdów': ({ items }) => items.shift(),
    'za późne dotarcie': ({ items }) => shift(items[0], 5, 'start', 'end'),
    'za krótka przerwa': ({ items }) => {
      for (const item of items.slice(3)) if (item.kind === 'buffer') item.kind = 'meal';
    },
    'brak obowiązkowego posiłku': ({ items }) => { meal(items).kind = 'buffer'; },
    'dwa wolne czasy obok siebie': ({ items }) => { meal(items).kind = 'buffer'; },
    'zła długość posiłku': ({ items }) => shift(meal(items), -5, 'end'),
  };
  for (const [message, change] of Object.entries(cases)) {
    const plan = structuredClone(good);
    const context = structuredClone({ ...input, excludeIds: [] });
    change(plan, context);
    const errors = checkPlan(plan, context);
    assert.ok(errors.includes(message), `${message}: ${errors.join(', ')}`);
  }

  const indoor = structuredClone({ ...input, params: { ...input.params, indoorOnly: true } });
  const plan = buildPlan(indoor);
  assert.ok(ids(plan).includes('biblioteka'));
  indoor.activities.find(({ id }) => id === 'biblioteka').openingHours[0].close = '14:00';
  assert.ok(checkPlan(plan, indoor).includes('miejsce zamknięte podczas wizyty'));
});
