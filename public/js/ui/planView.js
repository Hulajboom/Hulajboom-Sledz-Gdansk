import { buildPlan, modifyPlan, weather } from '../actions.js';
import { getLanguage, formatPrice, t } from '../i18n.js';
import { state, subscribe, update } from '../state.js';
import { externalLink, h, button } from './dom.js';

const COMMANDS = [
  ['closer', 'plan.action.closer', [98, 108, 105, 380, 101, 106]],
  ['noEvening', 'plan.action.noEvening', ['bez wieczoru']],
  ['cheaper', 'plan.action.cheaper', ['taniej']],
  ['indoors', 'plan.action.indoors', ['tylko pod dachem']],
];
const WARNING_KEYS = {
  NO_START: 'plan.warning.noStart', DAY_CHOSEN: 'plan.warning.dayChosen',
  NO_INTEREST_MATCH: 'plan.warning.interests', OTHER_INTERESTS_ADDED: 'plan.warning.otherInterests',
  UNKNOWN_PRICE: 'plan.warning.price', STEP_FREE_UNCONFIRMED: 'plan.warning.access',
  WEATHER_UNKNOWN: 'plan.warning.weather', ALREADY_INDOOR: 'plan.warning.indoor',
  NO_INDOOR_ALTERNATIVE: 'plan.warning.noIndoor', OUTDOOR_TRAVEL: 'plan.warning.outdoorTravel',
  EMPTY_PLAN: 'plan.warning.empty',
};
const CHANGE_KEYS = {
  UNKNOWN_COMMAND: 'plan.change.unknown', NEGATED: 'plan.change.negated', CONFLICT: 'plan.change.conflict',
  COMMAND_SKIPPED: 'plan.change.skipped', PARAM_CHANGED: 'plan.change.parameter', ALREADY_SET: 'plan.change.alreadySet',
  LIMIT_REACHED: 'plan.change.limit', NEEDS_START: 'plan.change.needsStart', WINDOW_IN_EVENING: 'plan.change.evening',
  ALREADY_FREE: 'plan.change.alreadyFree', CANNOT_BE_CHEAPER: 'plan.change.cannotCheaper', ITEM_REQUIRED: 'plan.change.itemRequired',
  ITEM_NOT_FOUND: 'plan.change.notFound', ITEM_UNAVAILABLE: 'plan.change.unavailable', ITEM_REPLACED: 'plan.change.replaced',
  NO_REPLACEMENT: 'plan.change.noReplacement', ITEM_REMOVED: 'plan.change.removed', ITEM_ADDED: 'plan.change.added',
  ITEM_TIME_CHANGED: 'plan.change.time', PLAN_UNCHANGED: 'plan.change.unchanged',
};

export function createPlanView() {
  let previous = null;
  const live = h('p', { class: 'plan__live', 'aria-live': 'polite' });
  const content = h('div', { class: 'plan__content' });
  const controls = h('div', { class: 'plan__controls' },
    ...COMMANDS.map(([, key, words]) => button({ label: () => t(key), on: { click: () => change(Array.isArray(words) && typeof words[0] === 'number' ? String.fromCodePoint(...words) : words.join('')) } })),
    button({ label: () => t('plan.print'), on: { click: () => window.print() } }),
  );
  const undo = button({ label: () => t('plan.undo'), on: { click: () => {
    if (!previous) return;
    update({ plan: { status: 'ready', data: previous, error: null } });
    previous = null; live.textContent = t('plan.undone'); render();
  } } });
  async function change(command, itemId = null) {
    previous = state.plan.data;
    try { await modifyPlan({ command, itemId }); live.textContent = t('plan.changed'); }
    catch { live.textContent = t('plan.error'); }
    render();
  }
  function render() {
    undo.hidden = previous === null;
    const { plan, weather: forecast } = state;
    if (!state.search || state.results.status !== 'ready') { content.replaceChildren(); return; }
    if (plan.status === 'idle') {
      content.replaceChildren(h('p', { text: () => t('plan.empty') }), button({ label: () => t('plan.build'), on: { click: async () => {
        try { const result = await buildPlan(); if (result?.weather) update({ weather: { status: 'ready', data: result.weather, error: null } });
          if (result?.params?.date) await weather({ params: result.params }).catch(() => {});
        } catch { /* render shows the retry state */ }
      } } })); return;
    }
    if (plan.status === 'loading') { content.replaceChildren(h('p', { text: () => t('plan.loading') })); return; }
    if (plan.status === 'error') { content.replaceChildren(h('p', { role: 'alert', text: () => t('plan.error') }), button({ label: () => t('plan.retry'), on: { click: () => buildPlan().catch(() => {}) } })); return; }
    const data = plan.data;
    if (!data) { content.replaceChildren(h('p', { text: () => t('plan.empty') })); return; }
    const activePlan = state.planBVisible && data.planB ? data.planB : data;
    const noItems = activePlan.items.length === 0;
    const nodes = [h('p', { class: 'plan__date', text: () => `${t('plan.date')}: ${new Intl.DateTimeFormat(getLanguage() === 'pl' ? 'pl-PL' : getLanguage() === 'uk' ? 'uk-UA' : 'en-GB', { dateStyle: 'long', timeZone: 'Europe/Warsaw' }).format(new Date(`${data.params.date}T12:00:00Z`))}` }),
      h('p', { class: 'plan__total', text: () => `${t('plan.total')} ${formatPrice(activePlan.totalKnownCost, getLanguage())} + ${activePlan.unknownCostCount} ${t('plan.unknown')}` })];
    if (forecast.data?.rainRisk === true && data.planB) nodes.push(h('aside', { class: 'plan__weather' }, h('p', { text: () => t('plan.rain', { time: forecast.data.rainFrom ?? t('fact.noData') }) }), button({ label: () => t(state.planBVisible ? 'plan.mainPlan' : 'plan.toggleB'), on: { click: () => update({ planBVisible: !state.planBVisible }) } }), state.planBVisible && h('p', { text: () => t('plan.planB') })));
    else if (!forecast.data || forecast.data.rainRisk === null) nodes.push(h('p', { class: 'hint', text: () => t('plan.weatherUnknown') }));
    else if (forecast.data.rainRisk === true) nodes.push(h('p', { class: 'plan__weather', text: () => t('plan.rainNoBackup', { time: forecast.data.rainFrom ?? t('fact.noData') }) }));
    else nodes.push(h('p', { class: 'plan__forecast', text: () => t('plan.weatherSummary', { count: forecast.data.hours?.length ?? 0 }) }));
    const warnings = activePlan.warnings ?? [];
    if (warnings.length) nodes.push(h('ul', { class: 'plan__notices' }, warnings.map((notice) => h('li', { text: () => t(WARNING_KEYS[notice.code] ?? 'plan.warning.generic') }))));
    if (data.changes?.length) nodes.push(h('ul', { class: 'plan__notices', 'aria-label': () => t('plan.changes') }, data.changes.map((notice) => h('li', { text: () => t(CHANGE_KEYS[notice.code] ?? 'plan.change.generic') }))));
    if (noItems) nodes.push(h('p', { text: () => t('plan.emptyHint') }));
    const timeline = h('ol', { class: 'plan__timeline' });
    let stopNumber = 0;
    activePlan.items.forEach((item) => {
      if (item.type === 'activity') {
        stopNumber += 1;
        const activity = item.activity ?? {};
        const source = activity.source?.url && externalLink(activity.source.url, { class: 'plan__source' }, t('plan.source'));
        timeline.append(h('li', { class: 'plan__stop' }, h('span', { class: 'plan__number', text: String(stopNumber) }),
          h('time', { class: 'tabular', text: () => `${item.start?.slice(11, 16) ?? t('fact.noData')}${item.end ? `–${item.end.slice(11, 16)}${item.endEstimated ? ` (${t('plan.estimated')})` : ''}` : ''}` }),
          h('h3', { text: activity.title ?? t('fact.noData') }),
          h('p', { text: activity.venueName ?? activity.address ?? t('fact.noData') }),
          h('p', { text: activity.price?.free === true ? t('price.free') : item.cost === null ? t('fact.noData') : formatPrice(item.cost, getLanguage()) }),
          source, button({ label: () => t('plan.replace'), on: { click: () => change(String.fromCodePoint(122, 97, 109, 105, 101, 324), item.id) } })));
      } else {
        const segment = item.type === 'travel'
          ? `${item.start?.slice(11, 16) ?? ''}${item.start ? ' · ' : ''}${item.mode === 'walk' ? t('plan.walk') : t('plan.transit')} · ${t('plan.segmentTime', { minutes: item.minutes })}`
          : `${item.start?.slice(11, 16) ?? ''}${item.start ? ' · ' : ''}${t('plan.break')}`;
        const route = item.type === 'travel' && item.transitUrl
          ? externalLink(item.transitUrl, {}, t('plan.route')) : null;
        timeline.append(h('li', { class: `plan__segment plan__segment--${item.type}` }, h('span', { text: segment }), route));
      }
    });
    nodes.push(timeline);
    content.replaceChildren(...nodes);
  }
  subscribe(['plan', 'weather', 'planBVisible', 'resultsView', 'results', 'search'], render);
  render();
  const element = h('section', { class: 'plan' }, controls, undo, live, content);
  return { element, refresh: render };
}
