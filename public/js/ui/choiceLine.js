/**
 * Wspólny wygląd wiersza jak w liście ustawień (`choice-line` w components.css): ikona po lewej,
 * nazwa, pod nią małym drukiem wartość i strzałka po prawej. Używają go Profil i Główna.
 */
import { bind } from './dom.js';
import { icon } from './icons.js';

/** Ikona po lewej stronie wiersza. @param {string} name */
export function rowIcon(name) {
  const svg = icon(name);
  bind(svg, 'class', 'icon choice-line__icon');
  return svg;
}

/** Strzałka po prawej: w prawo, gdy wiersz jest zwinięty, w dół po rozwinięciu. */
export function chevron() {
  const svg = icon('chevron');
  bind(svg, 'class', 'icon choice-line__chevron');
  return svg;
}
