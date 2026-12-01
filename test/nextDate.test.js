import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findNextDate } from '../server/core/nextDate.js';
import { validateParams } from '../server/core/params.js';
import { makeActivity, makeTimed } from './helpers.js';

const now = new Date('2026-12-01T10:00:00Z'); // wtorek, 11:00 w Warszawie
const params = (overrides = {}) => validateParams({ date: '2026-12-05', ...overrides }, { now });

test('pusty dzień: najbliższy termin to pierwszy kolejny dzień z wydarzeniem pasującym do filtrów', () => {
  const items = [
    makeTimed('2026-12-08T18:00:00+01:00', null, { id: 'wtorek-drogi', price: { free: false, min: 80, max: 80 } }),
    makeTimed('2026-12-09T18:00:00+01:00', null, { id: 'sroda' }),
    makeTimed('2026-12-09T10:00:00+01:00', null, { id: 'sroda-rano' }),
    makeTimed('2026-12-12T18:30:00+01:00', null, { id: 'sobota' }),
  ];
  const next = findNextDate(items, params({ from: '17:00', to: '21:00', budget: 50 }), { now });
  assert.equal(next.date, '2026-12-09');
  assert.deepEqual(next.items.map(({ id }) => id), ['sroda']);
  assert.equal(next.searchedFrom, '2026-12-06');
});

test('szuka po końcu zakresu dat i pomija otwarte miejsca stałe', () => {
  const place = makeActivity({
    id: 'muzeum', kind: 'place', dateStart: null,
    openingHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '10:00', close: '18:00' })),
  });
  const items = [place, makeTimed('2026-12-07T12:00:00+01:00', null, { id: 'w-zakresie' }),
    makeTimed('2026-12-10T12:00:00+01:00', null, { id: 'po-zakresie' })];
  const next = findNextDate(items, params({ dateTo: '2026-12-07' }), { now });
  assert.equal(next.date, '2026-12-10');
  assert.deepEqual(next.items.map(({ id }) => id), ['po-zakresie']);
});

test('brak wydarzeń w sprawdzanym okresie: date null i pusta lista, bez zgadywania', () => {
  const next = findNextDate([makeTimed('2027-03-01T12:00:00+01:00', null)], params(), { now, days: 10 });
  assert.deepEqual(next, { date: null, items: [], total: 0, searchedFrom: '2026-12-06', searchedTo: '2026-12-15' });
  assert.equal(findNextDate([], params(), { now }).date, null);
});
