import { formatDays, resolveDay } from '../dates.js';
import { getLanguage, t } from '../i18n.js';
import { state, subscribe, update, updateForm } from '../state.js';
import { bind, focusQuietly, h } from './dom.js';
import { icon } from './icons.js';

const OPTIONS = {
  today: () => t('day.today'),
  tomorrow: () => t('day.tomorrow'),
  weekend: () => t('day.weekend'),
  date: () => t('day.date'),
};
/** Bez tego pole daty w Chrome przyjmuje też rok z sześcioma cyframi. */
const MAX_DATE = '9999-12-31';

/** Wybór dnia: grupa radio i pole daty, które pojawia się po wybraniu „Data”. */
export function dayPicker() {
  const radios = Object.entries(OPTIONS).map(([value, label]) => {
    const input = h('input', {
      type: 'radio',
      name: 'day',
      value,
      class: 'choice__input',
      on: { change: () => choose({ day: value }) },
    });
    return {
      input,
      element: h('label', { class: 'choice' }, input, h('span', { class: 'choice__box' }, icon('check'), h('span', { text: label }))),
    };
  });

  const errorText = h('span');
  const error = h('p', { id: 'day-error', class: 'field-error', hidden: true }, icon('alert'), errorText);
  const input = h('input', {
    id: 'custom-date',
    type: 'date',
    class: 'control control--date',
    max: MAX_DATE,
    on: { input: () => choose({ customDate: input.value }) },
  });
  const custom = h(
    'div',
    { class: 'field', hidden: true },
    h('label', { class: 'label', for: 'custom-date', text: () => t('day.customLabel') }),
    input,
    error,
  );
  // Wybrany dzień czyta czytnik ekranu; na ekranie wystarczy zaznaczona opcja.
  const resolved = h('p', { id: 'day-resolved', class: 'visually-hidden' });

  function choose(patch) {
    updateForm(patch);
    update({ dayError: null });
  }

  const render = () => {
    const { form, today, dayError } = state;
    for (const radio of radios) radio.input.checked = radio.input.value === form.day;
    custom.hidden = form.day !== 'date';
    input.min = today;
    // Przeglądarka zeruje niepełną datę w trakcie pisania, więc pola nie nadpisujemy.
    if (document.activeElement !== input) input.value = form.customDate;

    const range = resolveDay(form, today);
    resolved.hidden = form.day === 'date' || Boolean(range.error);
    bind(resolved, 'text', range.error
      ? ''
      : () => formatDays(range, getLanguage(), { today, weekday: 'long' }));

    error.hidden = !dayError;
    bind(errorText, 'text', dayError ? () => t(`day.error.${dayError}`) : '');
    bind(input, 'aria-invalid', dayError ? 'true' : null);
    bind(input, 'aria-describedby', dayError ? error.id : null);
  };
  subscribe(['form', 'today', 'dayError'], render);
  // Fokus na polu z błędem pokazuje je i odczytuje komunikat z `aria-describedby`.
  subscribe(['dayError'], () => {
    if (!state.dayError) return;
    focusQuietly(input);
    input.scrollIntoView({ block: 'center' });
  });
  render();

  return h(
    'fieldset',
    { class: 'fieldset', 'aria-describedby': 'day-resolved' },
    h('legend', { class: 'legend', text: () => t('day.legend') }),
    h('div', { class: 'choices' }, radios.map(({ element }) => element)),
    resolved,
    custom,
  );
}
