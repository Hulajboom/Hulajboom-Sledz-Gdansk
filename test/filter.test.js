import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activityCost, filterActivities, isFinished, openIntervals } from '../server/core/filter.js';
import { parseActivityQuery, validateParams } from '../server/core/params.js';
import { makeActivity, makeTimed } from './helpers.js';

const now = new Date('2026-12-01T10:00:00Z'); // wtorek, 11:00 w Warszawie
const DAY = '2026-12-05'; // sobota
const START = { lat: 54.35, lon: 18.65 };
const at = (time, date = DAY) => `${date}T${time}:00+01:00`;

function ids(activities, params = {}, options = {}) {
  const full = validateParams({ date: DAY, ...params }, { now });
  return filterActivities(activities, full, { now, ...options }).map(({ id }) => id);
}

const isIncluded = (activity, params, options) => ids([activity], params, options).length === 1;

test('koszt to najwyższa znana cena, a zero bez free: true jest nieznane', () => {
  const cost = (price) => activityCost(makeActivity({ price }));
  assert.equal(cost({ free: true, min: 0, max: 0 }), 0);
  assert.equal(cost({ free: false, min: 20, max: 40 }), 40);
  assert.equal(cost({ free: false, min: 20 }), 20);
  assert.equal(cost({ max: 15 }), 15);
  for (const price of [{}, { min: 0 }, { min: 0, max: 0 }, { free: false }]) assert.equal(cost(price), null);
});

test('budżet 0 zostawia tylko free: true, a wyższy odrzuca droższe i zachowuje nieznane ceny', () => {
  const items = [
    makeActivity({ id: 'darmowe', price: { free: true, min: 0, max: 0 } }),
    makeActivity({ id: 'nieznane' }),
    makeActivity({ id: 'od-zera', price: { min: 0 } }),
    makeActivity({ id: 'zero', price: { min: 0, max: 0 } }),
    makeActivity({ id: 'przedzial', price: { free: false, min: 20, max: 60 } }),
    makeActivity({ id: 'piecdziesiat', price: { free: false, min: 50, max: 50 } }),
  ];
  assert.deepEqual(ids(items, { budget: 0 }), ['darmowe']);
  assert.deepEqual(ids(items, { budget: 50 }).sort(), ['darmowe', 'nieznane', 'od-zera', 'piecdziesiat', 'zero']);
  assert.equal(ids(items, { budget: null }).length, 6);
  assert.deepEqual(ids(items, { budget: 50 }).slice(0, 2), ['darmowe', 'piecdziesiat'], 'najpierw znane ceny');
});

test('stepFree: true przed null, a false odpada; indoorOnly wymaga true', () => {
  const items = [
    makeActivity({ id: 'a-brak' }),
    makeActivity({ id: 'b-tak', access: { stepFree: true, sourceUrl: 'https://a.example/d' } }),
    makeActivity({ id: 'c-nie', access: { stepFree: false, sourceUrl: 'https://a.example/d' } }),
  ];
  assert.deepEqual(ids(items, { stepFree: true }), ['b-tak', 'a-brak']);
  assert.deepEqual(ids(items, { stepFree: false }), ['a-brak', 'b-tak', 'c-nie']);

  const rooms = [true, false, null].map((indoor) => makeActivity({ id: String(indoor), indoor }));
  assert.deepEqual(ids(rooms, { indoorOnly: true }), ['true']);
});

test('zainteresowania filtrują propozycje, a w planie tylko zmieniają kolejność', () => {
  const items = [
    makeActivity({ id: 'a-film', category: 'film' }),
    makeActivity({ id: 'b-muzyka', category: 'muzyka' }),
    makeActivity({ id: 'c-dzieci', category: 'teatr', audience: ['Dzieci 4+'] }),
  ];
  assert.deepEqual(ids(items, { interests: ['muzyka'] }), ['b-muzyka']);
  assert.deepEqual(ids(items, { interests: ['muzyka'] }, { interestMode: 'boost' }), ['b-muzyka', 'a-film', 'c-dzieci']);
  assert.deepEqual(ids(items, { interests: ['rodzina_dzieci'] }), ['c-dzieci']);
  assert.equal(ids(items, { interests: [] }).length, 3);
});

test('maxKm działa tylko z punktem startu i odrzuca pozycje bez współrzędnych', () => {
  const items = [
    makeActivity({ id: 'blisko', ...START }),
    makeActivity({ id: 'daleko', lat: 54.4, lon: 18.65 }),
    makeActivity({ id: 'bez-punktu' }),
  ];
  assert.deepEqual(ids(items, { start: START, maxKm: 2 }), ['blisko']);
  assert.deepEqual(ids(items, { start: START }), ['blisko', 'daleko', 'bez-punktu']);
  assert.equal(ids(items, { maxKm: 2 }).length, 3);
});

test('odległość i czas dojścia z tempem, a bez punktu null', () => {
  const run = (params) => filterActivities(
    [makeActivity({ id: 'a', lat: 54.36, lon: 18.65 }), makeActivity({ id: 'b' })],
    validateParams({ date: DAY, ...params }, { now }),
    { now },
  ).map(({ distanceKm, walkMin }) => [distanceKm, walkMin]);
  assert.deepEqual(run({ start: START }), [[1.11, 20], [null, null]]);
  assert.deepEqual(run({ start: START, speedKmh: 3 }), [[1.11, 30], [null, null]]);
  assert.deepEqual(run({ start: { lat: 54.36, lon: 18.65 } })[0], [0, 0]);
  assert.deepEqual(run({}), [[null, null], [null, null]]);
});

test('wydarzenie z godzinami musi pokrywać się z oknem', () => {
  const event = makeTimed(at('18:00'), at('20:00'));
  assert.equal(isIncluded(event, { from: '19:00', to: '22:00' }), true);
  assert.equal(isIncluded(event, { from: '12:00', to: '18:01' }), true);
  assert.equal(isIncluded(event, { from: '12:00', to: '18:00' }), false);
  assert.equal(isIncluded(event, { from: '20:00', to: '22:00' }), false);
  assert.equal(isIncluded(event, { date: '2026-12-06' }), false);

  const overnight = makeTimed(at('22:00'), at('02:00', '2026-12-06'));
  assert.equal(isIncluded(overnight, { date: '2026-12-06', from: '01:00', to: '05:00' }), true);
  assert.equal(isIncluded(overnight, { date: '2026-12-06', from: '02:00', to: '05:00' }), false);
  assert.equal(isIncluded(makeTimed(at('23:59'), null), {}), true, 'koniec dnia włącznie');
});

test('bez godziny końca liczy się początek, a 90 minut służy tylko do ukrywania', () => {
  const event = makeTimed(at('18:00'));
  assert.equal(isIncluded(event, { from: '18:00', to: '22:00' }), true);
  assert.equal(isIncluded(event, { from: '18:30', to: '22:00' }), false);
  assert.equal(isIncluded(event, { from: '12:00', to: '18:00' }), false);

  const today = '2026-12-01';
  const recent = makeTimed(at('10:00', today));
  const [shown] = filterActivities([recent], validateParams({}, { now }), { now });
  assert.equal(shown.end, null);
  assert.equal(isIncluded(makeTimed(at('09:30', today)), { date: today }), false);
});

test('wydarzenia bez godziny zostają przy zgodnej dacie, niezależnie od okna', () => {
  const single = makeActivity();
  assert.equal(isIncluded(single, { from: '08:00', to: '09:00' }), true);
  assert.equal(isIncluded(single, { date: '2026-12-06' }), false);

  const exhibition = makeActivity({ dateStart: '2026-11-01', dateEnd: '2027-01-31' });
  assert.equal(isIncluded(exhibition, {}), true);
  assert.equal(isIncluded(exhibition, { date: '2027-01-31' }), true);
  assert.equal(isIncluded(exhibition, { date: '2027-02-01' }), false);
  const openSundays = { ...exhibition, openingHours: [{ day: 0, open: '10:00', close: '16:00' }] };
  assert.equal(isIncluded(openSundays, {}), false);
  assert.equal(isIncluded(openSundays, { date: '2026-12-06' }), true);

  for (const dates of [{ dateStart: null }, { dateStart: null, dateEnd: '2027-01-31' }]) {
    assert.equal(isIncluded(makeActivity(dates), {}), false, JSON.stringify(dates));
  }
});

test('wydarzenie z początkiem i późniejszym dateEnd w kolejne dni nie ma godziny', () => {
  const event = makeTimed(at('18:00'), null, { dateEnd: '2026-12-20' });
  assert.equal(isIncluded(event, { from: '10:00', to: '12:00' }), false);
  assert.equal(isIncluded(event, { date: '2026-12-10', from: '10:00', to: '12:00' }), true);
  assert.equal(isIncluded(event, { date: '2026-12-21' }), false);
});

test('dziś okno zaczyna się teraz, a miniona pora i minione dni nic nie zwracają', () => {
  const today = '2026-12-01';
  const ongoing = makeTimed(at('10:00', today), at('12:00', today));
  assert.equal(isIncluded(ongoing, { date: today }), true);
  assert.equal(isIncluded(ongoing, { date: today, from: '09:00', to: '11:00' }), false);
  assert.equal(isIncluded(makeTimed(at('08:00', today), at('11:00', today)), { date: today }), false);
  assert.equal(isIncluded(makeActivity({ dateStart: today }), { date: today, from: '08:00', to: '10:00' }), false);

  const library = makeActivity({ kind: 'place', dateStart: null, openingHours: [{ day: 2, open: '08:00', close: '11:00' }] });
  assert.equal(isIncluded(library, { date: today }), false);
  assert.equal(isIncluded(makeActivity({ dateStart: '2026-11-30', dateEnd: today }), { date: '2026-11-30' }), false);
  assert.equal(isIncluded(makeActivity({ dateStart: '2026-11-30', dateEnd: today }), { date: '2026-11-30', dateTo: today }), true);
});

test('zakres dat wybiera wydarzenia z każdego dnia i sortuje je według dni', () => {
  const items = [
    makeTimed(at('09:00', '2026-12-07'), null, { id: 'pon' }), makeTimed(at('20:00'), null, { id: 'sob' }),
    makeTimed(at('12:00', '2026-12-06'), null, { id: 'nd' }), makeTimed(at('12:00', '2026-12-08'), null, { id: 'wt' }),
  ];
  assert.deepEqual(ids(items, { dateTo: '2026-12-07' }), ['sob', 'nd', 'pon']);
  assert.deepEqual(ids(items, { dateTo: '2026-12-07', from: '10:00', to: '15:00' }), ['nd']);
});

test('miejsca stałe wymagają godzin otwarcia, także po północy', () => {
  const place = (openingHours) => makeActivity({ kind: 'place', dateStart: null, openingHours });
  const friday = place([{ day: 5, open: '20:00', close: '02:00' }]);
  assert.equal(isIncluded(place(null), {}), false);
  assert.equal(isIncluded(place([{ day: 6, open: '10:00', close: '16:00' }]), { from: '15:00', to: '20:00' }), true);
  assert.equal(isIncluded(place([{ day: 6, open: '10:00', close: '16:00' }]), { from: '16:00', to: '20:00' }), false);
  assert.equal(isIncluded(friday, { from: '01:00', to: '05:00' }), true);
  assert.equal(isIncluded(friday, { from: '02:00', to: '05:00' }), false);
  assert.equal(isIncluded(place([{ day: 6, open: '10:00', close: '24:00' }]), { from: '23:00' }), true);
});

test('openIntervals: noc z poprzedniego dnia, północ i niepoprawne dane', () => {
  const hours = [
    { day: 6, open: '10:00', close: '14:00' }, { day: 5, open: '20:00', close: '02:00' },
    { day: 6, open: '18:00', close: '00:00' }, { day: 5, open: '08:00', close: '24:00' },
  ];
  assert.deepEqual(openIntervals(hours, DAY), [
    { start: 0, end: 120 }, { start: 600, end: 840 }, { start: 1080, end: 1440 },
  ]);
  assert.deepEqual(openIntervals(hours, '2026-12-04'), [{ start: 480, end: 1440 }, { start: 1200, end: 1560 }]);
  assert.deepEqual(openIntervals(null, DAY), []);
  assert.deepEqual(openIntervals(hours, '2026-02-31'), []);
  assert.deepEqual(openIntervals([{ day: 6, open: '10:00', close: '10:00' }, { day: 6, open: 'x', close: '12:00' }], DAY), []);
});

test('święta ustawowe: tygodniowe godziny miejsc i wystaw są nieznane', () => {
  const everyDay = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '10:00', close: '18:00' }));
  // Wigilia, Boże Narodzenie, Nowy Rok, Wielkanoc i Poniedziałek Wielkanocny, Boże Ciało 2027.
  for (const date of ['2026-12-24', '2026-12-25', '2026-12-26', '2027-01-01', '2027-03-28', '2027-03-29', '2027-05-27']) {
    assert.deepEqual(openIntervals(everyDay, date), [], date);
  }
  assert.deepEqual(openIntervals(everyDay, '2026-12-23'), [{ start: 600, end: 1080 }]);
  assert.deepEqual(openIntervals(everyDay, '2027-03-30'), [{ start: 600, end: 1080 }]);
  // Nocne godziny ze święta nie przechodzą na następny dzień.
  const night = [{ day: 4, open: '20:00', close: '02:00' }, { day: 5, open: '20:00', close: '02:00' }];
  assert.deepEqual(openIntervals(night, '2026-12-25'), []);
  assert.deepEqual(openIntervals(night, '2026-12-26'), []);
  assert.deepEqual(openIntervals(night, '2026-12-19'), [{ start: 0, end: 120 }]);

  const params = { date: '2026-12-24', from: '10:00', to: '18:00' };
  const place = makeActivity({ kind: 'place', dateStart: null, openingHours: everyDay });
  const exhibition = makeActivity({ dateStart: '2026-12-01', dateEnd: '2027-01-31', openingHours: everyDay });
  const concert = makeTimed('2026-12-24T16:00:00+01:00');
  assert.equal(isIncluded(place, params), false);
  assert.equal(isIncluded(exhibition, params), false);
  assert.equal(isIncluded(concert, params), true, 'wydarzenie z własną godziną nadal się odbywa');
  assert.equal(isIncluded(place, { ...params, date: '2026-12-23' }), true);
});

test('okno działa w dniach zmiany czasu', () => {
  const spring = new Date('2026-03-20T10:00:00Z');
  const run = (event, params, when) => (
    filterActivities([event], validateParams(params, { now: when }), { now: when }).length
  );
  const early = makeTimed('2026-03-29T03:15:00+02:00', '2026-03-29T03:45:00+02:00');
  assert.equal(run(early, { date: '2026-03-29', from: '02:30', to: '04:00' }, spring), 1);
  assert.equal(run(early, { date: '2026-03-29', from: '01:00', to: '03:10' }, spring), 0);
  const second = makeTimed('2026-10-25T02:30:00+01:00', '2026-10-25T02:45:00+01:00');
  const autumn = new Date('2026-10-20T10:00:00Z');
  assert.equal(run(second, { date: '2026-10-25', from: '01:00', to: '02:50' }, autumn), 1);
});

test('isFinished: każda reguła i granice', () => {
  const finished = (activity, time) => isFinished(activity, new Date(time));
  const timed = makeTimed(at('18:00'), at('20:00'));
  assert.equal(finished(timed, at('19:59')), false);
  assert.equal(finished(timed, at('20:00')), true);
  const open = makeTimed(at('18:00'));
  assert.equal(finished(open, at('19:29')), false);
  assert.equal(finished(open, at('19:30')), true);
  assert.equal(finished({ ...open, dateEnd: DAY }, at('19:30')), true);
  assert.equal(finished({ ...open, dateEnd: '2026-12-20' }, at('19:30', '2026-12-20')), false);
  assert.equal(finished({ ...open, dateEnd: '2026-12-20' }, at('00:00', '2026-12-21')), true);
  assert.equal(finished(makeActivity(), '2026-12-05T22:59:59Z'), false);
  assert.equal(finished(makeActivity(), '2026-12-05T23:00:00Z'), true);
  assert.equal(finished(makeActivity({ dateStart: null, dateEnd: '2026-12-01' }), at('10:00')), true);
  assert.equal(finished(makeActivity({ dateStart: null }), at('10:00')), false);
  assert.equal(finished(makeActivity({ kind: 'place' }), at('10:00', '2030-01-01')), false);
});

test('kolejność jest stała: rodzaj, odległość co 0,5 km, godzina, tytuł', () => {
  const hours = [{ day: 6, open: '08:00', close: '20:00' }];
  const items = [
    makeActivity({ id: 'miejsce', kind: 'place', dateStart: null, openingHours: hours, ...START }),
    makeActivity({ id: 'bez-godziny', ...START }),
    makeTimed(at('12:00'), null, { id: 'bez-punktu' }),
    makeTimed(at('10:00'), null, { id: 'daleko', lat: 54.37, lon: 18.65 }),
    makeTimed(at('18:00'), null, { id: 'najblizej', ...START }),
    makeTimed(at('16:00'), null, { id: 'obok', lat: 54.352, lon: 18.65 }),
    makeTimed(at('16:00'), null, { id: 'obok-z', title: 'Żeglarze', lat: 54.352, lon: 18.65 }),
    makeTimed(at('16:00'), null, { id: 'obok-a', title: 'Ąkcja', lat: 54.352, lon: 18.65 }),
  ];
  const expected = ['obok-a', 'obok', 'obok-z', 'najblizej', 'daleko', 'bez-punktu', 'bez-godziny', 'miejsce'];
  const params = { start: START };
  assert.deepEqual(ids(items, params), expected);
  assert.deepEqual(ids([...items].reverse(), params), expected);
});

test('validateParams uzupełnia domyślne wartości i odrzuca niepoprawne', () => {
  assert.deepEqual(validateParams({ nieznane: 1 }, { now }), {
    date: '2026-12-01', dateTo: null, from: '00:00', to: '23:59', start: null, budget: null, interests: [],
    speedKmh: 4.5, maxWalkMin: null, maxKm: null, stepFree: false, indoorOnly: false,
  });
  assert.deepEqual(
    validateParams({ start: { label: ' <b>Dom</b> ', ...START, inne: 1 }, interests: ['film', 'film'] }, { now }).start,
    { label: 'Dom', ...START },
  );
  for (const input of [
    null, [], 'tekst', { date: '2026-02-31' }, { date: null }, { date: '1999-01-01' }, { date: DAY, dateTo: '2026-12-04' },
    { date: DAY, dateTo: '2027-01-05' }, { from: '9:00' }, { to: '24:00' }, { from: '12:00', to: '12:00' },
    { from: '20:00', to: '02:00' }, { budget: '50' }, { budget: -1 }, { budget: Number.NaN }, { budget: Infinity },
    { interests: 'film' }, { interests: ['sport'] }, { interests: null }, { speedKmh: 5 }, { speedKmh: '3' }, { maxWalkMin: 1.5 },
    { maxKm: 0 }, { maxKm: 101 }, { stepFree: 'false' }, { indoorOnly: 0 }, { start: START.lat }, { start: { lat: 91, lon: 18 } },
    { start: { lat: '54', lon: '18' } }, { start: { ...START, label: 5 } }, { start: { ...START, label: 'x'.repeat(121) } },
  ]) {
    assert.throws(() => validateParams(input, { now }), { status: 400, code: 'INVALID_PARAM' }, JSON.stringify(input));
  }
  const range = validateParams({ date: DAY, dateTo: '2027-01-04' }, { now });
  assert.equal(range.dateTo, '2027-01-04');
});

test('parseActivityQuery zamienia tekst na parametry', () => {
  assert.deepEqual(
    parseActivityQuery({
      date: DAY, dateTo: '2026-12-06', from: '12:00', to: '20:00', lat: '54.35', lon: '18.65', maxKm: '2.5', budget: '0',
      interests: 'muzyka, sport_ruch', indoorOnly: 'false', stepFree: '1', speed: '3', limit: '5', inne: 'x',
    }, { now }),
    {
      params: {
        date: DAY, dateTo: '2026-12-06', from: '12:00', to: '20:00', start: { label: null, ...START }, budget: 0,
        interests: ['muzyka', 'sport_ruch'], speedKmh: 3, maxWalkMin: null, maxKm: 2.5, stepFree: true, indoorOnly: false,
      },
      limit: 5,
    },
  );
  assert.equal(parseActivityQuery({}, { now }).limit, 60);
  assert.deepEqual(parseActivityQuery({ interests: '' }, { now }).params.interests, []);
});
