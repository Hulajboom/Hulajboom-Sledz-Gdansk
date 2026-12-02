import { modifyPlan, buildPlan } from '../actions.js';
import { hasPoint, priceText } from '../facts.js';
import { formatDays, formatTime, parseInstant } from '../dates.js';
import { formatPrice, getLanguage, t } from '../i18n.js';
import { state, subscribe, update } from '../state.js';
import { externalLink, h, button } from './dom.js';
import { planNotice } from './planHelpers.js';

const COMMANDS = [
  ['closer', 'plan.action.closer', 'plan.command.closer'],
  ['noEvening', 'plan.action.noEvening', 'plan.command.noEvening'],
  ['cheaper', 'plan.action.cheaper', 'plan.command.cheaper'],
  ['indoors', 'plan.action.indoors', 'plan.command.indoor'],
];

/** Próg „silnego mrozu” jak w ostrzeżeniach IMGW (1. stopień: od −15 °C). */
const FROST_LIMIT_C = -15;

const FIELD_KEYS = {
  date: 'plan.field.date', dateTo: 'plan.field.dateTo', from: 'plan.field.from', to: 'plan.field.to',
  budget: 'plan.field.budget', interests: 'plan.field.interests', maxKm: 'plan.field.maxKm',
  indoorOnly: 'plan.field.indoor', start: 'plan.field.start', speedKmh: 'plan.field.speed',
  maxWalkMin: 'plan.field.walk', stepFree: 'plan.field.access',
};
const COMMAND_KEYS = {
  closer: 'plan.command.closer', noEvening: 'plan.command.noEvening', cheaper: 'plan.command.cheaper',
  indoor: 'plan.command.indoor', longer: 'plan.command.longer', shorter: 'plan.command.shorter', swap: 'plan.command.swap',
};
const SUGGESTION_KEYS = {
  INCREASE_MAX_KM: 'plan.suggestion.INCREASE_MAX_KM', REMOVE_BUDGET: 'plan.suggestion.REMOVE_BUDGET',
  ALLOW_OUTDOOR: 'plan.suggestion.ALLOW_OUTDOOR', LONGER_WINDOW: 'plan.suggestion.LONGER_WINDOW',
  OTHER_DAY: 'plan.suggestion.OTHER_DAY', RESTORE_EXCLUDED: 'plan.suggestion.RESTORE_EXCLUDED',
};

function safeTitle(value) {
  return typeof value === 'string' && value.trim() ? value : t('fact.noData');
}

function formattedDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return t('fact.noData');
  return formatDays({ date: value, dateTo: null }, getLanguage(), { today: state.today, weekday: 'long' });
}

function formattedTime(value) {
  const instant = parseInstant(value);
  if (instant !== null) return formatTime(instant, getLanguage());
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : t('fact.noData');
}

function formattedParam(field, value) {
  if (value === null || value === undefined) {
    if (field === 'dateTo') return t('plan.value.singleDay');
    return ['budget', 'maxKm', 'maxWalkMin'].includes(field) ? t('plan.value.noLimit') : t('fact.noData');
  }
  if (field === 'date' || field === 'dateTo') return formattedDate(value);
  if (field === 'from' || field === 'to') return formattedTime(value);
  if (field === 'budget' && Number.isFinite(value)) return formatPrice(value, getLanguage());
  if (field === 'maxKm' && Number.isFinite(value)) return t('plan.value.distance', { value });
  if (field === 'maxWalkMin' && Number.isFinite(value)) return t('plan.value.minutes', { value });
  if (field === 'speedKmh' && Number.isFinite(value)) return t('plan.value.speed', { value });
  if (field === 'interests' && Array.isArray(value)) {
    return value.length ? value.map((interest) => t(`category.${interest}`)).join(', ') : t('plan.value.none');
  }
  if (['indoorOnly', 'stepFree'].includes(field) && typeof value === 'boolean') {
    return t(value ? 'plan.value.yes' : 'plan.value.no');
  }
  return t('fact.noData');
}

/** Najniższa znana temperatura w oknie planu albo `null`. */
function coldestTemp(forecast) {
  const temps = (Array.isArray(forecast?.hours) ? forecast.hours : [])
    .map(({ temp } = {}) => temp)
    .filter(Number.isFinite);
  return temps.length ? Math.min(...temps) : null;
}

function formatTemp(value) {
  return new Intl.NumberFormat(getLanguage(), { style: 'unit', unit: 'celsius', maximumFractionDigits: 0 }).format(value);
}

function noticeText(notice, kind) {
  const { key, params } = planNotice(notice, kind);
  const translated = { ...params };
  if (Array.isArray(params.interests)) {
    translated.interests = params.interests.map((interest) => t(`category.${interest}`)).join(', ');
  }
  if (Array.isArray(params.suggestions)) {
    translated.suggestions = params.suggestions.map((suggestion) => t(SUGGESTION_KEYS[suggestion] ?? 'plan.warning.generic')).join(', ');
  }
  if (Array.isArray(params.commands)) {
    translated.commands = params.commands.map((command) => t(COMMAND_KEYS[command] ?? 'plan.change.unknown')).join(', ');
  }
  if ('date' in params) translated.date = formattedDate(params.date);
  if ('title' in params) translated.title = safeTitle(params.title);
  if ('removed' in params) translated.removed = safeTitle(params.removed);
  if ('added' in params) translated.added = safeTitle(params.added);
  if (notice?.code === 'ITEM_TIME_CHANGED') {
    translated.before = formattedTime(params.before);
    translated.after = formattedTime(params.after);
  }
  if ('from' in params) translated.from = formattedTime(params.from);
  if ('field' in params) {
    translated.field = t(FIELD_KEYS[params.field] ?? 'plan.field.generic');
    if ('before' in params) translated.before = formattedParam(params.field, params.before);
    if ('after' in params) translated.after = formattedParam(params.field, params.after);
    if ('value' in params) translated.value = formattedParam(params.field, params.value);
  }
  if ('cost' in params) translated.cost = params.cost === null ? t('fact.noData') : formatPrice(params.cost, getLanguage());
  if (kind === 'warning' && notice?.code === 'NO_START') {
      translated.messageKey = params.maxKmIgnored ? 'plan.warning.noStartDistance' : 'plan.warning.noStart';
  }
  return t(translated.messageKey ?? key, translated);
}

const NOT_PLACED_KEYS = {
  unknown: 'calendar.notPlaced.unknown', noLocation: 'calendar.notPlaced.noLocation',
  unavailable: 'calendar.notPlaced.unavailable', conflict: 'calendar.notPlaced.conflict',
};

/** Przycisk „Usuń” dla zapisanego wydarzenia; `describedBy` to id elementu z jego tytułem. */
function removeButton(id, describedBy, onRemove) {
  return onRemove && button({
    label: () => t('calendar.remove'), icon: 'close',
    class: 'button button--secondary button--small plan__remove',
    'aria-describedby': describedBy, on: { click: () => onRemove(id) },
  });
}

/**
 * Zapisane wydarzenia, których nie ma w planie, z powodem. Tytuł bierzemy z kalendarza.
 * @param {{ id: string, reason: string }[]} notPlaced
 * @param {((id: string) => void) | null} onRemove
 */
function renderNotPlaced(notPlaced, onRemove) {
  if (!Array.isArray(notPlaced) || notPlaced.length === 0) return null;
  return h('div', { class: 'plan__not-placed' },
    h('p', { class: 'plan__not-placed-title', text: () => t('calendar.notPlaced.title') }),
    h('ul', { role: 'list' }, ...notPlaced.map(({ id, reason }) => {
      const title = state.calendar.find((event) => event.id === id)?.title;
      const titleId = `not-placed-${id}`;
      return h('li', { class: 'plan__not-placed-item' },
        h('p', {},
          h('span', { id: titleId, class: 'plan__not-placed-name', lang: title ? 'pl' : null, text: safeTitle(title) }),
          h('span', { text: () => ` — ${t(NOT_PLACED_KEYS[reason] ?? 'calendar.notPlaced.unavailable')}` })),
        removeButton(id, titleId, onRemove));
    })));
}

/**
 * @param {{ navigate?: boolean, saved?: boolean, retry?: (() => void) | null,
 *   onRemove?: ((id: string) => void) | null }} [options]
 *   `saved`: pokazuje plan z zapisanych wydarzeń (`state.savedPlan`) bez poleceń zmiany i zamiany;
 *   `retry` ponawia go po błędzie, a `onRemove` usuwa wydarzenie z kalendarza (przycisk „Usuń”)
 */
export function createPlanView({ navigate = true, saved = false, retry = null, onRemove = null } = {}) {
  let previous = null;
  let previousSearchId = state.search?.id ?? null;
  let changeVersion = 0;
  let retryAction = null;
  let liveMessage = null;
  const live = h('p', {
    class: 'plan__live',
    'aria-live': 'polite',
    text: () => liveMessage ? t(liveMessage.key, liveMessage.params) : '',
  });
  const content = h('div', { class: 'plan__content' });
  const undo = button({ label: () => t('plan.undo'), variant: 'plain', on: { click: () => {
    if (!previous) return;
    update({ plan: { status: 'ready', data: previous, error: null }, planBVisible: false });
    previous = null;
    liveMessage = { key: 'plan.undone', params: {} };
    render();
    // „Cofnij” właśnie zniknęło.
    adjustToggle.focus();
  } } });
  // Polecenia zmiany są schowane pod jednym przyciskiem, żeby nie zasłaniały samego planu.
  const adjustToggle = h('summary', { class: 'button button--secondary button--small plan__adjust-toggle' },
    h('span', { text: () => t('plan.adjust') }));
  const controls = h('div', { class: 'plan__controls' },
    ...COMMANDS.map(([, key, commandKey]) => button({
      label: () => t(key),
      class: 'button button--secondary button--small',
      on: { click: () => change(t(commandKey)) },
    })),
  );
  const adjust = h('details', { class: 'plan__adjust' }, adjustToggle, controls);
  const status = h('div', { class: 'plan__status' }, live, undo);

  async function change(command, itemId = null) {
    if (state.plan.status === 'loading' || !state.plan.data) return;
    const before = state.plan.data;
    const version = ++changeVersion;
    const hadFocus = element.contains(document.activeElement);
    retryAction = { command, itemId };
    try {
      const result = await modifyPlan({ command, itemId, navigate });
      if (version !== changeVersion || result === null) return;
      previous = before;
      retryAction = null;
      const messages = result.changes ?? [];
      liveMessage = messages.length
        ? { key: 'plan.liveChange', params: { message: noticeText(messages[0], 'change') } }
        : { key: 'plan.changed', params: {} };
    } catch {
      if (version === changeVersion) liveMessage = { key: 'plan.error', params: {} };
    }
    render();
    // Kliknięty przycisk był wyłączony albo zniknął. Fokus oddajemy tylko, gdy nikt go nie przeniósł.
    if (hadFocus && document.activeElement === document.body) {
      const next = state.plan.status === 'error' ? content.querySelector('button') : undo;
      next?.focus();
    }
  }

  /** Jedyne ostrzeżenia w planie: deszcz i silny mróz, oba z prognozy dla okna planu. */
  function renderWeather(forecast, hasBackup) {
    const isRain = forecast?.rainRisk === true && typeof forecast.rainFrom === 'string';
    const coldest = coldestTemp(forecast);
    const isFrost = coldest !== null && coldest <= FROST_LIMIT_C;
    if (!isRain && !isFrost) return null;
    return h('aside', { class: 'plan__weather', role: 'status' },
      isRain && h('p', { text: () => t(hasBackup ? 'plan.rain' : 'plan.rainNoBackup', { time: forecast.rainFrom }) }),
      isFrost && h('p', { text: () => t('plan.frost', { temp: formatTemp(coldest) }) }),
      hasBackup && button({ label: () => t(state.planBVisible ? 'plan.mainPlan' : 'plan.toggleB'), on: {
        click: () => update({ planBVisible: !state.planBVisible }),
      } }),
      hasBackup && state.planBVisible && h('p', { text: () => t('plan.planB') }));
  }

  function render() {
    if (previousSearchId !== (state.search?.id ?? null)) {
      previousSearchId = state.search?.id ?? null;
      previous = null;
      liveMessage = null;
      retryAction = null;
      if (state.planBVisible) update({ planBVisible: false });
    }
    // Funkcja w `text` odświeża się tylko przy zmianie języka, a komunikat zmienia się też po każdej akcji.
    const liveText = liveMessage ? t(liveMessage.key, liveMessage.params) : '';
    if (live.textContent !== liveText) live.textContent = liveText;
    const plan = saved ? state.savedPlan : state.plan;
    const isReady = plan.status === 'ready' && Boolean(plan.data);
    adjust.hidden = !isReady || saved;
    undo.hidden = previous === null;
    status.hidden = !liveText && previous === null;
    for (const control of controls.querySelectorAll('button')) control.disabled = plan.status === 'loading';
    undo.disabled = plan.status === 'loading';

    if (!saved && (!state.search || state.results.status !== 'ready' || state.results.items.length === 0)) {
      content.replaceChildren(h('p', { text: () => t('plan.needsSearch') }));
      return;
    }
    if (plan.status === 'idle' && saved) { content.replaceChildren(); return; }
    if (plan.status === 'idle') {
      content.replaceChildren(
        h('p', { text: () => t('plan.empty') }),
        button({ label: () => t('plan.build'), on: { click: () => buildPlan({ navigate }).catch(() => {}) } }),
      );
      return;
    }
    if (plan.status === 'loading') { content.replaceChildren(h('p', { role: 'status', text: () => t('plan.loading') })); return; }
    if (plan.status === 'error') {
      content.replaceChildren(
        h('p', { role: 'alert', text: () => t('plan.error') }),
        button({ label: () => t('plan.retry'), on: { click: () => (saved ? retry?.() : retryAction
          ? change(retryAction.command, retryAction.itemId)
          : buildPlan({ navigate }).catch(() => {})) } }),
      );
      return;
    }

    const data = plan.data;
    if (!data) { content.replaceChildren(h('p', { text: () => t('plan.empty') })); return; }
    const hasBackup = Array.isArray(data.planB?.items);
    const activePlan = state.planBVisible && hasBackup ? data.planB : data;
    const total = () => (activePlan.unknownCostCount > 0
      ? t('plan.totalWithUnknown', {
        amount: formatPrice(activePlan.totalKnownCost, getLanguage()), count: activePlan.unknownCostCount,
      })
      : t('plan.total', { amount: formatPrice(activePlan.totalKnownCost, getLanguage()) }));
    const nodes = [
      h('header', { class: 'plan__header' },
        h('h2', { id: 'plan-heading', class: 'plan__heading' },
          h('span', { class: 'visually-hidden', text: () => `${t('plan.date')}: ` }),
          h('span', { class: 'plan__date-text', text: () => formattedDate(data.params?.date) })),
        // Suma pustego planu wyglądałaby jak darmowy plan.
        activePlan.items.length > 0 && h('p', { class: 'plan__total tabular', text: total }),
        activePlan.items.length > 0 && button({
          label: () => t('plan.print'), variant: 'plain', class: 'button button--plain plan__print',
          on: { click: () => window.print() },
        })),
      renderWeather(data.weather, hasBackup),
      // Wyjątek od minimalistycznego planu: w planie z kalendarza mówimy, że zabrakło czasu na posiłek.
      saved && data.warnings?.some(({ code }) => code === 'NO_MEAL_TIME')
        && h('p', { class: 'hint plan__note', role: 'note', text: () => t('plan.warning.noMeal') }),
    ].filter(Boolean);

    if (activePlan.items.length === 0 && saved) {
      nodes.push(h('p', { class: 'plan__empty', role: 'status', text: () => t('calendar.planNothingFits') }));
    } else if (activePlan.items.length === 0) {
      const hasVisibleResults = state.results.items.length > 0;
      const hasAnyCoordinates = state.results.items.some(hasPoint);
      nodes.push(h('p', { class: 'plan__empty', role: 'status', text: () => t('plan.emptyHint') }));
      if (hasVisibleResults && !hasAnyCoordinates) {
        nodes.push(h('p', { class: 'plan__no-coordinates', text: () => t('plan.noCoordinates') }));
      }
    }

    const timeline = h('ol', { class: 'plan__timeline' });
    let stopNumber = 0;
    for (const item of activePlan.items) {
      if (item.type === 'activity') {
        stopNumber += 1;
        const activity = item.activity ?? {};
        const title = safeTitle(activity.title);
        const location = activity.venueName ?? activity.address ?? t('fact.noData');
        const source = activity.source?.url
          ? externalLink(activity.source.url, { class: 'link plan__source' }, h('span', { text: () => t('plan.source') }))
          : null;
        const titleId = `plan-title-${item.id}`;
        const replaceButton = saved
          ? removeButton(item.id, titleId, onRemove)
          : button({
            label: () => t('plan.replace'), variant: 'plain', class: 'button button--plain plan__replace',
            on: { click: () => change(t('plan.command.swap'), item.id) },
          });
        timeline.append(h('li', { class: 'plan__stop', 'data-plan-id': item.id },
          h('p', { class: 'plan__time tabular' },
            h('time', { class: 'plan__time-start', datetime: item.start ?? null, text: () => formattedTime(item.start) }),
            // „do 11:30” zamiast „–11:30”: myślnik wyglądał jak minus.
            item.end && h('span', { class: 'plan__time-end' },
              h('span', { text: () => `${t('plan.until')} ` }),
              h('time', { datetime: item.end, text: () => formattedTime(item.end) })),
            item.end && item.endEstimated && h('span', { class: 'plan__time-note', text: () => t('plan.estimated') })),
          h('span', { class: 'plan__number', 'aria-hidden': 'true', text: String(stopNumber) }),
          h('div', { class: 'plan__body' },
            h('p', { class: 'plan__stop-label visually-hidden', text: () => t('plan.stopNumber', { number: stopNumber }) }),
            h('h3', { id: titleId, class: 'plan__title', lang: activity.title ? 'pl' : null, text: title }),
            h('p', { class: 'plan__meta' },
              h('span', { class: 'plan__location', lang: activity.venueName || activity.address ? 'pl' : null, text: location }),
              h('span', { class: 'plan__price tabular', text: () => priceText(activity.price ?? {}, getLanguage()) })),
            item.flexible && h('p', { class: 'plan__hint', text: () => t('plan.flexibleTime') }),
            h('div', { class: 'plan__actions' }, source, replaceButton)),
        ));
      } else {
        // Krótkie bufory między punktami to tylko luz w planie; widać go po godzinach.
        if (item.type === 'break' && item.kind !== 'meal') continue;
        const isTravel = item.type === 'travel';
        const mode = isTravel ? item.mode : null;
        const segmentKey = isTravel
          ? (mode === 'walk' ? 'plan.walk' : 'plan.transit')
          : item.kind === 'meal' ? 'plan.mealBreak' : 'plan.break';
        const segmentText = () => isTravel
          ? t('plan.segment', { mode: t(segmentKey), minutes: item.minutes })
          : t(segmentKey);
        const route = isTravel && item.transitUrl
          ? externalLink(item.transitUrl, { class: 'link plan__route' }, h('span', { text: () => t('plan.route') }))
          : null;
        const segmentClass = isTravel
          ? `plan__segment--travel plan__segment--${mode}`
          : `plan__segment--break plan__segment--${item.kind ?? 'buffer'}`;
        timeline.append(h('li', { class: `plan__segment ${segmentClass}` },
          h('p', { class: 'plan__time tabular' },
            h('time', { datetime: item.start ?? null, text: () => item.start ? formattedTime(item.start) : '' })),
          h('span', { class: 'plan__marker', 'aria-hidden': 'true' }),
          h('p', { class: 'plan__body' }, h('span', { text: segmentText }), route),
        ));
      }
    }
    if (activePlan.items.length > 0) nodes.push(timeline);
    const notPlaced = saved && renderNotPlaced(data.notPlaced, onRemove);
    if (notPlaced) nodes.push(notPlaced);
    content.replaceChildren(...nodes);
  }

  subscribe(saved
    ? ['savedPlan', 'calendar', 'planBVisible', 'today']
    : ['plan', 'weather', 'planBVisible', 'resultsView', 'results', 'search', 'today'], render);
  render();
  const element = h('section', { class: 'plan', 'aria-label': () => t('plan.title') }, content, status, adjust);
  return { element, refresh: render };
}
