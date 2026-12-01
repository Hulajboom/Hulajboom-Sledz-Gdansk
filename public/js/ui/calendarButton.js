import { showSection } from '../flow.js';
import { t } from '../i18n.js';
import { subscribe } from '../state.js';
import { announce, bind, button, h } from './dom.js';

/**
 * Dodaje wydarzenie do kalendarza. Na razie niczego nie zapisuje i mówi o tym wprost.
 * Prawdziwy kalendarz zastąpi tylko tę funkcję.
 *
 * @param {import('../facts.js').Activity | null} activity pozycja wybrana na liście lub mapie
 * @returns {string[]} klucze i18n zdań, które zobaczy użytkownik
 */
export function addToCalendar(activity) {
  return ['saving.notReady', ...(activity ? [] : ['saving.selectFirst'])];
}

/**
 * Przycisk „Dodaj do kalendarza” z komunikatem, który można zamknąć.
 * @param {{ getActivity: () => import('../facts.js').Activity | null, onOpen: () => void }} options
 * @returns {{ element: HTMLElement, close: () => void }}
 */
export function createCalendarButton({ getActivity, onOpen }) {
  const text = h('p');
  const note = h(
    'div',
    { class: 'calendar-note', hidden: true },
    text,
    h(
      'div',
      { class: 'button-row' },
      button({ label: () => t('saving.open'), on: { click: () => showSection('calendar') } }),
      button({ label: () => t('saving.close'), icon: 'close', variant: 'plain', on: { click: closeAndFocus } }),
    ),
  );
  const add = button({ label: () => t('saving.add'), icon: 'calendar', on: { click: open } });

  function open() {
    const keys = addToCalendar(getActivity());
    bind(text, 'text', () => keys.map((key) => t(key)).join(' '));
    note.hidden = false;
    onOpen();
    announce(text.textContent);
  }

  function close() {
    note.hidden = true;
  }

  function closeAndFocus() {
    close();
    add.focus();
  }

  subscribe(['visits'], close);
  const element = h(
    'div',
    {
      class: 'calendar-button',
      on: {
        keydown: (event) => {
          if (event.key !== 'Escape' || note.hidden) return;
          // Ten sam klawisz zamyka też okienko mapy, a tu ma zamknąć tylko komunikat.
          event.stopPropagation();
          closeAndFocus();
        },
      },
    },
    add,
    note,
  );
  return { element, close };
}
