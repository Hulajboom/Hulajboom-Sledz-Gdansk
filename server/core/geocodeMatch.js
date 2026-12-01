/** Zasady, które decydują, czy wynik Nominatim naprawdę jest szukanym adresem lub miejscem. */
import { haversineKm } from './geo.js';
import { compareText, fold, nameKey } from './text.js';
import { parseCoordinates } from './values.js';

/**
 * Prostokąty granic miast z OSM: relation/2597485 (Gdańsk), relation/2597487 (Sopot)
 * i relation/1553148 (Gdynia). Dodatkowo wymagamy nazwy miasta w adresie wyniku.
 */
const CITIES = {
  gdansk: {
    name: 'Gdańsk', forms: 'gdansk|gdansku',
    south: 54.2749189, west: 18.4294955, north: 54.4664485, east: 18.9502437,
  },
  sopot: {
    name: 'Sopot', forms: 'sopot|sopocie',
    south: 54.419733, west: 18.5044838, north: 54.4663528, east: 18.6165397,
  },
  gdynia: {
    name: 'Gdynia', forms: 'gdynia|gdyni',
    south: 54.42275, west: 18.3579804, north: 54.6241605, east: 18.9098262,
  },
};
const CITY_WORDS = new RegExp(`\\b(?:w )?(?:${Object.values(CITIES).map(({ forms }) => forms).join('|')})\\b`, 'g');

const HOUSE_NUMBER = /^(.*?[\p{L}].*?)\s+(\d+\s?[a-z]?(?:\s?[/-]\s?\d+\s?[a-z]?)?)(?:\s+(?:lok|lokal|m)\.?\s*\d+[a-z]?)?$/iu;
/** Fragmenty adresu, które nie zmieniają budynku. */
const BUILDING_DETAIL = /^(?:sala|pietro|parter|lokal|lok|pokoj|pok|wejscie|[ivx]+ pietro|\d+ pietro)\b/;
/** Tytuły i rodzaje ulic są w źródłach zapisywane różnie. „Plac” i „osiedle” zostają. */
const ROAD_EXTRAS = new Set((
  'ul ulica al aleja aleje gen generala ks ksiedza kard kardynala prof profesora dr doktora sw swietego '
  + 'swietej plk pulkownika kpt kapitana por porucznika mjr majora marsz marszalka bp biskupa abp arcybiskupa im'
).split(' '));
const ROAD_TYPES = { pl: 'plac', os: 'osiedle' };
/** Taka końcówka oznacza nazwisko w dopełniaczu, więc w OSM może je poprzedzać imię. */
const SURNAME_ENDING = /(?:ego|icza|ej)$/;

/** Rodzaje obiektów, które mogą być miejscem wydarzenia (bez ulic, dzielnic i miast). */
const PLACE_CATEGORIES = new Set([
  'amenity', 'tourism', 'leisure', 'building', 'office', 'shop', 'historic', 'club', 'craft', 'man_made',
]);
const NAME_TAGS = ['name', 'name:pl', 'alt_name', 'official_name', 'short_name', 'loc_name'];
const GENERIC_NAMES = new Set([
  'biblioteka', 'biblioteka publiczna', 'klub', 'kosciol', 'szkola', 'szkola podstawowa', 'park', 'teatr',
  'kino', 'muzeum', 'galeria', 'dom kultury', 'dom sasiedzki', 'klub osiedlowy', 'klub seniora',
  'hala sportowa', 'stadion', 'boisko', 'kawiarnia', 'restauracja', 'online', 'internet', 'plaza', 'molo',
]);
/** Trafienia dalej od siebie to różne miejsca o tej samej nazwie. */
const SAME_RESULT_KM = 0.15;

/**
 * @typedef {object} GeocodeTarget
 * @property {'address' | 'place'} kind
 * @property {string} city klucz z `CITIES`
 * @property {string} query tekst zapytania do Nominatim
 * @property {string} key klucz w cache
 * @property {string[]} [road] słowa nazwy ulicy
 * @property {string} [houseNumber]
 * @property {string} [name]
 *
 * @typedef {{ kind: 'address' | 'place', label: string, lat: number, lon: number, osmUrl: string }} GeocodeHit
 */

/**
 * Wybiera, czego szukać dla aktywności: pełnego adresu, a bez adresu nazwy miejsca.
 * Nieznany fragment adresu może być inną miejscowością, więc wtedy nie szukamy.
 *
 * @param {{ venueName: string | null, address: string | null }} activity
 * @param {(text: string) => boolean} isDistrict
 * @returns {GeocodeTarget | null}
 */
export function activityTarget({ venueName, address }, isDistrict) {
  return address
    ? addressTarget(address, isDistrict, findCity(address, venueName))
    : placeTarget(venueName, findCity(venueName));
}

/** Cel dla tekstu od użytkownika: adres z numerem domu albo nazwa miejsca. */
export function queryTarget(text, isDistrict) {
  const city = findCity(text);
  return addressTarget(text, isDistrict, city) ?? placeTarget(text, city);
}

/** Miasto z pierwszego tekstu, który je podaje; domyślnie Gdańsk. Kilka miast w jednym → `null`. */
function findCity(...texts) {
  for (const text of texts) {
    const key = nameKey(text);
    const found = Object.keys(CITIES).filter((id) => new RegExp(`\\b(?:${CITIES[id].forms})\\b`).test(key));
    if (found.length > 0) return found.length === 1 ? found[0] : null;
  }
  return 'gdansk';
}

function withoutCity(text) {
  return nameKey(text).replace(CITY_WORDS, ' ').replace(/\s+/g, ' ').trim();
}

/** Dzielnica zapisana razem z miastem: „Gdańsk Zaspa”, „Gdańsk-Brzeźno”. */
const CITY_PREFIX = /^(?:gdańsk|gdansk|sopot|gdynia)(?:\s*[-–]\s*|\s+)/i;

/**
 * Jedyna ulica z adresu, z numerem albo bez. Pomija miasto, kod, dzielnice (także po nazwie
 * miasta) i szczegóły budynku. Inny nieznany fragment może być inną miejscowością, więc `null`.
 *
 * @returns {{ text: string, road: string[], houseNumber: string | null } | null}
 */
function readStreet(address, isDistrict, city) {
  if (!city) return null;
  let street = null;
  for (const part of address.replace(/\b\d{2}-\d{3}\b/g, ',').split(/[,;()]/)) {
    const text = part.trim().replace(/\s+(gdańsk|sopot|gdynia)$/i, '');
    const detail = BUILDING_DETAIL.test(nameKey(text));
    if (!withoutCity(text) || detail || isDistrict(text) || isDistrict(text.replace(CITY_PREFIX, ''))) continue;
    if (street) return null;
    const match = HOUSE_NUMBER.exec(text);
    street = match
      ? { text, road: roadWords(match[1]), houseNumber: houseKey(match[2]) }
      : { text, road: roadWords(text), houseNumber: null };
  }
  return street && street.road.length > 0 ? street : null;
}

/**
 * Czy dwa adresy ze źródeł mogą być tym samym budynkiem: to samo miasto i ulica oraz ten sam
 * numer. Adres bez numeru („Targ Rakowy, Gdańsk”) nie przeczy żadnemu numerowi na tej ulicy.
 * Adresy, których nie da się odczytać, porównujemy jako tekst.
 *
 * @param {string} a
 * @param {string} b
 * @param {(text: string) => boolean} isDistrict
 */
export function isSameBuilding(a, b, isDistrict) {
  const [first, second] = [a, b].map((address) => ({ city: findCity(address), ...readStreet(address, isDistrict, findCity(address)) }));
  if (!first.road || !second.road) return nameKey(a) === nameKey(b);
  if (first.city !== second.city || first.road.join(' ') !== second.road.join(' ')) return false;
  return first.houseNumber === null || second.houseNumber === null || first.houseNumber === second.houseNumber;
}

function addressTarget(address, isDistrict, city) {
  const street = readStreet(address, isDistrict, city);
  if (!street?.houseNumber) return null;

  const { text, road, houseNumber } = street;
  return {
    kind: 'address',
    city,
    road,
    houseNumber,
    query: `${text}, ${CITIES[city].name}`,
    key: `address:${city}:${road.join(' ')} ${houseNumber}`,
  };
}

function placeTarget(text, city) {
  const name = withoutCity(text);
  // Sama nazwa ogólna pasowałaby do przypadkowego obiektu.
  if (!city || name.length < 4 || GENERIC_NAMES.has(name)) return null;
  return {
    kind: 'place',
    city,
    name,
    query: `${text.trim()}, ${CITIES[city].name}`,
    key: `place:${city}:${name}`,
  };
}

function houseKey(text) {
  return fold(text).replace(/\s/g, '');
}

function roadWords(text) {
  return nameKey(text).split(' ')
    .map((word) => ROAD_TYPES[word] ?? word)
    .filter((word) => word && !ROAD_EXTRAS.has(word));
}

/** Zgodne słowa albo inicjały. Samo nazwisko wystarczy tylko wtedy, gdy na pewno nim jest. */
function isSameRoad(wanted, road) {
  const matches = (words) => wanted.every((word, i) => (
    word === words[i] || (word.length === 1 && words[i].startsWith(word))
  ));
  if (wanted.length === road.length) return matches(road);
  return wanted.length < road.length && !road.some((word) => Object.values(ROAD_TYPES).includes(word))
    && SURNAME_ENDING.test(wanted.at(-1)) && matches(road.slice(-wanted.length));
}

/**
 * Zwraca tylko wyniki w odpowiednim mieście, które zgadzają się z celem. Pełny adres wymaga
 * tej samej ulicy i tego samego numeru domu, a nazwa miejsca dokładnie tej samej nazwy.
 *
 * @param {unknown} results odpowiedź Nominatim (jsonv2 z addressdetails i namedetails)
 * @param {GeocodeTarget} target
 * @returns {GeocodeHit[]}
 */
export function matchingHits(results, target) {
  return results.flatMap((result) => {
    const point = parseCoordinates(result?.lat, result?.lon);
    const address = result?.address ?? {};
    if (!point || !isInCity(point, address, target.city)) return [];
    const matches = target.kind === 'address' ? isSameAddress(address, target) : isSamePlace(result, target);
    if (!matches || !/^(node|way|relation)$/.test(result.osm_type) || !Number.isInteger(result.osm_id)) return [];

    return [{
      kind: target.kind,
      label: makeLabel(result, target),
      ...point,
      osmUrl: `https://www.openstreetmap.org/${result.osm_type}/${result.osm_id}`,
    }];
  });
}

/** Wybiera jedno trafienie. Trafienia w różnych miejscach są niejednoznaczne, więc dają `null`. */
export function singleHit(hits) {
  const [first] = [...hits].sort((a, b) => compareText(a.osmUrl, b.osmUrl));
  return first && hits.every((hit) => haversineKm(first, hit) <= SAME_RESULT_KM) ? first : null;
}

/** Sprawdza, czy punkt z cache leży w prostokącie któregoś z miast. */
export function isInTricity(point) {
  return Object.values(CITIES).some((city) => isInBounds(point, city));
}

function isInBounds({ lat, lon }, { south, west, north, east }) {
  return lat >= south && lat <= north && lon >= west && lon <= east;
}

function isInCity(point, address, city) {
  const cityName = address.city ?? address.town;
  return address.country_code === 'pl' && nameKey(cityName) === city && isInBounds(point, CITIES[city]);
}

function isSameAddress(address, { road, houseNumber }) {
  const roads = [address.road, address.pedestrian, address.square, address.place];
  return typeof address.house_number === 'string' && houseKey(address.house_number) === houseNumber
    && roads.some((name) => typeof name === 'string' && isSameRoad(road, roadWords(name)));
}

function isSamePlace(result, { name }) {
  const isSquare = result.category === 'place' && result.type === 'square';
  if (!PLACE_CATEGORIES.has(result.category) && !isSquare) return false;
  const names = [result.name, ...NAME_TAGS.map((tag) => result.namedetails?.[tag])];
  return names
    .flatMap((value) => (typeof value === 'string' ? value.split(';') : []))
    .some((value) => withoutCity(value) === name);
}

function makeLabel({ name, address }, { kind, city }) {
  const street = [address.road, address.house_number].filter(Boolean).join(' ');
  const parts = kind === 'place' ? [name, street] : [street];
  return [...parts, CITIES[city].name].filter((part) => typeof part === 'string' && part).join(', ');
}
