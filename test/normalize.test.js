import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CATEGORIES, categorize, inferIndoor, normalizeAccess, normalizeActivity, normalizeOpeningHours,
  parsePolishDateTime, parsePrice, rejectionReason,
} from '../server/core/normalize.js';
import { toPlainText } from '../server/core/text.js';
import { normalizeUrl, parseCoordinates } from '../server/core/values.js';

const now = new Date('2026-12-01T10:00:00Z');
const source = { id: 'test', name: 'Źródło', homepage: 'https://www.przyklad.pl/wydarzenia/' };
const context = { source, now };
const raw = (fields = {}) => ({ title: 'Tytuł', source: { url: 'https://przyklad.pl/wydarzenia/1' }, ...fields });
const normalize = (fields) => normalizeActivity(raw(fields), context);

/** Skrót: [start, end, dateStart, dateEnd]; godziny tego samego dnia jako HH:MM. */
function assertDates(cases, when = now) {
  for (const [text, start, end, dateStart, dateEnd] of cases) {
    assert.deepEqual(parsePolishDateTime(text, { now: when }), { start, end, dateStart, dateEnd }, text);
  }
}

test('daty i godziny w zapisach z PROMPT i podobnych', () => {
  const day = '2026-12-01';
  const at = (time) => `${day}T${time}:00+01:00`;
  assertDates([
    ['1 grudnia 2026, godz. 18:00', at('18:00'), null, day, null],
    ['1.12, 18:00–20:00', at('18:00'), at('20:00'), day, day],
    ['01.12.2026 r., od 18:00 do 20:00', at('18:00'), at('20:00'), day, day],
    ['01-12-2026 18.30', at('18:30'), null, day, null],
    ['01/12/2026, w godz. 10-18', at('10:00'), at('18:00'), day, day],
    ['2026-12-01 18:00', at('18:00'), null, day, null],
    ['2026-12-01T18:00:00Z', at('19:00'), null, day, null],
    ['1 gru 2026 o godz. 9.', at('09:00'), null, day, null],
    ['wtorek, 1 grudnia 2026 (18.00 – 20.00)', at('18:00'), at('20:00'), day, day],
    ['1 grudnia 2026 – 18:00', at('18:00'), null, day, null],
    ['Godz. 18:00, 1 GRUDNIA 2026 ROKU', at('18:00'), null, day, null],
    ['1 grudnia 2026, 20:00–24:00', at('20:00'), '2026-12-02T00:00:00+01:00', day, '2026-12-02'],
  ]);
});

test('wszystkie polskie nazwy miesięcy w dopełniaczu', () => {
  const months = [
    'stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca',
    'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia',
  ];
  months.forEach((month, index) => {
    const { dateStart } = parsePolishDateTime(`5 ${month} 2027`);
    assert.equal(dateStart, `2027-${String(index + 1).padStart(2, '0')}-05`, month);
  });
});

test('data bez godziny ma puste start i end, a 00:00 pochodzi tylko ze źródła', () => {
  assertDates([
    ['1 grudnia 2026', null, null, '2026-12-01', null],
    ['1 grudnia 2026, godz. 00:00', '2026-12-01T00:00:00+01:00', null, '2026-12-01', null],
    ['2026-12-01T00:00:00', null, null, '2026-12-01', null],
    ['od 5 grudnia 2026', null, null, '2026-12-05', null],
    ['do 31 stycznia 2027', null, null, null, '2027-01-31'],
  ]);
});

test('zakresy dat', () => {
  assertDates([
    ['1–3 grudnia 2026', null, null, '2026-12-01', '2026-12-03'],
    ['od 1 do 3.12.2026', null, null, '2026-12-01', '2026-12-03'],
    ['28.11–5.12.2026', null, null, '2026-11-28', '2026-12-05'],
    ['28.12.2026 – 5.01', null, null, '2026-12-28', '2027-01-05'],
    ['1 grudnia 2026 – 31 stycznia 2027', null, null, '2026-12-01', '2027-01-31'],
    ['5.12 (sobota) – 6.12 (niedziela)', null, null, '2026-12-05', '2026-12-06'],
    ['2.12.2026 18:00 – 3.12.2026 02:00', '2026-12-02T18:00:00+01:00', '2026-12-03T02:00:00+01:00', '2026-12-02', '2026-12-03'],
    // Godziny za zakresem mogą dotyczyć każdego dnia osobno.
    ['1–3 grudnia 2026, 10:00–18:00', null, null, '2026-12-01', '2026-12-03'],
    ['3–1 grudnia 2026', null, null, null, null],
    ['5.12.2026 – 1.12.2026', null, null, null, null],
  ]);
});

test('koniec po północy to następny dzień, ale tylko do 12 godzin', () => {
  assertDates([
    ['1.12.2026, 22:00–02:00', '2026-12-01T22:00:00+01:00', '2026-12-02T02:00:00+01:00', '2026-12-01', '2026-12-02'],
    ['31.12.2026, 20:00–6:00', '2026-12-31T20:00:00+01:00', '2027-01-01T06:00:00+01:00', '2026-12-31', '2027-01-01'],
    ['1.12.2026, 18:00–10:00', '2026-12-01T18:00:00+01:00', null, '2026-12-01', null],
    ['1.12.2026, 18:00–18:00', '2026-12-01T18:00:00+01:00', null, '2026-12-01', null],
  ]);
});

test('brakujący rok: grudzień, styczeń, granica 60 dni i długie wystawy', () => {
  const dateOnly = (text, dateStart, dateEnd = null) => [text, null, null, dateStart, dateEnd];
  assertDates([
    dateOnly('28.12', '2026-12-28'), dateOnly('5 stycznia', '2027-01-05'), dateOnly('2.10', '2026-10-02'),
    dateOnly('1.10', '2027-10-01'), dateOnly('1.06–15.12', '2026-06-01', '2026-12-15'),
    dateOnly('28.12–5.01', '2026-12-28', '2027-01-05'), dateOnly('29 lutego', null),
  ]);
  assertDates([
    dateOnly('28 grudnia', '2026-12-28'), dateOnly('5.01', '2027-01-05'), dateOnly('15.11', '2026-11-15'),
    dateOnly('28.12–5.01', '2026-12-28', '2027-01-05'), dateOnly('1.11', '2027-11-01'),
  ], new Date('2027-01-05T10:00:00Z'));
  // W Warszawie jest już 1 stycznia.
  assertDates([dateOnly('1.01', '2027-01-01')], new Date('2026-12-31T23:30:00Z'));
  assert.equal(parsePolishDateTime('28.12').dateStart, null, 'bez now nie zgadujemy roku');
  assert.equal(parsePolishDateTime('28.12.2026').dateStart, '2026-12-28');
});

test('niejednoznaczne lub niepoprawne terminy dają null', () => {
  for (const text of [
    '31.02.2026', '31 lutego', '2026-02-31', '15.13.2026', '1.12.26', '1 i 8 grudnia 2026', '1, 8, 15 grudnia',
    '1-2-3 grudnia', '1.12, 8.12', 'niedziela, 5 grudnia 2026', '5 stycznia, 2025', 'godz. 18:00', 'wkrótce', '', null, 5,
  ]) {
    assert.deepEqual(parsePolishDateTime(text, { now }), { start: null, end: null, dateStart: null, dateEnd: null }, String(text));
  }
});

test('niepewna godzina nie usuwa pewnej daty', () => {
  for (const text of [
    '5.12.2026, 17:00 i 19:00', '5.12.2026 ok. 18:00', '5.12.2026, po 18:00', '5.12.2026, do 20:00', '5.12.2026, 25:00',
    '5.12.2026, otwarcie drzwi 19:00', '5.12.2026, godz. 10, 12 i 14', '5.12.2026, 18.00-20.10',
    '5.12.2026, pon.-pt. 10:00-18:00',
  ]) {
    assert.deepEqual(parsePolishDateTime(text, { now }), { start: null, end: null, dateStart: '2026-12-05', dateEnd: null }, text);
  }
});

test('zmiana czasu w datach ze źródła', () => {
  assertDates([
    ['29.03.2026, 02:30', null, null, '2026-03-29', null],
    ['25.10.2026, 02:30', '2026-10-25T02:30:00+02:00', null, '2026-10-25', null],
    ['24.10.2026, 22:00–04:00', '2026-10-24T22:00:00+02:00', '2026-10-25T04:00:00+01:00', '2026-10-24', '2026-10-25'],
  ]);
});

function assertPrices(free, cases) {
  for (const [text, min = null, max = null] of cases) {
    const price = parsePrice(text);
    assert.deepEqual(price, { free, min, max, currency: 'PLN', raw: text || null }, text);
  }
}

test('cena: jednoznacznie za darmo', () => {
  assertPrices(true, [
    'Wstęp wolny', 'WSTĘP WOLNY!', 'wstęp bezpłatny', 'Wstęp: wolny', 'bezpłatne', 'za darmo', 'wstęp darmowy', 'Koszt: bezpłatne',
    'Udział w warsztatach jest bezpłatny', 'Wstęp wolny dla wszystkich', 'Wstęp wolny, obowiązują zapisy',
    'bezpłatne wejściówki', 'Wstęp na wszystkie koncerty jest wolny', '0 zł', 'Wstęp wolny do wyczerpania miejsc',
  ].map((text) => [text, 0, 0]));
});

test('cena: warunki, zaprzeczenia i inne darmowe rzeczy nie oznaczają darmowego wydarzenia', () => {
  assertPrices(null, [
    'Wstęp wolny dla dzieci', 'bezpłatne dla seniorów', 'dzieci do lat 7 wstęp wolny', 'wstęp wolny z Kartą Mieszkańca',
    'Wstęp nie jest bezpłatny', 'to nie jest wydarzenie bezpłatne', 'wstęp wolny w poniedziałki', 'wstęp wolny do godz. 18', 'wstęp wolny w pon. i wt.', 'wstęp wolny dla os. 60+',
    'wstęp wolny od 18 lat', 'wstęp wolny tylko z zaproszeniem', 'wstęp wolny po zakupie biletu', 'Wstęp wolny?',
    'bezpłatny parking', 'wstęp i bezpłatny napój', 'W cenie biletu darmowa kawa', 'wolny spacer', 'częściowo bezpłatne',
    'wstęp wolny, warsztaty płatne', 'wstęp wolny, co łaska', '0 zł dla dzieci', 'wstęp wolny, kaucja 50 zł',
    'bilety w kasie', 'brak informacji', '',
  ].map((text) => [text]));
  assertPrices(null, [['od 0 zł', 0], ['0–20 zł', 0, 20], ['wstęp wolny, warsztaty 20 zł', null, 20], ['Wstęp wolny - warsztaty 20 zł', null, 20]]);
});

test('cena: bezpłatne zapisy nie oznaczają bezpłatnego wydarzenia', () => {
  assertPrices(null, [
    'Bezpłatne zapisy', 'darmowe zapisy', 'Obowiązują bezpłatne zapisy', 'Bezpłatne zapisy online',
  ].map((text) => [text, null, null]));
  assertPrices(false, [['Bezpłatne zapisy; 20 zł', 20, 20]]);
  assertPrices(true, [
    'bezpłatny, zapisy', 'Wstęp wolny, obowiązują zapisy', 'Wstęp bezpłatny, bezpłatne zapisy',
  ].map((text) => [text, 0, 0]));
});

test('cena: kwoty, przedziały i zapis liczb', () => {
  assertPrices(false, [
    ['20 zł', 20, 20], ['20zł', 20, 20], ['20 PLN', 20, 20], ['PLN 20', 20, 20], ['20,- zł', 20, 20], ['20 złotych', 20, 20],
    ['20–40 zł', 20, 40], ['od 20 do 40 zł', 20, 40], ['od 20 zł do 40 zł', 20, 40], ['25/35 zł', 25, 35],
    ['25 zł / 35 zł', 25, 35], ['35/25 zł', 25, 35], ['ulgowy 15 zł, normalny 25 zł', 15, 25],
    ['20,50 zł', 20.5, 20.5], ['20.50 zł', 20.5, 20.5], ['1 200 zł', 1200, 1200], ['1.200,50 zł', 1200.5, 1200.5],
    ['od 20 zł', 20, null], ['min. 20 zł', 20, null], ['ok. 20 zł'], ['20 zł + 5 zł opłata serwisowa'],
    ['dzieci wstęp wolny, dorośli 20 zł', 20, 20], ['Wstęp wolny dla dzieci, bilet 20 zł', 20, 20],
    ['Wstęp płatny'],
  ]);
  assertPrices(null, [['do 40 zł', null, 40]]);
  assert.deepEqual(parsePrice('1&nbsp;200&nbsp;zł'), { free: false, min: 1200, max: 1200, currency: 'PLN', raw: '1 200 zł' });
});

test('cena: pozostałe liczby nie są cenami', () => {
  assertPrices(null, [
    'sala 120, 300 miejsc', 'tel. 501 200 300', '5 grudnia 2026, godz. 18:00', 'wiek 7–12 lat', '20 €', '20',
    'nagroda 500 zł', 'pula nagród 10 000 zł', 'płatny parking',
  ].map((text) => [text]));
  assertPrices(false, [
    ['godz. 18:00, 20 zł', 20, 20], ['5.12 - 20 zł', 20, 20], ['dzieci do lat 3 - 10 zł', 10, 10],
    ['Strefa 1 - 40 zł, strefa 2 - 80 zł', 40, 80], ['bilet 30 zł, nagroda 500 zł', 30, 30],
  ]);
  for (const value of [null, undefined, 20, {}]) {
    assert.deepEqual(parsePrice(value), { free: null, min: null, max: null, currency: 'PLN', raw: null });
  }
});

test('cena z pól źródła: tylko prawdziwe liczby i wartości logiczne, bez sprzeczności', () => {
  const price = (value) => {
    const { free, min, max } = normalize({ price: value }).price;
    return [free, min, max];
  };
  assert.deepEqual(price({ free: true }), [true, 0, 0]);
  assert.deepEqual(price({ min: 10, max: 20, free: false }), [false, 10, 20]);
  assert.deepEqual(price({ min: 0, max: 0 }), [null, 0, 0]);
  assert.deepEqual(price({ free: true, max: 20 }), [null, null, 20]);
  assert.deepEqual(price({ min: 30, max: 20 }), [null, null, null]);
  assert.deepEqual(price({ free: 'true', min: '10', max: Number.NaN }), [null, null, null]);
  assert.deepEqual(price({ min: -5, max: Infinity }), [null, null, null]);
  assert.deepEqual(price(undefined), [null, null, null]);
  assert.equal(normalize({ price: { free: true }, priceText: '20 zł' }).price.free, false);
});

test('kategorie: granice słów, odmiana i kolejność', () => {
  const cases = {
    'Koncert jazzowy': 'muzyka', 'Wieczór z muzyką': 'muzyka', 'Wieczór muzyki dawnej': 'muzyka',
    'Transport publiczny': 'inne', 'Zajęcia sportowe': 'sport_ruch', 'Dzień sportu': 'sport_ruch',
    'Balkon i ogród': 'inne', 'Bal karnawałowy': 'impreza', 'Choroby serca': 'inne', 'Chór miejski': 'muzyka',
    'Warsztaty ceramiczne': 'rekodzielo', 'Warsztaty filmowe': 'warsztaty', 'Film o sporcie': 'film',
    'Spektakl dla dzieci': 'rodzina_dzieci', 'Festiwal filmowy': 'film', 'Festiwal światła': 'impreza',
    'Wykład o filmie': 'wyklad_nauka', 'Spotkanie autorskie': 'spotkania', 'Wernisaż': 'wystawa',
    'Spacer po Oliwie': 'miasto_spacer', 'Teatralna noc': 'teatr', 'Coś innego': 'inne',
  };
  for (const [title, category] of Object.entries(cases)) assert.equal(categorize({ title }), category, title);
  assert.equal(CATEGORIES.length, 13);
  assert.equal(categorize({ category: 'film', title: 'Koncert' }), 'film');
  assert.equal(categorize({ category: 'Koncerty', title: 'Film' }), 'muzyka');
  assert.equal(categorize({ title: 'Wieczór', tags: ['Wystawy'] }), 'wystawa');
  assert.equal(categorize({ title: 'Wieczór', description: 'Zapraszamy na koncert.' }), 'muzyka');
  assert.equal(categorize({ title: 'Wieczór', description: 'Koncert i film.' }), 'inne');
  assert.equal(categorize({}), 'inne');
});

test('kategorie: temat wydarzenia nie wygrywa z jego rodzajem (PLAN 8b)', () => {
  const cases = [
    // „Jarmark” to temat wykładu (NCK 7323), a „impreza” przegrywa z każdą inną kategorią.
    [{ title: 'Jarmarki świąteczne w dawnym Gdańsku | wykład z cyklu „Historia mieści się...”' }, 'wyklad_nauka'],
    [{ title: 'Kiermasz świąteczny i warsztaty' }, 'warsztaty'],
    [{ title: 'Jarmark bożonarodzeniowy' }, 'impreza'],
    // Sam festiwal nie mówi o rodzaju: decyduje opis (NCK 7324), a bez niego `impreza`.
    [{ title: 'Actus Humanus Nativitas 2026', tags: ['Festiwal'], description: 'Dziesięć koncertów w pięć dni.' }, 'muzyka'],
    [{ title: 'Festiwal Zimowy', description: 'Koncerty i spektakle.' }, 'impreza'],
    [{ title: 'Festiwal Zimowy' }, 'impreza'],
    // „Baletowe” zajęcia to nie teatr; opis z gimnastyką i „pedagogiem baletu” jest niejednoznaczny.
    [{ title: 'Baletowe demi-plié w Bibliotece Ratuszowej', description: 'Gimnastyka z pedagog baletu.' }, 'inne'],
    [{ title: 'Baletowe demi-plié', description: 'Gimnastyka dla seniorów.' }, 'sport_ruch'],
    [{ title: 'Balet „Dziadek do orzechów”' }, 'teatr'], [{ title: 'Wieczór baletu' }, 'teatr'],
    // Kluby czytelnicze.
    [{ title: 'Silent Book Club' }, 'spotkania'], [{ title: 'DKK dla dorosłych' }, 'spotkania'],
    [{ title: 'Dyskusyjny Klub Książki' }, 'spotkania'], [{ title: 'Klub czytelniczy dla seniorów' }, 'spotkania'],
    [{ title: 'Bookclub po angielsku' }, 'spotkania'],
  ];
  for (const [activity, category] of cases) assert.equal(categorize(activity), category, activity.title);
});

test('pod dachem: tylko z jednoznacznych wskazówek, a sprzeczne dają null', () => {
  for (const [expected, signals] of [
    [true, { venueName: 'Biblioteka Oliwska' }], [true, { venueType: 'dom kultury' }], [true, { venueName: 'Kino Przykład' }],
    [true, { venueIndoor: true }], [false, { venueIndoor: false }],
    [false, { title: 'Koncert w plenerze' }], [false, { description: 'Spacer z przewodnikiem' }], [false, { title: 'Joga w parku' }],
    [null, { title: 'Spacer literacki', venueName: 'Biblioteka' }], [null, { title: 'Koncert w plenerze', venueIndoor: true }],
    [null, { title: 'Joga w parku, w razie deszczu w klubie' }], [null, { title: 'Impreza nie odbędzie się w plenerze' }],
    [null, { title: 'Wykład online', venueName: 'Biblioteka' }], [null, { venueName: 'Teatr Leśny' }],
    [null, { venueName: 'Kino letnie' }], [null, { venueName: 'Plac przed Muzeum' }], [null, { title: 'Bezpłatny parking' }],
    [null, { title: 'Dzień otwarty w parku naukowo-technologicznym' }], [null, { title: 'Spotkanie obok parku' }],
    [null, { title: 'Koncert' }], [null, {}],
  ]) assert.equal(inferIndoor(signals), expected, JSON.stringify(signals));
});

test('HTML zamienia na zwykły tekst', () => {
  assert.equal(toPlainText('<b>Jazz</b> &amp; Blues&nbsp;&ndash; 5&#322;'), 'Jazz & Blues – 5ł');
  assert.equal(toPlainText('<p>Pierwszy</p><p>Drugi<br>wiersz</p>'), 'Pierwszy Drugi wiersz');
  assert.equal(toPlainText('<p>Pierwszy</p><p>Drugi</p>', { multiline: true }), 'Pierwszy\nDrugi');
  assert.equal(toPlainText('<script>alert(1)</script><style>a{}</style><img src=x onerror=alert(1)>Tekst'), 'Tekst');
  assert.equal(toPlainText('I <3 jazz, cena < 20'), 'I <3 jazz, cena < 20');
  assert.equal(toPlainText(`a${String.fromCharCode(0, 8238, 8203)}b`), 'ab');
  assert.equal(toPlainText('x'.repeat(400)).length, 300);
  for (const value of ['', '  ', '&nbsp;', '<p></p>', null, undefined, 5, {}]) assert.equal(toPlainText(value), null);
});

test('adresy: tylko pełne http(s), bez danych logowania i parametrów śledzących', () => {
  assert.equal(normalizeUrl(' HTTPS://Przyklad.PL/a?id=1&utm_source=x&fbclid=y#sekcja '), 'https://przyklad.pl/a?id=1#sekcja');
  for (const url of [
    'javascript:alert(1)', 'data:text/html,x', '//przyklad.pl/a', '/a', 'https:przyklad.pl', 'https:///a', 'przyklad.pl',
    'https://jan:haslo@przyklad.pl/', 'ftp://przyklad.pl/', `https://przyklad.pl/${'a'.repeat(2100)}`, '', null, 5,
  ]) assert.equal(normalizeUrl(url), null, String(url));
});

test('współrzędne: null i pusty tekst nie stają się zerem', () => {
  assert.deepEqual(parseCoordinates(54.35, 18.65), { lat: 54.35, lon: 18.65 });
  assert.deepEqual(parseCoordinates('54.35', ' 18.65 '), { lat: 54.35, lon: 18.65 });
  for (const [lat, lon] of [
    [null, null], ['', ''], [' ', '18'], [0, 0], ['0', '0'], [91, 18], [54, 181], [54, null], [undefined, 18],
    [Number.NaN, 18], [Infinity, 18], ['54,35', '18,65'], ['5e1', '18'], [[54], [18]], [true, true],
  ]) assert.equal(parseCoordinates(lat, lon), null, JSON.stringify([lat, lon]));
});

test('odrzuca rekordy bez tytułu albo bez adresu konkretnej strony', () => {
  const reason = (record) => rejectionReason(record, context);
  assert.equal(reason(null), 'INVALID_RECORD');
  assert.equal(reason('tekst'), 'INVALID_RECORD');
  assert.equal(reason(raw({ title: '<p>&nbsp;</p>' })), 'NO_TITLE');
  assert.equal(reason(raw({ title: 123 })), 'NO_TITLE');
  for (const url of [undefined, '', '/wydarzenia/1', 'javascript:alert(1)']) {
    assert.equal(reason(raw({ source: { url } })), 'NO_SOURCE_URL', String(url));
  }
  assert.equal(reason(raw({ source: null })), 'NO_SOURCE_URL');
  for (const url of [
    'https://www.przyklad.pl/wydarzenia/', 'http://przyklad.pl/wydarzenia', 'https://przyklad.pl/wydarzenia/index.html',
    'https://przyklad.pl/wydarzenia/?utm_source=x', 'https://przyklad.pl/wydarzenia/#gora', 'https://przyklad.pl/', 'https://przyklad.pl',
  ]) {
    assert.equal(reason(raw({ source: { url } })), 'HOMEPAGE_URL', url);
    assert.equal(normalizeActivity(raw({ source: { url } }), context), null);
  }
  for (const url of [
    'https://przyklad.pl/wydarzenia/1', 'https://przyklad.pl/wydarzenia/?id=1', 'https://przyklad.pl/wydarzenia/#/1',
    'https://inna.przyklad.pl/',
  ]) assert.equal(reason(raw({ source: { url } })), null, url);
});

test('pominięte pola to null, a wynik ma pełny schemat', () => {
  assert.deepEqual(normalize(), {
    id: normalize().id,
    kind: 'event', title: 'Tytuł', description: null, category: 'inne', tags: [],
    start: null, end: null, dateStart: null, dateEnd: null, openingHours: null,
    venueId: null, venueName: null, address: null, district: null, lat: null, lon: null,
    price: { free: null, min: null, max: null, currency: 'PLN', raw: null },
    indoor: null, audience: [],
    access: { stepFree: null, elevator: null, accessibleToilet: null, inductionLoop: null, sourceUrl: null },
    phone: null,
    source: { name: 'Źródło', url: 'https://przyklad.pl/wydarzenia/1', fetchedAt: '2026-12-01T11:00:00+01:00' },
    alsoIn: [],
  });
});

test('id jest stabilne i inne dla każdego terminu, adresu i źródła', () => {
  const id = (fields, ctx = context) => normalizeActivity(raw(fields), ctx).id;
  const start = '2026-12-05T18:00:00+01:00';
  const base = id({ start });
  assert.match(base, /^[a-f0-9]{20}$/);
  assert.equal(id({ start, title: 'Nowy tytuł', description: 'Opis' }), base);
  assert.equal(id({ start: '2026-12-05T17:00:00Z', source: { url: 'https://przyklad.pl/wydarzenia/1?utm_source=x' } }), base);
  assert.equal(id({ start }, { source, now: new Date('2026-12-04T10:00:00Z') }), base);
  const others = [
    id({ start: '2026-12-05T20:00:00+01:00' }), id({ start: '2026-12-06T18:00:00+01:00' }), id({ dateStart: '2026-12-05' }),
    id({ start, source: { url: 'https://przyklad.pl/wydarzenia/2' } }), id({ start }, { source: { ...source, id: 'inne' }, now }),
  ];
  assert.equal(new Set([base, ...others]).size, others.length + 1);
});

test('terminy z pól maszynowych', () => {
  const dates = (fields) => {
    const { start, end, dateStart, dateEnd } = normalize(fields);
    return [start, end, dateStart, dateEnd];
  };
  const start = '2026-12-05T18:00:00+01:00';
  const midnight = '2026-12-05T00:00:00';
  assert.deepEqual(
    dates({ start: '2026-12-05T17:00:00Z', end: '2026-12-05T20:00:00' }),
    [start, '2026-12-05T20:00:00+01:00', '2026-12-05', '2026-12-05'],
  );
  assert.deepEqual(dates({ start, end: '2026-12-05T17:00:00+01:00' }), [start, null, '2026-12-05', null]);
  assert.deepEqual(dates({ start, end: start }), [start, null, '2026-12-05', null]);
  assert.deepEqual(dates({ end: start }), [null, null, null, null]);
  assert.deepEqual(dates({ start: midnight }), [null, null, '2026-12-05', null]);
  assert.deepEqual(dates({ start: midnight, end: '2026-12-06T23:59:59' }), [null, null, '2026-12-05', '2026-12-06']);
  assert.deepEqual(dates({ start: midnight, end: '2026-12-07T00:00:00' }), [null, null, '2026-12-05', null]);
  assert.deepEqual(
    dates({ start: midnight, dateText: '5.12.2026, godz. 00:00' }),
    ['2026-12-05T00:00:00+01:00', null, '2026-12-05', null],
  );
  assert.deepEqual(dates({ start: '2026-12-05' }), [null, null, '2026-12-05', null]);
  assert.deepEqual(dates({ start: 'jutro', dateText: '5 grudnia, 18:00' }), [start, null, '2026-12-05', null]);
  assert.deepEqual(dates({ start, dateText: '6 grudnia, 19:00' }), [start, null, '2026-12-05', null]);
  assert.deepEqual(dates({ dateStart: '2026-12-05', dateEnd: '2026-12-01' }), [null, null, '2026-12-05', null]);
  assert.deepEqual(dates({ dateStart: '2026-02-31', dateEnd: 5 }), [null, null, null, null]);
  assert.deepEqual(dates({ start, dateStart: '2026-12-05', dateEnd: '2026-12-31' }), [start, null, '2026-12-05', '2026-12-31']);
  assert.deepEqual(dates({ kind: 'place', start, dateText: '5.12.2026' }), [null, null, null, null]);
});

test('miejsce z tekstu: adres tylko z rodzajem ulicy i numerem', () => {
  const place = (fields) => {
    const { venueName, address } = normalize(fields);
    return [venueName, address];
  };
  assert.deepEqual(place({ placeText: 'Klub Przykład, ul. Testowa 11, Gdańsk' }), ['Klub Przykład', 'ul. Testowa 11, Gdańsk']);
  assert.deepEqual(place({ placeText: 'Klub Przykład (al. Testowa 5)' }), ['Klub Przykład', 'al. Testowa 5']);
  assert.deepEqual(place({ placeText: 'ul. Testowa 11' }), [null, 'ul. Testowa 11']);
  assert.deepEqual(place({ placeText: 'Targ Przykładowy' }), ['Targ Przykładowy', null]);
  assert.deepEqual(place({ placeText: 'Sala 5, ul. Testowa' }), ['Sala 5, ul. Testowa', null]);
  assert.deepEqual(place({ placeText: 'Inny, ul. Inna 1', venueName: 'Klub', address: 'ul. Testowa 2' }), ['Klub', 'ul. Testowa 2']);
});

test('dostępność wymaga źródła i prawdziwych wartości logicznych', () => {
  const none = { stepFree: null, elevator: null, accessibleToilet: null, inductionLoop: null, sourceUrl: null };
  const sourceUrl = 'https://przyklad.pl/dostepnosc';
  for (const value of [null, undefined, 'tak', { stepFree: true }, { stepFree: true, sourceUrl: 'javascript:x' }]) {
    assert.deepEqual(normalizeAccess(value), none);
  }
  assert.deepEqual(
    normalizeAccess({ stepFree: true, elevator: 'yes', accessibleToilet: 1, inductionLoop: false, sourceUrl }),
    { ...none, stepFree: true, inductionLoop: false, sourceUrl },
  );
});

test('godziny otwarcia: pomija niepoprawne i sortuje', () => {
  assert.deepEqual(
    normalizeOpeningHours([
      { day: 5, open: '20:00', close: '02:00' }, { day: 1, open: '8:00', close: '24:00' }, { day: 1, open: '08:00', close: '24:00' },
      { day: 7, open: '10:00', close: '12:00' }, { day: '1', open: '10:00', close: '12:00' }, { day: 2, open: '10:00', close: '25:00' },
      { day: 2, open: '24:00', close: '12:00' }, { day: 3, open: '10:00', close: '10:00' }, { day: 4, open: '10:00' }, null,
    ]),
    [{ day: 1, open: '08:00', close: '24:00' }, { day: 5, open: '20:00', close: '02:00' }],
  );
  for (const value of [null, undefined, [], {}, 'pon 10-18', [{ day: 9 }]]) assert.equal(normalizeOpeningHours(value), null);
});

test('pozostałe pola: listy, telefon, indoor', () => {
  const activity = normalize({
    tags: [' <b>Jazz</b> ', 'jazz', '', 5, 'Blues'], audience: 'dzieci', phone: 'tel.: +48 58 123 45 67', indoor: 'true',
    lat: '', lon: null, kind: 'inny', title: 'Koncert &amp; film',
  });
  assert.deepEqual(activity.tags, ['jazz', 'Blues']);
  assert.deepEqual(activity.audience, []);
  assert.equal(activity.phone, '+48 58 123 45 67');
  assert.equal(activity.indoor, null);
  assert.equal(activity.lat, null);
  assert.equal(activity.kind, 'event');
  assert.equal(activity.title, 'Koncert & film');
  assert.equal(normalize({ indoor: false, venueName: 'Biblioteka' }).indoor, false);
  for (const phone of ['zadzwoń', '123', '58 123 45 67 wew. 5', 581234567]) assert.equal(normalize({ phone }).phone, null);
});
