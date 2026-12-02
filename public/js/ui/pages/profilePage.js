import { getAgentConfig } from '../../api.js';
import { findDistrict } from '../../flow.js';
import { formatPrice, getLanguage, LANGUAGE_NAMES, LANGUAGES, t } from '../../i18n.js';
import { chooseLanguage } from '../../language.js';
import { ageGroupForAge, canUseElevenLabs, EMPTY_PROFILE, INTERESTS, PROFILE_BUDGETS } from '../../profile.js';
import { state, subscribe } from '../../state.js';
import { createVoiceAssistant } from '../../voice.js';
import { saveProfile } from '../../userData.js';
import { bind, button, h } from '../dom.js';
import { icon } from '../icons.js';
import { districtField } from '../startPicker.js';
import { createPageShell } from './pageShell.js';
import { createFriendsSection } from './profileFriends.js';

/** Ile wybranych nazw widać w zwiniętej linijce. Resztę opisuje „i jeszcze N”. */
const SUMMARY_NAMES = 2;
const MAX_OTHER_INTEREST = 80;

/**
 * Potrzeby w kolejności na ekranie. Wyszukiwanie uwzględnia dziś „bez schodów” (wózek),
 * wolniejsze dojście (laska) i „pod dachem”; pętlę na razie tylko zapisujemy.
 */
const NEEDS = {
  stepFree: () => t('profile.needWheelchair'),
  slow: () => t('profile.needCane'),
  inductionLoop: () => t('profile.needInductionLoop'),
  indoorOnly: () => t('profile.indoor'),
};

function budgetText(budget) {
  if (budget === null) return t('profile.noBudget');
  return budget === 0 ? t('profile.freeOnly') : t('profile.upTo', { amount: formatPrice(budget, getLanguage()) });
}

/**
 * Krótki opis wyboru do zwiniętej linijki, np. „Muzyka, Teatr i jeszcze 2”.
 * @param {string[]} labels nazwy wybranych opcji w kolejności listy
 * @returns {string}
 */
export function choiceSummary(labels) {
  if (labels.length === 0) return t('profile.noChoice');
  const shown = labels.slice(0, SUMMARY_NAMES).join(', ');
  const rest = labels.length - SUMMARY_NAMES;
  return rest > 0 ? t('profile.more', { list: shown, count: rest }) : shown;
}

/**
 * Grupa wyborów jako jedna linijka do rozwinięcia (`<details>`). Zwinięta pokazuje nazwę
 * grupy i obecny wybór, rozwinięta zwykłą listę pól wyboru (`multiple`) albo opcji.
 * @template V
 * @param {{
 *   id: string,
 *   title: () => string,
 *   options: { value: V, label: () => string, lang?: string }[],
 *   multiple?: boolean,
 *   read: () => V | V[],
 *   onChange: (value: V | V[]) => void,
 *   open?: boolean,
 * }} options
 * @returns {{ element: HTMLElement, render: () => void }}
 */
export function choiceLine({ id, title, options, multiple = false, read, onChange, open = false }) {
  const titleId = `${id}-title`;
  const isChosen = (value) => {
    const current = read();
    return multiple ? /** @type {V[]} */ (current).includes(value) : current === value;
  };
  const inputs = options.map((option, index) => h('input', {
    id: `${id}-${index}`,
    class: 'choice-line__input',
    type: multiple ? 'checkbox' : 'radio',
    name: id,
    value: String(index),
    on: { change: () => {
      if (!multiple) {
        onChange(option.value);
        return;
      }
      onChange(options.filter((_, i) => inputs[i].checked).map(({ value }) => value));
    } },
  }));
  const value = h('span', { class: 'choice-line__value' });
  const element = h(
    'details',
    { id, class: 'choice-line', open: open || null },
    h(
      'summary',
      { class: 'choice-line__summary' },
      h('span', { class: 'choice-line__text' },
        h('span', { id: titleId, class: 'choice-line__title', text: title }),
        ' ',
        value),
      icon('chevron'),
    ),
    h(
      'div',
      { class: 'choice-line__body', role: 'group', 'aria-labelledby': titleId },
      h('ul', { class: 'choice-line__list' }, options.map((option, index) => h(
        'li',
        { class: 'choice-line__item' },
        h('label', { class: 'choice-line__option', for: inputs[index].id },
          inputs[index],
          h('span', { text: option.label, lang: option.lang ?? null })),
      ))),
    ),
  );

  function render() {
    options.forEach((option, index) => { inputs[index].checked = isChosen(option.value); });
    bind(value, 'text', () => choiceSummary(options.filter((option) => isChosen(option.value)).map(({ label }) => label())));
  }
  render();
  return { element, render };
}

/** Kolejne pozycje suwaka budżetu: bezpłatne, potem co 10 zł do 100 zł i na końcu „bez limitu”. */
export const BUDGET_STEPS = [...PROFILE_BUDGETS, null];

/**
 * Budżet na jedno wydarzenie jako suwak z krokami. Każdy krok ma kropkę na szynie, a czytnik
 * ekranu słyszy nazwę kroku (`aria-valuetext`), a nie jego numer.
 * @param {{ id: string, read: () => number | null, onChange: (budget: number | null) => void }} options
 * @returns {{ element: HTMLElement, render: () => void }}
 */
export function budgetSlider({ id, read, onChange }) {
  const valueText = h('output', { id: `${id}-value`, class: 'budget-slider__value', for: id });
  const input = h('input', {
    id, class: 'budget-slider__input', type: 'range', min: 0, max: BUDGET_STEPS.length - 1, step: 1,
    on: { input: () => onChange(BUDGET_STEPS[Number(input.value)]) },
  });
  function render() {
    const index = Math.max(0, BUDGET_STEPS.indexOf(read()));
    if (input.value !== String(index)) input.value = String(index);
    const text = () => budgetText(BUDGET_STEPS[index]);
    bind(input, 'aria-valuetext', text);
    bind(valueText, 'text', text);
  }
  const element = h('div', { class: 'field budget-slider' },
    h('div', { class: 'budget-slider__head' },
      h('label', { class: 'label', for: id, text: () => t('profile.budget') }), valueText),
    h('div', { class: 'budget-slider__track' },
      h('div', { class: 'budget-slider__rail', 'aria-hidden': 'true' },
        BUDGET_STEPS.map(() => h('span', { class: 'budget-slider__dot' }))),
      input),
    h('div', { class: 'budget-slider__ends', 'aria-hidden': 'true' },
      h('span', { text: () => budgetText(BUDGET_STEPS[0]) }),
      h('span', { text: () => budgetText(BUDGET_STEPS.at(-1)) })));
  render();
  return { element, render };
}

/** Linijka zainteresowań, wspólna dla formularza startowego i strony profilu. */
export function interestsLine({ id, read, onChange, open = false }) {
  return choiceLine({
    id,
    title: () => t('profile.interestsLine'),
    options: INTERESTS.map((name) => ({ value: name, label: () => t(`category.${name}`) })),
    multiple: true,
    read,
    onChange,
    open,
  });
}

/**
 * Pole wieku. Liczba służy tylko do wyliczenia kategorii i nie trafia do profilu ani do asystenta.
 * Gdy wiek wskazuje seniora (60+), od razu pod polem pojawia się pytanie o tryb uproszczony.
 * @param {{
 *   id: string,
 *   read: () => string | null,
 *   onChange: (ageGroup: string | null) => void,
 *   commitOn?: 'input' | 'change',
 *   simple: { read: () => boolean, onChange: (simpleMode: boolean) => void },
 * }} options `read` zwraca zapisaną kategorię; `commitOn` mówi, kiedy przekazać nową
 * @returns {{ element: HTMLElement, input: HTMLInputElement, render: () => void, group: () => string | null }}
 */
export function ageField({ id, read, onChange, commitOn = 'input', simple }) {
  let raw = '';
  const typed = () => (raw.trim() ? ageGroupForAge(Number(raw)) : null);
  const group = () => (raw.trim() ? typed() : read());
  const groupText = h('p', { id: `${id}-group`, class: 'hint age-group', role: 'status' });
  const input = h('input', {
    id, class: 'control control--age', type: 'number', min: 0, max: 120, step: 1, inputmode: 'numeric',
    'aria-describedby': `${id}-group`,
    on: {
      input: () => {
        raw = input.value;
        render();
        if (commitOn === 'input') onChange(typed());
      },
      change: () => { if (commitOn === 'change') onChange(typed()); },
    },
  });
  const simpleId = `${id}-simple`;
  const simpleOptions = [
    { value: true, label: () => t('setup.simpleYes') },
    { value: false, label: () => t('setup.simpleNo') },
  ].map((option, index) => ({ ...option, input: h('input', {
    id: `${simpleId}-${index}`, class: 'choice-line__input', type: 'radio', name: simpleId,
    on: { change: () => { simple.onChange(option.value); render(); } },
  }) }));
  const simpleQuestion = h('div', { class: 'senior-simple', role: 'radiogroup', 'aria-labelledby': `${simpleId}-title`, hidden: true },
    h('p', { id: `${simpleId}-title`, class: 'label', text: () => t('setup.simple') }),
    h('p', { class: 'hint', text: () => t('setup.simpleHelp') }),
    h('ul', { class: 'choice-line__list' }, simpleOptions.map((option) => h('li', { class: 'choice-line__item' },
      h('label', { class: 'choice-line__option', for: option.input.id },
        option.input, h('span', { text: option.label }))))));

  function render() {
    const isTyped = raw.trim() !== '';
    const current = group();
    bind(input, 'aria-invalid', isTyped && !current ? 'true' : null);
    bind(groupText, 'text', () => {
      if (isTyped && !current) return t('setup.ageRequired');
      return current ? t('profile.ageGroup', { group: t(`profile.age.${current}`) }) : t('setup.ageGroupPending');
    });
    simpleQuestion.hidden = current !== 'seniorzy';
    for (const option of simpleOptions) option.input.checked = simple.read() === option.value;
  }
  const element = h('div', { class: 'field' },
    h('label', { class: 'label', for: id, text: () => t('setup.age') }), input, groupText,
    simpleQuestion);
  render();
  return { element, input, render, group };
}

/**
 * Rozmowa głosowa z asystentem, który pyta o pola profilu i przekazuje odpowiedzi do
 * `onProfileUpdate`. Działa tylko dla osób pełnoletnich i tylko wtedy, gdy serwer ma
 * skonfigurowanego agenta. `actions` to dodatkowe przyciski obok „Porozmawiaj”.
 * @param {{
 *   id: string,
 *   help: () => string,
 *   canStart: () => boolean,
 *   onProfileUpdate: (patch: Record<string, unknown>) => void,
 *   onStart?: () => void,
 *   actions?: HTMLElement[],
 *   ageNote?: boolean,
 * }} options `ageNote` pokazuje osobom niepełnoletnim, dlaczego rozmowa jest niedostępna
 * @returns {{ element: HTMLElement, render: () => void, stop: () => void }}
 */
export function profileAssistant({ id, help, canStart, onProfileUpdate, onStart, actions = [], ageNote = false }) {
  let enabled = false;
  let voice = { status: 'idle', mode: null, error: null, transcript: [] };
  let assistant;
  const transcript = h('ol', { class: 'transcript', 'aria-live': 'polite', 'aria-relevant': 'additions' });
  const voiceStatus = h('p', { class: 'voice-status', role: 'status' });
  const start = button({ label: () => t('setup.startConversation'), icon: 'ai', id: `${id}-ai-start`, on: { click: () => {
    onStart?.();
    assistant.start();
  } } });
  const stop = button({ label: () => t('ai.stop'), icon: 'close', hidden: true, on: { click: () => assistant.stop() } });
  const helpText = h('p', { class: 'hint', text: help });
  const note = h('p', { class: 'hint', text: () => t('setup.ageAccess') });
  const element = h('div', { class: 'setup-ai', hidden: true },
    helpText,
    h('div', { class: 'button-row' }, start, stop, ...actions),
    voiceStatus, transcript,
    ageNote && note);

  function render() {
    const allowed = canStart();
    if (!allowed && voice.status !== 'idle') assistant.stop();
    const available = enabled && allowed;
    const active = voice.status === 'connecting' || voice.status === 'connected';
    helpText.hidden = !available;
    bind(helpText, 'text', help);
    start.hidden = !available || active;
    stop.hidden = !active;
    note.hidden = !ageNote || !enabled || allowed;
    element.hidden = !available && note.hidden && actions.every((action) => action.hidden);
  }

  function renderVoice(next) {
    voice = next;
    bind(voiceStatus, 'text', () => next.status === 'connected'
      ? t(next.mode === 'speaking' ? 'ai.status.speaking' : 'ai.status.listening')
      : next.status === 'connecting' ? t('ai.status.connecting')
      : next.status === 'error' ? t(next.error === 'age' ? 'ai.error.ageRestricted' : 'ai.error.connection') : '');
    transcript.replaceChildren(...next.transcript.map(({ role, text }) => h('li', { class: `transcript__row transcript__row--${role}` },
      h('span', { class: 'transcript__who', text: () => t(role === 'user' ? 'ai.you' : 'ai.agent') }),
      h('span', { class: 'transcript__text', text }))));
    render();
  }

  assistant = createVoiceAssistant({ onChange: renderVoice }, {
    profileMode: true,
    canStart,
    onProfileUpdate: (patch, finished) => {
      onProfileUpdate(patch);
      if (finished) assistant.stop();
    },
  });
  getAgentConfig().then(({ enabled: on }) => { enabled = Boolean(on); }, () => { enabled = false; }).finally(render);
  render();
  return { element, render, stop: () => assistant.stop() };
}

/** Profil nie jest jeszcze skonfigurowany. @param {import('../../profile.js').Profile} profile */
export function needsSetup(profile) {
  return !profile.setupComplete;
}

/**
 * „Mój profil”. Przy pierwszym wejściu (brak `setupComplete`) pokazuje najpierw wiek i wybór:
 * rozmowa z asystentem albo „Ustal profil ręcznie”. Dopiero wybór odsłania resztę pól,
 * a „Zapisz profil” kończy konfigurację.
 * @returns {{ element: HTMLElement }}
 */
export function createProfilePage() {
  const status = h('p', { class: 'page-status', role: 'status' });

  /** Każda zmiana zapisuje się od razu. Gdy się nie uda, pola wracają do zapisanych wartości. */
  function change(patch, savedText = () => t('profile.saved')) {
    const isSaved = saveProfile({ ...state.profile, ...patch });
    bind(status, 'text', isSaved ? savedText : () => t('profile.failed'));
    render();
  }

  const district = districtField({
    id: 'profile-district',
    onChange: (id) => change({ start: findDistrict(id) }),
  });
  const preferredName = h('input', {
    id: 'profile-name', class: 'control', maxlength: 60, autocomplete: 'nickname',
    on: { change: () => change({ preferredName: preferredName.value.trim() }) },
  });
  // Poprawny wiek zapisujemy od razu, żeby przycisk asystenta pojawił się bez czekania.
  // Pusta albo błędna liczba nie usuwa zapisanej kategorii.
  const age = ageField({
    id: 'profile-age',
    read: () => state.profile.ageGroup,
    onChange: (ageGroup) => { if (ageGroup && ageGroup !== state.profile.ageGroup) change({ ageGroup }); },
    simple: { read: () => Boolean(state.profile.simpleMode), onChange: (simpleMode) => change({ simpleMode }) },
  });

  // Przy pierwszym wejściu reszta profilu czeka, aż ktoś wybierze asystenta albo „ręcznie”.
  let revealed = false;
  const reveal = () => {
    revealed = true;
    render();
  };
  const manual = button({
    label: () => t('setup.manual'), icon: 'edit', 'aria-controls': 'profile-content',
    on: { click: () => {
      reveal();
      preferredName.focus();
    } },
  });
  const ai = profileAssistant({
    id: 'profile',
    help: () => t(needsSetup(state.profile) ? 'setup.aiHelp' : 'profile.aiHelp'),
    canStart: () => canUseElevenLabs(state.profile.ageGroup),
    onProfileUpdate: (patch) => change(patch),
    onStart: reveal,
    actions: [manual],
    ageNote: true,
  });
  const finish = button({ label: () => t('setup.finish'), variant: 'primary', on: { click: () => {
    if (!state.profile.ageGroup) {
      bind(status, 'text', () => t('setup.ageRequired'));
      age.input.focus();
      return;
    }
    change({ setupComplete: true }, () => t('profile.setupDone'));
    ai.stop();
    heading.focus();
  } } });
  const interestLine = interestsLine({
    id: 'profile-interests',
    read: () => state.profile.interests,
    onChange: (interests) => change({ interests }),
  });
  const budget = budgetSlider({
    id: 'profile-budget',
    read: () => state.profile.budget,
    onChange: (value) => change({ budget: value }),
  });
  const needsLine = choiceLine({
    id: 'profile-needs',
    title: () => t('profile.needsLine'),
    options: Object.entries(NEEDS).map(([value, label]) => ({ value, label })),
    multiple: true,
    read: () => Object.keys(NEEDS).filter((name) => state.profile[name]),
    onChange: (chosen) => change(Object.fromEntries(Object.keys(NEEDS).map((name) => [name, chosen.includes(name)]))),
  });
  const simpleLine = choiceLine({
    id: 'profile-simple',
    title: () => t('profile.simple'),
    options: [
      { value: true, label: () => t('profile.simpleOn') },
      { value: false, label: () => t('profile.simpleOff') },
    ],
    read: () => Boolean(state.profile.simpleMode),
    onChange: (simpleMode) => change({ simpleMode }),
  });
  const languageLine = choiceLine({
    id: 'profile-language',
    title: () => t('profile.language'),
    options: LANGUAGES.map((lang) => ({ value: lang, label: () => LANGUAGE_NAMES[lang].full, lang })),
    read: () => getLanguage(),
    onChange: (lang) => {
      const isSaved = chooseLanguage(lang);
      bind(status, 'text', isSaved ? '' : () => t('settings.languageFailed'));
      render();
    },
  });
  const lines = [interestLine, budget, needsLine, simpleLine, languageLine];

  const otherInput = h('input', {
    id: 'profile-other-interest', class: 'control', maxlength: MAX_OTHER_INTEREST, autocomplete: 'off',
    placeholder: () => t('profile.otherPlaceholder'),
    on: { keydown: (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      addOtherInterest();
    } },
  });
  const otherList = h('ul', { class: 'chip-list' });
  function addOtherInterest() {
    const value = otherInput.value.trim();
    const current = state.profile.otherInterests ?? [];
    otherInput.value = '';
    if (!value || current.includes(value)) return;
    change({ otherInterests: [...current, value] });
  }
  const otherField = h('div', { class: 'field' },
    h('label', { class: 'label', for: 'profile-other-interest', text: () => t('profile.otherInterests') }),
    h('div', { class: 'inline-add' }, otherInput,
      button({ label: () => t('profile.addInterest'), icon: 'plus', on: { click: addOtherInterest } })),
    otherList);

  let expanded = false;
  const details = h('div', { id: 'profile-details', class: 'stack profile-details', hidden: true },
    budget.element, needsLine.element, simpleLine.element, languageLine.element, otherField);
  const detailsLabel = h('span');
  const detailsButton = h('button', {
    type: 'button', class: 'button button--secondary details-toggle',
    'aria-expanded': 'false', 'aria-controls': 'profile-details',
    on: { click: () => { expanded = !expanded; render(); } },
  }, icon('chevron'), detailsLabel);

  function render() {
    const { profile } = state;
    const firstRun = needsSetup(profile);
    // Znajomi to osobny ekran w profilu, dostępny dopiero po konfiguracji.
    if (firstRun) showingFriends = false;
    friendsEntry.hidden = firstRun || showingFriends;
    profileView.hidden = showingFriends;
    friendsView.hidden = !showingFriends;
    intro.hidden = showingFriends;
    bind(heading, 'text', () => t(showingFriends ? 'friends.title' : firstRun ? 'setup.title' : 'profile.title'));
    content.hidden = firstRun && !revealed;
    manual.hidden = !firstRun || revealed;
    bind(manual, 'aria-expanded', String(!content.hidden));
    finish.hidden = !firstRun || !revealed;
    clear.hidden = firstRun;
    district.setValue(profile.start?.id ?? '');
    if (preferredName.value !== (profile.preferredName ?? '')) preferredName.value = profile.preferredName ?? '';
    for (const line of lines) line.render();
    age.render();
    ai.render();
    otherList.replaceChildren(...(profile.otherInterests ?? []).map((value) => h('li', { class: 'chip chip--removable' },
      h('span', { text: value }),
      h('button', {
        type: 'button', class: 'chip__remove',
        'aria-label': () => t('profile.removeInterest', { name: value }),
        on: { click: () => change({ otherInterests: (state.profile.otherInterests ?? []).filter((item) => item !== value) }) },
      }, icon('close')))));
    details.hidden = !expanded;
    bind(detailsButton, 'aria-expanded', String(expanded));
    bind(detailsLabel, 'text', () => t(expanded ? 'profile.hideDetails' : 'profile.showDetails'));
  }

  const clear = button({
    label: () => t('profile.clear'),
    icon: 'close',
    on: { click: () => {
      revealed = false;
      change(EMPTY_PROFILE, () => t('profile.cleared'));
    } },
  });
  const content = h('div', { id: 'profile-content', class: 'stack profile-content' },
    h('div', { class: 'stack profile-main' },
      h('div', { class: 'field' },
        h('label', { class: 'label', for: 'profile-name', text: () => t('profile.preferredName') }), preferredName,
        h('p', { class: 'hint', text: () => t('setup.nameOptional') })),
      interestLine.element,
      district.field),
    detailsButton,
    details);

  // „Znajomi”: pozycja do kliknięcia na górze profilu, która przełącza na osobny ekran.
  let showingFriends = false;
  const openFriends = (open) => {
    showingFriends = open;
    render();
    heading.focus();
  };
  const friends = createFriendsSection();
  // Mały przycisk w prawym górnym rogu, obok tytułu. Imiona widać dopiero po otwarciu.
  const friendsEntry = button({
    label: () => t('friends.title'), icon: 'people', class: 'button button--secondary friends-entry',
    'aria-controls': 'profile-friends', on: { click: () => openFriends(true) },
  });
  const friendsView = h('div', { id: 'profile-friends', class: 'stack profile-friends', hidden: true },
    button({ label: () => t('friends.back'), icon: 'back', on: { click: () => openFriends(false) } }),
    friends.element);
  const profileView = h('div', { class: 'stack profile-view' },
    h('div', { class: 'stack profile-main' }, age.element),
    ai.element,
    content,
    h('div', { class: 'button-row' }, finish, clear),
    status);

  const { element, heading } = createPageShell(
    { name: 'profile', title: () => t('profile.title'), text: () => t('profile.text') },
    profileView,
    friendsView,
  );
  heading.parentElement.append(friendsEntry);
  const intro = heading.parentElement.nextElementSibling;
  subscribe(['profile', 'districts'], render);
  subscribe(['visits'], () => {
    bind(status, 'text', '');
    // Każde wejście do profilu zaczyna się od samego profilu, a nie od listy znajomych.
    if (showingFriends) {
      showingFriends = false;
      render();
    }
  });
  render();
  return { element };
}
