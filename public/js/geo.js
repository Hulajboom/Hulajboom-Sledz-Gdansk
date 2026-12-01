/** Położenie użytkownika i proste obliczenia na współrzędnych. */
import { isPoint } from './query.js';

const EARTH_RADIUS_KM = 6371;
/** Dalej niż tyle od każdej dzielnicy Gdańska leży już poza Trójmiastem. */
const FAR_KM = 30;
/** Ok. 10 m. Dokładniejsze położenie nie jest potrzebne do liczenia odległości. */
const POINT_DECIMALS = 4;
const BROWSER_TIMEOUT_MS = 10_000;
/** Przeglądarka nie liczy czasu, w którym pyta o zgodę, a pytanie można zignorować. */
const TOTAL_TIMEOUT_MS = 30_000;
const MAX_AGE_MS = 60_000;

/** @param {{ lat: number, lon: number }} a @param {{ lat: number, lon: number }} b */
function distanceKm(a, b) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const h = Math.sin(radians(b.lat - a.lat) / 2) ** 2
    + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(radians(b.lon - a.lon) / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Czy punkt leży daleko poza Trójmiastem. Porównuje go z dzielnicami z API.
 * @param {{ lat: number, lon: number }} point
 * @param {{ lat: number, lon: number }[]} districts
 * @returns {boolean} `false` także wtedy, gdy nie ma z czym porównać
 */
export function isFarFromTricity(point, districts) {
  return districts.length > 0 && districts.every((district) => distanceKm(point, district) > FAR_KM);
}

/** Zaokrągla współrzędną do 4 miejsc po przecinku. @param {number} value */
export function roundCoordinate(value) {
  return Number(value.toFixed(POINT_DECIMALS));
}

/**
 * Klucz wspólnego znacznika. Zaokrąglenie do 4 miejsc (ok. 10 m) łączy też wejścia do tego
 * samego budynku, bo takie znaczniki zasłaniałyby się przy każdym powiększeniu.
 * @param {{ lat: number, lon: number }} point
 */
export function markerKey({ lat, lon }) {
  return `${lat.toFixed(POINT_DECIMALS)},${lon.toFixed(POINT_DECIMALS)}`;
}

/** Błąd lokalizacji. `code` wybiera komunikat. */
export class LocationError extends Error {
  /** @param {'denied' | 'unavailable' | 'timeout' | 'unsupported' | 'insecure'} code */
  constructor(code) {
    super(code);
    this.name = 'LocationError';
    this.code = code;
  }
}

const ERROR_CODES = { 1: 'denied', 2: 'unavailable', 3: 'timeout' };

/**
 * Pyta przeglądarkę o położenie. Wywołuj tylko po kliknięciu.
 *
 * @param {{ geolocation?: Geolocation, isSecure: boolean, totalTimeoutMs?: number }} environment
 * @returns {Promise<{ lat: number, lon: number }>} współrzędne już zaokrąglone
 * @throws {LocationError}
 */
export function getPosition({ geolocation, isSecure, totalTimeoutMs = TOTAL_TIMEOUT_MS }) {
  return new Promise((resolve, reject) => {
    if (!isSecure) throw new LocationError('insecure');
    if (!geolocation) throw new LocationError('unsupported');

    const timer = setTimeout(() => reject(new LocationError('timeout')), totalTimeoutMs);
    geolocation.getCurrentPosition(({ coords }) => {
      clearTimeout(timer);
      const point = { lat: roundCoordinate(coords.latitude), lon: roundCoordinate(coords.longitude) };
      if (isPoint(point)) resolve(point);
      else reject(new LocationError('unavailable'));
    }, ({ code }) => {
      clearTimeout(timer);
      reject(new LocationError(ERROR_CODES[code] ?? 'unavailable'));
    }, { enableHighAccuracy: false, timeout: BROWSER_TIMEOUT_MS, maximumAge: MAX_AGE_MS });
  });
}
