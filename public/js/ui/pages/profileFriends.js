/**
 * Sekcja „Znajomi” w „Mój profil”. To symulacja: dwie przykładowe osoby z trybu pokazowego
 * (wyraźnie oznaczone, do usunięcia jednym przyciskiem) i znajomi dodani przez użytkownika.
 * „Na co chce iść” pokazuje prawdziwe wydarzenia z naszego API dobrane według zainteresowań
 * znajomego, zawsze z linkiem do źródła. Wyjątek od zasady „tylko prawdziwe dane” opisuje
 * docs/decisions.md.
 */
import { getActivities } from '../../api.js';
import { t } from '../../i18n.js';
import { ageGroupForAge, INTERESTS } from '../../profile.js';
import { makeParams } from '../../query.js';
import { state, subscribe } from '../../state.js';
import { loadFriends, saveFriends } from '../../userData.js';
import { bind, button, externalLink, h } from '../dom.js';
import { chevron, choiceSummary, interestsLine, rowIcon } from './profilePage.js';

/** Ile wydarzeń pokazujemy przy znajomym. */
const MAX_PICKS = 3;

/** Przykładowi znajomi trybu pokazowego. Nie są prawdziwymi osobami i nie trafiają do zapisu. */
export const DEMO_FRIENDS = Object.freeze([
  Object.freeze({ id: 'demo-janina', name: 'Janina', age: 62, ageGroup: 'seniorzy', interests: ['muzyka', 'wystawa'], demo: true }),
  Object.freeze({ id: 'demo-maciek', name: 'Maciek', age: 29, ageGroup: 'dorośli', interests: ['sport_ruch', 'impreza'], demo: true }),
]);

/** Znajomi do pokazania: najpierw przykłady (jeśli włączone), potem dodani przez użytkownika. */
export function visibleFriends({ showDemo, friends }) {
  return [...(showDemo ? DEMO_FRIENDS : []), ...friends];
}

/** Opis wieku: przy przykładach liczba lat, przy dodanych tylko kategoria (liczby nie zapisujemy). */
function ageText(friend) {
  if (typeof friend.age === 'number') return t('friends.age', { count: friend.age });
  return friend.ageGroup ? t(`profile.age.${friend.ageGroup}`) : '';
}

/**
 * @param {{ onChange?: () => void }} [options] `onChange` po każdej zmianie listy (licznik w profilu)
 * @returns {{ element: HTMLElement, render: () => void, count: () => number }}
 */
export function createFriendsSection({ onChange } = {}) {
  let data = loadFriends();
  const status = h('p', { class: 'page-status', role: 'status' });
  const list = h('ul', { class: 'friends__list' });

  function store(next) {
    if (!saveFriends(next)) {
      bind(status, 'text', () => t('profile.failed'));
      return;
    }
    data = next;
    bind(status, 'text', () => t('profile.saved'));
    render();
    onChange?.();
  }

  /** Prawdziwe wydarzenia na dziś według zainteresowań znajomego. */
  async function check(friend, output, trigger) {
    bind(trigger, 'aria-busy', 'true');
    output.replaceChildren(h('p', { class: 'hint', role: 'status', text: () => t('friends.checking') }));
    try {
      const { items } = await getActivities(makeParams({ date: state.today, interests: friend.interests }));
      const picks = items.slice(0, MAX_PICKS);
      output.replaceChildren(...(picks.length === 0
        ? [h('p', { class: 'hint', role: 'status', text: () => t('friends.none') })]
        : [
          h('p', { class: 'hint', text: () => t('friends.picks') }),
          h('ul', { class: 'friends__picks' }, picks.map((item) => h('li', {},
            externalLink(item.source?.url, {}, h('span', { lang: 'pl', text: item.title }))
              ?? h('span', { lang: 'pl', text: item.title })))),
        ]));
    } catch {
      output.replaceChildren(h('p', { class: 'hint', role: 'alert', text: () => t('friends.error') }));
    } finally {
      bind(trigger, 'aria-busy', null);
    }
  }

  function friendItem(friend) {
    const output = h('div', { class: 'friends__output', 'aria-live': 'polite' });
    const trigger = button({ label: () => t('friends.check'), icon: 'calendar', on: { click: () => check(friend, output, trigger) } });
    const interests = friend.interests.map((name) => t(`category.${name}`));
    return h('li', { class: 'friends__item' },
      h('details', { class: 'choice-line', id: `friend-${friend.id}` },
        h('summary', { class: 'choice-line__summary' },
          rowIcon('profile'),
          h('span', { class: 'choice-line__text' },
            h('span', { class: 'friends__name', text: friend.name }),
            ' ',
            h('span', { class: 'choice-line__value', text: ageText(friend) }),
            friend.demo && h('span', { class: 'friends__badge', text: () => t('friends.demoBadge') })),
          chevron()),
        h('div', { class: 'choice-line__body stack' },
          h('p', { class: 'hint', text: () => t('friends.interests', { list: choiceSummary(interests) }) }),
          h('div', { class: 'button-row' }, trigger,
            !friend.demo && button({
              label: () => t('friends.remove', { name: friend.name }), icon: 'close',
              on: { click: () => store({ ...data, friends: data.friends.filter((item) => item.id !== friend.id) }) },
            })),
          output)));
  }

  // Formularz dodawania: imię (wymagane), wiek (zapisujemy tylko kategorię) i zainteresowania.
  let adding = false;
  let draftInterests = [];
  const nameInput = h('input', { id: 'friend-name', class: 'control', maxlength: 60, autocomplete: 'off' });
  const ageInput = h('input', { id: 'friend-age', class: 'control', type: 'number', min: 0, max: 120, step: 1, inputmode: 'numeric' });
  const interestsChoice = interestsLine({
    id: 'friend-interests',
    read: () => draftInterests,
    onChange: (chosen) => { draftInterests = chosen; interestsChoice.render(); },
  });
  const formStatus = h('p', { class: 'hint', role: 'status' });
  const form = h('form', { id: 'friend-form', class: 'stack friends__form', hidden: true, novalidate: true, on: { submit: (event) => {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (!name) {
      bind(formStatus, 'text', () => t('friends.nameRequired'));
      nameInput.focus();
      return;
    }
    const age = ageInput.value.trim();
    const ageGroup = age ? ageGroupForAge(Number(age)) : null;
    if (age && !ageGroup) {
      bind(formStatus, 'text', () => t('setup.ageRequired'));
      ageInput.focus();
      return;
    }
    const friend = { id: `f-${Date.now().toString(36)}`, name, ageGroup, interests: INTERESTS.filter((item) => draftInterests.includes(item)) };
    nameInput.value = '';
    ageInput.value = '';
    draftInterests = [];
    bind(formStatus, 'text', '');
    adding = false;
    store({ ...data, friends: [...data.friends, friend] });
  } } },
  h('div', { class: 'field' }, h('label', { class: 'label', for: 'friend-name', text: () => t('friends.name') }), nameInput),
  h('div', { class: 'field' }, h('label', { class: 'label', for: 'friend-age', text: () => t('friends.ageLabel') }), ageInput),
  interestsChoice.element,
  formStatus,
  h('div', { class: 'button-row' }, button({ label: () => t('friends.save'), icon: 'check', type: 'submit', variant: 'primary' })));

  const addButton = button({
    label: () => t('friends.add'), icon: 'plus', 'aria-controls': 'friend-form',
    on: { click: () => {
      adding = !adding;
      render();
      if (adding) nameInput.focus();
    } },
  });
  const demoNote = h('div', { class: 'friends__demo stack' },
    h('p', { class: 'hint', text: () => t('friends.demoNote') }),
    button({ label: () => t('friends.removeDemo'), icon: 'close', on: { click: () => store({ ...data, showDemo: false }) } }));
  const empty = h('p', { class: 'hint', text: () => t('friends.empty') });

  function render() {
    const friends = visibleFriends(data);
    list.replaceChildren(...friends.map(friendItem));
    empty.hidden = friends.length > 0;
    demoNote.hidden = !data.showDemo;
    form.hidden = !adding;
    bind(addButton, 'aria-expanded', String(adding));
    interestsChoice.render();
  }

  // Nagłówkiem ekranu jest tytuł strony („Znajomi”), więc sekcja nie ma własnego.
  const element = h('section', { class: 'stack friends' },
    demoNote, list, empty, addButton, form, status);
  // Po „Usuń profil i kalendarz” w Ustawieniach znajomi też znikają.
  subscribe(['profile'], () => {
    data = loadFriends();
    render();
  });
  render();
  return { element, render, count: () => visibleFriends(data).length };
}
