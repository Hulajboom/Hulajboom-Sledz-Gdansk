/**
 * Mapa propozycji. Leaflet wczytuje się dopiero wtedy, gdy mapa jest widoczna. Znaczniki,
 * okienka i kontrolki to elementy DOM (bez HTML w tekście), a mapa jest tylko dodatkiem do
 * listy: gdy nie działa, lista nadal ma wszystkie informacje.
 */
import { whenText } from './facts.js';
import { markerKey } from './geo.js';
import { getLanguage, t } from './i18n.js';
import { state } from './state.js';
import { bind, button, externalLink, h, prefersReducedMotion } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { startLabel } from './ui/startPicker.js';

const LEAFLET_URL = '/vendor/leaflet/leaflet-src.esm.js';
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';
const MAX_ZOOM = 19;
/** Obejmuje większość Gdańska; na wąskiej mapie trzeba oddalić widok. */
const ZOOM = { wide: 12, narrow: 11 };
const NARROW_MAP_PX = 480;
/** Pojedyncze błędy kafelków są normalne, więc jeden nie wystarcza do komunikatu. */
const TILE_ERRORS_LIMIT = 3;
const POPUP = { maxWidth: 288, maxHeight: 320, margin: 48, offset: [0, -14] };
const FOCUS_PADDING = [48, 48];
const SELECTED_Z_OFFSET = 1000;
const START_Z_OFFSET = -10_000;

/**
 * @typedef {object} MapData
 * @property {string | null} viewKey zmiana klucza ustawia widok od nowa
 * @property {boolean} isReady czy wiadomo już, czy mamy środek mapy
 * @property {{ lat: number, lon: number } | null} centre
 * @property {import('./query.js').Start | null} start
 * @property {import('./facts.js').Activity[]} items tylko pozycje ze współrzędnymi
 * @property {Record<string, number>} [planNumbers] numer przystanku w planie
 * @property {{ mode: 'walk' | 'transit', points: [number, number][] }[]} [planSegments] orientacyjne odcinki planu
 *
 * @typedef {{ key: string, items: import('./facts.js').Activity[], marker: any }} Group
 */

/** Pozycje w tym samym miejscu mają jeden wspólny znacznik. @returns {Group[]} */
function groupByPlace(items) {
  const groups = new Map();
  for (const item of items) {
    const key = markerKey(item);
    if (!groups.has(key)) groups.set(key, { key, items: [], marker: null });
    groups.get(key).items.push(item);
  }
  return [...groups.values()];
}

function groupLabel({ items }) {
  const onlyEvents = items.every(({ kind }) => kind === 'event');
  return t(onlyEvents ? 'map.eventsHere' : 'map.itemsHere', { count: items.length });
}

/**
 * Tworzy panel mapy.
 *
 * @param {{
 *   isWide: () => boolean, czy lista i mapa są widoczne obok siebie
 *   onSelect: (id: string | null) => void,
 *   onShowInList: (id: string) => void,
 *   onSkip: () => void,
 *   corner: HTMLElement, przycisk w prawym dolnym rogu; działa też bez wczytanej mapy
 *   onPopupOpen: () => void,
 * }} options
 */
export function createMapPanel({
  isWide, onSelect, onShowInList, onSkip, corner, onPopupOpen,
}) {
  /** @type {MapData} */
  let data = { viewKey: null, isReady: false, centre: null, start: null, items: [] };
  /** @type {Group[]} */
  let groups = [];
  /** @type {Group | null} miejsce z otwartym okienkiem */
  let openGroup = null;
  let openLayer = null;
  let selectedId = null;
  let L = null;
  let map = null;
  let markers = null;
  let loading = null;
  let drawnData = null;
  /** `undefined`, dopóki mapa nie ma żadnego widoku. */
  let drawnView;

  const notice = h('p', { class: 'map-panel__notice', role: 'status', hidden: true });
  const canvas = h('div', {
    class: 'map-panel__canvas',
    role: 'group',
    'aria-label': () => t('map.canvas'),
    'aria-describedby': 'map-help',
  });
  const panel = h(
    'section',
    {
      class: 'map-panel',
      tabindex: '-1',
      'aria-label': () => t('map.label'),
      on: { keydown: closeOnEscape },
    },
    h('button', { type: 'button', class: 'skip-link', text: () => t('map.skip'), on: { click: onSkip } }),
    h('p', { id: 'map-help', class: 'map-panel__help', text: () => t('map.help') }),
    notice,
    h('div', { class: 'map-panel__body' }, canvas, h('div', { class: 'map-panel__corner' }, corner)),
  );

  function showNotice(key) {
    notice.hidden = !key;
    bind(notice, 'text', key ? () => t(key) : '');
  }

  // --- Wczytywanie ---

  function ensureMap() {
    loading ??= loadMap();
    return loading;
  }

  async function loadMap() {
    showNotice('map.loading');
    try {
      L = await import(LEAFLET_URL);
      createMap();
    } catch {
      canvas.hidden = true;
      showNotice('map.loadError');
      return false;
    }
    showNotice(null);
    return true;
  }

  function createMap() {
    const animate = !prefersReducedMotion();
    map = new L.Map(canvas, {
      zoomControl: false,
      attributionControl: false,
      zoomAnimation: animate,
      fadeAnimation: animate,
      markerZoomAnimation: animate,
      inertia: animate,
    });
    // Leaflet animuje też przesuwanie strzałkami, a nie ma na to osobnej opcji.
    const panBy = map.panBy.bind(map);
    map.panBy = (offset, options) => panBy(offset, {
      ...options, ...(prefersReducedMotion() && { animate: false }),
    });
    map.on('popupclose', onPopupClose);
    map.on('moveend', keepPopupClear);

    let tileErrors = 0;
    let hasTile = false;
    new L.TileLayer(TILE_URL, { maxZoom: MAX_ZOOM })
      .on('tileload', () => {
        if (!hasTile) showNotice(null);
        hasTile = true;
      })
      .on('tileerror', () => {
        tileErrors += 1;
        if (!hasTile && tileErrors >= TILE_ERRORS_LIMIT) showNotice('map.tileError');
      })
      .addTo(map);
    markers = new L.LayerGroup().addTo(map);

    addControl('topleft', h(
      'div',
      { class: 'map-zoom' },
      button({ label: () => t('map.zoomIn'), icon: 'plus', on: { click: () => map.zoomIn() } }),
      button({ label: () => t('map.zoomOut'), icon: 'minus', on: { click: () => map.zoomOut() } }),
    ));
    addControl('bottomright', h(
      'p',
      { class: 'map-attribution' },
      externalLink(OSM_COPYRIGHT_URL, {}, h('span', { lang: 'en', text: () => t('osm.attribution') })),
    ));
  }

  function addControl(position, element) {
    const control = new L.Control({ position });
    control.onAdd = () => {
      L.DomEvent.disableClickPropagation(element);
      return element;
    };
    control.addTo(map);
  }

  // --- Rysowanie ---

  /** Uzgadnia mapę z danymi, o ile jest widoczna. Bez znanego środka niczego nie wymyśla. */
  async function sync() {
    if (canvas.hidden || !isVisible() || !data.isReady) return;
    if (drawnView === undefined && !data.centre && data.items.length === 0) {
      showNotice('map.noCentre');
      return;
    }
    if (!await ensureMap() || !isVisible()) return;
    map.invalidateSize({ animate: false });
    if (drawnData === data) return;
    if (drawnView !== data.viewKey) setInitialView();
    drawnData = data;
    drawMarkers();
  }

  /** Ukryty panel i jego mapa mają zerową szerokość. */
  function isVisible() {
    return panel.clientWidth > 0;
  }

  function setInitialView() {
    const zoom = canvas.clientWidth < NARROW_MAP_PX ? ZOOM.narrow : ZOOM.wide;
    if (data.centre) {
      map.setView([data.centre.lat, data.centre.lon], zoom, { animate: false });
    } else if (data.items.length > 0) {
      const bounds = data.items.map(({ lat, lon }) => [lat, lon]);
      map.fitBounds(bounds, { maxZoom: zoom, animate: false });
    } else {
      // Nowe wyszukiwanie bez środka i wyników: zostaje poprzedni widok.
      return;
    }
    drawnView = data.viewKey;
  }

  function drawMarkers() {
    map.closePopup();
    markers.clearLayers();
    data.planSegments?.forEach(({ mode, points }) => {
      if (points.length > 1) {
        new L.Polyline(points, {
          className: `plan-map-line plan-map-line--${mode}`,
          interactive: false,
        }).addTo(markers);
      }
    });
    groups = groupByPlace(data.items);
    groups.forEach(addMarker);
    if (data.start) addStartMarker(data.start);
    showSelection();
  }

  function addMarker(group) {
    const [first] = group.items;
    const isShared = group.items.length > 1;
    const marker = new L.Marker([first.lat, first.lon], {
      icon: new L.DivIcon({
        className: 'marker',
        iconSize: null,
        html: h(
          'span',
          { class: 'marker__body' },
          h('span', { class: 'marker__dot', text: () => group.items.map(({ id }) => data.planNumbers?.[id]).filter(Boolean).join(', ') || '' }),
          h('span', { class: 'marker__label', hidden: !isShared && !group.items.some(({ id }) => data.planNumbers?.[id]), text: () => {
            const numbers = group.items.map(({ id }) => data.planNumbers?.[id]).filter(Boolean);
            const label = isShared ? groupLabel(group) : first.title;
            return numbers.length ? `${t('plan.mapStop')} ${numbers.join(', ')} · ${label}` : label;
          } }),
        ),
      }),
      autoPanOnFocus: false,
      riseOnHover: true,
    });
    group.marker = marker.on('click', () => activate(group)).addTo(markers);

    const element = marker.getElement();
    const label = () => {
      const numbers = group.items.map(({ id }) => data.planNumbers?.[id]).filter(Boolean);
      return `${numbers.length ? `${t('plan.mapStop')} ${numbers.join(', ')}. ` : ''}${isShared ? groupLabel(group) : first.title}`;
    };
    bind(element, 'aria-label', label);
    bind(element, 'title', label);
    if (!isShared) bind(element, 'lang', 'pl');
    element.addEventListener('keydown', (event) => {
      // Leaflet obsługuje tylko Enter, a przycisk musi reagować też na spację.
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      if (!event.repeat) activate(group);
    });
    element.addEventListener('focus', () => {
      // Po kliknięciu myszą nie przesuwamy mapy, bo znacznik uciekłby spod kursora.
      if (element.matches(':focus-visible')) map.panInside(marker.getLatLng(), { padding: FOCUS_PADDING });
    });
  }

  function addStartMarker(start) {
    new L.Marker([start.lat, start.lon], {
      icon: new L.DivIcon({
        className: 'marker-start',
        iconSize: null,
        html: h(
          'span',
          { class: 'marker-start__body' },
          icon('near'),
          h('span', { text: () => t('map.startAt', { place: startLabel(start) }) }),
        ),
      }),
      interactive: false,
      keyboard: false,
      // Propozycje w pobliżu startu muszą zostać nad nim.
      zIndexOffset: START_Z_OFFSET,
    }).addTo(markers);
  }

  function showSelection() {
    for (const group of groups) {
      const isSelected = group === openGroup || group.items.some(({ id }) => id === selectedId);
      group.marker.getElement().classList.toggle('is-selected', isSelected);
      group.marker.setZIndexOffset(isSelected ? SELECTED_Z_OFFSET : 0);
    }
  }

  // --- Wybór i okienka ---

  /**
   * Jedna pozycja na szerokim ekranie: fokus przechodzi na kartę. W innych przypadkach
   * przechodzi do okienka, a z niego można otworzyć wybraną kartę.
   */
  function activate(group) {
    const [item, ...others] = group.items;
    if (others.length > 0) {
      // Wybór z innego miejsca zaznaczałby dwa znaczniki naraz.
      if (!group.items.some(({ id }) => id === selectedId)) onSelect(null);
      openPopup(group, { focus: true });
    } else if (isWide()) {
      openPopup(group);
      onShowInList(item.id);
    } else {
      onSelect(item.id);
      openPopup(group, { focus: true });
    }
  }

  /** Po ręcznym przesunięciu mapy okienko mogłoby wejść pod przycisk w rogu. */
  function keepPopupClear() {
    if (!openLayer || !isVisible()) return;
    const popup = openLayer.getElement().getBoundingClientRect();
    const taken = corner.getBoundingClientRect();
    const overlaps = popup.right > taken.left && popup.left < taken.right
      && popup.bottom > taken.top && popup.top < taken.bottom;
    if (overlaps) map.panBy([0, Math.ceil(popup.bottom - taken.top) + 1]);
  }

  function openPopup(group, { focus = false } = {}) {
    onPopupOpen();
    // Dół mapy zajmuje przycisk w rogu.
    const reserved = canvas.getBoundingClientRect().bottom - corner.getBoundingClientRect().top;
    const popup = new L.Popup({
      className: 'map-popup',
      closeButton: false,
      closeOnEscapeKey: false,
      autoPan: false,
      maxWidth: Math.min(POPUP.maxWidth, canvas.clientWidth - POPUP.margin),
      maxHeight: Math.min(POPUP.maxHeight, canvas.clientHeight - reserved - 2 * POPUP.margin),
      offset: POPUP.offset,
    });
    popup.setLatLng(group.marker.getLatLng()).setContent(popupContent(group)).openOn(map);
    openGroup = group;
    openLayer = popup;
    showSelection();

    // Środkujemy znacznik razem z okienkiem nad nim w części mapy powyżej przycisku.
    const shift = (reserved - popup.getElement().offsetHeight) / 2;
    const point = map.project(group.marker.getLatLng()).add([0, shift]);
    map.panTo(map.unproject(point));
    if (focus) popup.getElement().querySelector('button').focus({ preventScroll: true });
  }

  function popupContent(group) {
    const isShared = group.items.length > 1;
    return h(
      'div',
      { class: 'popup' },
      isShared && h('p', { class: 'popup__heading', text: () => groupLabel(group) }),
      h(
        'ul',
        { class: 'popup__list', role: 'list' },
        group.items.map((item) => h(
          'li',
          { class: 'popup__item' },
          h('p', { class: 'popup__title', lang: 'pl', text: item.title }),
          item.kind === 'event'
            && h('p', { class: 'hint tabular', text: () => whenText(item, getLanguage(), state.today) }),
          h(
            'button',
            { type: 'button', class: 'button button--secondary', on: { click: () => onShowInList(item.id) } },
            icon('list'),
            h('span', { text: () => t('map.showInList') }),
            h('span', { class: 'visually-hidden', lang: 'pl', text: `: ${item.title}` }),
          ),
        )),
      ),
      button({
        label: () => t('map.close'),
        icon: 'close',
        variant: 'plain',
        on: { click: () => map.closePopup() },
      }),
    );
  }

  function onPopupClose({ popup }) {
    const group = openGroup;
    openGroup = null;
    openLayer = null;
    if (group && popup.getElement()?.contains(document.activeElement)) focusGroup(group);
    showSelection();
  }

  function closeOnEscape(event) {
    if (event.key !== 'Escape' || !openGroup) return;
    event.stopPropagation();
    const group = openGroup;
    map.closePopup();
    focusGroup(group);
  }

  function focusGroup(group) {
    group.marker.getElement()?.focus({ preventScroll: true });
  }

  const findGroup = (id) => groups.find(({ items }) => items.some((item) => item.id === id)) ?? null;

  // Reaguje też na pokazanie ukrytej mapy, bo zmienia się wtedy jej rozmiar.
  new ResizeObserver(sync).observe(panel);

  return {
    element: panel,

    /** @param {MapData} next */
    setData(next) {
      data = next;
      sync();
    },

    /** @param {string | null} id */
    select(id) {
      selectedId = id;
      if (map) showSelection();
    },

    /**
     * Pokazuje znacznik pozycji i otwiera jego okienko.
     * @param {string} id
     * @param {{ focus: boolean }} options
     * @returns {Promise<boolean>} czy znacznik jest na mapie
     */
    async reveal(id, { focus }) {
      await sync();
      // W trakcie wczytywania mapy można było otworzyć inną stronę.
      if (!isVisible()) return false;
      const group = map && findGroup(id);
      if (group) openPopup(group, { focus });
      else if (focus) panel.focus({ preventScroll: true });
      return Boolean(group);
    },

    closePopup() {
      map?.closePopup();
    },

    /** Przenosi fokus na znacznik. @param {string} id @returns {boolean} czy się udało */
    focusMarker(id) {
      const group = findGroup(id);
      if (group) focusGroup(group);
      return Boolean(group);
    },

    /** Przenosi fokus na mapę albo na cały panel z komunikatem, gdy mapa nie działa. */
    focus() {
      (map ? canvas : panel).focus();
    },

    /** Po zmianie języka okienko ma tekst o innej długości. */
    refresh() {
      map?.eachLayer((layer) => {
        if (layer instanceof L.Popup) layer.update();
      });
    },
  };
}
