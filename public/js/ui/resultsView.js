import { hasPoint, pointsFirst } from '../facts.js';
import { switchView } from '../actions.js';
import { selectActivity, showInList, showQuestion, showSection } from '../flow.js';
import { t } from '../i18n.js';
import { createMapPanel } from '../map.js';
import { state, subscribe } from '../state.js';
import { addToCalendar } from './calendarButton.js';
import { createCard } from './card.js';
import {
  announce, bind, button, focusQuietly, h,
} from './dom.js';
import { icon } from './icons.js';
import { createEmpty, createError, createLoading } from './resultStates.js';
import { createNotices, createProfileLink, createSummary } from './summary.js';
import { createHomeAssistant } from './homeAssistant.js';
import { createMapTile } from './mapTile.js';

/** Ta sama granica co w layout.css. */
const WIDE_QUERY = '(min-width: 1024px)';
/** Śródmieście to środek mapy. */
const CENTRE_DISTRICT = 'srodmiescie';
/** Przeciągnięcie dolnego panelu w dół o tyle pikseli go zamyka. */
const SHEET_CLOSE_PX = 64;

const countText = () => t('results.count', { count: state.results.total });
const partialText = () => t('results.partial', { shown: state.results.items.length, total: state.results.total });

/** Zapis do kalendarza z wiersza listy i z kafelka mapy działa tak samo. */
function saveContext() {
  return {
    today: state.today,
    isSaved: (id) => state.calendar.some((event) => event.id === id),
    onSave: addToCalendar,
    onOpenCalendar: () => showSection('calendar'),
  };
}

function isPartial() {
  return state.results.total > state.results.items.length;
}

/** Panel z listą jest otwarty, gdy aktywną zakładką wyników jest lista. */
const isPanelOpen = () => state.resultsView === 'list';

/**
 * Zakładka „Mapa”: mapa na cały ekran z punktami, pływający pasek wyszukiwania, kafelek
 * ze szczegółami punktu i lista w wysuwanym panelu (z lewej na komputerze, z dołu na telefonie).
 * @returns {{ element: HTMLElement, refresh: () => void }}
 */
export function createResultsView() {
  const wide = matchMedia(WIDE_QUERY);
  /** @type {Map<string, ReturnType<typeof createCard>>} */
  let cards = new Map();
  /** Karta, z której można wrócić do znacznika. */
  let returnId = null;

  // Nagłówek strony jest tylko dla czytnika i tytułu karty; na ekranie widać mapę.
  const heading = h('h2', { id: 'results-title', class: 'visually-hidden', tabindex: '-1', text: () => t('results.mapTitle') });
  const summary = h('div', { class: 'results__summary' });
  const notices = h('div', { class: 'stack results__notices' });
  const list = h('div', { class: 'results__list' });
  /** Wiersze listy i kafelek liczą dojazd tylko wtedy, gdy wyszukiwanie miało start. */
  const tileContext = () => ({
    range: { date: state.results.params?.date ?? state.today, dateTo: state.results.params?.dateTo ?? null },
    hasStart: (state.results.params ?? state.search?.params)?.start != null,
    ...saveContext(),
  });

  const tile = createMapTile({
    context: tileContext,
    onShowInList: (id) => {
      // Na telefonie dolny panel zasłoniłby kafelek, więc go zamykamy.
      if (!wide.matches) tile.close();
      showInList(id);
    },
    onClose: ({ returnFocus, id }) => {
      mapPanel.clearOpen();
      if (returnFocus && id && !mapPanel.focusMarker(id)) focusQuietly(heading);
      element.dataset.tile = 'closed';
    },
    onChange: (id) => selectActivity(id),
  });

  const mapPanel = createMapPanel({
    onActivate: (items) => openTile(items, { focus: true }),
    onBackgroundClick: () => tile.close(),
    onSkip: () => (wide.matches ? panelTab : handle).focus(),
  });

  const assistant = createHomeAssistant({
    onClose: () => {
      delete element.dataset.assistant;
      if (state.view === 'results') ask.focus();
    },
    onFocus: (id) => {
      selectActivity(id);
      revealOnMap(id, { focus: false });
    },
    saveContext,
  });
  const ask = button({
    label: () => t('results.askAi'),
    icon: 'ai',
    variant: 'ask',
    on: { click: openAssistant },
  });

  // --- Pasek nad mapą: pytanie i filtry jako chipy ---

  const search = h(
    'button',
    { type: 'button', class: 'results__search', on: { click: showQuestion } },
    icon('edit'),
    h('span', { class: 'results__search-text', text: () => t('map.searchBar') }),
  );
  const profileSlot = h('div', { class: 'results__profile' });
  const statusChip = h('button', {
    type: 'button',
    class: 'results__chip results__chip--status',
    'aria-controls': 'results-panel',
    on: { click: () => switchView('list') },
  });
  const noPointChip = h('button', {
    type: 'button',
    class: 'results__chip',
    hidden: true,
    'aria-controls': 'results-panel',
    on: { click: () => switchView('list') },
  });
  const bar = h(
    'div',
    { class: 'results__bar' },
    search,
    h('div', { class: 'results__chips' }, summary, profileSlot, statusChip, noPointChip),
  );

  // --- Panel z listą ---

  const panelTitle = h('h3', { id: 'results-panel-title', class: 'results__panel-title', tabindex: '-1', text: () => t('results.title') });
  const sheetClose = h(
    'button',
    {
      type: 'button',
      class: 'results__sheet-close',
      'aria-label': () => t('panel.closeSheet'),
      title: () => t('panel.closeSheet'),
      'aria-controls': 'results-panel',
      on: { click: () => closePanel({ focus: true }) },
    },
    icon('chevron'),
  );
  const panelHead = h(
    'div',
    { class: 'results__panel-head' },
    h('span', { class: 'results__grabber', 'aria-hidden': 'true' }),
    panelTitle,
    sheetClose,
  );
  const panel = h(
    'section',
    { id: 'results-panel', class: 'results__panel', 'aria-labelledby': 'results-panel-title' },
    panelHead,
    h('div', { class: 'results__panel-body' }, notices, list, assistant.element),
  );
  // Komputer: mała zakładka ze strzałką przy lewej krawędzi mapy (jak w Google Maps).
  const panelTab = h(
    'button',
    {
      type: 'button',
      class: 'results__panel-tab',
      'aria-controls': 'results-panel',
      on: { click: () => (isPanelOpen() ? closePanel({ focus: false }) : openPanel()) },
    },
    icon('chevron'),
  );
  // Telefon: uchwyt „Lista (N)” nad dolnym menu.
  const handle = h(
    'button',
    {
      type: 'button',
      class: 'results__handle',
      'aria-controls': 'results-panel',
      on: { click: openPanel },
    },
    icon('list'),
    h('span', { text: () => t('panel.handle', { count: state.results.items.length }) }),
  );

  const mapBox = h('div', { id: 'results-map', class: 'results__map' }, mapPanel.element);

  const element = h(
    'section',
    { class: 'view view--results', 'aria-labelledby': heading.id, 'data-tile': 'closed' },
    heading,
    mapBox,
    bar,
    panel,
    panelTab,
    tile.element,
    h('div', { class: 'results__floating' }, handle, h('div', { class: 'results__ask' }, ask)),
  );

  /** Rozmowa zastępuje listę w panelu; mapa zostaje widoczna. */
  function openAssistant() {
    tile.close();
    element.dataset.assistant = 'open';
    switchView('list');
    assistant.open();
  }

  // --- Panel ---

  function openPanel() {
    if (!wide.matches) tile.close();
    switchView('list');
    focusQuietly(panelTitle);
  }

  function closePanel({ focus }) {
    switchView('map');
    if (focus) (wide.matches ? panelTab : handle).focus();
  }

  function renderPanel() {
    const isOpen = isPanelOpen();
    element.dataset.panel = isOpen ? 'open' : 'closed';
    panel.inert = !isOpen;
    bind(panelTab, 'aria-expanded', String(isOpen));
    bind(handle, 'aria-expanded', String(isOpen));
    const tabLabel = () => t(isOpen ? 'panel.close' : 'panel.open');
    bind(panelTab, 'aria-label', tabLabel);
    bind(panelTab, 'title', tabLabel);
    // Otwarty panel może zasłonić znacznik z kafelkiem, więc przesuwamy mapę.
    if (tile.isOpen()) requestAnimationFrame(() => mapPanel.keepOpenVisible(insets()));
  }

  // Przeciągnięcie nagłówka dolnego panelu w dół zamyka go (telefon).
  let dragStart = null;
  panelHead.addEventListener('pointerdown', (event) => {
    if (wide.matches || event.target.closest('button')) return;
    dragStart = event.clientY;
    panelHead.setPointerCapture(event.pointerId);
  });
  panelHead.addEventListener('pointermove', (event) => {
    if (dragStart === null) return;
    panel.style.setProperty('--drag', `${Math.max(0, event.clientY - dragStart)}px`);
  });
  const endDrag = (event) => {
    if (dragStart === null) return;
    const distance = event.clientY - dragStart;
    dragStart = null;
    panel.style.removeProperty('--drag');
    if (distance > SHEET_CLOSE_PX) closePanel({ focus: false });
  };
  panelHead.addEventListener('pointerup', endDrag);
  panelHead.addEventListener('pointercancel', endDrag);

  // --- Kafelek ---

  /** Brzegi mapy zasłonięte paskiem, panelem i kafelkiem, żeby znacznik nie chował się pod nimi. */
  function insets() {
    const box = mapBox.getBoundingClientRect();
    const barBox = bar.getBoundingClientRect();
    const tileBox = tile.isOpen() ? tile.element.getBoundingClientRect() : null;
    return {
      top: Math.max(0, barBox.bottom - box.top),
      right: 0,
      bottom: tileBox ? Math.max(0, box.bottom - tileBox.top) : 0,
      left: wide.matches ? Math.max(0, coveredRight() - box.left) : 0,
    };
  }

  /** Prawa krawędź tego, co zasłania mapę z lewej na komputerze: bocznego menu i otwartego panelu. */
  function coveredRight() {
    const menu = document.getElementById('menu');
    const menuRight = menu && !menu.classList.contains('is-collapsed') ? menu.getBoundingClientRect().right : 0;
    // Panel się wysuwa, więc liczymy jego docelowe miejsce, a nie bieżące w trakcie animacji.
    const panelRight = isPanelOpen() ? panel.offsetLeft + panel.offsetWidth : 0;
    return Math.max(menuRight, panelRight);
  }

  function openTile(items, { id = null, focus }) {
    tile.open(items, { id, focus });
    element.dataset.tile = 'open';
    selectActivity(tile.currentId());
    requestAnimationFrame(() => mapPanel.keepOpenVisible(insets()));
  }

  /** Pokazuje znacznik pozycji i otwiera jego kafelek. @returns {Promise<boolean>} */
  async function revealOnMap(id, { focus }) {
    const items = await mapPanel.reveal(id, insets());
    if (!items) return false;
    openTile(items, { id, focus });
    return true;
  }

  // --- Wyniki ---

  function renderHead() {
    const { search: query, results, today } = state;
    if (!query) return;
    const { start } = query.params;
    const params = results.params ?? query.params;
    summary.replaceChildren(createSummary(params, start, today));
    profileSlot.replaceChildren(...(query.base ? [createProfileLink()] : []));
    notices.replaceChildren(...createNotices(query, params));
  }

  function renderStatus() {
    const { status, items } = state.results;
    const withoutPoint = items.filter((item) => !hasPoint(item)).length;
    bind(statusChip, 'text', () => {
      if (status === 'loading') return t('results.loading');
      if (status === 'error') return t('error.title');
      return countText();
    });
    statusChip.hidden = status === 'idle';
    noPointChip.hidden = withoutPoint === 0;
    bind(noPointChip, 'text', () => t('map.noPointCount', { count: withoutPoint }));
    bind(handle.lastElementChild, 'text', () => t('panel.handle', { count: items.length }));
  }

  function renderList() {
    const { results } = state;
    cards = new Map();
    returnId = null;
    if (results.status === 'loading') list.replaceChildren(...createLoading());
    else if (results.status === 'error') list.replaceChildren(createError(results.error));
    else if (results.status === 'ready' && results.items.length === 0) {
      list.replaceChildren(createEmpty(results, results.params, state.today));
    } else if (results.status === 'ready') renderCards();
    else list.replaceChildren();
  }

  /** Najpierw pozycje z punktem na mapie (w kolejności wyników), na końcu te bez miejsca. */
  function renderCards() {
    const { results, today } = state;
    const { date, dateTo, start } = results.params;
    const context = {
      range: { date, dateTo },
      today,
      hasStart: start !== null,
      onShowOnMap: showOnMapFromList,
      onOpen: onOpenRow,
      onBackToMarker: (id) => mapPanel.focusMarker(id),
      ...saveContext(),
    };
    cards = new Map(pointsFirst(results.items).map((item) => [item.id, createCard(item, context)]));
    list.replaceChildren(
      h(
        'p',
        { class: 'results__status tabular' },
        h('span', { text: countText }),
        isPartial() && h('span', { class: 'hint', text: partialText }),
      ),
      h('div', { class: 'cards event-rows' }, [...cards.values()].map((card) => card.element)),
    );
  }

  function announceResults() {
    const { status, items, error, isDataMissing } = state.results;
    if (state.view !== 'results') return;
    if (status === 'error') announce(`${t('error.title')}. ${t(`error.${error}`)}`);
    if (status !== 'ready') return;
    if (isDataMissing) announce(t('empty.noDataTitle'));
    else if (items.length === 0) announce(t('results.none'));
    else announce(isPartial() ? `${countText()}. ${partialText()}` : countText());
  }

  /** Bez wyników albo przy błędzie mapa jest pusta, więc otwieramy panel z wyjaśnieniem. */
  function openPanelWhenEmpty() {
    const { status, items } = state.results;
    const isEmpty = status === 'error' || (status === 'ready' && items.length === 0);
    if (isEmpty && !isPanelOpen()) queueMicrotask(() => switchView('list'));
  }

  function updateMap() {
    const { results, search: query, districts } = state;
    const centre = districts.items.find(({ id }) => id === CENTRE_DISTRICT) ?? null;
    tile.close();
    mapPanel.setData({
      viewKey: query?.id ?? null,
      isReady: districts.status !== 'loading',
      centre,
      start: query?.params.start ?? null,
      items: results.items.filter(hasPoint),
    });
  }

  function renderSelection() {
    const { selectedId } = state;
    if (returnId !== selectedId) returnId = null;
    for (const [id, card] of cards) {
      card.setSelected(id === selectedId, { canReturn: id === returnId && wide.matches });
    }
    mapPanel.select(selectedId);
  }

  /** Pokazuje wybraną pozycję tam, gdzie poprosił o to użytkownik (np. asystent albo kafelek). */
  async function reveal() {
    const { target, id } = state.reveal ?? {};
    if (target === 'map') {
      const isShown = await revealOnMap(id, { focus: true });
      if (!isShown) announce(t('card.noPoint'));
      return;
    }
    const card = target === 'card' ? cards.get(id) : null;
    if (!card) return;
    returnId = id;
    renderSelection();
    card.reveal();
  }

  /**
   * Rozwinięcie wiersza na komputerze otwiera kafelek punktu (panel zostaje otwarty). Na
   * telefonie dolny panel zasłania mapę, więc tylko zaznaczamy pozycję; „Pokaż na mapie”
   * zamyka panel i otwiera kafelek.
   */
  function onOpenRow(id) {
    const item = state.results.items.find((entry) => entry.id === id);
    if (!item) return;
    if (wide.matches && hasPoint(item)) revealOnMap(id, { focus: false });
    else selectActivity(id);
  }

  function showOnMapFromList(id) {
    if (!wide.matches) switchView('map');
    revealOnMap(id, { focus: true });
  }

  subscribe(['search', 'results', 'today'], renderHead);
  subscribe(['results'], () => {
    renderList();
    renderStatus();
    announceResults();
    openPanelWhenEmpty();
  });
  subscribe(['resultsView'], renderPanel);
  subscribe(['results', 'selectedId'], renderSelection);
  subscribe(['results', 'search', 'districts'], updateMap);
  subscribe(['calendar'], () => {
    for (const card of cards.values()) card.refreshSaved();
    tile.refreshSaved();
  });
  subscribe(['reveal'], reveal);
  // Rozmowa kończy się po wyjściu z mapy.
  subscribe(['visits'], () => {
    if (state.view !== 'results') {
      assistant.close();
      tile.close();
    }
  });
  wide.addEventListener('change', () => {
    renderSelection();
    renderPanel();
  });
  renderPanel();
  renderStatus();

  return { element, refresh: () => mapPanel.refresh() };
}
