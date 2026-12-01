import { getNextDate } from '../api.js';
import { formatDays, toWarsaw } from '../dates.js';
import { changeSearch, retrySearch } from '../flow.js';
import { formatKm, formatPrice, getLanguage, t } from '../i18n.js';
import { DAY_START, hasWindowEnded, lastDay, suggestChanges } from '../query.js';
import { announce, bind, button, h } from './dom.js';
import { icon } from './icons.js';
import { createSkeletonCard } from './card.js';

const SKELETON_CARDS = 3;

/** Wyniki jeszcze się wczytują. */
export function createLoading() {
  return [
    h('p', { class: 'results__status', text: () => t('results.loading') }),
    h(
      'div',
      { class: 'cards', 'aria-hidden': 'true' },
      Array.from({ length: SKELETON_CARDS }, createSkeletonCard),
    ),
  ];
}

const retryButton = () => button({
  label: () => t('error.retry'),
  icon: 'retry',
  on: { click: () => { retrySearch(); } },
});

function panel(iconName, title, ...children) {
  return h(
    'div',
    { class: 'state-panel' },
    h('p', { class: 'state-panel__title' }, icon(iconName), h('span', { text: title })),
    ...children,
  );
}

/** @param {string} error rodzaj błędu z `RequestError` */
export function createError(error) {
  return panel(
    'alert',
    () => t('error.title'),
    h('p', { text: () => t(`error.${error}`) }),
    h('p', { text: () => t('error.kept') }),
    h('div', { class: 'button-row' }, retryButton()),
  );
}

/** Nazwa przycisku dla zmiany z `suggestChanges`. */
function changeLabel({ id, value }, today) {
  const lang = getLanguage();
  switch (id) {
    case 'budget': return t('empty.budget', { amount: formatPrice(value, lang) });
    case 'distance': return t('empty.distance', { distance: formatKm(value, lang) });
    case 'anyDistance': return t('empty.anyDistance');
    case 'allDay': return t('empty.allDay');
    case 'interests': return t('empty.interests');
    case 'indoor': return t('empty.indoor');
    default: return t('empty.nextDay', {
      day: formatDays({ date: value, dateTo: null }, lang, { today, weekday: 'long' }),
    });
  }
}

/**
 * Przycisk „Pokaż najbliższy termin”: pyta serwer o pierwszy kolejny dzień z wydarzeniami przy
 * tych samych filtrach i wyszukuje ten dzień. Gdy nic nie ma, mówi o tym zamiast zgadywać.
 * @param {import('../query.js').Params} params
 */
function nextDateControl(params) {
  const note = h('p', { class: 'hint', role: 'status' });
  const show = (key, values) => {
    bind(note, 'text', () => t(key, values?.()));
    announce(t(key, values?.()));
  };
  const control = button({
    label: () => t('empty.findNext'),
    icon: 'calendar',
    on: {
      click: async () => {
        if (control.getAttribute('aria-disabled') === 'true') return;
        control.setAttribute('aria-disabled', 'true');
        try {
          const next = await getNextDate(params);
          if (next.date) {
            changeSearch({ date: next.date, dateTo: null });
            return;
          }
          show('empty.findNextNone', () => ({
            day: formatDays({ date: next.searchedTo, dateTo: null }, getLanguage(), { today: toWarsaw(new Date()).date }),
          }));
        } catch {
          show('empty.findNextFailed');
        }
        control.removeAttribute('aria-disabled');
      },
    },
  });
  return [control, note];
}

/**
 * Brak wyników. Gdy godziny już minęły albo serwer nie ma danych, mówi o tym wprost, zamiast
 * sugerować, że winne są filtry.
 *
 * @param {import('../state.js').Results} results
 * @param {import('../query.js').Params} params parametry z serwera
 * @param {string} today
 */
export function createEmpty({ isDataMissing }, params, today) {
  const now = toWarsaw(new Date());
  const changes = suggestChanges(params, now);
  const hasEnded = hasWindowEnded(params, now) && lastDay(params) === now.date;
  const ended = () => t('empty.ended', { from: params.from ?? DAY_START, to: params.to });

  if (isDataMissing) {
    return panel(
      'info',
      () => t('empty.noDataTitle'),
      h('p', { text: () => t('empty.noData') }),
      hasEnded && h('p', { text: ended }),
      h('div', { class: 'button-row' }, retryButton()),
    );
  }

  const onlyAnotherDay = changes.length === 1 && changes[0].id === 'nextDay';
  return panel(
    'info',
    () => t(hasEnded ? 'empty.endedTitle' : 'empty.title'),
    hasEnded && h('p', { text: ended }),
    h('p', {
      text: () => {
        if (hasEnded) return t('empty.endedHint');
        return t(onlyAnotherDay ? 'empty.hintDay' : 'empty.hint');
      },
    }),
    h('div', { class: 'button-row' }, changes.map((change) => button({
      label: () => changeLabel(change, today),
      on: { click: () => { changeSearch(change.patch); } },
    }))),
    ...nextDateControl(params),
  );
}
