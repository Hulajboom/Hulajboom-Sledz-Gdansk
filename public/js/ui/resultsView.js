import { hasPoint } from '../facts.js';
import { showOnMap, switchView } from '../actions.js';
import { selectActivity, showInList, showQuestion, showSection } from '../flow.js';
import { t } from '../i18n.js';
import { createMapPanel } from '../map.js';
import { state, subscribe } from '../state.js';
import { addToCalendar } from './calendarButton.js';
import { createCard, createSaveControl } from './card.js';
import {
  announce, bind, button, h,
} from './dom.js';
import { icon } from './icons.js';
import { createEmpty, createError, createLoading } from './resultStates.js';
import { createNotices, createProfileLink, createSummary } from './summary.js';
import { createHomeAssistant } from './homeAssistant.js';

/** Ta sama granica co w layout.css. */
const WIDE_QUERY = '(min-width: 1024px)';
/** Opóźnienie rozwinięcia mapy po najechaniu; przypadkowe przejechanie kursorem jej nie rozwija. */
const HOVER_DELAY_MS = 200;
/** Śródmieście to środek mapy. */
const CENTRE_DISTRICT = 'srodmiescie';

const countText = () => t('results.count', { count: state.results.total });
const partialText = () => t('results.partial', { shown: state.results.items.length, total: state.results.total });

/** Zapis do kalendarza z karty i z okienka mapy działa tak samo. */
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

/**
 * Ekran wyników: opis pytania, lista kart i mapa.
 * @returns {{ element: HTMLElement, refresh: () => void }}
 */
export function createResultsView() {
  const wide = matchMedia(WIDE_QUERY);
  /** @type {Map<string, ReturnType<typeof createCard>>} */
  let cards = new Map();
  /** Karta, z której można wrócić do znacznika. */
  let returnId = null;
  let shownLayout = 'list';
  let listScroll = 0;
  /** Zmiana samych wyników (nowe wyszukiwanie) nie przewija strony; robi to tylko kliknięcie. */
  let shownResults = null;

  const heading = h('h2', { id: 'results-title', class: 'title', tabindex: '-1', text: () => t('results.title') });
  const summary = h('div', { class: 'results__summary' });
  const notices = h('div', { class: 'stack' });
  const list = h('div', { class: 'results__list' });
  const afterMap = h('div', { tabindex: '-1', class: 'after-map' });
  const mapPanel = createMapPanel({
    isWide: () => wide.matches,
    onSelect: selectActivity,
    onShowInList: showInList,
    onSkip: () => afterMap.focus(),
    // W okienku znacznika można od razu dodać wydarzenie do kalendarza.
    popupActions: (item) => {
      const save = createSaveControl(item, saveContext(), { describedBy: `popup-title-${item.id}` });
      return save ? [save.button, save.note] : [];
    },
  });

  const assistant = createHomeAssistant({
    onClose: () => {
      delete element.dataset.assistant;
      // Po wyjściu z Głównej fokus zostaje tam, gdzie przeniósł go nowy widok.
      if (state.view === 'results') ask.focus();
    },
    onFocus: (id) => {
      selectActivity(id);
      mapPanel.reveal(id, { focus: false });
    },
    saveContext,
  });
  const ask = button({
    label: () => t('results.askAi'),
    icon: 'ai',
    variant: 'ask',
    on: { click: openAssistant },
  });

  /*
   * Mapa jest domyślnie rozwinięta (`state.layout === 'map'`). „Zwiń mapę” składa ją do niskiego
   * paska z prawdziwym podglądem; złożona rozwija się na chwilę po najechaniu kursorem albo
   * fokusie, a na stałe po kliknięciu.
   */
  const mapId = 'results-map';
  /** @type {'collapsed' | 'peek' | 'open'} */
  let mapState = 'collapsed';
  let peekTimer = 0;
  /** Element, który rozwinął mapę kliknięciem; po zwinięciu wraca na niego fokus. */
  let mapOpener = null;
  const expandMap = h(
    'button',
    {
      type: 'button',
      class: 'map-toggle map-toggle--expand',
      'aria-expanded': 'false',
      'aria-controls': mapId,
      on: { click: () => pinMap() },
    },
    // Cały pasek jest przyciskiem, a etykieta wygląda jak mały przycisk na dole podglądu.
    h('span', { class: 'map-toggle__chip' }, icon('map'), h('span', { text: () => t('map.expand') })),
  );
  const collapseMap = h(
    'button',
    {
      type: 'button',
      class: 'map-toggle map-toggle--collapse',
      'aria-expanded': 'true',
      'aria-controls': mapId,
      on: { click: () => unpinMap() },
    },
    icon('close'),
    h('span', { text: () => t('map.collapse') }),
  );
  const mapBox = h(
    'div',
    {
      id: mapId,
      class: 'results__map',
      'data-map': 'collapsed',
      on: {
        pointerenter: onMapEnter,
        pointerleave: onMapLeave,
        pointerdown: (event) => {
          // Kliknięcie w rozwiniętą na chwilę mapę zostawia ją otwartą.
          if (mapState === 'peek' && !event.target.closest('.map-toggle')) pinMap({ focusOpener: false });
        },
        focusin: () => { if (mapState === 'collapsed' && !isSimple()) setMapState('peek'); },
        focusout: (event) => {
          if (mapState === 'peek' && !mapBox.contains(event.relatedTarget)) setMapState('collapsed');
        },
        keydown: (event) => {
          // Okienko znacznika zamyka się pierwsze (map.js zatrzymuje wtedy Esc).
          if (event.key === 'Escape' && mapState !== 'collapsed') {
            event.preventDefault();
            unpinMap();
          }
        },
      },
    },
    mapPanel.element,
    expandMap,
    collapseMap,
  );
  const jump = h('button', {
    type: 'button',
    class: 'skip-link skip-link--map',
    text: () => t('map.jump'),
    on: { click: () => mapPanel.focus() },
  });
  const change = button({ label: () => t('results.change'), icon: 'edit', on: { click: showQuestion } });
  change.classList.add('button--small');
  /** „Szukaj bez profilu” stoi obok „Zmień pytanie”, gdy profil zmienił wyniki. */
  const profileSlot = h('div', { class: 'results__profile' });

  const element = h(
    'section',
    { class: 'view view--results', 'aria-labelledby': heading.id },
    h(
      'div',
      { class: 'results__content' },
      h(
        'div',
        { class: 'results__head' },
        h('div', { class: 'results__title' }, heading, h('div', { class: 'results__actions' }, change, profileSlot)),
        summary,
        notices,
      ),
      jump,
      list,
      assistant.element,
      h('div', { class: 'results__ask' }, ask),
    ),
    mapBox,
    afterMap,
  );

  /** Rozmowa zastępuje listę; mapa zostaje widoczna, także na telefonie (nad rozmową). */
  function openAssistant() {
    if (state.resultsView !== 'list') switchView('list');
    element.dataset.assistant = 'open';
    assistant.open();
  }

  // --- Mapa: złożona, na chwilę albo na stałe ---

  const canHover = matchMedia('(hover: hover) and (pointer: fine)');
  function isSimple() {
    return document.body.dataset.simpleMode === 'true';
  }

  function onMapEnter() {
    if (!canHover.matches || isSimple() || mapState !== 'collapsed') return;
    clearTimeout(peekTimer);
    // Krótkie opóźnienie: przypadkowe przejechanie kursorem nie rozwija mapy.
    peekTimer = setTimeout(() => { if (mapState === 'collapsed') setMapState('peek'); }, HOVER_DELAY_MS);
  }

  function onMapLeave() {
    clearTimeout(peekTimer);
    if (mapState === 'peek' && !mapBox.contains(document.activeElement)) setMapState('collapsed');
  }

  function pinMap({ focusOpener = true } = {}) {
    mapOpener = focusOpener ? document.activeElement : null;
    if (state.layout !== 'map') switchView('map');
    else setMapState('open');
  }

  function unpinMap() {
    const opener = mapOpener;
    mapOpener = null;
    if (state.layout === 'map') switchView('list');
    else setMapState('collapsed');
    if (opener?.isConnected && opener !== expandMap) opener.focus({ preventScroll: true });
    else if (mapBox.contains(document.activeElement)) expandMap.focus({ preventScroll: true });
  }

  /** @param {'collapsed' | 'peek' | 'open'} next */
  function setMapState(next) {
    if (next === mapState) return;
    const wasExpanded = mapState !== 'collapsed';
    mapState = next;
    mapBox.dataset.map = next;
    const isExpanded = next !== 'collapsed';
    bind(expandMap, 'aria-expanded', String(isExpanded));
    if (wasExpanded !== isExpanded) announce(t(isExpanded ? 'map.expanded' : 'map.collapsed'));
  }

  /** Czeka, aż mapa skończy się rozwijać, żeby znacznik wylądował na środku nowego widoku. */
  function afterMapResize() {
    const duration = parseFloat(getComputedStyle(mapBox).transitionDuration) || 0;
    if (duration === 0) return Promise.resolve();
    return new Promise((resolve) => {
      const finish = () => {
        mapBox.removeEventListener('transitionend', onEnd);
        resolve();
      };
      // Przejścia elementów w środku (np. przycisków) też wysyłają transitionend; liczy się tylko mapa.
      const onEnd = (event) => {
        if (event.target === mapBox && ['width', 'height'].includes(event.propertyName)) finish();
      };
      mapBox.addEventListener('transitionend', onEnd);
      setTimeout(finish, duration * 1000 + 100);
    });
  }

  // --- Wyniki ---

  function renderHead() {
    const { search, results, today } = state;
    if (!search) return;
    const { start } = search.params;
    const params = results.params ?? search.params;
    summary.replaceChildren(createSummary(params, start, today));
    profileSlot.replaceChildren(...(search.base ? [createProfileLink()] : []));
    notices.replaceChildren(...createNotices(search, params));
  }

  function renderList() {
    const { results, today } = state;
    cards = new Map();
    returnId = null;
    if (results.status === 'loading') list.replaceChildren(...createLoading());
    else if (results.status === 'error') list.replaceChildren(createError(results.error));
    else if (results.status === 'ready' && results.items.length === 0) {
      list.replaceChildren(createEmpty(results, results.params, today));
    } else if (results.status === 'ready') renderCards();
    else list.replaceChildren();
  }

  function renderCards() {
    const { results, today } = state;
    const { date, dateTo, start } = results.params;
    const context = {
      range: { date, dateTo },
      today,
      hasStart: start !== null,
      onShowOnMap: openOnMap,
      onOpen: onOpenRow,
      onBackToMarker: (id) => mapPanel.focusMarker(id),
      ...saveContext(),
    };
    cards = new Map(results.items.map((item) => [item.id, createCard(item, context)]));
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

  function updateMap() {
    const { results, search, districts } = state;
    const centre = districts.items.find(({ id }) => id === CENTRE_DISTRICT) ?? null;
    mapPanel.setData({
      viewKey: search?.id ?? null,
      isReady: districts.status !== 'loading',
      centre,
      start: search?.params.start ?? null,
      items: results.items.filter(hasPoint),
    });
  }

  // --- Lista i mapa ---

  /**
   * `state.layout === 'map'` znaczy: mapa rozwinięta (domyślnie). Bez wyników zostaje złożona.
   * Na telefonie po rozwinięciu kliknięciem przewijamy do mapy, a po zwinięciu wracamy do listy.
   */
  function renderLayout() {
    const { results, layout } = state;
    const hasItems = results.status === 'loading' || results.items.length > 0;
    const next = hasItems && layout === 'map' ? 'map' : 'list';
    const isNewResults = results !== shownResults;
    shownResults = results;
    // Wyniki mogą się wczytać w tle, gdy otwarta jest inna strona, a jej nie wolno przewijać.
    const canScroll = next !== shownLayout && !isNewResults && state.view === 'results' && !wide.matches;
    if (canScroll && next === 'map') listScroll = scrollY;
    shownLayout = next;
    element.dataset.layout = next;
    if (next === 'map') setMapState('open');
    else if (mapState === 'open') setMapState('collapsed');
    if (canScroll && next === 'map') {
      mapBox.scrollIntoView({ block: 'start', behavior: 'instant' });
      // Po rozwinięciu jeszcze raz, bo okienko znacznika mogło przesunąć stronę.
      afterMapResize().then(() => {
        if (mapState === 'open') mapBox.scrollIntoView({ block: 'start', behavior: 'instant' });
      });
    }
    if (canScroll && next === 'list') scrollTo({ top: listScroll, behavior: 'instant' });
  }

  function renderSelection() {
    const { selectedId } = state;
    if (returnId !== selectedId) returnId = null;
    for (const [id, card] of cards) {
      card.setSelected(id === selectedId, { canReturn: id === returnId && wide.matches });
    }
    mapPanel.select(selectedId);
  }

  /** Pokazuje wybraną pozycję tam, gdzie poprosił o to użytkownik. */
  async function reveal() {
    const { target, id } = state.reveal ?? {};
    if (target === 'map') {
      await afterMapResize();
      // Na szerokim ekranie lista zostaje widoczna, więc fokus nie musi jej opuszczać.
      const isShown = await mapPanel.reveal(id, { focus: !wide.matches });
      if (isShown && wide.matches && state.view === 'results') announce(t('card.selected'));
    }
    const card = target === 'card' ? cards.get(id) : null;
    if (!card) return;
    returnId = id;
    renderSelection();
    card.reveal();
  }

  /**
   * Rozwinięcie wiersza to kliknięcie wydarzenia: na szerokim ekranie rozwija mapę i pokazuje
   * znacznik. Na telefonie mapa jest nad listą, więc tylko zaznaczamy znacznik, żeby nie
   * przewijać strony spod palca; „Pokaż na mapie” rozwija ją wprost.
   */
  function onOpenRow(id) {
    const item = state.results.items.find((entry) => entry.id === id);
    if (!item) return;
    if (wide.matches && hasPoint(item)) openOnMap(id);
    else selectActivity(id);
  }

  /** Rozwija mapę na wydarzeniu; po „Zwiń mapę” albo Esc fokus wraca tam, skąd przyszło polecenie. */
  function openOnMap(id) {
    mapOpener = document.activeElement;
    showOnMap(id);
  }

  subscribe(['search', 'results', 'today'], renderHead);
  subscribe(['results'], () => {
    renderList();
    announceResults();
  });
  subscribe(['results', 'layout', 'resultsView'], renderLayout);
  subscribe(['results', 'selectedId'], renderSelection);
  subscribe(['results', 'search', 'districts'], updateMap);
  subscribe(['calendar'], () => {
    for (const card of cards.values()) card.refreshSaved();
  });
  subscribe(['reveal'], reveal);
  // Rozmowa kończy się po wyjściu z Głównej.
  subscribe(['visits'], () => {
    if (state.view !== 'results') assistant.close();
  });
  wide.addEventListener('change', () => {
    renderSelection();
    renderLayout();
  });

  return { element, refresh: () => mapPanel.refresh() };
}
