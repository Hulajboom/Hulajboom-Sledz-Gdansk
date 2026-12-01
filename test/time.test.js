import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { promisify } from 'node:util';
import {
  addDays, addMinutes, diffDays, isoTimeRange, isValidDate, isValidTime, localToMs, makeDate, minutesToTime, msToIso,
  parseIso, timeToMinutes, toIso, toLocal, today, weekday,
} from '../server/core/time.js';
import { machineRange, parsePolishDateTime } from '../server/core/polishDate.js';

test('czas lokalny dostaje przesunięcie zimowe lub letnie', () => {
  assert.equal(toIso('2026-12-01', '18:00'), '2026-12-01T18:00:00+01:00');
  assert.equal(toIso('2026-07-01', '18:00'), '2026-07-01T18:00:00+02:00');
  assert.equal(toIso('2026-12-01', '00:00'), '2026-12-01T00:00:00+01:00');
  assert.deepEqual(toLocal('2026-12-01T23:30:00Z'), { date: '2026-12-02', time: '00:30' });
  assert.deepEqual(toLocal(new Date('2026-07-01T22:15:00Z')), { date: '2026-07-02', time: '00:15' });
});

test('zmiana czasu w marcu: godzina, której nie ma, daje null albo przesunięcie', () => {
  assert.equal(toIso('2026-03-29', '01:59'), '2026-03-29T01:59:00+01:00');
  assert.equal(toIso('2026-03-29', '02:00'), null);
  assert.equal(toIso('2026-03-29', '02:59'), null);
  assert.equal(toIso('2026-03-29', '03:00'), '2026-03-29T03:00:00+02:00');
  assert.equal(msToIso(localToMs('2026-03-29', '02:30', { gap: 'forward' })), '2026-03-29T03:30:00+02:00');
});

test('zmiana czasu w październiku: powtórzona godzina to domyślnie pierwsze wystąpienie', () => {
  assert.equal(toIso('2026-10-25', '01:59'), '2026-10-25T01:59:00+02:00');
  assert.equal(toIso('2026-10-25', '02:30'), '2026-10-25T02:30:00+02:00');
  assert.equal(msToIso(localToMs('2026-10-25', '02:30', { fold: 'later' })), '2026-10-25T02:30:00+01:00');
  assert.equal(toIso('2026-10-25', '03:00'), '2026-10-25T03:00:00+01:00');
  assert.deepEqual(toLocal('2026-10-25T00:30:00Z'), { date: '2026-10-25', time: '02:30' });
  assert.deepEqual(toLocal('2026-10-25T01:30:00Z'), { date: '2026-10-25', time: '02:30' });
});

test('niepoprawne dane dają null', () => {
  for (const date of ['2026-02-31', '2026-02-29', '2026-13-01', '2026-1-1', '0000-00-00', '', null, undefined, 20261201]) {
    assert.equal(isValidDate(date), false, String(date));
    assert.equal(toIso(date, '10:00'), null, String(date));
    assert.equal(addDays(date, 1), null, String(date));
    assert.equal(weekday(date), null, String(date));
  }
  for (const time of ['24:00', '9:00', '12:60', '', null, 900]) {
    assert.equal(isValidTime(time), false, String(time));
    assert.equal(toIso('2026-12-01', time), null, String(time));
  }
  assert.equal(makeDate(2026, 2, 31), null);
  assert.equal(makeDate(2028, 2, 29), '2028-02-29');
  for (const value of [null, undefined, Number.NaN, '', '2026-12-01', new Date('x')]) {
    assert.equal(toLocal(value), null, String(value));
  }
});

test('parseIso czyta przesunięcia, a czas bez przesunięcia traktuje jako warszawski', () => {
  const expected = Date.parse('2026-12-01T17:00:00Z');
  for (const value of [
    '2026-12-01T18:00:00+01:00', '2026-12-01T18:00+0100', '2026-12-01T17:00:00Z', '2026-12-01T17:00:00.000z',
    '2026-12-01T18:00:00', '2026-12-01 18:00', ' 2026-12-01T12:00:00-05:00 ',
  ]) assert.equal(parseIso(value), expected, value);
  for (const value of ['2026-12-01', '2026-02-31T10:00:00Z', '2026-12-01T25:00', '2026-03-29T02:30', '1 grudnia', null]) {
    assert.equal(parseIso(value), null, String(value));
  }
});

test('data z przedziałem godzin to nie strefa czasowa (także -12:00, która istnieje)', () => {
  const now = new Date('2026-12-01T10:00:00Z');
  const day = (start, end, dateEnd = '2026-12-07') => ({
    start: `2026-12-07T${start}:00+01:00`, end: end && `${dateEnd}T${end}:00+01:00`, dateStart: '2026-12-07', dateEnd,
  });
  for (const [text, expected] of [
    ['2026-12-07 15:00-17:00', day('15:00', '17:00')],
    ['2026-12-07T10:00-12:00', day('10:00', '12:00')],
    ['2026-12-07T10:00 - 12:00', day('10:00', '12:00')],
    ['2026-12-07T22:00-01:00', { ...day('22:00', null), end: '2026-12-08T01:00:00+01:00', dateEnd: '2026-12-08' }],
  ]) {
    assert.deepEqual(parsePolishDateTime(text, { now }), expected, text);
    assert.deepEqual(machineRange(text, null), expected, `machineRange ${text}`);
    assert.equal(parseIso(text), null, `parseIso ${text}`);
  }
  assert.deepEqual(isoTimeRange('2026-12-07T10:00-12:00'), { date: '2026-12-07', from: '10:00', to: '12:00' });
  for (const value of ['2026-02-30 10:00-12:00', '2026-12-07 25:00-26:00', '2026-12-07T10:00:00-05:00', null]) {
    assert.equal(isoTimeRange(value), null, String(value));
  }
  // Niejasny zapis: ani strefa, ani przedział.
  assert.deepEqual(parsePolishDateTime('2026-12-07T10:00-0500', { now }), {
    start: null, end: null, dateStart: null, dateEnd: null,
  });
  // Poprawne zapisy ISO ze strefą działają jak dotąd.
  for (const [text, start] of [
    ['2026-12-07T10:00:00-05:00', '2026-12-07T16:00:00+01:00'], ['2026-12-07T10:00+01:00', '2026-12-07T10:00:00+01:00'],
    ['2026-12-07T10:00:00Z', '2026-12-07T11:00:00+01:00'], ['2026-12-07 15:00', '2026-12-07T15:00:00+01:00'],
  ]) assert.equal(parsePolishDateTime(text, { now }).start, start, text);
});

test('daty i godziny: dzień tygodnia, dodawanie, różnice', () => {
  assert.equal(weekday('2026-12-01'), 2);
  assert.equal(weekday('2026-12-06'), 0);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-29', 1), '2026-03-30');
  assert.equal(addDays('2026-10-25', -1), '2026-10-24');
  assert.equal(diffDays('2026-10-24', '2026-10-26'), 2);
  assert.equal(diffDays('2026-12-02', '2026-12-01'), -1);
  assert.equal(today(new Date('2026-12-01T23:00:00Z')), '2026-12-02');
  assert.equal(today(new Date('2026-07-01T21:59:00Z')), '2026-07-01');
  assert.equal(timeToMinutes('12:30'), 750);
  assert.equal(minutesToTime(750), '12:30');
  assert.equal(minutesToTime(1440), null);
  assert.equal(addMinutes('12:45', 30), '13:15');
  assert.equal(addMinutes('12:45', -60), '11:45');
  assert.equal(addMinutes('23:45', 30), null);
});

test('wyniki nie zależą od strefy systemu', async () => {
  const modules = ['time', 'polishDate', 'filter'].map((name) => (
    JSON.stringify(new URL(`../server/core/${name}.js`, import.meta.url).href)
  ));
  const script = `
    const time = await import(${modules[0]});
    const { parsePolishDateTime } = await import(${modules[1]});
    const { isFinished } = await import(${modules[2]});
    const now = new Date('2026-12-31T23:30:00Z');
    console.log(JSON.stringify({
      offset: new Date('2026-07-01T12:00:00Z').getTimezoneOffset(),
      results: [
        time.today(now), time.toIso('2026-12-01', '18:00'), time.toIso('2026-03-29', '02:30'),
        time.toIso('2026-10-25', '02:30'), time.toLocal(now), time.weekday('2026-12-01'),
        time.parseIso('2026-12-01T18:00'), time.addDays('2026-03-28', 1),
        parsePolishDateTime('28.12, 22:00-02:00', { now }),
        isFinished({ kind: 'event', dateStart: '2026-12-31', start: null, end: null, dateEnd: null }, now),
      ],
    }));
  `;
  const outputs = [];
  // Przesunięcie sprawdza, czy TZ naprawdę zadziałało (Git Bash na Windows potrafi je pominąć).
  for (const [zone, offset] of [['UTC', 0], ['America/New_York', 240], ['Pacific/Kiritimati', -840], ['Europe/Warsaw', -120]]) {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--input-type=module', '-e', script],
      { env: { ...process.env, TZ: zone } },
    );
    const output = JSON.parse(stdout);
    assert.equal(output.offset, offset, `TZ=${zone} nie zadziałało`);
    outputs.push(output.results);
  }
  for (const results of outputs) assert.deepEqual(results, outputs[0]);
  assert.equal(outputs[0][0], '2027-01-01');
  assert.equal(outputs[0][1], '2026-12-01T18:00:00+01:00');
  assert.equal(outputs[0].at(-1), true);
});
