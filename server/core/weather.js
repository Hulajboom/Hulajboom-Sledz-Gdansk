import { planWindow } from './planner/window.js';
import { addDays, MINUTE_MS, TIME_ZONE, toLocal, today } from './time.js';

/** Od tego prawdopodobieństwa opadu (w %) mówimy o ryzyku deszczu. */
export const RAIN_PROBABILITY = 50;
/** Dziś i 15 kolejnych dni, czyli maksimum Open-Meteo. */
export const FORECAST_DAYS = 16;
export const CACHE_MS = 30 * MINUTE_MS;
/** Tyle najwyżej plan czeka na pogodę. Zapytanie trwa dalej i jego wynik trafi do cache. */
export const WAIT_MS = 4000;
/** Po błędzie albo zbyt długim czekaniu przez tyle czasu nie próbujemy ponownie. */
export const FAILURE_MS = MINUTE_MS;

/**
 * Stały punkt: środek Śródmieścia z `data/districts.json` (OSM node 3009670215).
 * Nie wysyłamy lokalizacji użytkownika.
 */
export const FORECAST_POINT = { lat: 54.3502045, lon: 18.6543087 };
/** Dane na licencji CC BY 4.0; bezpłatne API tylko do użytku niekomercyjnego. */
export const WEATHER_SOURCE = { name: 'Open-Meteo', url: 'https://open-meteo.com/' };

/**
 * Adres jest zawsze taki sam, więc wszystkie pytania korzystają z jednego wpisu w cache.
 * `timeformat=unixtime`, bo godziny lokalne w odpowiedzi nie uwzględniają zmiany czasu
 * w trakcie prognozy (https://open-meteo.com/en/docs).
 *
 * 1.12.2026 robots.txt tego hosta zabraniał wszystkiego (`User-agent: *`, `Disallow: /`).
 * `http.js` odmawia wtedy pobrania, a my zwracamy `WEATHER_BLOCKED` i nie obchodzimy zakazu.
 * Formatu prawdziwej odpowiedzi nie sprawdziliśmy; parser powstał na podstawie dokumentacji.
 */
export const FORECAST_URL = `https://api.open-meteo.com/v1/forecast?${new URLSearchParams({
  latitude: FORECAST_POINT.lat,
  longitude: FORECAST_POINT.lon,
  hourly: 'precipitation_probability,precipitation,temperature_2m,weather_code',
  timezone: TIME_ZONE,
  timeformat: 'unixtime',
  forecast_days: FORECAST_DAYS,
})}`;

const HOUR_SECONDS = 3600;
const HOUR_MS = 60 * MINUTE_MS;
const MAX_SAMPLES = 1000;

/** Nazwa pola w odpowiedzi i dozwolony zakres. Wartość spoza zakresu traktujemy jak brak. */
const FIELDS = {
  temp: ['temperature_2m', -90, 60],
  precipProb: ['precipitation_probability', 0, 100],
  precip: ['precipitation', 0, 500],
  code: ['weather_code', 0, 99],
};

/**
 * @typedef {{ temp: number | null, precipProb: number | null, precip: number | null, code: number | null }} Sample
 *
 * @typedef {object} Forecast `samples`: wartości według chwili z odpowiedzi (ms); `null` po błędzie
 * @property {Map<number, Sample> | null} samples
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
    const samples = parseForecast(await http.getJson(FORECAST_URL, { ttlMs: CACHE_MS }));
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
 * Sprawdza odpowiedź Open-Meteo. Wymaga pełnych, rosnących godzin i tablic równej długości.
 * Brakujące i nieprawidłowe wartości zamienia na `null`, nigdy na 0.
 *
 * @param {any} payload
 * @returns {Map<number, Sample> | null} `null`, gdy odpowiedź jest niepoprawna
 */
export function parseForecast(payload) {
  const hourly = payload?.hourly;
  const times = hourly?.time;
  if (!Array.isArray(times) || times.length === 0 || times.length > MAX_SAMPLES) return null;
  const validTimes = times.every((time, index) => (
    Number.isSafeInteger(time) && time > 0 && time % HOUR_SECONDS === 0 && (index === 0 || time > times[index - 1])
  ));
  const columns = Object.entries(FIELDS).map(([field, [name, min, max]]) => ({ field, values: hourly[name], min, max }));
  if (!validTimes || !columns.every(({ values }) => Array.isArray(values) && values.length === times.length)) {
    return null;
  }

  return new Map(times.map((time, index) => [
    time * 1000,
    Object.fromEntries(columns.map(({ field, values, min, max }) => {
      const value = values[index];
      return [field, Number.isFinite(value) && value >= min && value <= max ? value : null];
    })),
  ]));
}

/**
 * Pogoda w oknie godzin. Czysta funkcja.
 *
 * - Bierzemy każdą pełną godzinę zegarową, która choć trochę pokrywa się z oknem (12:30–14:00
 *   to godziny 12 i 13). Dzisiejszych godzin, które już minęły, nie liczymy. Okno do 23:59
 *   obejmuje całą godzinę 23.
 * - W Open-Meteo opad, jego prawdopodobieństwo i kod pogody przy godzinie T dotyczą **poprzedniej**
 *   godziny, a temperatura chwili T. Dlatego dla godziny 12:00–13:00 bierzemy temperaturę
 *   z 12:00, a pozostałe wartości z 13:00.
 * - `rainRisk`: `true`, gdy prawdopodobieństwo wynosi co najmniej 50% w którejkolwiek znanej
 *   godzinie; `false`, gdy znamy wszystkie i każda ma mniej; w pozostałych przypadkach `null`.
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
    const { precipProb = null, precip = null, code = null } = forecast.samples.get(start + HOUR_MS) ?? {};
    const temp = forecast.samples.get(start)?.temp ?? null;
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
