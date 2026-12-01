import { toSavedEvent } from '../calendar.js';
import {
  ACCESS_FIELDS, AUDIENCES, distanceText, extraDistrict, hasPoint, hoursText, needsRawPrice, priceText,
  telHref, whenText, yesNoText,
} from '../facts.js';
import { getLanguage, t } from '../i18n.js';
import { bind, button, externalLink, h } from './dom.js';
import { hasIcon, icon } from './icons.js';

/**
 * @typedef {object} CardContext
 * @property {import('../dates.js').DayRange} range szukane dni
 * @property {string} today
 * @property {boolean} hasStart czy wyszukiwanie miało punkt startu
 * @property {(id: string) => void} onShowOnMap
 * @property {(id: string) => void} onBackToMarker
 * @property {(id: string) => boolean} isSaved czy wydarzenie jest w kalendarzu
 * @property {(activity: import('../facts.js').Activity) => string[]} onSave zwraca klucze komunikatu
 */

/** Treść ze źródła jest po polsku i wstawiamy ją tylko jako tekst. */
const sourceText = (text, props = {}) => h('span', { lang: 'pl', ...props, text });

function fact(iconName, label, content, { main = false, wide = false } = {}) {
  const modifiers = [main && 'fact--main', wide && 'fact--wide'].filter(Boolean).join(' ');
  return h(
    'div',
    { class: `fact ${modifiers}`.trim() },
    h('dt', { class: 'fact__label' }, icon(iconName), h('span', { text: label })),
    h('dd', { class: 'fact__value tabular' }, content),
  );
}

/** Tekst interfejsu. „Brak danych” ma spokojniejszy kolor, ale zawsze jest widoczny. */
const value = (text, isKnown = true) => h('p', { class: isKnown ? null : 'no-data', text });

function categoryLabel(category) {
  const isKnown = hasIcon(category);
  return h(
    'p',
    { class: 'card__category' },
    icon(isKnown ? category : 'inne'),
    isKnown ? h('span', { text: () => t(`category.${category}`) }) : sourceText(category),
  );
}

function whenFact(activity, { range, today }) {
  const hours = (lang) => hoursText(activity, lang, { range, today });
  const hasDate = Boolean(activity.start ?? activity.dateStart ?? activity.dateEnd);
  return fact('calendar', () => t('fact.when'), [
    activity.kind !== 'place' && value(() => whenText(activity, getLanguage(), today), hasDate),
    hours('pl') !== null && value(() => hours(getLanguage()), activity.openingHours !== null),
  ], { main: true });
}

function whereFact(activity) {
  const { venueName, address } = activity;
  const places = [venueName, address, extraDistrict(activity)].filter(Boolean);
  return fact('pin', () => t('fact.where'), places.length > 0
    ? places.map((text) => h('p', {}, sourceText(text)))
    : value(() => t('fact.noData'), false), { main: true });
}

function priceFact({ price }) {
  const hasRaw = needsRawPrice(price);
  const isKnown = price.free !== null || price.min > 0 || price.max > 0;
  return fact('price', () => t('fact.price'), [
    value(() => priceText(price, getLanguage()), isKnown),
    hasRaw && h('p', { class: 'hint' }, h('span', { text: () => `${t('price.raw')} ` }), sourceText(price.raw)),
  ], { wide: hasRaw });
}

function distanceFact(activity, { hasStart }) {
  const isKnown = hasStart && (activity.distanceKm !== null || activity.walkMin !== null);
  return fact('distance', () => t('fact.distance'), value(
    () => distanceText(activity, getLanguage(), hasStart),
    isKnown,
  ));
}

function accessFact({ access, source }) {
  const known = ACCESS_FIELDS.filter((name) => typeof access[name] === 'boolean');
  if (known.length === 0) {
    return fact('access', () => t('fact.access'), value(() => t('fact.noData'), false));
  }
  const features = known.map((name) => h(
    'li',
    { class: access[name] ? 'feature feature--yes' : 'feature' },
    icon(name),
    h('span', {
      text: () => {
        const feature = t(`access.${name}`);
        return access[name] ? feature : t('access.not', { feature });
      },
    }),
  ));
  const isComplete = known.length === ACCESS_FIELDS.length;
  return fact('access', () => t('fact.access'), [
    h('ul', { class: 'features', role: 'list' }, features),
    !isComplete && value(() => t('access.rest'), false),
    access.sourceUrl !== source.url
      && externalLink(access.sourceUrl, {}, h('span', { text: () => t('access.source') })),
  ], { wide: true });
}

function audienceFact({ audience }) {
  return fact('people', () => t('fact.audience'), h('ul', { class: 'inline-list', role: 'list' }, audience.map((name) => (
    Object.hasOwn(AUDIENCES, name)
      ? h('li', { text: () => t(`audience.${AUDIENCES[name]}`) })
      : h('li', {}, sourceText(name))
  ))), { wide: audience.length > 1 });
}

function phoneFact({ phone }) {
  return fact('phone', () => t('fact.phone'), h('a', { class: 'link link--phone', href: telHref(phone), text: phone }));
}

function sourceLinks({ source, alsoIn }) {
  const main = externalLink(
    source.url,
    { class: 'link link--source' },
    h('span', { text: () => t('card.source') }),
    h('span', { class: 'visually-hidden', lang: 'pl', text: `: ${source.name}` }),
  );
  const others = alsoIn
    .map(({ name, url }) => externalLink(url, {}, sourceText(name)))
    .filter(Boolean);
  return [
    main,
    others.length > 0 && h('p', { class: 'also-in' }, h('span', { text: () => t('card.alsoIn') }), others),
  ];
}

/**
 * Karta propozycji. Kolejność: tytuł i kategoria, potem kiedy i gdzie, a dalej reszta faktów.
 *
 * @param {import('../facts.js').Activity} activity
 * @param {CardContext} context
 * @returns {{ element: HTMLElement, setSelected: (isSelected: boolean, options?: { canReturn: boolean }) => void }}
 */
export function createCard(activity, context) {
  const titleId = `title-${activity.id}`;
  const selected = h(
    'div',
    { class: 'card__selected', hidden: true },
    h('p', { class: 'selected-label' }, icon('check'), h('span', { text: () => t('card.selected') })),
  );
  const back = button({
    label: () => t('card.backToMarker'),
    icon: 'map',
    on: { click: () => context.onBackToMarker(activity.id) },
  });
  selected.append(back);

  // Zapis jest też na karcie, bo wydarzenia bez współrzędnych nie da się wybrać na mapie.
  const saveLabel = () => t(context.isSaved(activity.id) ? 'saving.inCalendar' : 'saving.add');
  const saveStatus = h('p', { class: 'hint', role: 'status' });
  const save = toSavedEvent(activity, context.today) && button({
    label: saveLabel,
    icon: 'calendar',
    'aria-describedby': titleId,
    on: {
      click: () => {
        const keys = context.onSave(activity);
        bind(saveStatus, 'text', () => keys.map((key) => t(key)).join(' '));
      },
    },
  });

  const element = h(
    'article',
    {
      class: 'card',
      tabindex: '-1',
      'aria-labelledby': titleId,
      on: {
        keydown: (event) => {
          if (event.key === 'Escape' && !back.hidden && !selected.hidden) context.onBackToMarker(activity.id);
        },
      },
    },
    h('h3', { id: titleId, class: 'card__title', lang: 'pl', text: activity.title }),
    categoryLabel(activity.category),
    selected,
    h(
      'dl',
      { class: 'facts' },
      whenFact(activity, context),
      whereFact(activity),
      priceFact(activity),
      distanceFact(activity, context),
      fact('roof', () => t('fact.indoor'), value(() => yesNoText(activity.indoor, getLanguage()), activity.indoor !== null)),
      accessFact(activity),
      activity.audience.length > 0 && audienceFact(activity),
      telHref(activity.phone) && phoneFact(activity),
    ),
    activity.description && h(
      'details',
      { class: 'details' },
      h('summary', { class: 'details__summary' }, icon('chevron'), h('span', { text: () => t('card.details') })),
      h('p', { class: 'details__text', lang: 'pl', text: activity.description }),
    ),
    h(
      'div',
      { class: 'card__actions' },
      hasPoint(activity)
        ? button({
          label: () => t('card.showOnMap'),
          icon: 'map',
          'aria-describedby': titleId,
          on: { click: () => context.onShowOnMap(activity.id) },
        })
        : h('p', { class: 'no-data', text: () => t('card.noPoint') }),
      save,
      sourceLinks(activity),
    ),
    save && saveStatus,
  );

  return {
    element,
    refreshSaved() {
      if (!save) return;
      bind(save.querySelector('span'), 'text', saveLabel);
      if (!context.isSaved(activity.id)) bind(saveStatus, 'text', '');
    },
    setSelected(isSelected, { canReturn = false } = {}) {
      element.classList.toggle('is-selected', isSelected);
      selected.hidden = !isSelected;
      back.hidden = !canReturn;
    },
  };
}

/** Szkielet o wymiarach karty. Czytniki go pomijają, bo o wczytywaniu mówi tekst obok. */
export function createSkeletonCard() {
  const line = (size) => h('span', { class: `skeleton skeleton--${size}` });
  return h(
    'div',
    { class: 'card card--skeleton' },
    line('title'),
    line('short'),
    h(
      'div',
      { class: 'facts' },
      ['fact--main', 'fact--main', 'fact--wide', '', '', ''].map((modifier) => (
        h(
          'div',
          { class: `fact ${modifier}`.trim() },
          line('label'),
          line('value'),
          // Główne i szerokie fakty, np. nazwa miejsca z adresem, mają zwykle dwa wiersze.
          modifier !== '' && line('value'),
        )
      )),
    ),
    line('button'),
    h('div', { class: 'card__actions' }, line('button')),
  );
}
