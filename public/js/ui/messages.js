import { h } from './dom.js';
import { icon } from './icons.js';

const ICONS = { info: 'info', warning: 'alert', error: 'alert' };

/**
 * Komunikat z ikoną. Rodzaj odróżniają też ikona i treść, a nie tylko kolor.
 * @param {'info' | 'warning' | 'error'} kind
 * @param {...(Node | string)} children
 */
export function message(kind, ...children) {
  return h(
    'div',
    { class: `message message--${kind}` },
    icon(ICONS[kind]),
    h('div', { class: 'message__body' }, ...children),
  );
}

/**
 * Cytaty z pytania użytkownika. Język cytatu jest nieznany, więc go nie oznaczamy.
 * @param {string[]} fragments
 */
export function quotes(fragments) {
  return h('ul', { class: 'quotes', role: 'list' }, fragments.map((text) => h('li', {}, h('q', { text }))));
}
