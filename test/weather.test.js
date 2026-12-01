import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHttp, createOfflineHttp } from '../server/core/http.js';
import { loadDistricts } from '../server/core/places.js';
import {
  CACHE_MS, FAILURE_MS, FORECAST_POINT, FORECAST_URL, loadForecast, parseForecast, WEATHER_SOURCE, weatherInWindow,
} from '../server/core/weather.js';
import { makeClock, makeFetch, status, text } from './helpers.js';

const NOW = new Date('2026-12-01T10:00:00Z'); // 11:00 w Warszawie
const DATE = '2026-12-02';
const HOUR = 3_600_000;
const ROBOTS_URL = 'https://api.open-meteo.com/robots.txt';
const WINDOW = { date: DATE, from: '12:00', to: '15:00' };

/** Odpowiedź w formacie Open-Meteo; liczby są zmyślone. */
function makePayload({ start = '2026-12-01T00:00:00+01:00', hours = 72, values = {} } = {}) {
  const first = Date.parse(start) / 1000;
  const column = (value) => Array(hours).fill(value);
  return {
    hourly: {
      time: Array.from({ length: hours }, (_, index) => first + index * 3600),
      temperature_2m: column(3.5),
      precipitation_probability: column(10),
      precipitation: column(0),
      weather_code: column(3),
      ...values,
    },
  };
}

/** Pogoda z podanymi wartościami w konkretnych chwilach odpowiedzi. */
function read(changes = {}, window = WINDOW, { now = NOW, ...options } = {}) {
  const samples = parseForecast(makePayload(options));
  for (const [iso, values] of Object.entries(changes)) {
    const key = Date.parse(iso);
    assert.ok(samples.has(key), iso);
    samples.set(key, { ...samples.get(key), ...values });
  }
  return weatherInWindow({ samples, error: null }, window, now);
}

const at = (time, date = DATE) => `${date}T${time}:00+01:00`;

test('adres jest stały, z punktem Śródmieścia z districts.json i bez danych użytkownika', async () => {
  const { lat, lon } = (await loadDistricts()).find(({ id }) => id === 'srodmiescie');
  assert.deepEqual(FORECAST_POINT, { lat, lon });
  const { origin, pathname, searchParams } = new URL(FORECAST_URL);
  assert.equal(origin + pathname, 'https://api.open-meteo.com/v1/forecast');
  assert.deepEqual(Object.fromEntries(searchParams), {
    latitude: String(lat), longitude: String(lon), timezone: 'Europe/Warsaw', timeformat: 'unixtime', forecast_days: '16',
    hourly: 'precipitation_probability,precipitation,temperature_2m,weather_code',
  });
});

test('opad i kod dotyczą poprzedniej godziny, a temperatura początku godziny', () => {
  const result = read({
    [at('12:00')]: { temp: 1, precipProb: 99, precip: 9, code: 95 },
    [at('13:00')]: { temp: 2, precipProb: 20, precip: 0.2, code: 61 },
    [at('15:00')]: { temp: 9, precipProb: 60, precip: 1.5, code: 63 },
  });
  assert.deepEqual(result, {
    date: DATE,
    hours: [
      { time: '12:00', temp: 1, precipProb: 20, precip: 0.2, code: 61 },
      { time: '13:00', temp: 2, precipProb: 10, precip: 0, code: 3 },
      { time: '14:00', temp: 3.5, precipProb: 60, precip: 1.5, code: 63 },
    ],
    rainRisk: true,
    rainFrom: '14:00',
    source: WEATHER_SOURCE,
    message: null,
  });
  assert.equal(read({ [at('12:00')]: { precipProb: 99 }, [at('16:00')]: { precipProb: 99 } }).rainRisk, false);
});

test('niepełna godzina liczy się w całości, a okno do 23:59 obejmuje godzinę 23', () => {
  const hours = (from, to) => read({}, { date: DATE, from, to }).hours.map(({ time }) => time);
  assert.deepEqual(hours('12:30', '14:00'), ['12:00', '13:00']);
  assert.deepEqual(hours('12:30', '14:01'), ['12:00', '13:00', '14:00']);
  assert.deepEqual(hours('12:59', '13:00'), ['12:00']);
  assert.deepEqual(hours('22:30', '23:59'), ['22:00', '23:00']);
  assert.equal(hours('00:00', '23:59').length, 24);
  assert.equal(read({ [at('00:00', '2026-12-03')]: { precipProb: 50 } }, { date: DATE, from: '22:00', to: '23:59' }).rainFrom, '23:00');
});

test('próg 50% i brakujące wartości: true, null i false', () => {
  const risk = (values) => {
    const { rainRisk, rainFrom, message } = read(values);
    return [rainRisk, rainFrom, message?.code ?? null];
  };
  assert.deepEqual(risk({}), [false, null, null]);
  assert.deepEqual(risk({ [at('14:00')]: { precipProb: 49 } }), [false, null, null]);
  assert.deepEqual(risk({ [at('14:00')]: { precipProb: 50 } }), [true, '13:00', null]);
  assert.deepEqual(risk({ [at('13:00')]: { precipProb: null } }), [null, null, 'WEATHER_INCOMPLETE']);
  assert.deepEqual(risk({ [at('13:00')]: { precipProb: null }, [at('15:00')]: { precipProb: 80 } }), [true, '14:00', null]);

  const partial = read({}, { date: '2026-12-03', from: '22:00', to: '23:59' });
  assert.deepEqual([partial.rainRisk, partial.hours.length, partial.hours[1].precipProb, partial.hours[1].temp], [null, 2, null, 3.5]);
  const none = read({}, { date: '2026-12-04', from: '12:00', to: '13:00' });
  assert.deepEqual([none.hours, none.rainRisk, none.message.code], [[], null, 'WEATHER_UNAVAILABLE']);
});

test('dziś minione godziny się nie liczą', () => {
  const now = new Date('2026-12-01T13:20:00+01:00');
  const window = { date: '2026-12-01', from: '10:00', to: '16:00' };
  const past = read({ [at('13:00', '2026-12-01')]: { precipProb: 90 } }, window, { now });
  assert.deepEqual([past.hours.map(({ time }) => time), past.rainRisk], [['13:00', '14:00', '15:00'], false]);
  assert.equal(read({ [at('14:00', '2026-12-01')]: { precipProb: 90 } }, window, { now }).rainFrom, '13:00');
  const over = read({}, { ...window, to: '13:20' }, { now });
  assert.deepEqual([over.hours, over.rainRisk, over.message], [[], null, { code: 'WEATHER_PAST', data: {} }]);
});

test('minione dni i dni poza prognozą mają kod, bez łączenia z siecią', async () => {
  const { fetch, calls } = makeFetch({});
  const http = createHttp({ fetch });
  const readDay = async (date) => {
    const forecast = await loadForecast({ http, now: NOW, date });
    return weatherInWindow(forecast, { ...WINDOW, date }, NOW);
  };
  const far = await readDay('2026-12-17');
  assert.deepEqual([far.hours, far.rainRisk, far.message], [[], null, { code: 'WEATHER_TOO_FAR', data: { lastDate: '2026-12-16' } }]);
  assert.equal((await readDay('2026-11-30')).message.code, 'WEATHER_PAST');
  assert.equal(calls.length, 0);
});

test('dni zmiany czasu: 23 i 25 godzin', () => {
  const hoursOf = (date, start) => {
    const now = new Date(`${date.slice(0, 7)}-20T10:00:00Z`);
    return read({}, { date, from: '00:00', to: '23:59' }, { now, start, hours: 48 });
  };
  const spring = hoursOf('2026-03-29', '2026-03-29T00:00:00+01:00');
  assert.deepEqual([spring.hours.length, spring.rainRisk], [23, false]);
  assert.deepEqual(spring.hours.slice(0, 4).map(({ time }) => time), ['00:00', '01:00', '03:00', '04:00']);
  const autumn = hoursOf('2026-10-25', '2026-10-25T00:00:00+02:00');
  assert.deepEqual([autumn.hours.length, autumn.rainRisk], [25, false]);
  assert.deepEqual(autumn.hours.slice(0, 5).map(({ time }) => time), ['00:00', '01:00', '02:00', '02:00', '03:00']);
});

test('parseForecast: błędne wartości to null, a błędna struktura odrzuca odpowiedź', () => {
  const hours = 6;
  const [first] = makePayload({ hours }).hourly.time;
  const samples = parseForecast(makePayload({
    hours,
    values: {
      precipitation_probability: [null, '50', 101, -1, 0, 100],
      precipitation: [Number.NaN, Infinity, -1, 0, null, 2.5],
    },
  }));
  assert.deepEqual([...samples.values()].map(({ precipProb }) => precipProb), [null, null, null, null, 0, 100]);
  assert.deepEqual([...samples.values()].map(({ precip }) => precip), [null, null, null, 0, null, 2.5]);

  const withHourly = (values) => makePayload({ hours, values });
  for (const payload of [
    null, [], 'tekst', {}, { error: true, reason: 'x' }, { hourly: null }, withHourly({ time: [] }), withHourly({ time: 'x' }),
    withHourly({ temperature_2m: [1] }), withHourly({ weather_code: undefined }), withHourly({ precipitation: {} }),
    withHourly({ time: Array(hours).fill(first) }), withHourly({ time: Array(hours).fill('2026-12-01T00:00') }),
    withHourly({ time: Array.from({ length: hours }, (_, index) => first - index * 3600) }),
    withHourly({ time: Array.from({ length: hours }, (_, index) => first + index * 3600 + 60) }),
    makePayload({ hours: 1001 }),
  ]) {
    assert.equal(parseForecast(payload), null, JSON.stringify(payload)?.slice(0, 80));
  }
});

test('cache trwa 30 minut i obejmuje każdy dzień, a robots.txt jest sprawdzany najpierw', async () => {
  const { clock, sleep, advance } = makeClock();
  const { fetch, urls } = makeFetch({ [FORECAST_URL]: text(JSON.stringify(makePayload())) }, clock);
  const http = createHttp({ fetch, clock, sleep });
  const load = (date) => loadForecast({ http, now: NOW, date });
  const results = await Promise.all([load('2026-12-01'), load(DATE), load('2026-12-10')]);
  assert.ok(results.every(({ samples }) => samples.size === 72));
  assert.deepEqual(urls(), [ROBOTS_URL, FORECAST_URL]);
  advance(CACHE_MS - 5000);
  await load(DATE);
  assert.equal(urls().length, 2);
  advance(5000);
  await load(DATE);
  assert.deepEqual(urls().slice(2), [FORECAST_URL]);
});

test('zakaz w robots.txt oznacza brak pogody, a nie obejście', async () => {
  const { clock, sleep } = makeClock();
  const { fetch, urls } = makeFetch({
    [ROBOTS_URL]: text('User-agent: *\nDisallow: /v1/'), [FORECAST_URL]: text(JSON.stringify(makePayload())),
  }, clock);
  const forecast = await loadForecast({ http: createHttp({ fetch, clock, sleep }), now: NOW, date: DATE });
  assert.deepEqual(forecast, { samples: null, error: 'WEATHER_BLOCKED' });
  assert.deepEqual(urls(), [ROBOTS_URL]);
  const result = weatherInWindow(forecast, WINDOW, NOW);
  assert.deepEqual([result.hours, result.rainRisk, result.message], [[], null, { code: 'WEATHER_BLOCKED', data: {} }]);
});

test('awaria i niepoprawna odpowiedź nie rzucają błędu', async () => {
  for (const page of [status(500), status(403), text('nie json'), text('{"error":true,"reason":"x"}')]) {
    const { clock, sleep } = makeClock();
    const { fetch } = makeFetch({ [FORECAST_URL]: page }, clock);
    const forecast = await loadForecast({ http: createHttp({ fetch, clock, sleep }), now: NOW, date: DATE });
    assert.deepEqual(forecast, { samples: null, error: 'WEATHER_UNAVAILABLE' });
  }
  const offline = await loadForecast({ http: createOfflineHttp(), now: NOW, date: DATE });
  assert.equal(weatherInWindow(offline, WINDOW, NOW).message.code, 'WEATHER_UNAVAILABLE');
});

test('po błędzie przez minutę nie ma kolejnych prób', async () => {
  const results = [() => { throw new Error('awaria'); }, () => makePayload()];
  let calls = 0;
  const http = { getJson: async () => results[calls++]() };
  const load = (ms) => loadForecast({ http, now: new Date(NOW.getTime() + ms), date: DATE });
  assert.equal((await load(0)).error, 'WEATHER_UNAVAILABLE');
  assert.equal((await load(FAILURE_MS - 1)).error, 'WEATHER_UNAVAILABLE');
  assert.equal(calls, 1);
  assert.equal((await load(FAILURE_MS)).samples.size, 72);
  assert.equal(calls, 2);
  await assert.doesNotReject(load(-HOUR), 'cofnięty zegar');
});

test('wolna odpowiedź opóźnia plan tylko raz, a po nadejściu można z niej korzystać', async () => {
  let calls = 0;
  let resolve;
  const slow = new Promise((done) => { resolve = done; });
  const http = { getJson: () => { calls += 1; return slow; } };
  const load = (ms, waitMs) => loadForecast({ http, now: new Date(NOW.getTime() + ms), date: DATE, waitMs });

  assert.equal((await load(0, 10)).error, 'WEATHER_UNAVAILABLE');
  assert.equal((await load(1000, 60_000)).error, 'WEATHER_UNAVAILABLE', 'bez czekania');
  const shared = load(FAILURE_MS, 60_000);
  assert.equal(calls, 1, 'to samo zapytanie');
  resolve(makePayload());
  assert.equal((await shared).samples.size, 72);
  assert.equal((await load(FAILURE_MS + 1, 1000)).samples.size, 72);
});
