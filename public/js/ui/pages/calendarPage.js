import { buildSavedPlan } from '../../actions.js';
import { eventsOnDay, finalDay, toIcs } from '../../calendar.js';
import { addDays, formatDays, formatMonth, formatWeekday, monthGrid } from '../../dates.js';
import { shortTitle, whenText } from '../../facts.js';
import { getLanguage, t } from '../../i18n.js';
import { state, subscribe } from '../../state.js';
import { removeEvent } from '../../userData.js';
import { bind, button, externalLink, focusQuietly, h } from '../dom.js';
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
  /** Dowolny dzień pokazywanego miesiąca. */
  let monthDay = state.today;
  let selectedDay = state.today;
  const status = h('p', { class: 'page-status', role: 'status' });
  const rangeLabel = h('h3', { class: 'calendar-month__title', 'aria-live': 'polite' });
  // Nagłówek dni tygodnia jest tylko dla oka; pełną datę czytnik dostaje z etykiety dnia.
  const weekdays = h('div', { class: 'calendar-month__weekdays', 'aria-hidden': 'true' });
  const dayButtons = h('div', { class: 'calendar-month__days', role: 'group', 'aria-label': () => t('calendar.chooseDay') });
  const month = h(
    'div', { class: 'calendar-month' },
    h('div', { class: 'calendar-month__bar' },
      button({ label: () => t('calendar.previousMonth'), icon: 'back', class: 'button button--secondary calendar-month__nav', 'aria-label': () => t('calendar.previousMonth'), on: { click: () => moveMonth(-1) } }),
      rangeLabel,
      button({ label: () => t('calendar.nextMonth'), icon: 'forward', class: 'button button--secondary calendar-month__nav', 'aria-label': () => t('calendar.nextMonth'), on: { click: () => moveMonth(1) } }),
    ),
    weekdays,
    dayButtons,
  );
  const selectedHeading = h('h3', { class: 'calendar-day-heading', 'aria-live': 'polite' });
  // Minione dni nie mają planu, więc tylko dla nich zostaje zwykła lista zapisanych wydarzeń.
  const list = h('ul', { class: 'calendar-event-list', role: 'list' });
  const empty = h('p', { class: 'calendar-empty', text: () => t('calendar.empty') });
  const emptyDay = h('p', { class: 'calendar-empty', text: () => t('calendar.emptyDay') });
  // Wydarzenia wybranego dnia pokazuje plan dnia; „Usuń” jest przy każdym przystanku.
  const plan = createPlanView({ navigate: false, saved: true, retry: () => requestPlan(true), onRemove: (id) => remove(id) });
  plan.element.classList.add('calendar-page__plan');
  const planSection = h(
    'section', { class: 'calendar-plan', 'aria-labelledby': 'calendar-plan-heading' },
    h('h3', { id: 'calendar-plan-heading', class: 'calendar-plan__heading', text: () => t('plan.title') }),
    plan.element,
  );
  const save = h(
    'div', { class: 'stack stack--tight calendar-download' },
    button({ label: () => t('calendar.download'), icon: 'calendar', on: { click: download } }),
  );
  const calendarContent = h('div', { class: 'calendar-page__content' }, empty, month, selectedHeading, emptyDay, list, planSection, save);
  const { element, heading } = createPageShell({
    name: 'calendar', title: () => t('calendar.title'), text: () => '',
  }, status, calendarContent);
  element.classList.add('calendar-page');
  element.querySelector('.page-title + p')?.remove();

  /** Przechodzi o miesiąc i zaznacza jego pierwszy dzień, a w bieżącym miesiącu dziś. */
  function moveMonth(amount) {
    const first = `${monthDay.slice(0, 8)}01`;
    const target = amount > 0 ? addDays(first, 31) : addDays(first, -1);
    monthDay = `${target.slice(0, 8)}01`;
    selectedDay = monthDay.slice(0, 7) === state.today.slice(0, 7) ? state.today : monthDay;
    render();
  }

  function selectDay(date) {
    selectedDay = date;
    // Dzień z sąsiedniego miesiąca przełącza siatkę na jego miesiąc.
    if (date.slice(0, 7) !== monthDay.slice(0, 7)) {
      monthDay = date;
      render();
      dayButtons.querySelector(`[data-date="${date}"]`)?.focus();
      return;
    }
    renderSelection();
  }

  /** Usuwa z kalendarza i przenosi fokus na kolejny „Usuń” albo na wybrany dzień, bo plan się przebudowuje. */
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

  /**
   * Plan układa serwer z wydarzeń zapisanych na wybrany dzień (`/api/plan/saved`).
   * Dni, które minęły, i dni bez wydarzeń nie mają planu, więc nie pytamy o nie serwera.
   */
  function requestPlan(force = false) {
    const ids = shownEvents().map(({ id }) => id);
    const hasPlan = ids.length > 0 && selectedDay >= state.today;
    planSection.hidden = !hasPlan;
    // Plan ma własny nagłówek z datą, więc drugi nad nim byłby powtórzeniem.
    selectedHeading.hidden = hasPlan;
    if (hasPlan) buildSavedPlan({ date: selectedDay, ids, force }).catch(() => {});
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
    const days = monthGrid(monthDay);
    const shownMonth = monthDay.slice(0, 7);
    bind(rangeLabel, 'text', () => formatMonth(monthDay, getLanguage()));
    weekdays.replaceChildren(...days.slice(0, 7).map((date) => h('span', {
      class: 'calendar-month__weekday', text: () => formatWeekday(date, getLanguage()),
    })));
    dayButtons.replaceChildren(...days.map((date) => {
      const events = eventsOnDay(state.calendar, date);
      const isToday = date === state.today;
      const classes = ['calendar-day'];
      if (date.slice(0, 7) !== shownMonth) classes.push('calendar-day--outside');
      if (date < state.today) classes.push('calendar-day--past');
      if (isToday) classes.push('calendar-day--today');
      return h('button', {
        type: 'button', class: classes.join(' '), 'data-date': date, 'aria-pressed': date === selectedDay ? 'true' : 'false',
        'aria-label': () => t('calendar.dayLabel', { date: formatDays({ date, dateTo: null }, getLanguage(), { today: state.today, weekday: 'long' }), count: events.length, today: isToday ? `, ${t('calendar.today')}` : '' }),
        on: { click: () => selectDay(date) },
      },
      h('span', { class: 'calendar-day__date tabular', text: date.slice(-2).replace(/^0/, '') }),
      events.length > 0 && dayTitles(events));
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
    const isPast = selectedDay < state.today;
    list.replaceChildren(...(isPast ? events.map(createItem) : []));
    const hasEvents = state.calendar.length > 0;
    empty.hidden = hasEvents;
    emptyDay.hidden = !hasEvents || events.length > 0;
    list.hidden = !isPast || events.length === 0;
    save.hidden = !hasEvents;
    requestPlan();
  }

  function render() {
    renderDays();
    renderSelection();
  }
  subscribe(['calendar'], render);
  subscribe(['today'], () => { monthDay = state.today; selectedDay = state.today; render(); });
  subscribe(['visits'], () => bind(status, 'text', ''));
  // Start, tempo i „bez schodów” pochodzą z profilu, więc po jego zmianie plan liczymy od nowa.
  subscribe(['profile'], () => requestPlan(true));
  render();
  return { element, refresh: plan.refresh };
}

/** Ile tytułów mieści dzień w siatce; resztę streszcza „+N”. */
const DAY_TITLES = 3;

/**
 * Krótkie tytuły zapisanych wydarzeń w kafelku dnia. Datę i liczbę wydarzeń czytnik dostaje
 * z `aria-label` przycisku, więc tytuły są dla niego ukryte.
 * Na wąskim ekranie tytuły się nie mieszczą, więc CSS pokazuje zamiast nich sam licznik („--narrow”).
 * @param {import('../../calendar.js').SavedEvent[]} events
 */
function dayTitles(events) {
  const shown = events.slice(0, DAY_TITLES);
  const rest = events.length - shown.length;
  return h('span', { class: 'calendar-day__events', 'aria-hidden': 'true' },
    ...shown.map((event) => h('span', {
      class: 'calendar-day__event', lang: 'pl', text: shortTitle(event.title) ?? event.title,
    })),
    rest > 0 && h('span', { class: 'calendar-day__more calendar-day__more--wide tabular', text: `+${rest}` }),
    h('span', { class: 'calendar-day__more calendar-day__more--narrow tabular', text: String(events.length) }),
  );
}
