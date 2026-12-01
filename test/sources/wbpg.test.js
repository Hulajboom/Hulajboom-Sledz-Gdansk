/** Fixtures to prawdziwe, skrócone strony. Krótki HTML w tym pliku jest zmyślony i służy tylko testom. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { HttpError, RobotsDisallowedError } from '../../server/core/errors.js';
import { createHttp } from '../../server/core/http.js';
import { openIntervals } from '../../server/core/filter.js';
import { normalizeActivity } from '../../server/core/normalize.js';
import adapter from '../../server/sources/wbpg.js';
import { namePatterns, parseAddress, parseDirections, parsePhone, parseWeek } from '../../server/sources/wbpg/branches.js';
import { OverloadError, REQUEST_OPTIONS } from '../../server/sources/wbpg/client.js';
import { exclusionReason, parseTime } from '../../server/sources/wbpg/events.js';
import { affectedBranches, findNotices, isClosureLine, noticeKind, noticeStatus } from '../../server/sources/wbpg/notices.js';
import {
  branchUrl, eventUrl, parseBranchPage, parseEventPage, parseListPage, parseSitemap,
} from '../../server/sources/wbpg/pages.js';
import { fold } from '../../server/core/text.js';
import { makeClock, makeFetch, redirect, status, text } from '../helpers.js';

const NOW = new Date('2026-12-01T11:00:00Z');
const HOST = 'https://wbpg.org.pl';
const LIST = `${HOST}/nadchodzace-wydarzenia/`;
const SITEMAP = `${HOST}/filia-sitemap.xml`;
const branch = (slug) => `${HOST}/filia/${slug}/`;
const event = (slug) => `${HOST}/wydarzenia/${slug}/`;
const fixture = (name) => readFileSync(path.join(import.meta.dirname, '../fixtures/wbpg', name), 'utf8');
const normalize = (raw) => normalizeActivity(raw, { source: adapter, now: NOW });

const DAY_NAMES = ['Poniedziałek', 'Wtorek', 'Środa', 'Czwartek', 'Piątek', 'Sobota', 'Niedziela'];
const WEEK = ['9.00-19.00', '9.00-19.00', '9.00-15.00', '9.00-19.00', '9.00-19.00', 'nieczynne', 'nieczynne'];
const days = (hours) => DAY_NAMES.map((day, index) => ({ day, hours: hours[index] }));
const wrap = (body) => `<!doctype html><html><body>${body}</body></html>`;

function boxHtml({ slug, title, date = '02.12.2026', time = '17:00', href = event(slug) }) {
  return `<div class="event-box"><a href="${href}"></a><div class="meta"><span>${date}</span><span>${time}</span></div>
    <a href="${href}"><h3>${title}</h3></a></div>`;
}

function listHtml(boxes, { next = null, extra = '' } = {}) {
  const link = next ? `<a class="next page-numbers" href="${LIST}?paged1=${next}&#038;paged2=1"></a>` : '';
  return wrap(boxes.map(boxHtml).join('') + link + extra);
}

function eventHtml({
  title = 'Spotkanie', labels = [], branches = ['biblioteka-testowa'], date = '02.12.2026', time = '17:00',
  end = '', intro = '', body = '',
}) {
  const field = (label, name, value) => (value ? `<span>${label}</span><div class="sidebar-post-${name}">${value}</div>` : '');
  return wrap(`<div class="cont-x">${labels.map((label) => `<div class="post-taxonomy-for">${label}</div>`).join('')}
    <h1 class="post-title">${title}</h1><div class="post-short-desc">${intro}</div>
    <div class="content-place-left">${body}</div><div class="content-place-right"><div class="sidebar-post-filia">
    ${branches.map((slug) => `<a href="${branch(slug)}">Filia</a>`).join('')}</div>
    ${field('Data wydarzenia', 'date', date)}${field('Godzina wydarzenia', 'hour', time)}
    ${field('Data zakończenia wydarzenia', 'date', end)}</div></div>`);
}

function branchHtml({
  title, address = 'ul. Testowa 1  80-001 Gdańsk Oliwa', phone = '58 111-22-33', week = WEEK, note = '', extra = '',
}) {
  const rows = days(week).map(({ day, hours }) => (
    `<div class="days-row"><div class="day">${day}</div><div class="hour">${hours}</div></div>`
  )).join('');
  return wrap(`<div class="branch-title"><h1>${title}</h1></div><div class="details-column">
    <div class="details-row">Numer telefonu</div><span>${phone}</span>
    <div class="details-row">Kierownik filii</div><span>Janina Testowa</span>
    <div class="details-row">Adres email</div><span>janina@example.test</span>
    <div class="details-row">Adres</div><span>${address}</span></div>
    <div class="details-column"><div class="detail-title">Godziny otwarcia</div>
    <div class="days">${rows}</div>${note}</div>${extra}`);
}

const sitemapXml = (slugs) => `<?xml version="1.0"?><urlset><url><loc>${HOST}/filia/</loc></url>
  ${slugs.map((slug) => `<url><loc>${branch(slug)}</loc></url>`).join('')}</urlset>`;

const TEST_BRANCHES = {
  'biblioteka-testowa': branchHtml({ title: 'Biblioteka Testowa' }),
  'biblioteka-oliwska': branchHtml({ title: 'Biblioteka Oliwska', address: 'ul. Inna 2 80-002 Gdańsk' }),
  'biblioteka-na-grobli': branchHtml({ title: 'Biblioteka na Grobli', address: 'ul. Trzecia 3 80-003 Gdańsk' }),
};

/** Dane dla `parse`: `boxes` to lista, `events` i `branches` to strony według końcówki adresu. */
function makePayload({ boxes = [{ slug: 'a', title: 'Spotkanie' }], events = {}, branches = TEST_BRANCHES } = {}) {
  const byUrl = (pages, toUrl) => Object.fromEntries(
    Object.entries(pages).map(([slug, html]) => [toUrl(slug), html]),
  );
  return {
    listPages: [{ url: LIST, html: listHtml(boxes) }],
    sitemap: sitemapXml(Object.keys(branches)),
    branchPages: byUrl(branches, branch),
    eventPages: byUrl(events, event),
  };
}

function run(options, now = NOW) {
  const items = adapter.parse(makePayload(options), { now }).map(normalize);
  return {
    events: items.filter(({ kind }) => kind === 'event'),
    hours: Object.fromEntries(items.filter(({ kind }) => kind === 'place')
      .map(({ title, openingHours }) => [title, openingHours !== null])),
  };
}

const ALL_OPEN = { 'Biblioteka Testowa': true, 'Biblioteka Oliwska': true, 'Biblioteka na Grobli': true };
const ALL_UNKNOWN = { 'Biblioteka Testowa': false, 'Biblioteka Oliwska': false, 'Biblioteka na Grobli': false };

/** Jedno wydarzenie ze stroną szczegółów. */
function oneEvent(page, box = {}) {
  const title = page.title ?? 'Spotkanie';
  return run({ boxes: [{ slug: 'a', title, ...box }], events: { a: eventHtml({ title, ...page }) } }).events[0];
}

/** Błędy, przy których zapytanie zostało wysłane (w odróżnieniu od np. zakazu w robots.txt). */
const SENT_ERRORS = new Set(['HTTP_STATUS', 'TIMEOUT', 'NETWORK']);

/**
 * Zastępuje `ctx.http`. Wartość to treść albo błąd do zgłoszenia. `{ cached: true, … }` udaje
 * odpowiedź z cache: bez wysłanego zapytania, więc bez `onAttempt`.
 */
function fakeHttp(pages) {
  const calls = [];
  const options = [];
  return {
    calls,
    options,
    async get(url, request = {}) {
      calls.push({ url, ttlMs: request.ttlMs });
      options.push(request);
      const page = pages[url] ?? new HttpError('HTTP_STATUS', 'brak', { upstreamStatus: 404 });
      if (page instanceof Error) {
        if (SENT_ERRORS.has(page.code)) {
          request.onAttempt?.({ address: url, status: page.upstreamStatus, error: page.code === 'HTTP_STATUS' ? null : page.code });
        }
        throw page;
      }
      if (!page.cached) request.onAttempt?.({ address: url, status: 200, error: null });
      return typeof page === 'string' ? { url, status: 200, text: page } : { url, status: 200, ...page };
    },
  };
}

/**
 * Prawdziwy `core/http.js` z atrapą sieci i zegarem, w którym czekanie przesuwa czas.
 * Wartość strony: treść, funkcja z helpers.js albo tablica kolejnych odpowiedzi.
 * `delayMs` udaje serwer, który odpowiada tyle czasu na każde zapytanie.
 */
function realHttp(site, { delayMs = 0 } = {}) {
  const time = makeClock();
  const toResponse = (page) => (typeof page === 'string' ? text(page, { 'content-type': 'text/html; charset=UTF-8' }) : page);
  const pages = Object.fromEntries(Object.entries(site).map(([url, page]) => [
    url, Array.isArray(page) ? page.map(toResponse) : toResponse(page),
  ]));
  const network = makeFetch(pages, time.clock);
  const fetch = async (url, options) => {
    const response = await network.fetch(url, options);
    time.advance(delayMs);
    return response;
  };
  const http = createHttp({ fetch, clock: time.clock, sleep: time.sleep });
  return { http, time, calls: network.calls, urls: network.urls };
}

const http500 = () => new HttpError('HTTP_STATUS', 'Kod 500', { upstreamStatus: 500 });

/** Komplet stron dla `fetch`. */
function makeSite({ boxes = [{ slug: 'a', title: 'Spotkanie' }], branches = TEST_BRANCHES, pages = {} } = {}) {
  const site = { [LIST]: listHtml(boxes), [SITEMAP]: sitemapXml(Object.keys(branches)) };
  for (const [slug, html] of Object.entries(branches)) site[branch(slug)] = html;
  for (const { slug, title } of boxes) site[event(slug)] = eventHtml({ title });
  return { ...site, ...pages };
}

const CRITICAL = wrap('<p>W witrynie wystąpił krytyczny błąd.</p>');
const numberedBranches = (count, html = (title) => branchHtml({ title })) => Object.fromEntries(
  Array.from({ length: count }, (_, i) => [`biblioteka-${i}`, html(`Biblioteka Numer${i}`)]),
);

test('lista: pozycje, godziny z kropką i dwukropkiem, brak godziny i następna strona', () => {
  const { boxes, next } = parseListPage(fixture('list.html'), LIST);
  assert.deepEqual(boxes.map(({ date, timeText }) => [date, timeText]), [
    ['2026-12-01', '17.00'], ['2026-12-01', '17:00'], ['2026-12-01', '16.00'], ['2026-12-01', ''],
    ['2026-12-02', '11.45'], ['2026-12-02', '18:00'], ['2026-12-02', '12.00'], ['2026-12-03', '17:30'],
  ]);
  assert.equal(boxes[4].title, 'Baletowe demi-plié w Bibliotece Ratuszowej');
  assert.equal(boxes[4].url, event('baletowe-demi-plie-w-bibliotece-ratuszowej-3'));
  assert.equal(next, `${LIST}?paged1=2&paged2=1`);

  const last = parseListPage(fixture('list-last.html'), `${LIST}?paged1=5&paged2=1`);
  assert.equal(last.boxes.length, 3);
  assert.equal(last.next, null);
});

test('sitemapa: 32 filie bez strony /filia/', () => {
  const urls = parseSitemap(fixture('filia-sitemap.xml'));
  assert.equal(urls.length, 32);
  assert.ok(!urls.includes(`${HOST}/filia/`));
  assert.ok(urls.includes(branch('biblioteka-na-grobli')));
  assert.throws(() => parseSitemap(fixture('filia-sitemap.xml').slice(0, 3000)), /niepełna sitemapa/);
  assert.throws(() => parseSitemap(sitemapXml([])), /nie zawiera filii/);
});

test('tylko adresy wydarzeń i filii z tego serwisu', () => {
  assert.equal(eventUrl('/wydarzenia/a/?x=1#y'), event('a'));
  for (const href of [
    'https://zly.example/wydarzenia/a/', 'http://wbpg.org.pl/wydarzenia/a/', `${HOST}/wydarzenia/`,
    'https://user@wbpg.org.pl/wydarzenia/a/', `${HOST}/wydarzenia/a/b/`, 'javascript:alert(1)', '', undefined,
  ]) assert.equal(eventUrl(href), null, String(href));
  assert.equal(branchUrl(`${HOST}/filia/`), null);
  assert.equal(branchUrl(event('a')), null);

  const { events } = run({ boxes: [
    { slug: 'a', title: 'Spotkanie' }, { slug: 'a', title: 'Spotkanie' },
    { slug: 'b', title: 'Obcy link', href: 'https://zly.example/wydarzenia/b/' },
  ] });
  assert.deepEqual(events.map(({ source }) => source.url), [event('a')]);
});

test('prawdziwe strony razem: wydarzenia, miejsca i komunikaty', () => {
  const branches = {
    'biblioteka-ratuszowa': fixture('place-ratuszowa.html'),
    'american-corner-gdansk': fixture('place-american-corner.html'),
    'filia-naukowa': fixture('place-filia-naukowa.html'),
    'biblioteka-brzezno': fixture('place-brzezno.html'),
    'biblioteka-dobry-moment': fixture('place-dobry-moment.html'),
    'biblioteka-na-wyspie': fixture('place-na-wyspie.html'),
    'biblioteka-morenowa': fixture('place-morenowa.html'),
    'biblioteka-glowna': fixture('place-glowna.html'),
    'dzial-regionalny': fixture('place-dzial-regionalny.html'),
    'biblioteka-na-grobli': branchHtml({ title: 'Biblioteka na Grobli' }),
    'biblioteka-oliwska': branchHtml({
      title: 'Biblioteka Oliwska', address: 'ul. Opata J. Rybińskiego 9  80-320 Gdańsk Oliwa',
    }),
    'biblioteka-manhattan': branchHtml({ title: 'Biblioteka Manhattan' }),
  };
  const payload = makePayload({
    branches,
    events: {
      'baletowe-demi-plie-w-bibliotece-ratuszowej-3': fixture('event-gimnastyka.html'),
      'lets-talk-konwersacje-po-angielsku': fixture('event-konwersacje.html'),
      'skrocone-godziny-dzialania-biblioteki-na-grobli-2': fixture('notice-grobla.html'),
      'godziny-otwarcia-biblioteki-oliwskiej-w-okresie-swiateczno-noworocznym': fixture('notice-oliwska.html'),
    },
  });
  payload.listPages = [
    { url: LIST, html: fixture('list.html') },
    { url: `${LIST}?paged1=5&paged2=1`, html: fixture('list-last.html') },
  ];
  const items = adapter.parse(payload, { now: NOW }).map(normalize);

  const events = items.filter(({ kind }) => kind === 'event');
  assert.deepEqual(events.map(({ title }) => title), [
    'Bajeczki ze skrzyneczki', 'Gratka dla gracza – gry planszowe w Bibliotece Kokoszki',
    'Koło szachowe – cykl zajęć z instruktorem w każdy wtorek', 'Baletowe demi-plié w Bibliotece Ratuszowej',
    'Festiwal EUROSHORTS w naszych bibliotekach: 70 filmów z 31 krajów',
    'Let’s talk! Konwersacje po angielsku', 'Silent Book Club',
  ]);
  const gymnastics = events[3];
  assert.equal(gymnastics.start, '2026-12-02T11:45:00+01:00');
  assert.equal(gymnastics.end, null);
  assert.equal(gymnastics.dateEnd, '2026-12-02');
  assert.equal(gymnastics.venueName, 'Biblioteka Ratuszowa');
  assert.equal(gymnastics.address, 'ul. Gościnna 1, 80-032 Gdańsk');
  assert.equal(gymnastics.district, 'Orunia');
  assert.equal(gymnastics.indoor, true);
  assert.deepEqual(gymnastics.audience, ['seniorzy']);
  assert.deepEqual(gymnastics.price, { free: true, min: 0, max: 0, currency: 'PLN', raw: 'Zajęcia są bezpłatne.' });
  assert.equal(gymnastics.description,
    'W każdą środę zapraszamy osoby 50+ na gimnastykę prowadzoną przez pedagog baletu. Zajęcia są bezpłatne.');
  assert.equal(gymnastics.phone, null);
  assert.equal(gymnastics.source.url, event('baletowe-demi-plie-w-bibliotece-ratuszowej-3'));

  const talk = events[5];
  assert.equal(talk.start, '2026-12-03T17:30:00+01:00');
  assert.equal(talk.venueName, 'Biblioteka Oliwska');
  assert.deepEqual(talk.audience, ['dorośli', 'młodzież', 'seniorzy']);
  assert.equal(talk.price.free, true);
  assert.equal(talk.price.raw, 'Bezpłatnie');

  const places = new Map(items.filter(({ kind }) => kind === 'place').map((place) => [place.title, place]));
  assert.ok(!places.has('Dział Regionalny'), 'dział pod adresem Biblioteki Głównej');
  assert.deepEqual([...places].filter(([, place]) => place.openingHours).map(([title]) => title), [
    'Biblioteka Ratuszowa', 'American Corner Gdańsk', 'Filia Naukowa', 'Biblioteka Morenowa', 'Biblioteka Główna',
  ]);

  const corner = places.get('American Corner Gdańsk');
  assert.equal(corner.address, 'Targ Rakowy 5/6, 80-806 Gdańsk');
  assert.equal(corner.district, 'Śródmieście');
  assert.equal(corner.phone, '58 301 08 00');
  assert.deepEqual([corner.lat, corner.lon], [54.351161600233, 18.644008871793]);
  assert.deepEqual(corner.openingHours, [
    { day: 1, open: '11:00', close: '19:00' }, { day: 2, open: '11:00', close: '19:00' },
    { day: 3, open: '09:00', close: '15:00' }, { day: 4, open: '11:00', close: '19:00' },
    { day: 5, open: '11:00', close: '19:00' },
  ]);
  assert.equal(corner.source.url, branch('american-corner-gdansk'));

  const ratuszowa = places.get('Biblioteka Ratuszowa');
  assert.equal(ratuszowa.phone, '58 309 41 16');
  assert.deepEqual([ratuszowa.lat, ratuszowa.lon], [null, null]);
  assert.deepEqual(ratuszowa.openingHours.at(-1), { day: 6, open: '09:00', close: '15:00' });
  assert.deepEqual(openIntervals(ratuszowa.openingHours, '2026-12-06'), []);

  const naukowa = places.get('Filia Naukowa');
  assert.equal(naukowa.category, 'inne');
  assert.deepEqual(naukowa.tags, ['biblioteka']);
  assert.equal(naukowa.indoor, true);
  assert.equal(naukowa.phone, '58 553 10 22');
  assert.deepEqual([naukowa.lat, naukowa.lon], [54.4090981, 18.5982969]);
  assert.deepEqual(naukowa.price, { free: null, min: null, max: null, currency: 'PLN', raw: null });
  assert.equal(naukowa.description, null);
  assert.deepEqual(naukowa.access, {
    stepFree: null, elevator: null, accessibleToilet: null, inductionLoop: null, sourceUrl: null,
  });

  assert.equal(places.get('Biblioteka Główna').phone, '58 301 48 11');
  const island = places.get('Biblioteka na Wyspie');
  assert.equal(island.address, '(tymczasowo) ul. Kolonijna 2 (w Przychodni ETER-MED), 80-680 Gdańsk');
  assert.equal(island.lat, null, 'punkt mógłby dotyczyć stałej siedziby');
  assert.ok([...places.values()].every(({ indoor }) => indoor === true));
});

test('godziny: formaty, kilka przedziałów i niejasne zapisy', () => {
  const monday = (text) => parseWeek(days([text, ...WEEK.slice(1)]))?.filter(({ day }) => day === 1);
  assert.deepEqual(monday('9.00-19.00'), [{ day: 1, open: '09:00', close: '19:00' }]);
  assert.deepEqual(monday('11:00-19:00'), [{ day: 1, open: '11:00', close: '19:00' }]);
  assert.deepEqual(monday('09.00 – 15.00'), [{ day: 1, open: '09:00', close: '15:00' }]);
  assert.deepEqual(monday('Nieczynne'), []);
  assert.deepEqual(monday('zamknięte'), []);
  const split = [{ day: 1, open: '09:00', close: '12:00' }, { day: 1, open: '14:00', close: '18:00' }];
  assert.deepEqual(monday('9.00-12.00, 14.00-18.00'), split);
  assert.deepEqual(monday('9.00-12.00 i 14.00-18.00'), split);
  assert.deepEqual(openIntervals(split, '2026-12-07'), [{ start: 540, end: 720 }, { start: 840, end: 1080 }]);

  for (const unclear of [
    '', '-', '10.00-.18.00', '10-18', 'od 9.00', '9.00-19.00*', 'co druga sobota 9.00-15.00',
    'pierwsza sobota miesiąca', '19.00-9.00', '9.00-9.00', '9.00-25.00', '9.00-14.00, 13.00-18.00',
  ]) assert.equal(monday(unclear), undefined, unclear);

  assert.equal(parseWeek(days(WEEK).slice(1)), null);
  assert.equal(parseWeek([...days(WEEK).slice(0, 6), days(WEEK)[0]]), null);
  assert.equal(parseWeek([...days(WEEK).slice(0, 6), { day: 'Święta', hours: 'nieczynne' }]), null);
  assert.equal(parseWeek([]), null);

  const sunday = parseWeek(days([...Array(6).fill('nieczynne'), '10.00-14.00']));
  assert.deepEqual(sunday, [{ day: 0, open: '10:00', close: '14:00' }]);
  const { days: brzezno } = parseBranchPage(fixture('place-brzezno.html'));
  assert.deepEqual(brzezno.slice(4).map(({ hours }) => hours), ['10.00-.18.00', 'nieczynne', '']);
  assert.equal(parseWeek(brzezno), null);

  const withNote = { x: branchHtml({ title: 'Biblioteka X', note: '<p>W soboty tylko w roku szkolnym</p>' }) };
  assert.deepEqual(run({ branches: withNote }).hours, { 'Biblioteka X': false });
});

test('telefon: tylko jednoznaczny gdański numer stacjonarny', () => {
  for (const [text, expected] of [
    ['58 309-41-16', '58 309 41 16'], ['48-58/301 0800', '58 301 08 00'], ['058 556-57-02', '58 556 57 02'],
    ['+48 58 500 00 80', '58 500 00 80'], ['58 342-57-86, 58 524-00-28', '58 342 57 86'],
    ['58 301-48-11 Numery wewnętrzne: Czytelnia-225', '58 301 48 11'],
    ['301-48-11 wew. 213', null], ['500 100 200', null], ['58 309-41-16 Janina', null], ['', null],
  ]) assert.equal(parsePhone(text), expected, text);
  assert.equal(parsePhone(parseBranchPage(fixture('place-dzial-regionalny.html')).phoneText), null);
});

test('adres i współrzędne', () => {
  assert.deepEqual(parseAddress('ul. Łódzka 64/81, 80-180 Gdańsk'), {
    address: 'ul. Łódzka 64/81, 80-180 Gdańsk', street: 'ul. Łódzka 64/81', district: null,
  });
  assert.equal(parseAddress('ul. Morska 1 81-001 Gdynia'), null);

  const link = (daddr) => `https://maps.google.com/maps?dirflg=d&daddr=${daddr}&hl=pl`;
  assert.deepEqual(parseDirections([link('54.35+18.64'), link('54.35+18.64')]), { lat: 54.35, lon: 18.64 });
  for (const links of [
    [], [link('54.35+18.64'), link('54.36+18.64')], [link('52.23+21.01')], [link('18.64+54.35')],
    [link('54.35')], ['https://zly.example/maps?daddr=54.35+18.64'],
    ['https://www.google.com/maps/dir//X/@54.3225804,18.6288005,17z'],
  ]) assert.equal(parseDirections(links), null, links.join());
});

test('miejsca spoza Gdańska i działy bez własnego adresu odpadają', () => {
  const branches = {
    a: branchHtml({ title: 'Biblioteka A' }),
    b: branchHtml({ title: 'Biblioteka B', address: 'ul. Morska 1 81-001 Gdynia' }),
    c: branchHtml({ title: 'Dział Starych Druków', address: 'ul. Testowa 1, 80-001 Gdańsk' }),
    d: branchHtml({ title: 'Pracownia Mapy', address: 'ul. Osobna 7 80-001 Gdańsk' }),
  };
  assert.deepEqual(run({ branches }).hours, { 'Biblioteka A': true, 'Pracownia Mapy': true });
});

test('odmiana nazw filii', () => {
  for (const [title, text] of [
    ['Biblioteka na Grobli', 'Skrócone godziny działania Biblioteki na Grobli'],
    ['Biblioteka Oliwska', 'Godziny otwarcia Biblioteki Oliwskiej'],
    ['Biblioteka Oliwska', 'w filii Oliwskiej'],
    ['Biblioteka Główna', 'w Bibliotece Głównej'],
    ['Biblioteka Żabianka', 'przerwa w Bibliotece Żabiance'],
    ['Biblioteka Suchanino', 'Biblioteka w remoncie: w Bibliotece Suchaninie'],
    ['Biblioteka pod Kotem i Myszą', 'Bibliotekę pod Kotem i Myszą zamykamy'],
    ['Filia Gdańska', 'w Filii Gdańskiej'],
    ['American Corner Gdańsk', 'sala American Corner'],
  ]) assert.ok(namePatterns(title).name.test(fold(text)), `${title}: ${text}`);

  for (const [title, text] of [
    ['Filia Gdańska', 'Biblioteka Gdańska PAN'], ['Biblioteka na Fali', 'Biblioteka na Grobli'],
    ['Biblioteka Oliwska', 'Oliwska z Klimatem'], ['Biblioteka Chełm', 'spacer na Chełmie'],
    ['Biblioteka', 'Biblioteka nieczynna'], ['Biblioteka A', 'Biblioteka nieczynna'],
  ]) assert.ok(!namePatterns(title).name.test(fold(text)), `${title}: ${text}`);
});

test('komunikat a zwykłe wydarzenie', () => {
  for (const title of [
    'Skrócone godziny działania Biblioteki na Grobli', 'Zmiana godzin otwarcia',
    'Godziny otwarcia Biblioteki Oliwskiej w okresie świąteczno-noworocznym',
    'Biblioteka Manhattan w okresie świąteczno-noworocznym 2026-2027',
    'Przerwa świąteczno-noworoczna w pracy biblioteki', 'Biblioteka Chełm nieczynna 5 grudnia',
    'Remont Biblioteki Chełm', 'Filia nieczynna – zajęcia odwołane',
  ]) assert.equal(noticeKind(title), 'notice', title);
  assert.equal(noticeKind('WAŻNA INFORMACJA!'), 'vague');
  for (const title of [
    'Godziny otwarcia wyobraźni – warsztaty', 'Nieczynna latarnia – spotkanie autorskie',
    'Przerwa świąteczna z planszówkami', 'Spotkanie w Bibliotece Manhattan w okresie świątecznym',
    'Uwaga, czarownica! Spektakl', 'Biblioteka zamknięta w baśni – spotkanie', 'Planszówki w Bibliotece Ratuszowej',
  ]) assert.equal(noticeKind(title), null, title);
  assert.ok(!isClosureLine('w każdą sobotę w godzinach pracy biblioteki (9.00–15.00)'));
});

test('daty komunikatu: zakończone, trwające, przyszłe i nieczytelne', () => {
  const status = (text, fields = {}) => noticeStatus(text, fields, NOW);
  for (const [text, expected] of [
    ['20/11 (piątek) Biblioteka będzie czynna od 11.00', 'ended'],
    ['27-28 listopada nieczynne', 'ended'],
    ['1 grudnia nieczynne', 'active'],
    ['od 25 listopada do 3 grudnia nieczynne', 'active'],
    ['24 i 31 grudnia 2026 oraz 2 i 6 stycznia 2027 NIECZYNNE', 'active'],
    ['1 stycznia 2027 nieczynne', 'active'],
    ['2 stycznia 2027 nieczynne', 'later'],
    ['24.12-27.12 nieczynne', 'active'],
    ['od 1 września 2026 nieczynna', 'active'],
    ['od 1 września nieczynna', 'active'],
    ['do 10 grudnia nieczynna', 'active'],
    ['20 listopada, do odwołania', 'active'],
    ['od czerwca nieczynna w środy', 'active'],
    ['Biblioteka nieczynna', 'active'],
    ['czynna od 10.10', 'active'],
    ['W 1945 roku bibliotekę zamknięto', 'ended'],
    ['od 2025 roku nieczynna w soboty', 'active'],
  ]) assert.equal(status(text), expected, text);

  assert.equal(status('Zmiana godzin', { date: '2026-11-30' }), 'active', 'bez daty zakończenia');
  assert.equal(status('Zmiana godzin', { date: '2026-11-30', dateEnd: '2026-11-30' }), 'ended');
  assert.equal(status('Przerwa', { date: '2026-11-20', dateEnd: '2027-01-03' }), 'active');
  assert.equal(status('Przerwa', { date: '2027-01-01' }), 'active', '31 dni od dziś');
  assert.equal(status('Przerwa', { date: '2027-01-02' }), 'later');
  assert.equal(status('od 15 do 31 stycznia 2027', { date: '2026-12-01' }), 'later', 'pole to data publikacji');
  assert.equal(status('5 grudnia nieczynna', { date: '2026-11-27', dateEnd: '2026-11-28' }), 'active');
});

test('komunikat ukrywa godziny tylko właściwej filii', () => {
  const notice = (title, page = {}) => run({
    boxes: [{ slug: 'a', title: 'Spotkanie' }, { slug: 'n', title, date: '10.12.2026' }],
    events: { n: eventHtml({ title, branches: [], date: '10.12.2026', ...page }) },
  });
  const grobla = { ...ALL_OPEN, 'Biblioteka na Grobli': false };
  assert.deepEqual(notice('Zmiana godzin otwarcia', { branches: ['biblioteka-na-grobli'] }).hours, grobla, 'link');
  assert.deepEqual(notice('Skrócone godziny działania Biblioteki na Grobli').hours, grobla, 'odmieniona nazwa');
  assert.deepEqual(
    notice('Biblioteki Oliwska i na Grobli nieczynne').hours,
    { ...grobla, 'Biblioteka Oliwska': false },
    'wyliczenie',
  );
  assert.deepEqual(
    notice('Godziny otwarcia Biblioteki Oliwskiej', { branches: ['biblioteka-na-grobli'] }).hours,
    { ...grobla, 'Biblioteka Oliwska': false },
    'sprzeczne wskazania',
  );
  assert.deepEqual(
    notice('Zmiana godzin otwarcia', {
      branches: ['biblioteka-na-grobli'], body: '<p>Zapraszamy wtedy do Biblioteki Oliwskiej.</p>',
    }).hours,
    grobla,
    'zaproszenie do innej filii nie jest komunikatem o niej',
  );

  assert.deepEqual(notice('Zmiana godzin otwarcia').hours, ALL_UNKNOWN, 'nie wiadomo której filii dotyczy');
  assert.deepEqual(notice('Wszystkie filie nieczynne 24 grudnia').hours, ALL_UNKNOWN);
  assert.deepEqual(notice('Godziny otwarcia bibliotek w okresie świątecznym').hours, ALL_UNKNOWN);
  assert.deepEqual(notice('Zmiana godzin otwarcia', { branches: ['nieznana'] }).hours, ALL_UNKNOWN);
  assert.deepEqual(notice('Zmiana godzin otwarcia', { date: '30.11.2026', end: '30.11.2026' }).hours, ALL_OPEN);
  assert.deepEqual(notice('Zmiana godzin otwarcia', { date: '02.01.2027' }).hours, ALL_OPEN, 'później niż 31 dni');
  assert.deepEqual(notice('Zmiana godzin otwarcia').events.map(({ title }) => title), ['Spotkanie']);

  const vague = (body) => notice('WAŻNA INFORMACJA!', { branches: ['biblioteka-na-grobli'], body });
  assert.deepEqual(vague('<p>W piątek biblioteka będzie nieczynna.</p>').hours, grobla);
  assert.deepEqual(vague('<p>Mamy nowy katalog.</p>').hours, ALL_OPEN);
  assert.deepEqual(vague('').hours, grobla, 'treść może być na obrazku');
  assert.equal(vague('<p>Mamy nowy katalog.</p>').events.length, 1, 'to nie jest wydarzenie');
});

test('komunikat działa także bez strony szczegółów', () => {
  const list = (title) => run({ boxes: [{ slug: 'n', title }], events: { n: null } }).hours;
  assert.deepEqual(list('Skrócone godziny działania Biblioteki na Grobli'), { ...ALL_OPEN, 'Biblioteka na Grobli': false });
  assert.deepEqual(list('Zmiana godzin otwarcia'), ALL_UNKNOWN);
});

test('komunikaty na stronach filii: kafelek, tekst i dawny komunikat', () => {
  const moment = parseBranchPage(fixture('place-dobry-moment.html'));
  assert.deepEqual(moment.boxes, [{
    url: event('przerwa-swiateczno-noworoczna-w-pracy-biblioteki'),
    title: 'Przerwa świąteczno-noworoczna w pracy biblioteki',
    date: '2026-11-20', dateEnd: '2027-01-03', timeText: '',
  }]);

  const branchPages = new Map([
    [branch('biblioteka-dobry-moment'), moment],
    [branch('biblioteka-na-wyspie'), parseBranchPage(fixture('place-na-wyspie.html'))],
    [branch('biblioteka-morenowa'), parseBranchPage(fixture('place-morenowa.html'))],
    [branch('biblioteka-ratuszowa'), parseBranchPage(fixture('place-ratuszowa.html'))],
  ]);
  const notices = findNotices({ boxes: [], branchPages, eventPages: new Map(), now: NOW });
  assert.deepEqual(notices.map(({ text, status, branches }) => [text, status, branches]), [
    ['Przerwa świąteczno-noworoczna w pracy biblioteki', 'active', [branch('biblioteka-dobry-moment')]],
    ['Uprzejmie informujemy, że od czerwca punkt Biblioteki na Wyspie będzie nieczynny w środy.', 'active',
      [branch('biblioteka-na-wyspie')]],
    ['UWAGA! Drodzy Czytelnicy, informujemy że 20/11 (piątek) Biblioteka będzie czynna od 11.00. Za niedogodności przepraszamy.',
      'ended', [branch('biblioteka-morenowa')]],
  ]);

  const general = { ...TEST_BRANCHES, x: branchHtml({ title: 'Biblioteka X', extra: '<p>Wszystkie filie będą nieczynne.</p>' }) };
  assert.deepEqual(run({ branches: general }).hours, { ...ALL_UNKNOWN, 'Biblioteka X': false });
});

test('komunikat w opisie wydarzenia ukrywa godziny, ale nie samo wydarzenie', () => {
  const { events, hours } = run({
    boxes: [{ slug: 'a', title: 'Koncert' }],
    events: { a: eventHtml({ title: 'Koncert', body: '<p>W dniu 2 grudnia biblioteka będzie nieczynna do 16.</p>' }) },
  });
  assert.deepEqual(events.map(({ title }) => title), ['Koncert']);
  assert.deepEqual(hours, { ...ALL_OPEN, 'Biblioteka Testowa': false });
  assert.deepEqual(affectedBranches('filie nieczynne', [], [{ url: branch('a'), title: 'Biblioteka A' }]), null);
});

test('pomijane wpisy i podobne prawdziwe wydarzenia', () => {
  const reason = (title) => exclusionReason(title, null, NOW);
  for (const [title, expected] of [
    ['WYDARZENIE ODWOŁANE. Spotkanie autorskie', 'odwołane'], ['[Odwołane] Spotkanie autorskie', 'odwołane'],
    ['Klub Origami – zajęcia odwołane', 'odwołane'], ['Odwołany wyrok – spotkanie autorskie', null],
    ['KONIEC ZAPISÓW/ Warsztaty rysunkowe', 'brak miejsc lub koniec zapisów'],
    ['Wianki świąteczne – zajęcia dla dorosłych BRAK MIEJSC', 'brak miejsc lub koniec zapisów'],
    ['Kartki świąteczne – zajęcia OBOWIĄZUJĄ ZAPISY', null], ['Brak miejsc parkingowych – debata', null],
    ['Ankieta – Kogo chcielibyście spotkać?', 'ankieta'], ['Ankieta na żywo – quiz', null], ['Ankietowani – wykład', null],
    ['🎄Wypożycz 3 książki – odbierz 1 w prezencie!🎁', 'promocja'], ['Prezent z półki Mikołaja', null],
    ['Wypożycz sobie człowieka – Żywa Biblioteka', null],
    ['Nabór prac do antologii', 'nabór lub konkurs'], ['CZYTANIE NA 4 ŁAPY konkurs fotograficzny', 'nabór lub konkurs'],
    ['Finał konkursu Czytanie na 4 łapy!', null], ['Gala: konkurs poetycki', null],
    ['Webinar o książkach', 'tylko online'], ['Spotkanie online z autorką', 'tylko online'],
    ['Oliwska z Klimatem: Spotkanie offline', null], ['Bezpieczeństwo online – wykład', null],
    ['Skrócone godziny działania Biblioteki na Grobli', 'komunikat'], ['Godziny otwarcia wyobraźni – warsztaty', null],
  ]) assert.equal(reason(title), expected, title);

  const cancelled = parseEventPage(fixture('event-odwolane.html'));
  assert.equal(exclusionReason('Spotkanie', cancelled, NOW), 'odwołane', 'tytuł ze strony szczegółów');

  const inText = (body) => exclusionReason('Wieczór z książką', parseEventPage(eventHtml({ title: 'Wieczór z książką', body })), NOW);
  for (const [body, expected] of [
    ['<p>Spotkanie zostało odwołane.</p>', 'odwołane'], ['<p>Spotkanie 9 grudnia zostało odwołane.</p>', null],
    ['<p>Zapisy zakończone.</p>', 'brak miejsc lub koniec zapisów'], ['<p>Liczba miejsc ograniczona, zapisy online.</p>', null],
    ['<p>Spotkanie odbędzie się online.</p>', 'tylko online'],
    ['<p>Spotkanie odbędzie się online i stacjonarnie.</p>', null],
    ['<p>Miejsce: Sopot, ul. Morska 1</p>', 'inna miejscowość'], ['<p>Miejsce: 81-001 Gdynia</p>', 'inna miejscowość'],
    ['<p>Autor mieszka w Sopocie. Partner: Biblioteka w Tczewie.</p>', null],
  ]) assert.equal(inText(body), expected, body);
});

test('brak miejsc w innym terminie nie usuwa wydarzenia; miejsce bez linku wynika z tytułu', () => {
  const page = parseEventPage(fixture('event-kamishibai.html'));
  assert.equal(exclusionReason(page.title, page, NOW), null);
  const moved = { ...page, date: '2026-12-11' };
  assert.equal(exclusionReason(page.title, moved, NOW), 'brak miejsc lub koniec zapisów');

  const { events } = run({
    boxes: [{ slug: 'k', title: page.title, date: '07.12.2026' }],
    events: { k: fixture('event-kamishibai.html') },
    branches: { ...TEST_BRANCHES, 'biblioteka-babie-lato': branchHtml({ title: 'Biblioteka Babie Lato', address: 'ul. Opolska 3 80-395 Gdańsk Przymorze' }) },
  });
  assert.equal(events[0].start, '2026-12-07T17:00:00+01:00');
  assert.equal(events[0].venueName, 'Biblioteka Babie Lato');
  assert.equal(events[0].address, 'ul. Opolska 3, 80-395 Gdańsk');
  assert.deepEqual(events[0].tags, []);
});

test('termin: lista, strona szczegółów, sprzeczności i zakres godzin', () => {
  const dates = (page, box) => {
    const { start, end, dateStart, dateEnd } = oneEvent(page, box);
    return [start, end, dateStart, dateEnd];
  };
  assert.deepEqual(dates({}), ['2026-12-02T17:00:00+01:00', null, '2026-12-02', null]);
  assert.deepEqual(dates({ date: '03.12.2026', time: '18.30' }), ['2026-12-03T18:30:00+01:00', null, '2026-12-03', null],
    'pełne pola strony wygrywają z listą');
  assert.deepEqual(dates({ time: '' }), [null, null, '2026-12-02', null], 'godzina tylko na liście');
  assert.deepEqual(dates({ date: '03.12.2026', time: 'po 17' }), [null, null, '2026-12-03', null]);
  assert.deepEqual(dates({ date: '', time: '18:00' }), [null, null, '2026-12-02', null], 'strona bez daty');
  assert.deepEqual(dates({ time: '00:00' }), [null, null, '2026-12-02', null]);
  assert.deepEqual(dates({ end: '04/12/2026' }), ['2026-12-02T17:00:00+01:00', null, '2026-12-02', '2026-12-04']);
  assert.deepEqual(dates({ end: '01/12/2026' })[3], null, 'koniec przed początkiem');
  assert.deepEqual(dates({ time: '9.00-15.00', end: '04/12/2026' }).slice(0, 2), ['2026-12-02T09:00:00+01:00', null]);
  assert.equal(parseTime('15.00-9.00'), null);
  assert.equal(parseTime('25:00') && oneEvent({ time: '25:00' }).start, null);

  const games = run({
    boxes: [{ slug: 'p', title: 'Planszówki', date: '05.12.2026', time: '9.00-15.00' }],
    events: { p: fixture('event-planszowki.html') },
    branches: { 'biblioteka-ratuszowa': fixture('place-ratuszowa.html') },
  }).events[0];
  assert.equal(games.start, '2026-12-05T09:00:00+01:00');
  assert.equal(games.end, '2026-12-05T15:00:00+01:00');
  assert.equal(games.dateEnd, '2026-12-05');
  assert.deepEqual(games.audience, ['dzieci', 'młodzież']);
});

test('bez strony szczegółów zostają tylko pewne dane z listy', () => {
  const { events: [item] } = run({ boxes: [{ slug: 'a', title: 'Koncert w Bibliotece Oliwskiej' }], events: { a: null } });
  assert.equal(item.title, 'Koncert w Bibliotece Oliwskiej');
  assert.equal(item.start, '2026-12-02T17:00:00+01:00');
  assert.equal(item.source.url, event('a'));
  for (const field of ['description', 'venueName', 'address', 'lat', 'phone', 'indoor', 'dateEnd', 'end']) {
    assert.equal(item[field], null, field);
  }
  assert.deepEqual(item.audience, []);
  assert.equal(item.price.free, null);
});

test('miejsce: filia tylko wtedy, gdy strona nie wskazuje innego', () => {
  const venue = (page) => oneEvent(page).venueName;
  assert.equal(venue({}), 'Biblioteka Testowa');
  assert.equal(venue({ body: '<p>📍 Testowa 1</p>' }), 'Biblioteka Testowa');
  assert.equal(venue({ body: '<p>W 1980 roku autor uczył w szkole. Zapraszamy do Biblioteki Testowej.</p>' }), 'Biblioteka Testowa');
  for (const page of [
    { branches: [] }, { branches: ['biblioteka-testowa', 'biblioteka-oliwska'] }, { branches: ['nieznana'] },
    { body: '<p>Spotykamy się, ul. Długa 5</p>' }, { body: '<p>Miejsce: Dom Kultury</p>' },
    { body: '<p>Zapraszamy do parku Oliwskiego.</p>' }, { title: 'Spacer po Oruni' },
    { body: '<p>Spotkanie w muzeum.</p>' }, { body: '<p>Będziemy też w Bibliotece Oliwskiej.</p>' },
    { body: '<p>Zbiórka przed ratuszem.</p>' },
  ]) {
    const item = oneEvent(page);
    assert.deepEqual([item.venueName, item.address, item.lat], [null, null, null], JSON.stringify(page));
  }
});

test('odbiorcy tylko z etykiet, cena tylko ze zdania o udziale', () => {
  const labels = ['Wydarzenia dla dzieci', 'Wydarzenia dla rodzin', 'Wydarzenia literackie', 'Inne'];
  assert.deepEqual(oneEvent({ labels }).audience, ['dzieci', 'rodziny']);
  assert.deepEqual(oneEvent({ body: '<p>Dla dzieci i seniorów.</p>' }).audience, []);

  const price = (body) => {
    const { free, min, max } = oneEvent({ body }).price;
    return [free, min, max];
  };
  for (const body of ['<p>Wstęp wolny!</p>', '<p>Zajęcia są bezpłatne.</p>', '<p>💰 Bezpłatnie</p>', '<p>Zapraszamy. Wstęp jest wolny.</p>']) {
    assert.deepEqual(price(body), [true, 0, 0], body);
  }
  assert.deepEqual(price('<p>Wstęp: 20 zł</p>'), [false, 20, 20]);
  for (const body of [
    '', '<p>Bezpłatny internet.</p>', '<p>Bezpłatnie</p>', '<p>Bezpłatne zapisy.</p>', '<p>Karta biblioteczna jest bezpłatna.</p>',
    '<p>Wstęp wolny dla dzieci.</p>', '<p>Wstęp wolny. Koszt materiałów: 20 zł.</p>',
    '<p>Wstęp wolny.</p><p>Wstęp: 20 zł</p>', '<p>Udział w konkursie jest bezpłatny.</p>', '<p>Do wygrania 500 zł.</p>',
  ]) assert.equal(price(body)[0], null, body);
  assert.equal(
    oneEvent({ body: '<p>Wstęp wolny, obowiązują zapisy telefoniczne 58 556 18 13 lub mailowe</p>' }).price.raw,
    'Wstęp wolny, obowiązują zapisy telefoniczne lub mailowe',
  );
});

test('opis jest krótki, a w wyniku nie ma kontaktów ani nazwisk pracowników', () => {
  const describe = (body, intro = '') => oneEvent({ body, intro }).description;
  assert.equal(describe('<p>Pierwsze zdanie. Drugie.</p>', 'Wstęp do opisu.'), 'Wstęp do opisu. Pierwsze zdanie. Drugie.');
  assert.equal(describe('<p>Reportaż „Delta. Przez Żuławy” prof. A. Nowaka.</p>'), 'Reportaż „Delta. Przez Żuławy” prof. A. Nowaka.');
  assert.equal(describe('<p>Róża prowadzi swoją kawiarenkę. Jest szczęśliwa.</p>'), 'Róża prowadzi swoją kawiarenkę. Jest szczęśliwa.');
  assert.equal(describe(''), null);
  const long = describe(`<p>${'bardzo długie słowa '.repeat(30)}</p>`);
  assert.ok(long.length <= 300 && /\p{L}…$/u.test(long), long);
  assert.equal(describe(`<p>Krótkie zdanie. ${'A'.repeat(290)}.</p>`), 'Krótkie zdanie.');

  const body = `<p>Opis.</p><p>Prowadząca: Anna Przykładowa.</p><p>Zajęcia prowadzi Anna Przykładowa.</p>
    <p>Zapisy: tel. 501 502 503, anna@example.test</p><p>Telefon 58 111-22-33</p>
    <p>Kierowniczka Anna Przykładowa</p><p>Zapisy: <span id="eeb-1">*protected email*</span></p>
    <script>decodeURIComponent("anna%40example.test")</script><p>https://example.test/formularz</p>`;
  const items = adapter.parse(makePayload({
    boxes: [{ slug: 'a', title: 'Spotkanie' }], events: { a: eventHtml({ body }) },
  }), { now: NOW }).map(normalize);
  assert.equal(items[0].description, 'Opis.');
  const output = JSON.stringify(items);
  for (const text of ['Przykładow', 'Janina', 'example.test', 'protected', '501', 'decodeURI']) {
    assert.ok(!output.includes(text), text);
  }
  assert.deepEqual([...new Set(items.map(({ phone }) => phone))], [null, '58 111 22 33']);
});

test('błąd krytyczny, ucięta strona i nowy układ to błędy', () => {
  assert.throws(() => parseListPage(CRITICAL, LIST), /błąd krytyczny/);
  assert.throws(() => parseEventPage(CRITICAL), /błąd krytyczny/);
  assert.throws(() => parseBranchPage(CRITICAL), /błąd krytyczny/);
  const partial = listHtml([{ slug: 'a', title: 'A' }]).replace('</body>', 'There has been a critical error</body>');
  assert.throws(() => parseListPage(partial, LIST), /błąd krytyczny/);
  assert.equal(parseListPage(listHtml([{ slug: 'a', title: 'Myślenie krytyczne – warsztaty' }]), LIST).boxes.length, 1);

  assert.throws(() => parseListPage(fixture('list.html').slice(0, 5000), LIST), /niepełna strona/);
  assert.throws(() => parseBranchPage(fixture('place-ratuszowa.html').slice(0, 4000)), /niepełna strona/);
  assert.throws(() => parseListPage(wrap('<p>Brak wydarzeń</p>'), LIST), /nie rozpoznano pozycji/);
  assert.throws(() => parseListPage(listHtml([{ slug: 'a', title: 'A', date: 'jutro' }]), LIST), /nie rozpoznano pozycji/);
  assert.throws(() => parseEventPage(wrap('<h1>Tytuł</h1>')), /nie rozpoznano strony wydarzenia/);
  assert.throws(() => parseBranchPage(wrap('<h1>Filia</h1>')), /nie rozpoznano strony filii/);

  const boxes = [{ slug: 'a', title: 'A' }];
  const more = `<a href="${LIST}?paged1=2&amp;paged2=1">2</a>`;
  assert.throws(() => parseListPage(listHtml(boxes, { extra: more }), LIST), /brak linku do następnej strony/);
  assert.throws(() => parseListPage(listHtml(boxes, { next: 1 }), LIST), /nieoczekiwany link/);
  const foreign = '<a class="next page-numbers" href="https://zly.example/?paged1=2"></a>';
  assert.throws(() => parseListPage(listHtml(boxes, { extra: foreign }), LIST), /nieoczekiwany link/);

  assert.throws(() => adapter.parse({ ...makePayload(), listPages: [] }, { now: NOW }), /brak listy/);
  const unfinished = { ...makePayload(), listPages: [{ url: LIST, html: listHtml(boxes, { next: 2 }) }] };
  assert.throws(() => adapter.parse(unfinished, { now: NOW }), /więcej niż 1 stron/);
});

test('nowy układ stron filii nie daje pozornie poprawnych danych', () => {
  const withBox = (title) => branchHtml({ title, extra: boxHtml({ slug: 'x', title: 'Spotkanie' }) });
  assert.equal(Object.keys(run({ branches: numberedBranches(12, withBox) }).hours).length, 12);
  assert.throws(() => run({ branches: numberedBranches(12) }), /nie widać też komunikatów/);
  const withoutDays = (title) => withBox(title).replaceAll('days-row', 'row');
  assert.throws(() => run({ branches: numberedBranches(12, withoutDays) }), /zbyt wielu stron filii/);
});

test('fetch: kolejność, strony listy, powtórzenia i czas życia w cache', async () => {
  const soon = { slug: 'a', title: 'Spotkanie' };
  const lastDay = { slug: 'b', title: 'Koncert', date: '07.12.2026' };
  const later = { slug: 'c', title: 'Wykład', date: '08.12.2026' };
  const cancelled = { slug: 'd', title: 'ODWOŁANE. Koncert' };
  const notice = { slug: 'n', title: 'Skrócone godziny działania Biblioteki na Grobli', date: '20.12.2026' };
  const second = `${LIST}?paged1=2&paged2=1`;
  const hidden = { slug: 'ukryty', title: 'Zmiana godzin otwarcia', date: '30.11.2026' };
  const ended = { slug: 'dawny', title: 'Zmiana godzin otwarcia', date: '01.11.2026 – 02.11.2026' };
  const branches = {
    ...TEST_BRANCHES,
    'biblioteka-testowa': branchHtml({ title: 'Biblioteka Testowa', extra: boxHtml(hidden) + boxHtml(ended) }),
  };
  const http = fakeHttp(makeSite({
    boxes: [soon, lastDay, later, cancelled, notice],
    branches,
    pages: {
      [LIST]: listHtml([soon, lastDay, cancelled], { next: 2 }),
      [second]: listHtml([soon, later, notice]),
      [event('ukryty')]: eventHtml({ title: hidden.title, date: hidden.date }),
    },
  }));
  const items = (await adapter.fetch({ http, now: NOW })).map(normalize);

  const hour = 3600_000;
  assert.deepEqual(http.calls, [
    { url: LIST, ttlMs: 0 }, { url: second, ttlMs: 0 }, { url: SITEMAP, ttlMs: 24 * hour },
    ...Object.keys(branches).map((slug) => ({ url: branch(slug), ttlMs: 24 * hour })),
    ...['n', 'ukryty', 'a', 'b'].map((slug) => ({ url: event(slug), ttlMs: 12 * hour })),
  ]);
  assert.deepEqual(items.filter(({ kind }) => kind === 'event').map(({ title }) => title), ['Spotkanie', 'Koncert', 'Wykład']);
  assert.deepEqual(items.filter(({ openingHours }) => openingHours).map(({ title }) => title), ['Biblioteka Oliwska'],
    'komunikat tylko na stronie filii też działa');
});

test('fetch: limit stron listy', async () => {
  const url = (page) => (page === 1 ? LIST : `${LIST}?paged1=${page}&paged2=1`);
  const pagesUpTo = (count) => Object.fromEntries(Array.from({ length: count }, (_, i) => [
    url(i + 1),
    listHtml([{ slug: `e${i}`, title: 'Wykład', date: '20.12.2026' }], { next: i + 1 < count ? i + 2 : null }),
  ]));
  const full = fakeHttp(makeSite({ boxes: [], pages: pagesUpTo(15) }));
  assert.equal((await adapter.fetch({ http: full, now: NOW })).length, 15 + 3);

  const tooLong = fakeHttp(makeSite({ boxes: [], pages: pagesUpTo(16) }));
  await assert.rejects(adapter.fetch({ http: tooLong, now: NOW }), /więcej niż 15 stron/);
  assert.equal(tooLong.calls.length, 15);
});

test('fetch: błąd listy lub sitemapy przerywa, błąd pojedynczej strony nie', async () => {
  const second = `${LIST}?paged1=2&paged2=1`;
  const boxes = [{ slug: 'a', title: 'Spotkanie' }];
  const load = (pages) => adapter.fetch({ http: fakeHttp(makeSite({ boxes, pages })), now: NOW });

  await assert.rejects(load({ [LIST]: http500() }), { upstreamStatus: 500 });
  await assert.rejects(load({ [LIST]: listHtml(boxes, { next: 2 }), [second]: http500() }), { upstreamStatus: 500 });
  await assert.rejects(load({ [LIST]: listHtml(boxes, { next: 2 }), [second]: CRITICAL }), /błąd krytyczny/);
  await assert.rejects(load({ [LIST]: { url: `${HOST}/`, text: listHtml(boxes) } }), /przekierowanie/);
  await assert.rejects(load({ [SITEMAP]: http500() }), { upstreamStatus: 500 });
  await assert.rejects(load({ [SITEMAP]: CRITICAL }), /sitemapa/);

  for (const failure of [http500(), CRITICAL, new HttpError('TIMEOUT', 'x'), { url: `${HOST}/`, text: eventHtml({}) }]) {
    const items = await load({ [event('a')]: failure });
    assert.equal(items[0].title, 'Spotkanie');
    assert.equal(normalize(items[0]).description, null);
  }
  for (const failure of [http500(), CRITICAL, { url: `${HOST}/filia/`, text: branchHtml({ title: 'Lista' }) }]) {
    const places = (await load({ [branch('biblioteka-oliwska')]: failure })).filter(({ kind }) => kind === 'place');
    assert.deepEqual(places.map(({ title }) => title), ['Biblioteka Testowa', 'Biblioteka na Grobli']);
  }
});

test('fetch: zbyt wiele błędów przerywa od razu, a odmowa przy pierwszej', async () => {
  const withBox = (title) => branchHtml({ title, extra: boxHtml({ slug: 'x', title: 'Spotkanie' }) });
  const branches = numberedBranches(32, withBox);
  // Co druga strona z błędem, więc nie ma trzech błędów z rzędu.
  const failing = (count) => Object.fromEntries(
    Object.keys(branches).filter((_, i) => i % 2 === 0).slice(0, count).map((slug) => [branch(slug), http500()]),
  );
  const tolerated = fakeHttp(makeSite({ branches, pages: failing(8) }));
  const items = await adapter.fetch({ http: tolerated, now: NOW });
  assert.equal(items.filter(({ kind }) => kind === 'place').length, 24);

  const broken = fakeHttp(makeSite({ branches, pages: failing(9) }));
  await assert.rejects(adapter.fetch({ http: broken, now: NOW }), /zbyt wielu stron filii \(9 z 32\)/);
  assert.equal(broken.calls.length, 2 + 17);

  const boxes = ['a', 'b', 'c', 'd', 'e'].map((slug) => ({ slug, title: 'Spotkanie' }));
  const noEvents = Object.fromEntries(['a', 'b', 'd', 'e'].map((slug) => [event(slug), http500()]));
  const events = fakeHttp(makeSite({ boxes, pages: noEvents }));
  await assert.rejects(adapter.fetch({ http: events, now: NOW }), /zbyt wielu stron wydarzeń \(4 z 5\)/);

  for (const refusal of [
    ...[401, 403].map((upstreamStatus) => new HttpError('HTTP_STATUS', 'odmowa', { upstreamStatus })),
    new RobotsDisallowedError('wbpg.org.pl/filia/x/'),
  ]) {
    const http = fakeHttp(makeSite({ pages: { [branch('biblioteka-testowa')]: refusal } }));
    await assert.rejects(adapter.fetch({ http, now: NOW }), refusal);
    assert.equal(http.calls.length, 3);
  }
  for (const slowDown of [
    new HttpError('HTTP_STATUS', 'odmowa', { upstreamStatus: 429 }),
    new HttpError('HTTP_STATUS', 'przerwa', { upstreamStatus: 503, retryAfterMs: 30_000 }),
    new HttpError('HOST_PAUSED', 'przerwa'),
  ]) {
    const http = fakeHttp(makeSite({ pages: { [branch('biblioteka-testowa')]: slowDown } }));
    await assert.rejects(adapter.fetch({ http, now: NOW }), (err) => (
      err instanceof OverloadError && /poprosił o przerwę/.test(err.message) && err.cause === slowDown
    ));
    assert.equal(http.calls.length, 3);
  }
});

test('fetch: każde zapytanie ma odstęp 3 s, najwyżej 1 ponowienie i nic po 429', async () => {
  const fake = fakeHttp(makeSite());
  await adapter.fetch({ http: fake, now: NOW });
  const ignored = { ttlMs: undefined, onAttempt: undefined, cacheIf: undefined };
  for (const options of fake.options) assert.deepEqual({ ...options, ...ignored }, { ...REQUEST_OPTIONS, ...ignored });

  const { http, calls, urls } = realHttp(makeSite({ pages: { [event('a')]: status(500) } }));
  const items = await adapter.fetch({ http, now: NOW });
  assert.equal(items[0].title, 'Spotkanie', 'jedna nieudana strona wydarzenia nie przerywa');
  assert.equal(urls().filter((url) => url === event('a')).length, 2);
  for (let i = 1; i < calls.length; i += 1) assert.ok(calls[i].at - calls[i - 1].at >= 3000, calls[i].url);
});

const withEvent = (title) => branchHtml({ title, extra: boxHtml({ slug: 'x', title: 'Spotkanie' }) });

test('fetch: 3 kolejne strony z błędem serwera przerywają, a strona z cache nie przerywa serii', async () => {
  const branches = numberedBranches(32, withEvent);
  const site = (pages) => makeSite({ branches, pages });
  const [b0, b1, b2, b3] = Object.keys(branches).map(branch);
  const timeout = new HttpError('TIMEOUT', 'x');
  const cached = { cached: true, text: branches['biblioteka-2'] };

  const tolerated = fakeHttp(site({ [b0]: http500(), [b1]: timeout, [b3]: http500() }));
  assert.equal((await adapter.fetch({ http: tolerated, now: NOW })).filter(({ kind }) => kind === 'place').length, 29);

  const hidden = fakeHttp(site({ [b0]: http500(), [b1]: timeout, [b2]: cached, [b3]: http500() }));
  await assert.rejects(adapter.fetch({ http: hidden, now: NOW }), (err) => (
    err instanceof OverloadError && /3 kolejnych stronach/.test(err.message)
  ));
  assert.equal(hidden.calls.at(-1).url, b3, 'po przerwaniu nie ma kolejnych zapytań');
});

test('fetch: 10 odpowiedzi 5xx łącznie przerywa, także gdy ponowienie się udało', async () => {
  const branches = numberedBranches(32, withEvent);
  const flaky = Object.fromEntries(Object.entries(branches).map(([slug, html]) => [branch(slug), [status(500), html]]));
  const { http, urls } = realHttp(makeSite({ branches, pages: flaky }));
  await assert.rejects(adapter.fetch({ http, now: NOW }), (err) => (
    err instanceof OverloadError && /10 odpowiedziach z błędem 5xx/.test(err.message)
  ));
  // robots.txt, lista, sitemapa, 9 filii po 2 próby i pierwsza próba dziesiątej, bez ponowienia.
  assert.equal(urls().length, 3 + 9 * 2 + 1);
  assert.equal(urls().at(-1), branch('biblioteka-9'));
});

test('fetch: Retry-After i 429 przerywają od razu, bez ponowienia i kolejnych zapytań', async () => {
  for (const answer of [status(503, { 'retry-after': '30' }), status(429)]) {
    const { http, urls } = realHttp(makeSite({ pages: { [branch('biblioteka-testowa')]: [answer, text('ok')] } }));
    await assert.rejects(adapter.fetch({ http, now: NOW }), (err) => (
      err instanceof OverloadError && /poprosił o przerwę/.test(err.message)
    ));
    assert.deepEqual(urls().slice(-1), [branch('biblioteka-testowa')]);
    assert.equal(urls().filter((url) => url === branch('biblioteka-testowa')).length, 1);
  }
});

test('fetch: łańcuch przekierowań przerywa pobieranie', async () => {
  const hop = (n) => `${HOST}/x${n}/`;
  const chain = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [hop(n), redirect(hop(n + 1))]));
  const { http, urls } = realHttp(makeSite({ pages: { ...chain, [branch('biblioteka-testowa')]: redirect(hop(1)) } }));
  await assert.rejects(adapter.fetch({ http, now: NOW }), /zbyt wielu zapytań/);
  // Strona filii i 4 przekierowania; dalej już nie pytamy.
  assert.equal(urls().at(-1), hop(4));
});

test('fetch: wolny serwer — po 10 minutach nie zaczyna nowych zapytań, całość trwa < 15 min', async () => {
  // 60 filii po 15 s to więcej niż 10 minut.
  const branches = numberedBranches(60, withEvent);
  const { http, time, calls } = realHttp(makeSite({ branches }), { delayMs: 15_000 });
  const startedAt = time.clock();
  await assert.rejects(adapter.fetch({ http, now: NOW, clock: time.clock }), (err) => (
    err instanceof OverloadError && /minęło 10 min/.test(err.message)
  ));
  assert.ok(calls.at(-1).at - startedAt < 10 * 60_000);
  assert.ok(time.clock() - startedAt < 15 * 60_000);
});

test('fetch: strona z błędem krytycznym nie zostaje w cache (PLAN 8b)', async () => {
  const site = makeSite({ pages: { [event('a')]: [CRITICAL, eventHtml({ title: 'Spotkanie' })] } });
  const { http, urls } = realHttp(site);
  const first = await adapter.fetch({ http, now: NOW });
  assert.equal(normalize(first[0]).description, null, 'pierwsza odpowiedź to błąd');
  await adapter.fetch({ http, now: NOW });
  assert.equal(urls().filter((url) => url === event('a')).length, 2, 'drugi raz strona jest pobierana od nowa');
  // Dobra strona zostaje w cache (12 h), a filie i sitemapa (24 h) nie są pobierane drugi raz.
  await adapter.fetch({ http, now: NOW });
  assert.equal(urls().filter((url) => url === event('a')).length, 2);
  assert.equal(urls().filter((url) => url === SITEMAP).length, 1);
});
