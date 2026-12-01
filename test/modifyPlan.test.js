import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHANGE_CODES, modifyPlan } from '../server/core/modifyPlan.js';
import { validateParams } from '../server/core/params.js';
import { buildPlan } from '../server/core/planner.js';
import { parseCommand } from '../server/core/planner/commands.js';
import { makeTimed } from './helpers.js';
import {
  at, checkPlan, codes, event, find, FREE, ids, north, NOW, paid, params, place, START, time, weather,
} from './plannerHelpers.js';

/** Zmienia plan ułożony przez `buildPlan` i sprawdza wynik niezależnym checkerem. */
function modify(activities, changes, command, options = {}) {
  const input = { activities, params: params(changes, options.now), now: NOW, weather: weather(false), ...options };
  const current = buildPlan(input);
  const copy = () => structuredClone({ ...input, weather: null });
  const before = copy();
  const result = modifyPlan({ ...input, params: current.params, command, currentItemIds: ids(current), ...options });
  assert.deepEqual(copy(), before, 'wejście się nie zmienia');
  assert.deepEqual(checkPlan(result, { ...input, params: result.params, excludeIds: result.excludeIds }), []);
  assert.deepEqual(validateParams(result.params, input), result.params);
  for (const code of codes(result.changes)) assert.ok(Object.hasOwn(CHANGE_CODES, code), code);
  return { current, result, ...result };
}

const change = (changes, name) => changes.find(({ code, data }) => code === 'PARAM_CHANGED' && data.field === name)?.data;

test('polecenia po polsku, angielsku i ukraińsku, także odmienione i bez znaków', () => {
  const examples = {
    closer: [
      'coś bliżej', 'cos blizej prosze', 'Czy może być trochę bliżej?', 'za daleko', 'krótszy spacer', 'droga jest za długa',
      'closer', 'Could it be closer, please?', 'something nearer', "that's too far away", 'the walk is too long',
      'ближче', 'щось поближче, будь ласка', 'занадто далеко', 'коротша дорога',
    ],
    noEvening: [
      'bez wieczoru', 'BEZ WIECZORA!', 'nie wieczorem', 'nie mogę wieczorem', 'wieczór odpada', 'nie mam czasu wieczorem',
      'no evening', 'without the evening', 'not in the evening please', "I can't do evenings",
      'без вечора', 'не ввечері', 'не можу увечері',
    ],
    cheaper: [
      'taniej', 'coś tańszego', 'to jest za drogie', 'poproszę o tańszą opcję', 'no dobra to taniej',
      'cheaper', "it's too expensive", 'make it cheaper please', 'дешевше', 'щось дешевше', 'занадто дорого',
    ],
    indoor: [
      'tylko pod dachem', 'w pomieszczeniu', 'wewnątrz proszę', 'indoor only', 'indoors', 'something inside',
      'тільки в приміщенні', 'під дахом', 'у приміщенні, будь ласка',
    ],
    longer: ['dłużej', 'dluzszy plan', 'mam więcej czasu', 'longer', 'I have more time', 'too short', 'довше', 'подовжи план'],
    shorter: ['krócej', 'skróć plan', 'za długo', 'mam mniej czasu', 'shorter', 'too long', 'коротше', 'скоротити', 'занадто довго'],
    swap: [
      'zamień', 'zamień to na inne', 'to odpada', 'odpadło', 'wymieńmy to', 'coś innego', 'cos innego',
      'replace', 'swap this please', 'something else', 'заміни', 'замініть, будь ласка', 'це відпадає', 'щось інше',
    ],
  };
  for (const [command, texts] of Object.entries(examples)) {
    for (const text of texts) assert.deepEqual(parseCommand(text), { commands: [command], negated: [] }, text);
  }
});

test('każde polecenie PL/EN/UK zmienia plan przez modifyPlan', () => {
  const examples = {
    closer: ['coś bliżej', 'something nearer', 'щось поближче'],
    noEvening: ['bez wieczoru', 'without the evening', 'без вечора'],
    cheaper: ['taniej', 'cheaper', 'дешевше'],
    indoor: ['pod dachem', 'indoors', 'у приміщенні'],
    longer: ['dłużej', 'longer', 'довше'],
    shorter: ['krócej', 'shorter', 'коротше'],
    swap: ['zamień', 'replace', 'заміни'],
  };
  const activity = event('a', '16:00', '17:00', {
    price: paid(20), indoor: true, category: 'muzyka', ...north(1),
  });
  const replacement = event('b', '16:00', '17:00', {
    price: paid(10), indoor: true, category: 'muzyka', ...north(1.2),
  });
  const expected = {
    closer: (result) => assert.equal(result.params.maxKm, 3),
    noEvening: (result) => assert.equal(result.params.to, '18:00'),
    cheaper: (result) => {
      assert.equal(result.params.budget, 14);
      assert.deepEqual(ids(result), ['b']);
    },
    indoor: (result) => assert.equal(result.params.indoorOnly, true),
    longer: (result) => assert.equal(result.params.to, '23:00'),
    shorter: (result) => assert.equal(result.params.to, '21:00'),
    swap: (result) => assert.deepEqual(ids(result), ['b']),
  };

  for (const [command, texts] of Object.entries(examples)) {
    for (const text of texts) {
      const result = modifyPlan({
        activities: [activity, replacement],
        params: params({ from: '12:00', to: '22:00', maxKm: 5, budget: 100 }),
        now: NOW,
        command: text,
        itemId: command === 'swap' ? 'a' : null,
        currentItemIds: ['a'],
      });
      assert.equal(result.understood, true, `${command}: ${text}`);
      assert.ok(!codes(result.changes).includes('UNKNOWN_COMMAND'), `${command}: ${text}`);
      expected[command](result);
    }
  }
});

test('polecenia nieznane i podobne zwroty o innym znaczeniu', () => {
  for (const text of [
    'pizza', 'opowiedz dowcip', 'dłuższy spacer', 'w środku dnia', 'chcę wyjść wieczorem', 'nie usuwaj wieczoru', 'longer walk',
    'nie chcę wieczorem siedzieć w domu', 'nie, wieczorem mogę', 'nie mam na wieczór planów', 'evening', 'вечір', 'довша прогулянка', '😀', '???',
  ]) {
    assert.deepEqual(parseCommand(text), { commands: [], negated: [] }, text);
  }
});

test('zaprzeczenia nigdy nie działają odwrotnie, a kilka poleceń można połączyć', () => {
  const cases = [
    ['nie taniej', [], ['cheaper']],
    ['nie chcę taniej', [], ['cheaper']],
    ['nie musi być dużo taniej', [], ['cheaper']],
    ['nie taniej i bliżej', [], ['cheaper', 'closer']],
    ['ani taniej, ani bliżej', [], ['cheaper', 'closer']],
    ['nie bez wieczoru', [], ['noEvening']],
    ['nie zamieniaj tego', [], ['swap']],
    ['nie tylko pod dachem', [], ['indoor']],
    ['nie chcę tylko pod dachem', [], ['indoor']],
    ['Nie sądzę, żebym chciał taniej', [], ['cheaper']],
    ['nie chcę dłużej, nie chcę też krócej', [], ['longer', 'shorter']],
    ["don't make it cheaper", [], ['cheaper']],
    ["I don't think I want it cheaper", [], ['cheaper']],
    ['not indoors', [], ['indoor']],
    ['no longer', [], ['longer']],
    ['не дешевше', [], ['cheaper']],
    ['не треба ближче', [], ['closer']],
    ['nie taniej tylko bliżej', ['closer'], ['cheaper']],
    ['nie taniej, ale bliżej', ['closer'], ['cheaper']],
    ['bliżej, ale nie krócej', ['closer'], ['shorter']],
    ['not cheaper but closer', ['closer'], ['cheaper']],
    ['не дешевше, а ближче', ['closer'], ['cheaper']],
    ['taniej nie taniej', [], ['cheaper']],
    ['nie, taniej', ['cheaper'], []],
    ['Nie. Taniej!', ['cheaper'], []],
    ['nie podoba mi się, zrób taniej', ['cheaper'], []],
    ['no, closer please', ['closer'], []],
    ['no taniej', ['cheaper'], []],
    ['taniej i bliżej', ['cheaper', 'closer'], []],
    ['cheaper and indoors', ['cheaper', 'indoor'], []],
    ['без вечора і дешевше', ['noEvening', 'cheaper'], []],
    ['bez wieczoru i taniej', ['noEvening', 'cheaper'], []],
    ['zamień na coś tańszego', ['swap', 'cheaper'], []],
  ];
  for (const [text, commands, negated] of cases) {
    assert.deepEqual(parseCommand(text), { commands, negated }, text);
  }
});

test('„bliżej”: maxKm × 0,6, najmniej 0,5 km, a bez maxKm od najdalszego punktu', () => {
  const activities = [
    event('blisko', '12:00', '13:00', north(1)), event('daleko', '15:00', '16:00', { category: 'film', ...north(4) }),
  ];
  const run = (changes, list = activities) => modify(list, changes, 'coś bliżej');
  const limited = run({ maxKm: 5 });
  assert.deepEqual(limited.changes, [
    { code: 'PARAM_CHANGED', data: { field: 'maxKm', before: 5, after: 3 } },
    { code: 'ITEM_REMOVED', data: { id: 'daleko', title: 'Wydarzenie daleko' } },
  ]);
  assert.deepEqual([ids(limited), limited.understood, limited.excludeIds], [['blisko'], true, []]);
  assert.equal(run({}).params.maxKm, 2.4);
  assert.equal(run({}, []).params.maxKm, 3, 'bez planu podstawą jest 5 km');
  assert.equal(run({}, [event('tu', '12:00', '13:00')]).params.maxKm, 0.5);
  assert.equal(run({ maxKm: 0.7 }).params.maxKm, 0.5);
  for (const maxKm of [0.5, 0.2]) {
    const { changes, params: after } = run({ maxKm });
    assert.deepEqual(find(changes, 'LIMIT_REACHED'), { field: 'maxKm', value: maxKm });
    assert.equal(after.maxKm, maxKm);
  }
  const noStart = run({ start: null });
  assert.deepEqual(codes(noStart.changes), ['NEEDS_START', 'PLAN_UNCHANGED']);
  assert.deepEqual([noStart.params, noStart.items], [noStart.current.params, noStart.current.items]);
});

test('„bez wieczoru”: koniec najpóźniej o 18:00, ale okna wieczornego nie psuje', () => {
  const activities = [event('a', '12:00', '13:00'), event('b', '18:00', '19:00'), event('c', '17:00', '18:00')];
  const result = modify(activities, { from: '12:00', to: '20:00' }, 'без вечора');
  assert.deepEqual(change(result.changes, 'to'), { field: 'to', before: '20:00', after: '18:00' });
  assert.ok(!ids(result).includes('b'));

  for (const from of ['18:00', '19:30']) {
    const late = modify(activities, { from, to: '22:00' }, 'bez wieczoru');
    assert.deepEqual(codes(late.changes), ['WINDOW_IN_EVENING', 'PLAN_UNCHANGED']);
    assert.deepEqual([find(late.changes, 'WINDOW_IN_EVENING'), late.params.to], [{ from }, '22:00']);
  }
  assert.deepEqual(find(modify(activities, { to: '18:00' }, 'no evening').changes, 'ALREADY_SET'), { field: 'to', value: '18:00' });

  const now = new Date('2026-12-01T18:20:00+01:00');
  const today = modify([], { date: '2026-12-01', from: '12:00', to: '22:00' }, 'bez wieczoru', { now });
  assert.deepEqual([find(today.changes, 'WINDOW_IN_EVENING'), today.params.to], [{ from: '18:20' }, '22:00']);
});

test('„taniej”: budżet poniżej obecnego kosztu, w dół aż do darmowych', () => {
  const activities = [
    event('drogi', '12:00', '13:00', { category: 'muzyka', price: paid(40) }),
    event('tani', '12:00', '13:00', { category: 'muzyka', price: paid(20), ...north(1) }),
    event('darmowy', '12:00', '13:00', { category: 'film', ...north(2) }),
  ];
  const options = { weather: weather(false) };
  const input = { activities, params: params({ interests: ['muzyka'], budget: 60 }), now: NOW, ...options };
  const first = modifyPlan({ ...input, command: 'taniej', currentItemIds: ['drogi'] });
  assert.deepEqual([first.params.budget, ids(first), first.totalKnownCost], [28, ['tani'], 20]);
  const second = modifyPlan({ ...input, params: first.params, command: 'cheaper', currentItemIds: ids(first) });
  assert.deepEqual([second.params.budget, ids(second)], [14, ['darmowy']]);
  const third = modifyPlan({ ...input, params: second.params, command: 'дешевше', currentItemIds: ids(second) });
  assert.deepEqual(codes(third.changes), ['ALREADY_FREE', 'PLAN_UNCHANGED']);
  assert.equal(third.params.budget, 14);
  for (const plan of [first, second, third]) assert.deepEqual(checkPlan(plan, { ...input, params: plan.params }), []);
});

test('„taniej” nie zamienia znanej ceny na nieznaną i mówi, gdy się nie da', () => {
  const known = event('znana', '12:00', '13:00', { price: paid(10) });
  const unknown = event('nieznana', '12:00', '13:00', { price: {} });
  const result = modify([known, unknown], {}, 'taniej');
  assert.deepEqual(result.changes, [
    { code: 'CANNOT_BE_CHEAPER', data: { totalKnownCost: 10, unknownCostCount: 0 } },
    { code: 'PLAN_UNCHANGED', data: {} },
  ]);
  assert.deepEqual([ids(result), result.params.budget], [['znana'], null]);

  const onlyUnknown = modify([unknown], {}, 'taniej');
  assert.deepEqual(find(onlyUnknown.changes, 'CANNOT_BE_CHEAPER'), { totalKnownCost: 0, unknownCostCount: 1 });
  const withFree = modify([unknown, event('darmowe', '15:00', '16:00')], {}, 'taniej');
  assert.deepEqual([withFree.params.budget, ids(withFree)], [0, ['darmowe']]);
  const kept = modify([unknown, { ...known, ...event('znana', '15:00', '16:00', { price: paid(10) }) }], {}, 'taniej');
  assert.deepEqual([kept.params.budget, ids(kept)], [7, ['nieznana']], 'dotychczasowa nieznana cena może zostać');
  assert.deepEqual(codes(modify([], {}, 'taniej').changes), ['ALREADY_FREE', 'PLAN_UNCHANGED']);
});

test('„tylko pod dachem” włącza ścisły filtr', () => {
  const activities = [
    event('park', '12:00', '13:00', { indoor: false }), event('sala', '15:00', '16:00', { indoor: true }),
    event('brak', '17:00', '18:00', { indoor: null }),
  ];
  const result = modify(activities, {}, 'tylko pod dachem');
  assert.deepEqual([ids(result), result.params.indoorOnly], [['sala'], true]);
  const again = modify(activities, { indoorOnly: true }, 'indoor only');
  assert.deepEqual(codes(again.changes), ['ALREADY_SET', 'PLAN_UNCHANGED']);
  const empty = modify([activities[0]], {}, 'тільки в приміщенні');
  assert.deepEqual([ids(empty), codes(empty.changes)], [[], ['PARAM_CHANGED', 'ITEM_REMOVED']]);
  assert.deepEqual(find(empty.warnings, 'EMPTY_PLAN').suggestions, [{ code: 'ALLOW_OUTDOOR', params: { indoorOnly: false } }]);
});

test('„dłużej” i „krócej” przesuwają koniec o godzinę, w granicach dnia', () => {
  const after = (changes, command, options) => modify([], changes, command, options).params.to;
  assert.equal(after({ from: '12:00', to: '20:00' }, 'dłużej'), '21:00');
  assert.equal(after({ to: '23:00' }, 'longer'), '23:59');
  assert.equal(after({ to: '23:30' }, 'довше'), '23:59');
  assert.equal(after({ from: '12:00', to: '20:00' }, 'krócej'), '19:00');
  assert.equal(after({ to: '23:59' }, 'shorter'), '23:00');
  assert.equal(after({ from: '12:00', to: '14:00' }, 'коротше'), '13:00');
  for (const [changes, command] of [[{ to: '23:59' }, 'dłużej'], [{ from: '12:00', to: '13:59' }, 'krócej']]) {
    const result = modify([], changes, command);
    assert.deepEqual(find(result.changes, 'LIMIT_REACHED'), { field: 'to', value: changes.to });
    assert.equal(result.params.to, changes.to);
  }
  const now = new Date('2026-12-01T17:00:00+01:00');
  assert.equal(after({ date: '2026-12-01', from: '12:00', to: '18:30' }, 'krócej', { now }), '18:30');

  const added = modify([event('a', '12:00', '13:00'), event('b', '19:30', '20:30')], { to: '20:00' }, 'dłużej');
  assert.deepEqual(find(added.changes, 'ITEM_ADDED'), { id: 'b', title: 'Wydarzenie b' });
});

test('kilka poleceń naraz, sprzeczne i zaprzeczone', () => {
  const activities = [event('a', '12:00', '13:00', { price: paid(10), ...north(2) }), event('b', '15:00', '16:00', north(1))];
  const both = modify(activities, { maxKm: 2.5 }, 'taniej i bliżej');
  assert.deepEqual([both.params.budget, both.params.maxKm, ids(both)], [7, 1.5, ['b']]);

  const conflict = modify(activities, { to: '20:00' }, 'dłużej i krócej');
  assert.deepEqual(conflict.changes, [
    { code: 'CONFLICT', data: { commands: ['longer', 'shorter'] } }, { code: 'PLAN_UNCHANGED', data: {} },
  ]);
  assert.equal(modify(activities, { to: '17:30' }, 'dłużej, ale bez wieczoru').params.to, '18:00');

  const negated = modify(activities, {}, 'nie taniej');
  assert.deepEqual(negated.changes, [{ code: 'NEGATED', data: { commands: ['cheaper'] } }, { code: 'PLAN_UNCHANGED', data: {} }]);
  assert.deepEqual([negated.understood, negated.params, negated.items], [true, negated.current.params, negated.current.items]);
});

test('nieznane polecenie nie zmienia planu, także bez currentItemIds', () => {
  const activities = [event('a', '12:00', '13:00', north(1)), place('b', '10:00', '20:00', north(2))];
  for (const options of [{}, { currentItemIds: null }]) {
    const result = modify(activities, {}, 'opowiedz dowcip', options);
    assert.deepEqual(codes(result.changes), ['UNKNOWN_COMMAND', 'PLAN_UNCHANGED']);
    assert.equal(result.understood, false);
    const { changes, understood, excludeIds, ...plan } = result.result;
    assert.deepEqual([changes.length, understood, excludeIds], [2, false, []]);
    assert.deepEqual(plan, result.current);
  }
  assert.deepEqual(codes(modify(activities, {}, 'abc', { currentItemIds: [] }).warnings), ['EMPTY_PLAN']);
});

test('zmiana zachowuje pasujące punkty, nawet gdy nowe byłyby lepsze', () => {
  const activities = [
    event('teraz', '12:00', '13:00', { price: paid(20), ...north(1) }),
    event('lepszy', '12:30', '13:30', { indoor: true }),
    event('odpadnie', '15:00', '16:00', { price: paid(60), category: 'film' }),
  ];
  const input = { activities, params: params(), now: NOW, weather: weather(true) };
  assert.ok(ids(buildPlan(input)).includes('lepszy'));
  const currentItemIds = ['teraz', 'odpadnie'];
  const cheaper = modifyPlan({ ...input, command: 'taniej', currentItemIds });
  assert.deepEqual([cheaper.params.budget, ids(cheaper)], [56, ['teraz']]);
  const closer = modifyPlan({ ...input, params: params({ maxKm: 5 }), command: 'bliżej', currentItemIds });
  assert.deepEqual([ids(closer), codes(closer.changes)], [currentItemIds, ['PARAM_CHANGED', 'PLAN_UNCHANGED']]);
});

test('„zamień”: podobny punkt, a reszta zostaje w tych samych godzinach', () => {
  const activities = [
    place('biblioteka', '10:00', '20:00', { category: 'spotkania' }),
    event('koncert', '18:00', '19:30', { title: 'Koncert', category: 'muzyka', ...north(1) }),
    event('recital', '18:45', '19:45', { title: 'Recital', category: 'muzyka', ...north(1.5) }),
    event('jazz', '20:15', '21:00', { category: 'muzyka', ...north(1) }),
    event('film', '18:00', '19:30', { category: 'film', ...north(1) }),
  ];
  const input = { activities, params: params({ from: '15:00', interests: ['muzyka'] }), now: NOW, weather: weather(false) };
  const before = modifyPlan({ ...input, command: 'abc', currentItemIds: ['biblioteka', 'koncert'] });
  const swap = (request) => modifyPlan({ ...input, command: 'zamień', ...request });
  const first = swap({ itemId: 'koncert', currentItemIds: ['biblioteka', 'koncert'] });
  assert.deepEqual(first.changes, [{
    code: 'ITEM_REPLACED',
    data: { removed: { id: 'koncert', title: 'Koncert' }, added: { id: 'recital', title: 'Recital' } },
  }]);
  assert.deepEqual([ids(first), first.excludeIds, first.params], [['biblioteka', 'recital'], ['koncert'], input.params]);
  const library = ({ items }) => items.find(({ id }) => id === 'biblioteka');
  assert.deepEqual(library(first), library(before));

  const second = swap({ itemId: 'recital', currentItemIds: ids(first), excludeIds: first.excludeIds });
  assert.deepEqual([ids(second), second.excludeIds], [['biblioteka', 'jazz'], ['koncert', 'recital']]);
  const third = swap({ itemId: 'jazz', currentItemIds: ids(second), excludeIds: second.excludeIds });
  assert.deepEqual([ids(third), third.excludeIds], [['biblioteka'], ['koncert', 'recital', 'jazz']]);
  assert.deepEqual(codes(third.changes), ['NO_REPLACEMENT'], 'film to przypadkowy punkt');
  for (const plan of [first, second, third]) {
    assert.deepEqual(checkPlan(plan, { ...input, excludeIds: plan.excludeIds }), []);
  }

  const next = modifyPlan({ ...input, command: 'dłużej', currentItemIds: ids(second), excludeIds: second.excludeIds });
  assert.ok(!ids(next).includes('koncert') && !ids(next).includes('recital'));
  assert.deepEqual(next.excludeIds, second.excludeIds);
});

test('„zamień”: granice podobieństwa', () => {
  const base = event('a', '15:00', '16:00', { category: 'muzyka', ...north(1) });
  const replacement = (changes, query = {}, start = '15:00', end = '16:00') => {
    const other = event('b', start, end, { category: 'muzyka', ...north(1.5), ...changes });
    const result = modifyPlan({
      activities: [base, other], params: params(query), now: NOW, command: 'swap', itemId: 'a', currentItemIds: ['a'],
    });
    return ids(result)[0] ?? codes(result.changes)[0];
  };
  assert.equal(replacement({}), 'b');
  assert.equal(replacement({}, {}, '17:00', '18:00'), 'b');
  assert.equal(replacement({}, {}, '17:05', '18:00'), 'NO_REPLACEMENT');
  assert.equal(replacement({}, {}, '12:55', '14:00'), 'NO_REPLACEMENT');
  assert.equal(replacement(north(3.99)), 'b');
  assert.equal(replacement(north(4.01)), 'NO_REPLACEMENT');
  assert.equal(replacement(north(3.99), { start: null }), 'b');
  assert.equal(replacement(north(4.01), { start: null }), 'NO_REPLACEMENT');
  assert.equal(replacement({ category: 'film' }), 'NO_REPLACEMENT');
  assert.equal(replacement({ category: 'film' }, { interests: ['muzyka', 'film'] }), 'NO_REPLACEMENT', 'różne zainteresowania');

  const run = (category, kind) => {
    const make = kind === 'place' ? (id, km) => place(id, '10:00', '18:00', { category, ...north(km) })
      : (id, km) => event(id, '12:00', '13:00', { category, ...north(km) });
    return codes(modifyPlan({
      activities: [make('a', 1), make('b', 1.2)], params: params(), now: NOW, command: 'zamień', itemId: 'a', currentItemIds: ['a'],
    }).changes)[0];
  };
  assert.equal(run('inne', 'event'), 'NO_REPLACEMENT');
  assert.equal(run('inne', 'place'), 'ITEM_REPLACED');
});

test('„zamień” miejsce stałe: nowa wizyta jest o podobnej porze', () => {
  const activities = [
    event('a', '16:00', '17:00', { category: 'film' }),
    place('stare', '10:00', '15:30', { category: 'spotkania', ...north(0.1) }),
    place('nowe', '08:00', '22:00', { category: 'spotkania', ...north(0.2) }),
  ];
  const input = { activities, params: params({ from: '08:00' }), now: NOW };
  const start = ({ items }, id) => items.find((item) => item.id === id).start;
  const before = modifyPlan({ ...input, command: 'abc', currentItemIds: ['stare', 'a'] });
  const after = modifyPlan({ ...input, command: 'zamień', itemId: 'stare', currentItemIds: ['stare', 'a'] });
  assert.deepEqual(ids(after), ['nowe', 'a']);
  assert.ok(Math.abs(Date.parse(start(after, 'nowe')) - Date.parse(start(before, 'stare'))) <= 120 * 60_000);
  assert.deepEqual(checkPlan(after, { ...input, excludeIds: ['stare'] }), []);
});

test('„zamień” z wymaganiami wobec zamiennika', () => {
  const concert = (id, changes) => event(id, '15:00', '16:00', { category: 'muzyka', ...north(1), ...changes });
  const run = (command, others, target = { price: paid(20) }, query = {}) => {
    const result = modifyPlan({
      activities: [concert('a', target), ...others], params: params({ budget: 100, ...query }), now: NOW,
      command, itemId: 'a', currentItemIds: ['a'],
    });
    assert.equal(result.params.budget, 100, 'zamiana nie zmienia budżetu');
    return ids(result)[0] ?? codes(result.changes).join();
  };
  assert.equal(run('zamień na coś tańszego', [concert('b', { price: paid(20) }), concert('c', { price: {} })]), 'NO_REPLACEMENT');
  assert.equal(run('zamień na coś tańszego', [concert('b', { price: paid(20) }), concert('c', { price: paid(19) })]), 'c');
  assert.equal(run('replace with something cheaper', [concert('b', { price: paid(1) })], { price: {} }), 'NO_REPLACEMENT');
  assert.equal(run('replace with something cheaper', [concert('b')], { price: {} }), 'b');
  assert.equal(run('zamień na coś bliżej', [concert('b', north(1)), concert('c', north(0.9))]), 'c');
  assert.equal(run('заміни на щось ближче', [concert('b')], {}, { start: null }), 'a');
  assert.equal(run('zamień na coś pod dachem', [concert('b'), concert('c', { indoor: true })]), 'c');

  const skipped = modifyPlan({
    activities: [concert('a'), concert('b')], params: params(), now: NOW, command: 'zamień i krócej', itemId: 'a', currentItemIds: ['a'],
  });
  assert.deepEqual(codes(skipped.changes), ['COMMAND_SKIPPED', 'ITEM_REPLACED']);
  assert.deepEqual(find(skipped.changes, 'COMMAND_SKIPPED'), { commands: ['shorter'] });
});

test('„zamień” bez id i z nieznanym id niczego nie zmienia', () => {
  const activities = [event('a', '12:00', '13:00'), event('b', '12:00', '13:00')];
  for (const [itemId, code, data] of [
    [null, 'ITEM_REQUIRED', {}], ['nieznane', 'ITEM_NOT_FOUND', { id: 'nieznane' }], ['b', 'ITEM_NOT_FOUND', { id: 'b' }],
  ]) {
    const result = modify(activities, {}, 'zamień', { itemId, excludeIds: ['x'] });
    assert.deepEqual(result.changes, [{ code, data }, { code: 'PLAN_UNCHANGED', data: {} }]);
    assert.deepEqual([result.understood, ids(result), result.excludeIds], [true, ['a'], ['x']]);
  }
});

test('obecny plan powstaje tylko z naszych danych, a niedostępne pozycje odpadają', () => {
  const today = '2026-12-01';
  const on = (id, start, end) => makeTimed(at(start, today), at(end, today), { id, title: id, category: 'muzyka', ...START, price: FREE });
  const input = {
    activities: [on('trwa', '12:00', '14:00'), on('potem', '13:30', '14:30'), on('wieczor', '18:00', '19:00')],
    params: params({ date: today }),
    now: new Date(`${today}T12:30:00+01:00`),
    currentItemIds: ['trwa', 'wieczor', 'zmyslone', 'wieczor'],
  };
  const unknown = modifyPlan({ ...input, command: 'abc' });
  assert.deepEqual(ids(unknown), ['wieczor']);
  assert.deepEqual(unknown.changes.filter(({ code }) => code === 'ITEM_UNAVAILABLE').map(({ data }) => data), [
    { id: 'trwa', title: 'trwa' }, { id: 'zmyslone', title: null },
  ]);
  const swapped = modifyPlan({ ...input, command: 'odpada', itemId: 'trwa' });
  assert.deepEqual([ids(swapped), swapped.excludeIds], [['potem', 'wieczor'], ['trwa']]);
  assert.deepEqual(codes(modifyPlan({ ...input, command: 'odpada', itemId: 'zmyslone' }).changes).slice(-2), ['ITEM_NOT_FOUND', 'PLAN_UNCHANGED']);

  const overlapping = modifyPlan({ ...input, now: NOW, currentItemIds: ['trwa', 'potem', 'wieczor'], command: 'abc' });
  assert.equal(ids(overlapping).length, 2);
  assert.deepEqual(codes(overlapping.changes), ['ITEM_UNAVAILABLE', 'UNKNOWN_COMMAND', 'PLAN_UNCHANGED']);
});

test('zakres dat w zmianie: zostaje dzień z obecnymi punktami, a excludeIds ma najwyżej 100 pozycji', () => {
  const on = (id, date, changes) => makeTimed(at('12:00', date), at('13:00', date), {
    id, title: id, category: 'muzyka', ...START, price: FREE, ...changes,
  });
  const input = {
    activities: [on('sobota', '2026-12-05'), on('niedziela', '2026-12-06'), on('zamiennik', '2026-12-06', north(1))],
    params: params({ dateTo: '2026-12-07' }), now: NOW, currentItemIds: ['niedziela'],
  };
  const result = modifyPlan({ ...input, command: 'zamień', itemId: 'niedziela', excludeIds: Array.from({ length: 100 }, (_, i) => `x${i}`) });
  assert.deepEqual([result.params.date, result.params.dateTo, ids(result)], ['2026-12-06', null, ['zamiennik']]);
  assert.deepEqual([result.excludeIds.length, result.excludeIds[0], result.excludeIds.at(-1)], [100, 'x1', 'niedziela']);
});

test('pogoda i plan B dotyczą okna po zmianie', () => {
  const activities = [event('park', '12:00', '13:00', { indoor: false }), event('sala', '14:00', '15:00', { indoor: true })];
  const forecast = ({ to }) => weather(to === '18:00');
  const result = modify(activities, { to: '20:00' }, 'bez wieczoru', { weather: forecast });
  assert.equal(result.current.planB, null);
  assert.deepEqual([result.weather.rainRisk, ids(result), ids(result.planB)], [true, ['park', 'sala'], ['sala']]);
});

test('ITEM_TIME_CHANGED podaje stare i nowe godziny', () => {
  const activities = [place('b', '10:00', '20:00'), event('a', '18:00', '19:00')];
  const { changes } = modify(activities, { from: '12:00', to: '20:00' }, 'bez wieczoru');
  const { before, after, ...item } = find(changes, 'ITEM_TIME_CHANGED');
  assert.deepEqual(item, { id: 'b', title: 'Miejsce b' });
  assert.deepEqual([before, after].map(({ start, end }) => [time(start), time(end)]), [['16:00', '17:30'], ['12:00', '13:30']]);
});
