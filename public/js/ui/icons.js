/**
 * Własny zestaw ikon: siatka 24 px, kreska 2 px, zaokrąglone końce (style w components.css).
 * Ikona jest ozdobą, więc zawsze stoi obok tekstu.
 */

const SVG = 'http://www.w3.org/2000/svg';

const path = (d) => ['path', { d }];
const circle = (cx, cy, r) => ['circle', { cx, cy, r }];
const rect = (x, y, width, height, rx = 2) => ['rect', { x, y, width, height, rx }];

const ICONS = {
  // Kategorie
  muzyka: [path('M9 18V6l10-2v12'), circle(6.5, 18, 2.5), circle(16.5, 16, 2.5)],
  teatr: [path('M5 4h14v7a7 7 0 0 1-14 0z'), path('M9 9h.01M15 9h.01M9 13c1.8 1.6 4.2 1.6 6 0')],
  film: [rect(3, 5, 18, 14), path('M8 5v14M16 5v14M3 12h18')],
  wystawa: [rect(4, 8, 16, 12), path('M8 8l4-5 4 5M8 16l3-3 2 2 3-3')],
  warsztaty: [path('M4 20l9-9M15 3l6 6-3 3-6-6z')],
  rekodzielo: [circle(6, 18, 2.5), circle(18, 18, 2.5), path('M7.5 16L17 4M16.500 16L7 4')],
  sport_ruch: [path('M7 7v10M17 7v10M7 12h10M4 9.500v5M20 9.500v5')],
  spotkania: [path('M3 5h11v8H8l-3 3v-3H3z'), path('M17 9h4v8h-2v3l-3-3h-5')],
  rodzina_dzieci: [circle(8, 6, 3), circle(17, 11, 2), path('M3 20v-5a5 5 0 0 1 10 0v5M14 20v-2a3 3 0 0 1 6 0v2')],
  wyklad_nauka: [path('M12 7c-3-2-6-2-9-1v13c3-1 6-1 9 1 3-2 6-2 9-1V6c-3-1-6-1-9 1zM12 7v13')],
  impreza: [path('M7 10a5 5 0 0 1 10 0c0 3-2.500 6-5 6s-5-3-5-6zM12 16v5M10.500 8.500A2 2 0 0 1 12 7.500')],
  miasto_spacer: [path('M11 3v18M8 21h6M11 5h7l3 2.500-3 2.500h-7M11 11H6l-3 2 3 2h5')],
  inne: [rect(4, 4, 6, 6, 1), rect(14, 4, 6, 6, 1), rect(4, 14, 6, 6, 1), rect(14, 14, 6, 6, 1)],

  // Menu
  ai: [path('M4 4h16v12h-8l-5 4v-4H4zM12 7v6M9 10h6')],
  home: [path('M4 11l8-7 8 7v9H4zM10 20v-6h4v6')],
  // Motyw: słońce (jasny) i księżyc (ciemny)
  sun: [circle(12, 12, 4), path('M12 2v2M12 20v2M4.900 4.900l1.400 1.400M17.700 17.700l1.400 1.400M2 12h2M20 12h2M4.900 19.100l1.400-1.400M17.700 6.300l1.400-1.400')],
  moon: [path('M20 14.500A8 8 0 0 1 9.500 4a8 8 0 1 0 10.500 10.500z')],
  profile: [circle(12, 8, 4), path('M4 21v-1a8 8 0 0 1 16 0v1')],
  settings: [path('M4 7h8M16 7h4M4 17h4M12 17h8'), circle(14, 7, 2), circle(10, 17, 2)],

  // Skróty
  near: [path('M4 11l8-7 8 7v9H4zM10 20v-6h4v6')],
  free: [path('M19.500 14.500A8 8 0 1 1 9.500 4.500a6.500 6.500 0 0 0 10 10z')],
  kids: [path('M3 12a9 9 0 0 1 18 0zM12 3V2M12 12v7a2 2 0 0 0 4 0')],
  people: [circle(9, 8, 3), path('M3 20v-1a6 6 0 0 1 12 0v1M15.500 5.200a3 3 0 0 1 0 5.600M17.500 14a6 6 0 0 1 3.500 5v1')],

  // Fakty
  calendar: [rect(4, 5, 16, 16), path('M4 10h16M8 3v4M16 3v4')],
  pin: [path('M12 21c4.500-4.500 7-7.800 7-11a7 7 0 0 0-14 0c0 3.200 2.500 6.500 7 11z'), circle(12, 10, 2.5)],
  price: [path('M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4zM14 7v2M14 12v0M14 15v2')],
  distance: [circle(5, 19, 2), circle(19, 5, 2), path('M7 19h8a3.500 3.500 0 0 0 0-7H9a3.500 3.500 0 0 1 0-7h8')],
  roof: [path('M3 12l9-8 9 8M6 10v10h12V10')],
  access: [circle(12, 4.5, 1.5), path('M5 9h14M12 9v5M12 14l-4 6M12 14l4 6')],
  stepFree: [path('M3 19h18V9zM3 13l6-3')],
  elevator: [rect(5, 3, 14, 18), path('M9 10l3-3 3 3M9 14l3 3 3-3')],
  accessibleToilet: [path('M7 3v8h11a6 6 0 0 1-6 6H9l-2-6M9 17v4h6v-4M4 3h3')],
  inductionLoop: [path('M7 9a5 5 0 0 1 10 0c0 4-4 4.500-4 8a2.500 2.500 0 0 1-5 0M10 9a2 2 0 0 1 4 0')],
  phone: [path('M5 4h4l2 5-2.500 1.500a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z')],

  // Interfejs
  alert: [circle(12, 12, 9), path('M12 7v6M12 16.500v.01')],
  info: [circle(12, 12, 9), path('M12 11v6M12 7.500v.01')],
  chevron: [path('M6 9l6 6 6-6')],
  check: [path('M5 12.500l4.500 4.500L19 7.500')],
  close: [path('M6 6l12 12M18 6L6 18')],
  locate: [circle(12, 12, 6), path('M12 2v4M12 18v4M2 12h4M18 12h4')],
  edit: [path('M4 20l1-4L16 5l3 3L8 19zM13.500 7.500l3 3')],
  back: [path('M19 12H5M11 6l-6 6 6 6')],
  forward: [path('M5 12h14M13 6l6 6-6 6')],
  external: [path('M8 16L17 7M9 7h8v8')],
  list: [path('M9 6h11M9 12h11M9 18h11M4.500 6v.01M4.500 12v.01M4.500 18v.01')],
  map: [path('M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14')],
  plus: [path('M12 5v14M5 12h14')],
  // Wiersze profilu.
  heart: [path('M12 20s-7.500-4.500-7.500-10.200A4.200 4.200 0 0 1 12 7.300a4.200 4.200 0 0 1 7.500 2.500C19.500 15.500 12 20 12 20z')],
  cake: [rect(4, 12, 16, 9), path('M4 16c2.700 1.500 5.300 1.500 8 0s5.300-1.500 8 0M12 12V8M12 5.500v.01')],
  globe: [circle(12, 12, 9), path('M3 12h18M12 3c2.500 2.700 3.800 5.700 3.800 9s-1.300 6.300-3.800 9c-2.500-2.700-3.800-5.700-3.800-9S9.500 5.700 12 3z')],
  tag: [path('M3.500 12.500V4h8.500l8.500 8.500-8 8z'), circle(8, 8.500, 1.500)],
  minus: [path('M5 12h14')],
  retry: [path('M20 11a8 8 0 1 0-2.300 6.300M20 5v6h-6')],
  mic: [rect(9, 3, 6, 11, 3), path('M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8')],
};

/** @returns {boolean} czy taka ikona istnieje */
export function hasIcon(name) {
  return Object.hasOwn(ICONS, name);
}

/**
 * @param {string} name
 * @returns {SVGSVGElement}
 */
export function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const [tag, attributes] of ICONS[name] ?? []) {
    const shape = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attributes)) shape.setAttribute(key, value);
    svg.append(shape);
  }
  return svg;
}
