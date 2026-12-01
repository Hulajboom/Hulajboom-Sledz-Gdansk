import assert from 'node:assert/strict';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { HttpError, RobotsDisallowedError } from '../server/core/errors.js';
import { applyVenue, createActivityGeocoder, createUserGeocoder } from '../server/core/geocode.js';
import { activityTarget, isSameBuilding, matchingHits, queryTarget, singleHit } from '../server/core/geocodeMatch.js';
import { createHttp } from '../server/core/http.js';
import { makeActivity, makeClock, makeFetch, makeLogger, makeTempDir, silentLogger } from './helpers.js';

const now = new Date('2026-12-01T10:00:00Z');
const POINT = { lat: 54.35, lon: 18.65 };
const districts = [
  { id: 'oliwa', name: 'Oliwa', aliases: ['Stara Oliwa'], kind: 'official', ...POINT, sourceUrl: 'https://www.openstreetmap.org/node/1' },
  { id: 'zaspa', name: 'Zaspa', aliases: [], kind: 'colloquial', lat: null, lon: null, sourceUrl: null },
];
const isDistrict = (text) => ['Oliwa', 'Zaspa'].includes(text);

/** Zmyślony wynik w formacie Nominatim. */
function result({ address = {}, ...fields } = {}) {
  return {
    osm_type: 'node', osm_id: 1, lat: String(POINT.lat), lon: String(POINT.lon),
    category: 'amenity', type: 'arts_centre', name: 'Klub Przykład',
    ...fields,
    address: { road: 'Testowa', house_number: '11A', city: 'Gdańsk', country_code: 'pl', ...address },
  };
}

/** Klient, który zapisuje zapytania i zwraca albo rzuca podane odpowiedzi. */
function makeHttp(...responses) {
  const queries = [];
  return {
    queries,
    async getJson(url, options) {
      queries.push(new URL(url).searchParams.get('q'));
      assert.equal(options.ttlMs, 0, 'zapytania nie trafiają do ogólnego cache');
      const response = responses[Math.min(queries.length, responses.length) - 1];
      if (response instanceof Error) throw response;
      return response;
    },
  };
}

function makeGeocoder(http, options = {}) {
  return createActivityGeocoder({ http, venues: [], districts, logger: silentLogger, ...options });
}

const hits = (text, ...results) => matchingHits(results, queryTarget(text, isDistrict));

test('pełny adres wymaga tego samego numeru, ulicy i miasta', () => {
  for (const text of ['ul. Testowa 11a', 'Testowa 11 A, Gdańsk', 'ul. Testowa 11A, 80-001 Gdańsk', 'Testowa 11a, Oliwa, sala 5']) {
    assert.equal(hits(text, result()).length, 1, text);
  }
  for (const address of [
    { house_number: '11' }, { house_number: undefined }, { road: 'Testowa Boczna' }, { road: undefined },
    { city: 'Sopot' }, { city: undefined }, { country_code: 'de' },
  ]) assert.deepEqual(hits('ul. Testowa 11a', result({ address })), [], JSON.stringify(address));
  assert.deepEqual(hits('ul. Testowa 11a', result({ lat: '52.2', lon: '21.0' })), [], 'poza granicami miasta');
  assert.deepEqual(hits('ul. Testowa 11a', result({ lat: '', lon: null })), []);
  assert.deepEqual(hits('ul. Testowa 11a', null, {}, result({ osm_type: '../x' })), []);
});

test('miasto z adresu: Sopot i Gdynia tylko wtedy, gdy podaje je źródło', () => {
  const sopot = result({ lat: '54.44', lon: '18.56', address: { city: 'Sopot' } });
  assert.equal(hits('Testowa 11a, 81-700 Sopot', sopot).length, 1);
  assert.equal(hits('Testowa 11a', sopot).length, 0);
  for (const text of ['Testowa 11a, Warszawa', 'Testowa 11a, 00-001 Warszawa', 'Testowa 11a, Gdańsk i Sopot', 'Testowa 11a, Inna 5']) {
    const target = queryTarget(text, isDistrict);
    assert.notEqual(target?.kind, 'address', text);
  }
});

test('nazwy ulic: tytuły, inicjały i nazwiska, ale bez dopasowań do podobnych ulic', () => {
  const same = (text, road) => hits(text, result({ address: { road, house_number: '5' } })).length === 1;
  assert.ok(same('al. Grunwaldzka 5', 'Grunwaldzka'));
  assert.ok(same('ul. gen. Testowskiego 5', 'Generała Testowskiego'));
  assert.ok(same('ul. J. Testowskiego 5', 'Jana Testowskiego'));
  assert.ok(same('ul. Testowskiego 5', 'Jana Testowskiego'));
  assert.ok(same('3 Maja 5', '3 Maja'));
  assert.ok(same('pl. Testowy 5', 'Plac Testowy'));
  assert.ok(!same('ul. K. Testowskiego 5', 'Jana Testowskiego'));
  assert.ok(!same('ul. Grobla 5', 'Długa Grobla'));
  assert.ok(!same('ul. Długa 5', 'Długa Grobla'));
  assert.ok(!same('ul. Testowa 5', 'Plac Testowa'));
  assert.ok(!same('ul. Testowskiego 5', 'Plac Testowskiego'));
});

test('miejsce wymaga dokładnej nazwy i obiektu, a nie ulicy, dzielnicy ani miasta', () => {
  assert.equal(hits('klub przyklad', result()).length, 1);
  assert.equal(hits('Klub Przykład w Gdańsku', result()).length, 1);
  assert.equal(hits('Klub Przykład', result({ name: 'Inny', namedetails: { alt_name: 'X;Klub Przykład' } })).length, 1);
  assert.equal(hits('Klub Przykład', result({ category: 'place', type: 'square' })).length, 1);
  assert.equal(hits('Klub Przykład', result({ name: 'Klub Przykład 2' })).length, 0);
  for (const category of ['highway', 'boundary', 'place', 'landuse', undefined]) {
    assert.equal(hits('Klub Przykład', result({ category, type: 'x' })).length, 0, String(category));
  }
  for (const text of ['Biblioteka', 'Teatr', 'online', 'Gdańsk', 'abc']) assert.equal(queryTarget(text, isDistrict), null, text);
});

test('kilka odległych wyników jest niejednoznaczne, a bliskie to jeden punkt', () => {
  const at = (id, lat) => ({ ...POINT, lat, osmUrl: `https://www.openstreetmap.org/node/${id}` });
  assert.equal(singleHit([]), null);
  assert.equal(singleHit([at(2, 54.35), at(1, 54.3505)]).osmUrl, 'https://www.openstreetmap.org/node/1');
  assert.equal(singleHit([at(1, 54.35), at(2, 54.36)]), null);
});

test('pipeline: cache trafień i braków, jedno zapytanie na miejsce i wygasanie braku', async (t) => {
  const cacheFile = path.join(await makeTempDir(t), 'geocode.json');
  const activities = [
    makeActivity({ id: 'a', address: 'ul. Testowa 11a' }), makeActivity({ id: 'b', address: 'Testowa 11A, Gdańsk' }),
    makeActivity({ id: 'c', venueName: 'Klub Nieznany' }), makeActivity({ id: 'd' }),
    makeActivity({ id: 'e', address: 'ul. Testowa 11a', lat: 54.4, lon: 18.6 }),
  ];
  const input = structuredClone(activities);
  const first = makeHttp([result()], []);
  const located = await makeGeocoder(first, { cacheFile }).locate(activities, { now });
  assert.deepEqual(located.activities.map(({ lat }) => lat), [54.35, 54.35, null, null, 54.4]);
  assert.equal(located.lookups, 2);
  assert.equal(located.error, null);
  assert.deepEqual(activities, input, 'dane wejściowe bez zmian');
  assert.deepEqual(first.queries, ['ul. Testowa 11a, Gdańsk', 'Klub Nieznany, Gdańsk']);

  const saved = JSON.parse(await readFile(cacheFile, 'utf8'));
  assert.match(saved.attribution, /OpenStreetMap/);
  assert.deepEqual(saved.entries, {
    'address:gdansk:testowa 11a': { ...POINT, osmUrl: 'https://www.openstreetmap.org/node/1' },
    'place:gdansk:klub nieznany': { miss: true, expiresAt: '2026-12-15T11:00:00+01:00' },
  });

  const second = makeHttp([]);
  const again = await makeGeocoder(second, { cacheFile }).locate(activities, { now });
  assert.deepEqual(again.activities, located.activities);
  assert.deepEqual(second.queries, []);
  const later = makeHttp([]);
  await makeGeocoder(later, { cacheFile }).locate(activities, { now: new Date('2026-12-16T10:00:00Z') });
  assert.deepEqual(later.queries, ['Klub Nieznany, Gdańsk']);
});

test('pipeline: błąd ani zakaz w robots.txt nie staje się brakiem wyniku i kończy zapytania', async (t) => {
  const dir = await makeTempDir(t);
  const activities = ['1', '2', '3'].map((id) => makeActivity({ id, address: `ul. Testowa ${id}` }));
  for (const error of [new HttpError('TIMEOUT', 'x'), new RobotsDisallowedError('x'), { error: 'nie tablica' }]) {
    const http = makeHttp(error);
    const located = await makeGeocoder(http, { cacheFile: path.join(dir, 'geocode.json') }).locate(activities, { now });
    assert.equal(http.queries.length, 1);
    assert.ok(located.error instanceof HttpError);
    assert.deepEqual(located.activities.map(({ lat }) => lat), [null, null, null]);
    assert.deepEqual(await readdir(dir), [], 'nic nie zapisano');
  }
});

test('pipeline: limit zapytań, niepoprawny wpis w cache i nazwa miejsca stałego', async (t) => {
  const cacheFile = path.join(await makeTempDir(t), 'geocode.json');
  const entries = { 'place:gdansk:klub przyklad': { lat: 52.2, lon: 21, osmUrl: 'x' } };
  await writeFile(cacheFile, JSON.stringify({ version: 1, entries }));
  const http = makeHttp([result()]);
  const { activities, lookups } = await makeGeocoder(http, { cacheFile, maxLookups: 1 }).locate([
    makeActivity({ id: 'a', kind: 'place', title: 'Klub Przykład' }), makeActivity({ id: 'b', venueName: 'Klub Drugi' }),
  ], { now });
  assert.deepEqual(activities.map(({ lat }) => lat), [54.35, null]);
  assert.equal(lookups, 1);
});

test('pipeline: uszkodzony cache zostaje odsunięty dopiero przy zapisie', async (t) => {
  const dir = await makeTempDir(t);
  const cacheFile = path.join(dir, 'geocode.json');
  const activity = makeActivity({ address: 'ul. Testowa 11a' });
  for (const content of ['{"version":1', '{"version":99,"entries":{}}', 'null']) {
    await writeFile(cacheFile, content);
    const logger = makeLogger();
    await makeGeocoder(makeHttp(new HttpError('NETWORK', 'x')), { cacheFile, logger }).locate([activity], { now });
    assert.equal(await readFile(cacheFile, 'utf8'), content);
    assert.match(logger.messages[0], /uszkodzony/);

    await makeGeocoder(makeHttp([result()]), { cacheFile }).locate([activity], { now });
    const backups = (await readdir(dir)).filter((name) => name.includes('.corrupt-'));
    const contents = await Promise.all(backups.map((name) => readFile(path.join(dir, name), 'utf8')));
    assert.ok(contents.includes(content));
    assert.ok(backups.every((name) => name.endsWith('.tmp')));
  }
});

const venue = {
  id: 'klub', name: 'Klub Przykład', aliases: ['KP'], address: 'ul. Testowa 11', ...POINT, type: 'dom kultury', indoor: true,
  access: { stepFree: true, elevator: null, accessibleToilet: null, inductionLoop: null, sourceUrl: 'https://x.example/d' },
  sourceUrl: 'https://x.example/klub',
};

test('venues.json uzupełnia tylko puste pola i nie wymaga sieci', async () => {
  const http = makeHttp(new Error('nie powinno być zapytań'));
  const { activities: [activity] } = await makeGeocoder(http, { venues: [venue] })
    .locate([makeActivity({ venueName: 'kp' })], { now });
  assert.deepEqual(http.queries, []);
  const { venueId, venueName, address, lat, lon, indoor, access } = activity;
  assert.deepEqual(
    { venueId, venueName, address, lat, lon, indoor, access },
    { venueId: 'klub', venueName: 'kp', address: venue.address, ...POINT, indoor: true, access: venue.access },
  );
  assert.equal(applyVenue(makeActivity({ venueId: 'klub' }), [venue]).venueName, 'Klub Przykład');
  const own = { stepFree: false, sourceUrl: 'https://a.example/d' };
  const kept = applyVenue(makeActivity({ venueName: 'KP', address: 'Testowa 11, Gdańsk', access: own }), [venue]);
  assert.equal(kept.address, 'Testowa 11, Gdańsk');
  assert.equal(kept.access.stepFree, false);
});

test('miejsce z bazy nie pasuje przy sprzecznym adresie, odległym punkcie ani niejednoznacznej nazwie', () => {
  const venueId = (fields, venues = [venue]) => applyVenue(makeActivity({ venueName: 'KP', ...fields }), venues).venueId;
  assert.equal(venueId({}), 'klub');
  assert.equal(venueId({ address: 'ul. Inna 5' }), null);
  assert.equal(venueId({ lat: 54.4, lon: 18.6 }), null);
  assert.equal(venueId({}, [venue, { ...venue, id: 'drugi' }]), null);
  assert.equal(venueId({ venueName: null }), null);
  assert.equal(venueId({ venueName: null, venueId: 'nieznane' }), null);
});

test('adres z dzielnicą zapisaną po nazwie miasta: „Gdańsk Zaspa”, „Gdańsk-Oliwa”', () => {
  for (const address of [
    'ul. Testowa 11, Gdańsk Zaspa', 'ul. Testowa 11, Gdańsk-Oliwa', 'Testowa 11, Gdansk – Oliwa',
    'Zaspa, ul. Testowa 11', 'Gdańsk Zaspa, ul. Testowa 11',
  ]) {
    assert.equal(activityTarget({ venueName: null, address }, isDistrict)?.key, 'address:gdansk:testowa 11', address);
  }
  // Nieznany fragment po nazwie miasta nadal może być inną miejscowością.
  assert.equal(activityTarget({ venueName: null, address: 'ul. Testowa 11, Gdańsk Kowale' }, isDistrict), null);
});

test('ten sam budynek: dzielnice, zapis numeru i adres bez numeru na tej samej ulicy', () => {
  const same = (a, b) => isSameBuilding(a, b, isDistrict);
  assert.ok(same('ul. Testowa 11a, Gdańsk Zaspa', 'Testowa 11A, Gdańsk'));
  assert.ok(same('Zaspa, ul. Testowa 11', 'ul. Testowa 11, Gdańsk'));
  assert.ok(same('Testowa, Gdańsk', 'ul. Testowa 11, Gdańsk'), 'adres bez numeru nie przeczy numerowi');
  assert.ok(!same('ul. Testowa 12, Gdańsk Zaspa', 'ul. Testowa 11, Gdańsk'));
  assert.ok(!same('ul. Inna 11, Gdańsk', 'ul. Testowa 11, Gdańsk'));
  assert.ok(!same('Inna, Gdańsk', 'ul. Testowa 11, Gdańsk'));
  assert.ok(!same('ul. Testowa 11, Sopot', 'ul. Testowa 11, Gdańsk'));
  assert.ok(!same('ul. Testowa 11, Gdańsk Kowale', 'ul. Testowa 11, Gdańsk'), 'nieznany fragment: porównanie tekstu');
  assert.ok(same('Plener', 'plener'));
});

test('pipeline: miejsce z bazy pasuje do adresu z dzielnicą, ale nie do innego numeru', async () => {
  const geocoder = makeGeocoder(makeHttp(new Error('nie powinno być zapytań')), { venues: [venue] });
  const { activities } = await geocoder.locate([
    makeActivity({ id: 'a', venueName: 'KP', address: 'ul. Testowa 11, Gdańsk Zaspa' }),
    makeActivity({ id: 'b', venueName: 'KP', address: 'Zaspa, Testowa 11' }),
    makeActivity({ id: 'c', venueName: 'KP', address: 'ul. Testowa 15, Gdańsk Zaspa' }),
  ], { now });
  assert.deepEqual(activities.map(({ venueId }) => venueId), ['klub', 'klub', null]);
});

test('plener w klubie daje indoor: null, a wartość podana przez źródło zostaje', () => {
  const indoor = (fields) => applyVenue(makeActivity({ venueName: 'KP', ...fields }), [venue]).indoor;
  assert.equal(indoor({ title: 'Koncert w plenerze', indoor: false }), null);
  assert.equal(indoor({ title: 'Koncert', indoor: false }), false);
});

test('użytkownik: dzielnice nie wymagają sieci, a dzielnica bez punktu nie jest wynikiem', async () => {
  const http = makeHttp([]);
  const geocoder = createUserGeocoder({ http, districts });
  assert.deepEqual(await geocoder.search('oliwa'), [{ label: 'Oliwa', ...POINT, kind: 'district' }]);
  assert.deepEqual(await geocoder.search('Stara Oliwa'), [{ label: 'Oliwa', ...POINT, kind: 'district' }]);
  assert.deepEqual(await geocoder.search('abc'), [], 'zbyt krótkie na zapytanie');
  assert.deepEqual(http.queries, []);
  assert.deepEqual(await geocoder.search('Zaspa'), []);
});

test('użytkownik: wynik ma tylko pola z kontraktu i trafia do cache na 10 minut', async () => {
  const time = makeClock();
  const http = makeHttp([result(), result({ osm_id: 2, lat: '54.36' })]);
  const geocoder = createUserGeocoder({ http, districts, clock: time.clock });
  const items = await geocoder.search('ul. Testowa 11a');
  assert.deepEqual(items, [
    { label: 'Testowa 11A, Gdańsk', ...POINT, kind: 'address' },
    { label: 'Testowa 11A, Gdańsk', lat: 54.36, lon: 18.65, kind: 'address' },
  ]);
  await geocoder.search(' UL.  Testowa 11A ');
  assert.equal(http.queries.length, 1);
  time.advance(10 * 60_000);
  await geocoder.search('ul. Testowa 11a');
  assert.equal(http.queries.length, 2);
  assert.equal((await geocoder.search('Klub Przykład'))[0].label, 'Klub Przykład, Testowa 11A, Gdańsk');
});

test('użytkownik: cache ma 200 wpisów i usuwa najdawniej używane', async () => {
  const http = makeHttp([]);
  const geocoder = createUserGeocoder({ http, districts });
  for (let i = 1; i <= 200; i += 1) await geocoder.search(`Testowa ${i}`);
  await geocoder.search('Testowa 1');
  await geocoder.search('Testowa 201');
  assert.equal(http.queries.length, 201);
  await geocoder.search('Testowa 1');
  assert.equal(http.queries.length, 201, 'niedawno użyty wpis został');
  await geocoder.search('Testowa 2');
  assert.equal(http.queries.length, 202, 'najdawniej używany wpis został usunięty');
});

test('użytkownik: takie same zapytania są łączone, a kolejka ma limit', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let count = 0;
  const geocoder = createUserGeocoder({
    districts,
    http: { async getJson() { count += 1; await gate; return []; } },
  });
  const searches = ['Testowa 1', 'Testowa 1', 'Testowa 2', 'Testowa 3', 'Testowa 4', 'Testowa 5'].map((q) => geocoder.search(q));
  await assert.rejects(geocoder.search('Testowa 6'), { status: 503, code: 'GEOCODER_BUSY' });
  release();
  await Promise.all(searches);
  assert.equal(count, 5);
  assert.deepEqual(await geocoder.search('Testowa 6'), []);
});

test('użytkownik: zakaz robots.txt kończy się 503, bez zapytania do wyszukiwarki i bez obejścia', async () => {
  const robotsUrl = 'https://nominatim.openstreetmap.org/robots.txt';
  const { fetch, urls } = makeFetch({ [robotsUrl]: () => new Response('User-agent: *\nDisallow: /search') });
  const time = makeClock();
  const http = createHttp({ fetch, clock: time.clock, sleep: time.sleep });
  const geocoder = createUserGeocoder({ http, districts });
  for (let i = 0; i < 2; i += 1) {
    await assert.rejects(geocoder.search('ul. Sekretna 11'), { status: 503, code: 'GEOCODER_UNAVAILABLE' });
  }
  assert.deepEqual(urls(), [robotsUrl]);
});

test('prywatność: zapytanie użytkownika nie trafia na dysk, do logów ani do błędów', async (t) => {
  const dir = await makeTempDir(t);
  const previousDir = process.cwd();
  const logged = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
    t.mock.method(console, method, (...args) => logged.push(args));
  }

  const cacheFile = path.join(dir, 'geocode.json');
  const secret = 'ul. Sekretna 11';
  // Ścieżki względne trafiłyby do tego katalogu. Przed sprzątaniem trzeba z niego wyjść.
  process.chdir(dir);
  try {
    const good = createUserGeocoder({ http: makeHttp([result({ address: { road: 'Sekretna', house_number: '11' } })]), districts });
    assert.equal((await good.search(secret)).length, 1);
    const bad = createUserGeocoder({ http: makeHttp(new HttpError('NETWORK', `Błąd: ${secret}`)), districts });
    await assert.rejects(bad.search(secret), (err) => {
      assert.doesNotMatch(`${err.stack} ${JSON.stringify(err)} ${err.cause ?? ''}`, /sekretn/i);
      return true;
    });
    // Geokoder pipeline działający obok nie widzi zapytań użytkownika.
    await makeGeocoder(makeHttp([]), { cacheFile }).locate([makeActivity({ venueName: 'Klub Publiczny' })], { now });
  } finally {
    process.chdir(previousDir);
  }
  assert.deepEqual(await readdir(dir), ['geocode.json']);
  assert.doesNotMatch(await readFile(cacheFile, 'utf8'), /sekretn/i);
  assert.deepEqual(logged, []);
});
