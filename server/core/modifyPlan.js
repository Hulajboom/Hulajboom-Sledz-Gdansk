import { arrangePlan, chooseDay, completePlan, weatherFor } from './planner.js';
import { parseCommand } from './planner/commands.js';
import { MAX_EXCLUDED } from './planner/constants.js';
import { createDay } from './planner/day.js';
import { PARAM_COMMANDS } from './planner/paramCommands.js';
import { arrangeMost, pickCandidates } from './planner/rebuild.js';
import { arrange } from './planner/schedule.js';
import { findBestPlan } from './planner/search.js';
import { findReplacement, pinAll, swapDistance } from './planner/swap.js';
import { msToIso, parseIso } from './time.js';

/**
 * Kody zmian i ich `data`. Zdania układa frontend. `item` to `{ id, title }`, a polecenia
 * to `closer`, `noEvening`, `cheaper`, `indoor`, `longer`, `shorter` i `swap`.
 */
export const CHANGE_CODES = /** @type {const} */ ({
  /** Nie rozpoznaliśmy polecenia (`understood: false`). `{}` */
  UNKNOWN_COMMAND: 'UNKNOWN_COMMAND',
  /** Zaprzeczone polecenia, np. „nie taniej”; celowo nic z nimi nie robimy. `{ commands }` */
  NEGATED: 'NEGATED',
  /** Sprzeczne polecenia („dłużej i krócej”); żadnego nie wykonaliśmy. `{ commands }` */
  CONFLICT: 'CONFLICT',
  /** Poleceń nie da się połączyć z zamianą, więc trzeba wydać je osobno. `{ commands }` */
  COMMAND_SKIPPED: 'COMMAND_SKIPPED',
  /** Zmieniony parametr. `{ field, before, after }` */
  PARAM_CHANGED: 'PARAM_CHANGED',
  /** Parametr miał już tę wartość albo ostrzejszą. `{ field, value }` */
  ALREADY_SET: 'ALREADY_SET',
  /** Parametru nie można zmienić bardziej. `{ field, value }` */
  LIMIT_REACHED: 'LIMIT_REACHED',
  /** „Bliżej” wymaga punktu startu. `{}` */
  NEEDS_START: 'NEEDS_START',
  /** Okno zaczyna się o 18:00 lub później, więc nie da się usunąć wieczoru. `{ from }` */
  WINDOW_IN_EVENING: 'WINDOW_IN_EVENING',
  /** Plan jest już darmowy albo pusty. `{}` */
  ALREADY_FREE: 'ALREADY_FREE',
  /** Nie ma tańszego planu, więc budżet się nie zmienia. `{ totalKnownCost, unknownCostCount }` */
  CANNOT_BE_CHEAPER: 'CANNOT_BE_CHEAPER',
  /** Trzeba wskazać punkt do zamiany. `{}` */
  ITEM_REQUIRED: 'ITEM_REQUIRED',
  /** Wskazanego punktu nie ma w planie albo w danych. `{ id }` */
  ITEM_NOT_FOUND: 'ITEM_NOT_FOUND',
  /** Punkt z `currentItemIds`, którego nie można już zaplanować. `{ id, title: string | null }` */
  ITEM_UNAVAILABLE: 'ITEM_UNAVAILABLE',
  /** Zamieniony punkt. `{ removed: item, added: item }` */
  ITEM_REPLACED: 'ITEM_REPLACED',
  /** Nie ma podobnego punktu, więc odrzucony punkt tylko znika. `item` */
  NO_REPLACEMENT: 'NO_REPLACEMENT',
  /** Usunięty punkt. `item` */
  ITEM_REMOVED: 'ITEM_REMOVED',
  /** Dodany punkt. `item` */
  ITEM_ADDED: 'ITEM_ADDED',
  /** Punkt został, ale ma inne godziny. `{ id, title, before: { start, end }, after: { start, end } }` */
  ITEM_TIME_CHANGED: 'ITEM_TIME_CHANGED',
  /** W planie są te same punkty w tej samej kolejności. Pozostałe kody mówią dlaczego. `{}` */
  PLAN_UNCHANGED: 'PLAN_UNCHANGED',
});

/** Przy zamianie te polecenia są wymaganiami wobec zamiennika. Pozostałe pomijamy. */
const SWAP_REQUIREMENTS = ['swap', 'cheaper', 'closer', 'indoor'];

/**
 * Zmienia plan prostym poleceniem po polsku, angielsku lub ukraińsku (reguły: `parseCommand`).
 * Czysta funkcja. Każdy wynik spełnia wszystkie reguły planera.
 *
 * **Obecny plan** odtwarzamy z naszych danych na podstawie `currentItemIds`. Bez tej listy
 * obecnym planem jest wynik `buildPlan`. Pozycje, których nie można już zaplanować, odpadają
 * z kodem `ITEM_UNAVAILABLE`. Żądanie nie zawiera godzin, więc wizyty bez stałej godziny
 * układamy od nowa, tak jak w `buildPlan`. Mogą się trochę różnić od pokazanych, jeśli minął
 * czas albo wcześniejsza zamiana zostawiła je w starym miejscu.
 *
 * **Kilka poleceń** w jednym zdaniu łączymy w kolejności z `PARAM_COMMANDS`. Sprzecznych
 * („dłużej i krócej”) nie wykonujemy. Polecenie zaprzeczone nic nie robi.
 *
 * **Jak najmniejsza zmiana.** Jeśli po ograniczeniu (bliżej, taniej, pod dachem, krócej, bez
 * wieczoru) pasują wszystkie punkty, plan się nie zmienia. W innym razie układamy go od nowa,
 * ale każdy zachowany punkt ma dużą wagę, mniejszą tylko od dodatkowego zainteresowania
 * (`POINTS.kept`).
 *
 * **„Taniej”** nigdy nie dodaje punktu z nieznaną ceną, bo taka cena nie dowodzi, że plan jest
 * tańszy. Jeśli nowy plan byłby pusty, cofamy tylko tę zmianę.
 *
 * **Zamiana** (zasady: `findReplacement`) dodaje punkt do `excludeIds` i nie zmienia parametrów.
 * W tym samym zdaniu „taniej”, „bliżej” i „pod dachem” to wymagania wobec zamiennika: niższa
 * znana cena (a gdy cena odrzuconego punktu jest nieznana, tylko darmowy zamiennik), mniejsza
 * odległość od startu i `indoor: true`. Bez zamiennika punkt znika, a reszta zostaje. Jeśli nie
 * mieści się cała, zostaje jej jak największa część.
 *
 * @param {import('./planner/day.js').PlanRequest & {
 *   params: import('./params.js').Params,
 *   command: string,
 *   itemId?: string | null,
 *   currentItemIds?: string[] | null,
 *   weather?: import('./planner.js').WeatherInput,
 * }} input `params` po `validateParams`. `weather` powinna być funkcją, bo polecenie może zmienić okno
 * @returns {import('./planner.js').Plan & {
 *   changes: import('./planner.js').Message[],
 *   understood: boolean,
 *   excludeIds: string[],
 * }} `excludeIds` ma najwyżej 100 ostatnich pozycji, żeby można je było odesłać
 */
export function modifyPlan({
  activities, params, command, itemId = null, currentItemIds = null, excludeIds = [], now, weather = null,
}) {
  const request = { activities, now, excludeIds };
  const choice = chooseDay(request, params, { keepIds: currentItemIds ?? [] });
  const context = { request, choice, weather, currentItemIds };
  const { notes, ...current } = restoreCurrent(context);

  const { commands, negated } = parseCommand(command);
  const understood = commands.length > 0 || negated.length > 0;
  if (!understood) notes.push({ code: 'UNKNOWN_COMMAND', data: {} });
  if (negated.length > 0) notes.push({ code: 'NEGATED', data: { commands: negated } });

  const result = commands.includes('swap')
    ? swapItem(context, current, commands, itemId)
    : changeParams(context, current, commands);
  const { changes, ...next } = { ...current, ...result };
  return {
    ...completePlan({ ...next, choice }),
    changes: [...notes, ...changes, ...comparePlans(current.plan, next.plan, changes)],
    understood,
    excludeIds: next.request.excludeIds,
  };
}

/** Wszystko, co zależy od parametrów. Pogoda dotyczy okna, więc odczytujemy ją od nowa. */
function openDay({ request, weather }, params, options = {}) {
  const dayWeather = weatherFor(weather, params);
  const day = createDay(request, params, { ...options, rain: dayWeather?.rainRisk === true });
  return { request, day, weather: dayWeather };
}

function bestPlan(day) {
  const best = findBestPlan(day);
  return best && arrangePlan(best.plan, day);
}

function restoreCurrent({ currentItemIds, ...context }) {
  const opened = openDay(context, context.choice.params);
  if (!currentItemIds) return { ...opened, plan: bestPlan(opened.day), notes: [] };

  const plan = arrangeMost(pickCandidates(currentItemIds, opened.day), opened.day);
  const restored = new Set(idsOf(plan));
  const missing = [...new Set(currentItemIds)].filter((id) => !restored.has(id));
  const notes = missing.map((id) => {
    const title = context.request.activities.find((activity) => activity.id === id)?.title ?? null;
    return { code: 'ITEM_UNAVAILABLE', data: { id, title } };
  });
  return { ...opened, plan, notes };
}

function changeParams(context, current, commands) {
  const opposites = ['longer', 'shorter'];
  const isConflict = opposites.every((name) => commands.includes(name));
  const selected = isConflict ? commands.filter((name) => !opposites.includes(name)) : commands;
  const notes = isConflict ? [{ code: 'CONFLICT', data: { commands: opposites } }] : [];

  let result = applyCommands(context, current, selected);
  if (selected.includes('cheaper') && current.plan && result.plan === null) {
    result = applyCommands(context, current, selected.filter((name) => name !== 'cheaper'));
    const costs = current.plan.steps.map(({ candidate }) => candidate.cost);
    notes.push({
      code: 'CANNOT_BE_CHEAPER',
      data: {
        totalKnownCost: costs.reduce((sum, cost) => sum + (cost ?? 0), 0) / 100,
        unknownCostCount: costs.filter((cost) => cost === null).length,
      },
    });
  }
  return { ...result, changes: [...notes, ...result.changes] };
}

/** Bez `plan` w wyniku obecny plan zostaje bez zmian. */
function applyCommands(context, current, commands) {
  const { now } = context.request;
  const before = current.day.params;
  const reasons = [];
  const applied = [];
  let params = before;
  for (const name of Object.keys(PARAM_COMMANDS).filter((key) => commands.includes(key))) {
    const { changes, reason } = PARAM_COMMANDS[name]({ params, plan: current.plan, now });
    if (reason) {
      reasons.push(reason);
    } else {
      applied.push(name);
      params = { ...params, ...changes };
    }
  }

  const changed = Object.keys(params).filter((field) => params[field] !== before[field]);
  const changes = [...reasons, ...changed.map((field) => (
    { code: 'PARAM_CHANGED', data: { field, before: before[field], after: params[field] } }
  ))];
  if (changed.length === 0) return { changes };

  const keepIds = idsOf(current.plan);
  const unknownCostIds = applied.includes('cheaper') ? keepIds : null;
  const opened = openDay(context, params, { keepIds, unknownCostIds });
  const kept = pickCandidates(keepIds, opened.day);
  const canStay = !applied.includes('longer') && kept.length > 0 && kept.length === keepIds.length;
  const plan = (canStay ? arrange(kept, opened.day) : null) ?? bestPlan(opened.day);
  return { ...opened, plan, changes };
}

function swapItem(context, current, commands, itemId) {
  const only = (code, data = {}) => ({ changes: [{ code, data }] });
  if (itemId === null) return only('ITEM_REQUIRED');
  const target = findTarget(context, current, itemId);
  if (!target) return only('ITEM_NOT_FOUND', { id: itemId });
  const { params } = current.day;
  if (commands.includes('closer') && !params.start) return only('NEEDS_START');

  const skipped = commands.filter((name) => !SWAP_REQUIREMENTS.includes(name));
  const changes = skipped.length > 0 ? [{ code: 'COMMAND_SKIPPED', data: { commands: skipped } }] : [];
  const excludeIds = [...new Set([...context.request.excludeIds, itemId])].slice(-MAX_EXCLUDED);
  const opened = openDay({ ...context, request: { ...context.request, excludeIds } }, params);
  const { day } = opened;
  const kept = current.plan?.steps.filter(({ candidate }) => candidate.activity.id !== itemId) ?? [];
  const keptIds = kept.map(({ candidate }) => candidate.activity.id);

  const accepts = makeRequirements(commands, target, day);
  const replaced = findReplacement({ day, kept, target, accepts });
  if (replaced) {
    const added = replaced.steps.find(({ candidate }) => !keptIds.includes(candidate.activity.id));
    const data = { removed: itemOf(target.activity), added: itemOf(added.candidate.activity) };
    return { ...opened, plan: replaced, changes: [...changes, { code: 'ITEM_REPLACED', data }] };
  }
  const plan = arrange(pinAll(kept, day), day) ?? arrangeMost(pickCandidates(keptIds, day), day);
  return { ...opened, plan, changes: [...changes, { code: 'NO_REPLACEMENT', data: itemOf(target.activity) }] };
}

function makeRequirements(commands, target, day) {
  const isCheaper = ({ cost }) => cost !== null && (target.cost === null ? cost === 0 : cost < target.cost);
  const isCloser = ({ activity }) => (
    swapDistance(activity, target, day) < swapDistance(target.activity, target, day)
  );
  return (candidate) => (!commands.includes('cheaper') || isCheaper(candidate))
    && (!commands.includes('closer') || isCloser(candidate))
    && (!commands.includes('indoor') || candidate.activity.indoor === true);
}

/**
 * Punkt do zamiany. Może też być na liście od klienta, ale nie mieścić się już w planie, np.
 * gdy wydarzenie właśnie się zaczęło. Wtedy korzystamy z jego godziny ze źródła.
 *
 * @returns {import('./planner/swap.js').SwapTarget | null}
 */
function findTarget({ request, currentItemIds }, current, itemId) {
  const step = current.plan?.steps.find(({ candidate }) => candidate.activity.id === itemId);
  if (step) {
    const { activity, interests, cost } = step.candidate;
    return { activity, interests, cost, start: step.start };
  }
  if (!currentItemIds?.includes(itemId)) return null;
  const activity = request.activities.find(({ id }) => id === itemId);
  return activity?.start ? { activity, interests: [], cost: null, start: parseIso(activity.start) } : null;
}

/** Zmiany punktów. Zamiana i brak zamiennika mają własne kody, więc ich tu nie powtarzamy. */
function comparePlans(before, after, changes) {
  const reported = new Set(changes.flatMap(({ code, data }) => {
    if (code === 'ITEM_REPLACED') return [data.removed.id, data.added.id];
    return code === 'NO_REPLACEMENT' ? [data.id] : [];
  }));
  const find = (plan, id) => plan?.steps.find(({ candidate }) => candidate.activity.id === id);
  const missing = (from, other, code) => (from?.steps ?? [])
    .map(({ candidate }) => itemOf(candidate.activity))
    .filter(({ id }) => !find(other, id) && !reported.has(id))
    .map((data) => ({ code, data }));
  const time = ({ start, end }) => ({ start: msToIso(start), end: msToIso(end) });

  const moved = (before?.steps ?? []).flatMap((step) => {
    const item = itemOf(step.candidate.activity);
    const next = find(after, item.id);
    if (!next || (next.start === step.start && next.end === step.end)) return [];
    return [{ code: 'ITEM_TIME_CHANGED', data: { ...item, before: time(step), after: time(next) } }];
  });
  const isSame = idsOf(before).join('\n') === idsOf(after).join('\n');
  return [
    ...missing(before, after, 'ITEM_REMOVED'),
    ...missing(after, before, 'ITEM_ADDED'),
    ...moved,
    ...(isSame ? [{ code: 'PLAN_UNCHANGED', data: {} }] : []),
  ];
}

function idsOf(plan) {
  return plan?.steps.map(({ candidate }) => candidate.activity.id) ?? [];
}

function itemOf({ id, title }) {
  return { id, title };
}
