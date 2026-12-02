/**
 * Inspektor Śledź: kreskówkowy śledź z boku (głową w prawo) w kapeluszu detektywa
 * (deerstalker z tweedu w kratkę, z daszkami z przodu i z tyłu i nausznikiem podwiązanym do
 * góry). Duże oko, brew, rumieniec i wyraźny pysk z językiem. To samo SVG jest małym logo
 * i „mówiącym” śledziem przy rozmowie z AI: dolna szczęka to osobna grupa, którą CSS porusza,
 * gdy element ma klasę `is-talking` (wtedy śledź też się powiększa). Śledź jest ozdobą
 * (`aria-hidden`), bo obok zawsze stoi nazwa albo tekst rozmowy.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Pole widzenia: ryba z kapeluszem i miejscem na opadającą szczękę. */
const VIEW_BOX = '4 4 194 98';

let nextId = 0;

/** @param {string} tag @param {Record<string, string | number>} attrs @param {...SVGElement} children */
function svg(tag, attrs = {}, ...children) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, String(value));
  element.append(...children);
  return element;
}

const path = (className, d) => svg('path', { class: className, d });

/** Tweed w dużą kratkę (pepitka), czytelny także w małym logo. Id jest osobne dla każdego śledzia. */
function tweed(id) {
  return svg(
    'pattern',
    { id, width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
    svg('rect', { class: 'herring__tweed', width: 7, height: 7 }),
    svg('path', { class: 'herring__check', d: 'M0 0h3.5v3.5H0zM3.5 3.5H7V7H3.5z' }),
  );
}

/** Kapelusz detektywa na czubku głowy, lekko przekrzywiony. */
function hat(fill) {
  return svg(
    'g',
    { class: 'herring__hat', transform: 'rotate(8 150 36)' },
    // Tylny i przedni daszek.
    svg('path', { class: 'herring__hat-part', fill, d: 'M132 36 C122 34 112 37 107 43 C118 45 129 43 138 39 Z' }),
    svg('path', { class: 'herring__hat-part', fill, d: 'M166 36 C176 34 186 37 191 43 C180 45 169 43 160 39 Z' }),
    // Główka kapelusza.
    svg('path', { class: 'herring__hat-part', fill, d: 'M127 40 C126 20 137 9 149 9 C161 9 172 20 171 40 C156 43.5 142 43.5 127 40 Z' }),
    path('herring__hat-seam', 'M149 9.5 C148 19 148 30 149 42 M138 13 C134.5 21 133.5 31 134.5 41 M160 13 C163.5 21 164.5 31 163.5 41'),
    // Nausznik podwiązany do góry i kokardka.
    svg('path', { class: 'herring__hat-part herring__hat-flap', fill, d: 'M138 39 C135 30 138 23 144 21 C149 26 150 33 147 40 Z' }),
    path('herring__hat-seam', 'M143 21.5 C146 16 148.5 12 149 9.5 C150.5 12.5 153 15 156 17'),
    svg('circle', { class: 'herring__hat-button', cx: 149, cy: 8.5, r: 3.2 }),
  );
}

/**
 * Tworzy śledzia.
 * @param {{ className?: string }} [options] dodatkowa klasa, np. rozmiar w danym miejscu
 * @returns {SVGSVGElement}
 */
export function createHerring({ className = '' } = {}) {
  nextId += 1;
  const tweedId = `herring-tweed-${nextId}`;

  const jaw = svg(
    'g',
    { class: 'herring__jaw' },
    path('herring__jaw-shape', 'M164 66 C171 68.5 181 68.5 189.5 66.5 C190.5 73 184 80.5 173 80 C167.5 79 164.5 73.5 164 66 Z'),
  );

  return svg(
    'svg',
    {
      class: `herring ${className}`.trim(),
      viewBox: VIEW_BOX,
      'aria-hidden': 'true',
      focusable: 'false',
    },
    svg('defs', {}, tweed(tweedId)),
    // Ogon i płetwa grzbietowa za tułowiem.
    path('herring__fin', 'M36 63 C28 53 19 44 9 40 C13 50 15 57 15 63 C15 69 13 76 9 86 C19 82 28 73 36 63 Z'),
    path('herring__fin', 'M88 35 C93 22 103 15 114 16 C111 22 111 29 115 35 Z'),
    // Wnętrze pyska z językiem; widać je, gdy szczęka opada.
    path('herring__mouth', 'M164 66 L190 59 L191 79 L170 81 Z'),
    svg('ellipse', { class: 'herring__tongue', cx: 178, cy: 74, rx: 8, ry: 3.6 }),
    // Pulchny tułów: grzbiet, srebrne boki i jasny brzuch.
    path('herring__body', 'M32 63 C44 42 78 31 116 32 C148 33 172 44 190 59 L164 66 L166 73 C152 84 128 91 102 92 C72 93 44 84 32 63 Z'),
    path('herring__back', 'M32 63 C44 42 78 31 116 32 C148 33 172 44 190 59 C170 54 146 51 116 52 C84 53 56 57 32 63 Z'),
    path('herring__belly', 'M38 70 C60 78 86 82 110 82 C134 82 152 78 166 72 L166 73 C152 84 128 91 102 92 C72 93 50 85 38 70 Z'),
    // Łuski, pokrywa skrzelowa, płetwa piersiowa, rumieniec.
    path('herring__scales', 'M66 58 q5 5 0 10 M80 56 q5 5 0 10 M94 55 q5 5 0 10 M108 55 q5 5 0 10'),
    path('herring__line', 'M138 44 C130 55 130 71 139 82'),
    path('herring__fin herring__fin--side', 'M124 70 C118 79 108 84 98 84 C104 77 110 70 116 65 Z'),
    svg('ellipse', { class: 'herring__cheek', cx: 155, cy: 71, rx: 5.5, ry: 3.4 }),
    path('herring__outline', 'M32 63 C44 42 78 31 116 32 C148 33 172 44 190 59 L164 66 L166 73 C152 84 128 91 102 92 C72 93 44 84 32 63 Z'),
    jaw,
    // Duże oko z odblaskami i brew detektywa.
    svg('circle', { class: 'herring__eye', cx: 156, cy: 52, r: 10.5 }),
    svg('circle', { class: 'herring__pupil', cx: 159, cy: 53, r: 5.8 }),
    svg('circle', { class: 'herring__glint', cx: 161.2, cy: 50.4, r: 2 }),
    svg('circle', { class: 'herring__glint', cx: 157.2, cy: 56.2, r: 1 }),
    path('herring__brow', 'M145 39.5 Q155 35 165 40'),
    hat(`url(#${tweedId})`),
  );
}
