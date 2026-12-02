import { formatDays } from '../dates.js';
import { runShortcut, search } from '../actions.js';
import { searchFromProfile, showSection } from '../flow.js';
import { getLanguage, t } from '../i18n.js';
import { MAX_TEXT_LENGTH, SHORTCUTS } from '../query.js';
import { state, subscribe, updateForm } from '../state.js';
import { dayPicker } from './dayPicker.js';
import { announce, bind, button, h } from './dom.js';
import { message } from './messages.js';
import { needsSetup } from './pages/profilePage.js';
import { startPicker } from './startPicker.js';

/** Licznik znaków pokazujemy dopiero wtedy, gdy zbliża się limit. */
const CHARS_LEFT_FROM = 100;

const SHORTCUT_LABELS = {
  near: () => t('shortcuts.near'),
  free: () => t('shortcuts.free'),
  kids: () => t('shortcuts.kids'),
  people: () => t('shortcuts.people'),
};

function questionField() {
  const counter = h('p', { class: 'hint tabular', hidden: true });
  const input = h('textarea', {
    id: 'question',
    class: 'control control--text',
    rows: 3,
    maxlength: MAX_TEXT_LENGTH,
    placeholder: () => t('start.placeholder'),
    'aria-describedby': 'question-help question-keys',
    on: {
      input: () => updateForm({ text: input.value }),
      keydown: (event) => {
        const isSubmit = event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing;
        if (!isSubmit) return;
        event.preventDefault();
        if (!event.repeat) search();
      },
    },
  });

  const render = () => {
    const { text } = state.form;
    if (input.value !== text) input.value = text;
    const left = MAX_TEXT_LENGTH - text.length;
    counter.hidden = left > CHARS_LEFT_FROM;
    bind(counter, 'text', () => t('start.charsLeft', { count: left }));
  };
  subscribe(['form'], render);
  render();

  return h(
    'div',
    { class: 'field' },
    h('label', { class: 'legend', for: 'question', text: () => t('start.textLabel') }),
    input,
    counter,
    h('p', { id: 'question-help', class: 'hint', text: () => t('start.textHelp') }),
    h('p', { id: 'question-keys', class: 'hint hint--keyboard', text: () => t('start.keys') }),
  );
}

function submitButton() {
  const label = () => t(state.question.status === 'busy' ? 'start.busy' : 'start.submit');
  const submit = button({ label, variant: 'primary', type: 'submit' });
  subscribe(['question'], () => {
    const busy = state.question.status === 'busy' ? 'true' : null;
    bind(submit, 'aria-disabled', busy);
    bind(submit, 'aria-busy', busy);
    bind(submit.lastElementChild, 'text', label);
    if (busy) announce(t('start.busy'));
  });
  return submit;
}

/** Błąd odczytu tekstu. Region istnieje od początku, żeby czytnik ogłosił jego zmianę. */
function questionError(submit) {
  const region = h('div', { class: 'live', role: 'alert' });
  subscribe(['question'], () => {
    const { error } = state.question;
    region.replaceChildren(...(error ? [message(
      'error',
      h('p', { class: 'message__title', text: () => t('error.parseTitle') }),
      h('p', { text: () => t(`error.${error}`) }),
      h('p', { text: () => t('error.kept') }),
      button({
        label: () => t('error.retry'),
        icon: 'retry',
        on: {
          click: () => {
            submit.focus();
            search();
          },
        },
      }),
    )] : []));
  });
  return region;
}

function dayNotice() {
  const region = h('div', { class: 'live', 'aria-live': 'polite' });
  const render = () => {
    const { dayNotice: notice, today } = state;
    const text = notice?.type === 'rollover'
      ? () => t('day.rollover', { day: formatDays({ date: today, dateTo: null }, getLanguage(), { today, weekday: 'long' }) })
      : () => t('day.expired', { days: formatDays(notice, getLanguage(), { today, weekday: 'long' }) });
    region.replaceChildren(...(notice ? [message('warning', h('p', { text }))] : []));
  };
  subscribe(['dayNotice', 'today'], render);
  render();
  return region;
}

/** Ekran startowy. @returns {HTMLElement} */
export function createStartView() {
  const submit = submitButton();
  let editing = false;
  const greeting = h('p', { class: 'home-greeting' });
  const home = h('div', { class: 'stack home-start', hidden: true },
    h('h2', { class: 'title title--start', tabindex: '-1', text: () => t('home.title') }),
    greeting,
    h('p', { class: 'hint', text: () => t('home.profileHelp') }),
    h('div', { class: 'button-row' },
      button({ label: () => t('home.show'), variant: 'primary', on: { click: searchFromProfile } }),
      button({ label: () => t('home.edit'), on: { click: () => {
        editing = true;
        if (!state.form.start && state.profile.start) updateForm({ start: state.profile.start });
        render();
        document.getElementById('question')?.focus();
      } } })),
  );

  const form = h(
    'form',
    {
      class: 'form',
      novalidate: true,
      on: {
        submit: (event) => {
          event.preventDefault();
          search();
        },
      },
    },
    questionField(),
    dayPicker(),
    startPicker(),
    h('div', { class: 'stack' }, submit, questionError(submit)),
    h(
      'div',
      { class: 'shortcuts', role: 'group', 'aria-labelledby': 'shortcuts-label' },
      h('p', { id: 'shortcuts-label', class: 'legend', text: () => t('shortcuts.label') }),
      h('div', { class: 'button-row' }, Object.keys(SHORTCUTS).map((id) => button({
        label: SHORTCUT_LABELS[id],
        icon: id,
        on: { click: () => runShortcut(id) },
      }))),
    ),
    h('div', { class: 'button-row' }, button({
      label: () => t('home.back'),
      on: { click: () => { editing = false; render(); } },
    })),
  );
  const details = h('div', { class: 'stack', hidden: true },
    h('h2', { class: 'title title--start', tabindex: '-1', text: () => t('start.title') }),
    h('p', { class: 'hint', text: () => t('home.profileHelp') }),
    form,
  );
  const root = h('section', { class: 'view view--form' },
    dayNotice(),
    home,
    details,
  );

  function render() {
    const name = state.profile.preferredName;
    bind(greeting, 'text', () => (name ? t('home.greeting', { name }) : t('home.genericGreeting')));
    home.hidden = editing;
    details.hidden = !editing;
  }
  subscribe(['profile'], render);
  render();

  // Pierwsze uruchomienie (profil nieskonfigurowany) zaczyna się od strony „Mój profil”.
  // Sprawdzamy raz, po pierwszym pokazaniu widoku, i tylko gdy aplikacja startuje od ekranu głównego.
  let checkedFirstRun = false;
  subscribe(['visits'], () => {
    if (checkedFirstRun) return;
    checkedFirstRun = true;
    if (needsSetup(state.profile) && state.view === 'start') queueMicrotask(() => showSection('profile'));
  });
  return root;
}
