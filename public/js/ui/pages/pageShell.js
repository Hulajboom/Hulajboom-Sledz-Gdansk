import { t } from '../../i18n.js';
import { showSection } from '../../flow.js';
import { button, h } from '../dom.js';
import { icon } from '../icons.js';

/**
 * Wspólny układ stron z menu.
 * @param {{ name: string, title: () => string, text: () => string }} options `name` to nazwa sekcji i ikony
 * @param {...(Node | null | false)} children treść między opisem a powrotem
 * @returns {{ element: HTMLElement, heading: HTMLElement }}
 */
export function createPageShell({ name, title, text }, ...children) {
  const id = `${name}-title`;
  const heading = h('h2', { id, class: 'title', tabindex: '-1', text: title });
  const element = h(
    'section',
    { class: 'view view--form', 'aria-labelledby': id },
    h('div', { class: 'page-title' }, icon(name), heading),
    h('p', { text }),
    ...children,
    h(
      'div',
      { class: 'button-row' },
      button({ label: () => t('page.back'), icon: 'back', on: { click: () => showSection('home') } }),
    ),
  );
  return { element, heading };
}
