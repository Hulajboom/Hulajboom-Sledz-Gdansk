/** Sprawdzanie pojedynczych wartości z niezaufanych danych. */

const TRACKING_PARAMS = /^(utm_\w+|fbclid|gclid)$/i;
const DECIMAL = /^[+-]?\d{1,3}(\.\d+)?$/;
const MAX_URL_LENGTH = 2048;

/**
 * Sprowadza adres do jednej postaci i usuwa parametry śledzące.
 * @param {unknown} value
 * @returns {string | null} adres http(s) bez danych logowania albo `null`
 */
export function normalizeUrl(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  // Wymagamy „//”, bo URL przyjąłby też zapis „https:strona.pl”.
  if (!/^https?:\/\/[^/]/i.test(text) || text.length > MAX_URL_LENGTH || !URL.canParse(text)) return null;
  const url = new URL(text);
  if (url.username || url.password) return null;
  const tracking = [...url.searchParams.keys()].filter((name) => TRACKING_PARAMS.test(name));
  for (const name of tracking) url.searchParams.delete(name);
  return url.href;
}

/** @param {unknown} value */
export function isHttpUrl(value) {
  return normalizeUrl(value) !== null;
}

/**
 * Współrzędne jako liczby lub tekst dziesiętny. Pusty tekst, `null`, wartości spoza zakresu
 * i punkt (0, 0), częsta wartość zastępcza, dają `null`.
 *
 * @returns {{ lat: number, lon: number } | null}
 */
export function parseCoordinates(lat, lon) {
  const point = { lat: parseDecimal(lat), lon: parseDecimal(lon) };
  return isPoint(point) && (point.lat !== 0 || point.lon !== 0) ? point : null;
}

/**
 * @param {unknown} point
 * @returns {boolean} czy to obiekt z liczbowymi `lat` i `lon` w prawidłowym zakresie
 */
export function isPoint(point) {
  return Number.isFinite(point?.lat) && Number.isFinite(point?.lon)
    && Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180;
}

function parseDecimal(value) {
  if (typeof value === 'number') return value;
  return typeof value === 'string' && DECIMAL.test(value.trim()) ? Number(value) : null;
}
