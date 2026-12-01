/** Filie jako miejsca stałe: adres, telefon, godziny, współrzędne i odmiana nazw. */
import { inferIndoor } from '../../core/classify.js';
import { fold } from '../../core/text.js';
import { isValidTime } from '../../core/time.js';
import { parseCoordinates } from '../../core/values.js';

const DAYS = ['niedziela', 'poniedzialek', 'wtorek', 'sroda', 'czwartek', 'piatek', 'sobota'];
const CLOSED = /^(?:nieczynn[aey]|zamkniet[aey])$/;
const HOURS = /^(\d{1,2})[.:](\d{2}) ?[-–—] ?(\d{1,2})[.:](\d{2})$/;
/** Granice Gdańska z OSM (relation/2597485), takie same jak w `core/geocodeMatch.js`. */
const GDANSK = { south: 54.2749189, west: 18.4294955, north: 54.4664485, east: 18.9502437 };

/**
 * Godziny tygodniowe. Każdy z siedmiu dni musi wystąpić raz i być w pełni zrozumiały:
 * „nieczynne” albo godziny od–do (kilka przedziałów po przecinku lub „i”). W innym razie
 * („co druga sobota”, pusty dzień, literówka) zwraca `null` dla całego tygodnia.
 *
 * @param {{ day: string, hours: string }[]} days
 * @returns {import('../../core/normalize.js').OpeningHours[] | null}
 */
export function parseWeek(days) {
  const numbers = days.map(({ day }) => DAYS.indexOf(fold(day)));
  if (days.length !== 7 || new Set(numbers).size !== 7 || numbers.includes(-1)) return null;

  const result = [];
  for (const [index, { hours }] of days.entries()) {
    if (CLOSED.test(fold(hours))) continue;
    const ranges = hours.split(/ ?[,;] ?| i | oraz /).map(readRange);
    const ordered = ranges.every((range, i) => range && (i === 0 || ranges[i - 1]?.close < range.open));
    if (!ordered) return null;
    result.push(...ranges.map((range) => ({ day: numbers[index], ...range })));
  }
  return result.length > 0 ? result : null;
}

function readRange(text) {
  const match = HOURS.exec(text);
  if (!match) return null;
  const open = `${match[1].padStart(2, '0')}:${match[2]}`;
  const close = `${match[3].padStart(2, '0')}:${match[4]}`;
  return isValidTime(open) && isValidTime(close) && open < close ? { open, close } : null;
}

/**
 * Telefon z pola „Numer telefonu” jako `58 309 41 16`. Zasady:
 * - tylko gdański numer stacjonarny (kierunkowy 58); komórka mogłaby być prywatna;
 * - usuwamy `+48`, `48` i dawne `0` na początku;
 * - przy kilku pełnych numerach po przecinku bierzemy pierwszy;
 * - po numerze może być tylko lista „Numery wewnętrzne: …”;
 * - numer wymagający wewnętrznego („wew. 213”) i każdy inny dopisek dają `null`.
 *
 * @param {string} text
 * @returns {string | null}
 */
export function parsePhone(text) {
  const numbers = text.replace(/ ?Numery wewnętrzne:.*$/i, '').split(/ ?[,;] ?/).map(readPhone);
  return numbers.every(Boolean) ? numbers[0] : null;
}

function readPhone(text) {
  if (!/^\+?[\d\s()/-]+$/.test(text)) return null;
  const digits = text.replace(/\D/g, '').replace(/^(?:48|0)(?=58\d{7}$)/, '');
  const match = /^(58)(\d{3})(\d{2})(\d{2})$/.exec(digits);
  return match ? match.slice(1).join(' ') : null;
}

/**
 * „ul. Gościnna 1  80-032 Gdańsk Orunia” → adres i dzielnica osobno, bo geokoder nie zna
 * zapisu „Gdańsk Orunia”.
 *
 * @param {string} text
 * @returns {{ address: string, street: string, district: string | null } | null} `null` poza Gdańskiem
 */
export function parseAddress(text) {
  const match = /^(.+?),? (\d{2}-\d{3}) Gdańsk(?:[ ,-]+(\p{Lu}.*))?$/u.exec(text);
  return match
    ? { address: `${match[1]}, ${match[2]} Gdańsk`, street: match[1], district: match[3] ?? null }
    : null;
}

/**
 * Punkt z linków Map Google „Jak dojechać?” (`daddr=lat+lon`). Różne punkty albo punkt poza
 * Gdańskiem dają `null`. Innych linków nie używamy, bo mogą wskazywać środek mapy.
 *
 * @param {string[]} links
 */
export function parseDirections(links) {
  const targets = links.flatMap((href) => {
    const url = URL.canParse(href) ? new URL(href) : null;
    const isMaps = url && /^https?:$/.test(url.protocol) && /^(?:maps|www)\.google\.(?:com|pl)$/.test(url.hostname);
    return isMaps && url.searchParams.has('daddr') ? [url.searchParams.get('daddr')] : [];
  });
  if (new Set(targets).size !== 1) return null;
  const [lat, lon, ...extra] = targets[0].trim().split(/[\s,]+/);
  const point = extra.length === 0 ? parseCoordinates(lat, lon) : null;
  const inside = point && point.lat >= GDANSK.south && point.lat <= GDANSK.north
    && point.lon >= GDANSK.west && point.lon <= GDANSK.east;
  return inside ? point : null;
}

/**
 * @typedef {object} Branch
 * @property {string} url
 * @property {string} title
 * @property {string} address
 * @property {string} street
 * @property {string | null} district
 * @property {string | null} phone
 * @property {{ lat: number, lon: number } | null} point
 * @property {import('../../core/normalize.js').OpeningHours[] | null} openingHours
 * @property {boolean} isDepartment
 */

/**
 * @param {string} url
 * @param {import('./pages.js').BranchPage} page
 * @returns {Branch | null} `null` poza Gdańskiem
 */
export function makeBranch(url, page) {
  const place = parseAddress(page.addressText);
  if (!place) return null;
  return {
    url,
    title: page.title,
    ...place,
    phone: parsePhone(page.phoneText),
    // Przy adresie tymczasowym nie wiadomo, czy link nie prowadzi nadal do stałej siedziby.
    point: /tymczasow/i.test(page.addressText) ? null : parseDirections(page.directions),
    openingHours: page.hasHoursNote ? null : parseWeek(page.days),
    isDepartment: /^(?:dzial|pracownia)\b/.test(fold(page.title)),
  };
}

/**
 * Dział lub pracownia to miejsce dla odwiedzających tylko wtedy, gdy ma godziny i adres inny
 * niż każda filia. Dział Regionalny (dwa wpisy) ma adres Biblioteki Głównej, więc odpada.
 *
 * @param {Branch} branch
 * @param {Branch[]} branches
 */
export function isVisitable(branch, branches) {
  if (!branch.isDepartment) return true;
  const shared = branches.some((other) => other !== branch && fold(other.street) === fold(branch.street));
  return branch.openingHours !== null && !shared;
}

/**
 * Kategoria: żadna nie opisuje biblioteki jako miejsca, więc zawsze `inne`. Podajemy ją wprost,
 * bo inaczej „Filia Naukowa” trafiłaby do `wyklad_nauka`. Nie podajemy ceny ani opisu
 * (w opisach filii są nazwiska kierowników).
 *
 * @param {Branch} branch
 * @param {boolean} hoursUncertain komunikat zmienia godziny tej filii
 * @returns {import('../../core/normalize.js').RawActivity}
 */
export function branchToPlace(branch, hoursUncertain) {
  return {
    kind: 'place',
    title: branch.title,
    category: 'inne',
    tags: ['biblioteka'],
    openingHours: hoursUncertain ? null : branch.openingHours,
    venueName: branch.title,
    address: branch.address,
    district: branch.district,
    lat: branch.point?.lat ?? null,
    lon: branch.point?.lon ?? null,
    indoor: inferIndoor({ venueType: 'biblioteka' }),
    phone: branch.phone,
    source: { url: branch.url },
  };
}

/**
 * Wzorce nazwy filii do tekstu po `fold()`: `name` z rzeczownikiem („Biblioteki Oliwskiej”)
 * i `tail` bez niego, do wyliczeń („w bibliotekach Oliwskiej i na Grobli”).
 *
 * - Rzeczownik odmieniamy w liczbie pojedynczej, a „filia” może zastąpić „bibliotekę”
 *   (odwrotnie nie: „Biblioteka Gdańska” to inna instytucja).
 * - Nazwy z przyimkiem („pod Kotem i Myszą”) się nie odmieniają.
 * - W innych nazwach odmieniamy ostatnie słowo: „Oliwska” → „Oliwskiej”, „Suchanino” →
 *   „Suchaninie”, „Żabianka” → „Żabiance”, „Chełm” → „Chełmie”.
 *
 * @param {string} title
 * @returns {{ name: RegExp, tail: RegExp }}
 */
export function namePatterns(title) {
  const [first, ...others] = fold(title).replace(/\s+gdansk$/, '').split(/\s+/).map(escapeRegExp);
  const library = 'bibliote(?:k[aieo]|ce)';
  const department = { dzial: 'dzial(?:u|owi|em|e)?', pracownia: 'pracowni(?:a|e|o)?' }[first];
  const heads = { biblioteka: `(?:${library}|fili(?:a|i|e|o))`, filia: 'fili(?:a|i|e|o)' };
  const head = heads[first] ?? department;
  const words = head ? others : [first, ...others];
  // Bez nazwy własnej („Biblioteka”) wzorzec pasowałby do każdej filii.
  if (words.length === 0) return { name: /(?!)/, tail: /(?!)/ };
  const tail = inflect(words);
  const connector = '(?:[,/]|\\b(?:i|oraz|a takze|bibliotek(?:ach|om|ami)?|fili(?:ach|om|ami)))\\s*(?:(?:w|we)\\s+)?';
  return {
    name: new RegExp(head ? `\\b${head}\\s+${tail}\\b` : `\\b${tail}\\b`),
    tail: new RegExp(`${connector}${tail}\\b`),
  };
}

function inflect(words) {
  if (/^(?:na|pod|przy|bez|w|we|nad|za)$/.test(words[0])) return words.join('\\s+');
  return [...words.slice(0, -1), inflectWord(words.at(-1))].join('\\s+');
}

function inflectWord(word) {
  // Z krótkiego słowa nie zostałby rdzeń i wzorzec pasowałby do wszystkiego.
  if (word.length < 4) return word;
  const stem = word.slice(0, -1);
  if (word.endsWith('ka')) return `(?:${stem}(?:a|i|e|o|iej)|${stem.slice(0, -1)}ce)`;
  if (word.endsWith('a')) return `${stem}(?:a|i|y|e|o|ej|iej)?`;
  if (word.endsWith('o')) return `${stem}(?:o|a|u|ie|em)`;
  return `${word}(?:u|ie|em|owi|ach)?`;
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
