import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHttp, createOfflineHttp, MAX_EXPIRES_MS } from '../server/core/http.js';
import { loadDistricts } from '../server/core/places.js';
import {
  CACHE_MS, FAILURE_MS, FORECAST_POINT, FORECAST_URL, loadForecast, parseForecast, WEATHER_SOURCE, weatherInWindow,
} from '../server/core/weather.js';
import { makeClock, makeFetch, status, text } from './helpers.js';

const NOW = new Date('2026-12-01T10:00:00Z'); // 11:00 w Warszawie
const DATE = '2026-12-02';
const HOUR = 3_600_000;
const ROBOTS_URL = 'https://api.met.no/robots.txt';
const WINDOW = { date: DATE, from: '12:00', to: '15:00' };

/** Jeden wpis w formacie MET Norway (Locationforecast 2.0 `complete`); liczby są zmyślone. */
function entry(time, { temp = 3.5, precip = 0, symbol = 'cloudy', prob6 = 10 } = {}) {
  return {
    time: new Date(time).toISOString().replace('.000Z', 'Z'),
    data: {
      instant: { details: { air_temperature: temp } },
      next_1_hours: { summary: { symbol_code: symbol }, details: { precipitation_amount: precip } },
      next_6_hours: { summary: { symbol_code: symbol }, details: { precipitation_amount: 0, probability_of_precipitation: prob6 } },
    },
  };
}

/** Wpisy co godzinę od `start` (UTC). `changes`: wartości wpisu w podanej chwili. */
function makePayload({ start = '2026-12-01T00:00:00Z', hours = 72, changes = {} } = {}) {
  const first = Date.parse(start);
  const overrides = new Map(Object.entries(changes).map(([iso, values]) => [Date.parse(iso), values]));
  return {
    type: 'Feature',
    properties: {
      timeseries: Array.from({ length: hours }, (_, index) => {
        const time = first + index * HOUR;
        return entry(time, overrides.get(time));
      }),
    },
  };
}

function read(changes = {}, window = WINDOW, { now = NOW, ...options } = {}) {
  const samples = parseForecast(makePayload({ ...options, changes }));
  return weatherInWindow({ samples, error: null }, window, now);
}

/** Chwila w Warszawie (zimą UTC+1). */
const at = (time, date = DATE) => `${date}T${time}:00+01:00`;

test('adres: stały punkt Śródmieścia, 4 miejsca po przecinku, bez danych użytkownika', async () => {
  const { lat, lon } = (await loadDistricts()).find(({ id }) => id === 'srodmiescie');
  assert.deepEqual(FORECAST_POINT, { lat, lon });
  const { origin, pathname, searchParams } = new URL(FORECAST_URL);
  assert.equal(origin + pathname, 'https://api.met.no/weatherapi/locationforecast/2.0/complete');
  assert.deepEqual(Object.fromEntries(searchParams), { lat: lat.toFixed(4), lon: lon.toFixed(4) });
  assert.equal(WEATHER_SOURCE.name, 'MET Norway');
});

test('temperatura, opad i symbol dotyczą początku godziny; prawdopodobieństwo z okna 6 h', () => {
  // Blok 12:00–18:00 UTC to 13:00–19:00 w Warszawie; godzina 12:00 należy do bloku 06–12 UTC.
  const result = read({
    [at('12:00')]: { temp: 1, precip: 0.2, symbol: 'lightrain' },
    '2026-12-02T06:00:00Z': { prob6: 20 },
    '2026-12-02T12:00:00Z': { prob6: 60 },
  });
  assert.deepEqual(result, {
    date: DATE,
    hours: [
      { time: '12:00', temp: 1, precipProb: 20, precip: 0.2, code: 'lightrain' },
      { time: '13:00', temp: 3.5, precipProb: 60, precip: 0, code: 'cloudy' },
      { time: '14:00', temp: 3.5, precipProb: 60, precip: 0, code: 'cloudy' },
    ],
    rainRisk: true,
    rainFrom: '13:00',
    source: WEATHER_SOURCE,
    message: null,
  });
  // Ruchome okna z wpisów w środku bloku nie liczą się, gdy jest wpis z początku bloku.
  assert.equal(read({ [at('14:00')]: { prob6: 99 } }).rainRisk, false);
});

test('na początku prognozy blok bierze najwcześniejszy wpis nie późniejszy niż godzina', () => {
  const now = new Date('2026-12-02T09:00:00Z');
  const window = { date: DATE, from: '10:00', to: '13:00' };
  // Prognoza zaczyna się o 09:00 UTC, więc wpisu z 06:00 UTC nie ma.
  const result = read({ '2026-12-02T09:00:00Z': { prob6: 55 }, '2026-12-02T10:00:00Z': { prob6: 0 } }, window,
    { now, start: '2026-12-02T09:00:00Z', hours: 24 });
  assert.deepEqual(result.hours.map(({ time, precipProb }) => [time, precipProb]), [['10:00', 55], ['11:00', 55], ['12:00', 55]]);
  assert.equal(result.rainRisk, true);
});

test('niepełna godzina liczy się w całości, a okno do 23:59 obejmuje godzinę 23', () => {
  const hours = (from, to) => read({}, { date: DATE, from, to }).hours.map(({ time }) => time);
  assert.deepEqual(hours('12:30', '14:00'), ['12:00', '13:00']);
  assert.deepEqual(hours('12:30', '14:01'), ['12:00', '13:00', '14:00']);
  assert.deepEqual(hours('12:59', '13:00'), ['12:00']);
  assert.deepEqual(hours('22:30', '23:59'), ['22:00', '23:00']);
  assert.equal(hours('00:00', '23:59').length, 24);
});

test('próg 50% i brakujące wartości: true, null i false', () => {
  const risk = (changes) => {
    const { rainRisk, rainFrom, message } = read(changes);
    return [rainRisk, rainFrom, message?.code ?? null];
  };
  assert.deepEqual(risk({}), [false, null, null]);
  assert.deepEqual(risk({ '2026-12-02T12:00:00Z': { prob6: 49 } }), [false, null, null]);
  assert.deepEqual(risk({ '2026-12-02T12:00:00Z': { prob6: 50 } }), [true, '13:00', null]);
  assert.deepEqual(risk({ '2026-12-02T06:00:00Z': { prob6: null } }), [null, null, 'WEATHER_INCOMPLETE']);
  assert.deepEqual(risk({ '2026-12-02T06:00:00Z': { prob6: null }, '2026-12-02T12:00:00Z': { prob6: 80 } }), [true, '13:00', null]);

  // Prognoza kończy się 2.12 o 23:00 UTC: godziny 3.12 nie mają danych.
  const none = read({}, { date: '2026-12-04', from: '12:00', to: '13:00' });
  assert.deepEqual([none.hours, none.rainRisk, none.message.code], [[], null, 'WEATHER_UNAVAILABLE']);
});

test('wpisy co 6 godzin: brak temperatury w godzinach pośrednich to null, nie zgadujemy', () => {
  const sparse = {
    type: 'Feature',
    properties: { timeseries: ['2026-12-02T06:00:00Z', '2026-12-02T12:00:00Z', '2026-12-02T18:00:00Z'].map((time) => entry(Date.parse(time))) },
  };
  const result = weatherInWindow({ samples: parseForecast(sparse), error: null }, WINDOW, NOW);
  assert.deepEqual(result.hours.map(({ temp, precipProb }) => [temp, precipProb]), [[null, 10], [3.5, 10], [null, 10]]);
  assert.equal(result.rainRisk, false);
});

test('dziś minione godziny się nie liczą', () => {
  const now = new Date('2026-12-01T13:20:00+01:00');
  const window = { date: '2026-12-01', from: '10:00', to: '16:00' };
  const past = read({}, window, { now });
  assert.deepEqual(past.hours.map(({ time }) => time), ['13:00', '14:00', '15:00']);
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
  const far = await readDay('2026-12-10');
  assert.deepEqual([far.hours, far.rainRisk, far.message], [[], null, { code: 'WEATHER_TOO_FAR', data: { lastDate: '2026-12-09' } }]);
  assert.equal((await readDay('2026-11-30')).message.code, 'WEATHER_PAST');
  assert.equal(calls.length, 0);
});

test('dni zmiany czasu: 23 i 25 godzin', () => {
  const hoursOf = (date, start) => {
    const now = new Date(Date.parse(start) - HOUR);
    return read({}, { date, from: '00:00', to: '23:59' }, { now, start, hours: 48 });
  };
  const spring = hoursOf('2026-03-29', '2026-03-28T23:00:00Z');
  assert.deepEqual([spring.hours.length, spring.rainRisk], [23, false]);
  assert.deepEqual(spring.hours.slice(0, 4).map(({ time }) => time), ['00:00', '01:00', '03:00', '04:00']);
  const autumn = hoursOf('2026-10-25', '2026-10-24T22:00:00Z');
  assert.deepEqual([autumn.hours.length, autumn.rainRisk], [25, false]);
  assert.deepEqual(autumn.hours.slice(0, 5).map(({ time }) => time), ['00:00', '01:00', '02:00', '02:00', '03:00']);
});

test('parseForecast: błędne wartości to null, a błędna struktura odrzuca odpowiedź', () => {
  const payload = makePayload({ hours: 6 });
  const values = [null, '50', 101, -1, 0, 100];
  payload.properties.timeseries.forEach(({ data }, index) => {
    data.next_6_hours.details.probability_of_precipitation = values[index];
    data.next_1_hours.details.precipitation_amount = [Number.NaN, Infinity, -1, 0, null, 2.5][index];
  });
  delete payload.properties.timeseries[0].data.next_1_hours;
  payload.properties.timeseries[1].data.next_1_hours.summary.symbol_code = '<b>x</b>';
  const samples = [...parseForecast(payload).values()];
  assert.deepEqual(samples.map(({ prob6 }) => prob6), [null, null, null, null, 0, 100]);
  assert.deepEqual(samples.map(({ precip }) => precip), [null, null, null, 0, null, 2.5]);
  assert.deepEqual(samples.map(({ code }) => code).slice(0, 3), [null, null, 'cloudy']);

  const withSeries = (change) => {
    const copy = makePayload({ hours: 3 });
    change(copy.properties.timeseries);
    return copy;
  };
  for (const bad of [
    null, [], 'tekst', {}, { properties: {} }, { properties: { timeseries: [] } }, { properties: { timeseries: 'x' } },
    withSeries((series) => { series[1].time = series[0].time; }),
    withSeries((series) => { series[1].time = '2026-12-01T01:00:00+01:00'; }),
    withSeries((series) => { series[1].time = '2026-12-01T01:30:00Z'; }),
    withSeries((series) => { series.reverse(); }),
    withSeries((series) => { series[2].data = null; }),
    makePayload({ hours: 1001 }),
  ]) {
    assert.equal(parseForecast(bad), null, JSON.stringify(bad)?.slice(0, 80));
  }
});

test('cache: co najmniej 30 minut, dłużej do Expires, a robots.txt jest sprawdzany najpierw', async () => {
  const { clock, sleep, advance } = makeClock();
  const expires = new Date(clock() + 50 * 60_000).toUTCString();
  const { fetch, urls, calls } = makeFetch({ [FORECAST_URL]: text(JSON.stringify(makePayload()), { expires }) }, clock);
  const http = createHttp({ fetch, clock, sleep });
  const load = (date) => loadForecast({ http, now: NOW, date });
  const results = await Promise.all([load('2026-12-01'), load(DATE), load('2026-12-08')]);
  assert.ok(results.every(({ samples }) => samples.size === 72));
  assert.deepEqual(urls(), [ROBOTS_URL, FORECAST_URL]);
  assert.match(calls[1].headers['User-Agent'], /^HackathonCityGuide\//);
  advance(CACHE_MS + 10 * 60_000);
  await load(DATE);
  assert.equal(urls().length, 2, 'przed Expires nie pytamy ponownie');
  advance(10 * 60_000);
  await load(DATE);
  assert.deepEqual(urls().slice(2), [FORECAST_URL]);
});

test('Expires: brak albo minione to 30 minut, odległe najwyżej MAX_EXPIRES_MS', async () => {
  for (const [expires, lifetime] of [[null, CACHE_MS], ['Thu, 01 Jan 1970 00:00:00 GMT', CACHE_MS], ['x', CACHE_MS],
    [new Date(Date.parse('2026-12-01T10:00:00Z') + 30 * HOUR).toUTCString(), MAX_EXPIRES_MS]]) {
    const { clock, sleep, advance } = makeClock();
    const headers = expires ? { expires } : {};
    const { fetch, urls } = makeFetch({ [FORECAST_URL]: text(JSON.stringify(makePayload()), headers) }, clock);
    const http = createHttp({ fetch, clock, sleep });
    await loadForecast({ http, now: NOW, date: DATE });
    advance(lifetime - 1000);
    await loadForecast({ http, now: NOW, date: DATE });
    assert.equal(urls().length, 2, String(expires));
    advance(1000);
    await loadForecast({ http, now: NOW, date: DATE });
    assert.equal(urls().length, 3, String(expires));
  }
});

test('zakaz w robots.txt oznacza brak pogody, a nie obejście', async () => {
  const { clock, sleep } = makeClock();
  const { fetch, urls } = makeFetch({
    [ROBOTS_URL]: text('User-agent: *\nDisallow: /weatherapi/'), [FORECAST_URL]: text(JSON.stringify(makePayload())),
  }, clock);
  const forecast = await loadForecast({ http: createHttp({ fetch, clock, sleep }), now: NOW, date: DATE });
  assert.deepEqual(forecast, { samples: null, error: 'WEATHER_BLOCKED' });
  assert.deepEqual(urls(), [ROBOTS_URL]);
  const result = weatherInWindow(forecast, WINDOW, NOW);
  assert.deepEqual([result.hours, result.rainRisk, result.message], [[], null, { code: 'WEATHER_BLOCKED', data: {} }]);
});

test('awaria i niepoprawna odpowiedź nie rzucają błędu', async () => {
  for (const page of [status(500), status(403), text('nie json'), text('{"error":true}')]) {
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
