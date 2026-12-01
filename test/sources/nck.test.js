import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { load } from 'cheerio';
import { HttpError, RobotsDisallowedError } from '../../server/core/errors.js';
import { normalizeActivity } from '../../server/core/normalize.js';
import nck from '../../server/sources/nck.js';

const now = new Date('2026-12-01T12:00:00+01:00');
const ORIGIN = 'https://www.nck.org.pl';
const LIST_URL = `${ORIGIN}/pl/kalendarium`;
const fixture = (name) => readFileSync(new URL(`../fixtures/nck/${name}`, import.meta.url), 'utf8');
const FULL_LIST = fixture('list.html');
const FILES = {
  7303: 'event-7303-zapisy-mailem.html',
  7324: 'event-7324-wielodniowe.html',
  7325: 'event-7325-poza-gdanskiem.html',
  7328: 'event-7328-petla-indukcyjna.html',
};
const URLS = Object.fromEntries(load(FULL_LIST)('h2 a').toArray().map(({ attribs: { href } }) => (
  [href.split('/')[3], ORIGIN + href]
)));

/** Prawdziwa lista ograniczona do wybranych numerów wydarzeń. */
function listWith(...numbers) {
  const $ = load(FULL_LIST);
  $('.c-events-list-view > li').each((_, row) => {
    if (!numbers.includes(Number($(row).find('h2 a').attr('href').split('/')[3]))) $(row).remove();
  });
  return $.html();
}

const normalize = (records) => records.map((raw) => normalizeActivity(raw, { source: nck, now }));
const parse = (payload) => normalize(nck.parse(payload, { now }));

function parseFixture(number, change = (html) => html) {
  return parse({
    lists: [listWith(number)],
    details: { [URLS[number]]: change(fixture(FILES[number])) },
  });
}

// Poniższy HTML jest wymyślony. Dotyczy tylko przypadków, których nie ma w fixtures.
const fakeUrl = (id) => `${ORIGIN}/pl/wydarzenie/${id}/test`;

function row({ id = 1, href = `/pl/wydarzenie/${id}/test`, title = 'Testowe', date = '10/12/2026', place = '' } = {}) {
  return `<li><span class="c-event--teaser__date"> ${date} </span>
    <div class="c-event--teaser__place">${place}</div><h2><a href="${href}">${title}</a></h2></li>`;
}

const makeList = (...rows) => `<ul class="c-events-list-view">${rows.map(row).join('')}</ul>`;
const listUrl = (page) => (page === 1 ? LIST_URL : `${LIST_URL}?page=${page - 1}`);

/** Nawigacja jak w źródle: numery stron od 1, a `?page=` od 0. */
function makePager(active, last) {
  const pages = Array.from({ length: Math.min(last, 3) }, (_, index) => index + 1);
  const next = active < last ? `<li class="page-item"><a href="?page=${active}" rel="next">›</a></li>` : '';
  return `<ul class="pagination js-pager__items">${pages.map((page) => (page === active
    ? `<li class="page-item active"><span class="page-link">${page}</span></li>`
    : `<li class="page-item"><a href="?page=${page - 1}">${page}</a></li>`)).join('')}${next}</ul>`;
}

function makePage({ title = 'Testowe', date = '10.12.2026', tags = [], body = '<p><strong>Termin:</strong> 10.12.2026</p>', canonical = '' } = {}) {
  return `${canonical && `<link rel="canonical" href="${canonical}">`}
    <article class="node--type-events-news node--view-mode-full">
    <span class="c-event--full__date--day">${date}</span><h1>${title}</h1>
    <div class="c-event--full__tags"><ul>${tags.map((tag) => `<li>${tag}</li>`).join('')}</ul></div>
    <div class="c-event--full__desc">${body}</div></article>`;
}

const field = (label, value) => `<p><strong>${label}: </strong>${value}</p>`;

/** Jedno wydarzenie: pola strony w `page`, pola listy w `item`. */
const parseOne = (page, item = {}) => parse({
  lists: [makeList(item)],
  details: { [fakeUrl(1)]: makePage(page) },
});
const parseTerm = (date, term, page = {}) => parseOne({ date, body: field('Termin', term), ...page })
  .map(({ start, end, dateStart, dateEnd }) => [start, end, dateStart, dateEnd]);
const at = (date, time) => `${date}T${time}:00+01:00`;

function makeHttp(pages) {
  const calls = [];
  const get = async (url, options) => {
    calls.push({ url, options });
    const page = pages[url];
    if (page instanceof Error) throw page;
    if (page === undefined) throw httpStatus(404);
    return typeof page === 'string' ? { url, text: page } : page;
  };
  return { calls, urls: () => calls.map(({ url }) => url), http: { get } };
}

const httpStatus = (status) => new HttpError('HTTP_STATUS', `Kod ${status}`, { upstreamStatus: status });
const invalidResult = { code: 'INVALID_RESULT' };

test('7303: godziny z „Termin:” (nie z iCal), odbiorcy i cena bez adresu e-mail', () => {
  // W miejscu usuniętego z fixture adresu wstawiamy zmyślony, żeby sprawdzić filtr.
  const records = parseFixture(7303, (html) => (
    html.replaceAll('[usunięto adres e-mail]', 'imie.nazwisko@example.org')
  ));
  assert.equal(records.length, 1);
  const [activity] = records;
  assert.equal(activity.title, 'Kultura tworzona wspólnie. Spotkanie o potrzebach osób z niepełnosprawnościami');
  assert.equal(activity.start, at('2026-12-03', '12:00'));
  assert.equal(activity.end, at('2026-12-03', '15:00'));
  assert.equal(activity.source.url, URLS[7303]);
  assert.equal(activity.venueName, 'NCK – Ratusz Staromiejski');
  assert.equal(activity.address, null);
  assert.deepEqual(activity.price, {
    free: true, min: 0, max: 0, currency: 'PLN', raw: 'Wstęp: wolny, obowiązują zapisy',
  });
  assert.deepEqual(activity.audience, [
    'dorosłe osoby z niepełnosprawnościami',
    'samorzeczniczki i samorzecznicy',
    'osoby wspierające oraz osoby pracujące w fundacjach i placówkach opiekuńczych',
  ]);
  assert.equal(activity.phone, null);
  assert.equal(activity.access.inductionLoop, null);
  assert.equal(activity.access.sourceUrl, null);
  assert.ok(activity.description.length <= 300);
  assert.match(activity.description, /^Jakie wydarzenia .*potrzeby\?$/);
  assert.doesNotMatch(JSON.stringify(activity), /@|326 10 10/);
});

test('7324: niejednoznaczne godziny festiwalu dają sam zakres dat', () => {
  const [activity, ...rest] = parseFixture(7324);
  assert.deepEqual(rest, []);
  assert.equal(activity.start, null);
  assert.equal(activity.end, null);
  assert.equal(activity.dateStart, '2026-12-09');
  assert.equal(activity.dateEnd, '2026-12-13');
  assert.equal(activity.venueName, 'NCK – Ratusz Staromiejski i NCK – Centrum św. Jana');
  assert.deepEqual(activity.price, {
    free: null, min: null, max: null, currency: 'PLN', raw: 'Wstęp: bilety www.actushumanus.com',
  });
  // „parter” nie oznacza braku stopni.
  assert.deepEqual(activity.access, {
    stepFree: null, elevator: null, accessibleToilet: null, inductionLoop: true, sourceUrl: URLS[7324],
  });
  assert.match(activity.description, /Centrum św\. Jana\.$/);
});

test('7328: godzina bez końca, pętla indukcyjna i opis bez podpisu zdjęcia', () => {
  const [activity] = parseFixture(7328);
  assert.equal(activity.start, at('2026-12-06', '19:00'));
  assert.equal(activity.end, null);
  assert.equal(activity.dateEnd, null);
  assert.equal(activity.category, 'muzyka');
  assert.deepEqual(activity.tags, ['Bałtyk']);
  assert.deepEqual(activity.price, { free: true, min: 0, max: 0, currency: 'PLN', raw: 'Wstęp: wolny' });
  assert.deepEqual(activity.access, {
    stepFree: null, elevator: null, accessibleToilet: null, inductionLoop: true, sourceUrl: URLS[7328],
  });
  assert.match(activity.description, /^bešeda to koncert/);
});

test('7325: Ustka jest pomijana, a rok wystawy pochodzi ze strony, nie z listy', () => {
  assert.deepEqual(parseFixture(7325), []);

  // Te same daty i błędny zakres na liście („04.12-24.01/2026”), ale miejsce w Gdańsku.
  const inGdansk = (html) => html.replaceAll('Bałtycka Galeria Sztuki Współczesnej w Ustce', 'NCK - Ratusz Staromiejski');
  const check = (time) => normalize(nck.parse({
    lists: [inGdansk(listWith(7325))],
    details: { [URLS[7325]]: inGdansk(fixture(FILES[7325])) },
  }, { now: time }));

  const [activity] = check(now);
  assert.equal(activity.start, null);
  assert.equal(activity.dateStart, '2026-12-04');
  assert.equal(activity.dateEnd, '2027-01-24');
  assert.equal(activity.category, 'wystawa');
  assert.equal(activity.openingHours, null);
  assert.equal(activity.price.free, null, 'sam tag „wydarzenia bezpłatne” nie ustala ceny');
  // W styczniu zakres z listy wygląda na miniony, ale wystawa nadal trwa.
  assert.equal(check(new Date('2027-01-10T12:00:00+01:00')).length, 1);
  assert.deepEqual(check(new Date('2027-01-25T12:00:00+01:00')), []);
});

test('7297: trwająca wystawa ma daty ze strony, bez godziny wernisażu i godzin tygodniowych', () => {
  const url = `${ORIGIN}/pl/wydarzenie/7297/auty-biografia-rysunki-kasi-mazur-wystawa`;
  const check = (time) => normalize(nck.parse({
    lists: [makeList({ href: url, date: '19.11-24.01/2026', place: 'NCK - Ratusz Staromiejski' })],
    details: { [url]: fixture('event-7297-wystawa-wernisaz.html') },
  }, { now: time }));

  const [activity, ...rest] = check(now);
  assert.deepEqual(rest, []);
  assert.equal(activity.title, 'AUTY-BIOGRAFIA. Rysunki Kasi Mazur | Wystawa');
  assert.equal(activity.source.url, url);
  assert.equal(activity.start, null);
  assert.equal(activity.end, null);
  assert.equal(activity.dateStart, '2026-11-19');
  assert.equal(activity.dateEnd, '2027-01-24');
  assert.equal(activity.openingHours, null);
  assert.equal(activity.category, 'wystawa');
  assert.equal(activity.venueName, 'NCK – Ratusz Staromiejski');
  assert.equal(activity.address, null);
  assert.deepEqual(activity.price, { free: true, min: 0, max: 0, currency: 'PLN', raw: 'Wstęp: wolny' });
  assert.deepEqual(activity.access, {
    stepFree: null, elevator: null, accessibleToilet: null, inductionLoop: null, sourceUrl: null,
  });
  assert.equal(activity.phone, null);
  assert.doesNotMatch(JSON.stringify(activity), /@|326 10 10/);
  assert.equal(check(new Date('2027-01-24T12:00:00+01:00')).length, 1, 'ostatni dzień');
  assert.deepEqual(check(new Date('2027-01-25T12:00:00+01:00')), []);
});

test('koniec przed początkiem w nagłówku: daty tylko z pełnego, zgodnego „Termin:”', () => {
  const header = '19.11.2026 - 24.01.2026';
  assert.deepEqual(parseTerm(header, '19.11.2026 – 24.01.2027'), [[null, null, '2026-11-19', '2027-01-24']]);
  for (const term of ['20.11.2026 – 24.01.2027', '19.11 – 24.01', 'do odwołania']) {
    assert.deepEqual(parseTerm(header, term), [], term);
  }
});

test('godzina jest używana tylko wtedy, gdy zgadza się z datą z nagłówka', () => {
  const day = '2026-12-10';
  const cases = [
    ['10.12.2026', '10 grudnia 2026, godz. 18:00', [[at(day, '18:00'), null, day, null]]],
    ['10.12.2026 - 10.12.2026', '10.12.2026, godz. 18:00-20:00', [[at(day, '18:00'), at(day, '20:00'), day, day]]],
    ['10.12.2026', 'czwartek, 10.12.2026, godz. 18:00', [[at(day, '18:00'), null, day, null]]],
    ['10.12.2026', 'wkrótce', [[null, null, day, null]]],
    ['10.12.2026', '10.12.2026, godz. 17:00 i 19:00', [[null, null, day, null]]],
    ['10.12.2026', '10.12.2026 – 12.12.2026', [[null, null, day, '2026-12-12']]],
    ['10.12.2026', '11.12.2026, godz. 18:00', []],
    ['12.12.2026 - 10.12.2026', '10.12.2026, godz. 18:00', []],
    ['10.12.2026 - 11.12.2026', '10.12.2026, godz. 20:00-2:00', [[at(day, '20:00'), at('2026-12-11', '02:00'), day, '2026-12-11']]],
  ];
  for (const [header, term, expected] of cases) assert.deepEqual(parseTerm(header, term), expected, term);
});

test('godzina wernisażu nie jest godziną wystawy', () => {
  const header = '10.12.2026 - 24.01.2027';
  const range = [[null, null, '2026-12-10', '2027-01-24']];
  assert.deepEqual(parseTerm(header, '10.12.2026, godz. 18:00 (wernisaż)'), range);
  assert.deepEqual(parseTerm(header, '10.12.2026, godz. 18:00'), range);
  assert.deepEqual(parseTerm(header, '10.12.2026, godz. 18:00 – 24.01.2027, godz. 16:00'), range);
  assert.deepEqual(parseTerm('10.12.2026', '10.12.2026, godz. 18:00 (wernisaż)'), [[null, null, '2026-12-10', null]]);
  assert.deepEqual(
    parseTerm('10.12.2026', '10.12.2026, godz. 18:00 (wernisaż)', { title: 'Wernisaż wystawy' }),
    [[at('2026-12-10', '18:00'), null, '2026-12-10', null]],
  );
});

test('każdy jawnie podany termin to osobny rekord, a minione pomijamy', () => {
  const expected = [
    [at('2026-12-05', '18:00'), null, '2026-12-05', null],
    [at('2026-12-06', '19:00'), at('2026-12-06', '20:00'), '2026-12-06', '2026-12-06'],
  ];
  const terms = [
    '28.11.2026, godz. 18:00; 5.12.2026, godz. 18:00; 6.12.2026, godz. 19:00-20:00',
    '28.11.2026, godz. 18:00<br>5.12.2026, godz. 18:00<br>6.12.2026, godz. 19:00-20:00',
    '28 listopada 2026, godz. 18:00, 5 grudnia 2026, godz. 18:00 oraz 6 grudnia 2026, godz. 19:00-20:00',
  ];
  for (const term of terms) {
    assert.deepEqual(parseTerm('28.11.2026 - 06.12.2026', term), expected, term);
  }
  // Termin spoza nagłówka jest sprzeczny, więc zostaje tylko zakres z nagłówka.
  assert.deepEqual(
    parseTerm('05.12.2026 - 06.12.2026', '5.12.2026, godz. 18:00; 9.12.2026, godz. 18:00'),
    [[null, null, '2026-12-05', '2026-12-06']],
  );
  const records = parseOne({
    date: '05.12.2026 - 06.12.2026',
    body: field('Termin', '5.12.2026, godz. 18:00; 6.12.2026, godz. 18:00'),
  });
  assert.equal(new Set(records.map(({ id }) => id)).size, 2);
});

test('cena: kwoty, zapisy i sprzeczne tagi', () => {
  const price = (admission, tags = []) => {
    const { free, min, max, raw } = parseOne({ tags, body: field('Wstęp', admission) })[0].price;
    return [free, min, max, raw];
  };
  assert.deepEqual(price('bilety 80/100 zł do nabycia online', ['wydarzenia płatne']), [false, 80, 100, 'Wstęp: bilety 80/100 zł do nabycia online']);
  assert.deepEqual(price('wolny. Obowiązują <a href="#">zapisy</a>'), [true, 0, 0, 'Wstęp: wolny. Obowiązują zapisy']);
  assert.deepEqual(price('zapisy online', ['wydarzenia bezpłatne']), [null, null, null, 'Wstęp: zapisy online']);
  assert.deepEqual(price('wolny', ['wydarzenia płatne']), [null, null, null, 'Wstęp: wolny']);
  assert.deepEqual(price('bilety 20 zł', ['wydarzenia bezpłatne']), [null, null, null, 'Wstęp: bilety 20 zł']);
  assert.equal(parseOne({ body: '<p><strong>Parking:</strong> wolny</p>' })[0].price.raw, null);
});

test('kategoria z tagów źródła, a bez jednoznacznego tagu z reguł wspólnych', () => {
  const category = (tags, title) => parseOne({ tags, title })[0].category;
  assert.equal(category(['wydarzenia płatne', 'Koncerty']), 'muzyka');
  assert.equal(category(['Spotkania', 'Wykład']), 'wyklad_nauka');
  assert.equal(category(['Literatura', 'Spotkania']), 'spotkania');
  assert.equal(category(['Warsztaty', 'Wykład'], 'Pokaz filmowy'), 'film');
  assert.equal(category(['Dziedzictwo kulturowe', 'Pomorze']), 'inne');

  const tags = ['wydarzenia bezpłatne', 'wydarzenie dostępne', 'Wydarzenie zewnętrzne', 'Literatura'];
  assert.deepEqual(parseOne({ tags })[0].tags, ['Literatura']);
});

test('miejsce: jeden zapis, sala zostaje w nazwie, a adres tylko z ulicy', () => {
  const place = (detail, list = '') => {
    const body = detail ? field('Miejsce wydarzenia', detail) : '';
    const [{ venueName, address }] = parseOne({ body }, { place: list });
    return [venueName, address];
  };
  assert.deepEqual(place('', 'NCK - Ratusz Satromiejski'), ['NCK – Ratusz Staromiejski', null]);
  assert.deepEqual(place('<a href="#">NCK – Ratusz Staromiejski</a>, Sala Mieszczańska', 'NCK - Ratusz Staromiejski'), ['NCK – Ratusz Staromiejski, Sala Mieszczańska', null]);
  assert.deepEqual(place('Klub Test, ul. Długa 5'), ['Klub Test', 'ul. Długa 5']);
  assert.deepEqual(place('NCK – Centrum św. Jana', 'NCK - Ratusz Staromiejski'), [null, null], 'sprzeczne miejsca');
  assert.deepEqual(place(''), [null, null]);
});

test('o miejscowości decyduje pole miejsca, a nie opis', () => {
  const kept = (place) => parseOne({ body: field('Miejsce wydarzenia', place) }).length === 1;
  const outside = [
    'Galeria w Ustce', 'Kasynie Kultury w Kwidzynie, ul. Piłsudskiego 6a', 'Teatr, Gdynia',
    'Dom Kultury, 89-600 Chojnice', 'Dom Kultury, 12-345 Nieznana', 'Biblioteka w Starogardzie Gdańskim',
  ];
  const inside = [
    'Kino IKM w Gdańsku (Targ Rakowy 11)', 'Klub, ul. Obrońców Helu 5', 'Klub, ul. Sopocka 1',
    'Klub, 80-001 Gdańsk', 'instytucje w Gdyni, Sopocie i Gdańsku', 'NCK – Ratusz Staromiejski', 'Dom we Wrzeszczu',
  ];
  for (const place of outside) {
    assert.equal(kept(place), false, place);
    assert.deepEqual(parseOne({}, { place }), [], `lista: ${place}`);
  }
  for (const place of inside) assert.equal(kept(place), true, place);
  assert.equal(parseOne({ body: '<p>Artystka występowała w Gdyni i w Warszawie, a teraz zagra u nas.</p>' }).length, 1);
  assert.deepEqual(parse({ lists: [listWith(7330)], details: {} }), [], 'prawdziwe wydarzenie w Kwidzynie');
});

test('odwołane, online i niebędące wydarzeniami są pomijane, ale podobne tytuły zostają', () => {
  const excluded = [
    'ODWOŁANE: Koncert', '[Odwołany] Wykład', 'Koncert – odwołany', 'WYDARZENIE ODWOŁANE | Wykład',
    'Koncert (przełożony)', 'Nabór do chóru', 'Ankieta dla widzów', 'Zmiana godzin otwarcia', 'Webinar o sztuce',
  ];
  const included = ['Odwołany bal', 'Finał konkursu', 'Koncert chóru po naborze', 'Nie przełożone słowa', 'Ankietowani. Spektakl'];
  for (const title of excluded) assert.deepEqual(parseOne({ title }), [], title);
  for (const title of included) assert.equal(parseOne({ title }).length, 1, title);

  const online = (place, title) => parseOne({ title, body: field('Miejsce wydarzenia', place) }).length;
  assert.equal(online('online'), 0);
  assert.equal(online('Zoom'), 0);
  assert.equal(online('NCK – Ratusz Staromiejski i online'), 1);
  assert.equal(online('NCK – Ratusz Staromiejski', 'Spotkanie (także online)'), 1);
  assert.deepEqual(parseTerm('10.12.2026', 'odwołane'), []);
});

test('pętla indukcyjna tylko jako osobne, jednoznaczne udogodnienie', () => {
  const loop = (value) => parseOne({ body: field('Udogodnienia', value) })[0].access;
  assert.equal(loop('tłumaczenie PJM, pętla indukcyjna &nbsp;<br><br>Opis').inductionLoop, true);
  for (const value of ['parter', 'tłumaczenie PJM', 'brak pętli indukcyjnej', 'pętla indukcyjna nie działa']) {
    assert.deepEqual(loop(value), {
      stepFree: null, elevator: null, accessibleToilet: null, inductionLoop: null, sourceUrl: null,
    }, value);
  }
  const inText = '<p>W innej sali działa pętla indukcyjna.</p>';
  assert.equal(parseOne({ body: inText })[0].access.inductionLoop, null);
});

test('pola czytamy też z jednego akapitu, z następnego wiersza i mimo formatowania kodu', () => {
  const [activity] = parseOne({
    body: `<p><strong>Termin:</strong><br>10.12.2026,
      godz. 18:00 <strong>Miejsce wydarzenia:</strong> NCK -
      Ratusz Staromiejski<br><strong>Dla kogo?:</strong> 18+</p>`,
  });
  assert.equal(activity.start, at('2026-12-10', '18:00'));
  assert.equal(activity.venueName, 'NCK – Ratusz Staromiejski');
  assert.deepEqual(activity.audience, ['18+']);
});

test('prywatne kontakty nie trafiają do żadnego pola', () => {
  const [activity] = parseOne({
    title: 'Spotkanie, tel. 600 700 800',
    body: [
      field('Termin', '10.12.2026, godz. 18:00'),
      field('Miejsce wydarzenia', 'Klub Test, tel. +48 600-700-800'),
      field('Wstęp', 'wolny, zapisy: jan.test@example.org lub 600700800'),
      field('Dla kogo', 'dorośli, kontakt: jan.test(at)example.org'),
      '<p>Zapraszamy na spotkanie o historii miasta i jego mieszkańców. Zapisy: jan.test@example.org.</p>',
      '<p>Pytania pod numerem 600 700 800. Prowadzącą znajdziesz jako @konto_testowe. Do zobaczenia!</p>',
    ].join(''),
  });
  assert.doesNotMatch(JSON.stringify({ ...activity, id: '' }), /@|\(at\)|example|600|konto_testowe/);
  assert.equal(activity.title, 'Spotkanie');
  assert.equal(activity.venueName, 'Klub Test');
  assert.deepEqual(activity.audience, ['dorośli']);
  assert.equal(activity.description, 'Zapraszamy na spotkanie o historii miasta i jego mieszkańców. Do zobaczenia!');
  assert.equal(activity.phone, null);
});

test('długi opis jest ucinany na końcu zdania albo słowa', () => {
  const description = (text) => parseOne({ body: `<p>${text}</p>` })[0].description;
  const sentence = `${'słowo '.repeat(24)}koniec.`;
  const text = `S${sentence.slice(1)}`;
  assert.equal(description(`${text} ${text}`), text);

  const long = description(`${'Słowo '.repeat(80)}koniec.`);
  assert.ok(long.length <= 300);
  assert.match(long, /Słowo…$/);
  assert.equal(parseOne({ body: '' })[0].description, null);
});

test('błąd przejściowy zostawia pewne fakty z listy, a brak strony lub daty usuwa wydarzenie', () => {
  const [activity, ...rest] = parse({ lists: [listWith(7303, 7328, 7301)], details: {
    [URLS[7303]]: fixture(FILES[7303]), [URLS[7328]]: fixture(FILES[7328]), [URLS[7301]]: null,
  } });
  assert.equal(rest.length, 2);
  assert.equal(activity.title, 'Wojtek Mazolewski „Solo” | Pomorski Jazz');
  assert.equal(activity.source.url, URLS[7301]);
  assert.equal(activity.venueName, 'NCK – Centrum św. Jana');
  assert.equal(activity.start, null);
  assert.equal(activity.dateStart, '2026-12-29');
  assert.equal(activity.price.raw, null);

  const others = { [fakeUrl(2)]: makePage(), [fakeUrl(3)]: makePage() };
  const count = (item, details) => parse({
    lists: [makeList(item, { id: 2 }, { id: 3 })], details: { ...others, ...details },
  }).length;
  assert.equal(count({}, { [fakeUrl(1)]: null }), 3);
  assert.equal(count({}, {}), 2, '404');
  assert.equal(count({ date: '10-12/12/2026' }, { [fakeUrl(1)]: null }), 2, 'zakres z listy nie jest pewny');
  assert.equal(count({ date: '' }, { [fakeUrl(1)]: null }), 2, 'brak daty');
  assert.equal(count({ place: 'online' }, { [fakeUrl(1)]: null }), 2, 'tylko online');
});

test('próg błędów: wszystkie strony albo więcej niż jedna i ponad 1/3', () => {
  const run = (total, failed) => {
    const ids = Array.from({ length: total }, (_, index) => index + 1);
    const details = Object.fromEntries(ids.map((id) => [fakeUrl(id), id <= failed ? null : makePage()]));
    return () => parse({ lists: [makeList(...ids.map((id) => ({ id })))], details });
  };
  assert.equal(run(2, 1)().length, 2);
  assert.equal(run(6, 2)().length, 6);
  assert.throws(run(1, 1), invalidResult);
  assert.throws(run(3, 2), invalidResult);
  assert.throws(run(6, 3), invalidResult);
});

test('zakończone wydarzenia nie są błędami i nie ukrywają błędów pozostałych stron', () => {
  const ended = makePage({ date: '01.11.2026 - 20.11.2026', body: field('Termin', '1-20.11.2026') });
  const run = ({ finished, failed = 0, good = 0, body }) => {
    const pages = [
      ...Array(finished).fill(ended), ...Array(failed).fill('<p>Nowy układ</p>'), ...Array(good).fill(makePage({ body })),
    ];
    const rows = pages.map((_, index) => ({ id: index + 1, date: index < finished ? '01-20/11/2026' : '10/12/2026' }));
    const details = Object.fromEntries(pages.map((html, index) => [fakeUrl(index + 1), html]));
    return () => parse({ lists: [makeList(...rows)], details });
  };
  assert.deepEqual(run({ finished: 10 })(), []);
  assert.deepEqual(run({ finished: 3, failed: 1 })(), []);
  assert.equal(run({ finished: 10, good: 1 })().length, 1);
  assert.equal(run({ finished: 10, good: 4, failed: 2 })().length, 4);
  assert.throws(run({ finished: 10, good: 3, failed: 2 }), invalidResult);

  // „Termin:” na starych stronach nie dowodzi, że nowe strony mają ten sam układ.
  assert.throws(run({ finished: 10, good: 3, body: '<p>Opis bez pól.</p>' }), invalidResult);
  assert.equal(run({ finished: 10, good: 2, body: '<p>Opis bez pól.</p>' })().length, 2);
});

test('zmiana układu listy lub stron wydarzeń to błąd, a nie pusty wynik', () => {
  const parseList = (list, details = {}) => () => parse({ lists: [list], details });
  assert.throws(parseList('<html><body></body></html>'), invalidResult);
  assert.throws(parseList('<ul class="c-events-list-view"></ul>'), invalidResult);
  assert.throws(parseList(FULL_LIST.replaceAll('<h2>', '<h3>').replaceAll('</h2>', '</h3>')), invalidResult);
  assert.throws(parseList(FULL_LIST.replaceAll('c-event--teaser__date', 'nowa-data')), invalidResult);

  for (const [from, to] of [
    ['node--view-mode-full', 'nowy-uklad'], ['c-event--full__date--day', 'nowa-data'],
    ['c-event--full__desc', 'nowy-opis'], ['/wydarzenie/7303/', '/wydarzenie/9999/'],
  ]) {
    assert.throws(() => parseFixture(7303, (html) => html.replaceAll(from, to)), invalidResult, from);
  }

  const ids = [1, 2, 3];
  const pages = (body) => Object.fromEntries(ids.map((id) => [fakeUrl(id), makePage({ body })]));
  const list = makeList(...ids.map((id) => ({ id })));
  assert.throws(parseList(list, pages('<p>Sam opis bez pól.</p>')), invalidResult);
  // Lista z samymi minionymi wydarzeniami jest poprawna.
  assert.deepEqual(parse({ lists: [listWith(7300)], details: {} }), []);
});

test('link: tylko strony wydarzeń tego serwisu, adres kanoniczny https bez parametrów', () => {
  const details = { [fakeUrl(1)]: makePage() };
  const hrefs = [
    'https://example.org/pl/wydarzenie/2/test', '/pl/aktualnosc/3/test', '//example.org/pl/wydarzenie/4/test',
    'javascript:alert(1)', 'https://u:p@www.nck.org.pl/pl/wydarzenie/5/test', '/pl/wydarzenie/abc/test',
  ];
  const good = hrefs.map(() => ({ href: 'http://www.nck.org.pl/pl/wydarzenie/1/test?x=1#a' }));
  const records = parse({ lists: [makeList(...good, ...hrefs.map((href) => ({ href })))], details });
  assert.deepEqual(records.map(({ source }) => source.url), [fakeUrl(1)]);

  const canonical = `${ORIGIN}/pl/wydarzenie/1/nowy-adres`;
  assert.equal(parseOne({ canonical })[0].source.url, canonical);
  assert.equal(parseOne({ canonical: 'https://example.org/pl/wydarzenie/1/x' })[0].source.url, fakeUrl(1));
});

test('fetch: lista z jedną stroną, tylko pasujące wydarzenia, cache stron na 12 godzin', async () => {
  const fake = makeHttp({
    [LIST_URL]: listWith(7303, 7324, 7325, 7328, 7330, 7300) + makePager(1, 1),
    ...Object.fromEntries([7303, 7324, 7328].map((id) => [URLS[id], fixture(FILES[id])])),
  });
  const records = normalize(await nck.fetch({ http: fake.http, now }));
  assert.deepEqual(fake.urls(), [LIST_URL, URLS[7324], URLS[7328], URLS[7303]]);
  assert.deepEqual(records.map(({ source }) => source.url), [URLS[7324], URLS[7328], URLS[7303]]);
  assert.ok(fake.calls.slice(1).every(({ options }) => options.ttlMs === 12 * 60 * 60 * 1000));
});

test('fetch: 3 strony listy mimo minionych wydarzeń, a o końcu zakresu decyduje strona wydarzenia', async () => {
  const fake = makeHttp({
    [listUrl(1)]: makeList({ id: 1 }, { id: 2, date: '30/11/2026' }) + makePager(1, 282),
    [listUrl(2)]: makeList(
      { id: 3, date: '29/11/2026' }, { id: 4, date: '18-20/11/2026' },
      { id: 5, date: '17.11-10.01/2026', place: 'Galeria w Ustce' },
    ) + makePager(2, 282),
    [listUrl(3)]: makeList({ id: 6, date: '05.10-24.01/2026' }, { id: 7, date: '01-30/09/2026' }) + makePager(3, 282),
    [fakeUrl(1)]: makePage(),
    [fakeUrl(4)]: makePage({ date: '18.11.2026 - 20.11.2026' }),
    // Trwająca wystawa z 3. strony listy.
    [fakeUrl(6)]: makePage({ date: '05.10.2026 - 24.01.2027', body: field('Termin', '5.10.2026 – 24.01.2027') }),
    // Zakres z listy wygląda na miniony, ale na stronie kończy się dzisiaj.
    [fakeUrl(7)]: makePage({ date: '01.09.2026 - 01.12.2026', body: '' }),
  });
  const records = normalize(await nck.fetch({ http: fake.http, now }));
  assert.deepEqual(fake.urls(), [...[1, 2, 3].map(listUrl), ...[1, 4, 6, 7].map(fakeUrl)]);
  assert.deepEqual(records.map(({ start, dateStart, dateEnd }) => [start, dateStart, dateEnd]), [
    [null, '2026-12-10', null], [null, '2026-10-05', '2027-01-24'], [null, '2026-09-01', '2026-12-01'],
  ]);
});

test('fetch: wydarzenie powtórzone na kilku stronach listy pobieramy raz', async () => {
  const fake = makeHttp({
    [listUrl(1)]: makeList({ id: 1 }, { id: 2 }),
    [listUrl(2)]: makeList({ id: 2 }, { id: 3 }),
    [listUrl(3)]: makeList({ id: 3 }, { id: 4 }, { id: 1 }),
    ...Object.fromEntries([1, 2, 3, 4].map((id) => [fakeUrl(id), makePage()])),
  });
  const records = await nck.fetch({ http: fake.http, now });
  assert.deepEqual(fake.urls(), [...[1, 2, 3].map(listUrl), ...[1, 2, 3, 4].map(fakeUrl)]);
  assert.equal(records.length, 4);
});

test('fetch: błąd, zły układ albo powtórzenie 2. lub 3. strony listy przerywa pobieranie', async () => {
  const problems = [
    [httpStatus(500), { upstreamStatus: 500 }], [httpStatus(404), { upstreamStatus: 404 }],
    [new HttpError('TIMEOUT', 'x'), { code: 'TIMEOUT' }],
    ['<html><body></body></html>', invalidResult], [makeList({ id: 1 }), invalidResult],
    [{ url: 'https://example.org/', text: makeList({ id: 8 }) }, invalidResult],
  ];
  for (const broken of [2, 3]) {
    for (const [page, expected] of problems) {
      const lists = [1, 2, 3].map((number) => [listUrl(number), makeList({ id: number }) + makePager(number, 3)]);
      const fake = makeHttp({ ...Object.fromEntries(lists), [listUrl(broken)]: page });
      await assert.rejects(nck.fetch({ http: fake.http, now }), expected);
      assert.deepEqual(fake.urls(), [1, 2, 3].slice(0, broken).map(listUrl));
    }
  }
});

test('fetch: mniej niż 3 strony tylko wtedy, gdy jasno wynika to z nawigacji', async () => {
  const run = async (...pagers) => {
    const fake = makeHttp(Object.fromEntries(pagers.flatMap((pager, index) => [
      [listUrl(index + 1), makeList({ id: index + 1 }) + pager], [fakeUrl(index + 1), makePage()],
    ])));
    await nck.fetch({ http: fake.http, now });
    return fake.urls().filter((url) => url.startsWith(LIST_URL)).length;
  };
  assert.equal(await run(makePager(1, 1), '', ''), 1);
  assert.equal(await run(makePager(1, 2), makePager(2, 2), ''), 2);
  const withoutRel = (active, last) => makePager(active, last).replace(' rel="next"', '');
  assert.equal(await run(withoutRel(1, 2), makePager(2, 2), ''), 2, 'wystarczy numer dalszej strony');
  assert.equal(await run('', '', ''), 3, 'brak nawigacji niczego nie dowodzi');
  assert.equal(await run(makePager(2, 2), '', ''), 3, 'numer strony się nie zgadza');
  await assert.rejects(run(''), { upstreamStatus: 404 });
});

test('fetch: odmowa kończy pobieranie, a pojedyncze błędy stron nie', async () => {
  const ids = [1, 2, 3, 4];
  const run = (errors) => {
    const fake = makeHttp({
      [LIST_URL]: makeList(...ids.map((id) => ({ id })), { id: 9, date: '30/11/2026' }) + makePager(1, 1),
      ...Object.fromEntries(ids.map((id) => [fakeUrl(id), errors[id] ?? makePage()])),
    });
    return { fake, result: nck.fetch({ http: fake.http, now }) };
  };

  for (const error of [401, 403, 429].map(httpStatus).concat(new RobotsDisallowedError('www.nck.org.pl/x'))) {
    const { fake, result } = run({ 1: error });
    await assert.rejects(result, error);
    assert.deepEqual(fake.urls(), [LIST_URL, fakeUrl(1)]);
  }
  assert.equal((await run({ 1: httpStatus(503) }).result).length, 4);
  assert.equal((await run({ 1: new HttpError('TIMEOUT', 'x') }).result).length, 4);
  assert.equal((await run({ 1: httpStatus(404) }).result).length, 3);
  assert.equal((await run({ 1: { url: 'https://example.org/', text: makePage() } }).result).length, 3);

  const { fake, result } = run({ 1: httpStatus(500), 2: httpStatus(500) });
  await assert.rejects(result, { upstreamStatus: 500 });
  assert.equal(fake.calls.length, 3, 'po przekroczeniu progu nie pyta dalej');

  const list = makeHttp({ [LIST_URL]: httpStatus(500) });
  await assert.rejects(nck.fetch({ http: list.http, now }), { upstreamStatus: 500 });
  const moved = makeHttp({ [LIST_URL]: { url: 'https://example.org/', text: FULL_LIST } });
  await assert.rejects(nck.fetch({ http: moved.http, now }), invalidResult);
});

test('fetch: do cache trafia tylko odczytana strona tego samego wydarzenia (PLAN 8b)', async () => {
  const fake = makeHttp({
    [LIST_URL]: listWith(7324) + makePager(1, 1), [URLS[7324]]: fixture(FILES[7324]),
  });
  await nck.fetch({ http: fake.http, now });
  const { options } = fake.calls.find(({ url }) => url === URLS[7324]);
  const page = fixture(FILES[7324]);
  assert.equal(options.cacheIf({ url: URLS[7324], text: page }), true);
  assert.equal(options.cacheIf({ url: URLS[7324], text: '<!doctype html><html><body><p>Wystąpił krytyczny błąd.</p></body></html>' }), false);
  assert.equal(options.cacheIf({ url: `${ORIGIN}/pl/wydarzenie/1/inne`, text: page }), false);
});
