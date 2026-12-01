/** Odpowiedzi PRG w tym pliku są zmyślone i służą tylko testom dopasowania. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildVenues, matchPoint, parsePoints, pointUrl, PRG_INFO_URL, VENUES,
} from '../scripts/build-venues.js';
import { locateSnapshot } from '../scripts/locate-snapshot.js';
import { applyVenue } from '../server/core/geocode.js';
import { loadVenues } from '../server/core/places.js';
import { nameKey } from '../server/core/text.js';
import { makeActivity } from './helpers.js';

const point = (fields) => ({
  gmina: '2261011', street: 'Testowa', number: '5', lat: 54.35, lon: 18.65, prgId: 'PRG-1', ...fields,
});
const member = ({ gmina, street, number, lat, lon, prgId }) => `<wfs:member><adresyUlice:A07_Punkty_adresowe>
  <adresyUlice:ID_GMINY>${gmina}</adresyUlice:ID_GMINY><adresyUlice:NAZWA_ULICY>${street}</adresyUlice:NAZWA_ULICY>
  <adresyUlice:NUMER_PORZADKOWY>${number}</adresyUlice:NUMER_PORZADKOWY><adresyUlice:ID_IIP>${prgId}</adresyUlice:ID_IIP>
  <adresyUlice:GEOMETRIA><gml:Point><gml:pos>${lat} ${lon}</gml:pos></gml:Point></adresyUlice:GEOMETRIA>
  </adresyUlice:A07_Punkty_adresowe></wfs:member>`;
const xml = (points) => `<?xml version="1.0"?>
<wfs:FeatureCollection xmlns:wfs="w" xmlns:gml="g" xmlns:adresyUlice="a">${points.map(member).join('')}</wfs:FeatureCollection>`;
const definition = (fields) => ({
  id: 'test', name: 'Test', address: 'ul. Testowa 5, Gdańsk', prg: { street: 'Testowa', number: '5' }, ...fields,
});

test('lista miejsc: unikalne id, jeden rodzaj punktu i bez miejsc, których nie wolno dopasować', () => {
  assert.equal(new Set(VENUES.map(({ id }) => id)).size, VENUES.length);
  for (const venue of VENUES) {
    assert.notEqual(Boolean(venue.prg), Boolean(venue.point), venue.id);
    assert.equal(Boolean(venue.type), Boolean(venue.typeUrl), `${venue.id}: typ musi mieć źródło`);
    if (!venue.prg) continue;
    // PRG może dodać imię patrona albo zmienić wielkość liter, ale to musi być ten sam adres.
    const { street, number } = venue.prg;
    assert.ok(nameKey(venue.address).includes(nameKey(street.split(' ').at(-1))), venue.id);
    assert.ok(venue.address.toLowerCase().includes(` ${number.toLowerCase()},`), venue.id);
  }
  const names = VENUES.flatMap(({ name, aliases = [], address }) => [name, ...aliases, address]).join('\n');
  for (const excluded of ['Stary Chełm', 'Biblioteka na Wyspie', 'Ratusz Staromiejski i', 'Uczniowska']) {
    assert.ok(!names.includes(excluded), excluded);
  }
});

test('zapytanie: dokładny adres w gminie Gdańsk, a znaki XML są zabezpieczone', () => {
  const params = new URL(pointUrl({ street: 'A & <B>', number: '2B' })).searchParams;
  assert.equal(params.get('srsName'), 'urn:ogc:def:crs:EPSG::4326');
  assert.match(params.get('filter'), /ID_GMINY<\/fes:ValueReference><fes:Literal>2261011</);
  assert.match(params.get('filter'), /<fes:Literal>A &amp; &lt;B&gt;<\/fes:Literal>/);
  assert.doesNotMatch(params.get('filter'), /PropertyIsLike/);
});

test('punkty PRG: odczyt pól, a inna odpowiedź to błąd', () => {
  assert.deepEqual(parsePoints(xml([point()])), [point()]);
  assert.deepEqual(parsePoints(xml([])), []);
  assert.throws(() => parsePoints('<ows:ExceptionReport xmlns:ows="o"/>'), /PRG/);
});

test('tylko jedyny punkt z dokładnie tym adresem', () => {
  const address = { street: 'Testowa', number: '5' };
  assert.equal(matchPoint(address, [point(), point({ number: '5A' })]).point.prgId, 'PRG-1');
  for (const fields of [{ street: 'Inna' }, { number: '5A' }, { gmina: '1061011' }, { lat: Number.NaN }]) {
    assert.match(matchPoint(address, [point(fields)]).problem, /brak punktu/);
  }
  assert.match(matchPoint(address, [point(), point({ prgId: 'PRG-2' })]).problem, /kilka punktów/);
});

test('wynik ma źródło punktu i typu, a miejsce bez punktu trafia do raportu', async () => {
  const definitions = [
    definition(),
    definition({ id: 'brak', name: 'Brak', prg: { street: 'Nieznana', number: '1' } }),
    definition({
      id: 'wlasny', name: 'Własny', prg: undefined, type: 'dom kultury', typeUrl: 'https://example.org/opis',
      point: { lat: 54.4, lon: 18.6, sourceUrl: 'https://example.org/dojazd' },
    }),
  ];
  const urls = [];
  const getText = async (url) => {
    urls.push(url);
    return xml([point()]);
  };
  const { venues, report } = await buildVenues(getText, definitions);
  assert.equal(urls.length, 2, 'własny punkt nie wymaga zapytania');
  assert.deepEqual(report, ['Brak: brak punktu w PRG']);
  assert.deepEqual(venues.map(({ id, lat, sourceUrl, prgId, type }) => [id, lat, sourceUrl, prgId, type]), [
    ['test', 54.35, PRG_INFO_URL, 'PRG-1', null],
    ['wlasny', 54.4, 'https://example.org/dojazd', undefined, 'dom kultury'],
  ]);
  for (const { indoor, access } of venues) {
    assert.equal(indoor, null);
    assert.ok(Object.values(access).every((value) => value === null));
  }
  const fail = async () => {
    throw new Error('sieć');
  };
  await assert.rejects(buildVenues(fail, definitions), /sieć/);
});

test('zapisane miejsca łączą się z rekordami źródeł, ale nie z innym adresem', async () => {
  const venues = await loadVenues();
  const isDistrict = (text) => ['letnica', 'orunia'].includes(nameKey(text));
  const idFor = (fields) => applyVenue(makeActivity(fields), venues, isDistrict).venueId;
  assert.equal(idFor({ venueName: 'NCK – Ratusz Staromiejski, Sala Mieszczańska', address: null }), 'nck-ratusz-staromiejski');
  assert.equal(idFor({ venueName: 'NCK – Ratusz Staromiejski i NCK – Centrum św. Jana', address: null }), null);
  assert.equal(idFor({ venueName: 'GAK Gama', address: 'ul. Starowiejska 15/16, Gdańsk Letnica' }), 'gak-gama');
  assert.equal(idFor({ venueName: 'GAK Gama', address: 'ul. Uczniowska 10, Gdańsk Letnica' }), null);
});

test('uzupełnianie snapshotu: nowe miejsca i czas zapisu, bez zmiany czasu pobrania', async () => {
  const status = { id: 'x', lastSuccess: '2026-12-01T18:00:00+01:00' };
  const activity = makeActivity({ venueName: 'Test', address: null, lat: null, lon: null });
  const snapshot = {
    schemaVersion: 1, savedAt: '2026-12-01T18:00:00+01:00', sources: { x: { status, activities: [activity] } },
  };
  const { venues } = await buildVenues(async () => xml([point()]), [definition()]);
  const next = await locateSnapshot(snapshot, { venues, districts: [], now: new Date('2026-12-01T19:00:00Z') });
  assert.equal(next.sources.x.activities[0].lat, 54.35);
  assert.deepEqual(next.sources.x.activities[0].source, activity.source);
  assert.deepEqual(next.sources.x.status, status);
  assert.ok(Date.parse(next.savedAt) > Date.parse(snapshot.savedAt));
  assert.equal(activity.lat, null, 'dane wejściowe bez zmian');
});
