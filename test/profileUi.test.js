/**
 * Strona „Mój profil” na atrapie DOM-u: pierwsze uruchomienie, zwykła edycja i znajomi.
 * Dzielnica i wydarzenie poniżej są zmyślone i nie mogą trafić do API ani do data/.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { installFakeDom } from './fakeDom.js';
import { makeActivity } from './helpers.js';

const DISTRICT = { id: 'testowo', name: 'Testowo', lat: 54.4, lon: 18.6 };
const PROFILE_KEY = 'sledz-gdansk.profile';

let uninstall;
let ui;
let agentEnabled = false;
/** Odpowiedź atrapy `/api/activities`: lista wydarzeń albo `null` dla błędu. */
let activities = [];
const requests = [];

before(async () => {
  uninstall = installFakeDom({ fetch: async (url) => {
    const address = String(url);
    requests.push(address);
    if (address.includes('/api/agent/config')) return Response.json({ enabled: agentEnabled });
    if (address.startsWith('/api/activities?')) {
      if (activities === null) return new Response('{}', { status: 500 });
      return Response.json({ items: activities, total: activities.length, params: ui.makeParams({ date: '2026-12-02' }) });
    }
    return new Response('{}', { status: 404 });
  } });
  const [page, friends, query, profile, state, userData, i18n] = await Promise.all([
    import('../public/js/ui/pages/profilePage.js'),
    import('../public/js/ui/pages/profileFriends.js'),
    import('../public/js/query.js'),
    import('../public/js/profile.js'),
    import('../public/js/state.js'),
    import('../public/js/userData.js'),
    import('../public/js/i18n.js'),
  ]);
  ui = { ...page, ...friends, ...query, ...profile, ...state, ...userData, ...i18n };
});

after(() => uninstall());

beforeEach(() => {
  agentEnabled = false;
  activities = [];
  requests.length = 0;
  localStorage.clear();
  ui.setLanguage('pl');
  ui.update({ profile: ui.EMPTY_PROFILE, districts: { status: 'ready', items: [DISTRICT] } });
});

const savedProfile = () => JSON.parse(localStorage.getItem(PROFILE_KEY));

const buttonWithText = (root, key) => root.querySelectorAll('button')
  .find((el) => el.textContent === ui.translate('pl', key)) ?? null;
/** Status samego profilu (ekran znajomych ma własny). */
const pageStatus = (element) => element.querySelector('.profile-view').querySelectorAll('.page-status').at(-1).textContent;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('pierwsze uruchomienie: profil pokazuje wiek i wybór „asystent” albo „ręcznie”, reszta czeka', () => {
  assert.equal(ui.needsSetup(ui.state.profile), true);
  const { element } = ui.createProfilePage();
  const content = element.querySelector('#profile-content');
  const manual = buttonWithText(element, 'setup.manual');

  assert.equal(element.querySelector('h2').textContent, 'Poznajmy się');
  assert.equal(element.querySelector('#profile-age').getAttribute('type'), 'number');
  assert.equal(content.hidden, true, 'imię, zainteresowania i dzielnica czekają na wybór');
  assert.equal(manual.hidden, false);
  assert.equal(manual.getAttribute('aria-expanded'), 'false');
  assert.equal(element.querySelector('#profile-ai-start').hidden, true, 'bez wieku 18+ nie ma rozmowy');
  assert.equal(element.querySelector('#profile-chat'), null, 'nie ma pola do wpisywania odpowiedzi');
  assert.equal(buttonWithText(element, 'setup.finish').hidden, true, 'zapis pojawia się po wyborze');
  assert.equal(buttonWithText(element, 'profile.clear').hidden, true);

  manual.click();
  assert.equal(content.hidden, false, '„Ustal profil ręcznie” odsłania resztę profilu');
  assert.equal(manual.hidden, true);
  assert.equal(globalThis.document.activeElement, element.querySelector('#profile-name'), 'fokus przechodzi do imienia');
  for (const id of ['profile-name', 'profile-interests', 'profile-district', 'profile-details']) {
    assert.ok(content.querySelector(`#${id}`), `${id} jest w profilu ręcznym`);
  }
  assert.equal(buttonWithText(element, 'setup.finish').hidden, false);
});

test('pierwsze uruchomienie: przycisk asystenta dopiero dla wieku 18+ i włączonego agenta', async () => {
  agentEnabled = true;
  const { element } = ui.createProfilePage();
  await tick();
  const start = element.querySelector('#profile-ai-start');
  const age = element.querySelector('#profile-age');

  assert.equal(start.hidden, true, 'bez wieku nie ma rozmowy');
  age.type('16');
  assert.equal(start.hidden, true, 'osoba niepełnoletnia ustala profil ręcznie');
  assert.equal(buttonWithText(element, 'setup.manual').hidden, false);
  age.type('34');
  assert.equal(start.hidden, false);
  assert.equal(buttonWithText(element, 'setup.manual').hidden, false, 'obok jest „Ustal profil ręcznie”');
});

test('pierwsze uruchomienie: „Zapisz profil” wymaga wieku i kończy konfigurację bez zapisu liczby lat', () => {
  const { element } = ui.createProfilePage();
  buttonWithText(element, 'setup.manual').click();
  const finish = buttonWithText(element, 'setup.finish');

  finish.click();
  assert.equal(ui.needsSetup(ui.state.profile), true, 'bez wieku nie kończymy');
  assert.equal(pageStatus(element), ui.translate('pl', 'setup.ageRequired'));

  element.querySelector('#profile-age').type('34');
  const name = element.querySelector('#profile-name');
  name.value = '  Ala  ';
  name.dispatchEvent(new Event('change'));
  element.querySelector('#profile-interests-0').pick();
  element.querySelector('#profile-district').pick(DISTRICT.id);
  finish.click();

  const saved = savedProfile();
  assert.equal(saved.setupComplete, true);
  assert.equal(saved.preferredName, 'Ala');
  assert.equal(saved.ageGroup, 'dorośli');
  assert.deepEqual(saved.interests, ['muzyka']);
  assert.equal(saved.start.id, DISTRICT.id);
  assert.ok(!JSON.stringify(saved).includes('34'), 'liczba lat nie trafia do profilu');
  assert.equal(element.querySelector('h2').textContent, 'Twój profil', 'po zapisie zwykły „Mój profil”');
  assert.equal(finish.hidden, true);
  assert.equal(buttonWithText(element, 'profile.clear').hidden, false);
  assert.equal(pageStatus(element), ui.translate('pl', 'profile.setupDone'));
});

test('wiek od 60 lat od razu pyta o tryb uproszczony, a odpowiedź trafia do profilu', () => {
  const { element } = ui.createProfilePage();
  const question = element.querySelector('#profile-age-simple-title').closest('.senior-simple');
  const age = element.querySelector('#profile-age');

  assert.equal(question.hidden, true);
  age.type('59');
  assert.equal(question.hidden, true, '59 lat to jeszcze nie senior');
  age.type('60');
  assert.equal(question.hidden, false, 'pytanie pojawia się od razu po wpisaniu wieku');
  assert.equal(question.getAttribute('role'), 'radiogroup');
  element.querySelector('#profile-age-simple-0').pick();
  assert.equal(savedProfile().simpleMode, true);
  assert.equal(savedProfile().ageGroup, 'seniorzy');
});

test('istniejący profil z setupComplete od razu widzi zwykły profil, a stary bez niego zaczyna od konfiguracji', () => {
  localStorage.setItem(PROFILE_KEY, JSON.stringify({
    start: null, budget: 50, interests: ['teatr'], slow: false, stepFree: false, indoorOnly: false,
    ageGroup: 'dorośli', preferredName: 'Ola', simpleMode: false, setupComplete: true, otherInterests: [],
  }));
  ui.loadUserData();
  assert.equal(ui.needsSetup(ui.state.profile), false);
  assert.equal(ui.state.profile.budget, 50, 'zapisany profil się nie gubi');
  const { element } = ui.createProfilePage();
  assert.equal(element.querySelector('#profile-content').hidden, false, 'bez bramki „ręcznie / asystent”');
  assert.equal(buttonWithText(element, 'setup.manual').hidden, true);

  localStorage.setItem(PROFILE_KEY, JSON.stringify({
    start: null, budget: null, interests: ['film'], slow: false, stepFree: false, indoorOnly: false,
  }));
  ui.loadUserData();
  assert.equal(ui.needsSetup(ui.state.profile), true);
  assert.deepEqual(ui.state.profile.interests, ['film'], 'stary profil zachowuje preferencje');
});

test('„Mój profil”: linijki rozwijają się, pokazują podsumowanie i zapisują zmianę', () => {
  ui.saveProfile({
    ...ui.EMPTY_PROFILE, ageGroup: 'dorośli', preferredName: 'Ala', setupComplete: true,
    interests: ['muzyka', 'teatr', 'film'],
  });
  const { element } = ui.createProfilePage();
  const interests = element.querySelector('#profile-interests');
  const value = (id) => element.querySelector(`#${id}`).querySelector('.choice-line__value').textContent;

  assert.equal(element.querySelector('#profile-name').value, 'Ala');
  assert.equal(element.querySelector('#profile-age').getAttribute('type'), 'number', 'wiek to liczba, a nie lista kategorii');
  assert.equal(element.querySelector('#profile-age-group').textContent, 'Kategoria wieku: Dorośli');
  assert.equal(value('profile-interests'), 'Muzyka, Teatr i jeszcze 1');
  assert.equal(value('profile-needs'), 'brak wyboru');

  assert.equal(interests.open, false, 'linijka jest zwinięta');
  interests.querySelector('summary').click();
  assert.equal(interests.open, true, 'kliknięcie w nazwę rozwija linijkę');
  assert.equal(interests.querySelectorAll('input[type="checkbox"]').filter((input) => input.checked).length, 3);
  assert.equal(interests.querySelector('.choice-line__body').getAttribute('role'), 'group');

  interests.querySelector('#profile-interests-2').pick();
  assert.deepEqual(savedProfile().interests, ['muzyka', 'teatr']);
  assert.equal(value('profile-interests'), 'Muzyka, Teatr');

  const needs = element.querySelector('#profile-needs').querySelectorAll('label').map((el) => el.textContent);
  assert.deepEqual(needs, [
    'Dostępne dla osób na wózku', 'Chodzę o lasce (liczymy wolniejsze dojście)',
    'Pętla indukcyjna dla osób niedosłyszących', 'Tylko pod dachem',
  ]);
  assert.ok(!needs.includes('Wolniejsze tempo'));
  element.querySelector('#profile-needs-0').pick();
  element.querySelector('#profile-needs-2').pick();
  element.querySelector('#profile-needs-3').pick();
  assert.deepEqual(
    [savedProfile().stepFree, savedProfile().slow, savedProfile().inductionLoop, savedProfile().indoorOnly],
    [true, false, true, true],
  );
  assert.equal(Object.hasOwn(savedProfile(), 'accessibleToilet'), false, 'toalety nie ma w potrzebach');
  assert.equal(value('profile-needs'), 'Dostępne dla osób na wózku, Pętla indukcyjna dla osób niedosłyszących i jeszcze 1');
  assert.equal(ui.parseProfile(localStorage.getItem(PROFILE_KEY)).inductionLoop, true, 'nowe potrzeby przechodzą przez odczyt');
  element.querySelector('#profile-needs-1').pick();
  assert.equal(savedProfile().slow, true, 'laska liczy wolniejsze dojście');

  const slider = element.querySelector('#profile-budget');
  assert.equal(slider.getAttribute('type'), 'range', 'budżet to suwak');
  assert.equal(slider.getAttribute('aria-valuetext'), 'Bez limitu');
  assert.equal(slider.getAttribute('max'), '11', 'bezpłatne, co 10 zł do 100 zł i „bez limitu”');
  assert.equal(element.querySelector('#profile-budget').closest('.budget-slider').querySelectorAll('.budget-slider__dot').length, 12,
    'kropka przy każdym kroku');
  for (const [step, budget, text] of [['0', 0, 'Tylko bezpłatne'], ['1', 10, 'Do 10 zł'], ['5', 50, 'Do 50 zł'],
    ['10', 100, 'Do 100 zł'], ['11', null, 'Bez limitu']]) {
    slider.type(step);
    assert.equal(savedProfile().budget, budget);
    assert.equal(slider.getAttribute('aria-valuetext').replace(/\p{Zs}/gu, ' '), text);
    assert.equal(element.querySelector('#profile-budget-value').textContent.replace(/\p{Zs}/gu, ' '), text);
  }
});

test('„Mój profil”: „Pokaż szczegóły” odsłania pozostałe ustawienia', () => {
  ui.saveProfile({ ...ui.EMPTY_PROFILE, ageGroup: 'seniorzy', setupComplete: true });
  const { element } = ui.createProfilePage();
  const toggle = element.querySelector('.details-toggle');
  const details = element.querySelector('#profile-details');

  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(toggle.getAttribute('aria-controls'), 'profile-details');
  assert.equal(details.hidden, true);
  assert.equal(toggle.textContent, 'Pokaż szczegóły');
  for (const id of ['profile-budget', 'profile-needs', 'profile-simple', 'profile-language', 'profile-other-interest']) {
    assert.ok(details.querySelector(`#${id}`), `${id} jest w szczegółach`);
  }
  for (const id of ['profile-name', 'profile-age', 'profile-interests', 'profile-district']) {
    assert.equal(details.querySelector(`#${id}`), null, `${id} jest widoczne bez rozwijania`);
  }

  toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(details.hidden, false);
  assert.equal(toggle.textContent, 'Ukryj szczegóły');

  const other = element.querySelector('#profile-other-interest');
  other.value = 'Szachy';
  other.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter', isComposing: false }));
  assert.deepEqual(savedProfile().otherInterests, ['Szachy']);
  element.querySelector('.chip__remove').click();
  assert.deepEqual(savedProfile().otherInterests, []);
  assert.equal(savedProfile().setupComplete, true, 'zmiany w szczegółach nie wymuszają ponownej konfiguracji');
});

test('„Mój profil”: wpisany wiek sam wybiera kategorię, a liczba nie trafia do profilu', () => {
  ui.saveProfile({ ...ui.EMPTY_PROFILE, ageGroup: 'dorośli', setupComplete: true });
  const { element } = ui.createProfilePage();
  const age = element.querySelector('#profile-age');
  const group = element.querySelector('#profile-age-group');

  assert.equal(age.value, '', 'liczby lat nie zapisujemy, więc pole startuje puste');
  age.type('70');
  assert.equal(group.textContent, 'Kategoria wieku: Seniorzy', 'kategorię widać od razu');
  assert.equal(savedProfile().ageGroup, 'seniorzy', 'poprawny wiek zapisuje się od razu');
  assert.ok(!JSON.stringify(savedProfile()).includes('70'));

  for (const wrong of ['200', '-1', '']) {
    age.type(wrong);
    assert.equal(savedProfile().ageGroup, 'seniorzy', `„${wrong}” nie zmienia ani nie usuwa kategorii`);
    assert.equal(savedProfile().setupComplete, true);
  }
  age.type('200');
  assert.equal(age.getAttribute('aria-invalid'), 'true');
  assert.equal(group.textContent, ui.translate('pl', 'setup.ageRequired'));
});

test('„Mój profil”: przycisk rozmowy z asystentem tylko dla pełnoletnich i przy włączonym agencie', async () => {
  const panel = async (ageGroup) => {
    ui.saveProfile({ ...ui.EMPTY_PROFILE, ageGroup, setupComplete: true });
    const { element } = ui.createProfilePage();
    await tick();
    return element.querySelector('.setup-ai');
  };

  assert.equal((await panel('dorośli')).hidden, true, 'bez agenta na serwerze nie ma przycisku');

  agentEnabled = true;
  const adult = await panel('dorośli');
  assert.equal(adult.hidden, false);
  assert.equal(adult.querySelector('#profile-ai-start').hidden, false);
  assert.equal(adult.querySelector('#profile-chat'), null, 'nie ma pola do wpisywania odpowiedzi');

  const young = await panel('młodzież');
  assert.equal(young.hidden, false);
  assert.equal(young.querySelector('#profile-ai-start').hidden, true, 'osoba niepełnoletnia nie może zacząć rozmowy');
  assert.equal(young.lastElementChild.hidden, false);
  assert.equal(young.lastElementChild.textContent, ui.translate('pl', 'setup.ageAccess'));
});

test('podsumowanie linijki w trzech językach', () => {
  for (const [lang, none, more] of [
    ['pl', 'brak wyboru', 'A, B i jeszcze 2'],
    ['uk', 'нічого не вибрано', 'A, B і ще 2'],
    ['en', 'nothing selected', 'A, B and 2 more'],
  ]) {
    ui.setLanguage(lang);
    assert.equal(ui.choiceSummary([]), none, lang);
    assert.equal(ui.choiceSummary(['A']), 'A', lang);
    assert.equal(ui.choiceSummary(['A', 'B', 'C', 'D']), more, lang);
  }
});

// --- Znajomi (tryb pokazowy) ---

const FRIENDS_KEY = 'sledz-gdansk.friends';
const setUpProfile = () => ui.saveProfile({ ...ui.EMPTY_PROFILE, ageGroup: 'dorośli', setupComplete: true });
const friendNames = (element) => element.querySelectorAll('.friends__name').map((el) => el.textContent);

test('znajomi: pozycja na górze profilu otwiera osobny ekran i wraca do profilu', () => {
  setUpProfile();
  const { element } = ui.createProfilePage();
  const entry = element.querySelector('.friends-entry');
  const friendsView = element.querySelector('#profile-friends');
  const profileView = element.querySelector('.profile-view');

  assert.equal(entry.closest('.page-title'), element.querySelector('h2').parentElement, '„Znajomi” są obok tytułu, w prawym górnym rogu');
  assert.equal(entry.tagName, 'BUTTON', 'przycisk można kliknąć i wybrać klawiaturą');
  assert.equal(entry.textContent, 'Znajomi', 'bez imion znajomych');
  assert.equal(friendsView.hidden, true);

  entry.click();
  assert.equal(friendsView.hidden, false);
  assert.equal(profileView.hidden, true, 'ekran znajomych zastępuje profil');
  assert.equal(element.querySelector('h2').textContent, 'Znajomi');
  assert.equal(entry.hidden, true, 'na ekranie znajomych przycisk znika');
  assert.equal(globalThis.document.activeElement, element.querySelector('h2'), 'fokus na nagłówku nowego ekranu');

  buttonWithText(friendsView, 'friends.back').click();
  assert.equal(friendsView.hidden, true);
  assert.equal(profileView.hidden, false);
  assert.equal(element.querySelector('h2').textContent, 'Twój profil');
});

test('znajomi: przykładowi Janina i Maciek są oznaczeni, nie trafiają do zapisu i można ich usunąć', () => {
  setUpProfile();
  const { element } = ui.createProfilePage();
  element.querySelector('.friends-entry').click();
  const section = element.querySelector('.friends');

  assert.deepEqual(friendNames(element), ['Janina', 'Maciek']);
  assert.equal(element.querySelector('#friend-demo-janina').querySelector('.choice-line__value').textContent, '62 lata');
  assert.equal(element.querySelector('#friend-demo-maciek').querySelector('.choice-line__value').textContent, '29 lat');
  assert.equal(element.querySelectorAll('.friends__badge').length, 2, 'każdy przykład ma etykietę „Przykład”');
  assert.match(section.querySelector('.friends__demo').textContent, /przykładowe osoby/);
  assert.equal(localStorage.getItem(FRIENDS_KEY), null, 'przykłady nie są zapisywane');

  buttonWithText(section, 'friends.removeDemo').click();
  assert.deepEqual(friendNames(element), []);
  assert.equal(ui.loadFriends().showDemo, false);
  assert.equal(section.querySelector('.friends__demo').hidden, true);
});

test('znajomi: nie ma ich przy pierwszym uruchomieniu', () => {
  const { element } = ui.createProfilePage();
  assert.equal(element.querySelector('.friends-entry').hidden, true);
  assert.equal(element.querySelector('#profile-friends').hidden, true);
});

test('znajomi: dodanie zapisuje imię, kategorię wieku i zainteresowania, bez liczby lat', () => {
  setUpProfile();
  const { element } = ui.createProfilePage();
  const section = element.querySelector('.friends');
  const add = buttonWithText(section, 'friends.add');
  const form = section.querySelector('#friend-form');

  assert.equal(form.hidden, true);
  add.click();
  assert.equal(form.hidden, false);
  assert.equal(add.getAttribute('aria-expanded'), 'true');

  form.dispatchEvent(new Event('submit', { cancelable: true }));
  assert.equal(form.querySelector('p.hint[role="status"]').textContent, 'Wpisz imię znajomego.');

  section.querySelector('#friend-name').value = ' Ola ';
  section.querySelector('#friend-age').value = '41';
  section.querySelector('#friend-interests-1').pick();
  form.dispatchEvent(new Event('submit', { cancelable: true }));

  const stored = JSON.parse(localStorage.getItem(FRIENDS_KEY));
  assert.equal(stored.friends.length, 1);
  assert.deepEqual({ ...stored.friends[0], id: 'x' }, { id: 'x', name: 'Ola', ageGroup: 'dorośli', interests: ['teatr'] });
  assert.ok(!localStorage.getItem(FRIENDS_KEY).includes('41'), 'liczba lat znajomego nie trafia do zapisu');
  assert.deepEqual(friendNames(element), ['Janina', 'Maciek', 'Ola']);
  assert.equal(form.hidden, true);

  section.querySelectorAll('button').find((el) => el.textContent === 'Usuń: Ola').click();
  assert.deepEqual(friendNames(element), ['Janina', 'Maciek']);
  assert.deepEqual(ui.loadFriends().friends, []);
});

test('znajomi: „Sprawdź, na co chce iść” pokazuje prawdziwe wydarzenia z API z linkiem do źródła', async () => {
  setUpProfile();
  ui.update({ today: '2026-12-02' });
  activities = [makeActivity({ id: 'a', title: 'Koncert testowy' }), makeActivity({ id: 'b', title: 'Wystawa testowa' })];
  const { element } = ui.createProfilePage();
  const janina = element.querySelector('#friend-demo-janina');
  const check = buttonWithText(janina, 'friends.check');

  check.click();
  await tick();
  const request = requests.find((address) => address.startsWith('/api/activities?'));
  assert.match(request, /date=2026-12-02/);
  assert.match(request, /interests=muzyka(%2C|,)wystawa/);
  const links = janina.querySelector('.friends__picks').querySelectorAll('a');
  assert.deepEqual(links.map((link) => link.getAttribute('href')), ['https://a.example/wydarzenie/1', 'https://a.example/wydarzenie/1']);
  assert.match(janina.querySelector('.friends__output').textContent, /Symulacja/);
  assert.match(janina.querySelector('.friends__output').textContent, /Koncert testowy/);

  activities = [];
  check.click();
  await tick();
  assert.equal(janina.querySelector('.friends__output').textContent, ui.translate('pl', 'friends.none'));

  activities = null;
  check.click();
  await tick();
  assert.equal(janina.querySelector('.friends__output').textContent, ui.translate('pl', 'friends.error'));
});

test('znajomi: wiek w trzech językach z poprawną liczbą mnogą', () => {
  for (const [lang, texts] of [
    ['pl', ['1 rok', '62 lata', '29 lat']],
    ['uk', ['1 рік', '62 роки', '29 років']],
    ['en', ['1 year old', '62 years old', '29 years old']],
  ]) {
    assert.deepEqual([1, 62, 29].map((count) => ui.translate(lang, 'friends.age', { count })), texts, lang);
  }
});
