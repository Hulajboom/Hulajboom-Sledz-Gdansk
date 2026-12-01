import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dedupe } from '../server/core/dedupe.js';
import { haversineKm, transitMinutes, transitUrl, walkMinutes } from '../server/core/geo.js';
import { findDistricts, loadDistricts, loadVenues, validateDistricts, validateVenues } from '../server/core/places.js';
import { makeTimed } from './helpers.js';

const A = { lat: 54.35, lon: 18.65 };
const B = { lat: 54.36, lon: 18.65 };

test('odległość i czasy: wzór, zaokrąglenie w górę do 5 minut i ten sam punkt', () => {
  assert.ok(Math.abs(haversineKm(A, B) - 1.112) < 0.001);
  assert.equal(haversineKm(A, A), 0);
  assert.equal(walkMinutes(0), 0);
  assert.equal(transitMinutes(0), 0);
  assert.equal(walkMinutes(0.001), 5);
  assert.equal(walkMinutes(1), 20); // 17,3 min
  assert.equal(walkMinutes(1, 3), 30); // 26 min
  assert.equal(walkMinutes(1.5 / 1.3), 20); // dokładnie 20 min
  assert.equal(transitMinutes(3), 25); // 10 + 13 min
  assert.equal(transitMinutes(4.5 / 1.3), 25); // dokładnie 25 min
});

test('link do trasy komunikacją', () => {
  assert.equal(
    transitUrl(A, B),
    'https://www.google.com/maps/dir/?api=1&origin=54.35,18.65&destination=54.36,18.65&travelmode=transit',
  );
});

test('brakujące i niepoprawne dane dają null', () => {
  for (const point of [null, undefined, {}, { lat: null, lon: null }, { lat: '54', lon: '18' }, { lat: 91, lon: 0 }]) {
    assert.equal(haversineKm(A, point), null);
    assert.equal(haversineKm(point, A), null);
    assert.equal(transitUrl(A, point), null);
  }
  for (const distance of [null, undefined, Number.NaN, -1, Infinity, '1']) {
    assert.equal(walkMinutes(distance), null);
    assert.equal(transitMinutes(distance), null);
  }
  for (const speed of [0, -1, null, Number.NaN]) assert.equal(walkMinutes(1, speed), null);
});

test('districts.json: 35 dzielnic, wymagane nazwy potoczne i obiekt OSM przy każdym punkcie', async () => {
  const districts = await loadDistricts();
  assert.equal(districts.filter(({ kind }) => kind === 'official').length, 35);
  for (const name of ['Zaspa', 'Morena', 'Orunia', 'Przymorze', 'Wrzeszcz', 'Oliwa', 'Stare Miasto']) {
    assert.equal(findDistricts(districts, name).length, 1, name);
  }
  for (const { name, lat, lon, sourceUrl } of districts) {
    if (lat === null) continue;
    assert.match(sourceUrl, /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/\d+$/, name);
    assert.ok(lat > 54.27 && lat < 54.47 && lon > 18.42 && lon < 18.96, name);
  }
  for (const { name, covers, pointFrom, lat, sourceUrl } of districts.filter((item) => item.covers)) {
    const main = districts.find(({ id }) => id === pointFrom);
    assert.ok(covers.includes(pointFrom), name);
    assert.deepEqual([lat, sourceUrl], [main.lat, main.sourceUrl], name);
  }
});

test('wyszukiwanie dzielnic: bez znaków diakrytycznych, najpierw dokładne nazwy', async () => {
  const districts = await loadDistricts();
  const names = (query) => findDistricts(districts, query).map(({ name }) => name);
  assert.deepEqual(names(' ZABIANKA '), ['Żabianka']);
  assert.deepEqual(names('morena'), ['Piecki-Migowo']);
  assert.deepEqual(names('Orunia – Święty Wojciech – Lipce'), ['Orunia-Św. Wojciech-Lipce']);
  assert.deepEqual(names('wrzeszcz d'), ['Wrzeszcz Dolny']);
  for (const query of ['', '  ', 'za', 'nie ma takiej', '%']) assert.deepEqual(names(query), [], query);
});

test('validateDistricts i validateVenues wskazują niepoprawny wpis', async () => {
  const district = {
    id: 'a', name: 'A', aliases: [], kind: 'official', ...A, sourceUrl: 'https://www.openstreetmap.org/node/1',
  };
  const missing = { ...district, lat: null, lon: null, sourceUrl: null };
  assert.equal(validateDistricts([missing])[0], missing);
  for (const change of [
    { id: 'Zła nazwa' }, { name: '' }, { aliases: null }, { kind: 'x' }, { lat: '54' }, { lat: null }, { lat: 99 },
    { sourceUrl: null }, { sourceUrl: 'javascript:x' }, { covers: ['a', 'brak'], pointFrom: 'a' },
  ]) assert.throws(() => validateDistricts([{ ...district, ...change }]), /districts\.json: niepoprawny wpis 1/);
  assert.throws(() => validateDistricts([district, district]), /wpis 2 \(a\), pole: id/);
  assert.throws(() => validateDistricts({}), /oczekiwano tablicy/);

  const access = { stepFree: true, elevator: null, accessibleToilet: null, inductionLoop: null, sourceUrl: 'https://x.example/' };
  const venue = {
    id: 'a', name: 'A', aliases: ['B'], address: null, ...A, type: null, indoor: null, access, sourceUrl: 'https://x.example/a',
  };
  assert.equal(validateVenues([venue])[0], venue);
  for (const change of [
    { address: 5 }, { type: '' }, { indoor: 'tak' }, { sourceUrl: null }, { access: null },
    { access: { ...access, sourceUrl: null } }, { access: { ...access, elevator: 1 } }, { access: {} }, { lat: undefined },
  ]) assert.throws(() => validateVenues([{ ...venue, ...change }]), /venues\.json: niepoprawny wpis 1/);
  assert.ok(Array.isArray(await loadVenues()));
});

const START = '2026-12-05T18:00:00+01:00';
const sourceB = { name: 'Źródło B', url: 'https://b.example/wydarzenie/1' };
/** Para tych samych wydarzeń z dwóch źródeł z podanymi zmianami. */
const pair = (first = {}, second = {}, common = {}) => [
  makeTimed(START, null, { id: 'a', venueName: 'Klub Przykład', ...common, ...first }),
  makeTimed(START, null, { id: 'b', venueName: 'Klub Przykład', source: sourceB, ...common, ...second }),
];

test('łączy to samo wydarzenie i dodaje drugi link bez powtórzeń', () => {
  const [a, b] = pair({ title: 'Koncert „Zima”!' }, { title: 'KONCERT – Zima', start: '2026-12-05T17:00:00Z' });
  const again = { ...b, id: 'c', alsoIn: [{ name: 'X', url: a.source.url }, { name: 'X', url: 'https://x.example/1' }] };
  const result = dedupe([b, again, a]);
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'a');
  assert.deepEqual(result[0].alsoIn, [
    { name: 'Źródło B', url: sourceB.url }, { name: 'X', url: 'https://x.example/1' },
  ]);
});

test('nie łączy innych godzin, dni, tytułów, rodzajów ani miejsc', () => {
  for (const second of [
    { start: '2026-12-05T20:00:00+01:00' }, { start: '2026-12-06T18:00:00+01:00' }, { start: null }, { title: 'Inny tytuł' },
    { kind: 'place' }, { venueName: 'Inny klub' },
  ]) assert.equal(dedupe(pair({}, second)).length, 2, JSON.stringify(second));
  assert.equal(dedupe(pair({ venueId: 'a' }, { venueId: 'b' })).length, 2);
  assert.equal(dedupe(pair({ address: 'ul. Testowa 1' }, { address: 'ul. Testowa 2' })).length, 2);
  assert.equal(dedupe(pair({ address: 'ul. Testowa 1, Gdańsk' }, { address: 'ul. Testowa 1, Sopot' })).length, 2);
  assert.equal(dedupe(pair(A, B)).length, 2);
  assert.equal(dedupe(pair({}, {}, { title: '!!!' })).length, 2);
});

test('dwa razy null albo ogólna nazwa miejsca to jeszcze nie to samo', () => {
  assert.equal(dedupe(pair({}, {}, { venueName: null })).length, 2);
  for (const venueName of ['Gdańsk', 'online', 'Biblioteka', '---']) {
    assert.equal(dedupe(pair({}, {}, { venueName })).length, 2, venueName);
  }
  assert.equal(dedupe(pair({}, {}, { start: null, dateStart: null })).length, 2);
});

test('miejsce potwierdza id, pełny adres albo bliski punkt', () => {
  const none = { venueName: null };
  assert.equal(dedupe(pair({ venueId: 'a' }, { venueId: 'a' }, none)).length, 1);
  assert.equal(dedupe(pair({ address: 'ul. Testowa 1, 80-001 Gdańsk' }, { address: 'Testowa 1' }, none)).length, 1);
  assert.equal(dedupe(pair({ address: 'ul. Testowa' }, { address: 'ul. Testowa' }, none)).length, 2);
  assert.equal(dedupe(pair(A, { lat: A.lat + 0.0003, lon: A.lon }, none)).length, 1);
  assert.equal(dedupe(pair(A, { lat: A.lat + 0.001, lon: A.lon }, none)).length, 2);
});

test('wydarzenia bez godziny łączy tylko między źródłami i przy tych samych datach', () => {
  const dates = { start: null, dateStart: '2026-12-05', dateEnd: '2026-12-20' };
  assert.equal(dedupe(pair({}, {}, dates)).length, 1);
  assert.equal(dedupe(pair({}, { dateEnd: null }, dates)).length, 2);
  assert.equal(dedupe(pair({}, { source: { url: 'https://a.example/wydarzenie/2' } }, dates)).length, 2);
});

test('miejsca stałe łączy po nazwie i adresie albo punkcie, a nie po samej nazwie', () => {
  const place = { kind: 'place', start: null, dateStart: null };
  assert.equal(dedupe(pair({}, {}, place)).length, 2);
  assert.equal(dedupe(pair(A, A, place)).length, 1);
});

test('nie łączy dwóch różnych miejsc przez trzeci rekord', () => {
  const [a, b] = pair({ venueId: 'x' }, { venueId: 'y' });
  const bridge = { ...a, id: 'c', venueId: null, source: { ...a.source, url: 'https://c.example/1' } };
  assert.equal(dedupe([a, b, bridge]).length, 2);
});

test('rekord główny nie zależy od kolejności, a faktów nie mieszamy', () => {
  const [a, b] = pair(
    { price: { free: null } },
    { price: { free: false, min: 20, max: 20 }, description: 'Opis', end: '2026-12-05T20:00:00+01:00' },
  );
  const input = [a, b];
  const copy = structuredClone(input);
  const [result] = dedupe(input);
  assert.deepEqual(dedupe([b, a]), [result]);
  assert.deepEqual(input, copy, 'dane wejściowe bez zmian');
  assert.equal(result.id, 'b');
  assert.deepEqual(result, { ...b, alsoIn: [{ name: a.source.name, url: a.source.url }] });

  const [withoutPhone] = dedupe(pair({ description: 'Opis', phone: null }, { phone: '58 123 45 67' }));
  assert.equal(withoutPhone.id, 'a');
  assert.equal(withoutPhone.phone, null, 'nie ma tego na stronie rekordu głównego');
});

test('dostępność przechodzi w całości, razem ze swoim źródłem i bez sprzeczności', () => {
  const access = { stepFree: true, sourceUrl: 'https://b.example/dostepnosc' };
  const facts = { description: 'Opis', phone: '58 123 45 67', indoor: true };
  const [a, b] = pair(facts, { access });
  assert.deepEqual(dedupe([a, b])[0].access, b.access);
  const conflict = { ...b, id: 'c', access: { ...b.access, stepFree: false } };
  assert.equal(dedupe([a, b, conflict])[0].access.sourceUrl, null);
});
