import { chooseDistrict, chooseStart, loadDistricts, locate } from '../flow.js';
import { isFarFromTricity } from '../geo.js';
import { t } from '../i18n.js';
import { state, subscribe } from '../state.js';
import { bind, button, h } from './dom.js';
import { icon } from './icons.js';

const collator = new Intl.Collator('pl');
/** Kolejny numer, bo przycisk lokalizacji jest na dwóch ekranach. */
let privacyCount = 0;

/** Nazwa punktu startu w języku interfejsu. @param {import('../query.js').Start} start */
export function startLabel(start) {
  return start.label ?? t('place.mine');
}

/**
 * Lista dzielnic z komunikatem, gdy nie uda się jej wczytać. Zachowuje wybór po wczytaniu
 * listy. Dzielnica zapisana w sesji jest widoczna także wtedy, gdy listy nie ma.
 *
 * @param {{ id: string, onChange?: (id: string) => void }} options
 * @returns {{ field: HTMLElement, select: HTMLSelectElement, setValue: (id: string) => void }}
 */
export function districtField({ id, onChange }) {
  let value = '';
  const select = /** @type {HTMLSelectElement} */ (h('select', {
    id,
    class: 'control',
    on: {
      change: () => {
        value = select.value;
        onChange?.(value);
      },
    },
  }));
  const error = h(
    'div',
    { class: 'message message--error', hidden: true },
    icon('alert'),
    h(
      'div',
      { class: 'message__body' },
      h('p', { text: () => t('place.loadError') }),
      button({
        label: () => t('error.retry'),
        icon: 'retry',
        on: {
          click: () => {
            select.focus();
            loadDistricts();
          },
        },
      }),
    ),
  );

  const setValue = (next) => {
    value = next;
    select.value = next;
  };
  const render = () => {
    const { status, items } = state.districts;
    const { start } = state.form;
    const saved = status !== 'ready' && start?.kind === 'district' ? [{ id: start.id, name: start.label }] : [];
    const sorted = [...items, ...saved].sort((a, b) => collator.compare(a.name, b.name));
    select.replaceChildren(
      h('option', { value: '', text: () => t(status === 'loading' ? 'place.loading' : 'place.choose') }),
      ...sorted.map((item) => h('option', { value: item.id, lang: 'pl', text: item.name })),
    );
    error.hidden = status !== 'error';
    setValue(sorted.some((item) => item.id === value) ? value : '');
  };
  subscribe(['districts'], render);
  render();

  const field = h(
    'div',
    { class: 'field' },
    h('label', { class: 'label', for: id, text: () => t('place.district') }),
    select,
    h('div', { class: 'live', 'aria-live': 'polite' }, error),
  );
  return { field, select, setValue };
}

/**
 * Przycisk lokalizacji z komunikatami i informacją, co się z nią dzieje.
 * @param {{ onLocated?: (start: import('../query.js').Start) => void }} [options]
 * @returns {{ control: HTMLElement, status: HTMLElement }}
 */
export function locationControl({ onLocated } = {}) {
  privacyCount += 1;
  const privacyId = `location-privacy-${privacyCount}`;
  const label = () => t(state.location.status === 'busy' ? 'place.locating' : 'place.locate');
  const control = button({
    label,
    icon: 'locate',
    on: {
      click: async () => {
        const start = await locate();
        if (start) onLocated?.(start);
      },
    },
  });
  const errorText = h('span');
  const error = h('p', { class: 'message message--error', hidden: true }, icon('alert'), errorText);
  const status = h(
    'div',
    { class: 'stack stack--tight' },
    h('div', { class: 'live', 'aria-live': 'polite' }, error),
    // Informację o prywatności czytnik odczytuje razem z przyciskiem; na ekranie jej nie ma.
    h('p', { id: privacyId, class: 'visually-hidden', text: () => t('place.privacy') }),
  );
  control.setAttribute('aria-describedby', privacyId);

  const render = () => {
    const { status: current, error: code } = state.location;
    const busy = current === 'busy' ? 'true' : null;
    bind(control, 'aria-disabled', busy);
    bind(control, 'aria-busy', busy);
    bind(control.lastElementChild, 'text', label);
    error.hidden = current !== 'error';
    bind(errorText, 'text', code ? () => t(`place.error.${code}`) : '');
  };
  subscribe(['location'], render);
  return { control, status };
}

/** Wybór punktu startu na ekranie startowym. Dzielnica i lokalizacja zastępują się nawzajem. */
export function startPicker() {
  const { field, setValue } = districtField({ id: 'start-district', onChange: chooseDistrict });
  const { control, status } = locationControl();
  const far = h('p', { class: 'hint', hidden: true, text: () => t('place.far') });
  const chosen = h(
    'div',
    { class: 'chosen', hidden: true },
    h(
      'p',
      { class: 'chosen__label' },
      icon('check'),
      h('span', { text: () => t('place.chosen', { place: t('place.mine') }) }),
    ),
    button({
      label: () => t('place.clear'),
      icon: 'close',
      on: {
        click: () => {
          chooseStart(null);
          control.focus();
        },
      },
    }),
  );

  const render = () => {
    const { start } = state.form;
    const isLocation = start?.kind === 'location';
    setValue(start?.kind === 'district' ? start.id : '');
    chosen.hidden = !isLocation;
    far.hidden = !isLocation || !isFarFromTricity(start, state.districts.items);
  };
  subscribe(['form', 'districts'], render);
  render();

  return h(
    'fieldset',
    { class: 'fieldset' },
    h('legend', { class: 'legend', text: () => t('place.legend') }),
    h('div', { class: 'start-row' }, field, control),
    // Region istnieje od początku, żeby czytnik ogłosił wybraną lokalizację.
    h('div', { class: 'stack stack--tight live', 'aria-live': 'polite' }, chosen, far),
    status,
  );
}
