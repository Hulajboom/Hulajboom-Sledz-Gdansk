import { showSection } from '../flow.js';
import { t } from '../i18n.js';
import { SECTIONS, sectionOf } from '../sections.js';
import { state, subscribe } from '../state.js';
import { bind, h } from './dom.js';
import { icon } from './icons.js';

const LABELS = {
  ai: () => t('menu.ai'),
  home: () => t('menu.home'),
  profile: () => t('menu.profile'),
  calendar: () => t('menu.calendar'),
  settings: () => t('menu.settings'),
};
/** Krótsze nazwy na najwęższe ekrany, gdzie pełne się nie mieszczą. CSS pokazuje jedną z nich. */
const SHORT_LABELS = {
  calendar: () => t('menu.calendarShort'),
  settings: () => t('menu.settingsShort'),
};

/** Menu główne: lista przycisków, bo adres strony się nie zmienia. @returns {HTMLElement} */
export function createMenu() {
  const items = SECTIONS.map((section) => {
    const short = SHORT_LABELS[section];
    return {
      section,
      element: h(
        'button',
        { type: 'button', class: 'menu__item', on: { click: () => showSection(section) } },
        icon(section),
        h('span', { class: short ? 'menu__full' : null, text: LABELS[section] }),
        short && h('span', { class: 'menu__short', text: short }),
      ),
    };
  });
  subscribe(['visits'], () => {
    for (const { section, element } of items) {
      bind(element, 'aria-current', section === sectionOf(state.view) ? 'page' : null);
    }
  });
  return h(
    'ul',
    { class: 'menu__list', role: 'list' },
    items.map(({ element }) => h('li', {}, element)),
  );
}
