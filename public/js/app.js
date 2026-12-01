/** Start aplikacji: język, widoki, historia i zegar. */
import { todayInWarsaw } from './dates.js';
import { cancelQuestion, loadDistricts, loadResults, syncToday } from './flow.js';
import {
  DEFAULT_LANGUAGE, getLanguage, LANGUAGE_NAMES, LANGUAGES, setLanguage, t,
} from './i18n.js';
import { OSM_COPYRIGHT_URL } from './map.js';
import { startRouter } from './router.js';
import { loadSaved, state, subscribe, update } from './state.js';
import {
  announce, bind, externalLink, focusQuietly, h, refreshTexts,
} from './ui/dom.js';
import { createResultsView } from './ui/resultsView.js';
import { createStartView } from './ui/startView.js';
import { createWhereView } from './ui/whereView.js';

const LANGUAGE_KEY = 'gdansk-na-dzis.lang';
/** Jak często sprawdzamy, czy w Warszawie minęła północ. */
const CLOCK_INTERVAL_MS = 30_000;

function readLanguage() {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    return LANGUAGES.includes(saved) ? saved : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

function saveLanguage(lang) {
  try {
    localStorage.setItem(LANGUAGE_KEY, lang);
  } catch {
    // Wybór działa do zamknięcia strony.
  }
}

/** Nadaje teksty elementom z index.html. */
function bindStaticTexts() {
  for (const element of document.querySelectorAll('[data-i18n]')) {
    bind(element, 'text', () => t(element.dataset.i18n));
  }
  for (const element of document.querySelectorAll('[data-i18n-label]')) {
    bind(element, 'aria-label', () => t(element.dataset.i18nLabel));
  }
  document.getElementById('osm-link').append(externalLink(
    OSM_COPYRIGHT_URL,
    {},
    h('span', { lang: 'en', text: () => t('osm.attribution') }),
  ));
}

function createLanguageSwitch(onChange) {
  const buttons = LANGUAGES.map((lang) => {
    const { short, full } = LANGUAGE_NAMES[lang];
    return h(
      'button',
      {
        type: 'button',
        class: 'toggle toggle--lang',
        lang,
        'aria-pressed': () => String(getLanguage() === lang),
        on: { click: () => onChange(lang) },
      },
      h('span', { text: short }),
      h('span', { class: 'visually-hidden', text: ` ${full}` }),
    );
  });
  document.getElementById('language').append(...buttons);
}

function startViews() {
  const main = document.getElementById('main');
  const results = createResultsView();
  const views = { start: createStartView(), where: createWhereView(), results: results.element };
  const scroll = { start: 0, where: 0, results: 0 };
  const titles = { start: 'app.name', where: 'where.title', results: 'results.title' };
  let current = null;
  let currentQuery = null;
  main.replaceChildren(...Object.values(views));

  const renderTitle = () => {
    const name = t('app.name');
    document.title = state.view === 'start' ? name : `${t(titles[state.view])} | ${name}`;
  };

  const showView = () => {
    const { view, search, pending } = state;
    const isFirst = current === null;
    const query = { start: null, where: pending?.id, results: search?.id }[view];
    if (current) scroll[current] = scrollY;
    // Nowe pytanie zaczyna się od góry, a „Wstecz” i „Dalej” wracają w to samo miejsce.
    if (current === view || (view !== 'start' && query !== currentQuery)) scroll[view] = 0;
    if (view !== 'start') currentQuery = query;
    current = view;

    for (const [name, element] of Object.entries(views)) element.hidden = name !== view;
    document.body.dataset.view = view;
    renderTitle();
    if (view !== 'start') cancelQuestion();
    if (view !== 'results') announce('');
    if (!isFirst) {
      focusQuietly(views[view].querySelector('h2'));
      scrollTo({ top: scroll[view], behavior: 'instant' });
    }
    // Po odświeżeniu strony wyników nie ma w pamięci, więc pobieramy je ponownie.
    if (view === 'results' && state.results.status === 'idle') loadResults();
  };
  subscribe(['visits'], showView);

  return {
    refresh() {
      renderTitle();
      results.refresh();
    },
  };
}

/** Skok do treści bez `#` w adresie, bo kotwica dodałaby wpis do historii. */
function startSkipLink() {
  document.querySelector('.skip-link[href]').addEventListener('click', (event) => {
    event.preventDefault();
    document.getElementById('main').focus();
  });
}

function start() {
  const today = todayInWarsaw(new Date());
  const saved = loadSaved();
  // „Dziś” albo „jutro” zapisane wczoraj oznaczają teraz inny dzień.
  const hasNewDay = saved !== null && saved.form.day !== 'date' && saved.today !== today;
  update({ ...saved, today, dayNotice: hasNewDay ? { type: 'rollover' } : null });

  setLanguage(readLanguage());
  document.documentElement.lang = getLanguage();
  bindStaticTexts();
  const views = startViews();
  createLanguageSwitch((lang) => {
    setLanguage(lang);
    saveLanguage(lang);
    document.documentElement.lang = lang;
    announce('');
    refreshTexts();
    views.refresh();
  });
  startSkipLink();
  startRouter();
  loadDistricts();

  setInterval(syncToday, CLOCK_INTERVAL_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncToday();
  });
}

start();
