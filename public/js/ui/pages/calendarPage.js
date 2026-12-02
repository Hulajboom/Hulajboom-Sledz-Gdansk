import { buildPlan } from '../../actions.js';
import { eventsOnDay, finalDay, toIcs } from '../../calendar.js';
import { addDays, formatDays, formatWeekday, listDays } from '../../dates.js';
import { whenText } from '../../facts.js';
import { getLanguage, t } from '../../i18n.js';
import { state, subscribe } from '../../state.js';
import { removeEvent } from '../../userData.js';
import { bind, button, externalLink, focusQuietly, h } from '../dom.js';
import { icon } from '../icons.js';
import { createPageShell } from './pageShell.js';
import { createPlanView } from '../planView.js';

function download() {
  const url = URL.createObjectURL(new Blob([toIcs(state.calendar, new Date())], { type: 'text/calendar;charset=utf-8' }));
  const link = h('a', { href: url, download: 'sledz-gdansk.ics' });
  link.click();
  // Niektóre przeglądarki czytają plik dopiero po kliknięciu.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** @returns {{ element: HTMLElement }} */
export function createCalendarPage() {
  let weekStart = state.today;
  let selectedDay = state.today;
  const status = h('p', { class: 'page-status', role: 'status' });
  const rangeLabel = h('p', { class: 'calendar-week__range', 'aria-live': 'polite' });
  const dayButtons = h('div', { class: 'calendar-week__days', role: 'group', 'aria-label': () => t('calendar.chooseDay') });
  const week = h(
    'div', { class: 'calendar-week' },
    button({ label: () => t('calendar.previousWeek'), icon: 'back', class: 'button button--secondary calendar-week__nav', 'aria-label': () => t('calendar.previousWeek'), on: { click: () => moveWeek(-7) } }),
    rangeLabel,
    button({ label: () => t('calendar.nextWeek'), icon: 'forward', class: 'button button--secondary calendar-week__nav', 'aria-label': () => t('calendar.nextWeek'), on: { click: () => moveWeek(7) } }),
    dayButtons,
  );
  const selectedHeading = h('h3', { class: 'calendar-day-heading', 'aria-live': 'polite' });
  const list = h('ul', { class: 'calendar-event-list', role: 'list' });
  const empty = h('p', { class: 'calendar-empty', text: () => t('calendar.empty') });
  const emptyDay = h('p', { class: 'calendar-empty', text: () => t('calendar.emptyDay') });
  let activeView = 'calendar';
  const calendarTab = viewButton('calendar.title', 'calendar', true, () => showView('calendar'));
  const planTab = viewButton('plan.title', 'distance', false, () => showView('plan'));
  const viewSwitch = h('div', {
    class: 'layout-switch calendar-view-switch',
    role: 'group',
    'aria-label': () => t('calendar.view'),
  }, calendarTab, planTab);
  const plan = createPlanView({ navigate: false });
  plan.element.classList.add('calendar-page__plan');
  plan.element.hidden = true;
  const save = h(
    'div', { class: 'stack stack--tight calendar-download' },
    button({ label: () => t('calendar.download'), icon: 'calendar', on: { click: download } }),
  );
  const calendarContent = h('div', { class: 'calendar-page__content' }, week, selectedHeading, empty, emptyDay, list, save);
  const { element, heading } = createPageShell({
    name: 'calendar', title: () => t('calendar.title'), text: () => '',
  }, status, viewSwitch, calendarContent, plan.element);
  element.classList.add('calendar-page');
  element.querySelector('.page-title + p')?.remove();

  function moveWeek(amount) {
    weekStart = addDays(weekStart, amount);
    selectedDay = weekStart;
    render();
  }

  function remove(id) {
    const index = shownEvents().findIndex((event) => event.id === id);
    const isRemoved = removeEvent(id);
    bind(status, 'text', () => t(isRemoved ? 'calendar.removed' : 'calendar.failed'));
    if (!isRemoved) return;
    const buttons = list.querySelectorAll('.saved-event__remove');
    const next = buttons[Math.min(index, buttons.length - 1)];
    if (next) next.focus();
    else focusQuietly(dayButtons.querySelector('[aria-pressed="true"]') ?? heading);
  }

  function shownEvents() {
    return eventsOnDay(state.calendar, selectedDay);
  }

  function showView(view) {
    activeView = view;
    const showPlan = view === 'plan';
    calendarTab.setAttribute('aria-pressed', String(!showPlan));
    planTab.setAttribute('aria-pressed', String(showPlan));
    calendarContent.hidden = showPlan;
    plan.element.hidden = !showPlan;
    const hasPlanContext = state.search && state.results.status === 'ready' && state.results.items.length > 0;
    if (showPlan && hasPlanContext && state.plan.status === 'idle') buildPlan({ navigate: false }).catch(() => {});
  }

  /** Zwięzły, dostępny link do strony wydarzenia; niepoprawne adresy są pomijane. */
  function createDetails(event, titleId) {
    return externalLink(event.source?.url, {
      class: 'link saved-event__source-link',
      'aria-label': () => t('calendar.sourceLink'),
      'aria-describedby': titleId,
    });
  }

  function createItem(event) {
    const titleId = `saved-${event.id}`;
    const place = [event.venueName, event.address].filter(Boolean).join(', ');
    return h(
      'li', { class: 'calendar-event' },
      h('h4', { id: titleId, class: 'saved-event__title', lang: 'pl', text: event.title }),
      h('p', { class: 'saved-event__when' },
        h('span', { class: 'tabular', text: () => whenText(event, getLanguage(), state.today) }),
        finalDay(event) < state.today && h('span', { class: 'saved-event__past', text: () => t('calendar.past') }),
      ),
      place ? h('p', { class: 'calendar-event__place', lang: 'pl', text: place }) : h('p', { class: 'calendar-event__place no-data', text: () => t('fact.noData') }),
      h('div', { class: 'saved-event__actions' }, createDetails(event, titleId), button({
        label: () => t('calendar.remove'), icon: 'close',
        class: 'button button--secondary button--small saved-event__remove',
        'aria-describedby': titleId, on: { click: () => remove(event.id) },
      })),
    );
  }

  function renderDays() {
    const days = listDays(weekStart, addDays(weekStart, 6));
    bind(rangeLabel, 'text', () => formatDays({ date: days[0], dateTo: days.at(-1) }, getLanguage(), { today: state.today, weekday: null }));
    dayButtons.replaceChildren(...days.map((date) => {
      const count = eventsOnDay(state.calendar, date).length;
      const isToday = date === state.today;
      return h('button', {
        type: 'button', class: 'calendar-day', 'data-date': date, 'aria-pressed': date === selectedDay ? 'true' : 'false',
        'aria-label': () => t('calendar.dayLabel', { date: formatDays({ date, dateTo: null }, getLanguage(), { today: state.today, weekday: 'long' }), count, today: isToday ? `, ${t('calendar.today')}` : '' }),
        on: { click: () => { selectedDay = date; renderSelection(); } },
      },
      h('span', { class: 'calendar-day__name', text: () => formatWeekday(date, getLanguage()) }),
      h('span', { class: 'calendar-day__date tabular', text: date.slice(-2).replace(/^0/, '') }),
      isToday && h('span', { class: 'calendar-day__today', text: () => t('calendar.today') }),
      count > 0 && h('span', { class: 'calendar-day__events' },
        h('span', { class: 'calendar-day__dot', 'aria-hidden': 'true' }),
        h('span', { class: 'calendar-day__count', text: count }),
      ));
    }));
  }

  function renderSelection() {
    for (const dayButton of dayButtons.querySelectorAll('.calendar-day')) {
      const { date } = dayButton.dataset;
      bind(dayButton, 'aria-pressed', date === selectedDay ? 'true' : 'false');
      dayButton.classList.toggle('is-selected', date === selectedDay);
    }
    bind(selectedHeading, 'text', () => formatDays({ date: selectedDay, dateTo: null }, getLanguage(), { today: state.today, weekday: 'long' }));
    const events = shownEvents();
    list.replaceChildren(...events.map(createItem));
    const hasEvents = state.calendar.length > 0;
    empty.hidden = hasEvents;
    week.hidden = false;
    selectedHeading.hidden = false;
    emptyDay.hidden = !hasEvents || events.length > 0;
    list.hidden = !hasEvents || events.length === 0;
    save.hidden = !hasEvents;
  }

  function render() {
    renderDays();
    renderSelection();
  }
  subscribe(['calendar'], render);
  subscribe(['today'], () => { weekStart = state.today; selectedDay = state.today; render(); });
  subscribe(['visits'], () => bind(status, 'text', ''));
  render();
  return { element, refresh: plan.refresh };
}

function viewButton(labelKey, iconName, selected, onClick) {
  return h('button', {
    type: 'button',
    class: 'toggle',
    'aria-pressed': String(selected),
    on: { click: onClick },
  }, icon('check'), icon(iconName), h('span', { text: () => t(labelKey) }));
}
