import { haversineKm } from './geo.js';
import { compareText, nameKey } from './text.js';
import { parseIso } from './time.js';

const SAME_PLACE_KM = 0.05;
const OTHER_PLACE_KM = 0.3;
/** Nazwy zbyt ogólne, żeby potwierdzały to samo miejsce. */
const GENERIC_PLACES = new Set([
  'gdansk', 'sopot', 'gdynia', 'trojmiasto', 'online', 'internet', 'biblioteka', 'klub',
  'rozne miejsca', 'rozne lokalizacje',
]);

/**
 * Łączy te same wydarzenia i miejsca z różnych źródeł. W razie wątpliwości zostają osobno.
 *
 * Dwa wydarzenia są takie same, gdy mają:
 * - ten sam znormalizowany tytuł,
 * - ten sam termin: tę samą chwilę rozpoczęcia. Bez godziny muszą mieć te same daty (znane
 *   `dateStart` i równe `dateEnd`) i pochodzić z różnych źródeł. Jedno źródło może podawać
 *   osobno kilka seansów bez godzin. Rekordu z godziną nie łączymy z rekordem bez godziny;
 * - potwierdzone to samo miejsce: `venueId`, nazwa, pełny adres albo punkty do 50 m od siebie.
 *   Sprzeczne `venueId`, adresy albo punkty ponad 300 m od siebie wykluczają połączenie.
 *
 * Dwa miejsca muszą mieć tę samą nazwę i wspólny `venueId`, adres albo punkt.
 *
 * Rekord główny ma najwięcej znanych faktów. Przy remisie decydują nazwa źródła, adres strony
 * i id, więc wynik nie zależy od kolejności danych. Faktów nie mieszamy, żeby każdy dało się
 * sprawdzić na stronie rekordu głównego. Wyjątkiem jest `access`, bo ma własny `sourceUrl`:
 * bierzemy je w całości, jeśli rekord główny go nie ma, a pozostałe nie są sprzeczne.
 * Linki pozostałych rekordów trafiają do `alsoIn` bez powtórzeń.
 *
 * Nie zmienia danych wejściowych.
 *
 * @param {import('./normalize.js').Activity[]} activities
 * @returns {import('./normalize.js').Activity[]}
 */
export function dedupe(activities) {
  const groupsByTitle = new Map();
  for (const activity of [...activities].sort(comparePriority)) {
    const key = `${activity.kind} ${nameKey(activity.title)}`;
    if (!groupsByTitle.has(key)) groupsByTitle.set(key, []);
    const groups = groupsByTitle.get(key);
    // Rekord musi pasować do całej grupy, żeby nie połączyć dwóch miejsc przez trzecie.
    const group = groups.find((members) => members.every((member) => isSame(member, activity)));
    if (group) group.push(activity);
    else groups.push([activity]);
  }
  return [...groupsByTitle.values()].flat().map(merge);
}

function comparePriority(a, b) {
  return countFacts(b) - countFacts(a)
    || compareText(a.source.name, b.source.name)
    || compareText(a.source.url, b.source.url)
    || compareText(a.id, b.id);
}

function countFacts(activity) {
  const { start, end, dateStart, openingHours, venueName, address, lat, description, indoor, phone } = activity;
  const { free, min, max } = activity.price;
  const facts = [
    start, end, dateStart, openingHours, venueName, address, lat, description, indoor, phone,
    free ?? min ?? max, activity.access.sourceUrl,
  ];
  return facts.filter((fact) => fact !== null).length;
}

function isSame(a, b) {
  // Tytuł złożony z samych znaków specjalnych nie pozwala porównać rekordów.
  if (!nameKey(a.title) || (a.kind === 'event' && !isSameTime(a, b))) return false;
  return isSamePlace(a, b);
}

function isSameTime(a, b) {
  if (a.start || b.start) return Boolean(a.start && b.start) && parseIso(a.start) === parseIso(b.start);
  return a.dateStart !== null && a.dateStart === b.dateStart && a.dateEnd === b.dateEnd
    && a.source.name !== b.source.name;
}

function isSamePlace(a, b) {
  const distance = haversineKm(a, b);
  const [addressA, addressB] = [addressKey(a.address), addressKey(b.address)];
  if (a.venueId && b.venueId && a.venueId !== b.venueId) return false;
  if (addressA && addressB && addressA !== addressB) return false;
  if (distance !== null && distance > OTHER_PLACE_KM) return false;

  const name = nameKey(a.venueName);
  const sameName = a.kind === 'event' && name !== '' && !GENERIC_PLACES.has(name) && name === nameKey(b.venueName);
  return (a.venueId !== null && a.venueId === b.venueId)
    || (addressA !== null && addressA === addressB)
    || (distance !== null && distance <= SAME_PLACE_KM)
    || sameName;
}

/**
 * Ulica z numerem, kod i miasto w jednej postaci. Bez numeru domu nie porównujemy adresów.
 * Miasto zostaje, bo ta sama ulica z numerem może być w Gdańsku i w Sopocie.
 */
function addressKey(address) {
  const key = nameKey(address)
    .replace(/\b\d{2} \d{3}\b/, ' ')
    .replace(/\b(ul|ulica|al|aleja|aleje|pl|plac|os|osiedle)\b/g, ' ')
    .replace(/\bgdansk\b/, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return /\p{L}.*\d/u.test(key) ? key : null;
}

function merge([primary, ...others]) {
  const links = new Map();
  for (const { name, url } of [primary, ...others].flatMap((item) => [item.source, ...item.alsoIn])) {
    if (url !== primary.source.url && !links.has(url)) links.set(url, { name, url });
  }
  return {
    ...primary,
    access: primary.access.sourceUrl ? primary.access : pickAccess(others) ?? primary.access,
    alsoIn: [...links.values()],
  };
}

function pickAccess(others) {
  const known = others.map(({ access }) => access).filter(({ sourceUrl }) => sourceUrl);
  if (known.length === 0) return null;
  const conflict = ['stepFree', 'elevator', 'accessibleToilet', 'inductionLoop'].some((field) => (
    new Set(known.map((access) => access[field]).filter((value) => value !== null)).size > 1
  ));
  return conflict ? null : known[0];
}
