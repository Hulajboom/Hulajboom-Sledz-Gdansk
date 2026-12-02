import { finalDay, toIcs } from '../../calendar.js';
import { whenText } from '../../facts.js';
import { getLanguage, t } from '../../i18n.js';
import { state, subscribe } from '../../state.js';
import { removeEvent } from '../../userData.js';
import { bind, button, externalLink, focusQuietly, h } from '../dom.js';
import { createPageShell } from './pageShell.js';

function download() {
  const url = URL.createObjectURL(new Blob([toIcs(state.calendar, new Date())], { type: 'text/calendar;charset=utf-8' }));
  const link = h('a', { href: url, download: 'sledz-gdansk.ics' });
  link.click();
  // Niektóre przeglądarki czytają plik dopiero po kliknięciu.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** @returns {{ element: HTMLElement }} */
export function createCalendarPage() {
  const status = h('p', { class: 'page-status', role: 'status' });
  const list = h('ul', { class: 'cards', role: 'list' });
  const empty = h('p', { text: () => t('calendar.empty') });
  const save = h(
    'div',
    { class: 'stack stack--tight' },
    button({ label: () => t('calendar.download'), icon: 'calendar', on: { click: download } }),
  );
  const { element, heading } = createPageShell({
    name: 'calendar', title: () => t('calendar.title'), text: () => t('calendar.text'),
  }, status, empty, list, save);
  element.classList.add('calendar-page');

  function remove(id) {
    const index = state.calendar.findIndex((event) => event.id === id);
    const isRemoved = removeEvent(id);
    bind(status, 'text', () => t(isRemoved ? 'calendar.removed' : 'calendar.failed'));
    if (!isRemoved) return;
    // Kliknięty przycisk zniknął, więc fokus przechodzi na sąsiedni albo na tytuł.
    const buttons = list.querySelectorAll('.saved-event__remove');
    const next = buttons[Math.min(index, buttons.length - 1)];
    if (next) next.focus();
    else focusQuietly(heading);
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
      'li',
      { class: 'card saved-event' },
      h('h3', { id: titleId, class: 'saved-event__title', lang: 'pl', text: event.title }),
      h(
        'p',
        { class: 'saved-event__when' },
        h('span', { class: 'tabular', text: () => whenText(event, getLanguage(), state.today) }),
        finalDay(event) < state.today && h('span', { class: 'saved-event__past', text: () => t('calendar.past') }),
      ),
      place ? h('p', { lang: 'pl', text: place }) : h('p', { class: 'no-data', text: () => t('fact.noData') }),
      h(
        'div',
        { class: 'saved-event__actions' },
        createDetails(event, titleId),
        button({
          label: () => t('calendar.remove'),
          icon: 'close',
          class: 'button button--secondary button--small saved-event__remove',
          'aria-describedby': titleId,
          on: { click: () => remove(event.id) },
        }),
      ),
    );
  }

  function render() {
    const hasEvents = state.calendar.length > 0;
    empty.hidden = hasEvents;
    list.hidden = !hasEvents;
    save.hidden = !hasEvents;
    list.replaceChildren(...state.calendar.map(createItem));
  }
  subscribe(['calendar', 'today'], render);
  // Stary komunikat nie może wrócić przy następnym otwarciu strony.
  subscribe(['visits'], () => bind(status, 'text', ''));
  render();
  return { element };
}
