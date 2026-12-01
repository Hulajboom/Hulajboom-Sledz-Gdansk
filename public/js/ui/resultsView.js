import { hasPoint } from '../facts.js';
import { showOnMap, switchView } from '../actions.js';
import { selectActivity, showInList, showQuestion, showSection } from '../flow.js';
import { t } from '../i18n.js';
import { createMapPanel } from '../map.js';
import { state, subscribe } from '../state.js';
import { addToCalendar, createCalendarButton } from './calendarButton.js';
import { createCard } from './card.js';
import {
  announce, bind, button, focusQuietly, h,
} from './dom.js';
import { icon } from './icons.js';
import { createEmpty, createError, createLoading } from './resultStates.js';
import { createNotices, createSummary } from './summary.js';
import { createPlanView } from './planView.js';
import { planMapSegments, planStopNumbers } from './planHelpers.js';

/** Ta sama granica co w layout.css. */
const WIDE_QUERY = '(min-width: 1024px)';
/** Śródmieście to środek mapy. */
const CENTRE_DISTRICT = 'srodmiescie';

const countText = () => t('results.count', { count: state.results.total });
const partialText = () => t('results.partial', { shown: state.results.items.length, total: state.results.total });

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

  const heading = h('h2', { id: 'results-title', class: 'title', tabindex: '-1', text: () => t('results.title') });
  const summary = h('div');
  const notices = h('div', { class: 'stack' });
  const list = h('div', { class: 'results__list' });
  const planView = createPlanView();
  const plan = planView.element;
  const mapPlanNote = h('p', { class: 'plan-map-note', text: () => t('plan.mapNote') });
  const planTab = h('button', { type: 'button', class: 'toggle', 'aria-pressed': 'false', text: () => t('plan.tab'), on: { click: () => {
    switchView('plan');
    if (state.plan.status === 'idle') import('../actions.js').then(({ buildPlan }) => buildPlan().catch(() => {}));
  } } });
  const listTab = h('button', { type: 'button', class: 'toggle', 'aria-pressed': 'true', text: () => t('results.title'), on: { click: () => switchView('list') } });
  const afterMap = h('div', { tabindex: '-1', class: 'after-map' });
  const calendar = createCalendarButton({
    getActivity: () => state.results.items.find(({ id }) => id === state.selectedId) ?? null,
    // Komunikat i okienko mapy mogłyby się zasłaniać, więc widać tylko jedno z nich.
    onOpen: () => mapPanel.closePopup(),
  });
  const mapPanel = createMapPanel({
    corner: calendar.element,
    onPopupOpen: calendar.close,
    isWide: () => wide.matches,
    onSelect: selectActivity,
    onShowInList: showInList,
    onSkip: () => afterMap.focus(),
  });

  const layoutButtons = {
    list: layoutButton('list', () => t('results.list')),
    map: layoutButton('map', () => t('results.map')),
  };
  const layoutSwitch = h(
    'div',
    { class: 'layout-switch', role: 'group', 'aria-label': () => t('results.layout') },
    Object.values(layoutButtons),
  );
  const jump = h('button', {
    type: 'button',
    class: 'skip-link skip-link--map',
    text: () => t('map.jump'),
    on: { click: () => mapPanel.focus() },
  });

  const element = h(
    'section',
    { class: 'view view--results', 'aria-labelledby': heading.id },
    h(
      'div',
      { class: 'results__content' },
      h(
        'div',
        { class: 'results__head' },
        h(
          'div',
          { class: 'results__title' },
          heading,
          button({ label: () => t('results.change'), icon: 'edit', on: { click: showQuestion } }),
        ),
        summary,
        notices,
      ),
      jump,
      layoutSwitch,
      h('div', { class: 'plan__tabs', role: 'group', 'aria-label': () => t('results.layout') }, listTab, planTab),
      plan,
      list,
      h(
        'div',
        { class: 'results__ask' },
        button({
          label: () => t('results.askAi'),
          icon: 'ai',
          variant: 'ask',
          on: { click: () => showSection('ai') },
        }),
      ),
    ),
    h('div', { class: 'results__map' }, mapPlanNote, mapPanel.element),
    afterMap,
  );

  function layoutButton(layout, label) {
    return h(
      'button',
      { type: 'button', class: 'toggle', on: { click: () => switchView(layout) } },
      icon('check'),
      icon(layout),
      h('span', { text: label }),
    );
  }

  // --- Wyniki ---

  function renderHead() {
    const { search, results, today } = state;
    if (!search) return;
    const { start } = search.params;
    const params = results.params ?? search.params;
    summary.replaceChildren(createSummary(params, start, today));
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
      onShowOnMap: showOnMap,
      onBackToMarker: (id) => mapPanel.focusMarker(id),
      isSaved: (id) => state.calendar.some((event) => event.id === id),
      onSave: addToCalendar,
    };
    cards = new Map(results.items.map((item) => [item.id, createCard(item, context)]));
    list.replaceChildren(
      h(
        'p',
        { class: 'results__status tabular' },
        h('span', { text: countText }),
        isPartial() && h('span', { class: 'hint', text: partialText }),
      ),
      h('div', { class: 'cards' }, [...cards.values()].map((card) => card.element)),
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
    const activePlan = state.planBVisible ? state.plan.data?.planB : state.plan.data;
    const planItems = activePlan?.items ?? [];
    const planSegments = planMapSegments(planItems);
    // Linie są na mapie także wtedy, gdy plan jest ukryty, np. na telefonie.
    mapPlanNote.hidden = planSegments.length === 0;
    mapPanel.setData({
      viewKey: search?.id ?? null,
      isReady: districts.status !== 'loading',
      centre,
      start: search?.params.start ?? null,
      items: results.items.filter(hasPoint),
      planNumbers: planStopNumbers(planItems),
      planSegments,
    });
  }

  // --- Lista i mapa ---

  /** Bez wyników nie ma czego przełączać, więc zostaje lista. */
  function renderLayout() {
    const { results, layout } = state;
    const canSwitch = results.status === 'loading' || results.items.length > 0;
    if (!canSwitch && layoutSwitch.contains(document.activeElement)) focusQuietly(heading);
    layoutSwitch.hidden = !canSwitch;

    const next = canSwitch ? layout : 'list';
    // Wyniki mogą się wczytać w tle, gdy otwarta jest inna strona, a jej nie wolno przewijać.
    const canScroll = next !== shownLayout && state.view === 'results' && !wide.matches;
    if (canScroll && next === 'map') listScroll = scrollY;
    shownLayout = next;
    element.dataset.layout = next;
    const showPlan = state.resultsView === 'plan';
    plan.hidden = !showPlan;
    // Na wąskim ekranie listę ukrywa CSS, a na szerokim ma być widoczna obok mapy.
    list.hidden = showPlan;
    planTab.setAttribute('aria-pressed', String(showPlan));
    listTab.setAttribute('aria-pressed', String(!showPlan));
    for (const [name, control] of Object.entries(layoutButtons)) {
      bind(control, 'aria-pressed', String(name === next));
    }
    if (canScroll) scrollTo({ top: next === 'list' ? listScroll : mapTop(), behavior: 'instant' });
  }

  /** Przełącznik zostaje na górze okna, a mapa zajmuje resztę. */
  function mapTop() {
    return element.querySelector('.results__head').getBoundingClientRect().bottom + scrollY;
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
      // Na szerokim ekranie lista zostaje widoczna, więc fokus nie musi jej opuszczać.
      const isShown = await mapPanel.reveal(id, { focus: !wide.matches });
      if (isShown && wide.matches && state.view === 'results') announce(t('card.selected'));
    }
    const card = target === 'card' ? cards.get(id) : null;
    if (!card) return;
    returnId = id;
    renderSelection();
    focusQuietly(card.element);
    // Lista bywa długa, więc płynne przewijanie trwałoby kilka sekund.
    card.element.scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  subscribe(['search', 'results', 'today'], renderHead);
  subscribe(['results'], () => {
    renderList();
    announceResults();
  });
  subscribe(['results', 'layout', 'resultsView'], renderLayout);
  subscribe(['results', 'selectedId'], renderSelection);
  subscribe(['results', 'search', 'districts', 'plan', 'planBVisible'], updateMap);
  subscribe(['calendar'], () => {
    for (const card of cards.values()) card.refreshSaved();
  });
  subscribe(['reveal'], reveal);
  wide.addEventListener('change', renderSelection);

  return { element, refresh: () => { mapPanel.refresh(); planView.refresh(); } };
}
