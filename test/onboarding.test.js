import assert from 'node:assert/strict';
import test from 'node:test';
import { setLanguage, translate } from '../public/js/i18n.js';
import {
  createOnboardingFlow,
  extractAgeYears,
  extractInterestsFromAnswer,
  extractPreferredName,
  extractProfilePatchFromUtterance,
  findDiscussedActivity,
  isLocalTestHost,
  parseYesNo,
  resetNewUserState,
  splitStructuredReply,
  toneProfileForUser,
} from '../public/js/onboarding.js';
import { EMPTY_PROFILE } from '../public/js/profile.js';
import { buildAgentPayload } from '../scripts/agent/config.js';

test('tryb lokalny nowego użytkownika działa na localhost/127.0.0.1 i można go wyłączyć przez keepProfile=1', () => {
  assert.equal(isLocalTestHost({ hostname: 'localhost', search: '' }), true);
  assert.equal(isLocalTestHost({ hostname: '127.0.0.1', search: '' }), true);
  assert.equal(isLocalTestHost({ hostname: '127.0.0.1', search: '?keepProfile=1' }), false);
  assert.equal(isLocalTestHost({ hostname: 'sledz-gdansk.example', search: '' }), false);
  assert.equal(isLocalTestHost(null), false);

  let cleared = false;
  let removedKey = null;
  resetNewUserState({
    clearUser: () => { cleared = true; },
    session: { removeItem: (key) => { removedKey = key; } },
  });
  assert.equal(cleared, true);
  assert.equal(removedKey, 'sledz-gdansk.session');
});

test('wyciąganie imienia, wieku i zainteresowań z naturalnych wypowiedzi', () => {
  assert.equal(extractPreferredName('Cześć, nazywam się Maks!'), 'Maks');
  assert.equal(extractPreferredName('Mów mi Kasia.'), 'Kasia');
  assert.equal(extractPreferredName('Ruszam z Gdańsk Wrzeszcz mam 2 h wolnego czasu'), '');
  assert.equal(extractAgeYears('Mam 25 lat'), 25);
  assert.equal(extractAgeYears('62'), 62);
  assert.equal(extractAgeYears('nie powiem'), null);
  assert.equal(extractAgeYears('150'), null);

  assert.deepEqual(extractInterestsFromAnswer('Lubię kino, sztukę i teatr'), {
    interests: ['teatr', 'film', 'wystawa'],
    otherInterests: [],
  });
  assert.deepEqual(extractInterestsFromAnswer('Lubię bardzo chodzić na szachy i origami'), {
    interests: [],
    otherInterests: ['szachy', 'origami'],
  });
  assert.deepEqual(extractInterestsFromAnswer('Daj mi proszę przepis na kebaba'), {
    interests: [],
    otherInterests: [],
  });

  // Wyciąganie esencji w trybie głosowym niezależnie od kolejności pytań
  assert.deepEqual(extractProfilePatchFromUtterance('Mam 20 lat', EMPTY_PROFILE), {
    patch: { ageGroup: 'dorośli' },
    ageYears: 20,
  });
  assert.deepEqual(extractProfilePatchFromUtterance('Mam dwadzieścia pięć lat', EMPTY_PROFILE), {
    patch: { ageGroup: 'dorośli' },
    ageYears: 25,
  });
  assert.deepEqual(extractProfilePatchFromUtterance('Zmień mój wiek na 32', { ...EMPTY_PROFILE, ageGroup: 'dorośli' }), {
    patch: { ageGroup: 'dorośli' },
    ageYears: 32,
  });
  assert.deepEqual(extractProfilePatchFromUtterance('Mów do mnie ziomek', EMPTY_PROFILE), {
    patch: { preferredName: 'ziomek' },
    ageYears: null,
  });
  assert.deepEqual(extractProfilePatchFromUtterance('Gdzie jest moje imię czemu mi nie dałeś imię tylko dałeś mów do mnie ziomek', EMPTY_PROFILE), {
    patch: null,
    ageYears: null,
  });
  assert.deepEqual(extractProfilePatchFromUtterance('Ruszam z Wrzeszcza mam 2 h wolnego czasu', EMPTY_PROFILE), {
    patch: null,
    ageYears: null,
  });
  assert.deepEqual(extractProfilePatchFromUtterance('Podaj przepis na kebaba', EMPTY_PROFILE), {
    patch: null,
    ageYears: null,
  });
});

test('tematy poboczne (np. przepis na kebaba) są przekierowywane i nie trafiają do profilu', () => {
  setLanguage('pl');
  let profile = { ...EMPTY_PROFILE, preferredName: 'Maks' };
  const flow = createOnboardingFlow({
    getProfile: () => profile,
    persistProfile: (next) => {
      profile = next;
      return true;
    },
    initialComplete: false,
  });
  flow.chooseMode('text');
  flow.submitAnswer('Maks');
  flow.submitAnswer('24');

  const offTopic = flow.submitAnswer('Podaj mi przepis na kebaba');
  assert.equal(offTopic.handoff, false);
  assert.equal(offTopic.state.step, 'interests');
  assert.deepEqual(profile.interests, []);
  assert.deepEqual(profile.otherInterests ?? [], []);
  assert.match(offTopic.reply, /wydarzeń i miejsc w Gdańsku/);
});

test('od 60 lat po wieku pada pytanie o tryb uproszczony; „tak” go włącza, a niejasna odpowiedź pyta ponownie', () => {
  setLanguage('pl');
  const run = (age, ...answers) => {
    let profile = { ...EMPTY_PROFILE };
    const flow = createOnboardingFlow({
      getProfile: () => profile,
      persistProfile: (next) => {
        profile = next;
        return true;
      },
      initialComplete: false,
    });
    flow.chooseMode('text');
    flow.submitAnswer('Halina');
    const replies = [flow.submitAnswer(age), ...answers.map((answer) => flow.submitAnswer(answer))];
    return { replies, profile, step: flow.getState().step };
  };

  const yes = run('67', 'może', 'tak');
  assert.equal(yes.replies[0].reply, translate('pl', 'ai.onboarding.simpleQuestion'));
  assert.equal(yes.replies[0].state.step, 'simple');
  assert.equal(yes.replies[1].reply, translate('pl', 'ai.onboarding.simpleRetry'), '„może” to niejasna odpowiedź');
  assert.equal(yes.replies[2].reply, `${translate('pl', 'ai.onboarding.simpleOn')} Co lubisz robić?`);
  assert.deepEqual([yes.profile.simpleMode, yes.profile.ageGroup, yes.step], [true, 'seniorzy', 'interests']);

  const no = run('60', 'nie, dziękuję');
  assert.deepEqual([no.profile.simpleMode, no.replies[1].reply, no.step], [false, 'Co lubisz robić?', 'interests']);

  const adult = run('59');
  assert.deepEqual([adult.replies[0].reply, adult.step], ['Co lubisz robić?', 'interests'], 'poniżej 60 lat bez pytania');
});

test('omawiany punkt do zaznaczenia na mapie: wybór użytkownika, polecenie AI, a lista niczego nie przesądza', () => {
  const items = [
    { id: 'gwiazda', title: 'Gwiazda betlejemska z krepiny | warsztaty rękodzieła' },
    { id: 'laka', title: 'Łąka siedmiu kolorów | 50 lat haftem malowane' },
    { id: 'kino', title: 'Kino' },
    { id: 'bez-tytulu', title: null },
  ];
  const list = { role: 'agent', text: '1. Gwiazda betlejemska z krepiny\n2. Łąka siedmiu kolorów' };
  assert.equal(findDiscussedActivity([list, { role: 'user', text: 'ta łąka siedmiu kolorów brzmi fajnie' }], items), 'laka');
  assert.equal(findDiscussedActivity([list], items), null, 'kilka tytułów naraz to nie wybór');
  assert.equal(findDiscussedActivity([{ role: 'agent', text: 'Polecam: Gwiazda betlejemska z krepiny.' }, { role: 'user', text: 'ok' }], items), 'gwiazda');
  assert.equal(findDiscussedActivity([{ role: 'user', text: 'pójdę do kina' }], items), null, 'za krótki tytuł nie rozstrzyga');
  assert.equal(findDiscussedActivity([], items), null);
});

test('„tak” i „nie” w trzech językach', () => {
  for (const text of ['tak', 'Tak, poproszę', 'так', 'yes please']) assert.equal(parseYesNo(text), true, text);
  for (const text of ['nie', 'Nie, dziękuję', 'ні', 'no']) assert.equal(parseYesNo(text), false, text);
  for (const text of ['nie wiem', 'może', 'tak nie', '']) assert.equal(parseYesNo(text), null, text);
});

test('wiek podaje się raz: gdy jest już w profilu, po imieniu od razu pytanie o zainteresowania', () => {
  setLanguage('pl');
  let profile = { ...EMPTY_PROFILE, ageGroup: 'dorośli' };
  const flow = createOnboardingFlow({
    getProfile: () => profile,
    persistProfile: (next) => {
      profile = next;
      return true;
    },
    initialComplete: false,
  });
  flow.chooseMode('text');
  const afterName = flow.submitAnswer('Ola');
  assert.equal(afterName.state.step, 'interests');
  assert.equal(afterName.reply, 'Co lubisz robić?');
  assert.equal(profile.ageGroup, 'dorośli');
});

test('przepływ nowego użytkownika: wybór trybu → 3 pytania z auto-zapisem profilu → „Co chcesz dzisiaj robić?” → propozycje', () => {
  setLanguage('pl');
  let profile = { ...EMPTY_PROFILE };
  const flow = createOnboardingFlow({
    getProfile: () => profile,
    persistProfile: (next) => {
      profile = next;
      return true;
    },
    initialComplete: false,
  });

  assert.equal(flow.getState().needsChoice, true);
  assert.equal(flow.getState().step, 'choice');

  const afterChoice = flow.chooseMode('text');
  assert.equal(afterChoice.mode, 'text');
  assert.equal(afterChoice.needsChoice, false);
  assert.equal(afterChoice.step, 'name');
  assert.equal(afterChoice.messages.at(-1).text, 'Jak się do ciebie zwracać?');

  // Pytanie 1: imię
  const step1 = flow.submitAnswer('Cześć, jestem Maks');
  assert.equal(step1.handoff, false);
  assert.equal(profile.preferredName, 'Maks');
  assert.equal(step1.state.step, 'age');
  assert.equal(step1.reply, 'Maks, ile masz lat?');

  // Błędny wiek nie przechodzi dalej
  const badAge = flow.submitAnswer('dużo');
  assert.equal(badAge.handoff, false);
  assert.equal(badAge.state.step, 'age');
  assert.equal(profile.ageGroup, null);

  // Pytanie 2: wiek
  const step2 = flow.submitAnswer('Mam 24 lata');
  assert.equal(step2.handoff, false);
  assert.equal(profile.ageGroup, 'dorośli');
  assert.equal(step2.state.ageYears, 24);
  assert.equal(step2.state.step, 'interests');
  assert.equal(step2.reply, 'Co lubisz robić?');

  // Pytanie 3: zainteresowania → zapisuje profil i zadaje „Co chcesz dzisiaj robić?” (jeszcze BEZ propozycji)
  const step3 = flow.submitAnswer('Kino, muzyka i spacery po mieście');
  assert.equal(step3.handoff, false);
  assert.deepEqual(profile.interests, ['muzyka', 'film', 'miasto_spacer']);
  assert.equal(profile.setupComplete, true);
  assert.equal(step3.state.step, 'today');
  assert.equal(step3.reply, 'Co chcesz dzisiaj robić?');

  // Etap 4: dopiero odpowiedź na „Co chcesz dzisiaj robić?” przekazuje do propozycji
  const step4 = flow.submitAnswer('Chciałbym dziś pójść na koncert we Wrzeszczu');
  assert.equal(step4.handoff, true);
  assert.equal(step4.state.step, 'done');
  assert.equal(step4.state.active, false);
});

test('dopasowanie tonu do wieku i parsowanie uporządkowanych list wypunktowanych', () => {
  assert.equal(toneProfileForUser('dorośli', 20).style, 'young');
  assert.match(toneProfileForUser('dorośli', 20).directive, /casual/i);
  assert.equal(toneProfileForUser('seniorzy', 68).style, 'senior');
  assert.match(toneProfileForUser('seniorzy', 68).directive, /respect/i);
  assert.equal(toneProfileForUser('dorośli', 42).style, 'adult');

  const multiline = splitStructuredReply('Oto propozycje:\n1. Kino IKM o 18:00\n2. Wystawa w NCK\nKtórą wybierasz?');
  assert.deepEqual(multiline, {
    lead: 'Oto propozycje:',
    items: ['Kino IKM o 18:00', 'Wystawa w NCK'],
    tail: 'Którą wybierasz?',
  });

  const inline = splitStructuredReply('Mam trzy propozycje: 1) Kino IKM; 2) Teatr Wybrzeże; 3) Wystawa NCK. Którą wybierasz?');
  assert.deepEqual(inline, {
    lead: 'Mam trzy propozycje:',
    items: ['Kino IKM', 'Teatr Wybrzeże', 'Wystawa NCK.'],
    tail: 'Którą wybierasz?',
  });
  assert.equal(splitStructuredReply('Zwykła krótka odpowiedź bez listy.'), null);
});

test('prompt agenta ElevenLabs wymusza wywiad, pogodę, ton, listy, esencję i zakaz tematów pobocznych', () => {
  const prompt = buildAgentPayload([]).conversation_config.agent.prompt.prompt;
  assert.match(prompt, /Śledź Gdańsk/);
  assert.match(prompt, /Jak się do ciebie zwracać\?/);
  assert.match(prompt, /ile masz lat\?/);
  assert.match(prompt, /Co lubisz robić\?/);
  assert.match(prompt, /Co chcesz dzisiaj robić\?/);
  assert.match(prompt, /przepis na kebaba/);
  assert.match(prompt, /WYCIĄGANIE ESENCJI DO PROFILU/);
  assert.match(prompt, /POGODA PRZED PROPOZYCJĄ/);
  assert.match(prompt, /DOPASOWANIE TONU/);
  assert.match(prompt, /UPORZĄDKOWANE LISTY/);
});
