import { toSavedEvent } from '../calendar.js';
import {
  ACCESS_FIELDS, AUDIENCES, distanceText, extraDistrict, hasPoint, hoursText, needsRawPrice, priceText,
  shortTitle, telHref, whenText, yesNoText,
} from '../facts.js';
import { getLanguage, t } from '../i18n.js';
import { bind, button, externalLink, h } from './dom.js';
import { chevron, rowIcon } from './choiceLine.js';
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
 * @property {() => void} onOpenCalendar
 */

/** Treść ze źródła jest po polsku i wstawiamy ją tylko jako tekst. */
const sourceText = (text, props = {}) => h('span', { lang: 'pl', ...props, text });

/** Mały przycisk: mniej miejsca na karcie, ale cel dotyku nadal ma co najmniej `--target`. */
function smallButton(options) {
  const element = button(options);
  element.classList.add('button--small');
  return element;
}

/**
 * Jeden fakt na karcie. W wersji zwartej etykietę czyta tylko czytnik ekranu, a na ekranie
 * zostaje ikona.
 */
function fact(iconName, label, content, { main = false, wide = false, compact = false } = {}) {
  const modifiers = [main && 'fact--main', wide && 'fact--wide'].filter(Boolean).join(' ');
  return h(
    'div',
    { class: `fact ${modifiers}`.trim() },
    h('dt', { class: 'fact__label' }, icon(iconName), h('span', { class: compact ? 'visually-hidden' : null, text: label })),
    h('dd', { class: 'fact__value tabular' }, content),
  );
}

/** Tekst interfejsu. „Brak danych” ma spokojniejszy kolor, ale zawsze jest widoczny. */
const value = (text, isKnown = true) => h('p', { class: isKnown ? null : 'no-data', text });

function whenFact(activity, { range, today }) {
  const hours = (lang) => hoursText(activity, lang, { range, today });
  const hasDate = Boolean(activity.start ?? activity.dateStart ?? activity.dateEnd);
  return fact('calendar', () => t('fact.when'), [
    activity.kind !== 'place' && value(() => whenText(activity, getLanguage(), today), hasDate),
    hours('pl') !== null && value(() => hours(getLanguage()), activity.openingHours !== null),
  ], { main: true, compact: true });
}

/** Miejsce i adres w jednej linii, mniejszą czcionką; nazwa miejsca jest pogrubiona. */
function whereFact(activity) {
  const { venueName, address } = activity;
  const rest = [address, extraDistrict(activity)].filter(Boolean);
  const isKnown = Boolean(venueName) || rest.length > 0;
  return fact('pin', () => t('fact.where'), isKnown
    ? h(
      'p',
      { class: 'card__place' },
      venueName && sourceText(venueName, { class: 'card__venue' }),
      venueName && rest.length > 0 && ', ',
      rest.length > 0 && sourceText(rest.join(', ')),
    )
    : value(() => t('fact.noData'), false), { wide: true, compact: true });
}

function priceFact({ price }) {
  const isKnown = price.free !== null || price.min > 0 || price.max > 0;
  return fact('price', () => t('fact.price'), value(() => priceText(price, getLanguage()), isKnown), { compact: true });
}

/** Dokładny zapis ceny ze źródła, gdy sama kwota nie mówi wszystkiego. */
function rawPriceFact({ price }) {
  return fact('price', () => t('fact.price'), h(
    'p',
    {},
    h('span', { text: () => `${t('price.raw')} ` }),
    sourceText(price.raw),
  ), { wide: true });
}

function distanceFact(activity, { hasStart }) {
  const isKnown = hasStart && (activity.distanceKm !== null || activity.walkMin !== null);
  return fact('distance', () => t('fact.distance'), value(
    () => distanceText(activity, getLanguage(), hasStart),
    isKnown,
  ), { compact: true });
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

function descriptionFact({ description }) {
  return fact('info', () => t('fact.description'), h('p', { class: 'details__text', lang: 'pl', text: description }), { wide: true });
}

/** Mały link „Źródło ↗” do strony, z której pochodzi rekord. */
function sourceLink({ source }) {
  return externalLink(
    source.url,
    { class: 'link link--source' },
    h('span', { text: () => t('card.source') }),
    h('span', { class: 'visually-hidden', lang: 'pl', text: `: ${source.name}` }),
  );
}

function alsoInLinks({ alsoIn }) {
  const others = alsoIn
    .map(({ name, url }) => externalLink(url, {}, sourceText(name)))
    .filter(Boolean);
  return others.length > 0 && h('p', { class: 'also-in' }, h('span', { text: () => t('card.alsoIn') }), others);
}

/**
 * „Dodaj do kalendarza” z komunikatem po zapisie. Ten sam przycisk jest na karcie i w okienku
 * mapy. Zapisuje dopiero po kliknięciu.
 *
 * @param {import('../facts.js').Activity} activity
 * @param {Pick<CardContext, 'today' | 'isSaved' | 'onSave' | 'onOpenCalendar'>} context
 * @param {{ describedBy?: string }} [options]
 * @returns {{ button: HTMLElement, note: HTMLElement, refresh: () => void } | null} `null`, gdy
 *   pozycji nie da się zapisać (np. nie ma daty)
 */
export function createSaveControl(activity, context, { describedBy } = {}) {
  if (!toSavedEvent(activity, context.today)) return null;
  const label = () => t(context.isSaved(activity.id) ? 'saving.inCalendar' : 'saving.add');
  const status = h('p', { class: 'save-note__text', role: 'status' });
  const open = button({
    label: () => t('saving.open'),
    variant: 'plain',
    hidden: true,
    on: { click: context.onOpenCalendar },
  });
  const save = smallButton({
    label,
    icon: 'calendar',
    'aria-describedby': describedBy ?? null,
    on: {
      click: () => {
        const keys = context.onSave(activity);
        bind(status, 'text', () => keys.map((key) => t(key)).join(' '));
        open.hidden = !keys.some((key) => key === 'saving.saved' || key === 'saving.exists');
        refresh();
      },
    },
  });
  const note = h('div', { class: 'save-note' }, status, open);

  function refresh() {
    bind(save.lastElementChild, 'text', label);
    if (context.isSaved(activity.id)) return;
    bind(status, 'text', '');
    open.hidden = true;
  }
  return { button: save, note, refresh };
}

/** Jedna linia pod nazwą w zwiniętym wierszu: kiedy • gdzie • cena. */
function rowValue(activity, { range, today }) {
  const lang = getLanguage();
  const when = activity.kind === 'place'
    ? hoursText(activity, lang, { range, today })
    : whenText(activity, lang, today);
  const where = activity.venueName ?? activity.address;
  return [when ?? t('fact.noData'), where ?? t('fact.noData'), priceText(activity.price, lang)].join(' • ');
}

/**
 * Propozycja jako wiersz jak w Profilu (`<details>`). Zwinięta: ikona kategorii, krótka nazwa
 * i jedna linia „kiedy • gdzie • cena”. Rozwinięta: wszystkie fakty, źródło i działania.
 *
 * @param {import('../facts.js').Activity} activity
 * @param {CardContext & { onOpen: (id: string) => void }} context
 * @returns {{
 *   element: HTMLElement,
 *   refreshSaved: () => void,
 *   setSelected: (isSelected: boolean, options?: { canReturn: boolean }) => void,
 *   reveal: () => void,
 * }}
 */
export function createCard(activity, context) {
  const titleId = `title-${activity.id}`;
  const fullId = `full-title-${activity.id}`;
  const short = shortTitle(activity.title);
  // Przyciski opisuje pełny tytuł, bo krótka nazwa może się powtarzać w kilku wierszach.
  const describedBy = short ? fullId : titleId;
  const isKnownCategory = hasIcon(activity.category);
  /** Wiersz otwarty z kodu (np. ze znacznika mapy) nie rozwija mapy z powrotem. */
  let isQuietOpen = false;

  const selected = h(
    'div',
    { class: 'card__selected', hidden: true },
    h('p', { class: 'selected-label' }, icon('check'), h('span', { text: () => t('card.selected') })),
  );
  const back = smallButton({
    label: () => t('card.backToMarker'),
    icon: 'map',
    on: { click: () => context.onBackToMarker(activity.id) },
  });
  selected.append(back);

  // Zapis jest też w wierszu, bo wydarzenia bez współrzędnych nie da się wybrać na mapie.
  const save = createSaveControl(activity, context, { describedBy });
  const valueLine = h('span', { class: 'choice-line__value event-row__value' });
  bind(valueLine, 'text', () => rowValue(activity, context));

  const summary = h(
    'summary',
    { class: 'choice-line__summary event-row__summary' },
    rowIcon(isKnownCategory ? activity.category : 'inne'),
    h(
      'span',
      { class: 'choice-line__text' },
      h(
        'h3',
        { id: titleId, class: 'choice-line__title event-row__title' },
        isKnownCategory
          ? h('span', { class: 'visually-hidden', text: () => `${t(`category.${activity.category}`)}: ` })
          : sourceText(`${activity.category}: `, { class: 'visually-hidden' }),
        sourceText(short ?? activity.title),
      ),
      valueLine,
    ),
    chevron(),
  );

  const element = h(
    'details',
    {
      id: `row-${activity.id}`,
      class: 'choice-line event-row',
      on: {
        toggle: () => {
          if (element.open && !isQuietOpen) context.onOpen(activity.id);
          isQuietOpen = false;
        },
        keydown: (event) => {
          if (event.key === 'Escape' && !back.hidden && !selected.hidden) context.onBackToMarker(activity.id);
        },
      },
    },
    summary,
    h(
      'div',
      { class: 'choice-line__body event-row__body', role: 'group', 'aria-labelledby': titleId },
      selected,
      short && h('p', { id: fullId, class: 'event-row__full-title', lang: 'pl', text: activity.title }),
      h(
        'dl',
        { class: 'facts' },
        whenFact(activity, context),
        whereFact(activity),
        priceFact(activity),
        distanceFact(activity, context),
        needsRawPrice(activity.price) && rawPriceFact(activity),
        fact('roof', () => t('fact.indoor'), value(() => yesNoText(activity.indoor, getLanguage()), activity.indoor !== null)),
        accessFact(activity),
        activity.audience.length > 0 && audienceFact(activity),
        telHref(activity.phone) && phoneFact(activity),
        activity.description && descriptionFact(activity),
      ),
      alsoInLinks(activity),
      h('p', { class: 'event-row__source' }, sourceLink(activity)),
      h(
        'div',
        { class: 'card__actions event-row__actions' },
        hasPoint(activity)
          ? smallButton({
            label: () => t('card.showOnMap'),
            icon: 'map',
            'aria-describedby': describedBy,
            on: { click: () => context.onShowOnMap(activity.id) },
          })
          : h('p', { class: 'no-data', text: () => t('card.noPoint') }),
        save?.button,
      ),
      save?.note,
    ),
  );

  return {
    element,
    refreshSaved() {
      save?.refresh();
    },
    setSelected(isSelected, { canReturn = false } = {}) {
      element.classList.toggle('is-selected', isSelected);
      selected.hidden = !isSelected;
      back.hidden = !canReturn;
    },
    /** Rozwija wiersz bez rozwijania mapy, przewija do niego i przenosi fokus na nagłówek. */
    reveal() {
      if (!element.open) {
        isQuietOpen = true;
        element.open = true;
      }
      summary.focus({ preventScroll: true });
      // Lista bywa długa, więc płynne przewijanie trwałoby kilka sekund.
      element.scrollIntoView({ block: 'start', behavior: 'instant' });
    },
  };
}

/** Szkielet w kształcie zwiniętego wiersza. Czytniki go pomijają, bo o wczytywaniu mówi tekst obok. */
export function createSkeletonCard() {
  const line = (size) => h('span', { class: `skeleton skeleton--${size}` });
  return h(
    'div',
    { class: 'choice-line event-row event-row--skeleton' },
    h(
      'div',
      { class: 'choice-line__summary' },
      h('span', { class: 'skeleton skeleton--icon' }),
      h('span', { class: 'choice-line__text' }, line('title'), line('short')),
    ),
  );
}
