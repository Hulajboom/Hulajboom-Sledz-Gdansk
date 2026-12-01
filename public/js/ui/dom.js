/**
 * Budowanie DOM-u bez innerHTML. Wartość podana jako funkcja zależy od języka:
 * `refreshTexts` wylicza ją ponownie w tym samym elemencie, więc zmiana języka nie rusza
 * fokusu, wpisanych danych ani wyników.
 */
import { safeHref } from '../facts.js';
import { t } from '../i18n.js';
import { icon } from './icons.js';

/** @type {WeakMap<Element, Map<string, () => unknown>>} */
const liveValues = new WeakMap();

function setValue(element, name, value) {
  if (name === 'text') element.textContent = value;
  else if (value === false || value === null || value === undefined) element.removeAttribute(name);
  else element.setAttribute(name, value === true ? '' : value);
}

/**
 * Ustawia atrybut albo tekst (`name: 'text'`). Funkcja zostaje zapamiętana do odświeżania.
 * @param {Element} element
 * @param {string} name
 * @param {unknown} value `false` i `null` usuwają atrybut
 */
export function bind(element, name, value) {
  const live = liveValues.get(element) ?? new Map();
  if (typeof value === 'function') {
    live.set(name, value);
    liveValues.set(element, live);
    setValue(element, name, value());
  } else {
    live.delete(name);
    setValue(element, name, value);
  }
}

/** Wylicza ponownie wszystkie zapamiętane wartości w dokumencie. */
export function refreshTexts() {
  for (const element of document.querySelectorAll('*')) {
    for (const [name, read] of liveValues.get(element) ?? []) setValue(element, name, read());
  }
}

/**
 * Tworzy element.
 * @param {string} tag
 * @param {Record<string, unknown> & { text?: string | (() => string), on?: Record<string, EventListener> }} [props]
 *   atrybuty, `text` i obsługa zdarzeń w `on`
 * @param {...(Node | string | null | false | undefined | (Node | null | false)[])} children
 */
export function h(tag, { on = {}, ...props } = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) bind(element, name, value);
  for (const [type, listener] of Object.entries(on)) element.addEventListener(type, listener);
  element.append(...children.flat().filter((child) => child || child === 0));
  return element;
}

/**
 * Przycisk z tekstem i opcjonalną ikoną.
 * @param {{ label: () => string, icon?: string, variant?: string, on: Record<string, EventListener> }} options
 *   pozostałe pola to atrybuty
 */
export function button({ label, icon: iconName, variant = 'secondary', ...props }) {
  return h(
    'button',
    { type: 'button', class: `button button--${variant}`, ...props },
    iconName && icon(iconName),
    h('span', { text: label }),
  );
}

/**
 * Link do innej strony. Otwiera się w nowej karcie i mówi o tym w dostępnej nazwie.
 * @param {string} url adres z danych
 * @param {Record<string, unknown>} props
 * @param {...Node} children
 * @returns {HTMLElement | null} `null`, gdy adres nie jest poprawnym http(s)
 */
export function externalLink(url, props, ...children) {
  const href = safeHref(url);
  return href && h(
    'a',
    { class: 'link', ...props, href, target: '_blank', rel: 'noopener noreferrer' },
    ...children,
    h('span', { class: 'visually-hidden', text: () => ` ${t('app.newTab')}` }),
    icon('external'),
  );
}

/** @returns {boolean} czy użytkownik prosi o mniej ruchu */
export function prefersReducedMotion() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Przenosi fokus bez przewijania strony.
 * @param {HTMLElement} element musi przyjmować fokus, np. mieć `tabindex="-1"`
 */
export function focusQuietly(element) {
  element.focus({ preventScroll: true });
}

let liveRegion = null;
let announceTimer = 0;

/**
 * Ogłasza krótki komunikat czytnikom ekranu. Pusty tekst czyści poprzedni.
 * @param {string} message
 */
export function announce(message) {
  liveRegion ??= document.getElementById('live-region');
  clearTimeout(announceTimer);
  liveRegion.textContent = '';
  // Przerwa sprawia, że czytnik odczyta też taki sam tekst jak poprzednio.
  if (message) announceTimer = setTimeout(() => { liveRegion.textContent = message; }, 100);
}
