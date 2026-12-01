import { findDistrict } from '../../flow.js';
import { formatPrice, getLanguage, t } from '../../i18n.js';
import { AGE_GROUPS, BUDGETS, EMPTY_PROFILE, INTERESTS } from '../../profile.js';
import { state, subscribe } from '../../state.js';
import { saveProfile } from '../../userData.js';
import { bind, button, h } from '../dom.js';
import { icon } from '../icons.js';
import { districtField } from '../startPicker.js';
import { createPageShell } from './pageShell.js';

const NEEDS = {
  slow: () => t('profile.slow'),
  stepFree: () => t('profile.stepFree'),
  indoorOnly: () => t('profile.indoor'),
};

function budgetText(budget) {
  if (budget === null) return t('profile.noBudget');
  return budget === 0 ? t('profile.freeOnly') : t('profile.upTo', { amount: formatPrice(budget, getLanguage()) });
}

/** @returns {{ element: HTMLElement }} */
export function createProfilePage() {
  const status = h('p', { class: 'page-status', role: 'status' });

  /** Każda zmiana zapisuje się od razu. Gdy się nie uda, pola wracają do zapisanych wartości. */
  function change(patch, savedText = () => t('profile.saved')) {
    const isSaved = saveProfile({ ...state.profile, ...patch });
    bind(status, 'text', isSaved ? savedText : () => t('profile.failed'));
    render();
  }

  const toggle = (label, onClick) => h(
    'button',
    { type: 'button', class: 'toggle', 'aria-pressed': 'false', on: { click: onClick } },
    icon('check'),
    h('span', { text: label }),
  );
  const group = (id, title, buttons) => h(
    'div',
    { class: 'fieldset', role: 'group', 'aria-labelledby': id },
    h('h3', { id, class: 'legend', text: title }),
    h('div', { class: 'choices' }, ...buttons),
  );

  const district = districtField({
    id: 'profile-district',
    onChange: (id) => change({ start: findDistrict(id) }),
  });
  const preferredName = h('input', {
    id: 'profile-name', class: 'control', maxlength: 60, autocomplete: 'nickname',
    on: { change: () => change({ preferredName: preferredName.value.trim() }) },
  });
  const ageGroup = h('select', {
    id: 'profile-age', class: 'control',
    on: { change: () => change({ ageGroup: ageGroup.value || null }) },
  },
  h('option', { value: '', text: () => t('profile.ageUnspecified') }),
  AGE_GROUPS.map((value) => h('option', { value, text: () => t(`profile.age.${value}`) })));
  const budget = h(
    'select',
    {
      id: 'profile-budget',
      class: 'control',
      on: { change: () => change({ budget: budget.value === '' ? null : Number(budget.value) }) },
    },
    [null, ...BUDGETS].map((value) => h('option', { value: value ?? '', text: () => budgetText(value) })),
  );
  const interests = new Map(INTERESTS.map((name) => [name, toggle(() => t(`category.${name}`), () => {
    const { interests: current } = state.profile;
    change({ interests: current.includes(name) ? current.filter((item) => item !== name) : [...current, name] });
  })]));
  const needs = new Map(Object.entries(NEEDS).map(([name, label]) => [
    name, toggle(label, () => change({ [name]: !state.profile[name] })),
  ]));
  const simpleMode = toggle(() => t(state.profile.simpleMode ? 'profile.simpleOn' : 'profile.simpleOff'), () => {
    change({ simpleMode: !state.profile.simpleMode });
  });
  const otherInterests = h('div', { class: 'chip-list' });

  function render() {
    const { profile } = state;
    district.setValue(profile.start?.id ?? '');
    if (preferredName.value !== (profile.preferredName ?? '')) preferredName.value = profile.preferredName ?? '';
    ageGroup.value = profile.ageGroup ?? '';
    budget.value = profile.budget === null ? '' : String(profile.budget);
    for (const [name, element] of interests) bind(element, 'aria-pressed', String(profile.interests.includes(name)));
    for (const [name, element] of needs) bind(element, 'aria-pressed', String(profile[name]));
    bind(simpleMode, 'aria-pressed', String(Boolean(profile.simpleMode)));
    bind(simpleMode.lastElementChild, 'text', () => t(profile.simpleMode ? 'profile.simpleOn' : 'profile.simpleOff'));
    otherInterests.replaceChildren(...(profile.otherInterests ?? []).map((value) => h('span', { class: 'chip', text: value })));
  }

  const { element } = createPageShell(
    { name: 'profile', title: () => t('profile.title'), text: () => t('profile.text') },
    h('div', { class: 'field' }, h('label', { class: 'label', for: 'profile-name', text: () => t('profile.preferredName') }), preferredName),
    h('div', { class: 'field' }, h('label', { class: 'label', for: 'profile-age', text: () => t('profile.age') }), ageGroup),
    district.field,
    h('div', { class: 'field' }, h('label', { class: 'label', for: 'profile-budget', text: () => t('profile.budget') }), budget),
    group('profile-interests', () => t('profile.interests'), interests.values()),
    h('div', { class: 'field' },
      h('h3', { class: 'legend', text: () => t('setup.otherInterests') }), otherInterests),
    group('profile-needs', () => t('profile.needs'), needs.values()),
    group('profile-simple', () => t('profile.simple'), [simpleMode]),
    h('div', { class: 'button-row' }, button({
      label: () => t('profile.clear'),
      icon: 'close',
      on: { click: () => change(EMPTY_PROFILE, () => t('profile.cleared')) },
    })),
    status,
  );
  subscribe(['profile', 'districts'], render);
  subscribe(['visits'], () => bind(status, 'text', ''));
  render();
  return { element };
}
