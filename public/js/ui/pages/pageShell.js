import { showSection } from '../../flow.js';
import { t } from '../../i18n.js';
import { button, h } from '../dom.js';
import { icon } from '../icons.js';
import { message } from '../messages.js';

/**
 * Wspólny układ stron, które są jeszcze w przygotowaniu.
 * @param {{ name: string, title: () => string, text: () => string }} options `name` to nazwa sekcji i ikony
 * @returns {HTMLElement}
 */
export function createPageShell({ name, title, text }) {
  const id = `${name}-title`;
  return h(
    'section',
    { class: 'view view--form', 'aria-labelledby': id },
    h('div', { class: 'page-title' }, icon(name), h('h2', { id, class: 'title', tabindex: '-1', text: title })),
    h('p', { text }),
    message('info', h('p', { text: () => t('page.notice') })),
    h(
      'div',
      { class: 'button-row' },
      button({ label: () => t('page.back'), icon: 'back', on: { click: () => showSection('home') } }),
    ),
  );
}
