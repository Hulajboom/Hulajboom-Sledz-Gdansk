/**
 * Teksty interfejsu, formatowanie, daty oraz czysta logika frontendu: pytanie, parametry API,
 * fakty na karcie i zapis w sesji. Rekordy z `helpers.js` są zmyślone i nie trafiają do API.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  addDays, formatDays, formatTime, formatWeekday, isValidDate, listDays, parseInstant, resolveDay, thisWeekRange,
  todayInWarsaw, toWarsaw, weekdayOf, weekendRange, weekGrid,
} from '../public/js/dates.js';
import {
  ACCESS_FIELDS, AUDIENCES, distanceText, extraDistrict, hasPoint, hoursText, needsRawPrice, priceText, safeHref,
  telHref, whenText, yesNoText,
} from '../public/js/facts.js';
import { getPosition, isFarFromTricity, markerKey, roundCoordinate } from '../public/js/geo.js';
import {
  formatKm, formatPrice, formatPriceRange, LANGUAGE_NAMES, LANGUAGES, localeOf, messages, translate,
} from '../public/js/i18n.js';
import {
  hasWindowEnded, isParams, makeParams, mergeTextWithForm, paramsFromForm, paramsFromShortcut, suggestChanges,
  toActivityQuery,
} from '../public/js/query.js';
import {
  canGoBackToStart, chooseSection, defaultEntry, homeEntry, readEntry, sectionOf, SECTIONS,
} from '../public/js/sections.js';
import { AGE_GROUPS } from '../public/js/profile.js';
import { parseSaved } from '../public/js/state.js';
import { hasIcon } from '../public/js/ui/icons.js';
import { PAGES } from '../public/js/ui/pages/registry.js';
import { CATEGORIES } from '../server/core/classify.js';
import { parseActivityQuery } from '../server/core/params.js';
import { parseQuery } from '../server/core/parseQuery.js';
import { loadDistricts } from '../server/core/places.js';
import { makeActivity, makeTimed } from './helpers.js';

const PUBLIC_DIR = path.resolve(import.meta.dirname, '../public');
const JS_DIR = path.join(PUBLIC_DIR, 'js');
const TODAY = '2026-12-01';
const NOW = new Date('2026-12-01T10:00:00Z');
const ZASPA = { kind: 'district', id: 'zaspa', label: 'Zaspa', lat: 54.3919941, lon: 18.5974085 };

const sources = readdirSync(JS_DIR, { recursive: true })
  .filter((file) => file.endsWith('.js') && file !== 'i18n.js')
  .map((file) => ({ file, code: readFileSync(path.join(JS_DIR, file), 'utf8') }));
const dictionaryCode = readFileSync(path.join(JS_DIR, 'i18n.js'), 'utf8');
const html = readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');

/** Intl używa twardych i wąskich spacji. W oczekiwanych tekstach są zwykłe. */
const plain = (text) => text.replace(/\p{Zs}/gu, ' ');
const form = (values = {}) => ({ text: '', day: 'today', customDate: '', start: null, ...values });
const formsOf = (entry) => (typeof entry === 'string' ? [entry] : Object.values(entry));
const paramsOf = (text) => [...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name).sort();

// --- Słownik ---

test('słowniki mają te same klucze, parametry i rodzaje wpisów', () => {
  assert.deepEqual(Object.keys(messages), LANGUAGES);
  assert.deepEqual(Object.keys(LANGUAGE_NAMES), LANGUAGES);
  const keys = Object.keys(messages.pl).sort();
  for (const lang of LANGUAGES) {
    assert.deepEqual(Object.keys(messages[lang]).sort(), keys, lang);
    for (const key of keys) {
      const entry = messages[lang][key];
      assert.equal(typeof entry, typeof messages.pl[key], `${lang}: ${key}`);
      const expected = paramsOf(formsOf(messages.pl[key])[0]);
      for (const text of formsOf(entry)) {
        assert.equal(typeof text, 'string', `${lang}: ${key}`);
        assert.ok(text.trim() && text === text.trim(), `${lang}: ${key}: „${text}”`);
        assert.deepEqual(paramsOf(text), expected, `${lang}: ${key}`);
      }
    }
  }
});

test('liczba mnoga ma wszystkie formy wymagane przez Intl.PluralRules', () => {
  for (const lang of LANGUAGES) {
    const categories = new Intl.PluralRules(localeOf(lang)).resolvedOptions().pluralCategories.sort();
    const plurals = Object.entries(messages[lang]).filter(([, entry]) => typeof entry === 'object');
    assert.ok(plurals.length > 0);
    for (const [key, entry] of plurals) {
      assert.deepEqual(Object.keys(entry).sort(), categories, `${lang}: ${key}`);
      for (const text of Object.values(entry)) assert.ok(text.includes('{count}'), `${lang}: ${key}`);
    }
  }
});

test('teksty nie mieszają alfabetów w jednym słowie i nie mają wykrzykników', () => {
  for (const lang of LANGUAGES) {
    for (const [key, entry] of Object.entries(messages[lang])) {
      for (const text of formsOf(entry)) {
        assert.doesNotMatch(text, /\p{Script=Cyrillic}\p{Script=Latin}|\p{Script=Latin}\p{Script=Cyrillic}/u, `${lang}: ${key}`);
        assert.doesNotMatch(text, /!|\p{Extended_Pictographic}(?<!©)/u, `${lang}: ${key}`);
      }
    }
  }
  const untranslated = Object.keys(messages.uk).filter((key) => (
    formsOf(messages.uk[key]).some((text) => !/\p{Script=Cyrillic}/u.test(text))
  ));
  assert.deepEqual(untranslated, ['app.name', 'osm.attribution', 'stadia.attribution', 'openmaptiles.attribution', 'weather.attribution']);
});

test('każdy użyty klucz istnieje, a każdy istniejący jest użyty', () => {
  const used = new Set([...html.matchAll(/data-i18n(?:-label)?="([^"]+)"/g)].map(([, key]) => key));
  for (const [, key] of dictionaryCode.matchAll(/translate\(lang, '([^']+)'/g)) used.add(key);
  for (const { code } of sources) {
    // Klucze mają kropkę, a inne napisy w tej postaci (ścieżki) mają też ukośnik.
    for (const [, key] of code.matchAll(/'([a-z]+\.[A-Za-z][\w.]*)'/g)) used.add(key);
  }
  const areas = new Set(Object.keys(messages.pl).map((key) => key.split('.')[0]));
  const missing = [...used].filter((key) => areas.has(key.split('.')[0]) && !Object.hasOwn(messages.pl, key));
  assert.deepEqual(missing, []);

  for (const { file, code } of sources) {
    for (const [, key] of code.matchAll(/\bt\('([^']+)'/g)) {
      assert.ok(Object.hasOwn(messages.pl, key), `${file}: ${key}`);
    }
  }

  // Klucze składane w kodzie. Każda grupa wymienia wszystkie możliwe końcówki.
  const dynamic = {
    category: CATEGORIES,
    access: ACCESS_FIELDS,
    audience: Object.values(AUDIENCES),
    'profile.age': AGE_GROUPS,
    'day.error': ['empty', 'past'],
    'place.error': ['denied', 'unavailable', 'timeout', 'unsupported', 'insecure'],
    error: ['offline', 'network', 'client', 'server'],
  };
  for (const [prefix, names] of Object.entries(dynamic)) {
    assert.ok(sources.some(({ code }) => code.includes(`\`${prefix}.\${`)), `${prefix}: klucz składany`);
    for (const name of names) {
      const key = `${prefix}.${name}`;
      assert.ok(Object.hasOwn(messages.pl, key), key);
      used.add(key);
    }
  }
  assert.deepEqual(Object.keys(messages.pl).filter((key) => !used.has(key)), [], 'nieużywane klucze');
});

test('tekst z index.html jest taki sam jak w polskim słowniku', () => {
  const texts = [...html.matchAll(/data-i18n="([^"]+)"[^>]*>([^<]+)</g)];
  // Stopki już nie ma (źródła są w Ustawieniach), więc w index.html zostały dwa teksty.
  assert.ok(texts.length >= 2);
  for (const [, key, text] of texts) assert.equal(text, messages.pl[key], key);
  const labels = [...html.matchAll(/aria-label="([^"]+)" data-i18n-label="([^"]+)"/g)];
  assert.equal(labels.length, 1);
  for (const [, text, key] of labels) assert.equal(text, messages.pl[key], key);
});

test('poza i18n.js nie ma tekstów interfejsu', () => {
  for (const { file, code } of sources) {
    const withoutComments = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
    for (const [, literal] of withoutComments.matchAll(/(?:text|label|title|placeholder): '([^']+)'/g)) {
      assert.doesNotMatch(literal, /\p{L}{3,}/u, `${file}: „${literal}”`);
    }
    const letters = [...withoutComments.matchAll(/['"`][^'"`\n]*[ąęłńóśźżĄĘŁŃÓŚŹŻ\p{Script=Cyrillic}][^'"`\n]*['"`]/gu)];
    // Klucze AUDIENCES to wartości ze źródeł, a nie teksty interfejsu.
    const allowed = new Set(['\'młodzież\'', '\'dorośli\'']);
    assert.deepEqual(letters.map(([text]) => text).filter((text) => !allowed.has(text)), [], file);
  }
});

test('frontend nie wstawia HTML-a z tekstu, a adresy zewnętrzne to tylko mapa (OSM, Stadia Maps, OpenMapTiles) i linki do opisu PRG oraz licencji MET', () => {
  // Ustawienia tylko linkują do źródła współrzędnych. Przeglądarka nic stamtąd nie pobiera.
  const prg = 'https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/';
  // Ustawienia tylko linkują do licencji prognozy (wymagana atrybucja). Prognozę pobiera serwer.
  const met = 'https://api.met.no/doc/License';
  for (const { file, code } of sources) {
    assert.doesNotMatch(code, /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write|createContextualFragment|\beval\(/, file);
    if (file !== 'api.js') assert.doesNotMatch(code, /\bfetch\(/, file);
    for (const [url] of code.matchAll(/https?:\/\/[^\s'"`]+/g)) {
      // Przestrzeń nazw SVG to identyfikator, a nie adres do pobrania.
      if (url === 'http://www.w3.org/2000/svg') continue;
      if (url === prg && file.endsWith('settingsPage.js')) continue;
      if (url === met && file.endsWith('settingsPage.js')) continue;
      // Kafelki mapy ze Stadia Maps (na danych OSM) i strony z atrybucją OSM, Stadia i OpenMapTiles.
      assert.match(url, /^https:\/\/(?:www\.openstreetmap\.org\/|tiles\.stadiamaps\.com\/tiles\/|stadiamaps\.com\/$|openmaptiles\.org\/$)/, `${file}: ${url}`);
    }
  }
  assert.doesNotMatch(html, /https?:|referrer/);
});

test('kategorie i udogodnienia mają nazwę i ikonę', () => {
  assert.equal(CATEGORIES.length, 13);
  for (const name of [...CATEGORIES, ...ACCESS_FIELDS]) assert.ok(hasIcon(name), name);
  for (const lang of LANGUAGES) {
    const labels = CATEGORIES.map((name) => translate(lang, `category.${name}`));
    assert.equal(new Set(labels).size, CATEGORIES.length, lang);
  }
});

test('brakujący klucz i parametr są wyraźnie widoczne', () => {
  assert.equal(translate('pl', 'nie.ma'), '⟦nie.ma⟧');
  assert.equal(translate('pl', 'toString'), '⟦toString⟧');
  assert.equal(translate('pl', 'summary.timeFrom'), 'od ⟦from⟧');
  // Wartość parametru nie jest szablonem.
  assert.equal(translate('pl', 'summary.timeFrom', { from: '{to}' }), 'od {to}');
});

// --- Formaty ---

test('liczba mnoga w trzech językach', () => {
  const counts = [1, 2, 5, 12, 22];
  const texts = (lang) => counts.map((count) => translate(lang, 'results.count', { count }));
  assert.deepEqual(texts('pl'), ['1 propozycja', '2 propozycje', '5 propozycji', '12 propozycji', '22 propozycje']);
  assert.deepEqual(texts('uk'), ['1 пропозиція', '2 пропозиції', '5 пропозицій', '12 пропозицій', '22 пропозиції']);
  assert.deepEqual(texts('en'), ['1 suggestion', '2 suggestions', '5 suggestions', '12 suggestions', '22 suggestions']);
  assert.equal(translate('uk', 'map.eventsHere', { count: 21 }), '21 подія тут');
  assert.equal(translate('pl', 'map.eventsHere', { count: 3 }), '3 wydarzenia tutaj');
});

test('kwoty i odległości w trzech językach', () => {
  const each = (format) => LANGUAGES.map((lang) => plain(format(lang)));
  assert.deepEqual(each((lang) => formatPrice(20, lang)), ['20 zł', '20 zł', 'PLN 20']);
  assert.deepEqual(each((lang) => formatPrice(19.5, lang)), ['19,50 zł', '19,50 zł', 'PLN 19.50']);
  assert.deepEqual(each((lang) => formatPriceRange(15, 22, lang)), ['15–22 zł', '15–22 zł', 'PLN 15–22']);
  assert.deepEqual(each((lang) => formatKm(1.234, lang)), ['1,2 km', '1,2 км', '1.2 km']);
  assert.deepEqual(each((lang) => formatKm(0.04, lang)), ['mniej niż 0,1 km', 'менше ніж 0,1 км', 'less than 0.1 km']);
});

test('daty i godziny w trzech językach, zawsze w Warszawie', () => {
  const each = (format) => LANGUAGES.map((lang) => plain(format(lang)));
  const day = { date: '2026-12-01', dateTo: null };
  assert.deepEqual(each((lang) => formatDays(day, lang, { today: TODAY })), ['wt., 1 grudnia', 'вт, 1 грудня', 'Tue 1 December']);
  assert.deepEqual(
    each((lang) => formatDays(day, lang, { today: TODAY, weekday: 'long' })),
    ['wtorek, 1 grudnia', 'вівторок, 1 грудня', 'Tuesday 1 December'],
  );
  assert.deepEqual(each((lang) => formatWeekday('2026-12-01', lang)), ['wt.', 'вт', 'Tue']);
  assert.deepEqual(each((lang) => formatTime(Date.parse('2026-12-01T17:30:00Z'), lang)), ['18:30', '18:30', '18:30']);
  assert.deepEqual(each((lang) => formatTime(Date.parse('2026-11-30T23:05:00Z'), lang)), ['00:05', '00:05', '00:05']);

  const range = plain(formatDays({ date: '2026-12-05', dateTo: '2026-12-06' }, 'pl', { today: TODAY }));
  assert.match(range, /^sob\., 5.* – niedz\., 6 grudnia$/);
  // Rok widać tylko wtedy, gdy jest inny niż bieżący.
  assert.match(formatDays({ date: '2027-01-02', dateTo: null }, 'pl', { today: TODAY }), /2027/);
  assert.match(formatDays({ date: '2026-12-31', dateTo: '2027-01-02' }, 'en', { today: TODAY }), /2026.*2027|2027/);
  assert.doesNotMatch(formatDays({ date: '2027-01-02', dateTo: null }, 'pl', { today: '2027-01-01' }), /2027/);
});

// --- Daty ---

test('dzisiejszy dzień liczymy w Warszawie także tuż przy północy i przy zmianie czasu', () => {
  const at = (iso) => toWarsaw(new Date(iso));
  assert.deepEqual(at('2026-12-01T22:59:59Z'), { date: '2026-12-01', time: '23:59' });
  assert.deepEqual(at('2026-12-01T23:00:00Z'), { date: '2026-12-02', time: '00:00' });
  assert.deepEqual(at('2026-07-01T21:59:00Z'), { date: '2026-07-01', time: '23:59' });
  assert.deepEqual(at('2026-07-01T22:00:00Z'), { date: '2026-07-02', time: '00:00' });
  assert.deepEqual(at('2026-12-31T23:30:00Z'), { date: '2027-01-01', time: '00:30' });
  // Wiosną po 01:59 jest 03:00, a jesienią 02:00–02:59 powtarza się.
  assert.deepEqual(at('2026-03-29T00:59:00Z'), { date: '2026-03-29', time: '01:59' });
  assert.deepEqual(at('2026-03-29T01:00:00Z'), { date: '2026-03-29', time: '03:00' });
  assert.deepEqual(at('2026-10-25T00:30:00Z'), { date: '2026-10-25', time: '02:30' });
  assert.deepEqual(at('2026-10-25T01:30:00Z'), { date: '2026-10-25', time: '02:30' });
  assert.equal(todayInWarsaw(new Date('2026-10-24T22:00:00Z')), '2026-10-25');
});

test('strefa systemu nie wpływa na daty', () => {
  const module = pathToFileURL(path.join(JS_DIR, 'dates.js')).href;
  const script = `
    const d = await import(${JSON.stringify(module)});
    const now = new Date('2026-12-01T23:30:00Z');
    const range = { date: '2026-12-05', dateTo: null };
    console.log(JSON.stringify([
      new Date(2026, 0, 1).getTimezoneOffset(), d.todayInWarsaw(now), d.formatTime(now, 'pl'),
      d.formatDays(range, 'en', { today: '2026-12-01' }), d.weekdayOf('2026-12-05'), d.addDays('2026-12-31', 1),
      d.weekendRange('2026-12-05').dateTo,
    ]));`;
  for (const [TZ, offset] of [['Pacific/Kiritimati', -840], ['America/Los_Angeles', 480]]) {
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, TZ }, encoding: 'utf8',
    });
    assert.deepEqual(JSON.parse(output), [
      offset, '2026-12-02', '00:30', 'Sat 5 December', 6, '2027-01-01', '2026-12-06',
    ], TZ);
  }
});

test('podstawowe działania na datach', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  // Zmiana czasu nie może zgubić ani powtórzyć dnia.
  assert.deepEqual(listDays('2026-03-28', '2026-03-30'), ['2026-03-28', '2026-03-29', '2026-03-30']);
  assert.deepEqual(listDays('2026-10-24', '2026-10-26'), ['2026-10-24', '2026-10-25', '2026-10-26']);
  assert.deepEqual(listDays('2026-12-02', '2026-12-01'), []);
  assert.equal(weekdayOf('2026-12-06'), 0);
  for (const date of ['2026-02-29', '2026-13-01', '2026-1-1', '', null, '12026-01-01']) {
    assert.equal(isValidDate(date), false, String(date));
  }
  assert.equal(parseInstant('2026-12-01T18:00:00+01:00'), Date.parse('2026-12-01T17:00:00Z'));
  for (const value of ['2026-12-01T18:00:00', '2026-12-01', 'jutro', null]) assert.equal(parseInstant(value), null);
});

test('tydzień kalendarza: zawsze od poniedziałku do niedzieli, także na przełomie roku', () => {
  const week = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
  for (const day of week) assert.deepEqual(weekGrid(day), week, day);
  assert.deepEqual(weekGrid('2027-01-01'), listDays('2026-12-28', '2027-01-03'));
  // Tydzień ze zmianą czasu na zimowy.
  assert.deepEqual(weekGrid('2026-10-25'), listDays('2026-10-19', '2026-10-25'));
});

test('weekend i „ten tydzień” w każdym dniu tygodnia', () => {
  const monday = '2026-11-30';
  for (let day = 0; day < 6; day += 1) {
    const today = addDays(monday, day);
    assert.deepEqual(weekendRange(today), { date: '2026-12-05', dateTo: '2026-12-06' }, today);
    assert.deepEqual(thisWeekRange(today), { date: today, dateTo: '2026-12-06' }, today);
  }
  const sunday = '2026-12-06';
  assert.deepEqual(weekendRange(sunday), { date: sunday, dateTo: null });
  assert.deepEqual(thisWeekRange(sunday), { date: sunday, dateTo: null });
  // Przełom roku i tydzień ze zmianą czasu.
  assert.deepEqual(weekendRange('2026-12-31'), { date: '2027-01-02', dateTo: '2027-01-03' });
  assert.deepEqual(thisWeekRange('2026-12-31'), { date: '2026-12-31', dateTo: '2027-01-03' });
  assert.deepEqual(weekendRange('2026-03-27'), { date: '2026-03-28', dateTo: '2026-03-29' });
});

test('wybór dnia i sprawdzanie własnej daty', () => {
  const pick = (day, customDate = '') => resolveDay({ day, customDate }, TODAY);
  assert.deepEqual(pick('today'), { date: TODAY, dateTo: null });
  assert.deepEqual(pick('tomorrow'), { date: '2026-12-02', dateTo: null });
  assert.deepEqual(pick('weekend'), { date: '2026-12-05', dateTo: '2026-12-06' });
  assert.deepEqual(pick('date', TODAY), { date: TODAY, dateTo: null });
  assert.deepEqual(pick('date', '2026-11-30'), { error: 'past' });
  for (const value of ['', '2026-02-30', '275760-01-01']) assert.deepEqual(pick('date', value), { error: 'empty' });
  // Ukryta data nie ma znaczenia.
  assert.deepEqual(pick('today', '2020-01-01'), { date: TODAY, dateTo: null });
});

// --- Pytanie ---

test('skróty: dokładne parametry i wybrany dzień', () => {
  const run = (id, values = {}, today = TODAY) => paramsFromShortcut(id, form(values), today).params;
  const base = { date: TODAY, dateTo: null, start: ZASPA };
  const chosen = { start: ZASPA, text: 'bez znaczenia' };
  assert.deepEqual(run('near', chosen), makeParams({ ...base, from: '12:00', to: '18:00', maxKm: 2 }));
  assert.deepEqual(run('free', chosen), makeParams({ ...base, from: '17:00', to: '23:00', budget: 0 }));
  assert.deepEqual(run('kids', chosen), makeParams({ ...base, interests: ['rodzina_dzieci'], indoorOnly: true }));

  assert.equal(run('free', { day: 'tomorrow' }).date, '2026-12-02');
  const people = run('people', { day: 'date', customDate: '2020-01-01' });
  assert.deepEqual(people, makeParams({ date: TODAY, dateTo: '2026-12-06', interests: ['spotkania', 'warsztaty'] }));
  assert.equal(run('people', {}, '2026-12-06').dateTo, null);
  assert.deepEqual(paramsFromShortcut('near', form({ day: 'date' }), TODAY), { error: 'empty' });
  assert.deepEqual(paramsFromForm(form({ day: 'weekend', start: ZASPA }), TODAY).params, makeParams({
    date: '2026-12-05', dateTo: '2026-12-06', start: ZASPA,
  }));
});

test('przykład w polu pytania jest krótki i parser rozumie go w całości w każdym języku', async () => {
  const districts = await loadDistricts();
  for (const lang of LANGUAGES) {
    const example = messages[lang]['start.placeholder'];
    // Długi przykład wyglądał jak wpisane pytanie, więc ktoś wysyłał puste pole.
    assert.ok(example.length <= 60, `${lang}: ${example}`);
    const { params, understood, notUnderstood } = parseQuery(example, { lang, now: NOW, districts });
    assert.deepEqual(notUnderstood, [], lang);
    assert.deepEqual(new Set(understood.map(({ field }) => field)), new Set(['interests', 'start', 'from', 'budget']), lang);
    assert.deepEqual(
      [params.start.label, params.from, params.budget, params.interests],
      ['Wrzeszcz', '18:00', 30, ['muzyka']],
      lang,
    );
  }
});

test('tekst wygrywa z ustawieniami tylko tam, gdzie o czymś mówi (prawdziwy parser)', async () => {
  const districts = await loadDistricts();
  const merge = (text, values = {}, lang = 'pl') => (
    mergeTextWithForm(parseQuery(text, { lang, now: NOW, districts }), form(values), TODAY)
  );
  const oliwa = { ...ZASPA, id: 'oliwa', label: 'Oliwa' };

  // Przykład z regulaminu nie podaje dnia, więc dzień pochodzi z ustawień, a start z tekstu.
  const example = 'Mieszkam na Zaspie, mam wolne od 12 do 20, chcę wydać maksymalnie 50 zł, lubię muzykę i chcę się trochę poruszyć.';
  const { params, unclear } = merge(example, { day: 'tomorrow', start: oliwa });
  assert.deepEqual(unclear, []);
  assert.deepEqual(params, makeParams({
    date: '2026-12-02', from: '12:00', to: '20:00', budget: 50, interests: ['muzyka', 'sport_ruch'], speedKmh: 4.5,
    start: { kind: 'text', id: null, label: 'Zaspa', lat: 54.3919941, lon: 18.5974085 },
  }));

  // Data i `dateTo` zawsze z jednego źródła.
  const saturday = merge('koncert w sobotę', { day: 'weekend' }).params;
  assert.deepEqual([saturday.date, saturday.dateTo], ['2026-12-05', null]);
  const weekend = merge('koncert', { day: 'weekend' }).params;
  assert.deepEqual([weekend.date, weekend.dateTo], ['2026-12-05', '2026-12-06']);
  const today = merge('koncert dziś', { day: 'weekend' }).params;
  assert.deepEqual([today.date, today.dateTo], [TODAY, null]);

  // Domyślne godziny parsera nie są słowami użytkownika, a „tonight” to też godziny.
  assert.deepEqual([weekend.from, weekend.to], [null, null]);
  const tonight = merge('tonight', { day: 'tomorrow' }, 'en').params;
  assert.deepEqual([tonight.date, tonight.from, tonight.to], [TODAY, '17:00', '23:00']);
  const until = merge('do 20:00').params;
  assert.deepEqual([until.from, until.to], ['09:00', '20:00']);

  // Bez startu w tekście zostaje wybrany. Niepoprawna data przeszkadza tylko wtedy, gdy jej używamy.
  assert.deepEqual(merge('koncert', { start: oliwa }).params.start, oliwa);
  assert.deepEqual(merge('koncert', { day: 'date' }), { error: 'empty' });
  assert.equal(merge('koncert jutro', { day: 'date' }).params.date, '2026-12-02');
  const slow = merge('chodzę o lasce, do 3 km od domu').params;
  assert.deepEqual([slow.speedKmh, slow.maxWalkMin, slow.maxKm], [3, 15, 3]);
});

test('nieznane nazwy pól z parsera nie gubią słów użytkownika', () => {
  const parsedParams = makeParams({ date: TODAY, from: '09:00', to: '21:00', speedKmh: 4.5 });
  const merge = (params, understood, missing) => mergeTextWithForm(
    { params: { ...parsedParams, ...params }, understood, missing },
    form({ day: 'tomorrow', start: ZASPA }),
    TODAY,
  );
  const allMissing = ['start', 'time', 'budget', 'interests'];

  const renamed = merge({ date: '2026-12-05' }, [{ field: 'day', text: 'w sobotę' }], allMissing);
  assert.equal(renamed.params.date, '2026-12-05');
  assert.deepEqual(renamed.unclear, ['w sobotę']);

  // „dziś” wygląda jak wartość domyślna, więc UI prosi o sprawdzenie.
  const ambiguous = merge({}, [{ field: 'toString', text: 'dziś' }], allMissing);
  assert.equal(ambiguous.params.date, '2026-12-02');
  assert.deepEqual(ambiguous.unclear, ['dziś']);

  const noMissing = merge({ from: '18:00', to: '20:00', budget: 0 }, [{ field: 'hours', text: '18–20' }], undefined);
  assert.deepEqual([noMissing.params.from, noMissing.params.to, noMissing.params.budget], ['18:00', '20:00', 0]);

  // Bez listy `missing` i bez wzmianki o godzinach domyślne okno nadal nie jest wyborem.
  const onlyBudget = merge({ budget: 20 }, [{ field: 'budget', text: '20 zł' }], undefined);
  assert.deepEqual([onlyBudget.params.from, onlyBudget.params.to], [null, null]);
  // Data inna niż domyślna, ale bez żadnej wzmianki, nie zastępuje ustawień.
  assert.equal(merge({ date: '2026-11-30' }, [], allMissing).params.date, '2026-12-02');
});

test('adres zapytania: tylko obsługiwane parametry, które przyjmuje prawdziwa trasa', () => {
  const full = makeParams({
    date: '2026-12-05', dateTo: '2026-12-06', from: '12:00', to: '18:00', start: ZASPA, budget: 0,
    interests: ['spotkania', 'warsztaty'], speedKmh: 4.5, maxWalkMin: 15, maxKm: 2.5, stepFree: true, indoorOnly: true,
  });
  const query = Object.fromEntries(toActivityQuery(full, { limit: 100 }));
  assert.deepEqual(query, {
    date: '2026-12-05', dateTo: '2026-12-06', from: '12:00', to: '18:00', lat: '54.3919941', lon: '18.5974085',
    maxKm: '2.5', budget: '0', interests: 'spotkania,warsztaty', indoorOnly: 'true', stepFree: 'true',
    speed: '4.5', limit: '100',
  });
  const { params, limit } = parseActivityQuery(query, { now: NOW });
  assert.equal(limit, 100);
  assert.deepEqual(params, { ...full, maxWalkMin: null, start: { label: null, lat: ZASPA.lat, lon: ZASPA.lon } });

  assert.equal(toActivityQuery(makeParams({ date: TODAY })).toString(), `date=${TODAY}`);
  // Zwykły zapis dziesiętny, nigdy wykładnik ani „-0”.
  const point = Object.fromEntries(toActivityQuery(makeParams({
    date: TODAY, start: { ...ZASPA, lat: 1e-7, lon: -1e-9 }, budget: 100_000,
  })));
  assert.deepEqual([point.lat, point.lon, point.budget], ['0.0000001', '0', '100000']);
});

test('propozycje zmian dotyczą tylko ustawionych limitów', () => {
  const now = { date: TODAY, time: '10:00' };
  const suggest = (values, at = now) => suggestChanges(makeParams({ date: TODAY, from: '00:00', to: '23:59', ...values }), at);
  const ids = (...args) => suggest(...args).map(({ id }) => id);

  assert.deepEqual(suggest({}), [{ id: 'nextDay', value: '2026-12-02', patch: { date: '2026-12-02', dateTo: null } }]);
  assert.deepEqual(suggest({ budget: 20 }), [{ id: 'budget', value: 20, patch: { budget: null } }]);
  assert.deepEqual(ids({ budget: 0, interests: ['muzyka'], indoorOnly: true }), ['budget', 'interests', 'indoor']);
  assert.deepEqual(ids({ from: '12:00' }), ['allDay']);
  // Bez punktu startu limit odległości nie działa, a „bez schodów” to potrzeba.
  assert.deepEqual(ids({ maxKm: 2, stepFree: true }), ['nextDay']);
  const distance = (maxKm) => suggest({ maxKm, start: ZASPA })[0];
  assert.deepEqual([distance(2).value, distance(5).value, distance(12).value], [5, 10, 20]);
  assert.deepEqual(distance(20), { id: 'anyDistance', patch: { maxKm: null } });
  assert.equal(suggest({ dateTo: '2026-12-31' })[0].value, '2027-01-01');

  // Po zakończeniu okna zmiana innych limitów nic by nie dała.
  const evening = { date: TODAY, time: '18:00' };
  assert.deepEqual(ids({ from: '12:00', to: '18:00', budget: 0 }, evening), ['allDay', 'nextDay']);
  assert.deepEqual(suggest({ date: '2026-11-20' }).map(({ value }) => value), ['2026-12-02']);
});

test('kiedy wybrane godziny już minęły', () => {
  const ended = (values, time) => hasWindowEnded(makeParams({ date: TODAY, ...values }), { date: TODAY, time });
  const afternoon = { from: '12:00', to: '18:00' };
  assert.equal(ended(afternoon, '17:59'), false);
  assert.equal(ended(afternoon, '18:00'), true);
  assert.equal(ended({ ...afternoon, date: '2026-12-02' }, '20:00'), false);
  assert.equal(ended({ ...afternoon, dateTo: '2026-12-02' }, '20:00'), false);
  assert.equal(ended({ date: '2026-11-30' }, '00:00'), true);
  // 23:59 to koniec dnia, więc cały dzień kończy się dopiero o północy.
  assert.equal(ended({}, '23:59'), false);
  assert.equal(ended({ from: '20:00', to: '23:59' }, '23:59'), false);
});

// --- Karta ---

const when = (activity, lang = 'pl') => plain(whenText(activity, lang, TODAY));

test('termin wydarzenia: tylko to, co podaje źródło', () => {
  const start = '2026-12-01T18:00:00+01:00';
  assert.equal(when(makeTimed(start, '2026-12-01T20:00:00+01:00')), 'wt., 1 grudnia, 18:00–20:00');
  assert.equal(when(makeTimed(start)), 'wt., 1 grudnia, początek 18:00');
  assert.equal(when(makeTimed(start), 'en'), 'Tue 1 December, starts at 18:00');
  assert.equal(when(makeTimed(start, '2026-12-02T02:00:00+01:00')), 'wt., 1 grudnia, 18:00 – śr., 2 grudnia, 02:00');
  assert.equal(when(makeTimed(start, null, { dateEnd: '2026-12-10' })), 'od: wt., 1 grudnia, 18:00, do: czw., 10 grudnia');
  assert.equal(when(makeActivity()), 'sob., 5 grudnia (godzina: brak danych)');
  assert.match(when(makeActivity({ dateEnd: '2026-12-07' })), /^sob\., 5.* – pon\., 7 grudnia \(godziny: brak danych\)$/);
  assert.equal(when(makeActivity({ dateStart: null, dateEnd: '2026-12-07' })), 'do: pon., 7 grudnia');
  assert.equal(when(makeActivity({ dateStart: null })), 'brak danych');
  assert.equal(whenText(makeActivity({ kind: 'place' }), 'pl', TODAY), null);
  // Znane godziny otwarcia zastępują „godziny: brak danych”.
  const exhibition = makeActivity({ dateEnd: '2026-12-07', openingHours: [{ day: 1, open: '10:00', close: '18:00' }] });
  assert.doesNotMatch(when(exhibition), /brak danych/);
  // Nocna godzina w czasie letnim należy do dnia w Warszawie.
  assert.equal(when(makeTimed('2026-07-01T22:30:00Z')), 'czw., 2 lipca, początek 00:30');
});

test('godziny otwarcia w szukanych dniach', () => {
  const week = [1, 2, 3, 4, 5].map((day) => ({ day, open: '12:00', close: '20:00' }));
  const place = (openingHours) => makeActivity({ kind: 'place', dateStart: null, openingHours });
  const hours = (activity, date, dateTo = null) => {
    const text = hoursText(activity, 'pl', { range: { date, dateTo }, today: TODAY });
    return text && plain(text).replace('Godziny otwarcia: ', '');
  };
  assert.equal(hours(place(week), '2026-12-01'), 'wt. 12:00–20:00');
  assert.equal(hours(place(week), '2026-12-03', '2026-12-06'), 'czw.–pt. 12:00–20:00; sob.–niedz. brak danych');
  // Minione dni pomijamy, a długi zakres pokazuje każdy dzień tygodnia raz.
  assert.equal(hours(place(week), '2026-11-28', '2026-12-01'), 'wt. 12:00–20:00');
  assert.equal(hours(place(week), TODAY, '2026-12-31'), 'wt.–pt. 12:00–20:00; sob.–niedz. brak danych; pon. 12:00–20:00');
  assert.equal(hours(place(null), TODAY), 'brak danych');

  const night = [{ day: 5, open: '20:00', close: '02:00' }, { day: 6, open: '10:00', close: '24:00' }, { day: 0, open: '10:00', close: '00:00' }];
  assert.equal(hours(place(night), '2026-12-04'), 'pt. 20:00–02:00 następnego dnia');
  assert.equal(hours(place(night), '2026-12-05'), 'sob. 00:00–02:00, 10:00–24:00');
  assert.equal(hours(place(night), '2026-12-06'), 'niedz. 10:00–24:00');
  assert.equal(hours(place(night), '2026-12-07'), 'pon. brak danych');
  const split = [{ day: 2, open: '09:00', close: '12:00' }, { day: 2, open: '14:00', close: '18:00' }];
  assert.equal(hours(place(split), TODAY), 'wt. 09:00–12:00, 14:00–18:00');

  // Wystawa pokazuje tylko dni, w których trwa.
  const exhibition = makeActivity({ dateStart: '2026-12-04', dateEnd: '2026-12-05', openingHours: week });
  assert.equal(hours(exhibition, TODAY, '2026-12-31'), 'pt. 12:00–20:00; sob. brak danych');
  assert.equal(hours(exhibition, '2026-12-10'), null);
  assert.equal(hours(makeActivity(), TODAY), null);
});

test('nieznana cena nigdy nie wygląda jak darmowa', () => {
  const price = (values) => ({ free: null, min: null, max: null, currency: 'PLN', raw: null, ...values });
  const text = (values, lang = 'pl') => plain(priceText(price(values), lang));
  assert.equal(text({ free: true, min: 0, max: 0 }), 'bezpłatne');
  assert.equal(text({ free: false, min: 15, max: 22 }), '15–22 zł');
  assert.equal(text({ free: false, min: 22, max: 15 }), '15–22 zł');
  assert.equal(text({ free: false, min: 15, max: 15 }), '15 zł');
  assert.equal(text({ free: false, min: 20 }), 'od 20 zł');
  assert.equal(text({ max: 20 }), 'do 20 zł');
  assert.equal(text({ max: 20 }, 'en'), 'up to PLN 20');
  assert.equal(text({ min: 0, max: 15 }), 'do 15 zł');
  assert.equal(text({ free: false }), 'płatne, kwota: brak danych');
  for (const values of [{}, { min: 0 }, { max: 0 }, { min: 0, max: 0 }]) {
    assert.equal(text(values), 'brak danych');
    assert.equal(text({ ...values, free: false }), 'płatne, kwota: brak danych');
    for (const lang of LANGUAGES) {
      assert.doesNotMatch(text(values, lang), new RegExp(`${translate(lang, 'price.free')}|\\b0\\b`), lang);
    }
  }

  const raw = (values) => needsRawPrice(price({ raw: 'tekst', ...values }));
  for (const values of [{}, { free: false }, { max: 20 }, { free: false, min: 0, max: 15 }, { free: true, max: 20 }, { free: false, min: 30, max: 20 }]) {
    assert.equal(raw(values), true, JSON.stringify(values));
    assert.equal(needsRawPrice(price(values)), false);
  }
  for (const values of [{ free: true, min: 0, max: 0 }, { free: false, min: 15, max: 22 }, { free: false, min: 20 }]) {
    assert.equal(raw(values), false, JSON.stringify(values));
  }
});

test('odległość, dach, dzielnica i położenie: brak danych zostaje brakiem danych', () => {
  const distance = (distanceKm, walkMin, hasStart = true, lang = 'pl') => (
    plain(distanceText({ distanceKm, walkMin }, lang, hasStart))
  );
  assert.equal(distance(1.23, 25), '1,2 km, ok. 25 min pieszo');
  assert.equal(distance(1.23, null), '1,2 km');
  assert.equal(distance(null, 25), 'ok. 25 min pieszo');
  assert.equal(distance(0, 0), 'mniej niż 0,1 km, ok. 0 min pieszo');
  assert.equal(distance(null, null), 'brak danych');
  assert.equal(distance(null, null, false), 'wybierz punkt startu');
  assert.equal(distance(1.23, 25, true, 'uk'), '1,2 км, прибл. 25 хв пішки');
  assert.equal(distance(1.23, 25, true, 'en'), '1.2 km, about 25 min on foot');
  assert.deepEqual([true, false, null].map((value) => yesNoText(value, 'pl')), ['tak', 'nie', 'brak danych']);

  assert.equal(extraDistrict({ venueName: 'Klub', address: 'ul. Długa 1', district: 'Oliwa' }), 'Oliwa');
  assert.equal(extraDistrict({ venueName: 'Klub', address: 'ul. Długa 1, Gdańsk OLIWA', district: 'Oliwa' }), null);
  assert.equal(extraDistrict({ venueName: null, address: null, district: null }), null);
  assert.equal(hasPoint(makeActivity()), false);
  assert.equal(hasPoint(makeActivity({ lat: 54.3, lon: 18.6 })), true);
});

test('linki: tylko http(s), a telefon to same cyfry i plus na początku', () => {
  assert.equal(safeHref('https://a.example/x'), 'https://a.example/x');
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'ftp://a.example', '/lokalny', 'tekst', null]) {
    assert.equal(safeHref(url), null, String(url));
  }
  assert.equal(telHref('58 301-48 (11)'), 'tel:583014811');
  assert.equal(telHref(' +48 58 301 48 11'), 'tel:+48583014811');
  assert.equal(telHref('58+3014811;ext=1'), 'tel:5830148111');
  for (const phone of [null, '', 'brak']) assert.equal(telHref(phone), null);
});

// --- Menu i historia ---

test('każda sekcja ma ikonę, teksty i stronę', () => {
  assert.deepEqual(SECTIONS, ['ai', 'home', 'profile', 'calendar', 'settings']);
  assert.deepEqual(Object.keys(PAGES).sort(), SECTIONS.filter((name) => name !== 'home').sort());
  for (const section of SECTIONS) {
    assert.ok(hasIcon(section), section);
    assert.ok(Object.hasOwn(messages.pl, `menu.${section}`), section);
  }
  assert.equal(sectionOf('where'), 'home');
  assert.equal(sectionOf('ai'), 'ai');
});

test('wpis historii ma tylko znane nazwy i id', () => {
  for (const value of [null, 5, {}, { view: 'home' }, { view: 'toString' }, { view: ['ai'] }]) {
    assert.deepEqual(readEntry(value), defaultEntry(), JSON.stringify(value));
  }
  // Wpis sprzed dodania menu.
  assert.deepEqual(readEntry({ view: 'results', id: 'a' }), homeEntry('results', 'a'));
  assert.deepEqual(
    readEntry({ view: 'profile', home: 'results', id: 'a', from: 'results', text: 'sekret', lat: 54 }),
    { view: 'profile', home: 'results', id: 'a', from: 'results' },
  );
  assert.deepEqual(
    readEntry({ view: 'ai', home: 'ai', id: 7, from: 'obce' }),
    { view: 'ai', home: 'start', id: null, from: null },
  );
});

test('menu: powrót do ostatniego widoku, a ponowny wybór „Mapy” zostawia mapę', () => {
  const results = homeEntry('results', 'a', 'start');
  assert.equal(canGoBackToStart(results), true);
  const ai = chooseSection('ai', results);
  assert.deepEqual(ai, { view: 'ai', home: 'results', id: 'a', from: 'results' });
  const calendar = chooseSection('calendar', ai);
  assert.deepEqual(calendar, { view: 'calendar', home: 'results', id: 'a', from: 'ai' });
  const back = chooseSection('home', calendar);
  assert.deepEqual(back, { view: 'results', home: 'results', id: 'a', from: 'calendar' });

  // Przed tymi wynikami w historii jest kalendarz, więc „Wstecz” nie prowadzi do pytania.
  assert.equal(canGoBackToStart(back), false);
  assert.equal(chooseSection('home', back), null);
  assert.equal(chooseSection('home', homeEntry()), null);
  assert.equal(chooseSection('ai', ai), null);
  assert.equal(chooseSection('obca', ai), null);
  assert.equal(canGoBackToStart(chooseSection('ai', homeEntry())), false);
});

// --- Położenie i zapis w sesji ---

test('położenie: zaokrąglenie, odległość od Trójmiasta i wspólne znaczniki', async () => {
  const districts = (await loadDistricts()).filter(({ lat }) => lat !== null);
  assert.equal(roundCoordinate(54.35028849), 54.3503);
  assert.equal(isFarFromTricity({ lat: 54.5189, lon: 18.5305 }, districts), false, 'Gdynia');
  assert.equal(isFarFromTricity({ lat: 52.2297, lon: 21.0122 }, districts), true, 'Warszawa');
  assert.equal(isFarFromTricity({ lat: 52.2297, lon: 21.0122 }, []), false, 'brak listy dzielnic');
  assert.equal(markerKey({ lat: 54.35116, lon: 18.64401 }), markerKey({ lat: 54.35118, lon: 18.64395 }));
  assert.notEqual(markerKey({ lat: 54.3511, lon: 18.644 }), markerKey({ lat: 54.3514, lon: 18.644 }));
});

test('lokalizacja: każdy błąd ma własny kod', async () => {
  const ask = (reply, isSecure = true) => getPosition({
    geolocation: { getCurrentPosition: reply }, isSecure, totalTimeoutMs: 20,
  });
  const fail = (code) => ask((resolve, reject) => reject({ code }));
  assert.deepEqual(
    await ask((resolve) => resolve({ coords: { latitude: 54.350288, longitude: 18.654371 } })),
    { lat: 54.3503, lon: 18.6544 },
  );
  await assert.rejects(fail(1), { code: 'denied' });
  await assert.rejects(fail(2), { code: 'unavailable' });
  await assert.rejects(fail(3), { code: 'timeout' });
  await assert.rejects(fail(99), { code: 'unavailable' });
  await assert.rejects(ask(() => {}), { code: 'timeout' }, 'pytanie o zgodę bez odpowiedzi');
  await assert.rejects(ask(() => {}, false), { code: 'insecure' });
  await assert.rejects(getPosition({ geolocation: undefined, isSecure: true }), { code: 'unsupported' });
  await assert.rejects(
    ask((resolve) => resolve({ coords: { latitude: NaN, longitude: 1 } })),
    { code: 'unavailable' },
  );
});

test('zapis w sesji: zły zapis jest pomijany w całości', () => {
  const query = {
    id: 'a-1', params: makeParams({ date: TODAY, start: ZASPA }), notUnderstood: ['x'], unclear: [], noDetails: false,
  };
  const saved = { version: 1, today: TODAY, form: form({ start: ZASPA }), pending: null, search: query };
  const parse = (change) => parseSaved(JSON.stringify({ ...saved, ...change }));
  const { version, ...expected } = saved;
  assert.equal(version, 1);
  assert.deepEqual(parse({}), expected);

  assert.equal(parseSaved(null), null);
  assert.equal(parseSaved('{uszkodzony'), null);
  for (const change of [
    { version: 2 }, { today: 5 }, { form: null }, { form: form({ day: 'wczoraj' }) },
    { form: form({ text: 'a'.repeat(501) }) }, { form: form({ start: { ...ZASPA, lat: '54' } }) },
    { form: form({ start: { ...ZASPA, label: null } }) }, { search: {} }, { pending: undefined },
    { search: { ...query, params: { ...query.params, date: 'jutro' } } },
    { search: { ...query, params: { ...query.params, dateTo: '2026-11-01' } } },
    { search: { ...query, params: { ...query.params, from: '20:00', to: '10:00' } } },
    { search: { ...query, notUnderstood: [1] } },
  ]) assert.equal(parse(change), null, JSON.stringify(change));
  assert.equal(isParams(query.params), true);
});
