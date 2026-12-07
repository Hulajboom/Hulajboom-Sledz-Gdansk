/**
 * Buduje data/venues.json. Punkty pochodzą z Państwowego Rejestru Granic (PRG, GUGiK).
 *
 *   node scripts/build-venues.js           jedno małe zapytanie o każdy adres
 *   node scripts/locate-snapshot.js        potem: współrzędne w zapisanych wydarzeniach (bez sieci)
 *
 * PRG: oficjalna usługa WFS, której dane są „dostępne bezpłatnie i do dowolnego wykorzystania”
 * (docs/sources.md). Serwer Overpass Private.coffee nie odpowiedział na żadną z prób.
 *
 * Zasady:
 * - szukamy tylko w gminie Gdańsk, po dokładnej ulicy i numerze zapisanych jak w rejestrze.
 *   Brak punktu albo kilka punktów oznacza miejsce bez współrzędnych i wpis w raporcie;
 * - GAK Gama (ul. Starowiejska 15/16) nie ma punktu w PRG. Używamy punktu z linku „jak dojechać”
 *   na jej oficjalnej stronie;
 * - adresy NCK pochodzą ze strony kontaktowej NCK, bo strony wydarzeń ich nie podają;
 * - `type` jest tylko tam, gdzie potwierdza go oficjalna strona (`typeUrl`). GAK opisuje się jako
 *   sieć ośmiu domów kultury i na tej samej stronie wymienia osiem miejsc, w tym siedem z listy;
 * - `access` zostaje `null`, bo te źródła nie opisują dostępności budynków.
 *
 * Celowo pomijamy „Stary Chełm” (obszar, a nie budynek), wpisy łączące dwa budynki (NCK 7324)
 * i filie wbpg (brak udanego pobrania). Rekordy „GAK Gama” z ul. Uczniowskiej 10 mają inny adres,
 * więc się nie dopasują.
 */
import path from 'node:path';
import * as cheerio from 'cheerio';
import { createHttp } from '../server/core/http.js';
import { writeJson } from '../server/core/jsonFile.js';
import { validateVenues, VENUES_FILE } from '../server/core/places.js';
import { isPoint } from '../server/core/values.js';

export const PRG_URL = 'https://mapy.geoportal.gov.pl/wss/ext/wfs/KrajowaIntegracjaNumeracjiAdresowej';
/** Opis zbioru. Konkretny punkt wskazuje `prgId`. */
export const PRG_INFO_URL = 'https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/';
const FEATURE = 'adresyUlice:A07_Punkty_adresowe';
const GDANSK_ID = '2261011';
const TIMEOUT_MS = 40_000;

const NCK_CONTACT_URL = 'https://www.nck.org.pl/pl/kontakt';
const gakUrl = (slug) => `https://gak.gda.pl/placowki/${slug}/`;
const CULTURAL_CENTRE = { type: 'dom kultury', typeUrl: 'https://gak.gda.pl/kim-jestesmy/' };

/**
 * @typedef {object} VenueDefinition
 * @property {string} id
 * @property {string} name nazwa jak w rekordach źródła
 * @property {string[]} [aliases] inne nazwy z rekordów
 * @property {string} address
 * @property {string} [addressUrl] skąd jest adres, gdy nie z rekordów wydarzeń
 * @property {{ street: string, number: string }} [prg] ulica i numer zapisane jak w PRG
 * @property {{ lat: number, lon: number, sourceUrl: string }} [point] punkt podany przez samo miejsce
 * @property {string} [type]
 * @property {string} [typeUrl] strona, która potwierdza typ miejsca
 */

/** @type {VenueDefinition[]} */
export const VENUES = [
  {
    id: 'ikm-targ-rakowy', name: 'Instytut Kultury Miejskiej', address: 'Targ Rakowy 11, Gdańsk',
    prg: { street: 'Targ Rakowy', number: '11' },
  },
  {
    id: 'nck-ratusz-staromiejski', name: 'NCK – Ratusz Staromiejski',
    aliases: ['NCK – Ratusz Staromiejski, Sala Mieszczańska'],
    address: 'ul. Korzenna 33/35, Gdańsk', addressUrl: NCK_CONTACT_URL,
    prg: { street: 'Korzenna', number: '33/35' },
  },
  {
    id: 'nck-centrum-sw-jana', name: 'NCK – Centrum św. Jana',
    address: 'ul. Świętojańska 50, Gdańsk', addressUrl: NCK_CONTACT_URL,
    prg: { street: 'Świętojańska', number: '50' },
  },
  {
    // Adres ze stopki strony Filharmonii; adapter `pfb` przypisuje tu tylko jej sale.
    id: 'pfb-olowianka', name: 'Polska Filharmonia Bałtycka',
    address: 'ul. Ołowianka 1, Gdańsk', addressUrl: 'https://filharmonia.gda.pl/',
    prg: { street: 'Ołowianka', number: '1' },
  },
  {
    // Adres ze stopki strony Opery; adapter `opera` przypisuje tu cały repertuar.
    id: 'opera-baltycka', name: 'Opera Bałtycka',
    address: 'al. Zwycięstwa 15, Gdańsk', addressUrl: 'https://operabaltycka.pl/',
    prg: { street: 'Aleja Zwycięstwa', number: '15' },
  },
  {
    // Adres ze stopki strony teatru; adapter `szekspir` przypisuje tu całe kalendarium.
    id: 'szekspir-boguslawskiego', name: 'Gdański Teatr Szekspirowski',
    address: 'ul. Wojciecha Bogusławskiego 1, Gdańsk', addressUrl: 'https://teatrszekspirowski.pl/',
    prg: { street: 'Wojciecha Bogusławskiego', number: '1' },
  },
  {
    // Adres ze stopki strony ECS; adapter `ecs` przypisuje tu wydarzenia w salach ECS.
    id: 'ecs', name: 'Europejskie Centrum Solidarności',
    address: 'pl. Solidarności 1, Gdańsk', addressUrl: 'https://ecs.gda.pl/',
    prg: { street: 'Plac Solidarności', number: '1' },
  },
  {
    // Adresy scen ze strony /kontakt Teatru Wybrzeże; adapter `wybrzeze`.
    id: 'wybrzeze-duza-scena', name: 'Teatr Wybrzeże – Duża Scena',
    address: 'ul. Św. Ducha 2, Gdańsk', addressUrl: 'https://teatrwybrzeze.pl/kontakt',
    prg: { street: 'Św. Ducha', number: '2' },
  },
  {
    id: 'wybrzeze-teatralna', name: 'Teatr Wybrzeże – Scena Malarnia i Stara Apteka',
    aliases: ['Teatr Wybrzeże – Scena Malarnia', 'Teatr Wybrzeże – Stara Apteka'],
    address: 'ul. Teatralna 2, Gdańsk', addressUrl: 'https://teatrwybrzeze.pl/kontakt',
    prg: { street: 'Teatralna', number: '2' },
  },
  {
    id: 'gak-plama', name: 'GAK Plama', address: 'ul. Pilotów 11, Gdańsk',
    prg: { street: 'Pilotów', number: '11' }, ...CULTURAL_CENTRE,
  },
  {
    id: 'gak-stacja-orunia', name: 'GAK Stacja Orunia', address: 'ul. Dworcowa 9, Gdańsk',
    prg: { street: 'Dworcowa', number: '9' }, ...CULTURAL_CENTRE,
  },
  {
    id: 'gak-scena-muzyczna', name: 'GAK Scena Muzyczna', address: 'ul. Nowiny 2B, Gdańsk',
    prg: { street: 'Nowiny', number: '2B' }, ...CULTURAL_CENTRE,
  },
  {
    id: 'gak-gama', name: 'GAK Gama', address: 'ul. Starowiejska 15/16, Gdańsk',
    point: { lat: 54.389482, lon: 18.649194, sourceUrl: gakUrl('gama') }, ...CULTURAL_CENTRE,
  },
  {
    id: 'gak-winda', name: 'GAK Winda', address: 'ul. Racławicka 17, Gdańsk',
    prg: { street: 'Racławicka', number: '17' }, ...CULTURAL_CENTRE,
  },
  {
    id: 'gak-dom-sztuki', name: 'GAK Dom Sztuki', address: 'ul. Stryjewskiego 25, Gdańsk',
    prg: { street: 'Wilhelma Stryjewskiego', number: '25' }, ...CULTURAL_CENTRE,
  },
  {
    id: 'gak-projektornia', name: 'GAK Projektornia', address: 'ul. Dworska 29A, Gdańsk',
    prg: { street: 'Dworska', number: '29a' }, ...CULTURAL_CENTRE,
  },
  {
    id: 'dom-literatury', name: 'Dom Literatury', address: 'ul. Długa 35, Gdańsk',
    prg: { street: 'Długa', number: '35' },
  },
  {
    id: 'kurort-stara-wedzarnia', name: 'Kurort Stara Wędzarnia', address: 'ul. Nadwiślańska 79, Gdańsk',
    prg: { street: 'Nadwiślańska', number: '79' },
  },
];

const XML_ESCAPES = { '<': '&lt;', '>': '&gt;', '&': '&amp;' };
const escapeXml = (text) => text.replace(/[<>&]/g, (char) => XML_ESCAPES[char]);

/** Adres zapytania o jeden punkt. Układ `urn:…:4326` zwraca kolejność: szerokość, długość. */
export function pointUrl({ street, number }) {
  const equal = (field, value) => '<fes:PropertyIsEqualTo>'
    + `<fes:ValueReference>${field}</fes:ValueReference><fes:Literal>${escapeXml(value)}</fes:Literal>`
    + '</fes:PropertyIsEqualTo>';
  const filter = '<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0"><fes:And>'
    + equal('ID_GMINY', GDANSK_ID) + equal('NAZWA_ULICY', street) + equal('NUMER_PORZADKOWY', number)
    + '</fes:And></fes:Filter>';
  return `${PRG_URL}?${new URLSearchParams({
    service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: FEATURE,
    srsName: 'urn:ogc:def:crs:EPSG::4326', count: '5', filter,
  })}`;
}

/** @returns {{ gmina: string, street: string, number: string, lat: number, lon: number, prgId: string }[]} */
export function parsePoints(xml) {
  const $ = cheerio.load(xml, { xml: true });
  if ($('wfs\\:FeatureCollection').length !== 1) throw new Error('Odpowiedź PRG nie jest listą punktów.');
  return $('adresyUlice\\:A07_Punkty_adresowe').toArray().map((element) => {
    const text = (name) => $(element).find(name).first().text().trim();
    const field = (name) => text(`adresyUlice\\:${name}`);
    const [lat, lon] = text('gml\\:pos').split(/\s+/).map(Number);
    return {
      gmina: field('ID_GMINY'), street: field('NAZWA_ULICY'), number: field('NUMER_PORZADKOWY'),
      lat, lon, prgId: field('ID_IIP'),
    };
  });
}

/** Przyjmuje tylko jedyny punkt z dokładnie tym adresem. */
export function matchPoint({ street, number }, points) {
  const found = points.filter((point) => (
    point.gmina === GDANSK_ID && point.street === street && point.number === number && isPoint(point)
  ));
  if (found.length === 1) return { point: found[0], problem: null };
  return { point: null, problem: found.length === 0 ? 'brak punktu w PRG' : `kilka punktów w PRG (${found.length})` };
}

/**
 * @param {(url: string) => Promise<string>} getText
 * @param {VenueDefinition[]} [definitions]
 * @returns {Promise<{ venues: import('../server/core/places.js').Venue[], report: string[] }>}
 */
export async function buildVenues(getText, definitions = VENUES) {
  const venues = [];
  const report = [];
  for (const venue of definitions) {
    let location = venue.point;
    if (!location) {
      // Po kolei: błąd przerywa całość, więc nie nadpiszemy dobrych danych niepełnymi.
      const { point, problem } = matchPoint(venue.prg, parsePoints(await getText(pointUrl(venue.prg))));
      if (problem) {
        report.push(`${venue.name}: ${problem}`);
        continue;
      }
      location = { lat: point.lat, lon: point.lon, sourceUrl: PRG_INFO_URL, prgId: point.prgId };
    }
    venues.push({
      id: venue.id,
      name: venue.name,
      aliases: venue.aliases ?? [],
      address: venue.address,
      ...(venue.addressUrl && { addressUrl: venue.addressUrl }),
      lat: location.lat,
      lon: location.lon,
      type: venue.type ?? null,
      ...(venue.typeUrl && { typeUrl: venue.typeUrl }),
      indoor: null,
      access: { stepFree: null, elevator: null, accessibleToilet: null, inductionLoop: null, sourceUrl: null },
      sourceUrl: location.sourceUrl,
      ...(location.prgId && { prgId: location.prgId }),
    });
  }
  return { venues: validateVenues(venues), report };
}

async function main() {
  const http = createHttp({ timeoutMs: TIMEOUT_MS });
  const getText = (url) => http.getText(url, { ttlMs: 0, accept: 'application/xml', maxRetries: 0 });
  const { venues, report } = await buildVenues(getText);
  await writeJson(VENUES_FILE, venues);
  console.log(`Zapisano ${venues.length} z ${VENUES.length} miejsc do data/venues.json.`);
  for (const line of report) console.error(`Bez współrzędnych: ${line}`);
}

// Testy importują funkcje; zapytania wysyła tylko uruchomienie skryptu.
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  try {
    await main();
  } catch (err) {
    console.error(`Nie udało się zbudować venues.json: ${err.message}`);
    process.exitCode = 1;
  }
}
