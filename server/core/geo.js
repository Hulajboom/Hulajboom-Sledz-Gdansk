import { isPoint } from './values.js';

/** @typedef {{ lat: number, lon: number }} Point */

export const DEFAULT_SPEED_KMH = 4.5;
export const SLOW_SPEED_KMH = 3;
/** Dłuższe dojście zamieniamy na odcinek komunikacją (PROMPT §5). */
export const MAX_WALK_MINUTES = 25;

const EARTH_RADIUS_KM = 6371;
/** O tyle prawdziwa droga jest dłuższa od linii prostej. */
const DETOUR = 1.3;
const TRANSIT_SPEED_KMH = 18;
const TRANSIT_BASE_MINUTES = 10;
const ROUND_TO_MINUTES = 5;

/**
 * Odległość w linii prostej.
 * @param {Point | null} from
 * @param {Point | null} to
 * @returns {number | null} kilometry; `null`, gdy brakuje któregoś punktu
 */
export function haversineKm(from, to) {
  if (!isPoint(from) || !isPoint(to)) return null;
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const a = Math.sin(radians(to.lat - from.lat) / 2) ** 2
    + Math.cos(radians(from.lat)) * Math.cos(radians(to.lat)) * Math.sin(radians(to.lon - from.lon) / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Szacowany czas dojścia. Pokazujemy go jako „ok. X min”.
 * @param {number | null} distanceKm odległość w linii prostej
 * @param {number} [speedKmh]
 * @returns {number | null} minuty w górę do 5; 0 dla tego samego punktu
 */
export function walkMinutes(distanceKm, speedKmh = DEFAULT_SPEED_KMH) {
  if (!isDistance(distanceKm) || !Number.isFinite(speedKmh) || speedKmh <= 0) return null;
  return roundUp((distanceKm * DETOUR * 60) / speedKmh);
}

/**
 * Szacowany czas przejazdu komunikacją razem z dojściem i czekaniem.
 * @param {number | null} distanceKm odległość w linii prostej
 * @returns {number | null} minuty w górę do 5; 0 dla tego samego punktu
 */
export function transitMinutes(distanceKm) {
  if (!isDistance(distanceKm)) return null;
  if (distanceKm === 0) return 0;
  return roundUp(TRANSIT_BASE_MINUTES + (distanceKm * DETOUR * 60) / TRANSIT_SPEED_KMH);
}

/**
 * Link do trasy komunikacją w Mapach Google.
 * @param {Point | null} from
 * @param {Point | null} to
 * @returns {string | null}
 */
export function transitUrl(from, to) {
  if (!isPoint(from) || !isPoint(to)) return null;
  return 'https://www.google.com/maps/dir/?api=1'
    + `&origin=${from.lat},${from.lon}&destination=${to.lat},${to.lon}&travelmode=transit`;
}

function isDistance(value) {
  return Number.isFinite(value) && value >= 0;
}

/**
 * Mała tolerancja, żeby błąd zaokrąglenia nie dodał 5 minut do równego wyniku.
 * `Math.max` zamienia też -0 na 0.
 */
function roundUp(minutes) {
  return Math.max(0, Math.ceil(minutes / ROUND_TO_MINUTES - 1e-9) * ROUND_TO_MINUTES);
}
