import { modifyPlan, buildPlan } from '../actions.js';
import { hasPoint, priceText } from '../facts.js';
import { formatDays, formatTime, parseInstant } from '../dates.js';
import { formatPrice, getLanguage, t } from '../i18n.js';
import { state, subscribe, update } from '../state.js';
import { externalLink, h, button } from './dom.js';
import { planNotice } from './planHelpers.js';
import { showSection } from '../flow.js';

const COMMANDS = [
  ['closer', 'plan.action.closer', 'plan.command.closer'],
  ['noEvening', 'plan.action.noEvening', 'plan.command.noEvening'],
  ['cheaper', 'plan.action.cheaper', 'plan.command.cheaper'],
  ['indoors', 'plan.action.indoors', 'plan.command.indoor'],
];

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

function hourText(hour) {
  const time = typeof hour?.time === 'string' ? hour.time : t('fact.noData');
  const temperature = Number.isFinite(hour?.temp) ? t('plan.temperature', { value: hour.temp }) : t('fact.noData');
  const probability = Number.isFinite(hour?.precipProb) ? t('plan.probability', { value: hour.precipProb }) : t('fact.noData');
  return t('plan.forecastHour', { time, temperature, probability });
}

/** @param {{ navigate?: boolean }} [options] */
export function createPlanView({ navigate = true } = {}) {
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
  const undo = button({ label: () => t('plan.undo'), on: { click: () => {
    if (!previous) return;
    update({ plan: { status: 'ready', data: previous, error: null }, planBVisible: false });
    previous = null;
    liveMessage = { key: 'plan.undone', params: {} };
    render();
    // „Cofnij” właśnie zniknęło.
    controls.querySelector('button')?.focus();
  } } });
  const controls = h('div', { class: 'plan__controls' },
    ...COMMANDS.map(([, key, commandKey]) => button({
      label: () => t(key),
      on: { click: () => change(t(commandKey)) },
    })),
    button({ label: () => t('plan.print'), on: { click: () => window.print() } }),
  );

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

  function renderWeather(forecast, hasBackup) {
    if (!forecast || forecast.rainRisk === null || !Array.isArray(forecast.hours) || forecast.hours.length === 0) {
      return h('p', { class: 'plan__weather-empty hint', text: () => t('plan.weatherUnknown') });
    }
    const rainFrom = typeof forecast.rainFrom === 'string' ? forecast.rainFrom : t('fact.noData');
    const banner = forecast.rainRisk === true
      ? h('aside', { class: 'plan__weather', role: 'status' },
        h('p', { text: () => t(hasBackup ? 'plan.rain' : 'plan.rainNoBackup', { time: rainFrom }) }),
        hasBackup && button({ label: () => t(state.planBVisible ? 'plan.mainPlan' : 'plan.toggleB'), on: {
          click: () => update({ planBVisible: !state.planBVisible }),
        } }),
        hasBackup && state.planBVisible && h('p', { text: () => t('plan.planB') }))
      : h('p', { class: 'plan__forecast-summary', text: () => t('plan.weatherSummary', { count: forecast.hours.length }) });
    return h('section', { class: 'plan__forecast', 'aria-label': () => t('plan.forecastLabel') },
      banner,
      h('ol', { class: 'plan__hours' }, forecast.hours.map((hour) => h('li', { text: () => hourText(hour) }))),
    );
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
    const { plan } = state;
    const isReady = plan.status === 'ready' && Boolean(plan.data);
    controls.hidden = !isReady;
    undo.hidden = previous === null;
    for (const control of controls.querySelectorAll('button')) control.disabled = plan.status === 'loading';
    undo.disabled = plan.status === 'loading';

    if (!state.search || state.results.status !== 'ready' || state.results.items.length === 0) {
      content.replaceChildren(
        h('p', { text: () => t('plan.needsSearch') }),
        button({ label: () => t('page.back'), icon: 'back', on: { click: () => showSection('home') } }),
      );
      return;
    }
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
        button({ label: () => t('plan.retry'), on: { click: () => (retryAction
          ? change(retryAction.command, retryAction.itemId)
          : buildPlan({ navigate }).catch(() => {})) } }),
      );
      return;
    }

    const data = plan.data;
    if (!data) { content.replaceChildren(h('p', { text: () => t('plan.empty') })); return; }
    const hasBackup = Array.isArray(data.planB?.items);
    const activePlan = state.planBVisible && hasBackup ? data.planB : data;
    const nodes = [
      h('h2', { id: 'plan-heading', class: 'plan__heading', text: () => t('plan.title') }),
      h('p', { class: 'plan__date', text: () => `${t('plan.date')}: ${formattedDate(data.params?.date)}` }),
      // Suma pustego planu wyglądałaby jak darmowy plan.
      activePlan.items.length > 0 && h('p', { class: 'plan__total', text: () => t('plan.totalWithUnknown', {
        amount: formatPrice(activePlan.totalKnownCost, getLanguage()), count: activePlan.unknownCostCount,
      }) }),
      renderWeather(data.weather, hasBackup),
    ].filter(Boolean);

    const warnings = state.planBVisible && hasBackup
      ? [...(data.warnings ?? []), ...(activePlan.warnings ?? [])]
      : (activePlan.warnings ?? []);
    if (warnings.length) nodes.push(h('ul', { class: 'plan__notices', 'aria-label': () => t('plan.warnings') },
      warnings.map((notice) => h('li', { text: () => noticeText(notice, 'warning') }))));
    if (data.changes?.length) nodes.push(h('ul', { class: 'plan__notices', 'aria-label': () => t('plan.changes') },
      data.changes.map((notice) => h('li', { text: () => noticeText(notice, 'change') }))));

    if (activePlan.items.length === 0) {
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
        const range = () => {
          const start = formattedTime(item.start);
          const end = item.end ? formattedTime(item.end) : null;
          return end ? `${start}–${end}${item.endEstimated ? ` (${t('plan.estimated')})` : ''}` : start;
        };
        const replaceButton = button({ label: () => t('plan.replace'), on: { click: () => change(t('plan.command.swap'), item.id) } });
        timeline.append(h('li', { class: 'plan__stop', 'data-plan-id': item.id },
          h('span', { class: 'plan__number', 'aria-hidden': 'true', text: String(stopNumber) }),
          h('p', { class: 'plan__stop-label visually-hidden', text: () => t('plan.stopNumber', { number: stopNumber }) }),
          h('time', { class: 'tabular', datetime: item.start ?? null, text: range }),
          item.flexible && h('p', { class: 'hint', text: () => t('plan.flexibleTime') }),
          h('h3', { lang: activity.title ? 'pl' : null, text: title }),
          h('p', { class: 'plan__location', text: location }),
          h('p', { class: 'plan__price', text: () => priceText(activity.price ?? {}, getLanguage()) }),
          source,
          replaceButton,
        ));
      } else {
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
          h('time', { class: 'tabular', datetime: item.start ?? null, text: () => item.start ? formattedTime(item.start) : '' }),
          h('span', { text: segmentText }),
          route,
        ));
      }
    }
    if (activePlan.items.length > 0) nodes.push(timeline);
    content.replaceChildren(...nodes);
  }

  subscribe(['plan', 'weather', 'planBVisible', 'resultsView', 'results', 'search', 'today'], render);
  render();
  const element = h('section', { class: 'plan', 'aria-label': () => t('plan.title') }, controls, undo, live, content);
  return { element, refresh: render };
}
