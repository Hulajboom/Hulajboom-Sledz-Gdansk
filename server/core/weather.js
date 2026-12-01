import { planWindow } from './planner/window.js';
import { addDays, MINUTE_MS, toLocal, today } from './time.js';

/** Od tego prawdopodobieństwa opadu (w %) w oknie 6 godzin mówimy o ryzyku deszczu. */
export const RAIN_PROBABILITY = 50;
/** Dziś i 8 kolejnych dni: tyle mniej więcej obejmuje prognoza MET Norway. */
export const FORECAST_DAYS = 9;
/** Najkrócej trzymamy prognozę; dłużej, jeśli każe nagłówek `Expires` (regulamin MET). */
export const CACHE_MS = 30 * MINUTE_MS;
/** Tyle najwyżej plan czeka na pogodę. Zapytanie trwa dalej i jego wynik trafi do cache. */
export const WAIT_MS = 4000;
/** Po błędzie albo zbyt długim czekaniu przez tyle czasu nie próbujemy ponownie. */
export const FAILURE_MS = MINUTE_MS;

/**
 * Stały punkt: środek Śródmieścia z `data/districts.json` (OSM node 3009670215), zaokrąglony
 * do 4 miejsc po przecinku, jak wymaga regulamin MET. Nie wysyłamy lokalizacji użytkownika.
 */
export const FORECAST_POINT = { lat: 54.3502045, lon: 18.6543087 };
/** Licencja NLOD 2.0 / CC BY 4.0; wymagana atrybucja „Data from MET Norway”. */
export const WEATHER_SOURCE = { name: 'MET Norway', url: 'https://api.met.no/doc/License' };

/**
 * Locationforecast 2.0, wariant `complete`, bo tylko on ma prawdopodobieństwo opadu
 * (https://api.met.no/weatherapi/locationforecast/2.0/documentation). Adres jest zawsze taki sam,
 * więc wszystkie pytania korzystają z jednego wpisu w cache.
 *
 * Format odpowiedzi opisaliśmy według dokumentacji i rozpoznania z 1.12.2026 (Issue #25);
 * prawdziwej odpowiedzi jeszcze nie pobraliśmy.
 */
export const FORECAST_URL = `https://api.met.no/weatherapi/locationforecast/2.0/complete?${new URLSearchParams({
  lat: FORECAST_POINT.lat.toFixed(4),
  lon: FORECAST_POINT.lon.toFixed(4),
})}`;

const HOUR_MS = 60 * MINUTE_MS;
const BLOCK_MS = 6 * HOUR_MS;
const MAX_SAMPLES = 1000;

/** Wartość liczbową spoza zakresu traktujemy jak brak. */
const inRange = (value, min, max) => (Number.isFinite(value) && value >= min && value <= max ? value : null);

/**
 * @typedef {{ temp: number | null, precip: number | null, code: string | null, prob6: number | null }} Point
 *   jeden wpis prognozy MET: temperatura chwili, opad i symbol następnej godziny, prawdopodobieństwo
 *   opadu w następnych 6 godzinach
 *
 * @typedef {{ temp: number | null, precipProb: number | null, precip: number | null, code: string | null }} Sample
 *   jedna godzina okna; `precipProb` dotyczy 6-godzinnego okna MET, które obejmuje tę godzinę
 *
 * @typedef {object} Forecast `samples`: wpisy według chwili z odpowiedzi (ms, UTC); `null` po błędzie
 * @property {Map<number, Point> | null} samples
 * @property {'WEATHER_UNAVAILABLE' | 'WEATHER_BLOCKED' | null} error
 *
 * @typedef {object} Weather
 * @property {string} date
 * @property {(Sample & { time: string })[]} hours godziny okna; `time` to początek godziny
 * @property {boolean | null} rainRisk
 * @property {string | null} rainFrom `time` pierwszej godziny z ryzykiem deszczu
 * @property {{ name: string, url: string }} source
 * @property {{ code: string, data: object } | null} message powód, gdy `rainRisk` to `null`:
 *   - `WEATHER_PAST`: okno już minęło;
 *   - `WEATHER_TOO_FAR` `{ lastDate }`: dzień jest poza prognozą;
 *   - `WEATHER_UNAVAILABLE`: błąd sieci albo niepoprawna odpowiedź;
 *   - `WEATHER_BLOCKED`: robots.txt zabrania pobierania;
 *   - `WEATHER_INCOMPLETE`: brakuje części godzin, a w znanych nie ma ryzyka.
 */

/**
 * Stan pobierania dla każdego klienta HTTP. Samą odpowiedź przechowuje cache klienta.
 * @type {WeakMap<import('./http.js').Http, { pending: Promise<Forecast> | null, failed: Forecast | null, failedAt: number }>}
 */
const states = new WeakMap();

/**
 * Pobiera prognozę. Nigdy nie rzuca błędu, a przy awarii nie opóźnia planu dłużej niż
 * o `waitMs` raz na `FAILURE_MS`. Równoczesne wywołania dzielą jedno zapytanie. Gdy żaden dzień
 * z zakresu nie ma prognozy, nie łączy się z siecią.
 *
 * @param {object} options
 * @param {import('./http.js').Http} options.http wspólny klient, który sprawdza robots.txt
 * @param {Date} options.now
 * @param {string} options.date
 * @param {string | null} [options.dateTo]
 * @param {number} [options.waitMs]
 * @returns {Promise<Forecast>}
 */
export async function loadForecast({ http, now, date, dateTo = null, waitMs = WAIT_MS }) {
  if ((dateTo ?? date) < today(now) || date > lastForecastDate(now)) return failure('WEATHER_UNAVAILABLE');

  if (!states.has(http)) states.set(http, { pending: null, failed: null, failedAt: 0 });
  const state = states.get(http);
  const age = now.getTime() - state.failedAt;
  if (state.failed && age >= 0 && age < FAILURE_MS) return state.failed;

  state.pending ??= fetchForecast(http).then((forecast) => {
    state.pending = null;
    // Spóźniona, ale poprawna odpowiedź jest już w cache, więc można z niej korzystać.
    if (forecast.samples) state.failed = null;
    return forecast;
  });

  const forecast = await withTimeout(state.pending, waitMs);
  if (!forecast.samples) Object.assign(state, { failed: forecast, failedAt: now.getTime() });
  return forecast;
}

async function fetchForecast(http) {
  try {
    const samples = parseForecast(await http.getJson(FORECAST_URL, { ttlMs: CACHE_MS, untilExpires: true }));
    return samples ? { samples, error: null } : failure('WEATHER_UNAVAILABLE');
  } catch (err) {
    return failure(err?.code === 'ROBOTS_DISALLOWED' ? 'WEATHER_BLOCKED' : 'WEATHER_UNAVAILABLE');
  }
}

function failure(error) {
  return { samples: null, error };
}

async function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(resolve, ms, failure('WEATHER_UNAVAILABLE'));
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function lastForecastDate(now) {
  return addDays(today(now), FORECAST_DAYS - 1);
}

/**
 * Sprawdza odpowiedź MET Norway (`properties.timeseries`). Wymaga rosnących, pełnych godzin UTC.
 * Brakujące i nieprawidłowe wartości zamienia na `null`, nigdy na 0.
 *
 * @param {any} payload
 * @returns {Map<number, Point> | null} `null`, gdy odpowiedź jest niepoprawna
 */
export function parseForecast(payload) {
  const series = payload?.properties?.timeseries;
  if (!Array.isArray(series) || series.length === 0 || series.length > MAX_SAMPLES) return null;
  const times = series.map((entry) => (typeof entry?.time === 'string' && entry.time.endsWith('Z') ? Date.parse(entry.time) : NaN));
  const validTimes = times.every((time, index) => (
    Number.isSafeInteger(time) && time % HOUR_MS === 0 && (index === 0 || time > times[index - 1])
  ));
  if (!validTimes || !series.every((entry) => entry.data && typeof entry.data === 'object')) return null;

  return new Map(series.map(({ data }, index) => {
    const symbol = data.next_1_hours?.summary?.symbol_code;
    return [times[index], {
      temp: inRange(data.instant?.details?.air_temperature, -90, 60),
      precip: inRange(data.next_1_hours?.details?.precipitation_amount, 0, 500),
      code: typeof symbol === 'string' && /^[a-z_]{1,40}$/.test(symbol) ? symbol : null,
      prob6: inRange(data.next_6_hours?.details?.probability_of_precipitation, 0, 100),
    }];
  }));
}

/**
 * Prawdopodobieństwo opadu dla godziny `hour` (ms, UTC). MET poza krajami nordyckimi podaje je
 * tylko dla okien 6-godzinnych. Bierzemy okno z bloku 00/06/12/18 UTC, który zawiera tę godzinę:
 * wpis z początku bloku, a gdy go już nie ma (początek prognozy), najwcześniejszy późniejszy wpis
 * z tego bloku, nie później niż sama godzina. Takie okno zawsze obejmuje całą godzinę.
 */
function probabilityAt(samples, hour) {
  const blockStart = Math.floor(hour / BLOCK_MS) * BLOCK_MS;
  if (samples.has(blockStart)) return samples.get(blockStart).prob6;
  for (let time = blockStart + HOUR_MS; time <= hour; time += HOUR_MS) {
    const prob = samples.get(time)?.prob6;
    if (prob !== undefined && prob !== null) return prob;
  }
  return null;
}

/**
 * Pogoda w oknie godzin. Czysta funkcja.
 *
 * - Bierzemy każdą pełną godzinę zegarową, która choć trochę pokrywa się z oknem (12:30–14:00
 *   to godziny 12 i 13). Dzisiejszych godzin, które już minęły, nie liczymy. Okno do 23:59
 *   obejmuje całą godzinę 23.
 * - Temperatura to chwila początku godziny, a opad i symbol dotyczą tej godziny (`next_1_hours`).
 *   Dalej w prognozie MET ma wpisy co 6 godzin, więc tych wartości dla wielu godzin nie ma (`null`).
 * - `precipProb` to prawdopodobieństwo z 6-godzinnego okna MET, które obejmuje tę godzinę
 *   (reguła zespołu z 1.12.2026). Okno może sięgać poza godziny wyszukiwania.
 * - `rainRisk`: `true`, gdy prawdopodobieństwo wynosi co najmniej 50% dla którejkolwiek godziny;
 *   `false`, gdy znamy je dla wszystkich i każde jest mniejsze; w pozostałych przypadkach `null`.
 * - Przy zmianie czasu brakującej godziny nie ma na liście, a powtórzona jest dwa razy.
 *
 * @param {Forecast} forecast
 * @param {Pick<import('./params.js').Params, 'date' | 'from' | 'to'>} params jeden dzień
 * @param {Date} now
 * @returns {Weather}
 */
export function weatherInWindow(forecast, params, now) {
  const { date } = params;
  const unknown = (code, data = {}) => ({
    date, hours: [], rainRisk: null, rainFrom: null, source: WEATHER_SOURCE, message: { code, data },
  });

  const window = planWindow(params, now);
  if (!window) return unknown('WEATHER_PAST');
  const tooFar = () => unknown('WEATHER_TOO_FAR', { lastDate: lastForecastDate(now) });
  if (date > lastForecastDate(now)) return tooFar();
  if (!forecast.samples) return unknown(forecast.error);

  const hours = [];
  for (let start = Math.floor(window.start / HOUR_MS) * HOUR_MS; start < window.end; start += HOUR_MS) {
    const { temp = null, precip = null, code = null } = forecast.samples.get(start) ?? {};
    const precipProb = probabilityAt(forecast.samples, start);
    hours.push({ time: toLocal(start).time, temp, precipProb, precip, code });
  }
  if (hours.every(({ temp, precipProb, precip, code }) => (temp ?? precipProb ?? precip ?? code) === null)) {
    return unknown('WEATHER_UNAVAILABLE');
  }

  const rainy = hours.find(({ precipProb }) => precipProb !== null && precipProb >= RAIN_PROBABILITY);
  const isComplete = hours.every(({ precipProb }) => precipProb !== null);
  const noRain = isComplete ? false : null;
  return {
    date,
    hours,
    rainRisk: rainy ? true : noRain,
    rainFrom: rainy?.time ?? null,
    source: WEATHER_SOURCE,
    message: rainy || isComplete ? null : { code: 'WEATHER_INCOMPLETE', data: {} },
  };
}
