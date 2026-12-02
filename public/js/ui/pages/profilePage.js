import { getAgentConfig } from '../../api.js';
import { findDistrict } from '../../flow.js';
import { formatPrice, getLanguage, LANGUAGE_NAMES, LANGUAGES, t } from '../../i18n.js';
import { chooseLanguage } from '../../language.js';
import { ageGroupForAge, canUseElevenLabs, EMPTY_PROFILE, INTERESTS, PROFILE_BUDGETS } from '../../profile.js';
import { state, subscribe } from '../../state.js';
import { createVoiceAssistant } from '../../voice.js';
import { saveProfile } from '../../userData.js';
import { chevron, rowIcon } from '../choiceLine.js';
import { bind, button, h } from '../dom.js';
import { icon } from '../icons.js';
import { districtField } from '../startPicker.js';
import { createPageShell } from './pageShell.js';
import { createFriendsSection } from './profileFriends.js';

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
 * Opis wyboru pod nazwą kategorii, np. „Muzyka • Teatr • Film”. Za długi tekst przycina CSS
 * (wielokropek w zwiniętym wierszu), więc tu podajemy wszystkie wybrane nazwy.
 * @param {string[]} labels nazwy wybranych opcji w kolejności listy
 * @returns {string}
 */
export function choiceSummary(labels) {
  return labels.length === 0 ? t('profile.noChoice') : labels.join(' • ');
}

// Wiersz jest wspólny z Główną; eksport zostaje dla profileFriends.js.
export { chevron, rowIcon };

/**
 * Wiersz profilu jak w liście ustawień (`<details>`): ikona po lewej, nazwa kategorii, pod nią
 * małym drukiem obecny wybór i strzałka po prawej. Rozwinięty pokazuje `body`.
 * @param {{
 *   id: string,
 *   iconName?: string | null,
 *   title: () => string,
 *   summary: () => string,
 *   body: (Node | null | false)[],
 *   open?: boolean,
 * }} options
 * @returns {{ element: HTMLElement, render: () => void }}
 */
export function profileRow({ id, iconName = null, title, summary, body, open = false }) {
  const titleId = `${id}-title`;
  const value = h('span', { class: 'choice-line__value' });
  const element = h(
    'details',
    { id, class: 'choice-line', open: open || null },
    h(
      'summary',
      { class: 'choice-line__summary' },
      iconName && rowIcon(iconName),
      h('span', { class: 'choice-line__text' },
        h('span', { id: titleId, class: 'choice-line__title', text: title }),
        ' ',
        value),
      chevron(),
    ),
    h('div', { class: 'choice-line__body', role: 'group', 'aria-labelledby': titleId }, ...body),
  );
  const render = () => bind(value, 'text', summary);
  render();
  return { element, render };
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
 *   iconName?: string,
 * }} options `iconName` to ikona po lewej, jak w liście ustawień
 * @returns {{ element: HTMLElement, render: () => void }}
 */
export function choiceLine({ id, title, options, multiple = false, read, onChange, open = false, iconName = null }) {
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
  const row = profileRow({
    id,
    iconName,
    title,
    open,
    summary: () => choiceSummary(options.filter((option) => isChosen(option.value)).map(({ label }) => label())),
    body: [h('ul', { class: 'choice-line__list' }, options.map((option, index) => h(
      'li',
      { class: 'choice-line__item' },
      h('label', { class: 'choice-line__option', for: inputs[index].id },
        inputs[index],
        h('span', { text: option.label, lang: option.lang ?? null })),
    )))],
  });

  function render() {
    options.forEach((option, index) => { inputs[index].checked = isChosen(option.value); });
    row.render();
  }
  render();
  return { element: row.element, render };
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
      h('label', { class: 'label', for: id, text: () => t('profile.budget') }),
      valueText),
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
    iconName: 'heart',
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
    // Wiek podaje się raz: po zapisaniu kategorii pole znika, a zostaje sam tekst.
    const isLocked = read() !== null;
    label.hidden = isLocked;
    input.hidden = isLocked;
    lockedNote.hidden = !isLocked;
    if (isLocked) raw = '';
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
  const label = h('label', { class: 'label', for: id, text: () => t('setup.age') });
  const lockedNote = h('p', { class: 'hint', text: () => t('profile.ageLocked') });
  const element = h('div', { class: 'field' }, label, input, groupText, lockedNote, simpleQuestion);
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
 *   header?: Node | null,
 * }} options `ageNote` pokazuje osobom niepełnoletnim, dlaczego rozmowa jest niedostępna;
 *   `header` (np. „Inspektor Śledź”) sprawia, że sekcja jest zawsze widoczna
 * @returns {{ element: HTMLElement, render: () => void, stop: () => void }}
 */
export function profileAssistant({ id, help, canStart, onProfileUpdate, onStart, actions = [], ageNote = false, header = null }) {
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
  const offNote = h('p', { class: 'hint', hidden: true, text: () => t('profile.inspectorOff') });
  const element = h('div', { class: 'setup-ai', hidden: true },
    header,
    helpText,
    h('div', { class: 'button-row' }, start, stop, ...actions),
    voiceStatus, transcript,
    ageNote && note,
    header && offNote);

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
    offNote.hidden = enabled;
    element.hidden = !header && !available && note.hidden && actions.every((action) => action.hidden);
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

/** Kopia rybki-inspektora z logo w nagłówku. Bez niej (np. w testach) zwykła ikona. */
function inspectorMark() {
  const logo = globalThis.document?.querySelector?.('.brand__mark');
  const mark = logo?.cloneNode?.(true) ?? icon('ai');
  bind(mark, 'class', 'inspector__mark');
  bind(mark, 'aria-hidden', 'true');
  return mark;
}

/**
 * „Mój profil” jako lista ustawień: na górze Inspektor Śledź (rozmowa z asystentem), pod nim
 * „Wiek”, a dalej wiersze pozostałych kategorii. Przy pierwszym wejściu (brak `setupComplete`)
 * widać tylko Inspektora i „Wiek”; wybór „Zapytaj Śledzia” albo „Ustal profil ręcznie”
 * odsłania resztę, a „Zapisz profil” kończy konfigurację.
 * @returns {{ element: HTMLElement }}
 */
export function createProfilePage() {
  const status = h('p', { class: 'page-status', role: 'status' });
  const none = () => t('profile.noChoice');

  /** Każda zmiana zapisuje się od razu. Gdy się nie uda, pola wracają do zapisanych wartości. */
  function change(patch, savedText = () => t('profile.saved')) {
    const isSaved = saveProfile({ ...state.profile, ...patch });
    bind(status, 'text', isSaved ? savedText : () => t('profile.failed'));
    render();
  }

  // --- Wiek: zapisujemy dopiero po zatwierdzeniu pola (Enter albo wyjście z pola), bo wiek podaje
  // się raz i nie może się zablokować na pierwszej cyfrze. Pusta albo błędna liczba nic nie zapisuje. ---
  const age = ageField({
    id: 'profile-age',
    commitOn: 'change',
    read: () => state.profile.ageGroup,
    onChange: (ageGroup) => {
      if (ageGroup && ageGroup !== state.profile.ageGroup) change({ ageGroup });
      else ageRow.render();
    },
    simple: { read: () => Boolean(state.profile.simpleMode), onChange: (simpleMode) => change({ simpleMode }) },
  });
  const ageRow = profileRow({
    id: 'profile-age-row', iconName: 'cake', title: () => t('profile.ageRow'),
    summary: () => {
      const group = age.group();
      return group ? t(`profile.age.${group}`) : none();
    },
    body: [age.element],
    open: needsSetup(state.profile),
  });

  // --- Imię ---
  const preferredName = h('input', {
    id: 'profile-name', class: 'control', maxlength: 60, autocomplete: 'nickname',
    on: { change: () => change({ preferredName: preferredName.value.trim() }) },
  });
  const nameRow = profileRow({
    id: 'profile-name-row', iconName: 'profile', title: () => t('profile.nameRow'),
    summary: () => state.profile.preferredName || none(),
    body: [h('div', { class: 'field' },
      h('label', { class: 'label', for: 'profile-name', text: () => t('profile.preferredName') }), preferredName,
      h('p', { class: 'hint', text: () => t('setup.nameOptional') }))],
  });

  // --- Dzielnica ---
  const district = districtField({
    id: 'profile-district',
    onChange: (id) => change({ start: findDistrict(id) }),
  });
  const districtRow = profileRow({
    id: 'profile-district-row', iconName: 'pin', title: () => t('place.district'),
    summary: () => state.profile.start?.label ?? none(),
    body: [district.field],
  });

  // --- Zainteresowania, budżet, potrzeby, tryb uproszczony, język ---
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
  const budgetRow = profileRow({
    id: 'profile-budget-row', iconName: 'price', title: () => t('profile.budgetRow'),
    summary: () => budgetText(state.profile.budget),
    body: [budget.element],
  });
  const needsLine = choiceLine({
    id: 'profile-needs',
    iconName: 'access',
    title: () => t('profile.needsLine'),
    options: Object.entries(NEEDS).map(([value, label]) => ({ value, label })),
    multiple: true,
    read: () => Object.keys(NEEDS).filter((name) => state.profile[name]),
    onChange: (chosen) => change(Object.fromEntries(Object.keys(NEEDS).map((name) => [name, chosen.includes(name)]))),
  });
  const simpleLine = choiceLine({
    id: 'profile-simple',
    iconName: 'settings',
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
    iconName: 'globe',
    title: () => t('profile.language'),
    options: LANGUAGES.map((lang) => ({ value: lang, label: () => LANGUAGE_NAMES[lang].full, lang })),
    read: () => getLanguage(),
    onChange: (lang) => {
      const isSaved = chooseLanguage(lang);
      bind(status, 'text', isSaved ? '' : () => t('settings.languageFailed'));
      render();
    },
  });

  // --- Inne zainteresowania ---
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
  const otherRow = profileRow({
    id: 'profile-other-row', iconName: 'tag', title: () => t('profile.otherInterests'),
    summary: () => choiceSummary(state.profile.otherInterests ?? []),
    body: [h('div', { class: 'field' },
      h('label', { class: 'label visually-hidden', for: 'profile-other-interest', text: () => t('profile.otherInterests') }),
      h('div', { class: 'inline-add' }, otherInput,
        button({ label: () => t('profile.addInterest'), icon: 'plus', on: { click: addOtherInterest } })),
      otherList)],
  });

  // --- Znajomi: wiersz, który otwiera osobny ekran. Imiona widać dopiero po otwarciu. ---
  let showingFriends = false;
  const openFriends = (open) => {
    showingFriends = open;
    render();
    heading.focus();
  };
  const friends = createFriendsSection({ onChange: () => render() });
  const friendsValue = h('span', { class: 'choice-line__value' });
  const friendsEntry = h('button', {
    type: 'button', class: 'choice-line choice-line__summary profile-link friends-entry',
    'aria-controls': 'profile-friends', on: { click: () => openFriends(true) },
  },
  rowIcon('people'),
  h('span', { class: 'choice-line__text' },
    h('span', { class: 'choice-line__title', text: () => t('friends.title') }), ' ', friendsValue),
  chevron());
  const friendsView = h('div', { id: 'profile-friends', class: 'stack profile-friends', hidden: true },
    button({ label: () => t('friends.back'), icon: 'back', on: { click: () => openFriends(false) } }),
    friends.element);

  // --- Inspektor Śledź: rozmowa z asystentem albo „Ustal profil ręcznie” (pierwsze wejście). ---
  let revealed = false;
  const reveal = () => {
    revealed = true;
    render();
  };
  const manual = button({
    label: () => t('setup.manual'), icon: 'edit', 'aria-controls': 'profile-content',
    on: { click: () => {
      reveal();
      nameRow.element.open = true;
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
    header: h('div', { class: 'inspector__head' }, inspectorMark(),
      h('h3', { id: 'inspector-title', class: 'inspector__title', text: () => t('profile.inspector') })),
  });
  bind(ai.element, 'class', 'setup-ai inspector');

  const finish = button({ label: () => t('setup.finish'), variant: 'primary', on: { click: () => {
    if (!state.profile.ageGroup) {
      bind(status, 'text', () => t('setup.ageRequired'));
      ageRow.element.open = true;
      age.input.focus();
      return;
    }
    change({ setupComplete: true }, () => t('profile.setupDone'));
    ai.stop();
    heading.focus();
  } } });
  const clear = button({
    label: () => t('profile.clear'),
    icon: 'close',
    on: { click: () => {
      revealed = false;
      change(EMPTY_PROFILE, () => t('profile.cleared'));
    } },
  });

  const rows = [ageRow, nameRow, districtRow, interestLine, budgetRow, needsLine, simpleLine, languageLine, otherRow];
  const content = h('div', { id: 'profile-content', class: 'profile-list' },
    nameRow.element, districtRow.element, interestLine.element, budgetRow.element, needsLine.element,
    simpleLine.element, languageLine.element, otherRow.element);
  const profileView = h('div', { class: 'stack profile-view' },
    ai.element,
    h('div', { class: 'profile-list' }, ageRow.element),
    content,
    // „Znajomi” są ostatnim wierszem, ale widać je zawsze, także przy pierwszym wejściu.
    h('div', { class: 'profile-list' }, friendsEntry),
    h('div', { class: 'button-row' }, finish, clear),
    status);

  function render() {
    const { profile } = state;
    const firstRun = needsSetup(profile);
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
    age.render();
    budget.render();
    for (const row of rows) row.render();
    ai.render();
    const count = friends.count();
    bind(friendsValue, 'text', () => (count === 0 ? none() : t('friends.count', { count })));
    otherList.replaceChildren(...(profile.otherInterests ?? []).map((value) => h('li', { class: 'chip chip--removable' },
      h('span', { text: value }),
      h('button', {
        type: 'button', class: 'chip__remove',
        'aria-label': () => t('profile.removeInterest', { name: value }),
        on: { click: () => change({ otherInterests: (state.profile.otherInterests ?? []).filter((item) => item !== value) }) },
      }, icon('close')))));
  }

  const { element, heading } = createPageShell(
    { name: 'profile', title: () => t('profile.title'), text: () => t('profile.text') },
    profileView,
    friendsView,
  );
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
