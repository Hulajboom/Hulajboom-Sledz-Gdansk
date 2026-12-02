/** Start aplikacji: język, widoki, historia i zegar. */
import { todayInWarsaw } from './dates.js';
import {
  cancelLocation, cancelQuestion, exploreToday, loadDistricts, loadResults, syncToday,
} from './flow.js';
import { t } from './i18n.js';
import { onLanguageChange, startLanguage } from './language.js';
import { OPENMAPTILES_URL, OSM_COPYRIGHT_URL, STADIA_URL } from './map.js';
import { lastDay } from './query.js';
import { startRouter } from './router.js';
import { loadSaved, state, subscribe, update } from './state.js';
import {
  announce, bind, externalLink, focusQuietly, h, refreshTexts,
} from './ui/dom.js';
import { createHerring } from './ui/herring.js';
import { createMenu, createThemeToggle } from './ui/menu.js';
import { startTheme } from './theme.js';
import { PAGES } from './ui/pages/registry.js';
import { createResultsView } from './ui/resultsView.js';
import { createStartView } from './ui/startView.js';
import { createWhereView } from './ui/whereView.js';
import { loadUserData, watchUserData } from './userData.js';

/** Licencja i atrybucja prognozy pogody (server/core/weather.js). */
const MET_LICENSE_URL = 'https://api.met.no/doc/License';

/** Jak często sprawdzamy, czy w Warszawie minęła północ. */
const CLOCK_INTERVAL_MS = 30_000;

/** Nadaje teksty elementom z index.html. */
function bindStaticTexts() {
  // Logo: Inspektor Śledź rysowany w ui/herring.js (to samo SVG mówi w rozmowie z AI).
  document.getElementById('brand-mark')?.replaceWith(createHerring({ className: 'brand__mark' }));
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
  ), ' ', externalLink(
    STADIA_URL,
    {},
    h('span', { lang: 'en', text: () => t('stadia.attribution') }),
  ), ' ', externalLink(
    OPENMAPTILES_URL,
    {},
    h('span', { lang: 'en', text: () => t('openmaptiles.attribution') }),
  ));
  // Licencja MET Norway (NLOD 2.0 / CC BY 4.0) wymaga tej atrybucji.
  document.getElementById('weather-link').append(externalLink(
    MET_LICENSE_URL,
    {},
    h('span', { lang: 'en', text: () => t('weather.attribution') }),
  ));
}

function startViews() {
  const main = document.getElementById('main');
  const results = createResultsView();
  const pages = Object.entries(PAGES).map(([name, create]) => [name, create()]);
  const views = {
    start: createStartView(),
    where: createWhereView(),
    results: results.element,
    ...Object.fromEntries(pages.map(([name, page]) => [name, page.element])),
  };
  /** Przewinięcie każdego widoku i pytanie, którego dotyczy. */
  const scroll = {};
  const shownQuery = {};
  let current = null;
  main.replaceChildren(...Object.values(views));

  const renderTitle = () => {
    const name = t('app.name');
    const heading = views[state.view].querySelector('h2').textContent;
    document.title = state.view === 'start' ? name : `${heading} | ${name}`;
  };

  const showView = () => {
    const { view, search, pending } = state;
    const previous = current;
    const query = { where: pending?.id, results: search?.id }[view];
    if (previous) scroll[previous] = scrollY;
    // Nowe pytanie zaczyna się od góry, a powrót do widoku w tym samym miejscu.
    if (shownQuery[view] !== query) scroll[view] = 0;
    shownQuery[view] = query;
    current = view;

    for (const [name, element] of Object.entries(views)) element.hidden = name !== view;
    document.body.dataset.view = view;
    renderTitle();
    // Spóźniona odpowiedź nie może otworzyć wyników ani ustawić położenia po wyjściu z widoku.
    if (previous !== view && ['start', 'where'].includes(previous)) {
      cancelQuestion();
      cancelLocation();
    }
    if (view !== 'results') announce('');
    if (previous) {
      focusQuietly(views[view].querySelector('h2'));
      scrollTo({ top: scroll[view] ?? 0, behavior: 'instant' });
    }
    // Po odświeżeniu strony wyników nie ma w pamięci, więc pobieramy je ponownie.
    if (view === 'results' && state.results.status === 'idle') loadResults();
    // „Mapa” bez wyszukiwania (albo z takim, którego dzień minął) od razu pokazuje punkty na dziś.
    const hasCurrentSearch = search !== null && lastDay(search.params) >= state.today;
    if (view === 'start' && !hasCurrentSearch && !pending && state.districts.status !== 'loading') exploreToday();
  };
  subscribe(['visits'], showView);

  return {
    refresh() {
      for (const [, page] of pages) page.refresh?.();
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

  loadUserData();
  const applySimpleMode = () => { document.body.dataset.simpleMode = String(Boolean(state.profile.simpleMode)); };
  applySimpleMode();
  subscribe(['profile'], applySimpleMode);
  watchUserData();
  startLanguage();
  bindStaticTexts();
  const views = startViews();
  startTheme();
  // Przełącznik motywu stoi przed listą: na telefonie po lewej stronie paska (CSS przenosi go na dół panelu na komputerze).
  document.getElementById('menu').append(createThemeToggle(), createMenu());
  onLanguageChange(() => {
    announce('');
    refreshTexts();
    views.refresh();
  });
  startSkipLink();
  startRouter();
  // Aplikacja startuje na AI; gdy jednak startuje na pytaniu (np. stary wpis historii),
  // Mapa od razu pokazuje punkty na dziś. Po wejściu na Mapę robi to showView.
  loadDistricts().then(() => {
    const { search } = state;
    const hasCurrentSearch = search !== null && lastDay(search.params) >= state.today;
    if (!hasCurrentSearch && state.view === 'start') exploreToday();
  });

  setInterval(syncToday, CLOCK_INTERVAL_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncToday();
  });
}

start();
