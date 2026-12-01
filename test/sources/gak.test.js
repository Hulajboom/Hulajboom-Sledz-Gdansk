import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { HttpError } from '../../server/core/errors.js';
import { normalizeActivity } from '../../server/core/normalize.js';
import gak, { readEvent } from '../../server/sources/gak.js';
import {
  combine, findDates, plain, readExhibition, readRule, readTimes, readWhen, resolveDates,
} from '../../server/sources/gak/schedule.js';

const FIXTURES = path.resolve(import.meta.dirname, '../fixtures/gak');
const CALENDAR_URL = 'https://gak.gda.pl/kalendarz-wydarzen/';
const NEXT_URL = `${CALENDAR_URL}?msc=01-2027`;
const PAGE_URL = 'https://gak.gda.pl/przyklad/';
const NOW = new Date('2026-12-01T09:00:00Z');

const read = (name) => readFile(path.join(FIXTURES, name), 'utf8');
const meta = JSON.parse(await read('meta.json'));
const calendar = await read('calendar-2026-12.html');
const nextCalendar = await read('calendar-2027-01.html');
const allPages = await Promise.all(meta.files.filter(({ file }) => file.startsWith('event-'))
  .map(async ({ file, url }) => ({ file, url: new URL(url).href, html: await read(file) })));
/** Te strony pobrano później niż kalendarz, więc nie ma ich na jego liście. */
const LATER = ['event-mikolajkowe-brak-miejsc.html', 'event-antropologia-online.html'];
const pages = allPages.filter(({ file }) => !LATER.includes(file));
const pageOf = (name) => allPages.find(({ file }) => file === `event-${name}.html`);
const normalize = (raw, now = NOW) => raw.map((record) => normalizeActivity(record, { source: gak, now }));

/** Rekordy ze strony z fixture. */
function fromFixture(name, now = NOW) {
  const { html, url } = pageOf(name);
  const { records, skipped } = readEvent(html, { url, now });
  return { records: normalize(records, now), skipped };
}

/** Najmniejsza strona wydarzenia o prawdziwej budowie. Wartości w tym pliku są zmyślone. */
function makePage({
  title = 'Przykład', data = '05.12.26 sobota', godzina = '18:00', wstep = 'bezpłatny',
  adres = 'GAK. Gama, ul. Starowiejska 15/16, Gdańsk-Letnica', dla = 'Dorośli', categories = ['spotkanie'], body = '',
} = {}) {
  const fields = Object.entries({ data, godzina, wstęp: wstep, adres, 'dla kogo?': dla });
  return `<link rel="canonical" href="${PAGE_URL}"><main><div class="gak-category-box">
    ${categories.map((name) => `<div class="gak-event-category"><span>${name}</span></div>`).join('')}</div>
    <h1 class="gak-event-header__text">${title}</h1><ol>
    ${fields.map(([label, value]) => `<li class="gak-event-details__element"><p>${label}</p><p>${value}</p></li>`).join('')}
    </ol><div class="gak-event-editable">${body}</div></main>`;
}

function readExample(options, { now = NOW, card = null } = {}) {
  const { records, skipped } = readEvent(makePage(options), { url: PAGE_URL, card, now });
  return { records: normalize(records, now), skipped };
}

const when = (value, rest = '') => `<p><strong>Kiedy:</strong> ${value}<br>${rest}</p>`;
const times = ({ records }) => records.map(({ start, end, dateStart, dateEnd }) => [start, end, dateStart, dateEnd]);
const starts = ({ records }) => records.map(({ start, dateStart }) => start ?? dateStart);
const price = ({ price: { free, min, max } }) => ({ free, min, max });
const access = ({ access: { sourceUrl, ...fields } }) => [...Object.values(fields), sourceUrl];
const isAbout = (slug) => ({ source }) => source.url === `https://gak.gda.pl/${slug}/`;

test('parse: wszystkie terminy z prawdziwych stron', () => {
  const records = normalize(gak.parse({ calendars: [calendar], pages }, { now: NOW }));
  const found = records.map(({ source, start, end, dateStart, dateEnd }) => (
    [new URL(source.url).pathname.slice(1, 14), start?.slice(0, 16) ?? dateStart, end?.slice(11, 16) ?? (start ? null : dateEnd)]
  )).sort();
  assert.deepEqual(found, [
    ['otwarte-spotk', '2026-12-02T18:00', null],
    ['otwarte-spotk', '2026-12-09T18:00', null],
    ['otwarte-spotk', '2026-12-16T18:00', null],
    ['seniorki-seni', '2026-12-01T12:00', '14:00'],
    ['seniorki-seni', '2026-12-15T12:00', '14:00'],
    ['mistrzowie-il', '2026-12-12T11:00', '12:00'],
    ['mistrzowie-il', '2026-12-12T12:30', '14:00'],
    ['tuwim-zrobmy-', '2026-12-01T17:30', null],
    ['tuwim-zrobmy-', '2026-12-08T17:30', null],
    ['kultura-laczy', '2026-12-05T10:00', '13:00'],
    ['kultura-laczy', '2026-12-06T10:00', '13:00'],
    ['kultura-laczy', '2026-12-06T13:00', '15:00'],
    ['obecnosc-miej', '2026-11-24', '2027-01-29'],
    ['spotkania-kom', '2026-12-04T18:00', '20:00'],
    ['weekend-mikol', '2026-12-04', '2026-12-06'],
    ['piatki-z-klas', '2026-12-04T18:00', null],
    ['slam-w-blokow', '2026-12-05T19:00', null],
    ['danka-zlodzie', '2026-12-06T11:00', null],
    ['danka-zlodzie', '2026-12-06T15:00', null],
    ['tworczy-stol-', '2026-12-07T15:00', '17:00'],
    ['tworczy-stol-', '2026-12-14T15:00', '17:00'],
    ['spotkania-wil', '2026-12-08T18:00', null],
    ['peligro-morta', '2026-12-10', '2027-02-26'],
    ['rozswietl-swi', '2026-12-13T12:00', null],
    ['pierniki-w-pl', '2026-12-14T17:30', '18:30'],
    ['pierniki-w-pl', '2026-12-14T19:00', '20:00'],
    ['skorupka-spek', '2026-12-20T17:00', null],
  ].sort());
  assert.equal(new Set(records.map(({ id }) => id)).size, 27);
  assert.ok(records.every(({ kind, phone, source }) => (
    kind === 'event' && phone === null && source.url.startsWith('https://gak.gda.pl/')
  )));
});

test('„Twórczy stół”: terminy z „Kiedy:”, a nie z nieaktualnego pola „data”', () => {
  const { records } = fromFixture('tworczy-stol-cykl');
  assert.deepEqual(times({ records }), [
    ['2026-12-07T15:00:00+01:00', '2026-12-07T17:00:00+01:00', '2026-12-07', '2026-12-07'],
    ['2026-12-14T15:00:00+01:00', '2026-12-14T17:00:00+01:00', '2026-12-14', '2026-12-14'],
  ]);
  const [first] = records;
  assert.equal(first.title, 'Twórczy stół | spotkania dla dzieci z Ukrainy i Białorusi');
  assert.equal(first.description, 'Twórczy stół to sąsiedzkie spotkania dla dzieci z Ukrainy i Białorusi, które mieszkają we Wrzeszczu Dolnym.');
  assert.deepEqual([first.venueName, first.address], ['GAK Winda', 'ul. Racławicka 17, Gdańsk-Wrzeszcz']);
  assert.deepEqual(price(first), { free: true, min: 0, max: 0 });
  assert.equal(first.price.raw, 'wstęp: bezpłatny, zapisy');
  assert.deepEqual([first.category, first.tags, first.audience], ['spotkania', ['spotkanie', 'warsztat'], ['dzieci']]);
  // Sam podjazd nie oznacza drogi bez schodów.
  assert.deepEqual(access(first), [null, null, null, null, null]);

  const october = fromFixture('tworczy-stol-cykl', new Date('2026-10-20T10:00:00Z'));
  assert.deepEqual(starts(october), [
    '2026-11-09T15:00:00+01:00', '2026-11-23T15:00:00+01:00', '2026-12-07T15:00:00+01:00', '2026-12-14T15:00:00+01:00',
  ]);
  assert.deepEqual(starts(fromFixture('tworczy-stol-cykl', new Date('2026-10-05T06:00:00Z')))
    .slice(0, 2), ['2026-10-05T15:00:00+02:00', '2026-10-19T15:00:00+02:00']);
});

test('„Weekend Mikołajkowy”: trzy dni bez godziny, mimo godzin w programie', () => {
  const { records: [weekend, ...others] } = fromFixture('weekend-bez-godziny');
  assert.equal(others.length, 0);
  assert.deepEqual(times({ records: [weekend] }), [[null, null, '2026-12-04', '2026-12-06']]);
  assert.deepEqual([weekend.price.raw, price(weekend)], ['wstęp: 0–15 zł', { free: null, min: 0, max: 15 }]);
  assert.deepEqual([weekend.category, weekend.audience], ['film', ['dzieci', 'rodziny', 'młodzież']]);
  assert.deepEqual([weekend.venueName, weekend.address], ['GAK Winda', 'ul. Racławicka 17, Gdańsk Wrzeszcz Dolny']);
});

test('„Danka”: dwa spektakle tego samego dnia w różnych miejscach', () => {
  const [winda] = fromFixture('danka-bilety').records;
  const [domSztuki] = fromFixture('danka-dom-sztuki').records;
  const base = 'https://gak.gda.pl/danka-zlodziejka-swiat-teatr-barnaby-spektakl-familijny';
  const facts = ({ start, end, venueName, address, source }) => [start, end, venueName, address, source.url];
  // „Około 60 minut” nie jest godziną zakończenia.
  assert.deepEqual(facts(winda), ['2026-12-06T11:00:00+01:00', null, 'GAK Winda', 'ul. Racławicka 17, Wrzeszcz Dolny', `${base}/`]);
  assert.deepEqual(facts(domSztuki), ['2026-12-06T15:00:00+01:00', null, 'GAK Dom Sztuki', 'ul. Stryjewskiego 25, Stogi', `${base}-2/`]);
  assert.notEqual(winda.id, domSztuki.id);
  for (const record of [winda, domSztuki]) {
    assert.equal(record.title, '„Danka złodziejka świąt” | Teatr Barnaby | spektakl familijny');
    assert.deepEqual([record.price.raw, price(record)], ['wstęp: bilety 10 zł', { free: false, min: 10, max: 10 }]);
    assert.deepEqual([record.category, record.audience], ['teatr', ['rodziny']]);
  }
});

test('terminy: data z tekstu jest ważniejsza niż inna data na karcie i w polu „data”', () => {
  assert.match(calendar.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), /05 listopad , 03 grudzień Spotkania komiksowe/);
  assert.deepEqual(times(fromFixture('komiksy-inna-data-na-karcie')), [
    ['2026-12-04T18:00:00+01:00', '2026-12-04T20:00:00+01:00', '2026-12-04', '2026-12-04'],
  ]);
});

test('kilka godzin w jednym dniu i miejscu to osobne terminy', () => {
  const { records } = fromFixture('pierniki-dwie-tury');
  assert.deepEqual(records.map(({ start, end }) => [start, end]), [
    ['2026-12-14T17:30:00+01:00', '2026-12-14T18:30:00+01:00'],
    ['2026-12-14T19:00:00+01:00', '2026-12-14T20:00:00+01:00'],
  ]);

  const severalPlaces = when('6 grudnia 2026, godz. 11:00 i 15:00', 'Gdzie: Winda GAK<br>Gdzie: Dom Sztuki GAK');
  const { records: [unclear, ...others] } = readExample({ data: '06.12.26', godzina: '11:00', body: severalPlaces });
  assert.equal(others.length, 0);
  assert.deepEqual([unclear.start, unclear.dateStart, unclear.venueName, unclear.address], [null, '2026-12-06', null, null]);
});

test('kilka pól „Kiedy:”: każde ma własne miejsce', () => {
  const { records } = fromFixture('seniorki-wiele-miejsc');
  assert.deepEqual(records.map(({ start, end, venueName, address }) => [start, end, venueName, address]), [
    ['2026-12-01T12:00:00+01:00', '2026-12-01T14:00:00+01:00', 'GAK Dom Sztuki', null],
    ['2026-12-15T12:00:00+01:00', '2026-12-15T14:00:00+01:00', 'GAK Stacja Orunia', null],
  ]);
});

test('program: data i godzina w wierszu, miejsce przy pozycji', () => {
  const { records } = fromFixture('kultura-laczy-program');
  assert.deepEqual(records.map(({ start, end, venueName, address }) => [start, end, venueName, address]), [
    // Miejsce zbiórki dostaną tylko zapisane osoby.
    ['2026-12-05T10:00:00+01:00', '2026-12-05T13:00:00+01:00', null, null],
    ['2026-12-06T10:00:00+01:00', '2026-12-06T13:00:00+01:00', 'GAK Gama', 'ul. Uczniowska 10, Gdańsk Letnica'],
    ['2026-12-06T13:00:00+01:00', '2026-12-06T15:00:00+01:00', 'GAK Gama', 'ul. Uczniowska 10, Gdańsk Letnica'],
  ]);
  assert.deepEqual(starts(fromFixture('piatki-z-klasyka-niedostepna-sala')), ['2026-12-04T18:00:00+01:00']);

  const body = `${when('3 października – 6 grudnia 2026')}<h3>Program</h3>
    <h4>5 grudnia 2026, godz. 10:00</h4><p>Gdzie: Gama GAK</p><h4>6 grudnia 2026, godz. 10:00</h4><p>Bez miejsca.</p>`;
  const places = readExample({ data: '03.10.26', body }).records.map(({ venueName, address }) => [venueName, address]);
  assert.deepEqual(places, [['GAK Gama', null], [null, null]]);
});

test('program: daty bez roku i godziny pod nagłówkiem z datą', () => {
  const { records } = fromFixture('tuwim-program-bez-roku');
  assert.deepEqual(starts({ records }), ['2026-12-01T17:30:00+01:00', '2026-12-08T17:30:00+01:00']);
  // Bez „Gdzie:” dzielnica z pola „adres” nie staje się nazwą miejsca.
  assert.deepEqual([records[0].venueName, records[0].address], [null, 'Zaspa Młyniec, ul. Pilotów 11']);

  const masters = fromFixture('mistrzowie-program-godziny').records;
  assert.deepEqual(times({ records: masters }), [
    ['2026-12-12T11:00:00+01:00', '2026-12-12T12:00:00+01:00', '2026-12-12', '2026-12-12'],
    ['2026-12-12T12:30:00+01:00', '2026-12-12T14:00:00+01:00', '2026-12-12', '2026-12-12'],
  ]);
  assert.deepEqual([masters[0].venueName, masters[0].address], [null, 'Park Oruński, Nowiny 2B']);
  assert.deepEqual([masters[0].category, masters[0].audience], ['spotkania', ['dorośli', 'dzieci', 'młodzież']]);
});

test('program: terminy spoza tej części strony się nie liczą', () => {
  const signup = '<h3>Zapisy</h3><p>5 grudnia 2026, godz. 12:00</p>';
  assert.equal(readExample({ body: when('od 1 września do 12 grudnia 2026, wybrane soboty') + signup }).skipped, 'UNSUPPORTED_SCHEDULE');
  const body = `<h3>Program</h3><p>12 grudnia 2026, godz. 18:00</p>${signup}`;
  assert.deepEqual(starts(readExample({ data: '12.12.26', body })), ['2026-12-12T18:00:00+01:00']);
});

test('reguła z końcem: trwający cykl, najwyżej 31 dni naprzód i bez świąt', () => {
  const { records } = fromFixture('cyrk-regula-z-koncem');
  // „Czasem do 21:00”, więc koniec jest nieznany.
  assert.deepEqual(times({ records }), [
    ['2026-12-02T18:00:00+01:00', null, '2026-12-02', null],
    ['2026-12-09T18:00:00+01:00', null, '2026-12-09', null],
    ['2026-12-16T18:00:00+01:00', null, '2026-12-16', null],
  ]);
  assert.deepEqual([records[0].venueName, records[0].address], [null, 'ul. Dworska 29a, Brzeźno']);
  assert.deepEqual(price(records[0]), { free: true, min: 0, max: 0 });

  assert.deepEqual(starts(fromFixture('cyrk-regula-z-koncem', new Date('2026-10-01T08:00:00Z'))), [
    '2026-10-07T18:00:00+02:00', '2026-10-14T18:00:00+02:00', '2026-10-21T18:00:00+02:00', '2026-10-28T18:00:00+01:00',
  ]);
  // 11 listopada to święto.
  assert.deepEqual(starts(fromFixture('cyrk-regula-z-koncem', new Date('2026-11-05T08:00:00Z'))), [
    '2026-11-18T18:00:00+01:00', '2026-11-25T18:00:00+01:00', '2026-12-02T18:00:00+01:00',
  ]);
  assert.deepEqual(starts(fromFixture('cyrk-regula-z-koncem', new Date('2026-12-17T08:00:00Z'))), []);
});

test('reguła bez końca albo nieobsługiwana: żadnych terminów', () => {
  assert.equal(fromFixture('zdolna-orunia-regula-bez-konca').skipped, 'UNSUPPORTED_SCHEDULE');
  assert.equal(readExample({
    data: '28.09.26 poniedziałek', godzina: '', body: when('każdy poniedziałek od 28 września 2026, godz. 17:00'),
  }).skipped, 'RULE_WITHOUT_END');

  // Pewny jest tylko 6 października, a reguła nie ma końca.
  assert.equal(fromFixture('pracownia-pierwszy-wtorek').skipped, 'FINISHED');
  assert.deepEqual(times(fromFixture('pracownia-pierwszy-wtorek', new Date('2026-10-01T08:00:00Z'))), [
    ['2026-10-06T17:00:00+02:00', '2026-10-06T19:00:00+02:00', '2026-10-06', '2026-10-06'],
  ]);
  for (const text of ['co drugi poniedziałek, 17:00–18:30', 'wtorki, 12:00–14:00', 'w każdy pierwszy wtorek miesiąca do 5 stycznia 2027, godz. 17:00']) {
    assert.equal(readExample({ body: when(text) }).skipped, 'UNSUPPORTED_SCHEDULE', text);
  }
});

const weekly = 'w każdą środę do 16 grudnia 2026, godz. 18:00–20:00';
const series = (body, options = {}) => ({ data: '04.03.26 środa', godzina: '18:00–20:00', body: `${when(weekly)}${body}`, ...options });

test('reguła: zrozumiałe wyjątki usuwają tylko swoje terminy', () => {
  const all = ['2026-12-02T18:00:00+01:00', '2026-12-09T18:00:00+01:00', '2026-12-16T18:00:00+01:00'];
  const unexceptional = readExample(series(''));
  assert.deepEqual(starts(unexceptional), all);
  assert.equal(unexceptional.records[0].end, '2026-12-02T20:00:00+01:00');

  for (const text of [
    'Z wyjątkiem 9 grudnia.', 'Oprócz 9 grudnia 2026.', '9 grudnia trening nie odbędzie się.',
    'Przerwa od 7 grudnia do 13 grudnia 2026.', 'Zajęcia 9 grudnia są odwołane.',
  ]) assert.deepEqual(starts(readExample(series(`<p>${text}</p>`))), [all[0], all[2]], text);
  assert.deepEqual(starts(readExample(series('<p>Spotkania nie odbędą się 2 i 16 grudnia.</p>'))), [all[1]]);
});

test('reguła: wystarczy jeden niezrozumiały wyjątek, żeby nie było terminów', () => {
  for (const text of [
    'W okresie świątecznym planujemy przerwę.', 'Z wyjątkiem dni wolnych.', 'Zamiast 9 grudnia spotkamy się 10 grudnia.',
    'Przerwa do 12 grudnia 2026.', 'Spotykamy się w wybrane środy.', 'Zajęcia nie odbędą się 9.12.', 'W ferie mamy zamknięte.',
    'Przerwa od 1 grudnia do 5 listopada 2026.',
  ]) assert.equal(readExample(series(`<p>${text}</p>`)).skipped, 'UNCLEAR_EXCEPTION', text);

  assert.equal(readExample(series('<p>W grudniu spotykamy się w czwartki.</p>')).skipped, 'OTHER_SCHEDULE');
  assert.equal(readExample(series('<p>Spotkania mają charakter otwarty.</p>')).records.length, 3);
});

test('reguła: początek, godzina i dzień tygodnia muszą być pewne', () => {
  assert.equal(readExample(series('', { data: '05.03.26 czwartek' })).skipped, 'RULE_WITHOUT_START');
  assert.equal(readExample(series('', { data: '' })).skipped, 'RULE_WITHOUT_START');
  assert.equal(readExample(series('', { godzina: '17:00' })).skipped, 'TIME_CONFLICT');
  const withoutTime = when('w każdą środę do 16 grudnia 2026, różne godziny');
  assert.equal(readExample({ data: '04.03.26', godzina: '', body: withoutTime }).skipped, 'RULE_WITHOUT_CLEAR_TIME');
  const second = '<p>W każdą sobotę do 19 grudnia 2026, godz. 10:00.</p>';
  assert.equal(readExample(series(second)).skipped, 'SEVERAL_RULES');

  const future = when('w każdą środę od 9 grudnia do 16 grudnia 2026, godz. 18:00');
  assert.deepEqual(starts(readExample({ data: '', body: future })), ['2026-12-09T18:00:00+01:00', '2026-12-16T18:00:00+01:00']);
  assert.equal(readRule('w każdą środę do 16 grudnia, godz. 18:00'), null, 'koniec bez roku');
  assert.equal(readRule('zapisy przyjmujemy w każdą środę do 16 grudnia 2026, godz. 18:00'), null, 'inna czynność');
});

test('reguła na przełomie roku', () => {
  const now = new Date('2026-12-20T09:00:00Z');
  const options = (body = '') => ({
    data: '02.12.26', godzina: '18:00', body: `${when('w każdą środę do 13 stycznia 2027, godz. 18:00')}${body}`,
  });
  // 6 stycznia to święto.
  assert.deepEqual(starts(readExample(options(), { now })), [
    '2026-12-23T18:00:00+01:00', '2026-12-30T18:00:00+01:00', '2027-01-13T18:00:00+01:00',
  ]);
  const pause = '<p>Przerwa od 21 grudnia 2026 do 3 stycznia 2027.</p>';
  assert.deepEqual(starts(readExample(options(pause), { now })), ['2027-01-13T18:00:00+01:00']);
  assert.deepEqual(starts(readExample(options('<p>Przerwa od 21 grudnia do 3 stycznia 2027.</p>'), { now })), ['2027-01-13T18:00:00+01:00']);
});

test('jawna data jest ważniejsza niż reguła', () => {
  const body = `${when('5 grudnia 2026, godz. 18:00')}<p>Spotkania odbywają się w każdą środę do 16 grudnia 2026, godz. 18:00.</p>`;
  assert.deepEqual(starts(readExample({ body })), ['2026-12-05T18:00:00+01:00']);
});

test('„Kiedy:”: niejasna godzina zostawia samą datę', () => {
  const cases = [
    ['5 grudnia 2026, różne godziny', ''], ['5 grudnia 2026, od 10:00', ''], ['5 grudnia 2026, wernisaż 18:00', ''],
    ['5 grudnia 2026', 'od 10:00'], ['5 grudnia 2026', '12:00, 13:00 i 17:30'], ['5 grudnia 2026, godz. 18:00', '17:00'],
  ];
  for (const [text, godzina] of cases) {
    assert.deepEqual(times(readExample({ godzina, body: when(text) })), [[null, null, '2026-12-05', null]], `${text} | ${godzina}`);
  }
  assert.deepEqual(times(readExample({ godzina: '', body: when('7 i 14 grudnia 2026, godz. 17:00 i 19:00') })), [
    [null, null, '2026-12-07', null], [null, null, '2026-12-14', null],
  ]);
  // Godzina z pola „godzina” dotyczy tylko dnia z pola „data”.
  assert.deepEqual(starts(readExample({ body: when('5 grudnia 2026') })), ['2026-12-05T18:00:00+01:00']);
  assert.deepEqual(starts(readExample({ data: '05.10.26', godzina: '15:00', body: when('7 i 14 grudnia 2026') })), ['2026-12-07', '2026-12-14']);
});

test('„Kiedy:”: sprzeczne albo nieznane zapisy nie dają terminu', () => {
  assert.equal(readExample({ data: '06.12.26', body: when('5 grudnia 2026, godz. 18:00') }).skipped, 'DATE_CONFLICT');
  for (const text of [
    '5 grudnia 2026 lub 12 grudnia 2026', '5 grudnia 2026, przeniesione na 12 grudnia', 'wkrótce', '31 lutego 2026, godz. 18:00',
    'od 4 września do 4 grudnia 2026, wybrane piątki, godz. 18:00', '3 października – 6 grudnia 2026', '28.01–31.12',
    '4–6 grudnia 2026, wybrane dni', '6 grudnia, godz. 18:00',
  ]) assert.equal(readExample({ body: when(text) }).skipped, 'UNSUPPORTED_SCHEDULE', text);

  // 12 grudnia 2026 to sobota, a nie poniedziałek.
  const body = when('7 i 12 grudnia 2026 (poniedziałki), godz. 15:00');
  assert.deepEqual(starts(readExample({ data: '07.12.26', godzina: '15:00', body })), ['2026-12-07T15:00:00+01:00']);
});

test('data bez roku', () => {
  assert.deepEqual(starts(fromFixture('skorupka-bez-roku')), ['2026-12-20T17:00:00+01:00']);
  const resolve = (text, anchor) => resolveDates(findDates(plain(text)), anchor);
  assert.deepEqual(resolve('28 grudnia, 4 i 11 stycznia 2027'), ['2026-12-28', '2027-01-04', '2027-01-11']);
  assert.deepEqual(resolve('5 i 19 października oraz 7 grudnia 2026'), ['2026-10-05', '2026-10-19', '2026-12-07']);
  assert.deepEqual(resolve('1 grudnia i 1 maja 2027'), ['2026-12-01', '2027-05-01']);
  assert.deepEqual(resolve('1 października i 1 maja 2027'), [null, '2027-05-01']);
  assert.deepEqual(resolve('20 grudnia', '2026-12-20'), ['2026-12-20']);
  assert.deepEqual(resolve('20 grudnia', '2026-12-19'), [null]);
  assert.deepEqual(resolve('1 września, 16 września i 8 grudnia', '2026-09-16'), [null, '2026-09-16', '2026-12-08']);
  assert.deepEqual(resolve('7 grudnia 2026 i 11 stycznia'), ['2026-12-07', null]);
});

test('odczyt godzin i zakresów', () => {
  const read = (text) => readTimes(plain(text)).map(({ start, end }) => `${start}-${end ?? ''}`);
  assert.deepEqual(read('godz. 17:30–18:30 oraz 19:00–20:00'), ['17:30-18:30', '19:00-20:00']);
  assert.deepEqual(read('godz.12.30 – 14:00'), ['12:30-14:00']);
  assert.deepEqual(read('godz. 18'), ['18:00-']);
  for (const text of ['10.12', '18', 'godz. 25:00', 'środy 15:30', 'od 10:00', 'godz. 18:00 i 18:00', '']) {
    assert.deepEqual(read(text), [], text);
  }
  assert.equal(readWhen('5 grudnia 2026 r., godz. 18:00').times[0].start, '18:00');
  assert.deepEqual(combine(['2026-12-05', null], { times: [{ start: '10:00', end: null }, { start: '12:00', end: null }] }), [
    { date: '2026-12-05', start: null, end: null },
  ]);
  const { records: [overnight] } = readExample({ godzina: '', body: when('5 grudnia 2026, godz. 22:00–01:00') });
  assert.deepEqual([overnight.start, overnight.end], ['2026-12-05T22:00:00+01:00', '2026-12-06T01:00:00+01:00']);
});

test('wystawy: daty bez godziny wernisażu, godziny otwarcia tylko z pełnego zapisu', () => {
  const [exhibition] = fromFixture('obecnosc-godziny-wystawy').records;
  assert.deepEqual(times({ records: [exhibition] }), [[null, null, '2026-11-24', '2027-01-29']]);
  assert.deepEqual(exhibition.openingHours, [1, 2, 3, 4, 5].map((day) => ({ day, open: '12:00', close: '20:00' })));
  assert.deepEqual([exhibition.venueName, exhibition.address], ['GAK Stacja Orunia', 'ul. Dworcowa 9, Gdańsk Orunia']);

  const [peligro] = fromFixture('peligro-wystawa-plama').records;
  assert.deepEqual(times({ records: [peligro] }), [[null, null, '2026-12-10', '2027-02-26']]);
  assert.deepEqual([peligro.openingHours, peligro.category], [null, 'wystawa']);

  // „W dni powszednie do godz. 16:00”: w weekend zamknięte, a godziny otwarcia są nieznane.
  assert.equal(fromFixture('zgielk-niepelne-godziny').skipped, 'UNCLEAR_EXHIBITION_HOURS');
  assert.equal(readExhibition('do 3 stycznia 2027', null), null);
  assert.equal(readExhibition('od 5 stycznia do 3 stycznia 2027', null), null);
  assert.equal(readExample({ categories: ['wystawa'], body: '<p>Wernisaż: 5 grudnia 2026, godz. 18:00</p>' }).skipped, 'UNSUPPORTED_SCHEDULE');
});

test('same pola „data” i „godzina” wystarczą tylko przy jednej zgodnej dacie na karcie', () => {
  const card = { date: '2026-12-05' };
  assert.deepEqual(times(readExample({ godzina: '18:00–19:30' }, { card })), [
    ['2026-12-05T18:00:00+01:00', '2026-12-05T19:30:00+01:00', '2026-12-05', '2026-12-05'],
  ]);
  for (const godzina of ['', 'różne godziny', 'wernisaż 18:00', 'środy 15:30', '12:00, 13:00 i 17:30', 'od 10:00']) {
    assert.deepEqual(times(readExample({ godzina }, { card })), [[null, null, '2026-12-05', null]], godzina);
  }
  assert.equal(readExample({}, { card: { date: '2026-12-06' } }).skipped, 'UNSUPPORTED_SCHEDULE');
  assert.equal(readExample({}, { card: { date: null } }).skipped, 'UNSUPPORTED_SCHEDULE');
  assert.equal(readExample({ body: '<p>Zapraszamy w każdą sobotę.</p>' }, { card }).skipped, 'UNSUPPORTED_SCHEDULE');
});

test('zakończone terminy odpadają pojedynczo', () => {
  const at = (time) => starts(fromFixture('pierniki-dwie-tury', new Date(time)));
  assert.equal(at('2026-12-14T17:29:00Z').length, 2);
  assert.deepEqual(at('2026-12-14T17:30:00Z'), ['2026-12-14T19:00:00+01:00']);
  assert.deepEqual(at('2026-12-14T19:00:00Z'), []);
});

test('miejsce: nazwa i adres tylko wtedy, gdy są jednoznaczne', () => {
  const place = (where, adres = '') => {
    const { records: [{ venueName, address }] } = readExample({ adres, body: when('5 grudnia 2026, godz. 18:00', where && `Gdzie: ${where}`) });
    return [venueName, address];
  };
  for (const name of ['GAK. Plama', 'GAK Plama', 'Plama GAK', 'Plama GAK na Zaspie']) {
    assert.deepEqual(place(`${name}, ul. Pilotów 11, Gdańsk Zaspa`), ['GAK Plama', 'ul. Pilotów 11, Gdańsk Zaspa'], name);
  }
  assert.deepEqual(place('GAK. Gama ul. Starowiejska 15/16, Gdańsk Letnica'), ['GAK Gama', 'ul. Starowiejska 15/16, Gdańsk Letnica']);
  assert.deepEqual(place('Winda GAK, ul. Racławicka 17, wejście od ul. Klonowicza'), ['GAK Winda', 'ul. Racławicka 17']);
  assert.deepEqual(place('Gama GAK w Letnicy, wejście od ul. Uczniowskiej 10'), ['GAK Gama', null]);
  assert.deepEqual(place('Stacja Orunia GAK, Sala 2', 'Orunia, Dworcowa 9'), ['GAK Stacja Orunia', 'Orunia, Dworcowa 9']);
  assert.deepEqual(place('', 'Orunia, Dworcowa 9'), [null, 'Orunia, Dworcowa 9']);
  assert.deepEqual(place('', 'GAK. Winda, ul. Racławicka 17, Gdańsk-Wrzeszcz'), ['GAK Winda', 'ul. Racławicka 17, Gdańsk-Wrzeszcz']);

  for (const [where, adres] of [
    ['Winda GAK, Dom Sztuki GAK', ''], ['', 'GAK Plama, GAK Gama, GAK Winda'], ['domy kultury GAK na Zaspie i w Letnicy', ''],
    ['Plama GAK', 'GAK. Gama, ul. Starowiejska 15/16'], ['Klub, ul. Pilotów 11', 'Stryjewskiego 25, Stogi'],
  ]) assert.deepEqual(place(where, adres), [null, null], `${where} | ${adres}`);

  const later = when('5 grudnia 2026, godz. 18:00', 'Gdzie: Plama GAK') + '<p>Miejsce zbiórki zostanie podane w wiadomości.</p>';
  assert.equal(readExample({ body: later }).records[0].venueName, null);
});

test('cena: pole „wstęp” i kwoty z opisu', () => {
  const priceOf = (wstep, rest = '') => price(readExample({ wstep, body: when('5 grudnia 2026, godz. 18:00', rest) }).records[0]);
  const free = { free: true, min: 0, max: 0 };
  const unknown = { free: null, min: null, max: null };
  assert.deepEqual(priceOf('bezpłatny, zapisy'), free);
  assert.deepEqual(priceOf('bezpłatny, bez zapisów'), free);
  assert.deepEqual(priceOf('wolny'), free);
  assert.deepEqual(priceOf('bezpłatne zapisy'), unknown);
  assert.deepEqual(priceOf('zapisy'), unknown);
  assert.deepEqual(priceOf(''), unknown);
  assert.deepEqual(priceOf('', 'Wstęp: wolny'), free);
  assert.deepEqual(priceOf('', 'Bilety: 25 zł'), { free: false, min: 25, max: 25 });
  assert.deepEqual(priceOf('bezpłatny', 'Bilety: 20 zł'), { free: null, min: null, max: 20 });

  const body = when('5 grudnia 2026, godz. 18:00', 'Wstęp: bezpłatny, obowiązują zapisy');
  assert.equal(readExample({ wstep: 'bezpłatny, bez zapisów', body }).records[0].price.raw, 'wstęp: bezpłatny');
});

test('odbiorcy i kategorie według źródła', () => {
  const body = when('5 grudnia 2026, godz. 18:00');
  const audience = (dla) => readExample({ dla, body }).records[0].audience;
  assert.deepEqual(audience('Dzieci\n ,   Famillijne , familijny, Familijne, Młodzież'), ['dzieci', 'rodziny', 'młodzież']);
  assert.deepEqual(audience('Dorośli, Seniorzy, Wszyscy'), ['dorośli', 'seniorzy']);
  assert.deepEqual(audience(''), []);

  const category = (title, categories) => readExample({ title, categories, body }).records[0].category;
  assert.equal(category('Spotkanie', ['kino']), 'film');
  assert.equal(category('Choinkowe zawieszki | warsztat rękodzieła', ['warsztat']), 'rekodzielo');
  assert.equal(category('50 lat haftem malowane', ['wystawa']), 'wystawa');
  assert.equal(category('Wieczory z planszówkami', ['warsztat', 'spotkanie']), 'spotkania');
  assert.equal(category('Przykład', ['warsztat', 'spotkanie']), 'warsztaty');
  assert.equal(category('Koncert wiersza', ['literatura']), 'muzyka');
  assert.equal(category('Przykład', ['literatura']), 'inne');
});

test('dostępność z prawdziwych stron', () => {
  const ofPage = (name) => access(fromFixture(name).records[0]);
  const url = (name) => pageOf(name).url;
  // Kolejność: stepFree, elevator, accessibleToilet, inductionLoop, sourceUrl.
  const piatki = 'piatki-z-klasyka-niedostepna-sala';
  assert.deepEqual(ofPage(piatki), [false, null, true, null, url(piatki)], 'pętla „w budynku” nie opisuje sali');
  assert.deepEqual(ofPage('slam-plama'), [null, null, true, null, url('slam-plama')]);
  assert.deepEqual(ofPage('tuwim-program-bez-roku').slice(0, 3), [null, null, true]);
  assert.deepEqual(ofPage('peligro-wystawa-plama').slice(0, 3), [null, null, true]);
  assert.deepEqual(ofPage('wedzarnia-bez-toalety'), [true, null, false, null, url('wedzarnia-bez-toalety')]);
  assert.deepEqual(ofPage('dom-literatury-schody'), [false, null, null, null, url('dom-literatury-schody')]);
  // Wernisaż był w dostępnej sali, ale wystawa jest w niedostępnej galerii.
  // Toaleta w Stacji Orunia jest zagracona (docs/sources.md), więc jej nie potwierdzamy.
  assert.deepEqual(ofPage('obecnosc-godziny-wystawy'), [false, null, null, null, url('obecnosc-godziny-wystawy')]);
  assert.deepEqual(ofPage('danka-bilety'), [null, null, null, null, null]);
});

test('dostępność: ogólne, warunkowe i sprzeczne zdania dają null', () => {
  const read = (text, options) => access(readExample({ ...options, body: `${when('5 grudnia 2026, godz. 18:00')}<p>${text}</p>` }).records[0]);
  const nothing = [null, null, null, null, null];
  for (const text of [
    'Do budynku prowadzi podjazd.', 'Sala jest dostępna dla osób z alternatywną motoryką.',
    'Sala jest niedostępna dla osób poruszających się na wózkach. Budynek jest dostępny dla osób z alternatywną motoryką.',
    'W budynku jest toaleta dla OzN, ale obecnie jest zagracona.', 'Toaleta nie jest dostępna dla osób na wózkach.',
    'W budynku jest toaleta dla OzN. Brak toalety dla OzN.', 'Istnieje możliwość podłączenia mobilnej pętli indukcyjnej.',
  ]) assert.deepEqual(read(text), nothing, text);

  assert.deepEqual(read('Sala znajduje się na piętrze, bez windy.'), [false, false, null, null, PAGE_URL]);
  const accessible = 'Budynek nie posiada barier architektonicznych w postaci schodów. Sala jest dostępna dla osób z alternatywną motoryką.';
  assert.deepEqual(read(accessible), [true, null, null, null, PAGE_URL]);
  for (const adres of ['GAK. Plama, ul. Pilotów 11', 'Zaspa, Pilotów 11']) assert.deepEqual(read(accessible, { adres }), nothing, adres);
  assert.deepEqual(read('W budynku jest toaleta dla OzN.', { adres: 'Orunia, Dworcowa 9' }), nothing);
});

test('odwołane i zapełnione wydarzenia odpadają', () => {
  // Prawdziwy dopisek: „obowiązują zapisy przez FORMULARZ/ brak miejsc”.
  assert.deepEqual(fromFixture('mikolajkowe-brak-miejsc'), { records: [], skipped: 'FULL' });
  const single = (text, title) => readExample({ title, body: `${when('5 grudnia 2026, godz. 18:00')}<p>${text}</p>` });
  assert.equal(single('', 'ODWOŁANE: Przykład').skipped, 'CANCELLED');
  assert.equal(single('Wydarzenie zostało odwołane.').skipped, 'CANCELLED');
  assert.equal(single('Decyzją z 1 grudnia koncert jest odwołany.').skipped, 'CANCELLED');
  for (const text of ['Brak wolnych miejsc.', 'Zapisy zostały zakończone.', 'Lista uczestników jest pełna.', 'Bilety wyprzedane!']) {
    assert.equal(single(text).skipped, 'FULL', text);
  }
  for (const text of ['Brak wyznaczonych miejsc parkingowych.', 'Brak miejsc parkingowych.', 'W razie mrozu spotkanie zostanie odwołane.',
    'Jeśli wszystkie miejsca są zajęte, zadzwoń.', 'Liczba miejsc jest ograniczona.']) {
    assert.equal(single(text).records.length, 1, text);
  }
});

test('komunikat o jednym terminie nie usuwa pozostałych', () => {
  const read = (text) => starts(readExample({ data: '05.10.26', body: `${when('7 i 14 grudnia 2026, godz. 15:00')}<p>${text}</p>` }));
  const [first, second] = ['2026-12-07T15:00:00+01:00', '2026-12-14T15:00:00+01:00'];
  assert.deepEqual(read('Spotkanie 7 grudnia odwołane.'), [second]);
  assert.deepEqual(read('14 grudnia – brak miejsc.'), [first]);
  assert.deepEqual(read('Spotkanie 23 listopada nie odbędzie się.'), [first, second]);
  assert.deepEqual(read('Zapisy zakończone 1 grudnia.'), []);
});

test('zapisy po terminie, wydarzenia online, inne miejscowości i nabory odpadają', () => {
  const read = (text, options = {}) => readExample({ ...options, body: `${when('5 grudnia 2026, godz. 18:00')}<p>${text}</p>` });
  assert.equal(read('Zgłoszenia: do 27 listopada 2026').skipped, 'SIGNUP_CLOSED');
  assert.equal(read('Zapisy do 30 listopada.').skipped, 'SIGNUP_CLOSED');
  assert.equal(read('Zapisy trwają do 1 grudnia 2026.').records.length, 1);
  assert.equal(read('Zapisy do 10 osób.').records.length, 1);

  assert.equal(fromFixture('radio-online').skipped, 'ONLINE_OR_UNCLEAR');
  assert.equal(fromFixture('antropologia-online').skipped, 'ONLINE_OR_UNCLEAR');
  assert.equal(read('Spotkanie odbędzie się na Zoomie.').skipped, 'ONLINE_OR_UNCLEAR');
  assert.equal(read('Wykład online dla wszystkich.').skipped, 'ONLINE_OR_UNCLEAR');
  assert.equal(read('', { adres: 'online' }).skipped, 'ONLINE_OR_UNCLEAR');
  assert.equal(read('Udział w spotkaniu wymaga wypełnienia: formularz online.').records.length, 1);

  assert.equal(read('', { adres: 'Teatr, al. Niepodległości 5, Sopot' }).skipped, 'OTHER_TOWN');
  assert.equal(read('', { adres: 'Klub w Gdyni' }).skipped, 'OTHER_TOWN');
  assert.equal(read('', { adres: 'ul. Sopocka 5, Gdańsk' }).records.length, 1);
  assert.equal(read('', { title: 'Nabór do chóru' }).skipped, 'NOT_AN_EVENT');
});

test('wynik nie zawiera adresów e-mail ani telefonów, a opis jest krótki', () => {
  const EMAIL = /@|\(at\)/;
  const PHONE = /(?:\d[\s()-]*){9}/;
  const email = 'jan.testowy@example.com';
  const phones = ['600 100 200', '+48 600-100-200', '(58) 300 00 00', '600100200'];
  for (const phone of phones) {
    const contact = `tel. ${phone}, ${email}`;
    const { records: [record] } = readExample({
      title: `Przykład ${phone}`, wstep: `bezpłatny, zapisy ${contact}`, adres: `Klub, ul. Testowa 5, ${contact}`,
      body: `${when('5 grudnia 2026, godz. 18:00', `Gdzie: Klub Testowy ${phone}, ul. Testowa 5`)}
        <p>Odpowiadamy pod numerem ${phone}. Pytania wyślij na adres ${email}. To jest zwykłe zdanie o spotkaniu, które może trafić do opisu.</p>`,
    });
    const { title, description, venueName, address, price: { raw } } = record;
    assert.equal(description, 'To jest zwykłe zdanie o spotkaniu, które może trafić do opisu.');
    assert.equal(record.phone, null);
    for (const text of [title, description, venueName, address, raw].filter(Boolean)) {
      assert.doesNotMatch(text, EMAIL);
      assert.doesNotMatch(text, PHONE);
    }
  }

  for (const record of normalize(gak.parse({ calendars: [calendar], pages }, { now: NOW }))) {
    const { title, description, venueName, address, tags, price: { raw } } = record;
    for (const text of [title, description, venueName, address, raw, ...tags].filter(Boolean)) {
      assert.doesNotMatch(text, EMAIL);
      assert.doesNotMatch(text, PHONE);
    }
    assert.ok(description.length >= 60 && description.length <= 300, title);
  }
  const long = `<p>${'Bardzo długie zdanie bez kropki '.repeat(20).trim()}.</p>`;
  const { description } = readExample({ body: when('5 grudnia 2026, godz. 18:00') + long }).records[0];
  assert.ok(description.length <= 300 && / \p{L}+…$/u.test(description));
});

/** Zastępuje `ctx.http`. Wartość to HTML, błąd albo pełna odpowiedź. */
function fakeHttp(overrides = {}) {
  const known = new Map([[CALENDAR_URL, calendar], [NEXT_URL, nextCalendar], ...pages.map(({ url, html }) => [url, html])]);
  for (const [url, value] of Object.entries(overrides)) known.set(url, value);
  const calls = [];
  return {
    calls,
    async get(url, options) {
      calls.push({ url, options });
      const value = known.get(url) ?? httpError(404);
      if (value instanceof Error) throw value;
      return typeof value === 'string' ? { url, status: 200, text: value } : { status: 200, ...value };
    },
  };
}

const httpError = (status) => new HttpError('HTTP_STATUS', `Kod ${status}`, { upstreamStatus: status });
const SLAM = pageOf('slam-plama').url;
const SERIES = pageOf('tworczy-stol-cykl').url;
const run = (http, now = NOW) => gak.fetch({ http, now });

test('fetch: kalendarz i każda strona wydarzenia raz, z cache na 12 godzin', async () => {
  const card = /<a class="gak-news-card__link".*?<\/a>/s.exec(calendar)[0];
  const href = /href="([^"]+)"/.exec(card)[1];
  const extra = [
    card, card.replace(href, 'https://example.com/obce/'), card.replace(href, '/kalendarz-wydarzen/?tag=x'),
    card.replace(href, `${href}#program`), '<a href="https://gak.gda.pl/regulaminy/">Regulaminy</a>',
  ].join('');
  const http = fakeHttp({ [CALENDAR_URL]: calendar.replace(card, card + extra) });
  const records = await run(http);

  assert.equal(records.length, 27);
  assert.deepEqual(http.calls[0], { url: CALENDAR_URL, options: { accept: 'text/html' } });
  const details = http.calls.slice(1);
  assert.deepEqual(details.map(({ url }) => url).sort(), pages.map(({ url }) => url).sort());
  assert.ok(details.every(({ options }) => options.ttlMs === 12 * 3600_000));
});

test('fetch: następny miesiąc od 20. dnia w Warszawie', async () => {
  const urlsAt = async (time) => {
    const http = fakeHttp();
    await run(http, new Date(time));
    return http.calls.map(({ url }) => url);
  };
  assert.ok(!(await urlsAt('2026-12-19T22:59:00Z')).includes(NEXT_URL));
  const urls = await urlsAt('2026-12-19T23:00:00Z');
  assert.equal(urls[1], NEXT_URL);
  assert.equal(new Set(urls).size, urls.length, 'wystawy z obu kalendarzy pobieramy raz');
});

test('fetch: link do następnego miesiąca musi pochodzić ze strony', async () => {
  const now = new Date('2026-12-20T10:00:00Z');
  const withoutNext = fakeHttp({ [CALENDAR_URL]: calendar.replace(/<a class="gak-next".*?<\/a>/s, '') });
  assert.ok((await run(withoutNext, now)).length > 0);
  assert.ok(!withoutNext.calls.some(({ url }) => url.includes('msc=')));

  const foreign = fakeHttp({ [CALENDAR_URL]: calendar.replace('href="/kalendarz-wydarzen/?msc=01-2027"', 'href="https://example.com/?msc=01-2027"') });
  await run(foreign, now);
  assert.ok(!foreign.calls.some(({ url }) => url.includes('msc=')));

  const withoutLinks = calendar.replace(/<div class="gak-arrow-box">.*?<\/a> ?<\/div>/s, '');
  assert.doesNotMatch(withoutLinks, /msc=/);
  await assert.rejects(run(fakeHttp({ [CALENDAR_URL]: withoutLinks }), now), { code: 'INVALID_RESULT' });
  // Przed 20. dniem ten link nie jest potrzebny.
  assert.equal((await run(fakeHttp({ [CALENDAR_URL]: withoutLinks }))).length, 27);
});

test('fetch: błąd albo inny miesiąc w wymaganym kalendarzu przerywa pobieranie', async () => {
  await assert.rejects(run(fakeHttp({ [CALENDAR_URL]: httpError(503) })), { upstreamStatus: 503 });
  await assert.rejects(run(fakeHttp({ [CALENDAR_URL]: nextCalendar })), { code: 'INVALID_RESULT' });
  const now = new Date('2026-12-20T10:00:00Z');
  await assert.rejects(run(fakeHttp({ [NEXT_URL]: httpError(500) }), now), { upstreamStatus: 500 });
  await assert.rejects(run(fakeHttp({ [NEXT_URL]: calendar }), now), { code: 'INVALID_RESULT' });
});

test('fetch: przy chwilowym błędzie strony zostaje tylko jednoznaczna data z karty', async () => {
  for (const error of [httpError(503), new HttpError('TIMEOUT', 'Limit czasu'), new HttpError('NETWORK', 'Błąd połączenia')]) {
    const records = normalize(await run(fakeHttp({ [SLAM]: error })));
    assert.equal(records.length, 27);
    const [slam] = records.filter(isAbout('slam-w-blokowisku-koniec'));
    assert.deepEqual([slam.title, slam.start, slam.dateStart, slam.dateEnd], ['Slam w Blokowisku | Koniec!', null, '2026-12-05', null]);
    assert.deepEqual([slam.venueName, slam.address, slam.description, price(slam)], [null, null, null, { free: null, min: null, max: null }]);
    assert.equal(slam.source.url, SLAM);
  }
  // Cykl ma na karcie kilka dat, więc odpada. Pozostałe wydarzenia zostają.
  assert.equal((await run(fakeHttp({ [SERIES]: httpError(500) }))).length, 25);
  const radio = fakeHttp({ [pageOf('radio-online').url]: httpError(500) });
  assert.equal((await run(radio)).length, 27);
});

test('fetch: usunięta, przekierowana albo zmieniona strona nie daje rekordu z karty', async () => {
  for (const value of [
    httpError(404), httpError(410), new HttpError('BAD_REDIRECT', 'Niedozwolone przekierowanie'),
    { url: 'https://example.com/', text: pageOf('slam-plama').html }, '<main><h1>Inny układ</h1></main>',
  ]) {
    const records = await run(fakeHttp({ [SLAM]: value }));
    assert.equal(records.length, 26);
    assert.ok(!records.some(isAbout('slam-w-blokowisku-koniec')));
  }
});

test('fetch: odmowa kończy pobieranie bez kolejnych zapytań', async () => {
  const [first] = /href="(https:[^"]+)"/.exec(calendar.slice(calendar.indexOf('gak-news-card__link'))).slice(1);
  const errors = [...[401, 403, 429].map(httpError), new HttpError('ROBOTS_DISALLOWED', 'Zakaz'), new HttpError('HOST_PAUSED', 'Przerwa')];
  for (const error of errors) {
    const http = fakeHttp({ [first]: error });
    await assert.rejects(run(http), (err) => err === error);
    assert.equal(http.calls.length, 2);
  }
});

test('zbyt wiele nieudanych stron to błąd (limit: 10%, co najmniej 2, nigdy wszystkie)', async () => {
  const fail = (count, value) => Object.fromEntries(pages.slice(0, count).map(({ url }) => [url, value]));
  assert.ok((await run(fakeHttp(fail(2, httpError(404))))).length > 0);
  const stopped = fakeHttp(fail(22, httpError(500)));
  await assert.rejects(run(stopped), { code: 'INVALID_RESULT' });
  assert.equal(stopped.calls.length, 4, 'po trzecim błędzie nie pytamy dalej');
  await assert.rejects(run(fakeHttp(fail(3, '<main><h1>Inny układ</h1></main>'))), { code: 'INVALID_RESULT' });
  await assert.rejects(run(fakeHttp({ ...fail(2, httpError(404)), [pages[5].url]: '<main></main>' })), { code: 'INVALID_RESULT' });

  const onlyCard = calendar.replace(/<a class="gak-news-card__link"(?:(?!<\/a>).)*<\/a>/gs, (card) => (card.includes(SLAM) ? card : ''));
  await assert.rejects(run(fakeHttp({ [CALENDAR_URL]: onlyCard, [SLAM]: httpError(500) })), { code: 'INVALID_RESULT' });
});

test('zmieniony układ kalendarza to błąd, a nie pusty wynik', () => {
  const parse = (html, ...next) => () => gak.parse({ calendars: [html, ...next], pages }, { now: NOW });
  for (const html of [
    '', '<main>Przerwa techniczna</main>',
    calendar.replaceAll('gak-news-card__link', 'nowa-karta'),
    calendar.replaceAll('gak-event-cal-box', 'nowa-lista'),
    calendar.replaceAll('gak-month-date', 'nowy-miesiac'),
    calendar.replaceAll('gak-news-card-box__title', 'nowy-tytul'),
  ]) assert.throws(parse(html), { code: 'INVALID_RESULT' });

  // Następny miesiąc może jeszcze nie mieć wydarzeń, ale musi mieć znany układ.
  const emptyNext = nextCalendar.replace(/<a class="gak-news-card__link"(?:(?!<\/a>).)*<\/a>/gs, '');
  assert.equal(parse(calendar, emptyNext)().length, 27);
  assert.throws(parse(calendar, '<main></main>'), { code: 'INVALID_RESULT' });
});

test('fetch: do cache trafia tylko odczytana strona z tego serwisu (PLAN 8b)', async () => {
  const http = fakeHttp();
  await run(http);
  const { url, options } = http.calls.find((call) => call.url === SLAM);
  const { html } = pageOf('slam-plama');
  assert.equal(options.cacheIf({ url, text: html }), true);
  assert.equal(options.cacheIf({ url, text: '<!doctype html><html><body><p>Wystąpił krytyczny błąd.</p></body></html>' }), false);
  assert.equal(options.cacheIf({ url: 'https://example.com/slam/', text: html }), false);
});
