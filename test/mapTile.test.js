/**
 * Zakładka „Mapa”: krótki opis ze źródła, fakty i działanie kafelka punktu, kolejność listy.
 * Wydarzenia poniżej są zmyślone i nie mogą trafić do API ani do data/.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { pointsFirst } from '../public/js/facts.js';
import { installFakeDom } from './fakeDom.js';
import { makeActivity } from './helpers.js';

let uninstall;
let ui;

before(async () => {
  uninstall = installFakeDom();
  // Region komunikatów dla czytnika (w aplikacji jest w index.html).
  const liveRegion = globalThis.document.createElement('p');
  liveRegion.setAttribute('id', 'live-region');
  globalThis.document.body.append(liveRegion);
  ui = await import('../public/js/ui/mapTile.js');
});

after(() => uninstall());

const CONTEXT = {
  range: { date: '2026-12-05', dateTo: null },
  today: '2026-12-02',
  hasStart: false,
  isSaved: () => false,
  onSave: () => ['saving.saved'],
  onOpenCalendar: () => {},
};

const keydown = (key) => Object.assign(new Event('keydown'), { key });

// --- Fakty ---

test('kafelek: brakujące pola to „brak danych”, a nieznana cena nie jest darmowa', () => {
  const activity = makeActivity({ dateStart: null });
  const facts = ui.tileFacts(activity, CONTEXT, 'pl');
  assert.deepEqual(facts.map(({ name }) => name), ['when', 'where', 'price']);
  for (const fact of facts) {
    assert.equal(fact.isKnown, false, fact.name);
    assert.equal(fact.text, 'brak danych', fact.name);
  }
  assert.doesNotMatch(facts.find(({ name }) => name === 'price').text, /bezpł|za darmo/i);

  const paid = ui.tileFacts(makeActivity({ price: { free: false } }), CONTEXT, 'pl').find(({ name }) => name === 'price');
  assert.equal(paid.isKnown, true);
  assert.doesNotMatch(paid.text, /bezpł/);
});

test('kafelek: tylko nazwa miejsca, a dojazd tylko jako „ok. X min” i tylko ze startem', () => {
  const activity = makeActivity({ venueName: 'Sala A', address: 'ul. Testowa 1', walkMin: 12, distanceKm: 0.9 });
  const without = ui.tileFacts(activity, CONTEXT, 'pl');
  assert.equal(without.find(({ name }) => name === 'where').text, 'Sala A');
  assert.equal(without.find(({ name }) => name === 'where').isSource, true);
  assert.equal(without.some(({ name }) => name === 'distance'), false);
  // Bez nazwy miejsca zostaje adres.
  assert.equal(ui.tileFacts(makeActivity({ address: 'ul. Testowa 1' }), CONTEXT, 'pl')[1].text, 'ul. Testowa 1');

  const withStart = ui.tileFacts(activity, { ...CONTEXT, hasStart: true }, 'pl');
  assert.equal(withStart.find(({ name }) => name === 'distance').text, 'ok. 12 min pieszo');
});

// --- Kolejność w panelu ---

test('panel: najpierw pozycje z punktem na mapie, na końcu te bez miejsca', () => {
  const a = makeActivity({ id: 'a' });
  const b = makeActivity({ id: 'b', lat: 54.35, lon: 18.65 });
  const c = makeActivity({ id: 'c' });
  const d = makeActivity({ id: 'd', lat: 54.4, lon: 18.6 });
  assert.deepEqual(pointsFirst([a, b, c, d]).map(({ id }) => id), ['b', 'd', 'a', 'c']);
  assert.deepEqual(pointsFirst([]), []);
});

// --- Działanie kafelka ---

function createTile(events) {
  return ui.createMapTile({
    context: () => CONTEXT,
    onShowInList: (id) => events.push(['list', id]),
    onClose: (options) => events.push(['close', options]),
    onChange: (id) => events.push(['change', id]),
  });
}

test('kafelek: mało tekstu, fokus na nagłówku, „Szczegóły” otwiera listę, a Esc zamyka', () => {
  const events = [];
  const tile = createTile(events);
  globalThis.document.body.append(tile.element);
  assert.equal(tile.isOpen(), false);

  const item = makeActivity({
    id: 'jeden',
    title: 'Koncert kolęd | cykl zimowy',
    description: 'Wieczór kolęd w sali. Bilety w kasie.',
    venueName: 'Sala A',
    address: 'ul. Testowa 1',
    lat: 54.35,
    lon: 18.65,
  });
  tile.open([item]);
  assert.equal(tile.isOpen(), true);
  assert.equal(tile.currentId(), 'jeden');
  assert.equal(globalThis.document.activeElement, tile.element.querySelector('h3'));

  const text = tile.element.textContent;
  assert.doesNotMatch(text, /null|undefined/);
  assert.match(text, /Koncert kolęd/);
  // Tylko najważniejsze: bez opisu, adresu i linku do źródła (są w szczegółach na liście).
  assert.doesNotMatch(text, /Wieczór|ul\. Testowa/);
  assert.equal(tile.element.querySelector('a'), null);
  assert.equal(tile.element.querySelectorAll('li').length, 3);
  // Jedno miejsce, jedna pozycja: bez strzałek.
  assert.equal(tile.element.querySelector('.map-tile__pager'), null);

  const buttons = tile.element.querySelectorAll('button');
  assert.ok(buttons.some((button) => button.textContent.includes('Dodaj do kalendarza')));
  buttons.find((button) => button.textContent.includes('Szczegóły')).click();
  assert.deepEqual(events.at(-1), ['list', 'jeden']);

  tile.element.dispatchEvent(keydown('Escape'));
  assert.equal(tile.isOpen(), false);
  assert.deepEqual(events.at(-1), ['close', { returnFocus: true, id: 'jeden' }]);
});

test('kafelek: kilka pozycji w jednym miejscu ma strzałki przy „gdzie”', () => {
  const events = [];
  const tile = createTile(events);
  const first = makeActivity({ id: 'p1', title: 'Pierwsze', venueName: 'Dom Kultury', lat: 54.35, lon: 18.65 });
  const second = makeActivity({ id: 'p2', title: 'Drugie', venueName: 'Dom Kultury', lat: 54.35, lon: 18.65 });
  tile.open([first, second], { id: 'p2', focus: false });

  assert.equal(tile.currentId(), 'p2');
  const pager = tile.element.querySelector('.map-tile__pager');
  assert.ok(pager, 'strzałki są widoczne');
  assert.equal(tile.element.querySelector('.map-tile__position').textContent, '2 z 2');
  assert.equal(tile.element.querySelectorAll('li').length, 3, 'tyle samo linii co przy jednej pozycji');
  assert.doesNotMatch(tile.element.textContent, /null|undefined/);

  const [, next] = pager.querySelectorAll('button');
  next.click();
  assert.equal(tile.currentId(), 'p1');
  assert.equal(tile.element.querySelector('.map-tile__position').textContent, '1 z 2');
  assert.deepEqual(events.at(-1), ['change', 'p1']);

  // Zamknięcie bez oddawania fokusu (np. kliknięcie w pustą mapę).
  tile.close();
  assert.deepEqual(events.at(-1), ['close', { returnFocus: false, id: 'p1' }]);
  tile.close();
  assert.equal(events.filter(([name]) => name === 'close').length, 1, 'drugie zamknięcie niczego nie robi');
});
