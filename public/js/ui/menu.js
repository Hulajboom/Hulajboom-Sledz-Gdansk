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
  const toggle = typeof document !== 'undefined' ? document.getElementById('menu-toggle') : null;
  const nav = typeof document !== 'undefined' ? document.getElementById('menu') : null;
  const page = typeof document !== 'undefined' ? document.querySelector('.page') : null;
  if (toggle && nav && page) {
    let expanded = false;
    const sync = () => {
      toggle.setAttribute('aria-expanded', String(expanded));
      nav.classList.toggle('is-collapsed', !expanded);
      page.classList.toggle('is-menu-collapsed', !expanded);
    };
    sync();
    toggle.addEventListener('click', () => {
      expanded = !expanded;
      toggle.classList.remove('menu-toggle--hint');
      sync();
    });
  }
  return h(
    'ul',
    { class: 'menu__list', role: 'list' },
    items.map(({ element }) => h('li', {}, element)),
  );
}
