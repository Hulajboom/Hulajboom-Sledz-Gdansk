/** Stabilne numery przystanków; przejazdy i przerwy nie dostają numerów. */
export function planStopNumbers(items = []) {
  return Object.fromEntries(items
    .filter((item) => item?.type === 'activity' && typeof item.id === 'string' && item.id.length > 0)
    .map((item, index) => [item.id, index + 1]));
}

/** Odcinki ze współrzędnymi do schematycznej linii na mapie. */
export function planMapSegments(items = []) {
  return items.filter((item) => item?.type === 'travel'
    && ['walk', 'transit'].includes(item.mode)
    && [item.from?.lat, item.from?.lon, item.to?.lat, item.to?.lon].every(Number.isFinite))
    .map(({ mode, from, to }) => ({ mode, points: [[from.lat, from.lon], [to.lat, to.lon]] }));
}

const WARNING_KEYS = {
  NO_START: 'plan.warning.noStart', DAY_CHOSEN: 'plan.warning.dayChosen',
  NO_INTEREST_MATCH: 'plan.warning.interests', OTHER_INTERESTS_ADDED: 'plan.warning.otherInterests',
  UNKNOWN_PRICE: 'plan.warning.price', STEP_FREE_UNCONFIRMED: 'plan.warning.access',
  WEATHER_UNKNOWN: 'plan.warning.weather', ALREADY_INDOOR: 'plan.warning.indoor',
  NO_INDOOR_ALTERNATIVE: 'plan.warning.noIndoor', OUTDOOR_TRAVEL: 'plan.warning.outdoorTravel',
  EMPTY_PLAN: 'plan.warning.empty', NO_MEAL_TIME: 'plan.warning.noMeal',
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

/**
 * Zwraca klucz tłumaczenia dla komunikatu API i bezpieczne, krótkie dane do jego uzupełnienia.
 * Nieznane kody mają jawny komunikat ogólny zamiast wyświetlania surowego obiektu API.
 */
export function planNotice(notice, kind = 'warning') {
  const code = typeof notice?.code === 'string' ? notice.code : '';
  const data = notice?.data && typeof notice.data === 'object' ? notice.data : {};
  const keys = kind === 'change' ? CHANGE_KEYS : WARNING_KEYS;
  const key = keys[code] ?? (kind === 'change' ? 'plan.change.generic' : 'plan.warning.generic');

  if (kind !== 'change') {
    if (code === 'DAY_CHOSEN') return { key, params: { date: data.date ?? null } };
    if (code === 'NO_START') return { key, params: { maxKmIgnored: data.maxKmIgnored === true } };
    if (code === 'NO_INTEREST_MATCH') return { key, params: { interests: Array.isArray(data.interests) ? data.interests : [] } };
    if (['OTHER_INTERESTS_ADDED', 'UNKNOWN_PRICE', 'STEP_FREE_UNCONFIRMED'].includes(code)) {
      return { key, params: { count: Array.isArray(data.ids) ? data.ids.length : 0 } };
    }
    if (code === 'OUTDOOR_TRAVEL') return { key, params: { count: Number.isInteger(data.count) ? data.count : 0 } };
    if (code === 'EMPTY_PLAN') {
      const suggestions = Array.isArray(data.suggestions) ? data.suggestions.map(({ code: suggestion }) => suggestion) : [];
      return { key: suggestions.length ? 'plan.warning.emptySuggestions' : key, params: { suggestions } };
    }
    return { key, params: {} };
  }

  const itemTitle = (item) => typeof item?.title === 'string' && item.title.trim() ? item.title : null;
  if (['ITEM_UNAVAILABLE', 'NO_REPLACEMENT', 'ITEM_REMOVED', 'ITEM_ADDED'].includes(code)) {
    return { key, params: { title: itemTitle(data) } };
  }
  if (code === 'ITEM_REPLACED') {
    return { key, params: { removed: itemTitle(data.removed), added: itemTitle(data.added) } };
  }
  if (code === 'ITEM_TIME_CHANGED') {
    return { key, params: { title: itemTitle(data), before: data.before?.start ?? null, after: data.after?.start ?? null } };
  }
  if (code === 'PARAM_CHANGED' || code === 'ALREADY_SET' || code === 'LIMIT_REACHED') {
    return { key, params: {
      field: typeof data.field === 'string' ? data.field : null,
      ...(code === 'PARAM_CHANGED' ? { before: data.before ?? null, after: data.after ?? null } : { value: data.value ?? null }),
    } };
  }
  if (code === 'WINDOW_IN_EVENING') return { key, params: { from: typeof data.from === 'string' ? data.from : null } };
  if (code === 'CANNOT_BE_CHEAPER') return { key, params: { cost: Number.isFinite(data.totalKnownCost) ? data.totalKnownCost : null } };
  if (['NEGATED', 'CONFLICT', 'COMMAND_SKIPPED'].includes(code)) {
    return { key, params: { commands: Array.isArray(data.commands) ? data.commands : [] } };
  }
  return { key, params: {} };
}
