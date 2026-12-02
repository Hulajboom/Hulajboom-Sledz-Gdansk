/**
 * Kwadratowy kafelek ze szczegółami punktu na mapie (jak karta miejsca w Google Maps).
 * Pokazuje najważniejsze fakty z wiersza listy, krótki opis ze źródła i działania. Treści ze
 * źródła wstawiamy tylko jako tekst. Zdjęć nie ma: w danych ich nie ma, a zdjęcia ze stron
 * źródeł to cudze utwory.
 */
import {
  distanceText, hoursText, priceText, shortDescription, shortTitle, whenText,
} from '../facts.js';
import { getLanguage, t, translate } from '../i18n.js';
import { groupLabel } from '../map.js';
import { createSaveControl } from './card.js';
import { announce, bind, externalLink, focusQuietly, h } from './dom.js';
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
 * Fakty w kolejności z wiersza listy: kiedy, gdzie, cena i dojazd. Pusty fakt to „brak danych”.
 * Czysta funkcja: zwraca teksty, a nie elementy.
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
  const where = [activity.venueName, activity.address].filter(Boolean).join(', ') || null;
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
  const isDistanceKnown = hasStart && (Number.isFinite(activity.distanceKm) || Number.isFinite(activity.walkMin));
  if (isDistanceKnown) {
    facts.push({ name: 'distance', text: distanceText(activity, lang, hasStart), isKnown: true, isSource: false });
  }
  return facts;
}

const FACT_ICONS = { when: 'calendar', where: 'pin', price: 'price', distance: 'distance' };

/**
 * @param {{
 *   context: () => TileContext,
 *   onShowInList: (id: string) => void,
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
  const place = h('p', { class: 'map-tile__place' });
  const position = h('span', { class: 'map-tile__position tabular', 'aria-live': 'polite' });
  const previous = iconButton('back', () => t('tile.previous'), () => step(-1));
  const next = iconButton('forward', () => t('tile.next'), () => step(1));
  const pager = h('div', { class: 'map-tile__pager' }, previous, position, next);
  const close = iconButton('close', () => t('map.close'), () => hide({ returnFocus: true }));
  const badge = h('span', { class: 'map-tile__badge', 'aria-hidden': 'true' });
  const body = h('div', { class: 'map-tile__body' });
  // Link „Źródło ↗” stoi w górnym rzędzie, obok zamknięcia, żeby działania zmieściły się w kwadracie.
  const sourceSlot = h('span', { class: 'map-tile__source-slot' });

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
    h('div', { class: 'map-tile__top' }, h('div', { class: 'map-tile__group' }, place, pager), sourceSlot, close),
    h('div', { class: 'map-tile__main' }, badge, heading),
    body,
  );

  function iconButton(name, label, onClick) {
    return h(
      'button',
      { type: 'button', class: 'map-tile__icon-button', 'aria-label': label, title: label, on: { click: onClick } },
      icon(name),
    );
  }

  function step(amount) {
    if (items.length < 2) return;
    index = (index + amount + items.length) % items.length;
    render();
    onChange(items[index].id);
  }

  function render() {
    const activity = items[index];
    const ctx = context();
    const isShared = items.length > 1;
    const short = shortTitle(activity.title);
    const category = hasIcon(activity.category) ? activity.category : 'inne';

    place.hidden = !isShared;
    pager.hidden = !isShared;
    if (isShared) {
      const venue = items.every(({ venueName }) => venueName && venueName === items[0].venueName) ? items[0].venueName : null;
      place.replaceChildren(venue ? sourceText(venue) : h('span', { text: () => groupLabel({ items }) }));
      bind(position, 'text', () => t('tile.position', { index: index + 1, count: items.length }));
    }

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

    const description = shortDescription(activity.description);
    save = createSaveControl(activity, ctx, { describedBy: 'map-tile-title' });
    const source = externalLink(
      activity.source?.url,
      { class: 'link link--source map-tile__source' },
      h('span', { text: () => t('card.source') }),
      h('span', { class: 'visually-hidden', lang: 'pl', text: activity.source?.name ? `: ${activity.source.name}` : '' }),
    );
    // Mała ikona z podpowiedzią, żeby działania zmieściły się w jednym rzędzie kwadratu.
    const showInList = iconButton('list', () => t('map.showInList'), () => onShowInList(activity.id));
    showInList.setAttribute('aria-describedby', 'map-tile-title');

    sourceSlot.replaceChildren(...(source ? [source] : []));
    // Tak samo tutaj, np. przy braku opisu.
    body.replaceChildren(...[
      h(
        'ul',
        { class: 'map-tile__facts', role: 'list' },
        tileFacts(activity, ctx, 'pl').map(({ name }) => {
          const fact = () => tileFacts(activity, context(), getLanguage()).find((entry) => entry.name === name);
          const isKnown = fact().isKnown;
          return h(
            'li',
            { class: isKnown ? 'map-tile__fact' : 'map-tile__fact no-data' },
            icon(FACT_ICONS[name]),
            h('span', { class: 'visually-hidden', text: () => `${t(`fact.${name}`)}: ` }),
            h('span', { class: 'tabular', lang: fact().isSource ? 'pl' : null, text: () => fact().text }),
          );
        }),
      ),
      description && h('p', { class: 'map-tile__description', lang: 'pl', text: description }),
      h(
        'div',
        { class: 'map-tile__actions' },
        save?.button,
        showInList,
      ),
      save?.note,
    ].filter(Boolean));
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
