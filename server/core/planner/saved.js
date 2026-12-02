import { isPoint } from '../values.js';
import { createDay } from './day.js';
import { summarize } from './present.js';
import { schedule } from './schedule.js';

/**
 * Dlaczego zapisanego punktu nie ma w planie. Zdania układa frontend.
 * - `unknown`: rekordu nie ma już w danych (np. źródło go usunęło);
 * - `noLocation`: źródło nie podaje współrzędnych, więc nie wyliczymy dojazdu;
 * - `unavailable`: tego dnia nie da się go zaplanować (już się zaczął, jest innego dnia
 *   albo źródło nie podaje godzin otwarcia na ten dzień);
 * - `conflict`: nakłada się na wcześniejsze punkty razem z dojazdem i przerwą.
 */
export const NOT_PLACED_REASONS = /** @type {const} */ (['unknown', 'noLocation', 'unavailable', 'conflict']);

/**
 * Plan dnia z punktów zapisanych przez użytkownika. Czysta funkcja: bez sieci, plików i zegara.
 *
 * W odróżnieniu od `buildPlan` niczego nie wybieramy ani nie dobieramy: plan zawiera zapisane
 * punkty, które da się zaplanować tego dnia, w kolejności czasu, z dojazdami i posiłkami według
 * tych samych reguł (`schedule.js`). Filtry z wyszukiwania (zainteresowania, budżet, odległość,
 * tylko pod dachem, bez schodów) nie usuwają zapisanych punktów, bo użytkownik wybrał je sam;
 * potrzeba „bez schodów” daje tylko ostrzeżenie. Limity zestawu z `rules.js` też nie obowiązują.
 *
 * Kolejność: najpierw wydarzenia z godziną według początku; potem każde miejsce i wydarzenie
 * bez godziny wstawiamy tam, gdzie plan kończy się najwcześniej (przy remisie wcześniej w planie).
 * Punkt, który się nie mieści, trafia do `notPlaced` z powodem `conflict`; przy kolizji zostaje
 * wcześniejszy. Posiłek dodajemy, gdy się mieści, ale nigdy nie wypycha on zapisanego punktu:
 * wtedy plan jest bez posiłku i z ostrzeżeniem `NO_MEAL_TIME`.
 *
 * @param {object} input
 * @param {import('../normalize.js').Activity[]} input.activities wszystkie rekordy
 * @param {string[]} input.ids zapisane punkty, bez powtórzeń
 * @param {import('../params.js').Params} input.params po `validateParams`; liczy się `date`, okno,
 *   `start`, `speedKmh`, `maxWalkMin` i `stepFree`
 * @param {Date} input.now
 * @param {import('../weather.js').Weather | null} [input.weather] pogoda dla tego dnia
 * @returns {import('../planner.js').Plan & { notPlaced: { id: string, reason: typeof NOT_PLACED_REASONS[number] }[] }}
 */
export function buildSavedPlan({ activities, ids, params, now, weather = null }) {
  const dayParams = {
    ...params, dateTo: null, interests: [], budget: null, maxKm: null, indoorOnly: false, stepFree: false,
  };
  const byId = new Map(activities.map((activity) => [activity.id, activity]));
  const chosen = ids.map((id) => byId.get(id)).filter(Boolean);
  const day = createDay({ activities: chosen, now }, dayParams);
  const candidates = new Map(day.candidates.map((candidate) => [candidate.activity.id, candidate]));

  const notPlaced = [];
  for (const id of ids) {
    const activity = byId.get(id);
    if (!activity) notPlaced.push({ id, reason: 'unknown' });
    else if (!isPoint(activity)) notPlaced.push({ id, reason: 'noLocation' });
    else if (!candidates.has(id)) notPlaced.push({ id, reason: 'unavailable' });
  }

  const all = [...candidates.values()];
  const timed = all.filter(({ fixed }) => fixed).sort((a, b) => a.fixed.start - b.fixed.start || a.index - b.index);
  const flexible = all.filter(({ fixed }) => !fixed).sort((a, b) => a.latestStart - b.latestStart || a.index - b.index);
  let sequence = [];
  let plan = null;
  for (const candidate of [...timed, ...flexible]) {
    const next = bestInsertion(sequence, candidate, day);
    if (next) ({ sequence, plan } = next);
    else notPlaced.push({ id: candidate.activity.id, reason: 'conflict' });
  }

  // Ostrzeżenia o treści liczymy z prawdziwą potrzebą „bez schodów”, której nie używał filtr.
  const main = summarize(plan, { ...day, params: { ...dayParams, stepFree: params.stepFree } });
  const warnings = [...main.warnings];
  // Zwykłe reguły wymagałyby tu posiłku, na który zabrakło czasu między wybranymi punktami.
  if (plan && sequence.length > 1 && !schedule(sequence, day)) warnings.push({ code: 'NO_MEAL_TIME', data: {} });
  if (!dayParams.start) warnings.push({ code: 'NO_START', data: { maxKmIgnored: false } });
  if ((weather?.rainRisk ?? null) === null) {
    warnings.push({ code: 'WEATHER_UNKNOWN', data: { reason: weather?.message?.code ?? null } });
  }
  return { ...main, warnings, weather, params: dayParams, planB: null, notPlaced };
}

/** Wstawia punkt tam, gdzie plan kończy się najwcześniej. `null`, gdy nigdzie się nie mieści. */
function bestInsertion(sequence, candidate, day) {
  let best = null;
  for (let position = 0; position <= sequence.length; position += 1) {
    const next = sequence.toSpliced(position, 0, candidate);
    const plan = schedule(next, day, { mealsOptional: true });
    if (plan && (!best || plan.end < best.plan.end)) best = { sequence: next, plan };
  }
  return best;
}
