/**
 * Inspektor Śledź: prawdziwe zdjęcie śledzia atlantyckiego (bez tła, głową w prawo) w rysowanym
 * kapeluszu detektywa (deerstalker z tweedu w kratkę). Zdjęcie: U.S. FDA, J. Deeds, domena
 * publiczna (Wikimedia Commons, „Clupea harengus (FDA 204).jpg”); tło usunięte, czerwień skrzeli
 * złagodzona. To samo SVG jest logo i „mówiącym” śledziem przy rozmowie z AI: dolna szczęka to
 * wycinek zdjęcia w osobnej grupie, którą CSS obraca, gdy element ma klasę `is-talking`.
 * Śledź jest ozdobą (`aria-hidden`), bo obok zawsze stoi nazwa albo tekst rozmowy.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
export const HERRING_PHOTO = '/img/inspektor-sledz.webp';
/** Zdjęcie ma 480 × 128 px; nad nim jest miejsce na kapelusz. */
const PHOTO = { width: 480, height: 128, top: 28 };
const VIEW_BOX = '0 20 492 138';
/** Dolna szczęka (w układzie SVG): od zawiasu za pyskiem do czubka i wzdłuż podbródka. */
const JAW = '446,100 479.5,89 470,98 460,108 452,116 444,111';
/** Wnętrze pyska widoczne, gdy szczęka opada. */
const MOUTH = '446,100 479.5,89 478,97 461,104';

let nextId = 0;

/** @param {string} tag @param {Record<string, string | number>} attrs @param {...SVGElement} children */
function svg(tag, attrs = {}, ...children) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, String(value));
  element.append(...children);
  return element;
}

const path = (className, d) => svg('path', { class: className, d });

const photo = (attrs = {}) => svg('image', {
  href: HERRING_PHOTO,
  x: 0,
  y: PHOTO.top,
  width: PHOTO.width,
  height: PHOTO.height,
  preserveAspectRatio: 'none',
  ...attrs,
});

/** Tweed w kratkę (pepitka) na kapeluszu. Id jest osobne dla każdego śledzia na stronie. */
function tweed(id) {
  return svg(
    'pattern',
    { id, width: 5, height: 5, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
    svg('rect', { class: 'herring__tweed', width: 5, height: 5 }),
    svg('path', { class: 'herring__check', d: 'M0 0h2.5v2.5H0zM2.5 2.5H5V5H2.5z' }),
  );
}

/** Kapelusz detektywa: daszki z przodu i z tyłu, nausznik podwiązany do góry i guzik na czubku. */
function hat(fill) {
  return svg(
    'g',
    // Rysowany wokół (162, 63); siedzi na czubku głowy i pochyla się razem z jej linią.
    { class: 'herring__hat', transform: 'translate(424 67) rotate(14) scale(1.3) translate(-162 -63)' },
    svg('path', { class: 'herring__hat-part', fill, d: 'M150 60 C141 58 132 60 127 65 C136 67 145 66 154 63 Z' }),
    svg('path', { class: 'herring__hat-part', fill, d: 'M174 60 C183 58 192 60 197 65 C188 67 179 66 170 63 Z' }),
    svg('path', { class: 'herring__hat-part', fill, d: 'M144 63 C144 45 152 36 162 36 C172 36 180 45 180 63 C168 65.5 156 65.5 144 63 Z' }),
    path('herring__hat-seam', 'M162 36.5 C161 45 161 54 162 64 M153 39.5 C150 47 149.5 55 150.5 63.5 M171 39.5 C174 47 174.5 55 173.5 63.5'),
    svg('path', { class: 'herring__hat-part herring__hat-flap', fill, d: 'M154 61 C152 53 154 47 159 45 C163 49 164 56 162 62 Z' }),
    path('herring__hat-seam', 'M158 45.5 C160 41 162 38.5 162 36.5 C163 39 165 41 167 43'),
    svg('circle', { class: 'herring__hat-button', cx: 162, cy: 35.5, r: 2.6 }),
  );
}

/**
 * Tworzy śledzia.
 * @param {{ className?: string }} [options] dodatkowa klasa, np. rozmiar w danym miejscu
 * @returns {SVGSVGElement}
 */
export function createHerring({ className = '' } = {}) {
  nextId += 1;
  const ids = {
    tweed: `herring-tweed-${nextId}`,
    jaw: `herring-jaw-${nextId}`,
    body: `herring-body-${nextId}`,
  };

  return svg(
    'svg',
    {
      class: `herring ${className}`.trim(),
      viewBox: VIEW_BOX,
      'aria-hidden': 'true',
      focusable: 'false',
    },
    svg(
      'defs',
      {},
      tweed(ids.tweed),
      svg('clipPath', { id: ids.jaw }, svg('polygon', { points: JAW })),
      // Tułów bez szczęki: szczęka jest osobno, żeby mogła się ruszać.
      svg(
        'mask',
        { id: ids.body, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: 500, height: 170 },
        svg('rect', { class: 'herring__mask-keep', x: 0, y: 0, width: 500, height: 170 }),
        svg('polygon', { class: 'herring__mask-cut', points: JAW }),
      ),
    ),
    svg('polygon', { class: 'herring__mouth', points: MOUTH }),
    photo({ mask: `url(#${ids.body})` }),
    svg('g', { class: 'herring__jaw' }, photo({ 'clip-path': `url(#${ids.jaw})` })),
    hat(`url(#${ids.tweed})`),
  );
}
