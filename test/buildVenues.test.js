/** Odpowiedzi Overpass w tym pliku są zmyślone i służą tylko testom dopasowania. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyVenue } from '../server/core/geocode.js';
import { validateVenues } from '../server/core/places.js';
import { buildQuery, buildVenues, matchVenue, VENUES } from '../scripts/build-venues.js';
import { makeActivity } from './helpers.js';

const node = (id, tags, lat = 54.35, lon = 18.65) => ({ type: 'node', id, lat, lon, tags });
const way = (id, tags, lat = 54.36, lon = 18.66) => ({ type: 'way', id, center: { lat, lon }, tags });
const venue = (fields) => ({
  id: 'test', name: 'GAK Test', address: 'ul. Testowa 5, Gdańsk',
  osmAddress: { street: 'Testowa', housenumber: '5' }, osmNames: ['Test'], ...fields,
});

test('lista miejsc: unikalne id, bez miejsc, których nie wolno dopasować', () => {
  assert.equal(new Set(VENUES.map(({ id }) => id)).size, VENUES.length);
  const names = VENUES.flatMap(({ name, aliases = [] }) => [name, ...aliases]).join('\n');
  for (const excluded of ['Stary Chełm', 'Biblioteka na Wyspie', 'Ratusz Staromiejski i', 'Uczniowska']) {
    assert.ok(!names.includes(excluded), excluded);
  }
});

test('jedno zapytanie: dokładny adres albo, bez adresu, dokładna nazwa każdego miejsca', () => {
  const query = buildQuery();
  assert.match(query, /^\[out:json\]\[timeout:25\]\[bbox:[\d.,]+\];/);
  assert.match(query, /out tags center;$/);
  assert.doesNotMatch(query, /~/, 'bez wzorców, tylko dokładne wartości');
  for (const { osmAddress, osmNames } of VENUES) {
    if (osmAddress) {
      assert.ok(query.includes(`["addr:street"="${osmAddress.street}"]["addr:housenumber"="${osmAddress.housenumber}"]`));
    } else {
      for (const name of osmNames) assert.ok(query.includes(`["name"="${name}"]`), name);
    }
  }
});

test('adres i nazwa: wygrywa jedyny obiekt z nazwą, a bez nazwy jedyny obiekt pod adresem', () => {
  const named = node(1, { name: 'Dom Kultury Test', 'addr:street': 'Testowa', 'addr:housenumber': '5' });
  const building = way(2, { building: 'yes', 'addr:street': 'Testowa', 'addr:housenumber': '5' });
  assert.equal(matchVenue(venue(), [named, building]).element, named);
  assert.equal(matchVenue(venue(), [building]).element, building);
  // Ulica z przedrostkiem w OSM i numer z inną wielkością litery.
  const prefixed = node(3, { name: 'Test', 'addr:street': 'Aleja Testowa', 'addr:housenumber': '5a' });
  assert.equal(matchVenue(venue({ osmAddress: { street: 'Testowa', housenumber: '5A' } }), [prefixed]).element, prefixed);
});

test('niejednoznaczne albo brakujące miejsca zostają bez wyniku i z opisem', () => {
  const at = (id, tags = {}) => node(id, { 'addr:street': 'Testowa', 'addr:housenumber': '5', ...tags });
  const cases = [
    [[at(1, { name: 'Test A' }), at(2, { name: 'Test B' })], /kilka obiektów/],
    [[at(1), at(2)], /żaden z nazwą/],
    [[node(1, { name: 'Test', 'addr:street': 'Inna', 'addr:housenumber': '5' })], /brak obiektu OSM pod tym adresem/],
    [[{ type: 'way', id: 9, tags: { name: 'Test', 'addr:street': 'Testowa', 'addr:housenumber': '5' } }], /brak obiektu/],
  ];
  for (const [elements, problem] of cases) {
    const result = matchVenue(venue(), elements);
    assert.equal(result.element, null);
    assert.match(result.problem, problem);
  }
  const byName = venue({ address: null, osmAddress: null, osmNames: ['Ratusz'] });
  assert.match(matchVenue(byName, [node(1, { name: 'Ratusz' }), node(2, { name: 'Ratusz Nowy' })]).problem, /kilka/);
  assert.match(matchVenue(byName, []).problem, /brak obiektu OSM o tej nazwie/);
});

test('wynik: współrzędne i link do obiektu OSM, adres z OSM tylko gdy źródło go nie podaje', () => {
  const definitions = [
    venue(),
    venue({ id: 'ratusz', name: 'NCK – Ratusz', address: null, osmAddress: null, osmNames: ['Ratusz Staromiejski'] }),
    venue({ id: 'brak', name: 'GAK Brak', osmAddress: { street: 'Nieznana', housenumber: '1' } }),
  ];
  const response = { elements: [
    way(10, { name: 'Test', 'addr:street': 'Testowa', 'addr:housenumber': '5' }, 54.1, 18.1),
    node(20, { name: 'Ratusz Staromiejski', 'addr:street': 'Korzenna', 'addr:housenumber': '33/35' }, 54.2, 18.2),
  ] };
  const { venues, report } = buildVenues(response, definitions);
  assert.deepEqual(venues.map(({ lat, lon, sourceUrl }) => [lat, lon, sourceUrl]), [
    [54.1, 18.1, 'https://www.openstreetmap.org/way/10'],
    [54.2, 18.2, 'https://www.openstreetmap.org/node/20'],
    [null, null, null],
  ]);
  assert.equal(venues[0].address, 'ul. Testowa 5, Gdańsk');
  assert.equal(venues[1].address, 'ul. Korzenna 33/35, Gdańsk');
  assert.deepEqual(report, ['GAK Brak: brak obiektu OSM pod tym adresem']);
  for (const { type, indoor, access } of venues) {
    assert.equal(type, null);
    assert.equal(indoor, null);
    assert.ok(Object.values(access).every((value) => value === null));
  }
  validateVenues(venues.slice(0, 2));
  assert.throws(() => buildVenues({}), /elements/);
});

test('rekordy NCK łączą się z miejscem po nazwie lub nazwie sali', () => {
  const ratusz = VENUES.find(({ id }) => id === 'nck-ratusz-staromiejski');
  const { venues } = buildVenues({ elements: [node(20, { name: 'Ratusz Staromiejski' }, 54.2, 18.2)] }, [ratusz]);
  for (const venueName of ['NCK – Ratusz Staromiejski', 'NCK – Ratusz Staromiejski, Sala Mieszczańska']) {
    const located = applyVenue(makeActivity({ venueName }), venues);
    assert.equal(located.venueId, 'nck-ratusz-staromiejski', venueName);
    assert.deepEqual([located.lat, located.lon], [54.2, 18.2]);
  }
  const both = applyVenue(makeActivity({ venueName: 'NCK – Ratusz Staromiejski i NCK – Centrum św. Jana' }), venues);
  assert.equal(both.venueId, null);
});
