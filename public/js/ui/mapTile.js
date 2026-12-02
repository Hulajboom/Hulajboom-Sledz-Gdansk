/**
 * Kafelek punktu na mapie (jak karta miejsca w Google Maps). Zawsze ma ten sam rozmiar i tylko
 * najważniejsze informacje: nazwę, kiedy, gdzie i cenę z dojazdem. Resztę (opis, źródło,
 * dostępność) pokazuje wiersz listy, który otwiera przycisk „Szczegóły”. Treści ze źródła
 * wstawiamy tylko jako tekst. Zdjęć nie ma: w danych ich nie ma, a zdjęcia ze stron źródeł to
 * cudze utwory.
 */
import {
  hoursText, priceText, shortTitle, whenText,
} from '../facts.js';
import { formatKm, getLanguage, t, translate } from '../i18n.js';
import { groupLabel } from '../map.js';
import { createSaveControl } from './card.js';
import { announce, bind, button, focusQuietly, h } from './dom.js';
import { hasIcon, icon } from './icons.js';

/**
 * @typedef {object} TileContext
 * @property {import('../dates.js').DayRange} range szukane dni
 * @property {string} today
 * @property {boolean} hasStart
 * @property {(id: string) => boolean} isSaved
 * @property {(activity: import('../facts.js').Activity) => string[]} onSave
 * @property {() => void} onOpenCalendar
 */

/** Treść ze źródła jest po polsku. */
const sourceText = (text, props = {}) => h('span', { lang: 'pl', ...props, text });

/**
 * Najważniejsze fakty: kiedy, gdzie (sama nazwa miejsca, a bez niej adres), cena i dojazd.
 * Pusty fakt to „brak danych”. Czysta funkcja: zwraca teksty, a nie elementy.
 *
 * @param {import('../facts.js').Activity} activity
 * @param {Pick<TileContext, 'range' | 'today' | 'hasStart'>} context
 * @param {string} lang
 * @returns {{ name: 'when' | 'where' | 'price' | 'distance', text: string, isKnown: boolean, isSource: boolean }[]}
 */
export function tileFacts(activity, { range, today, hasStart }, lang) {
  const when = activity.kind === 'place'
    ? hoursText(activity, lang, { range, today })
    : whenText(activity, lang, today);
  const where = activity.venueName || activity.address || null;
  const { price } = activity;
  const isPriceKnown = price.free !== null || price.min > 0 || price.max > 0;
  // Tak samo jak w wierszu listy: termin znamy, gdy źródło podaje datę, a godziny, gdy je podaje.
  const isWhenKnown = activity.kind === 'place'
    ? activity.openingHours !== null
    : Boolean(activity.start ?? activity.dateStart ?? activity.dateEnd);
  const facts = [
    { name: 'when', text: when ?? translate(lang, 'fact.noData'), isKnown: when !== null && isWhenKnown, isSource: false },
    { name: 'where', text: where ?? translate(lang, 'fact.noData'), isKnown: where !== null, isSource: where !== null },
    { name: 'price', text: priceText(price, lang), isKnown: isPriceKnown, isSource: false },
  ];
  // Dojazd tylko ze startem i krótko: „ok. X min pieszo”, a bez czasu sama odległość.
  if (hasStart && Number.isFinite(activity.walkMin)) {
    facts.push({ name: 'distance', text: translate(lang, 'distance.walk', { minutes: activity.walkMin }), isKnown: true, isSource: false });
  } else if (hasStart && Number.isFinite(activity.distanceKm)) {
    facts.push({ name: 'distance', text: formatKm(activity.distanceKm, lang), isKnown: true, isSource: false });
  }
  return facts;
}

const FACT_ICONS = { when: 'calendar', where: 'pin', price: 'price' };

/**
 * @param {{
 *   context: () => TileContext,
 *   onShowInList: (id: string) => void, „Szczegóły”: otwiera listę na wierszu tej pozycji
 *   onClose: (options: { returnFocus: boolean, id: string | null }) => void,
 *   onChange: (id: string) => void, zmiana pozycji strzałkami ‹ ›
 * }} options
 */
export function createMapTile({ context, onShowInList, onClose, onChange }) {
  /** @type {import('../facts.js').Activity[]} */
  let items = [];
  let index = 0;
  /** @type {ReturnType<typeof createSaveControl>} */
  let save = null;

  const heading = h('h3', { id: 'map-tile-title', class: 'map-tile__title', tabindex: '-1' });
  const position = h('span', { class: 'map-tile__position tabular', 'aria-live': 'polite' });
  const previous = iconButton('back', () => t('tile.previous'), () => step(-1), 'map-tile__step');
  const next = iconButton('forward', () => t('tile.next'), () => step(1), 'map-tile__step');
  const pager = h('span', { class: 'map-tile__pager' }, previous, position, next);
  const close = iconButton('close', () => t('map.close'), () => hide({ returnFocus: true }));
  const badge = h('span', { class: 'map-tile__badge', 'aria-hidden': 'true' });
  const facts = h('ul', { class: 'map-tile__facts', role: 'list' });
  const actions = h('div', { class: 'map-tile__actions' });

  const element = h(
    'section',
    {
      class: 'map-tile',
      hidden: true,
      'aria-labelledby': 'map-tile-title',
      on: {
        keydown: (event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          hide({ returnFocus: true });
        },
      },
    },
    h('div', { class: 'map-tile__top' }, badge, heading, close),
    facts,
    actions,
  );

  function iconButton(name, label, onClick, extraClass = '') {
    return h(
      'button',
      {
        type: 'button',
        class: `map-tile__icon-button ${extraClass}`.trim(),
        'aria-label': label,
        title: label,
        on: { click: onClick },
      },
      icon(name),
    );
  }

  function step(amount) {
    if (items.length < 2) return;
    index = (index + amount + items.length) % items.length;
    render();
    onChange(items[index].id);
  }

  /** Jedna linia faktu; gdy w miejscu jest kilka pozycji, przy „gdzie” stoją strzałki ‹ 1 z 3 ›. */
  function factLine(activity, name, { isShared }) {
    const fact = () => tileFacts(activity, context(), getLanguage()).find((entry) => entry.name === name);
    const distance = () => tileFacts(activity, context(), getLanguage()).find((entry) => entry.name === 'distance');
    const text = () => (name === 'price' && distance() ? `${fact().text} · ${distance().text}` : fact().text);
    return h(
      'li',
      { class: fact().isKnown ? 'map-tile__fact' : 'map-tile__fact no-data' },
      icon(FACT_ICONS[name]),
      h('span', { class: 'visually-hidden', text: () => `${t(`fact.${name}`)}: ` }),
      h('span', { class: 'map-tile__fact-text tabular', lang: fact().isSource ? 'pl' : null, text }),
      name === 'where' && isShared && pager,
    );
  }

  function render() {
    const activity = items[index];
    const ctx = context();
    const isShared = items.length > 1;
    const short = shortTitle(activity.title);
    const category = hasIcon(activity.category) ? activity.category : 'inne';

    if (isShared) bind(position, 'text', () => t('tile.position', { index: index + 1, count: items.length }));
    bind(pager, 'aria-label', isShared ? () => groupLabel({ items }) : null);

    badge.replaceChildren(icon(category));
    // Puste pozycje pomijamy: `replaceChildren` wstawiłby je jako tekst „null”.
    heading.replaceChildren(...[
      h('span', {
        class: 'visually-hidden',
        text: () => `${hasIcon(activity.category) ? t(`category.${activity.category}`) : activity.category}: `,
      }),
      sourceText(short ?? activity.title, { 'aria-hidden': short ? 'true' : null }),
      short && sourceText(activity.title, { class: 'visually-hidden' }),
    ].filter(Boolean));

    facts.replaceChildren(...['when', 'where', 'price'].map((name) => factLine(activity, name, { isShared })));

    // Kafelek ma stały rozmiar, więc komunikat po zapisie mówi czytnik, a przycisk zmienia napis.
    save = createSaveControl(activity, {
      ...ctx,
      onSave: (item) => {
        const keys = context().onSave(item);
        announce(keys.map((key) => t(key)).join(' '));
        return keys;
      },
    }, { describedBy: 'map-tile-title' });
    const details = button({
      label: () => t('tile.details'),
      icon: 'list',
      'aria-describedby': 'map-tile-title',
      on: { click: () => onShowInList(activity.id) },
    });
    details.classList.add('button--small', 'map-tile__details');
    actions.replaceChildren(...[save?.button, details].filter(Boolean));
  }

  /** @param {{ returnFocus: boolean }} options */
  function hide({ returnFocus }) {
    if (element.hidden) return;
    const id = items[index]?.id ?? null;
    element.hidden = true;
    items = [];
    save = null;
    onClose({ returnFocus, id });
  }

  return {
    element,

    /**
     * @param {import('../facts.js').Activity[]} nextItems pozycje w jednym miejscu
     * @param {{ id?: string | null, focus?: boolean }} [options]
     */
    open(nextItems, { id = null, focus = true } = {}) {
      if (nextItems.length === 0) return;
      items = nextItems;
      index = Math.max(0, items.findIndex((item) => item.id === id));
      render();
      element.hidden = false;
      announce(t('tile.opened', { title: items[index].title }));
      if (focus) focusQuietly(heading);
    },

    /** Zamyka bez przenoszenia fokusu (np. nowe wyniki albo kliknięcie w pustą mapę). */
    close() {
      hide({ returnFocus: false });
    },

    isOpen: () => !element.hidden,

    /** @returns {string | null} */
    currentId: () => (element.hidden ? null : items[index]?.id ?? null),

    refreshSaved() {
      save?.refresh();
    },
  };
}
