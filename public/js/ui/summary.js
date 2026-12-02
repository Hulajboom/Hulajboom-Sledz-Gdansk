import { formatDays } from '../dates.js';
import { searchWithoutProfile } from '../flow.js';
import { formatKm, formatPrice, getLanguage, t } from '../i18n.js';
import { DAY_END, DAY_START, isAllDay } from '../query.js';
import { button, h } from './dom.js';
import { icon } from './icons.js';
import { message, quotes } from './messages.js';
import { startLabel } from './startPicker.js';

const SLOW_SPEED_KMH = 3;

function timeText({ from, to }) {
  const end = to ?? DAY_END;
  if (end === DAY_END) return t('summary.timeFrom', { from });
  return (from ?? DAY_START) === DAY_START ? t('summary.timeTo', { to: end }) : `${from}–${end}`;
}

function needs({ indoorOnly, stepFree, speedKmh }) {
  return [
    indoorOnly && 'summary.indoorOnly',
    stepFree && 'summary.stepFree',
    speedKmh === SLOW_SPEED_KMH && 'summary.slow',
  ].filter(Boolean);
}

/**
 * Jedna wartość w linii podsumowania. Etykietę czyta czytnik ekranu; na ekranie wystarcza
 * sama wartość, chyba że bez etykiety byłaby niejasna (`showLabel`).
 */
function item(label, value, { showLabel = false, iconName = null, ...valueProps } = {}) {
  return h(
    'li',
    { class: 'summary__item' },
    iconName && icon(iconName),
    h('span', { class: showLabel ? 'summary__label' : 'visually-hidden', text: () => `${t(label)} ` }),
    h('span', { class: 'summary__value tabular', ...valueProps, text: value }),
  );
}

/**
 * Opis wyszukiwania, tylko do czytania. Pokazuje to, co naprawdę zostało zastosowane.
 *
 * @param {import('../query.js').Params} params
 * @param {import('../query.js').Start | null} start API nie odsyła nazwy, więc bierzemy ją stąd
 * @param {string} today
 */
export function createSummary(params, start, today) {
  const { date, dateTo, budget, maxKm, interests } = params;
  const list = (keys) => keys.map((key) => t(key)).join(', ');
  const needKeys = needs(params);
  return h(
    'ul',
    { class: 'summary summary--line', role: 'list', 'aria-label': () => t('summary.label') },
    item('summary.days', () => formatDays({ date, dateTo }, getLanguage(), { today, weekday: dateTo ? 'short' : 'long' }), { iconName: 'calendar' }),
    !isAllDay(params) && item('summary.time', () => timeText(params)),
    item(
      'summary.start',
      () => (start ? startLabel(start) : t('summary.noStart')),
      { showLabel: !start, iconName: start ? 'near' : null, lang: () => (start?.label ? 'pl' : null) },
    ),
    start && maxKm !== null
      && item('summary.distance', () => t('summary.maxKm', { distance: formatKm(maxKm, getLanguage()) }), { iconName: 'distance' }),
    budget !== null && item('summary.budget', () => (
      budget === 0 ? t('summary.freeOnly') : t('summary.maxPrice', { amount: formatPrice(budget, getLanguage()) })
    ), { iconName: 'price' }),
    interests.length > 0
      && item('summary.interests', () => list(interests.map((name) => `category.${name}`)).toLocaleLowerCase(getLanguage()), { iconName: 'people' }),
    needKeys.length > 0 && item('summary.needs', () => list(needKeys), { iconName: 'access' }),
  );
}

/**
 * Link „Szukaj bez profilu” w linii podsumowania. Informację, że profil zmienił wyniki, czytnik
 * odczytuje razem z linkiem.
 */
export function createProfileLink() {
  return h(
    'p',
    { class: 'summary__profile' },
    h('span', { id: 'profile-used', class: 'visually-hidden', text: () => t('profile.used') }),
    button({
      label: () => t('profile.skip'),
      variant: 'plain',
      'aria-describedby': 'profile-used',
      on: { click: searchWithoutProfile },
    }),
  );
}

/**
 * Uwagi nad wynikami: czego nie zrozumieliśmy i czego lista nie uwzględnia.
 *
 * @param {import('../state.js').Query} query `maxWalkMin` jest tylko tutaj, bo trasa go nie zna
 * @param {import('../query.js').Params} params
 */
export function createNotices({ notUnderstood, unclear, noDetails, params: { maxWalkMin } }, params) {
  const distance = () => formatKm(params.maxKm, getLanguage());
  return [
    notUnderstood.length > 0
      && message('info', h('p', { text: () => t('notice.notUnderstood') }), quotes(notUnderstood)),
    unclear.length > 0 && message('info', h('p', { text: () => t('notice.unclear') }), quotes(unclear)),
    noDetails && message('info', h('p', { text: () => t('notice.noDetails') })),
    !params.start && params.maxKm !== null
      && message('warning', h('p', { text: () => t('notice.noStart', { distance: distance() }) })),
    maxWalkMin !== null
      && message('warning', h('p', { text: () => t('notice.walkLimit', { count: maxWalkMin }) })),
  ].filter(Boolean);
}
