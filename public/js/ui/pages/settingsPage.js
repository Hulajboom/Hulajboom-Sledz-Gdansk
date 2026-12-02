import { getSources } from '../../api.js';
import { formatDays, formatTime, parseInstant, toWarsaw } from '../../dates.js';
import { getLanguage, LANGUAGE_NAMES, LANGUAGES, t } from '../../i18n.js';
import { chooseLanguage } from '../../language.js';
import { state, subscribe } from '../../state.js';
import { clearUserData } from '../../userData.js';
import { bind, button, externalLink, h } from '../dom.js';
import { createPageShell } from './pageShell.js';

const PRG_URL = 'https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/';

function updatedText(value) {
  const instant = parseInstant(value);
  if (instant === null) return t('settings.never');
  const date = formatDays({ date: toWarsaw(instant).date, dateTo: null }, getLanguage(), { today: state.today });
  return t('settings.updated', { date, time: formatTime(instant, getLanguage()) });
}

function createLanguages() {
  const error = h('p', { class: 'page-status', role: 'status' });
  const buttons = LANGUAGES.map((lang) => h(
    'button',
    {
      type: 'button',
      class: 'toggle toggle--lang',
      lang,
      'aria-pressed': () => String(getLanguage() === lang),
      on: {
        click: () => {
          const isSaved = chooseLanguage(lang);
          bind(error, 'text', isSaved ? '' : () => t('settings.languageFailed'));
        },
      },
    },
    h('span', { text: LANGUAGE_NAMES[lang].full }),
  ));
  return h(
    'div',
    { class: 'fieldset', role: 'group', 'aria-labelledby': 'settings-language' },
    h('h3', { id: 'settings-language', class: 'legend', text: () => t('settings.language') }),
    h('div', { class: 'languages' }, ...buttons),
    error,
  );
}

function createDataControls() {
  const status = h('p', { class: 'page-status', role: 'status' });
  const clear = button({ label: () => t('settings.clear'), icon: 'close', on: { click: () => ask(true) } });
  const cancel = button({ label: () => t('settings.cancel'), on: { click: () => ask(false) } });
  const confirm = h(
    'div',
    { class: 'stack', role: 'group', 'aria-labelledby': 'settings-confirm', hidden: true },
    h('p', { id: 'settings-confirm', text: () => t('settings.confirm') }),
    h(
      'div',
      { class: 'button-row' },
      cancel,
      button({
        label: () => t('settings.confirmYes'),
        on: {
          click: () => {
            const isCleared = clearUserData();
            ask(false);
            bind(status, 'text', () => t(isCleared ? 'settings.cleared' : 'settings.clearFailed'));
          },
        },
      }),
    ),
  );

  function ask(isAsking) {
    bind(status, 'text', '');
    confirm.hidden = !isAsking;
    clear.hidden = isAsking;
    // Fokus zaczyna od bezpiecznej odpowiedzi.
    (isAsking ? cancel : clear).focus();
  }

  subscribe(['visits'], () => {
    bind(status, 'text', '');
    confirm.hidden = true;
    clear.hidden = false;
  });
  return h(
    'div',
    { class: 'stack' },
    h('h3', { class: 'legend', text: () => t('settings.data') }),
    h('p', { text: () => t('settings.dataText') }),
    clear,
    confirm,
    status,
  );
}

function createSources() {
  const content = h('div', { class: 'stack stack--tight' });
  const credit = (label, url, name) => h(
    'p',
    {},
    h('span', { text: () => `${t(label)} ` }),
    externalLink(url, {}, h('span', { text: name })),
  );
  let request = 0;

  async function load() {
    request += 1;
    const current = request;
    content.replaceChildren(h('p', { role: 'status', text: () => t('settings.sourcesLoading') }));
    let nodes;
    try {
      const { sources } = await getSources();
      nodes = sources.map(({ name, homepage, lastSuccess }) => h(
        'div',
        {},
        externalLink(homepage, {}, h('span', { lang: 'pl', text: name })) ?? h('p', { lang: 'pl', text: name }),
        h('p', { class: 'hint tabular', text: () => updatedText(lastSuccess) }),
      ));
      if (nodes.length === 0) nodes.push(h('p', { text: () => t('fact.noData') }));
    } catch {
      nodes = [
        h('p', { role: 'alert', text: () => t('settings.sourcesError') }),
        button({ label: () => t('error.retry'), icon: 'retry', on: { click: load } }),
      ];
    }
    if (current === request) content.replaceChildren(...nodes);
  }

  // Stan pobierania może się zmienić, więc odczytujemy go przy każdym otwarciu strony.
  subscribe(['visits'], () => {
    if (state.view === 'settings') load();
  });
  return h(
    'div',
    { class: 'stack' },
    h('h3', { class: 'legend', text: () => t('settings.sources') }),
    content,
    credit('settings.addresses', PRG_URL, () => t('settings.prg')),
  );
}

/** @returns {{ element: HTMLElement }} */
export function createSettingsPage() {
  const { element } = createPageShell(
    { name: 'settings', title: () => t('settings.title'), text: () => t('settings.text') },
    createLanguages(),
    createDataControls(),
    createSources(),
  );
  // Zastrzeżenie małym drukiem na samym dole Ustawień.
  element.append(h('p', { class: 'hint settings-disclaimer', text: () => t('footer.disclaimer') }));
  return { element };
}
