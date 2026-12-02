import { continueWithStart, findDistrict, showQuestion } from '../flow.js';
import { t } from '../i18n.js';
import { state, subscribe } from '../state.js';
import { bind, button, h } from './dom.js';
import { icon } from './icons.js';
import { districtField, locationControl } from './startPicker.js';

/**
 * Krok „Skąd ruszasz?”, gdy pytanie nie ma punktu startu. Strzałki zmieniają wybór na
 * liście, więc sama zmiana nie przechodzi dalej: służy do tego przycisk „Dalej”.
 *
 * @returns {HTMLElement}
 */
export function createWhereView() {
  const error = h(
    'p',
    { id: 'where-error', class: 'field-error', hidden: true },
    icon('alert'),
    h('span', { text: () => t('where.error') }),
  );
  const { field, select, setValue } = districtField({ id: 'where-district', onChange: () => showError(false) });
  const { control, status } = locationControl({ onLocated: continueWithStart });

  function showError(isVisible) {
    error.hidden = !isVisible;
    bind(select, 'aria-invalid', isVisible ? 'true' : null);
    bind(select, 'aria-describedby', isVisible ? error.id : null);
  }

  // Każde nowe pytanie zaczyna ten krok bez wybranej dzielnicy.
  subscribe(['pending'], () => {
    if (!state.pending) return;
    setValue('');
    showError(false);
  });

  const submit = (event) => {
    event.preventDefault();
    const start = findDistrict(select.value);
    showError(!start);
    if (start) continueWithStart(start);
    else select.focus();
  };

  return h(
    'section',
    { class: 'view view--form', 'aria-labelledby': 'where-title' },
    h('h2', { id: 'where-title', class: 'title', tabindex: '-1', text: () => t('where.title') }),
    // Wyjaśnienie zostaje dla czytnika ekranu; na ekranie wystarczy pytanie.
    h('p', { class: 'visually-hidden', text: () => t('where.help') }),
    h(
      'form',
      { class: 'form', novalidate: true, on: { submit } },
      h(
        'div',
        { class: 'start-row' },
        field,
        button({ label: () => t('where.next'), variant: 'primary', type: 'submit' }),
      ),
      error,
      h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'button-row' },
          control,
          button({ label: () => t('where.skip'), icon: 'forward', on: { click: () => continueWithStart(null) } }),
        ),
        status,
      ),
      h(
        'div',
        { class: 'button-row' },
        button({ label: () => t('where.back'), icon: 'back', variant: 'plain', on: { click: showQuestion } }),
      ),
    ),
  );
}
