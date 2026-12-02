import { showSection } from '../flow.js';
import { t } from '../i18n.js';
import { SECTIONS, sectionOf } from '../sections.js';
import { state, subscribe } from '../state.js';
import { getTheme, onThemeChange, setTheme } from '../theme.js';
import { saveProfile } from '../userData.js';
import { bind, h } from './dom.js';
import { icon } from './icons.js';

const LABELS = {
  ai: () => t('menu.ai'),
  home: () => t('menu.home'),
  profile: () => t('menu.profile'),
  calendar: () => t('menu.calendar'),
  settings: () => t('menu.settings'),
};
/** Krótsze nazwy na najwęższe ekrany, gdzie pełne się nie mieszczą. CSS pokazuje jedną z nich. */
const SHORT_LABELS = {
  calendar: () => t('menu.calendarShort'),
  settings: () => t('menu.settingsShort'),
};

/**
 * Sekcje ukryte w trybie uproszczonym: zostaje to, co najważniejsze dla osoby, która rzadko
 * korzysta z internetu (AI, Mapa, Terminy, Opcje). Profil uzupełnia wywiad z Inspektorem Śledziem.
 */
const HIDDEN_IN_SIMPLE = new Set(['profile']);

/** Menu główne: lista przycisków, bo adres strony się nie zmienia. @returns {HTMLElement} */
export function createMenu() {
  const items = SECTIONS.map((section) => {
    const short = SHORT_LABELS[section];
    return {
      section,
      element: h(
        'button',
        { type: 'button', class: 'menu__item', on: { click: () => showSection(section) } },
        // Sekcja `home` to zakładka „Mapa”.
        icon(section === 'home' ? 'map' : section),
        h('span', { class: short ? 'menu__full' : null, text: LABELS[section] }),
        short && h('span', { class: 'menu__short', text: short }),
      ),
    };
  });
  subscribe(['visits'], () => {
    for (const { section, element } of items) {
      bind(element, 'aria-current', section === sectionOf(state.view) ? 'page' : null);
    }
  });
  const toggle = typeof document !== 'undefined' ? document.getElementById('menu-toggle') : null;
  const nav = typeof document !== 'undefined' ? document.getElementById('menu') : null;
  const page = typeof document !== 'undefined' ? document.querySelector('.page') : null;
  const brand = toggle?.closest?.('.brand') ?? null;
  if (toggle && nav && page) {
    let expanded = false;
    const sync = () => {
      toggle.setAttribute('aria-expanded', String(expanded));
      nav.classList.toggle('is-collapsed', !expanded);
      page.classList.toggle('is-menu-collapsed', !expanded);
      brand?.classList.toggle('is-menu-open', expanded);
    };
    sync();
    toggle.addEventListener('click', () => {
      expanded = !expanded;
      brand?.classList.remove('is-menu-hint');
      sync();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !expanded) return;
      expanded = false;
      sync();
      toggle.focus();
    });
  }
  const rows = items.map(({ section, element }) => ({ section, row: h('li', {}, element) }));
  const applySimple = () => {
    const isSimple = Boolean(state.profile.simpleMode);
    // Chowamy tylko pozycję w menu: kto właśnie jest w Profilu, nie zostaje z niego wyrzucony.
    for (const { section, row } of rows) row.hidden = isSimple && HIDDEN_IN_SIMPLE.has(section);
  };
  applySimple();
  subscribe(['profile'], applySimple);
  return h('ul', { class: 'menu__list', role: 'list' }, rows.map(({ row }) => row));
}

/**
 * Przełącznik motywu w menu: na telefonie sama ikona po lewej stronie paska (nazwę czyta czytnik),
 * na komputerze ikona z tekstem na dole bocznego panelu. Słońce w jasnym, księżyc w ciemnym.
 * @returns {HTMLElement}
 */
/**
 * Przełącznik trybu prostego (większy tekst, mocniejszy kontrast, najwyżej 3 propozycje, lista
 * zamiast mapy). Zapisuje się w profilu, więc działa też po ponownym otwarciu strony.
 * @returns {HTMLElement}
 */
export function createSimpleToggle() {
  const element = h(
    'button',
    {
      type: 'button',
      class: 'menu__item menu__theme menu__simple',
      title: () => t('simple.toggle'),
      on: { click: () => saveProfile({ ...state.profile, simpleMode: !state.profile.simpleMode }) },
    },
    icon('access'),
    h('span', { class: 'menu__theme-label', text: () => t('simple.toggle') }),
  );
  const render = () => bind(element, 'aria-pressed', String(Boolean(state.profile.simpleMode)));
  render();
  subscribe(['profile'], render);
  return element;
}

export function createThemeToggle() {
  const element = h(
    'button',
    {
      type: 'button',
      class: 'menu__item menu__theme',
      on: { click: () => setTheme(getTheme() === 'dark' ? 'light' : 'dark') },
    },
    h('span', { class: 'menu__theme-icons', 'aria-hidden': 'true' }, icon('sun'), icon('moon')),
    h('span', { class: 'menu__theme-label', text: () => t('theme.dark') }),
  );
  // Nowy motyw przychodzi w argumencie, bo przy przenikaniu atrybut na <html> zmienia się chwilę później.
  const render = (theme = getTheme()) => bind(element, 'aria-pressed', String(theme === 'dark'));
  render();
  onThemeChange(render);
  return element;
}
