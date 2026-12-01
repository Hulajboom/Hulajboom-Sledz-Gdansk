import { haversineKm, walkMinutes } from './geo.js';
import { compareText, fold } from './text.js';
import {
  addDays, isPublicHoliday, localToMs, MINUTE_MS, minutesToTime, parseIso, timeToMinutes, toLocal, today, weekday,
} from './time.js';

/** Tylko do ukrywania wydarzeń bez godziny końca. Nigdy nie zapisujemy tego w danych. */
const ASSUMED_DURATION_MS = 90 * MINUTE_MS;
const DAY_MINUTES = 24 * 60;
/** Przy sortowaniu różnice mniejsze niż pół kilometra nie mają znaczenia. */
const DISTANCE_STEP_KM = 0.5;

/**
 * Koszt do budżetu: najwyższa znana cena.
 * Zero bez `free: true` (np. „od 0 zł”) nie oznacza darmowego wydarzenia, więc daje `null`.
 *
 * @param {Pick<import('./normalize.js').Activity, 'price'>} activity
 * @returns {number | null} `null`, gdy cena jest nieznana
 */
export function activityCost({ price }) {
  if (price.free === true) return 0;
  return (price.max ?? price.min) || null;
}

/**
 * Czy wydarzenie się skończyło. Miejsca stałe się nie kończą.
 * - Znany koniec: po nim.
 * - Początek bez końca: po 90 minutach, a gdy jest późniejsza `dateEnd`, po tym dniu.
 * - Bez godziny: po dniu `dateEnd`, a gdy go nie ma, po dniu `dateStart`.
 * - Bez żadnej daty nie wiadomo, więc nie ukrywamy. Takie wydarzenie i tak nie pasuje do
 *   żadnego dnia w `filterActivities`.
 *
 * @param {import('./normalize.js').Activity} activity
 * @param {Date} now
 */
export function isFinished({ kind, start, end, dateStart, dateEnd }, now) {
  if (kind === 'place') return false;
  if (end) return parseIso(end) <= now.getTime();
  if (start && !(dateEnd > dateStart)) return parseIso(start) + ASSUMED_DURATION_MS <= now.getTime();
  const lastDay = dateEnd ?? dateStart;
  return lastDay !== null && lastDay < today(now);
}

/**
 * Godziny otwarcia danego dnia w minutach od jego północy, razem z nocnymi godzinami
 * z poprzedniego dnia (piątek 20:00–02:00 daje w sobotę 0–120). Koniec może przekraczać 1440.
 * W święto ustawowe (także ruchome i 24.12) tygodniowe godziny nie obowiązują, więc są
 * nieznane: wynik jest pusty, a nocne godziny ze święta nie przechodzą na następny dzień.
 *
 * @param {import('./normalize.js').OpeningHours[] | null} openingHours
 * @param {string} date
 * @returns {{ start: number, end: number }[]} pusta lista, gdy zamknięte albo brak danych
 */
export function openIntervals(openingHours, date) {
  const day = weekday(date);
  if (!openingHours || day === null || isPublicHoliday(date)) return [];
  const previousDay = (day + 6) % 7;
  const previousIsHoliday = isPublicHoliday(addDays(date, -1));

  return openingHours.flatMap((hours) => {
    const start = timeToMinutes(hours.open);
    const close = hours.close === '24:00' ? DAY_MINUTES : timeToMinutes(hours.close);
    if (start === null || close === null || start === close) return [];
    const end = close < start ? close + DAY_MINUTES : close;
    if (hours.day === day) return [{ start, end }];
    const spill = end - DAY_MINUTES;
    return hours.day === previousDay && spill > 0 && !previousIsHoliday ? [{ start: 0, end: spill }] : [];
  }).sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * Filtruje i sortuje propozycje. Te same dane zawsze dają tę samą kolejność.
 *
 * **Filtry**
 * - Zakończone wydarzenia i dni przed dzisiejszym odpadają. Dziś okno zaczyna się najwcześniej teraz.
 * - Wydarzenie z początkiem i końcem musi pokrywać się z oknom któregoś dnia. Bez końca liczy
 *   się sam początek: musi mieścić się w oknie. Kolejne dni do `dateEnd` traktujemy jak termin
 *   bez godziny.
 * - Wydarzenie bez godziny zostaje, gdy zgadza się data (bez `dateEnd` to jeden dzień). Jeśli
 *   podaje godziny otwarcia, muszą pokrywać się z oknem. Bez `dateStart` nie wiadomo, czy już
 *   trwa, więc odpada.
 * - Miejsce stałe wymaga znanych godzin otwarcia, które pokrywają się z oknem.
 * - Budżet 0: tylko `free: true`. Wyższy budżet odrzuca droższe pozycje, a nieznane ceny zostawia.
 * - `stepFree` odrzuca tylko `false`. `indoorOnly` zostawia tylko `true`.
 * - `maxKm` działa tylko z punktem startu i odrzuca pozycje bez współrzędnych.
 * - Zainteresowania filtrują przy `interestMode: 'filter'` (domyślnie), a przy `'boost'`
 *   (planer) tylko przesuwają w górę. Pusta lista nigdy nie filtruje. Do `rodzina_dzieci`
 *   pasują też pozycje, dla których źródło podaje odbiorców „dzieci” lub „rodziny”.
 *
 * **Kolejność:** pasujące zainteresowania → przy `stepFree` potwierdzone `true` → wydarzenie
 * z godziną, wydarzenie bez godziny, miejsce stałe → przy budżecie znana cena przed nieznaną →
 * wcześniejszy dzień → odległość co 0,5 km (nieznana na końcu) → godzina → dokładna
 * odległość → tytuł → id.
 *
 * @template {import('./normalize.js').Activity} T
 * @param {T[]} activities
 * @param {import('./params.js').Params} params
 * @param {{ now: Date, interestMode?: 'filter' | 'boost' }} options
 * @returns {(T & { distanceKm: number | null, walkMin: number | null })[]}
 */
export function filterActivities(activities, params, { now, interestMode = 'filter' }) {
  const windows = dayWindows(params, now);

  return activities
    .filter((activity) => !isFinished(activity, now) && matchesNeeds(activity, params))
    .map((activity) => ({
      activity,
      window: windows.find((window) => isAvailable(activity, window)),
      distance: haversineKm(params.start, activity),
      interested: matchesInterests(activity, params.interests),
    }))
    .filter(({ window, distance, interested }) => (
      window
        && (!params.start || params.maxKm === null || (distance !== null && distance <= params.maxKm))
        && (interested || params.interests.length === 0 || interestMode === 'boost')
    ))
    .map((item) => ({ ...item, rank: rankOf(item, params) }))
    .sort(compareRanks)
    .map(({ activity, distance }) => ({
      ...activity,
      distanceKm: distance === null ? null : Math.round(distance * 100) / 100,
      walkMin: walkMinutes(distance, params.speedKmh),
    }));
}

/** Okna kolejnych dni, od dziś i najwcześniej od teraz. `end` nie należy do okna. */
function dayWindows({ date, dateTo, from, to }, now) {
  const currentDate = today(now);
  const windows = [];
  for (let day = date < currentDate ? currentDate : date; day <= (dateTo ?? date); day = addDays(day, 1)) {
    const requestedStart = localToMs(day, from, { gap: 'forward' });
    const end = to === '23:59'
      ? localToMs(addDays(day, 1), '00:00', { gap: 'forward' })
      : localToMs(day, to, { gap: 'forward', fold: 'later' });
    const start = day === currentDate ? Math.max(requestedStart, now.getTime()) : requestedStart;
    if (start < end) windows.push({ day, requestedStart, start, end });
  }
  return windows;
}

function isAvailable(activity, window) {
  const { kind, start, end, dateStart, dateEnd, openingHours } = activity;
  if (kind === 'place') return isOpen(openingHours, window);

  const startMs = parseIso(start);
  if (end) return startMs < window.end && parseIso(end) > window.start;
  // Trwające wydarzenie bez końca zostaje: zakończone usunęło wcześniej `isFinished`.
  const startsOnDay = dateStart === window.day;
  if (start && (startsOnDay || !dateEnd)) return startMs >= window.requestedStart && startMs < window.end;

  const matchesDate = dateStart !== null && dateStart <= window.day && window.day <= (dateEnd ?? dateStart);
  return matchesDate && (openingHours === null || isOpen(openingHours, window));
}

function isOpen(openingHours, window) {
  return openIntervals(openingHours, window.day).some(({ start, end }) => (
    minuteOfDay(window.day, start) < window.end && minuteOfDay(window.day, end, 'later') > window.start
  ));
}

/** Chwila dla minut od północy, także po przejściu na następny dzień. */
function minuteOfDay(day, minutes, occurrence = 'earlier') {
  const date = addDays(day, Math.floor(minutes / DAY_MINUTES));
  return localToMs(date, minutesToTime(minutes % DAY_MINUTES), { gap: 'forward', fold: occurrence });
}

function matchesNeeds(activity, { budget, stepFree, indoorOnly }) {
  if (indoorOnly && activity.indoor !== true) return false;
  if (stepFree && activity.access.stepFree === false) return false;
  if (budget === 0) return activity.price.free === true;
  const cost = activityCost(activity);
  return budget === null || cost === null || cost <= budget;
}

function matchesInterests({ category, audience }, interests) {
  return interests.includes(category)
    || (interests.includes('rodzina_dzieci') && audience.some((name) => /^(dzieci|rodzin)/.test(fold(name))));
}

/** Wartości sortowane rosnąco, od najważniejszej. */
function rankOf({ activity, window, distance, interested }, params) {
  const { kind, start, title, id, access } = activity;
  const timed = kind === 'event' && start !== null;
  const eventRank = timed ? 0 : 1;
  return [
    interested ? 0 : 1,
    params.stepFree && access.stepFree !== true ? 1 : 0,
    kind === 'place' ? 2 : eventRank,
    params.budget !== null && activityCost(activity) === null ? 1 : 0,
    window.day,
    distance === null ? Infinity : Math.floor(distance / DISTANCE_STEP_KM),
    timed ? `${toLocal(start).date} ${toLocal(start).time}` : '',
    distance ?? Infinity,
    fold(title),
    id,
  ];
}

function compareRanks(a, b) {
  for (let i = 0; i < a.rank.length; i += 1) {
    const order = compareText(a.rank[i], b.rank[i]);
    if (order !== 0) return order;
  }
  return 0;
}
