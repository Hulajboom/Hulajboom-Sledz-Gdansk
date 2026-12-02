import { getSources } from '../../api.js';
import { formatDays, formatTime, parseInstant, toWarsaw } from '../../dates.js';
import { getLanguage, LANGUAGE_NAMES, LANGUAGES, t } from '../../i18n.js';
import { chooseLanguage } from '../../language.js';
import { OPENMAPTILES_URL, OSM_COPYRIGHT_URL, STADIA_URL } from '../../map.js';
import { state, subscribe } from '../../state.js';
import { clearUserData } from '../../userData.js';
import { bind, button, externalLink, h } from '../dom.js';
import { createPageShell } from './pageShell.js';
import { profileRow } from './profilePage.js';

const PRG_URL = 'https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/';
/** Licencja i atrybucja prognozy pogody (server/core/weather.js). MET Norway (NLOD 2.0 / CC BY 4.0) jej wymaga. */
const MET_LICENSE_URL = 'https://api.met.no/doc/License';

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

/**
 * Wszystkie źródła danych w jednym miejscu (innych stron nie zaśmiecają): rozwijane wiersze
 * jak w profilu. Mapa ma dodatkowo własny podpis „i” w rogu, którego wymagają licencje kafelków.
 */
function createSources() {
  const content = h('div', { class: 'stack stack--tight' });
  let names = [];
  const link = (url, text, lang = 'en') => h('p', {}, externalLink(url, {}, h('span', { lang, text })));
  let request = 0;

  async function load() {
    request += 1;
    const current = request;
    content.replaceChildren(h('p', { role: 'status', text: () => t('settings.sourcesLoading') }));
    let nodes;
    try {
      const { sources } = await getSources();
      names = sources.map(({ name }) => name);
      // Wyłączone źródło (np. czeka na zgodę właściciela) nie ma danych, więc pokazujemy powód zamiast daty.
      nodes = sources.map(({ name, homepage, lastSuccess, enabled, disabledReason }) => h(
        'div',
        {},
        externalLink(homepage, {}, h('span', { lang: 'pl', text: name })) ?? h('p', { lang: 'pl', text: name }),
        enabled === false
          ? h('p', { class: 'hint', text: () => t('settings.sourceDisabled') })
          : h('p', { class: 'hint tabular', text: () => updatedText(lastSuccess) }),
        enabled === false && disabledReason && h('p', { class: 'hint', lang: 'pl', text: disabledReason }),
      ));
      if (nodes.length === 0) nodes.push(h('p', { text: () => t('fact.noData') }));
    } catch {
      names = [];
      nodes = [
        h('p', { role: 'alert', text: () => t('settings.sourcesError') }),
        button({ label: () => t('error.retry'), icon: 'retry', on: { click: load } }),
      ];
    }
    if (current === request) {
      content.replaceChildren(...nodes);
      events.render();
    }
  }

  const events = profileRow({
    id: 'settings-source-events', iconName: 'calendar', title: () => t('settings.sourceEvents'),
    summary: () => (names.length ? names.join(' • ') : t('settings.sourcesLoading')),
    body: [content],
  });
  const map = profileRow({
    id: 'settings-source-map', iconName: 'map', title: () => t('settings.sourceMap'),
    summary: () => [t('osm.attribution'), t('stadia.attribution'), t('openmaptiles.attribution')].join(' • '),
    body: [
      link(OSM_COPYRIGHT_URL, () => t('osm.attribution')),
      link(STADIA_URL, () => t('stadia.attribution')),
      link(OPENMAPTILES_URL, () => t('openmaptiles.attribution')),
    ],
  });
  const weather = profileRow({
    id: 'settings-source-weather', iconName: 'info', title: () => t('settings.sourceWeather'),
    summary: () => t('weather.attribution'),
    body: [link(MET_LICENSE_URL, () => t('weather.attribution'))],
  });
  const addresses = profileRow({
    id: 'settings-source-addresses', iconName: 'pin', title: () => t('settings.sourceAddresses'),
    summary: () => t('settings.prg'),
    body: [link(PRG_URL, () => t('settings.prg'), null)],
  });

  // Stan pobierania może się zmienić, więc odczytujemy go przy każdym otwarciu strony.
  subscribe(['visits'], () => {
    if (state.view === 'settings') load();
  });
  return h(
    'div',
    { class: 'stack settings-sources' },
    h('h3', { class: 'legend', text: () => t('settings.sources') }),
    h('div', { class: 'profile-list' }, events.element, map.element, weather.element, addresses.element),
  );
}

/** @returns {{ element: HTMLElement }} */
export function createSettingsPage() {
  const { element } = createPageShell(
    { name: 'settings', title: () => t('settings.title'), text: () => t('settings.text') },
    createLanguages(),
    createDataControls(),
    createSources(),
    // Zastrzeżenie małym drukiem na samym dole (dawniej w stopce każdej strony).
    h('p', { class: 'hint settings-disclaimer', text: () => t('footer.disclaimer') }),
  );
  return { element };
}
