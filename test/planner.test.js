import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterActivities } from '../server/core/filter.js';
import { validateParams } from '../server/core/params.js';
import { buildPlan } from '../server/core/planner.js';
import { makeActivity, makeTimed } from './helpers.js';
import {
  at, checkPlan, codes, DAY, event, find, FREE, ids, north, NOW, paid, params, place,
  regulationActivities, regulationParams, START, time, timeline, weather,
} from './plannerHelpers.js';

const plan = (activities, changes = {}, options = {}) => buildPlan({
  activities, params: params(changes, options.now), now: NOW, weather: weather(false), ...options,
});
const planned = (activities, changes, options) => ids(plan(activities, changes, options));
const isPlanned = (activity, changes, options) => planned([activity], changes, options).length === 1;
const activityItem = (result, id) => result.items.find((item) => item.id === id);

test('przykład z regulaminu: oba zainteresowania, dojazdy, posiłek, koszty i plan B', () => {
  const input = {
    activities: regulationActivities(), params: regulationParams(), now: NOW, weather: weather(true),
  };
  const result = buildPlan(input);
  assert.deepEqual(timeline(result), [
    '12:10-12:25 walk', '12:25-12:30 buffer', '12:30-13:30 gimnastyka',
    '13:30-14:05 transit', '14:05-14:25 buffer', '14:25-15:10 meal', '15:10-15:30 buffer', '15:30-17:00 warsztaty',
    '17:00-17:05 walk', '17:05-18:00 buffer', '18:00-19:30 koncert',
  ]);
  assert.deepEqual([result.totalKnownCost, result.unknownCostCount], [45, 0]);
  assert.deepEqual(codes(result.warnings), ['OTHER_INTERESTS_ADDED', 'OUTDOOR_TRAVEL']);
  assert.deepEqual(result.params, input.params);
  assert.equal(result.weather, input.weather);

  assert.deepEqual(ids(result.planB), ['biblioteka', 'warsztaty', 'koncert']);
  assert.deepEqual(Object.keys(result.planB), ['items', 'totalKnownCost', 'unknownCostCount', 'warnings']);
  assert.deepEqual(codes(result.planB.warnings), ['NO_INTEREST_MATCH', 'OTHER_INTERESTS_ADDED', 'OUTDOOR_TRAVEL']);
  assert.deepEqual(find(result.planB.warnings, 'NO_INTEREST_MATCH'), { interests: ['sport_ruch'] });
  assert.deepEqual(checkPlan(result, input), []);
  assert.deepEqual(checkPlan(result.planB, { ...input, indoorOnly: true }), []);
});

test('Kuba: od 18:00 i 0 zł, wyłącznie free: true', () => {
  const activities = [
    event('darmowe', '19:00', '20:30'),
    event('od-zera', '19:00', '20:30', { price: { min: 0, max: 20 } }),
    event('zero', '21:00', '22:00', { price: { min: 0, max: 0 } }),
    event('nieznane', '21:00', '22:00', { price: {} }),
    event('grosz', '21:00', '22:00', { price: paid(0.01) }),
  ];
  const result = plan(activities, { from: '18:00', budget: 0 });
  assert.deepEqual(ids(result), ['darmowe']);
  assert.deepEqual([result.totalKnownCost, result.unknownCostCount], [0, 0]);
});

test('kształt elementów planu', () => {
  const result = plan([
    event('a', '12:00', null, { venueName: 'Klub', ...north(1) }),
    place('b', '10:00', '20:00', { address: 'ul. Testowa 1', ...north(6) }),
  ], { from: '11:00', to: '16:00' });
  const [walk, buffer, first, transit, , second] = result.items;
  assert.deepEqual(walk, {
    type: 'travel', start: at('11:35'), end: at('11:55'), mode: 'walk', minutes: 20, estimated: true,
    distanceKm: 1, from: START, to: { label: 'Klub', ...north(1) }, transitUrl: null,
  });
  assert.deepEqual(buffer, { type: 'break', start: at('11:55'), end: at('12:00'), kind: 'buffer' });
  assert.deepEqual({ ...first, activity: first.activity.id }, {
    type: 'activity', id: 'a', start: at('12:00'), end: at('13:30'), endEstimated: true, flexible: false,
    activity: 'a', cost: 0,
  });
  assert.equal(first.activity.end, null, 'szacunek nie trafia do danych');
  assert.deepEqual([transit.mode, transit.minutes, transit.from.label, transit.to.label], ['transit', 35, 'Klub', 'ul. Testowa 1']);
  assert.equal(transit.transitUrl, 'https://www.google.com/maps/dir/?api=1'
    + `&origin=${north(1).lat},${START.lon}&destination=${north(6).lat},${START.lon}&travelmode=transit`);
  assert.deepEqual([second.endEstimated, second.flexible, second.activity.start], [false, true, null]);
});

test('bez punktu startu plan zaczyna się przy pierwszym punkcie, a maxKm nie działa', () => {
  const result = plan([event('a', '12:00', '13:00', north(20))], { start: null, maxKm: 1 });
  assert.deepEqual(timeline(result), ['12:00-13:00 a']);
  assert.deepEqual(find(result.warnings, 'NO_START'), { maxKmIgnored: true });
  assert.deepEqual(find(plan([], { start: null }).warnings, 'NO_START'), { maxKmIgnored: false });
});

test('w to samo miejsce nie ma dojazdu, a maxKm liczy się od startu', () => {
  assert.deepEqual(timeline(plan([event('a', '12:00', '13:00')])), ['12:00-13:00 a']);
  assert.equal(isPlanned(event('a', '12:00', '13:00', north(1.99)), { maxKm: 2 }), true);
  assert.equal(isPlanned(event('a', '12:00', '13:00', north(2.01)), { maxKm: 2 }), false);
});

test('dojście 25 min jest piesze, a 30 min albo dłuższe niż maxWalkMin to komunikacja', () => {
  // 1,44 km to 24,96 min, a 1,45 km to 25,13 min przed zaokrągleniem.
  const modeOf = (km, changes) => {
    const [travel] = plan([event('a', '15:00', '16:00', north(km))], changes).items;
    return [travel.mode, travel.minutes];
  };
  assert.deepEqual(modeOf(1.44), ['walk', 25]);
  assert.deepEqual(modeOf(1.45), ['transit', 20]);
  assert.deepEqual(modeOf(1.45, { maxWalkMin: 60 }), ['transit', 20]);
  assert.deepEqual(modeOf(1, { maxWalkMin: 20 }), ['walk', 20]);
  assert.deepEqual(modeOf(1, { maxWalkMin: 19 }), ['transit', 15]);
  assert.deepEqual(modeOf(1, { maxWalkMin: 0 }), ['transit', 15]);
  assert.deepEqual(modeOf(0.9, { speedKmh: 3 }), ['walk', 25]);
  assert.deepEqual(modeOf(1, { speedKmh: 3 }), ['transit', 15]);
});

test('na pierwsze wydarzenie docieramy co najmniej 5 minut wcześniej', () => {
  // Dojście trwa 20 minut.
  const activity = event('a', '12:00', '13:00', north(1));
  assert.equal(isPlanned(activity, { from: '11:35' }), true);
  assert.equal(isPlanned(activity, { from: '11:36' }), false);
  const here = event('a', '12:00', '13:00');
  for (const start of [START, null]) {
    assert.equal(isPlanned(here, { from: '11:55', start }), true);
    assert.equal(isPlanned(here, { from: '11:56', start }), false);
  }
});

test('między punktami jest dojazd, 15 min wolnego i osobno 5 min przed wydarzeniem', () => {
  const first = event('a', '12:00', '13:00');
  const both = (start, changes) => planned([first, event('b', start, '15:00', changes)]).length === 2;
  assert.equal(both('13:20'), true);
  assert.equal(both('13:15'), false);
  assert.equal(both('13:40', north(1)), true);
  assert.equal(both('13:35', north(1)), false);

  const library = place('b', '13:15', '14:15');
  assert.deepEqual(timeline(plan([first, library])), ['12:00-13:00 a', '13:00-13:15 buffer', '13:15-14:15 b']);
  assert.equal(planned([first, place('b', '13:00', '14:14')]).length, 1);
});

test('wydarzenie musi skończyć się przed końcem okna, także z szacowanym końcem', () => {
  assert.equal(isPlanned(event('a', '18:00', '20:00'), { to: '20:00' }), true);
  assert.equal(isPlanned(event('a', '18:00', '20:00'), { to: '19:59' }), false);
  assert.equal(isPlanned(event('a', '18:30'), { to: '20:00' }), true);
  assert.equal(isPlanned(event('a', '18:31'), { to: '20:00' }), false);

  const untilMidnight = makeTimed(at('22:00'), at('00:00', '2026-12-06'), { ...north(0) });
  assert.equal(isPlanned(untilMidnight, { to: '23:59' }), true);
  assert.equal(isPlanned(untilMidnight, { to: '23:58' }), false);
  assert.equal(isPlanned(makeTimed(at('22:00'), at('00:01', '2026-12-06'), north(0))), false);
  assert.equal(isPlanned(event('a', '22:30')), true);
  assert.equal(isPlanned(event('a', '22:31')), false);
});

test('dziś liczy się tylko to, co jeszcze się nie zaczęło', () => {
  const today = '2026-12-01';
  const now = new Date(`${today}T13:37:20+01:00`); // plan najwcześniej od 13:40
  const options = { now };
  const at13 = (start, end) => makeTimed(at(start, today), at(end, today), north(0));
  assert.equal(isPlanned(at13('13:30', '15:00'), { date: today }, options), false);
  assert.equal(isPlanned(at13('13:44', '15:00'), { date: today }, options), false);
  assert.equal(isPlanned(at13('13:45', '15:00'), { date: today }, options), true);

  const library = place('b', '10:00', '15:00', { openingHours: [{ day: 2, open: '10:00', close: '15:00' }], ...north(1) });
  assert.deepEqual(timeline(plan([library], { date: today, from: '12:00' }, options)), ['13:40-14:00 walk', '14:00-15:00 b']);
  assert.deepEqual(planned([library], { date: today, to: '13:30' }, options), []);
  assert.deepEqual(planned([event('a', '12:00', '13:00')], { date: '2026-11-30' }), []);
});

test('miejsce jest otwarte przez cały pobyt w jednym przedziale, a pobyt trwa 60–90 min', () => {
  const visit = (hours, changes) => timeline(plan([place('b', '10:00', '11:00', { openingHours: hours })], changes));
  const hours = (...ranges) => ranges.map(([open, close]) => ({ day: 6, open, close }));
  assert.deepEqual(visit(hours(['10:00', '18:00'])), ['10:00-11:30 b']);
  assert.deepEqual(visit(hours(['10:00', '11:00'])), ['10:00-11:00 b']);
  assert.deepEqual(visit(hours(['10:00', '11:20'])), ['10:00-11:15 b']);
  assert.deepEqual(visit(hours(['10:00', '10:59'])), []);
  assert.deepEqual(visit(hours(['10:00', '10:45'], ['10:45', '11:30'])), [], 'nie łączymy przedziałów');
  assert.deepEqual(visit(hours(['10:00', '10:30'], ['12:00', '13:00'])), ['12:00-13:00 b']);
  assert.deepEqual(visit(hours(['10:00', '18:00']), { from: '16:30', to: '17:30' }), ['16:30-17:30 b']);
  assert.deepEqual(visit(hours(['10:00', '18:00']), { from: '17:01' }), []);
  assert.deepEqual(visit([{ day: 0, open: '10:00', close: '18:00' }]), []);
  assert.deepEqual(visit(null), []);
});

test('nocne godziny otwarcia: z poprzedniego dnia i do północy', () => {
  const night = place('b', '20:00', '02:00', { openingHours: [{ day: 5, open: '20:00', close: '02:00' }] });
  assert.deepEqual(timeline(plan([night])), ['00:00-01:30 b']);
  assert.deepEqual(timeline(plan([night], { from: '01:00' })), ['01:00-02:00 b']);
  assert.deepEqual(planned([night], { from: '01:01' }), []);
  const friday = plan([night], { date: '2026-12-04', from: '22:45' });
  assert.deepEqual(timeline(friday), ['22:45-00:00 b']);
  assert.equal(activityItem(friday, 'b').end, at('00:00', DAY));

  const firstDay = makeActivity({ ...night, kind: 'event', dateStart: DAY, dateEnd: '2026-12-20' });
  assert.equal(isPlanned(firstDay), false, 'pierwszego dnia bez nocy z poprzedniego');
  assert.equal(isPlanned({ ...firstDay, dateStart: '2026-12-04' }), true);
});

test('wydarzenie bez godziny tylko z godzinami otwarcia, a wielodniowe także po początku', () => {
  const hours = [{ day: 6, open: '10:00', close: '18:00' }];
  const exhibition = makeActivity({ ...START, dateStart: '2026-11-01', dateEnd: '2027-01-31' });
  assert.equal(isPlanned(exhibition), false);
  assert.equal(isPlanned({ ...exhibition, openingHours: hours }), true);
  assert.equal(isPlanned(makeActivity({ ...START, dateStart: DAY })), false);
  assert.equal(isPlanned(makeActivity({ ...START, dateStart: null, openingHours: hours })), false);

  const launch = makeTimed(at('18:00', '2026-12-01'), null, { ...START, dateEnd: '2026-12-20' });
  assert.equal(isPlanned(launch), false);
  assert.equal(isPlanned({ ...launch, openingHours: hours }), true);
  const launchToday = { ...makeTimed(at('12:00'), null, { ...START, dateEnd: '2026-12-20' }), openingHours: hours };
  assert.equal(plan([launchToday]).items[0].flexible, false, 'w dniu początku liczy się jego godzina');
  assert.equal(isPlanned(launchToday, { from: '13:00' }), false);

  const long = makeTimed(at('12:00'), at('15:00', '2026-12-20'), START);
  assert.equal(isPlanned(long), false);
  assert.deepEqual(plan([{ ...long, openingHours: hours }]).items.map(({ start }) => time(start)), ['12:00']);
});

test('pozycje bez współrzędnych i wykluczone nie wchodzą do planu', () => {
  assert.equal(isPlanned(event('a', '12:00', '13:00', { lat: null, lon: null })), false);
  assert.equal(isPlanned(event('a', '12:00', '13:00'), {}, { excludeIds: ['a'] }), false);
});

test('dni zmiany czasu: przerwy i pobyty to prawdziwe minuty, a niepewne godziny są ostrożne', () => {
  const run = (date, changes, activities) => timeline(buildPlan({
    activities, now: new Date(`${date.slice(0, 7)}-20T10:00:00Z`), weather: weather(false),
    params: validateParams({ date, start: START, ...changes }, { now: NOW }),
  }));
  const sunday = (open, close) => place('b', open, close, { openingHours: [{ day: 0, open, close }] });

  // Wiosną 02:00–03:00 nie istnieje.
  assert.deepEqual(run('2026-03-29', { from: '01:30', to: '04:00' }, [sunday('00:00', '06:00')]), ['01:30-04:00 b']);
  assert.deepEqual(run('2026-03-29', {}, [sunday('02:30', '06:00')]), []);
  assert.deepEqual(run('2026-03-29', {}, [sunday('01:30', '03:15')]), [], 'tylko 45 prawdziwych minut');
  // Jesienią 02:00–03:00 jest dwa razy: otwarcie liczymy od drugiego, a zamknięcie do pierwszego.
  assert.deepEqual(run('2026-10-25', { to: '04:00' }, [sunday('02:30', '03:30')]), ['02:30-03:30 b']);
  assert.deepEqual(run('2026-10-25', { to: '04:00' }, [sunday('01:45', '02:45')]), ['01:45-02:45 b']);
  const spring = makeTimed('2026-03-29T01:00:00+01:00', '2026-03-29T03:30:00+02:00', START);
  assert.deepEqual(run('2026-03-29', { to: '03:30' }, [spring]), ['01:00-03:30 test-1']);
  assert.deepEqual(run('2026-03-29', { to: '03:29' }, [spring]), []);
});

test('posiłek wypada po 3 godzinach, po dojeździe i w prawdziwej przerwie', () => {
  assert.deepEqual(timeline(plan([
    event('a', '12:00', '13:00'), event('b', '18:00', '19:00', north(1)),
  ])), [
    '12:00-13:00 a', '13:00-13:20 walk', '13:20-15:00 buffer', '15:00-15:45 meal', '15:45-18:00 buffer', '18:00-19:00 b',
  ]);
  // Na posiłek, dojazd i przerwy potrzeba 45 + 20 + 15 + 5 = 85 minut.
  const two = (start) => planned([event('a', '12:00', '15:00'), event('b', start, '19:00', north(1))]).length === 2;
  assert.equal(two('16:25'), true);
  assert.equal(two('16:24'), false);
});

test('posiłek jest przed długim wydarzeniem albo zaraz po nim, bliżej właściwej pory', () => {
  // Pora posiłku: 15:00. Przed b można zjeść o 13:00 (2 h wcześniej), a po nim o 17:35 (2 h 35 min później).
  // Po b minęły już kolejne 3 godziny, a do końca planu zostaje ponad 2 godziny.
  assert.deepEqual(timeline(plan([
    event('a', '12:00', '13:00'), event('b', '14:05', '17:35'), event('c', '18:40', '20:00'),
  ])), [
    '12:00-13:00 a', '13:00-13:45 meal', '13:45-14:05 buffer', '14:05-17:35 b',
    '17:35-18:20 meal', '18:20-18:40 buffer', '18:40-20:00 c',
  ]);
  // Tu po b jest 15:30, czyli tylko pół godziny po właściwej porze.
  assert.deepEqual(timeline(plan([
    event('a', '12:00', '13:00'), event('b', '14:05', '15:30'), event('c', '17:00', '19:00'),
  ])), [
    '12:00-13:00 a', '13:00-14:05 buffer', '14:05-15:30 b',
    '15:30-16:15 meal', '16:15-17:00 buffer', '17:00-19:00 c',
  ]);
  assert.deepEqual(timeline(plan([event('a', '12:00', '15:30'), event('b', '17:00', '19:00', north(1))])), [
    '12:00-15:30 a', '15:30-16:15 meal', '16:15-16:35 walk', '16:35-17:00 buffer', '17:00-19:00 b',
  ]);
  assert.deepEqual(timeline(plan([event('a', '12:00', '18:00')])), ['12:00-18:00 a'], 'jednego wydarzenia nie przerywamy');
});

test('bez posiłku, gdy reszta planu jest krótka, albo gdy zostaje mniej niż 2 godziny i nie ma miejsca', () => {
  const meals = (...activities) => timeline(plan(activities)).filter((line) => line.endsWith('meal')).length;
  const short = event('a', '12:00', '13:00');
  assert.equal(meals(short, event('b', '14:30', '15:59')), 0, 'po 15:00 zostaje 59 minut');
  assert.equal(meals(short, event('b', '14:30', '16:00')), 1, 'po 15:00 zostaje 60 minut');
  assert.equal(meals(short, event('b', '14:00', '16:59')), 0);
  assert.equal(meals(short, event('b', '14:00', '17:00')), 0, 'przed b posiłek byłby przed upływem godziny');
  // Między a i b jest tylko 60 minut, a posiłek z przerwami wymaga 65.
  const longer = event('a', '12:00', '13:10');
  assert.equal(planned([longer, event('b', '14:10', '16:59')]).length, 2, 'nieobowiązkowy posiłek nie usuwa punktu');
  assert.equal(planned([longer, event('b', '14:10', '17:00')]).length, 1, 'posiłek jest już obowiązkowy');
});

test('w bardzo długiej przerwie jest kilka posiłków', () => {
  const lines = timeline(plan([event('a', '08:00', '09:00'), event('b', '20:00', '21:30')]));
  assert.deepEqual(lines.filter((line) => line.endsWith('meal')), ['11:00-11:45 meal', '14:45-15:30 meal', '18:30-19:15 meal']);
});

test('koszty są dokładne, a nieznana cena nie blokuje punktu ani nie jest liczona jako zero', () => {
  const trio = [
    event('a', '10:00', '11:00', { price: paid(0.1) }), event('b', '12:00', '13:00', { price: paid(0.2) }),
    event('c', '14:00', '14:30', { price: paid(19.7) }),
  ];
  const result = plan(trio, { budget: 20 });
  assert.deepEqual([ids(result).length, result.totalKnownCost], [3, 20]);
  assert.equal(planned(trio, { budget: 19.99 }).length, 2);
  assert.equal(plan(trio.slice(0, 2)).totalKnownCost, 0.3);

  const unknown = [event('a', '10:00', '11:00', { price: {} }), event('b', '12:00', '13:00', { price: { min: 0 } })];
  for (const budget of [null, 100]) {
    const both = plan(unknown, { budget });
    assert.deepEqual([ids(both).length, both.unknownCostCount, both.totalKnownCost], [2, 2, 0]);
    assert.ok(both.items.filter(({ type }) => type === 'activity').every(({ cost }) => cost === null));
    assert.deepEqual(find(both.warnings, 'UNKNOWN_PRICE'), { ids: ids(both) });
  }
});

test('ryzyko deszczu: plan główny woli dach, ale nie wyklucza reszty, a plan B jest ścisły', () => {
  const outside = event('park', '12:00', '13:00', { indoor: false, category: 'sport_ruch' });
  const inside = event('sala', '12:00', '13:00', { indoor: true, category: 'film' });
  const unknown = event('nie-wiadomo', '12:00', '13:00', { indoor: null, category: 'film' });
  const rainy = { weather: weather(true) };

  assert.deepEqual(planned([outside, unknown, inside], {}, rainy), ['sala']);
  const covered = plan([inside], {}, rainy);
  assert.deepEqual([covered.planB, codes(covered.warnings)], [null, ['ALREADY_INDOOR']]);
  const indoorOnly = plan([inside, outside], { indoorOnly: true }, rainy);
  assert.deepEqual([ids(indoorOnly), indoorOnly.planB], [['sala'], null]);

  const mixed = plan([outside, inside], { interests: ['sport_ruch'] }, rainy);
  assert.deepEqual([ids(mixed), ids(mixed.planB)], [['park'], ['sala']]);
  assert.deepEqual(find(mixed.planB.warnings, 'NO_INTEREST_MATCH'), { interests: ['sport_ruch'] });
  const none = plan([outside, unknown], {}, rainy);
  assert.equal(none.planB, null);
  assert.ok(codes(none.warnings).includes('NO_INDOOR_ALTERNATIVE'));
  const away = plan([event('a', '12:00', '13:00', { indoor: true, ...north(1) })], {}, rainy);
  assert.deepEqual(find(away.warnings, 'OUTDOOR_TRAVEL'), { count: 1 });
});

test('bez deszczu i bez pogody nie ma planu B', () => {
  const activities = [event('park', '12:00', '13:00', { indoor: false }), event('sala', '14:00', '15:00', { indoor: true })];
  assert.deepEqual([plan(activities).planB, codes(plan(activities).warnings)], [null, []]);
  for (const [value, reason] of [[null, null], [weather(null), 'WEATHER_UNAVAILABLE']]) {
    const result = plan(activities, {}, { weather: value });
    assert.equal(result.planB, null);
    assert.deepEqual(find(result.warnings, 'WEATHER_UNKNOWN'), { reason });
  }
});

test('wybór: po jednym punkcie z zainteresowań zamiast dwóch koncertów', () => {
  const activities = [
    event('koncert-1', '12:00', '14:00', { category: 'muzyka' }),
    event('koncert-2', '15:05', '17:00', { category: 'muzyka' }),
    event('ruch', '13:00', '16:00', { category: 'sport_ruch', price: {}, ...north(6) }),
    event('koncert-3', '17:30', '19:00', { category: 'muzyka', ...north(5) }),
  ];
  const result = plan(activities, { interests: ['muzyka', 'sport_ruch'] });
  assert.deepEqual(ids(result), ['ruch', 'koncert-3']);
  assert.equal(find(result.warnings, 'NO_INTEREST_MATCH'), undefined);
  assert.deepEqual(planned(activities, { interests: ['muzyka'] }), ['koncert-1', 'koncert-2']);
});

test('wybór: kolejność pozostałych kryteriów', () => {
  const choose = (a, b, changes, options) => planned([
    event('a', '12:00', '13:00', a), event('b', '12:00', '13:00', b),
  ], changes, options);
  const confirmed = { access: { stepFree: true, sourceUrl: 'https://a.example/d' } };
  assert.deepEqual(choose({ category: 'film' }, { category: 'muzyka', price: {}, ...north(8) }, { interests: ['muzyka'] }), ['b']);
  assert.deepEqual(choose({ indoor: true }, { ...confirmed, price: {} }, { stepFree: true }, { weather: weather(true) }), ['b']);
  assert.deepEqual(choose({}, { indoor: true, price: {} }, {}, { weather: weather(true) }), ['b']);
  assert.deepEqual(choose({ price: {} }, { price: paid(10) }), ['b']);
  assert.deepEqual(choose(north(1), north(0.5)), ['b']);
  assert.deepEqual(choose({ price: paid(20) }, { price: paid(10) }), ['b'], 'przy remisie tańsze');
  assert.deepEqual(choose({}, {}), ['a'], 'na końcu id');

  const step = plan([event('a', '12:00', '13:00')], { stepFree: true });
  assert.deepEqual(find(step.warnings, 'STEP_FREE_UNCONFIRMED'), { ids: ['a'] });
  const barrier = { access: { stepFree: false, sourceUrl: 'https://a.example/d' } };
  assert.equal(isPlanned(event('a', '12:00', '13:00', barrier), { stepFree: true }), false);
});

test('wydarzenie ma pierwszeństwo przed miejscem, które tylko wypełnia plan', () => {
  const library = place('biblioteka', '12:00', '13:00');
  assert.deepEqual(planned([library, event('a', '12:00', '13:00')]), ['a']);
  assert.deepEqual(planned([library, event('a', '14:00', '15:00')]), ['biblioteka', 'a']);
});

test('najwyżej 6 punktów i 2 miejsca stałe różnych kategorii', () => {
  const library = (id, km, category = 'inne') => place(id, '08:00', '22:00', { category, ...north(km) });
  assert.equal(planned([library('a', 0.1), library('b', 0.2), library('c', 0.3)]).length, 1);
  assert.equal(planned([library('a', 0.1), library('b', 0.2, 'spotkania'), library('c', 0.3, 'film')]).length, 2);
  const many = Array.from({ length: 8 }, (_, index) => event(`e${index}`, `${10 + index}:00`, `${10 + index}:30`, {
    category: 'muzyka', ...north(index / 10),
  }));
  const count = planned(many, { interests: ['muzyka'] }).length;
  assert.ok(count > 4 && count <= 6, `punktów: ${count}`);
});

test('nic się nie powtarza: id, tytuł w tym samym miejscu i to samo miejsce stałe', () => {
  const show = (id, start, changes) => event(id, start, `${start.slice(0, 2)}:45`, { title: 'Spektakl', ...changes });
  const count = (...activities) => planned(activities).length;
  assert.equal(count(show('a', '12:00'), show('b', '15:00')), 1, 'ten sam punkt');
  assert.equal(count(show('a', '12:00', { venueName: 'Scena' }), show('b', '15:00', { venueName: 'scena', ...north(0.1) })), 1);
  assert.equal(count(show('a', '12:00'), show('b', '15:00', north(1))), 2, 'nieznane, różne miejsca');
  assert.equal(count(show('a', '12:00'), show('b', '15:00', { title: 'Inny spektakl' })), 2);
  assert.equal(count(place('a', '08:00', '20:00'), place('b', '08:00', '20:00', { category: 'film' })), 1);
  assert.equal(count(event('a', '12:00', '13:00'), event('a', '15:00', '16:00')), 1);
});

test('plan skraca czekanie: miejsce przed wydarzeniem zaczyna się później i trwa dłużej', () => {
  assert.deepEqual(timeline(plan([
    place('b', '10:00', '20:00'), event('a', '18:00', '19:00'),
  ], { from: '12:00' })), ['16:00-17:30 b', '17:30-18:00 buffer', '18:00-19:00 a']);
});

test('zakres dat: najlepszy dzień, przy remisie wcześniejszy, a pogoda dopiero dla wybranego', () => {
  const on = (id, date, changes) => makeTimed(at('12:00', date), at('13:00', date), { id, title: id, ...START, price: FREE, ...changes });
  const activities = [
    on('sobota', DAY, { indoor: false }), on('niedziela', '2026-12-06', { indoor: false }),
    on('poniedzialek', '2026-12-07', { category: 'muzyka', indoor: false }),
  ];
  const asked = [];
  const forecast = (dayParams) => {
    asked.push([dayParams.date, dayParams.dateTo]);
    return weather(dayParams.date === '2026-12-07', { date: dayParams.date });
  };
  const range = (changes) => plan(activities, { dateTo: '2026-12-08', ...changes }, { weather: forecast });

  const tie = range();
  assert.deepEqual([ids(tie), tie.params.date, tie.params.dateTo], [['sobota'], DAY, null]);
  assert.deepEqual(find(tie.warnings, 'DAY_CHOSEN'), { date: DAY, rangeFrom: DAY, rangeTo: '2026-12-08' });
  const music = range({ interests: ['muzyka'] });
  assert.deepEqual([ids(music), music.params.date, music.weather.date], [['poniedzialek'], '2026-12-07', '2026-12-07']);
  assert.deepEqual(asked, [[DAY, null], ['2026-12-07', null]], 'jedno pytanie o pogodę i deszcz nie zmienia dnia');

  assert.equal(find(plan(activities, { dateTo: DAY }).warnings, 'DAY_CHOSEN'), undefined);
  const started = plan(activities, { date: '2026-11-28', dateTo: DAY });
  assert.deepEqual([ids(started), started.params.date], [['sobota'], DAY]);
});

test('zakres bez planu: pierwszy dzień od dziś, a podpowiedź wskazuje też właściwy dzień', () => {
  const far = makeTimed(at('12:00', '2026-12-06'), at('13:00', '2026-12-06'), { ...north(3), price: FREE });
  const result = plan([far], { dateTo: '2026-12-07', maxKm: 2 });
  assert.deepEqual([result.items, result.params.date, result.params.dateTo], [[], DAY, null]);
  assert.deepEqual(codes(result.warnings), ['EMPTY_PLAN']);
  const { suggestions } = find(result.warnings, 'EMPTY_PLAN');
  assert.deepEqual(suggestions, [{ code: 'INCREASE_MAX_KM', params: { date: '2026-12-06', maxKm: 4 } }]);
  const changed = validateParams({ ...result.params, ...suggestions[0].params }, { now: NOW });
  assert.equal(buildPlan({ activities: [far], params: changed, now: NOW }).items.length, 3);

  const past = plan([far], { date: '2026-11-01', dateTo: '2026-11-05' });
  assert.equal(past.params.date, '2026-11-01');
  assert.equal(plan([], { date: '2026-11-28', dateTo: DAY }).params.date, '2026-12-01');
});

test('pusty plan podpowiada tylko zmiany, które naprawdę pomagają', () => {
  const suggestionsFor = (activity, changes, options) => {
    const result = plan(activity ? [activity] : [], changes, options);
    assert.deepEqual([result.items, result.totalKnownCost, result.planB], [[], 0, null]);
    return find(result.warnings, 'EMPTY_PLAN').suggestions.map(({ code, params: changed }) => [code, changed]);
  };
  const basic = event('a', '12:00', '13:00', { price: paid(30) });
  assert.deepEqual(suggestionsFor(null, { budget: 10, maxKm: 1 }), []);
  assert.deepEqual(suggestionsFor(basic, { budget: 10, maxKm: 1 }), [['REMOVE_BUDGET', { budget: null }]]);
  assert.deepEqual(suggestionsFor(basic, { indoorOnly: true }), [['ALLOW_OUTDOOR', { indoorOnly: false }]]);
  assert.deepEqual(suggestionsFor({ ...basic, ...north(3) }, { maxKm: 2 }), [['INCREASE_MAX_KM', { maxKm: 4 }]]);
  assert.deepEqual(suggestionsFor({ ...basic, ...north(9) }, { maxKm: 2 }), [['INCREASE_MAX_KM', { maxKm: null }]]);
  assert.deepEqual(suggestionsFor(basic, { from: '11:00', to: '12:00' }), [['LONGER_WINDOW', { to: '14:00' }]]);
  assert.deepEqual(suggestionsFor(basic, { from: '08:00', to: '10:00' }), [['LONGER_WINDOW', { to: '23:59' }]]);
  assert.deepEqual(suggestionsFor(basic, { from: '13:00' }), [['LONGER_WINDOW', { from: '11:00' }]]);
  assert.deepEqual(suggestionsFor(basic, { from: '20:00' }), [['LONGER_WINDOW', { from: '00:00', to: '23:59' }]]);
  assert.deepEqual(suggestionsFor(basic, { date: '2026-12-03' }), [['OTHER_DAY', { date: DAY }]]);
  assert.deepEqual(suggestionsFor(basic, {}, { excludeIds: ['a'] }), [['RESTORE_EXCLUDED', {}]]);
  assert.deepEqual(suggestionsFor(basic, { budget: 10, indoorOnly: true }), [], 'jedna zmiana nie wystarczy');
  const barrier = { ...basic, access: { ...basic.access, stepFree: false, sourceUrl: 'https://a.example/d' } };
  assert.deepEqual(suggestionsFor(barrier, { stepFree: true }), [], 'nie namawiamy do rezygnacji z dostępności');
});

test('wśród 1000 kandydatów rzadkie zainteresowanie nie ginie, a wyszukiwanie jest szybkie', () => {
  const clock = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  const concerts = Array.from({ length: 999 }, (_, index) => {
    const start = 12 * 60 + (index % 60) * 5;
    return event(`k${index}`, clock(start), clock(start + 90), { category: 'muzyka', ...north((index % 50) / 25) });
  });
  const theatre = event('teatr', '18:00', '20:00', { category: 'teatr', price: {}, ...north(12) });
  const interests = ['muzyka', 'teatr'];
  const started = performance.now();
  const result = plan([...concerts, theatre], { from: '11:00', interests });
  const elapsed = performance.now() - started;
  assert.ok(ids(result).includes('teatr') && ids(result).length > 1);
  assert.ok(elapsed < 3000, `${Math.round(elapsed)} ms`);

  // Z ruchem (17:00–19:00) zgadza się tylko jeden, drogi i odległy koncert.
  const blocked = Array.from({ length: 998 }, (_, index) => (
    event(`z${index}`, '17:30', '18:30', { category: 'muzyka', ...north((index % 50) / 25) })
  ));
  const only = event('jedyny', '20:30', '21:55', { category: 'muzyka', price: paid(40), ...north(9) });
  const sport = event('ruch', '17:00', '19:00', { category: 'sport_ruch', price: paid(10) });
  assert.deepEqual(planned([...blocked, only, sport], {
    from: '14:00', budget: 50, interests: ['muzyka', 'sport_ruch'],
  }), ['ruch', 'jedyny']);
});

test('filtry są te same co w /api/activities, a dane wejściowe się nie zmieniają', () => {
  const activities = regulationActivities();
  const query = regulationParams();
  const before = structuredClone({ activities, query });
  const listed = filterActivities(activities, query, { now: NOW, interestMode: 'boost' }).map(({ id }) => id);
  const result = buildPlan({ activities, params: query, now: NOW });
  assert.ok(ids(result).every((id) => listed.includes(id)));
  for (const item of result.items.filter(({ type }) => type === 'activity')) {
    assert.deepEqual(item.activity, activities.find(({ id }) => id === item.id));
  }
  assert.deepEqual({ activities, query }, before);
});
