/**
 * Buduje data/venues.json z danych OpenStreetMap (© autorzy OpenStreetMap, ODbL).
 *
 *   node scripts/build-venues.js                     jedno zapytanie do Overpass API
 *   node scripts/build-venues.js --save=plik         to samo i zapis surowej odpowiedzi
 *   node scripts/build-venues.js --input=plik        zapisana wcześniej odpowiedź Overpass
 *
 * Serwer Overpass: instancja Private.coffee (patrz build-districts.js i docs/decisions.md).
 *
 * Lista miejsc (`VENUES`) pochodzi z rekordów adapterów `ikm`, `nck` i `gak` (próbne pobranie
 * 1.12.2026): nazwy i adresy są takie jak w źródłach. Celowo pomijamy:
 * - „Stary Chełm” (obszar, a nie budynek) i wpisy łączące dwa budynki (NCK 7324);
 * - „Biblioteka na Wyspie” (adres tymczasowy) i filie wbpg (brak udanego pobrania);
 * - drugi adres „GAK Gama” (ul. Uczniowska 10): wpis ma adres ze Starowiejskiej, więc rekordy
 *   z Uczniowskiej się do niego nie dopasują.
 *
 * Dopasowanie (współrzędne są dokładnie takie jak w obiekcie OSM, bez liczenia środka):
 * - z adresem: obiekty OSM z tą samą ulicą i numerem. Jeśli dokładnie jeden z nich ma pasującą
 *   nazwę, wygrywa. Jeśli żaden nie ma nazwy pasującej, ale pod adresem jest dokładnie jeden
 *   obiekt, bierzemy go (budynek pod tym adresem). W innym razie miejsce jest niejednoznaczne;
 * - bez adresu w źródle (NCK): dokładnie jeden obiekt OSM z pasującą nazwą;
 * - brak jednoznacznego wyniku → `lat`/`lon` = `null` i komunikat w raporcie.
 * Pola `type`, `indoor` i `access` zostają `null`: źródła ich nie podają, a tagów OSM o wózkach
 * nie mapujemy na `stepFree` (docs/sources.md, „Dostępność”).
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { createHttp } from '../server/core/http.js';
import { writeJson } from '../server/core/jsonFile.js';
import { validateVenues, VENUES_FILE } from '../server/core/places.js';
import { fold } from '../server/core/text.js';

const OVERPASS_URL = 'https://overpass.private.coffee/api/interpreter';
/** Serwer ma 25 s na zapytanie, więc klient czeka dłużej niż domyślne 15 s. */
const TIMEOUT_MS = 40_000;
/** Ramka obejmuje Gdańsk z Wyspą Sobieszewską. */
const BBOX = '54.27,18.42,54.45,18.95';

/**
 * @typedef {object} VenueDefinition
 * @property {string} id
 * @property {string} name nazwa jak w rekordach źródła
 * @property {string[]} [aliases] inne nazwy z rekordów
 * @property {string | null} address adres ze źródła (`null`, gdy źródło go nie podaje)
 * @property {{ street: string, housenumber: string } | null} osmAddress ulica i numer do porównania z OSM
 * @property {string[]} osmNames fragmenty nazwy obiektu OSM (bez wielkości liter i znaków diakrytycznych)
 */

/** @type {VenueDefinition[]} */
export const VENUES = [
  {
    id: 'ikm-targ-rakowy', name: 'Instytut Kultury Miejskiej', address: 'Targ Rakowy 11, Gdańsk',
    osmAddress: { street: 'Targ Rakowy', housenumber: '11' }, osmNames: ['Instytut Kultury Miejskiej'],
  },
  {
    id: 'nck-ratusz-staromiejski', name: 'NCK – Ratusz Staromiejski',
    aliases: ['NCK – Ratusz Staromiejski, Sala Mieszczańska'], address: null, osmAddress: null,
    osmNames: ['Ratusz Staromiejski'],
  },
  {
    id: 'nck-centrum-sw-jana', name: 'NCK – Centrum św. Jana', address: null, osmAddress: null,
    osmNames: ['Centrum Świętego Jana', 'Centrum św. Jana'],
  },
  {
    id: 'gak-plama', name: 'GAK Plama', address: 'ul. Pilotów 11, Gdańsk',
    osmAddress: { street: 'Pilotów', housenumber: '11' }, osmNames: ['Plama'],
  },
  {
    id: 'gak-stacja-orunia', name: 'GAK Stacja Orunia', address: 'ul. Dworcowa 9, Gdańsk',
    osmAddress: { street: 'Dworcowa', housenumber: '9' }, osmNames: ['Stacja Orunia'],
  },
  {
    id: 'gak-scena-muzyczna', name: 'GAK Scena Muzyczna', address: 'ul. Nowiny 2B, Gdańsk',
    osmAddress: { street: 'Nowiny', housenumber: '2B' }, osmNames: ['Scena Muzyczna'],
  },
  {
    id: 'gak-gama', name: 'GAK Gama', address: 'ul. Starowiejska 15/16, Gdańsk',
    osmAddress: { street: 'Starowiejska', housenumber: '15/16' }, osmNames: ['Gama'],
  },
  {
    id: 'gak-winda', name: 'GAK Winda', address: 'ul. Racławicka 17, Gdańsk',
    osmAddress: { street: 'Racławicka', housenumber: '17' }, osmNames: ['Winda'],
  },
  {
    id: 'gak-dom-sztuki', name: 'GAK Dom Sztuki', address: 'ul. Stryjewskiego 25, Gdańsk',
    osmAddress: { street: 'Stryjewskiego', housenumber: '25' }, osmNames: ['Dom Sztuki'],
  },
  {
    id: 'gak-projektornia', name: 'GAK Projektornia', address: 'ul. Dworska 29A, Gdańsk',
    osmAddress: { street: 'Dworska', housenumber: '29A' }, osmNames: ['Projektornia'],
  },
  {
    id: 'dom-literatury', name: 'Dom Literatury', address: 'ul. Długa 35, Gdańsk',
    osmAddress: { street: 'Długa', housenumber: '35' }, osmNames: ['Dom Literatury'],
  },
  {
    id: 'kurort-stara-wedzarnia', name: 'Kurort Stara Wędzarnia', address: 'ul. Nadwiślańska 79, Gdańsk',
    osmAddress: { street: 'Nadwiślańska', housenumber: '79' }, osmNames: ['Stara Wędzarnia'],
  },
];

const escape = (text) => text.replace(/[\\"]/g, '\\$&');
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Jedno zapytanie: obiekty pod adresami z listy i obiekty o pasujących nazwach. */
export function buildQuery(venues = VENUES) {
  const byAddress = venues.filter(({ osmAddress }) => osmAddress).map(({ osmAddress: { street, housenumber } }) => (
    `  nwr["addr:street"~"${escape(escapeRegex(street))}$"]["addr:housenumber"~"^${escape(escapeRegex(housenumber))}$",i];`
  ));
  const names = venues.flatMap(({ osmNames }) => osmNames.map(escapeRegex)).join('|');
  return `[out:json][timeout:25][bbox:${BBOX}];
(
${byAddress.join('\n')}
  nwr["amenity"]["name"~"${escape(names)}"];
  nwr["building"]["name"~"${escape(names)}"];
);
out tags center;`;
}

const key = (text) => fold(String(text ?? '')).replace(/^(ul|al|pl)\. ?/, '').replace(/\s+/g, ' ').trim();

function point(element) {
  const lat = element.lat ?? element.center?.lat;
  const lon = element.lon ?? element.center?.lon;
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}

function osmUrl({ type, id }) {
  return `https://www.openstreetmap.org/${type}/${id}`;
}

function describe(element) {
  return `${osmUrl(element)} (${element.tags?.name ?? 'bez nazwy'})`;
}

/**
 * @param {VenueDefinition} venue
 * @param {any[]} elements elementy odpowiedzi Overpass
 * @returns {{ element: any | null, problem: string | null }}
 */
export function matchVenue(venue, elements) {
  const located = elements.filter((element) => point(element));
  const nameMatches = (element) => venue.osmNames.some((name) => key(element.tags?.name).includes(key(name)));

  if (venue.osmAddress) {
    const { street, housenumber } = venue.osmAddress;
    const atAddress = located.filter(({ tags = {} }) => (
      key(tags['addr:street']).endsWith(key(street)) && key(tags['addr:housenumber']) === key(housenumber)
    ));
    const named = atAddress.filter(nameMatches);
    if (named.length === 1) return { element: named[0], problem: null };
    if (named.length > 1) return { element: null, problem: `kilka obiektów: ${named.map(describe).join(', ')}` };
    if (atAddress.length === 1) return { element: atAddress[0], problem: null };
    return {
      element: null,
      problem: atAddress.length === 0
        ? 'brak obiektu OSM pod tym adresem'
        : `kilka obiektów pod adresem, żaden z nazwą: ${atAddress.map(describe).join(', ')}`,
    };
  }

  const named = located.filter(nameMatches);
  if (named.length === 1) return { element: named[0], problem: null };
  return {
    element: null,
    problem: named.length === 0 ? 'brak obiektu OSM o tej nazwie' : `kilka obiektów: ${named.map(describe).join(', ')}`,
  };
}

/** Adres z tagów OSM, gdy źródło go nie podaje. */
function osmAddressText(tags = {}) {
  const street = tags['addr:street'];
  const number = tags['addr:housenumber'];
  if (!street || !number) return null;
  return `${/^(?:Plac|Aleja|Targ|Rynek)\b/.test(street) ? '' : 'ul. '}${street} ${number}, ${tags['addr:city'] ?? 'Gdańsk'}`;
}

/**
 * @param {{ elements: any[] }} response odpowiedź Overpass
 * @param {VenueDefinition[]} [venues]
 * @returns {{ venues: import('../server/core/places.js').Venue[], report: string[] }}
 */
export function buildVenues(response, venues = VENUES) {
  if (!Array.isArray(response?.elements)) throw new Error('Odpowiedź Overpass nie ma listy elements.');
  const report = [];
  const result = venues.map((venue) => {
    const { element, problem } = matchVenue(venue, response.elements);
    if (problem) report.push(`${venue.name}: ${problem}`);
    const location = element ? point(element) : null;
    return {
      id: venue.id,
      name: venue.name,
      aliases: venue.aliases ?? [],
      address: venue.address ?? (element ? osmAddressText(element.tags) : null),
      lat: location?.lat ?? null,
      lon: location?.lon ?? null,
      type: null,
      indoor: null,
      access: { stepFree: null, elevator: null, accessibleToilet: null, inductionLoop: null, sourceUrl: null },
      sourceUrl: element ? osmUrl(element) : null,
    };
  });
  return { venues: result, report };
}

async function main() {
  const { values } = parseArgs({ options: { input: { type: 'string' }, save: { type: 'string' } } });
  let response;
  if (values.input) {
    response = JSON.parse(await readFile(values.input, 'utf8'));
  } else {
    // Dokładnie jedno zapytanie: bez ponowień, także po timeoucie.
    const http = createHttp({ timeoutMs: TIMEOUT_MS });
    const url = `${OVERPASS_URL}?${new URLSearchParams({ data: buildQuery() })}`;
    const text = await http.getText(url, { ttlMs: 0, accept: 'application/json', maxRetries: 0 });
    response = JSON.parse(text);
    if (values.save) await writeFile(values.save, text);
  }

  const { venues, report } = buildVenues(response);
  // Wpis bez współrzędnych nie ma też obiektu źródłowego; validateVenues wymaga sourceUrl.
  const usable = venues.filter(({ sourceUrl }) => sourceUrl !== null);
  validateVenues(usable);
  await writeJson(VENUES_FILE, usable);
  console.log(`Zapisano ${usable.length} z ${venues.length} miejsc do data/venues.json.`);
  for (const line of report) console.error(`Bez współrzędnych: ${line}`);
}

// Testy importują funkcje; zapytanie wysyła tylko uruchomienie skryptu.
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  try {
    await main();
  } catch (err) {
    console.error(`Nie udało się zbudować venues.json: ${err.message}`);
    process.exitCode = 1;
  }
}
