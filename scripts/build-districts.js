/**
 * Buduje data/districts.json z danych OpenStreetMap (© autorzy OpenStreetMap, ODbL).
 *
 *   node scripts/build-districts.js                  jedno zapytanie do Overpass API
 *   node scripts/build-districts.js --input=plik     zapisana wcześniej odpowiedź Overpass
 *
 * Serwer Overpass: instancja Private.coffee (regulamin pozwala na użycie w dowolnym projekcie).
 * robots.txt głównej instancji (overpass-api.de), Nominatim i API OSM zabrania takich zapytań.
 *
 * Nazwy 35 dzielnic: https://www.gdansk.pl/dzielnice (zgodne z polską Wikipedią,
 * „Podział administracyjny Gdańska”). Współrzędne są dokładnie takie jak w punkcie OSM:
 * - dzielnica: punkt `place=suburb` o tej samej nazwie, leżący w granicach jej relacji;
 * - nazwa potoczna: punkt `place=quarter` w granicach podanej dzielnicy;
 * - nazwa kilku dzielnic (Zaspa, Przymorze, Wrzeszcz) nie ma punktu w OSM. Nie liczymy środka:
 *   używamy punktu dzielnicy z większą liczbą mieszkańców (tabela w Wikipedii) i zapisujemy
 *   to w polach `covers` i `pointFrom`.
 * Brak jednoznacznego dopasowania → null i komunikat.
 */
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { http } from '../server/core/http.js';
import { writeJson } from '../server/core/jsonFile.js';
import { DISTRICTS_FILE, validateDistricts } from '../server/core/places.js';
import { nameKey } from '../server/core/text.js';

const OVERPASS_URL = 'https://overpass.private.coffee/api/interpreter';
// Ramka tylko zawęża zapytanie. O przynależności do Gdańska decydują granice z odpowiedzi.
const QUERY = `[out:json][timeout:12][bbox:54.25,18.35,54.60,18.98];
(
  rel["boundary"="administrative"]["admin_level"~"^(8|9|10|11)$"];
  nwr["place"~"^(borough|suburb|quarter|neighbourhood)$"]["name"];
);
out tags center bb;`;

const OFFICIAL = {
  'Aniołki': [],
  'Brętowo': [],
  'Brzeźno': [],
  'Chełm': [],
  'Jasień': [],
  'Kokoszki': [],
  'Krakowiec-Górki Zachodnie': [],
  'Letnica': [],
  'Matarnia': [],
  'Młyniska': [],
  'Nowy Port': [],
  'Oliwa': [],
  'Olszynka': [],
  'Orunia-Św. Wojciech-Lipce': ['Orunia-Święty Wojciech-Lipce'],
  'Orunia Górna-Gdańsk Południe': [],
  'Osowa': [],
  'Piecki-Migowo': ['Morena'], // w OSM: loc_name=Morena
  'Przeróbka': [],
  'Przymorze Małe': [],
  'Przymorze Wielkie': [],
  'Rudniki': [],
  'Siedlce': [],
  'Stogi': [],
  'Strzyża': [],
  'Suchanino': [],
  'Śródmieście': [],
  'Ujeścisko-Łostowice': [],
  'VII Dwór': ['Siódmy Dwór'],
  'Wrzeszcz Dolny': ['Dolny Wrzeszcz'],
  'Wrzeszcz Górny': ['Górny Wrzeszcz'],
  'Wyspa Sobieszewska': [],
  'Wzgórze Mickiewicza': [],
  'Zaspa-Młyniec': [],
  'Zaspa-Rozstaje': [],
  'Żabianka-Wejhera-Jelitkowo-Tysiąclecia': [],
};

/** Nazwa potoczna → dzielnica, w której granicach musi leżeć punkt. */
const COLLOQUIAL = {
  'Orunia': { within: 'Orunia-Św. Wojciech-Lipce' },
  'Święty Wojciech': { within: 'Orunia-Św. Wojciech-Lipce', aliases: ['Św. Wojciech'] },
  'Lipce': { within: 'Orunia-Św. Wojciech-Lipce' },
  'Orunia Górna': { within: 'Orunia Górna-Gdańsk Południe' },
  'Maćkowy': { within: 'Orunia Górna-Gdańsk Południe' },
  'Stare Miasto': { within: 'Śródmieście' },
  'Główne Miasto': { within: 'Śródmieście' },
  'Dolne Miasto': { within: 'Śródmieście' },
  'Stare Przedmieście': { within: 'Śródmieście' },
  'Żabianka': { within: 'Żabianka-Wejhera-Jelitkowo-Tysiąclecia' },
  'Jelitkowo': { within: 'Żabianka-Wejhera-Jelitkowo-Tysiąclecia' },
  'Piecki': { within: 'Piecki-Migowo' },
  'Migowo': { within: 'Piecki-Migowo' },
  'Niedźwiednik': { within: 'Brętowo' },
  'Ujeścisko': { within: 'Ujeścisko-Łostowice' },
  'Łostowice': { within: 'Ujeścisko-Łostowice' },
  'Krakowiec': { within: 'Krakowiec-Górki Zachodnie' },
  'Górki Zachodnie': { within: 'Krakowiec-Górki Zachodnie' },
  'Sobieszewo': { within: 'Wyspa Sobieszewska' },
};

/** Nazwa obejmująca kilka dzielnic; pierwsza z nich ma więcej mieszkańców. */
const COMBINED = {
  'Zaspa': ['Zaspa-Młyniec', 'Zaspa-Rozstaje'],
  'Przymorze': ['Przymorze Wielkie', 'Przymorze Małe'],
  'Wrzeszcz': ['Wrzeszcz Dolny', 'Wrzeszcz Górny'],
};

const idOf = (name) => nameKey(name).replaceAll(' ', '-');
const districtKey = (name) => nameKey(name).replace(/\bswiety\b/, 'sw');

function contains(bounds, point) {
  return point.lat >= bounds.minlat && point.lat <= bounds.maxlat
    && point.lon >= bounds.minlon && point.lon <= bounds.maxlon;
}

function isInside(outer, inner) {
  return contains(outer, { lat: inner.minlat, lon: inner.minlon })
    && contains(outer, { lat: inner.maxlat, lon: inner.maxlon });
}

/** Zwraca jedyny pasujący element, a przy zerze lub kilku `null`. */
function only(items) {
  return items.length === 1 ? items[0] : null;
}

function buildDistricts(elements) {
  const boundaries = elements.filter(
    ({ type, tags, bounds }) => type === 'relation' && tags.boundary === 'administrative' && bounds,
  );
  const city = only(boundaries.filter(({ tags }) => tags.admin_level === '8' && tags.name === 'Gdańsk'));
  if (!city) throw new Error('W odpowiedzi nie ma jednoznacznej granicy Gdańska.');

  const boundsOf = (name) => only(boundaries.filter(({ tags, bounds }) => (
    tags.admin_level === '9' && districtKey(tags.name) === districtKey(name) && isInside(city.bounds, bounds)
  )))?.bounds;

  function makeEntry(name, aliases, kind, place, bounds) {
    const node = bounds && only(elements.filter((element) => (
      element.type === 'node' && element.tags.place === place
        && districtKey(element.tags.name) === districtKey(name) && contains(bounds, element)
    )));
    if (!node) console.warn(`Brak jednoznacznego punktu OSM: ${name}`);
    return {
      id: idOf(name),
      name,
      aliases,
      kind,
      lat: node?.lat ?? null,
      lon: node?.lon ?? null,
      sourceUrl: node ? `https://www.openstreetmap.org/node/${node.id}` : null,
    };
  }

  const official = Object.entries(OFFICIAL).map(([name, aliases]) => (
    makeEntry(name, aliases, 'official', 'suburb', boundsOf(name))
  ));
  const colloquial = Object.entries(COLLOQUIAL).map(([name, { within, aliases = [] }]) => (
    makeEntry(name, aliases, 'colloquial', 'quarter', boundsOf(within))
  ));
  const combined = Object.entries(COMBINED).map(([name, parts]) => {
    const { id, lat, lon, sourceUrl } = official.find((item) => item.name === parts[0]);
    return {
      id: idOf(name), name, aliases: [], kind: 'colloquial', lat, lon, sourceUrl,
      covers: parts.map(idOf), pointFrom: id,
    };
  });
  return [...official, ...combined, ...colloquial];
}

try {
  const { values } = parseArgs({ options: { input: { type: 'string' } } });
  const response = values.input
    ? JSON.parse(await readFile(values.input, 'utf8'))
    : await http.getJson(`${OVERPASS_URL}?${new URLSearchParams({ data: QUERY })}`, { ttlMs: 0 });
  if (response.remark) throw new Error(`Overpass nie dokończył zapytania: ${response.remark}`);

  const districts = validateDistricts(buildDistricts(response.elements));
  await writeJson(DISTRICTS_FILE, districts);
  const missing = districts.filter(({ lat }) => lat === null).length;
  console.log(`Zapisano ${districts.length} wpisów, bez współrzędnych: ${missing}.`);
  console.log(`Dane OSM z: ${response.osm3s?.timestamp_osm_base ?? 'brak danych'}`);
} catch (err) {
  console.error(`Nie udało się zbudować listy dzielnic: ${err.message}`);
  process.exitCode = 1;
}
