import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HttpError } from '../../server/core/errors.js';
import { normalizeActivity } from '../../server/core/normalize.js';
import ikm from '../../server/sources/ikm.js';

const now = new Date('2026-12-01T10:30:00Z');
const fixture = (name) => readFileSync(new URL(`../fixtures/ikm/${name}`, import.meta.url), 'utf8');

const BASE = 'https://ikm.gda.pl/wydarzenie/';
const LIST_URL = 'https://ikm.gda.pl/kalendarium/';
const URLS = {
  borusewicz: `${BASE}gff-x-kino-ikm-bogdan-borusewicz-droga-do-wolnosci-pokaz-i-spotkanie-z-tworcami/`,
  palestine: `${BASE}kino-ikm-klub-filmowy-widzialnych-palestine-86-pokaz-z-dyskusja/`,
  ryjowka: `${BASE}43089/`,
  sciana: `${BASE}kino-ikm-przez-sciane-pokaz-przedpremierowy-i-rozmowa-po-filmie/`,
  mikolajki: `${BASE}mikolajki-w-kinie-ikm/`,
  podsumowanie: `${BASE}podsumowanie-programu-oddolna-kultura-2026-prezentacja-projektow-z-dyskusja/`,
  wyklad: `${BASE}wyklad-otwarty-dr-hab-jacek-friedrich-cykl-spotkan-remodernizacje/`,
  dymiter: `${BASE}elektromagnetyzm-miasta-i-inne-eseje-spotkanie-z-marcinem-dymiterem/`,
  butterfly: `${BASE}bye-bye-butterfly-favola-in-musica-glucha-orkiestra-perkusyjna-hubert-zemler-robert-piotrowicz-widowisko-muzyczno-wizualne/`,
  kolaze: `${BASE}warsztaty-tworzenia-swiatecznych-kolazy/`,
  limon: `${BASE}wielka-mistyfikacja-literackie-swiaty-jerzego-limona-premiera-powiesci-wieloryb-wypisy-zrodlowe/`,
  nabor: `${BASE}nabor-na-wystapienia-podczas-iii-forum-narodowego-obserwatorium-kultury/`,
  czeresnie: `${BASE}czeresnie-wsrod-zwierzat-koncert-premierowy/`,
  forum: `${BASE}iii-forum-narodowego-obserwatorium-kultury/`,
  narracje: `${BASE}narracje18-konsorcjum-centaurow/`,
};
const list = fixture('list.html');
const details = {
  [URLS.mikolajki]: fixture('event-mikolajki-kilka-seansow.html'),
  [URLS.podsumowanie]: fixture('event-pjm-wstep-wolny.html'),
  [URLS.wyklad]: fixture('event-bezplatne-zapisy.html'),
  [URLS.dymiter]: fixture('event-wstep-wolny.html'),
};

const normalize = (raw) => raw.map((item) => normalizeActivity(item, { source: ikm, now }));
const run = (payload) => normalize(ikm.parse(payload, { now }));
const prices = ({ price: { free, min, max } }) => [free, min, max];
const dates = ({ start, end, dateStart, dateEnd }) => [start, end, dateStart, dateEnd];

// Małe strony w układzie źródła, tylko do przypadków brzegowych, których nie ma na fixture.

const row = ({
  date = '8.12 ● WT.', time = '18:00', range, title = 'Koncert', href = `${BASE}koncert/`,
  place = 'Instytut Kultury Miejskiej, Targ Rakowy, Gdańsk, Polska', price = '',
} = {}) => `<div class="col-md-12 calendarium-row"><div class="row calendarium-event">
  <div class="col-md-2 py-3 daterow">${range
    ? `<span class="newdate"><strong>${range}</strong></span>`
    : `<strong>${date}</strong><br>\n${time}`}</div>
  <div class="col-md-6 py-3"><a href="${href}"><span class="calendarium-event-title">${title}</span></a></div>
  <div class="col-md-4 py-3">${place ? `<p>${place}</p>` : ''}\n<br>${price && `<p>${price}</p>`}</div></div></div>`;
const page = (rows, header = 'Grudzień 2026') => (
  `<div class="page-events"><h2 class="month-header">${header}</h2>${rows.join('')}</div>`
);
const detail = ({
  title = 'Koncert', place = 'Instytut Kultury Miejskiej, Targ Rakowy, Gdańsk, Polska',
  time = '8 grudnia 2026, 18:00', content = '',
} = {}) => `<div class="eventcontent"><h1 class="title-news"><a>${title}</a></h1>
  <div class="place"><p>${place}</p></div><div class="time">\n${time}</div>
  <div class="content-section">${content}</div></div>`;

/** Rekordy z jednego wiersza i opcjonalnej strony wydarzenia. */
function single(rowOptions, detailOptions) {
  const pages = detailOptions ? { [`${BASE}koncert/`]: detail(detailOptions) } : {};
  return run({ list: page([row(rowOptions)]), details: pages });
}

test('lista: wszystkie rekordy z dokładnymi terminami, bez naboru', () => {
  const at = (date, time) => [`${date}T${time}:00+01:00`, null, date, null];
  assert.deepEqual(run({ list }).map((item) => [item.source.url, ...dates(item)]), [
    [URLS.borusewicz, ...at('2026-12-01', '18:00')],
    [URLS.palestine, ...at('2026-12-02', '18:00')],
    [URLS.ryjowka, ...at('2026-12-05', '11:00')],
    [URLS.sciana, ...at('2026-12-05', '18:00')],
    [URLS.mikolajki, ...at('2026-12-06', '10:00')],
    [URLS.podsumowanie, ...at('2026-12-08', '18:00')],
    [URLS.wyklad, ...at('2026-12-09', '18:00')],
    [URLS.dymiter, ...at('2026-12-10', '19:00')],
    [URLS.butterfly, ...at('2026-12-12', '19:00')],
    [URLS.kolaze, ...at('2026-12-14', '18:00')],
    [URLS.limon, ...at('2026-12-16', '18:00')],
    [URLS.czeresnie, ...at('2027-01-24', '11:00')],
    [URLS.forum, null, null, '2027-04-22', '2027-04-23'],
    [URLS.narracje, null, null, '2027-10-22', '2027-10-23'],
  ]);
});

test('lista: ceny, także pułapki', () => {
  const byUrl = new Map(run({ list }).map((item) => [item.source.url, item]));
  const expected = {
    borusewicz: [null, null, null], // zaproszenia
    palestine: [false, 15, 22],
    ryjowka: [false, 15, 15], // obok jest „24 listopada”
    sciana: [null, null, null],
    mikolajki: [false, 15, 15],
    podsumowanie: [true, 0, 0], // obok jest informacja o PJM
    wyklad: [null, null, null], // same bezpłatne zapisy
    dymiter: [true, 0, 0],
    butterfly: [false, 25, 59], // „do 11 grudnia” to nie cena
    kolaze: [null, null, null],
    limon: [null, null, null],
    czeresnie: [null, null, null],
  };
  for (const [name, price] of Object.entries(expected)) {
    assert.deepEqual(prices(byUrl.get(URLS[name])), price, name);
  }
  assert.equal(byUrl.get(URLS.podsumowanie).price.raw, 'wstęp wolny');
  assert.equal(byUrl.get(URLS.czeresnie).price.raw, null); // było tylko „Bilety – [kliknij tutaj]”
});

test('lista: miejsca mają jedną nazwę siedziby, a adres tylko taki, jak w źródle', () => {
  const byUrl = new Map(run({ list }).map((item) => [item.source.url, [item.venueName, item.address]]));
  assert.deepEqual(byUrl.get(URLS.palestine), ['Instytut Kultury Miejskiej', 'Targ Rakowy, Gdańsk']);
  assert.deepEqual(byUrl.get(URLS.wyklad), ['Instytut Kultury Miejskiej', 'Targ Rakowy 11']);
  assert.deepEqual(byUrl.get(URLS.czeresnie), ['Instytut Kultury Miejskiej', 'Targ Rakowy 11, Gdańsk']);
  assert.deepEqual(byUrl.get(URLS.forum), [null, null]); // „różne lokalizacje”
  assert.deepEqual(byUrl.get(URLS.narracje), ['Stary Chełm', null]);
});

test('strona wydarzenia: opis, cena i brak pola dla PJM', () => {
  const item = run({ list, details }).find(({ source }) => source.url === URLS.podsumowanie);
  assert.equal(item.title, 'Podsumowanie Programu Oddolna Kultura 2026 – prezentacja projektów z dyskusją');
  assert.deepEqual(dates(item), ['2026-12-08T18:00:00+01:00', null, '2026-12-08', null]);
  assert.deepEqual(prices(item), [true, 0, 0]);
  assert.equal(item.price.raw, 'wstęp wolny');
  assert.deepEqual(item.access, {
    stepFree: null, elevator: null, accessibleToilet: null, inductionLoop: null, sourceUrl: null,
  });
  assert.ok(item.description.startsWith('Co sprawia, że mieszkańcy nawiązują relacje'));
  assert.equal(item.phone, null);
  assert.equal(item.category, 'spotkania');
});

test('wstęp wolny podany tylko na stronie wydarzenia', () => {
  const item = run({ list, details }).find(({ source }) => source.url === URLS.wyklad);
  assert.deepEqual(prices(item), [true, 0, 0]);
  assert.equal(
    item.price.raw,
    'Wstęp wolny | Liczba miejsc ograniczona | Obowiązują bezpłatne zapisy pod linkiem',
  );
  assert.deepEqual(dates(item), ['2026-12-09T18:00:00+01:00', null, '2026-12-09', null]);
  assert.deepEqual([item.venueName, item.address], ['Instytut Kultury Miejskiej', 'Targ Rakowy 11']);
  assert.equal(item.category, 'wyklad_nauka');
});

test('Mikołajki: cztery seanse z „Repertuaru”, każdy z ceną z listy', () => {
  const items = run({ list, details }).filter(({ source }) => source.url === URLS.mikolajki);
  assert.deepEqual(items.map(({ title, start, end }) => [title, start, end]), [
    ['Mikołajki w Kinie IKM: Kicia Kocia pod choinkę', '2026-12-06T10:00:00+01:00', null],
    ['Mikołajki w Kinie IKM: Pikkuli i świąteczny renifer', '2026-12-06T12:00:00+01:00', null],
    ['Mikołajki w Kinie IKM: Święta z Astrid Lindgren', '2026-12-06T14:00:00+01:00', null],
    ['Mikołajki w Kinie IKM: Magiczne święta Kacpra i Emmy', '2026-12-06T16:00:00+01:00', null],
  ]);
  assert.equal(new Set(items.map(({ id }) => id)).size, 4);
  for (const item of items) {
    assert.deepEqual(prices(item), [false, 15, 15]); // na stronie wydarzenia nie ma ceny
    assert.deepEqual(item.audience, ['dzieci', 'rodzice', 'rodziny']);
    assert.equal(item.category, 'film');
  }
});

test('seanse tylko z „Repertuaru” zgodnego z terminem', () => {
  const lines = (heading, first = '18:00') => ({
    content: `<div>${heading}</div><div>${first} – Film A (2020)</div><div>20:00 – Film B | 80 min</div>`,
  });
  assert.deepEqual(single({}, lines('Repertuar:')).map(({ title }) => title), ['Koncert: Film A', 'Koncert: Film B']);
  for (const content of [lines('Program:'), lines('Repertuar:', '17:00'), lines('Repertuar:', '21:00')]) {
    assert.deepEqual(single({}, content).map(({ title, start }) => [title, start]), [
      ['Koncert', '2026-12-08T18:00:00+01:00'],
    ]);
  }
});

test('opisy są krótkie, a w wynikach nie ma kontaktów ani linków', () => {
  for (const { description } of run({ list, details }).filter((item) => item.description)) {
    assert.ok(description.length <= 300, description);
    assert.doesNotMatch(description, /https?:|Bilety:|Termin:/);
  }

  const [item] = single({
    title: 'Koncert, tel. 600 123 456',
    place: 'Klub Próba, Gdańsk, jan.kowalski@example.com',
    price: 'Bilety: 20 zł, zapisy: anna(at)example.com lub +48 600-123-456',
  }, {
    title: 'Koncert',
    place: 'Klub Próba, Gdańsk, jan.kowalski@example.com',
    content: `<p>Wstęp 20 zł, tel. (58) 301 20 16.</p>
      <p>Zapraszamy na długi i bardzo ciekawy koncert w grudniu. Zapisy przyjmuje Jan pod numerem 600123456.
      Pytania prosimy wysyłać na adres jan.kowalski@example.com. Po koncercie będzie rozmowa z zespołem.</p>`,
  });
  assert.doesNotMatch(JSON.stringify(item), /example\.com|kowalski|600|301 20|kontakt/i);
  assert.equal(
    item.description,
    'Zapraszamy na długi i bardzo ciekawy koncert w grudniu. Po koncercie będzie rozmowa z zespołem.',
  );
  assert.deepEqual(prices(item), [false, 20, 20]);
  assert.equal(item.phone, null);
});

test('długi opis jest ucięty na słowie, a skrót nie kończy zdania', () => {
  const words = 'słowo '.repeat(80).trim();
  const [long] = single({}, { content: `<p>${words}.</p>` });
  assert.ok(long.description.length <= 300);
  assert.match(long.description, /słowo…$/);

  const sentence = 'Wykład poprowadzi prof. Anna Nowak, autorka wielu książek o historii miasta.';
  const [short] = single({}, { content: `<p>${sentence} Dalej ${words}.</p>` });
  assert.equal(short.description, sentence);
});

test('rok zakresu: początek w poprzednim miesiącu, przełom roku i niejednoznaczność', () => {
  const read = (range, header) => dates(run({
    list: page([row(), row({ range, title: 'Wystawa', href: `${BASE}wystawa/` })], header)
      .replace('8.12 ● WT.', { 'Grudzień 2026': '8.12 ● WT.', 'Styczeń 2027': '5.01 ● WT.' }[header]),
  }).at(-1)).slice(2);
  assert.deepEqual(read('2.11-21.12', 'Grudzień 2026'), ['2026-11-02', '2026-12-21']);
  assert.deepEqual(read('22-23.12', 'Grudzień 2026'), ['2026-12-22', '2026-12-23']);
  assert.deepEqual(read('10.12–15.01', 'Grudzień 2026'), ['2026-12-10', '2027-01-15']);
  assert.deepEqual(read('10.12-15.01', 'Styczeń 2027'), ['2026-12-10', '2027-01-15']);
  assert.deepEqual(read('20.11-5.02', 'Styczeń 2027'), ['2026-11-20', '2027-02-05']);
  assert.deepEqual(read('20.12-5.12', 'Grudzień 2026'), [null, null]); // dwa możliwe lata
  assert.deepEqual(read('1.03-5.04', 'Grudzień 2026'), [null, null]); // nie obejmuje grudnia
  assert.deepEqual(read('30.02-5.12', 'Grudzień 2026'), [null, null]);
});

test('zła data lub niejasna godzina dają null', () => {
  const read = (options) => dates(run({
    list: page([row(), row({ ...options, title: 'Inny', href: `${BASE}inny/` })]),
  }).at(-1));
  assert.deepEqual(read({ date: '8.12 ● ŚR.' }), [null, null, null, null]); // 8.12.2026 to wtorek
  assert.deepEqual(read({ date: '5.01 ● WT.' }), [null, null, null, null]); // inny miesiąc
  assert.deepEqual(read({ time: '' }), [null, null, '2026-12-08', null]);
  assert.deepEqual(read({ time: '00:00' }), [null, null, '2026-12-08', null]);
  assert.deepEqual(read({ time: '17:00 i 19:00' }), [null, null, '2026-12-08', null]);
  assert.deepEqual(
    read({ time: '18:00-20:00' }),
    ['2026-12-08T18:00:00+01:00', '2026-12-08T20:00:00+01:00', '2026-12-08', '2026-12-08'],
  );
});

test('termin ze strony uzupełnia listę, a sprzeczny daje null', () => {
  const read = (rowOptions, detailOptions) => dates(single(rowOptions, detailOptions)[0]);
  const start = '2026-12-08T18:00:00+01:00';
  assert.deepEqual(read({ time: '' }, {}), [start, null, '2026-12-08', null]);
  assert.deepEqual(
    read({}, { content: '<p>Termin: 8 grudnia, godz. 18.00–20.00</p>' }),
    [start, '2026-12-08T20:00:00+01:00', '2026-12-08', '2026-12-08'],
  );
  assert.deepEqual(read({}, { time: '8 grudnia 2026, 19:00' }), [null, null, '2026-12-08', null]);
  assert.deepEqual(read({}, { time: '9 grudnia 2026, 18:00' }), [null, null, null, null]);
  assert.deepEqual(read({}, { content: '<p>Termin: 8 grudnia, godz. 17.00</p>' }), [null, null, '2026-12-08', null]);
});

test('kilka wierszy z tym samym linkiem to osobne terminy, a powtórzony wiersz jest jeden', () => {
  const rows = [row(), row(), row({ date: '9.12 ● ŚR.' })];
  const items = run({ list: page(rows), details: { [`${BASE}koncert/`]: detail() } });
  assert.deepEqual(items.map(({ start }) => start), ['2026-12-08T18:00:00+01:00', '2026-12-09T18:00:00+01:00']);
});

test('cena: brak po jednej stronie nie usuwa faktu, a sprzeczność daje null', () => {
  const read = (listPrice, pagePrice) => {
    const [item] = single({ price: listPrice }, { content: pagePrice && `<p>${pagePrice}</p>` });
    return [...prices(item), item.price.raw];
  };
  assert.deepEqual(read('Bilety: 15 zł', ''), [false, 15, 15, '15 zł']);
  assert.deepEqual(read('', 'Bilety: 15 zł'), [false, 15, 15, '15 zł']);
  assert.deepEqual(read('Bezpłatne zapisy', ''), [null, null, null, 'Bezpłatne zapisy']);
  assert.deepEqual(read('Bezpłatne zapisy', 'Bilety: 20 zł'), [false, 20, 20, 'Bezpłatne zapisy; 20 zł']);
  assert.deepEqual(read('Bezpłatne zapisy', 'Wstęp wolny'), [true, 0, 0, 'Bezpłatne zapisy; Wstęp wolny']);
  assert.deepEqual(read('od 20 zł', 'Bilety: 20-40 zł'), [false, 20, 40, 'od 20 zł; 20-40 zł']);
  assert.deepEqual(read('Bilety: 15 zł', 'Bilety: 20 zł'), [false, null, null, '15 zł; 20 zł']);
  assert.deepEqual(read('wstęp wolny', 'Bilety: 20 zł'), [null, null, null, 'wstęp wolny; 20 zł']);
  assert.deepEqual(read('wstęp wolny', 'Wstęp wolny dla dzieci'), [null, null, null, 'Wstęp wolny dla dzieci']);
  assert.deepEqual(read('', 'Wstęp wolny<br>dla dzieci do lat 6'), [null, null, null, 'Wstęp wolny; dla dzieci do lat 6']);
  assert.deepEqual(read('', 'Wstęp do filozofii to temat spotkania.'), [null, null, null, null]);
});

test('sprzeczne miejsca dają null, a numer domu uzupełnia adres', () => {
  const read = (place, options) => {
    const [item] = single({ place }, options);
    return [item.venueName, item.address];
  };
  const name = 'Instytut Kultury Miejskiej';
  assert.deepEqual(read(`${name}, Targ Rakowy, Gdańsk, Polska`, { place: 'Targ Rakowy 11, IKM' }), [name, 'Targ Rakowy 11']);
  assert.deepEqual(read('', { place: 'Targ Rakowy 11, IKM' }), [name, 'Targ Rakowy 11']);
  assert.deepEqual(read('Targ Rakowy 11, IKM', { place: 'Klub Próba' }), [null, null]);
  assert.deepEqual(read('Klub Próba, ul. Długa 5', { place: 'Klub Próba, ul. Długa 5' }), ['Klub Próba', 'ul. Długa 5']);
  assert.deepEqual(read('Targ Rakowy 11, IKM', { content: '<p>Miejsce: Pracownia (parter)</p>' })[0], name);
  assert.deepEqual(read('Targ Rakowy 11, IKM', { content: '<p>Miejsce: ul. Długa 5</p>' }), [null, null]);
});

test('pomija nabory, odwołane, online i inne miejscowości, ale nie podobne tytuły', () => {
  const isKept = (options, page = undefined) => single(options, page).length === 1;
  const skipped = [
    { title: 'Nabór na wolontariuszy' },
    { title: 'Open call: wystawa' },
    { title: 'Ankieta dla mieszkańców' },
    { title: 'Zmiana godzin otwarcia' },
    { title: 'WYDARZENIE ODWOŁANE Koncert' },
    { title: '[ODWOŁANE] Koncert' },
    { title: 'Koncert – odwołany' },
    { title: 'Wykład o mieście [online]' },
    { place: 'online' },
    { place: 'Wydarzenie online na platformie Zoom' },
    { place: 'Facebook IKM' },
    { place: 'Muzeum Emigracji, ul. Polska 1, 81-339 Gdynia' },
    { place: 'Teatr, Sopot, Polska' },
    { place: 'Biblioteka w Kwidzynie' },
  ];
  for (const options of skipped) assert.equal(isKept(options), false, JSON.stringify(options));

  const kept = [
    { title: 'Nabożeństwo muzyczne' },
    { title: 'Odwołany lot – spektakl' },
    { title: 'Miłość online – pokaz filmu' },
    { title: 'Gdynia – miasto z morza. Wykład' },
    { title: 'Wernisaż wystawy z naboru' },
    { place: 'Instytut Kultury Miejskiej, Targ Rakowy 11, Gdańsk i online' },
    { place: 'Klub Próba, ul. Gdyńska 5, Gdańsk' },
    { place: 'Hotel Sopot, 80-001 Gdańsk' },
  ];
  for (const options of kept) assert.equal(isKept(options), true, JSON.stringify(options));

  assert.equal(isKept({}, { title: 'Koncert [ODWOŁANY]' }), false);
  assert.equal(isKept({}, { content: '<p>Uwaga! Koncert został odwołany.</p>' }), false);
  assert.equal(isKept({}, { content: '<p>Miejsce: Teatr, Gdynia</p>' }), false);
  assert.equal(isKept({}, { content: '<p>Bohater filmu wraca, gdy jego ślub jest odwołany.</p>' }), true);
});

test('dostępność i grupa odbiorców tylko z wyraźnych informacji', () => {
  const read = (content) => single({}, { content: `<p>${content}</p>` })[0];
  const loop = read('Udogodnienia: pętla indukcyjna, tłumaczenie PJM').access;
  assert.deepEqual([loop.inductionLoop, loop.stepFree, loop.sourceUrl], [true, null, `${BASE}koncert/`]);
  assert.equal(read('Udogodnienia: brak pętli indukcyjnej').access.inductionLoop, null);
  assert.equal(read('Film opowiada o pętli indukcyjnej.').access.inductionLoop, null);
  assert.deepEqual(read('Kategoria wiekowa: 6+').audience, ['6+']);
  assert.deepEqual(read('Autorka pisze książki dla dzieci.').audience, []);
});

/** Zastępczy `http`: zapisuje wywołania i zwraca podane strony albo błąd. */
function fakeHttp(pages) {
  const calls = [];
  return {
    calls,
    async getText(url, options) {
      calls.push({ url, ttlMs: options?.ttlMs, cacheIf: options?.cacheIf });
      const result = pages[url];
      if (result instanceof Error) throw result;
      if (result === undefined) throw new HttpError('HTTP_STATUS', 'Kod 404', { upstreamStatus: 404 });
      return result;
    },
  };
}

test('fetch pobiera listę i po jednej stronie na wydarzenie z najbliższych 14 dni', async () => {
  const http = fakeHttp({ [LIST_URL]: list, ...details });
  const items = normalize(await ikm.fetch({ http, now }));
  assert.deepEqual(http.calls.map(({ url }) => url), [
    LIST_URL, URLS.borusewicz, URLS.palestine, URLS.ryjowka, URLS.sciana, URLS.mikolajki,
    URLS.podsumowanie, URLS.wyklad, URLS.dymiter, URLS.butterfly, URLS.kolaze,
  ]);
  assert.ok(http.calls.slice(1).every(({ ttlMs }) => ttlMs === 12 * 3600 * 1000));
  // 14 wierszy z listy + 3 dodatkowe seanse; strony bez fixture zwróciły 404.
  assert.equal(items.length, 17);
  const butterfly = items.find(({ source }) => source.url === URLS.butterfly);
  assert.deepEqual([...prices(butterfly), butterfly.description], [false, 25, 59, null]);
});

test('fetch: granice 14 dni, trwający zakres, powtórzone i obce linki', async () => {
  const rows = [
    row({ date: '30.11 ● PON.', href: `${BASE}inny-miesiac/` }),
    row({ date: '1.12 ● WT.', href: `${BASE}dzis/` }),
    row({ date: '15.12 ● WT.', href: 'http://ikm.gda.pl/wydarzenie/granica?utm_source=x#opis' }),
    row({ date: '15.12 ● WT.', time: '20:00', href: '/wydarzenie/granica/' }),
    row({ date: '16.12 ● ŚR.', href: `${BASE}pozniej/` }),
    row({ range: '2.11-21.12', href: `${BASE}trwa/` }),
    row({ range: '2.11-21.12', title: 'Nabór na wystąpienia', href: `${BASE}nabor/` }),
    row({ href: 'https://example.com/wydarzenie/obce/' }),
    row({ href: 'https://ikm.gda.pl/projekt/inny/' }),
  ];
  const http = fakeHttp({ [LIST_URL]: page(rows) });
  const items = normalize(await ikm.fetch({ http, now }));
  assert.deepEqual(http.calls.map(({ url }) => url), [
    LIST_URL, `${BASE}dzis/`, `${BASE}granica/`, `${BASE}trwa/`,
  ]);
  assert.deepEqual(items.map(({ source }) => source.url.replace(BASE, '')), [
    'inny-miesiac/', 'dzis/', 'granica/', 'granica/', 'pozniej/', 'trwa/',
  ]);
});

test('fetch: błąd strony zostawia fakty z listy, a odmowa kończy pobieranie stron', async () => {
  const failure = (status) => new HttpError('HTTP_STATUS', `Kod ${status}`, { upstreamStatus: status });
  for (const [error, calls] of [
    [failure(404), 11], [failure(500), 11], [new HttpError('TIMEOUT', 'Limit czasu'), 11],
    [failure(401), 2], [failure(403), 2], [failure(429), 2], [new HttpError('HOST_PAUSED', 'Przerwa'), 2],
  ]) {
    const http = fakeHttp({ [LIST_URL]: list, ...details, [URLS.borusewicz]: error });
    const items = normalize(await ikm.fetch({ http, now }));
    assert.equal(http.calls.length, calls, error.message);
    const item = items.find(({ source }) => source.url === URLS.borusewicz);
    assert.deepEqual([item.start, item.description], ['2026-12-01T18:00:00+01:00', null]);
    assert.equal(new Set(items.map(({ source }) => source.url)).size, 14);
  }
  const aborted = fakeHttp({
    [LIST_URL]: list,
    [URLS.borusewicz]: Object.assign(new Error('Limit źródła'), { code: 'SOURCE_TIMEOUT' }),
  });
  await assert.rejects(ikm.fetch({ http: aborted, now }), { code: 'SOURCE_TIMEOUT' });
});

test('błąd listy i zmieniony układ kończą się błędem', async () => {
  await assert.rejects(ikm.fetch({ http: fakeHttp({}), now }), { code: 'HTTP_STATUS' });
  const changed = {
    'pusta strona': '',
    'bez wierszy': page([]),
    'bez nagłówków miesięcy': list.replaceAll('month-header', 'inny'),
    'zmieniony nagłówek miesiąca': list.replace('Grudzień 2026', '12/2026'),
    'bez tytułów': list.replaceAll('calendarium-event-title', 'inny'),
    'bez komórek dat': list.replaceAll('daterow', 'inny'),
    'nieznany zapis dat': list.replaceAll('<strong>', '<strong>dnia '),
    'bez kolumny miejsca': list.replaceAll('col-md-4', 'inny'),
    'inne linki': list.replaceAll('/wydarzenie/', '/event/'),
  };
  for (const [name, html] of Object.entries(changed)) {
    await assert.rejects(
      ikm.fetch({ http: fakeHttp({ [LIST_URL]: html }), now }), { code: 'INVALID_RESULT' }, name,
    );
  }
});

test('nieznany układ jednej strony zostawia fakty z listy, a wszystkich stron to błąd', () => {
  const unknown = '<main><h1>Nowy układ</h1></main>';
  const items = run({ list, details: { ...details, [URLS.dymiter]: unknown } });
  const item = items.find(({ source }) => source.url === URLS.dymiter);
  assert.deepEqual([...prices(item), item.description], [true, 0, 0, null]);
  assert.throws(
    () => run({ list, details: { [URLS.dymiter]: unknown, [URLS.wyklad]: unknown } }),
    { code: 'INVALID_RESULT' },
  );
  // Przekierowanie na stronę innego wydarzenia.
  const other = run({ list, details: { [URLS.dymiter]: details[URLS.podsumowanie] } })
    .find(({ source }) => source.url === URLS.dymiter);
  assert.equal(other.description, null);
});

test('fetch: do cache trafia tylko strona, którą umiemy odczytać (PLAN 8b)', async () => {
  const http = fakeHttp({ [LIST_URL]: list, ...details });
  await ikm.fetch({ http, now });
  const { url, cacheIf } = http.calls.find((call) => details[call.url]);
  assert.equal(cacheIf({ url, text: details[url] }), true);
  assert.equal(cacheIf({ url, text: '<!doctype html><html><body><p>Wystąpił krytyczny błąd.</p></body></html>' }), false);
});
