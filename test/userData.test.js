/**
 * Profil, kalendarz i język zapisane na urządzeniu. Rekordy z `helpers.js` są zmyślone
 * i nie trafiają do API.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  eventsOnDay, finalDay, firstDay, parseEvents, sortEvents, toIcs, toSavedEvent,
} from '../public/js/calendar.js';
import { detectLanguage } from '../public/js/language.js';
import {
  applyProfile, EMPTY_PROFILE, parseProfile, SLOW_SPEED_KMH,
} from '../public/js/profile.js';
import { makeParams } from '../public/js/query.js';
import { parseSaved, state, update } from '../public/js/state.js';
import { addToCalendar } from '../public/js/ui/calendarButton.js';
import {
  clearUserData, loadUserData, removeEvent, saveEvent, saveProfile,
} from '../public/js/userData.js';
import { makeActivity } from './helpers.js';

const TODAY = '2026-12-01';
const ZASPA = { kind: 'district', id: 'zaspa', label: 'Zaspa', lat: 54.39, lon: 18.6 };
const OLIWA = { ...ZASPA, id: 'oliwa', label: 'Oliwa' };
const PROFILE = {
  start: ZASPA, budget: 20, interests: ['muzyka'], slow: true, stepFree: true, indoorOnly: true,
};

const makeEvent = (values = {}) => makeActivity({
  kind: 'event', start: null, end: null, dateStart: '2026-12-05', dateEnd: null, openingHours: null, ...values,
});

test('kalendarz: dzień obejmuje wydarzenia całodniowe, wielodniowe i przez północ', () => {
  const events = [
    makeEvent({ id: 'one', dateStart: '2026-12-03' }),
    makeEvent({ id: 'multi', dateStart: '2026-12-02', dateEnd: '2026-12-04' }),
    makeEvent({ id: 'timed', start: '2026-12-04T23:30:00+01:00', end: '2026-12-05T00:30:00+01:00', dateStart: null }),
  ];
  assert.deepEqual(eventsOnDay(events, '2026-12-02').map(({ id }) => id), ['multi']);
  assert.deepEqual(eventsOnDay(events, '2026-12-03').map(({ id }) => id), ['one', 'multi']);
  assert.deepEqual(eventsOnDay(events, '2026-12-04').map(({ id }) => id), ['multi', 'timed']);
  assert.deepEqual(eventsOnDay(events, '2026-12-05').map(({ id }) => id), ['timed']);
});

/** Pamięć przeglądarki na czas jednego testu. `blocked` udaje zablokowaną pamięć. */
function useStorage(t, { blocked = false, data = {} } = {}) {
  const items = new Map(Object.entries(data));
  const storage = { blocked };
  const guard = (action) => (...args) => {
    if (storage.blocked) throw new Error('SecurityError');
    return action(...args);
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: guard((key) => items.get(key) ?? null),
      setItem: guard((key, value) => items.set(key, value)),
      removeItem: guard((key) => items.delete(key)),
    },
  });
  update({ today: TODAY, profile: EMPTY_PROFILE, calendar: [] });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
    update({ profile: EMPTY_PROFILE, calendar: [] });
  });
  return { items, storage };
}

// --- Profil ---

test('profil: poprawny zapis wraca bez zmian, a niepoprawny jest pomijany w całości', () => {
  assert.deepEqual(parseProfile(JSON.stringify(PROFILE)), PROFILE);
  for (const broken of [
    null, '', '{', 'null', '5', '[]', '{}',
    ...[
      { budget: 35 }, { budget: '20' }, { interests: ['obce'] }, { interests: 'muzyka' }, { slow: 'tak' },
      { indoorOnly: undefined }, { start: { ...ZASPA, lat: 'x' } },
    ].map((patch) => JSON.stringify({ ...PROFILE, ...patch })),
  ]) assert.deepEqual(parseProfile(broken), EMPTY_PROFILE, String(broken));
});

test('profil nie przyjmuje położenia z GPS', () => {
  const start = { kind: 'location', id: null, label: null, lat: 54.39, lon: 18.6 };
  assert.deepEqual(parseProfile(JSON.stringify({ ...PROFILE, start })), EMPTY_PROFILE);
});

test('profil uzupełnia tylko braki i nie zmienia parametrów wejściowych', () => {
  const params = makeParams({ date: TODAY });
  const before = structuredClone(params);
  const { params: filled, profileUsed } = applyProfile(params, PROFILE);
  assert.equal(profileUsed, true);
  assert.deepEqual(filled, {
    ...params, start: ZASPA, budget: 20, interests: ['muzyka'],
    speedKmh: SLOW_SPEED_KMH, stepFree: true, indoorOnly: true,
  });
  assert.deepEqual(params, before);
  assert.deepEqual(applyProfile(params, EMPTY_PROFILE), { params, profileUsed: false });
});

test('pytanie i wybór na ekranie są ważniejsze niż profil, także „0 zł” i „bez limitu”', () => {
  const asked = makeParams({ start: OLIWA, budget: 0, interests: ['teatr'] });
  const { params } = applyProfile(asked, PROFILE);
  assert.deepEqual([params.start, params.budget, params.interests], [OLIWA, 0, ['teatr']]);

  // „Bez limitu” też ma `budget: null`, więc o tym, że padło w pytaniu, mówi tylko `stated`.
  assert.equal(applyProfile(makeParams({}), PROFILE, new Set(['budget'])).params.budget, null);
  assert.deepEqual(applyProfile(makeParams({}), PROFILE, new Set(['interests'])).params.interests, []);
});

test('zapis sesji przyjmuje tylko poprawne parametry bez profilu', () => {
  const query = (extra = {}) => ({
    id: 'a', params: makeParams({ date: TODAY }), notUnderstood: [], unclear: [], noDetails: false, ...extra,
  });
  const saved = (search) => JSON.stringify({
    version: 1, today: TODAY, form: { text: '', day: 'today', customDate: '', start: null }, pending: null, search,
  });
  assert.notEqual(parseSaved(saved(query())), null, 'starszy zapis');
  assert.notEqual(parseSaved(saved(query({ base: null }))), null);
  assert.notEqual(parseSaved(saved(query({ base: makeParams({ date: TODAY }) }))), null);
  assert.equal(parseSaved(saved(query({ base: { budget: 'x' } }))), null);
});

// --- Kalendarz ---

test('do kalendarza trafiają tylko fakty ze źródła, a braki zostają brakami', () => {
  const event = toSavedEvent(makeEvent({ venueName: null, address: null }), TODAY);
  assert.equal(event.dateStart, '2026-12-05');
  assert.deepEqual([event.start, event.end, event.venueName, event.address], [null, null, null, null]);
  assert.equal(event.savedOn, TODAY);
  assert.ok(!('price' in event) && !('description' in event));

  assert.equal(toSavedEvent(makeEvent({ kind: 'place' }), TODAY), null);
  assert.equal(toSavedEvent(makeEvent({ dateStart: null }), TODAY), null);
});

test('dzień wydarzenia liczymy w Warszawie', () => {
  // 23:30 UTC to już następny dzień w Warszawie.
  const event = toSavedEvent(makeEvent({ start: '2026-12-05T23:30:00Z', end: '2026-12-06T01:00:00Z' }), TODAY);
  assert.equal(firstDay(event), '2026-12-06');
  assert.equal(finalDay(event), '2026-12-06');
});

test('uszkodzony wpis nie usuwa poprawnych, a kolejność zależy od terminu', () => {
  const at = (id, dateStart) => ({ ...toSavedEvent(makeEvent({ dateStart }), TODAY), id });
  const [late, early] = [at('b', '2026-12-09'), at('a', '2026-12-03')];
  const broken = [null, 5, {}, { ...early, dateStart: '2026-99-99' }, {
    ...early, source: { name: 'x', url: 'javascript:alert(1)' },
  }];
  assert.deepEqual(parseEvents(JSON.stringify([late, ...broken, early])).map(({ id }) => id), ['a', 'b']);
  assert.deepEqual(sortEvents([late, early]).map(({ id }) => id), ['a', 'b']);
  for (const json of [null, '', '{', '{}', 'null']) assert.deepEqual(parseEvents(json), []);
});

test('plik .ics: cały dzień bez godziny, brak zmyślonego końca, znaki specjalne i długie wiersze', () => {
  const title = `Zażółć; gęślą, jaźń\nEND:VEVENT ${'ą'.repeat(80)}`;
  const allDay = { ...toSavedEvent(makeEvent({ dateEnd: '2026-12-06' }), TODAY), title };
  const timed = toSavedEvent(makeEvent({ start: '2026-12-05T18:00:00+01:00' }), TODAY);
  const ics = toIcs([allDay, timed], new Date('2026-12-01T10:00:00Z'));

  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/[^\r]\n/.test(ics), 'wiersze kończą się znakami CRLF');
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);

  const unfolded = ics.replaceAll('\r\n ', '');
  assert.ok(unfolded.includes('DTSTART;VALUE=DATE:20261205\r\nDTEND;VALUE=DATE:20261207\r\n'));
  assert.ok(unfolded.includes('SUMMARY:Zażółć\\; gęślą\\, jaźń\\nEND:VEVENT ą'));
  assert.ok(unfolded.includes('DTSTART:20261205T170000Z\r\nSUMMARY:'), 'bez DTEND');
  assert.equal(unfolded.split('\r\n').filter((line) => line === 'END:VEVENT').length, 2);
});

// --- Zapis w przeglądarce ---

test('zapis, ponowne wczytanie i usunięcie profilu oraz kalendarza', (t) => {
  const { items } = useStorage(t, { data: { 'inna-aplikacja': 'x', 'gdansk-na-dzis.lang': 'uk' } });
  const activity = makeEvent();
  assert.equal(saveProfile(PROFILE), true);
  assert.equal(saveEvent(activity), 'saved');
  assert.equal(saveEvent(activity), 'exists');
  assert.equal(saveEvent(makeEvent({ id: 'bez-daty', dateStart: null })), 'noDate');

  update({ profile: EMPTY_PROFILE, calendar: [] });
  loadUserData();
  assert.deepEqual(state.profile, PROFILE);
  assert.deepEqual(state.calendar.map(({ id }) => id), [activity.id]);

  assert.equal(removeEvent(activity.id), true);
  assert.deepEqual(state.calendar, []);
  assert.equal(saveEvent(activity), 'saved');
  assert.equal(clearUserData(), true);
  assert.deepEqual([state.profile, state.calendar], [EMPTY_PROFILE, []]);
  // Usuwamy tylko profil i kalendarz, a nie całą pamięć przeglądarki.
  assert.deepEqual([...items], [['inna-aplikacja', 'x'], ['gdansk-na-dzis.lang', 'uk']]);
});

test('wiek podaje się raz: zapis nie zmienia ani nie czyści kategorii, a usunięcie profilu tak', (t) => {
  useStorage(t);
  update({ profile: EMPTY_PROFILE });
  const adult = { ...EMPTY_PROFILE, ageGroup: 'dorośli', preferredName: 'Ala' };
  assert.equal(saveProfile(adult), true);
  assert.equal(saveProfile({ ...adult, ageGroup: 'seniorzy', budget: 20 }), true);
  assert.deepEqual([state.profile.ageGroup, state.profile.budget], ['dorośli', 20], 'inne pola się zapisują');
  saveProfile({ ...adult, ageGroup: null });
  assert.equal(state.profile.ageGroup, 'dorośli', 'pusty wiek nie czyści kategorii');
  update({ profile: EMPTY_PROFILE });
  loadUserData();
  assert.equal(state.profile.ageGroup, 'dorośli', 'w pamięci też zostaje pierwsza kategoria');

  assert.equal(clearUserData(), true);
  assert.equal(state.profile.ageGroup, null);
  assert.equal(saveProfile({ ...adult, ageGroup: 'młodzież' }), true);
  assert.equal(state.profile.ageGroup, 'młodzież', 'po usunięciu profilu można podać wiek od nowa');
});

test('zablokowana pamięć: aplikacja działa i nie udaje, że coś zapisała lub usunęła', (t) => {
  const { storage } = useStorage(t);
  const saved = makeEvent();
  saveProfile(PROFILE);
  saveEvent(saved);
  const { calendar } = state;

  storage.blocked = true;
  assert.equal(saveProfile(EMPTY_PROFILE), false);
  assert.equal(saveEvent(makeEvent({ id: 'nowe' })), 'failed');
  assert.equal(removeEvent(saved.id), false);
  assert.equal(clearUserData(), false);
  assert.deepEqual([state.profile, state.calendar], [PROFILE, calendar]);

  loadUserData();
  assert.deepEqual([state.profile, state.calendar], [EMPTY_PROFILE, []]);
});

test('„Dodaj do kalendarza” mówi, co naprawdę się stało', (t) => {
  const { storage } = useStorage(t);
  assert.deepEqual(addToCalendar(null), ['saving.selectFirst']);
  assert.deepEqual(state.calendar, []);
  assert.deepEqual(addToCalendar(makeEvent()), ['saving.saved']);
  assert.deepEqual(addToCalendar(makeEvent()), ['saving.exists']);
  assert.deepEqual(addToCalendar(makeEvent({ id: 'miejsce', kind: 'place' })), ['saving.noDate']);
  storage.blocked = true;
  assert.deepEqual(addToCalendar(makeEvent({ id: 'nowe' })), ['saving.failed']);
});

// --- Język ---

test('język: najpierw zapisany wybór, potem przeglądarka, a na końcu polski', () => {
  assert.equal(detectLanguage('en', ['uk-UA']), 'en');
  assert.equal(detectLanguage(null, ['de-DE', 'uk-UA', 'en']), 'uk');
  assert.equal(detectLanguage('xx', ['EN-us']), 'en');
  assert.equal(detectLanguage(null, ['de']), 'pl');
  assert.equal(detectLanguage(null, []), 'pl');
});
