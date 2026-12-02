/**
 * Mapa propozycji, główny widok zakładki „Mapa”. Leaflet wczytuje się dopiero wtedy, gdy mapa
 * jest widoczna. Znaczniki i kontrolki to elementy DOM (bez HTML w tekście). Szczegóły punktu
 * pokazuje kafelek (ui/mapTile.js), a nie okienko Leaflet. Gdy mapa nie działa, wysuwana lista
 * nadal ma wszystkie informacje.
 */
import { markerKey } from './geo.js';
import { t } from './i18n.js';
import { bind, button, externalLink, h, prefersReducedMotion } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { startLabel } from './ui/startPicker.js';

const LEAFLET_URL = '/vendor/leaflet/leaflet-src.esm.js';
/**
 * Kafelki Stadia Maps na danych OSM: „OSM Bright” (kolorowe i czytelne, w stylu Google Maps)
 * i „Alidade Smooth Dark” w ciemnym motywie. Na localhost działają bez klucza; po wdrożeniu
 * trzeba dodać domenę w darmowym koncie Stadia. Mapy Google wymagałyby klucza API
 * w przeglądarce, a ich kafelków nie wolno pobierać bez API. `{r}` to „@2x” na ekranach
 * o dużej gęstości pikseli.
 */
const TILE_URLS = {
  light: 'https://tiles.stadiamaps.com/tiles/osm_bright/{z}/{x}/{y}{r}.png',
  dark: 'https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}{r}.png',
};
export const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';
export const STADIA_URL = 'https://stadiamaps.com/';
export const OPENMAPTILES_URL = 'https://openmaptiles.org/';
const MAX_ZOOM = 19;
/** Obejmuje większość Gdańska; na wąskiej mapie trzeba oddalić widok. */
const ZOOM = { wide: 12, narrow: 11 };
const NARROW_MAP_PX = 480;
/** Pojedyncze błędy kafelków są normalne, więc jeden nie wystarcza do komunikatu. */
const TILE_ERRORS_LIMIT = 3;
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

/** Np. „3 wydarzenia tutaj”. @param {{ items: import('./facts.js').Activity[] }} group */
export function groupLabel({ items }) {
  const onlyEvents = items.every(({ kind }) => kind === 'event');
  return t(onlyEvents ? 'map.eventsHere' : 'map.itemsHere', { count: items.length });
}

/**
 * Tworzy panel mapy.
 *
 * @param {{
 *   onActivate: (items: import('./facts.js').Activity[]) => void, kliknięcie albo Enter na znaczniku
 *   onBackgroundClick: () => void, kliknięcie w pustą mapę
 *   onSkip: () => void,
 * }} options
 */
export function createMapPanel({ onActivate, onBackgroundClick, onSkip }) {
  /** @type {MapData} */
  let data = { viewKey: null, isReady: false, centre: null, start: null, items: [] };
  /** @type {Group[]} */
  let groups = [];
  /** @type {Group | null} miejsce z otwartym kafelkiem */
  let openGroup = null;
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
    },
    h('button', { type: 'button', class: 'skip-link', text: () => t('map.skip'), on: { click: onSkip } }),
    // Obsługę klawiaturą opisujemy tylko czytnikowi ekranu; na mapie byłaby zbędnym napisem.
    h('p', { id: 'map-help', class: 'visually-hidden', text: () => t('map.help') }),
    notice,
    h('div', { class: 'map-panel__body' }, canvas),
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
    map.on('click', () => onBackgroundClick());

    let tileErrors = 0;
    let hasTile = false;
    // Motyw czytamy z <html data-theme> (theme.js) i podmieniamy kafelki po każdej jego zmianie.
    const root = document.documentElement;
    const themeTiles = () => TILE_URLS[root.dataset.theme === 'dark' ? 'dark' : 'light'];
    const tiles = new L.TileLayer(themeTiles(), { maxZoom: MAX_ZOOM });
    new MutationObserver(() => tiles.setUrl(themeTiles())).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    tiles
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

    // Przybliżanie w prawym dolnym rogu, jak w Google Maps: górę mapy zajmuje pasek wyszukiwania.
    addControl('bottomright', h(
      'div',
      { class: 'map-zoom' },
      button({ label: () => t('map.zoomIn'), icon: 'plus', on: { click: () => map.zoomIn() } }),
      button({ label: () => t('map.zoomOut'), icon: 'minus', on: { click: () => map.zoomOut() } }),
    ));
    // Podpis OSM jest wymagany, ale nie musi zasłaniać mapy: rozwija się z małej ikonki „i”.
    // Pełny podpis jest też w stopce strony.
    addControl('bottomright', h(
      'details',
      { class: 'map-attribution' },
      h(
        'summary',
        { class: 'map-attribution__toggle' },
        icon('info'),
        h('span', { class: 'visually-hidden', text: () => t('map.attribution') }),
      ),
      h(
        'p',
        { class: 'map-attribution__text' },
        externalLink(OSM_COPYRIGHT_URL, {}, h('span', { lang: 'en', text: () => t('osm.attribution') })),
        ' ',
        externalLink(STADIA_URL, {}, h('span', { lang: 'en', text: () => t('stadia.attribution') })),
        ' ',
        externalLink(OPENMAPTILES_URL, {}, h('span', { lang: 'en', text: () => t('openmaptiles.attribution') })),
      ),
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
    openGroup = null;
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

  // --- Wybór ---

  /** Znacznik otwiera kafelek ze szczegółami wszystkich pozycji w tym miejscu. */
  function activate(group) {
    setOpenGroup(group);
    onActivate(group.items);
  }

  /** @param {Group | null} group */
  function setOpenGroup(group) {
    openGroup = group;
    if (map) showSelection();
  }

  /**
   * Przesuwa mapę tylko wtedy, gdy znacznik byłby pod kafelkiem albo panelem.
   * @param {Group} group
   * @param {{ top: number, right: number, bottom: number, left: number }} insets zasłonięte brzegi w px
   */
  function keepVisible(group, insets) {
    map.panInside(group.marker.getLatLng(), {
      paddingTopLeft: [insets.left + FOCUS_PADDING[0], insets.top + FOCUS_PADDING[1]],
      paddingBottomRight: [insets.right + FOCUS_PADDING[0], insets.bottom + FOCUS_PADDING[1]],
    });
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
     * Oznacza miejsce pozycji jako otwarte w kafelku i pokazuje je poza zasłoniętymi brzegami.
     * @param {string} id
     * @param {{ top: number, right: number, bottom: number, left: number }} insets
     * @returns {Promise<import('./facts.js').Activity[] | null>} pozycje w tym miejscu albo `null`
     */
    async reveal(id, insets) {
      await sync();
      // W trakcie wczytywania mapy można było otworzyć inną stronę.
      if (!isVisible() || !map) return null;
      const group = findGroup(id);
      if (!group) return null;
      setOpenGroup(group);
      keepVisible(group, insets);
      return group.items;
    },

    /** Kafelek zamknięty: żaden znacznik nie jest otwarty. */
    clearOpen() {
      setOpenGroup(null);
    },

    /** Przesuwa mapę, żeby otwarty znacznik nie chował się pod kafelkiem. */
    keepOpenVisible(insets) {
      if (map && openGroup) keepVisible(openGroup, insets);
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

    /** Po zmianie rozmiaru obszaru mapy (np. przeładowanie układu). */
    refresh() {
      map?.invalidateSize({ animate: false });
    },
  };
}
