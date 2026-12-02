import { activityCost, filterActivities, openIntervals } from '../filter.js';
import { nameKey } from '../text.js';
import {
  addDays, DAY_MS, localToMs, MINUTE_MS, minutesToTime, parseIso, weekday,
} from '../time.js';
import { isPoint } from '../values.js';
import { ASSUMED_DURATION, STAYS } from './constants.js';
import { isAllowed } from './rules.js';
import { schedule } from './schedule.js';
import { estimateTravel } from './travel.js';
import { planWindow } from './window.js';

const DAY_MINUTES = DAY_MS / MINUTE_MS;

/**
 * Pozycja, którą można zaplanować danego dnia. Ma stały termin (`fixed`) albo godziny, w których
 * można przyjść (`intervals`, już przycięte do okna).
 *
 * @typedef {object} Candidate
 * @property {import('../normalize.js').Activity} activity
 * @property {number} index niepowtarzalny numer w obrębie dnia, zgodny z kolejnością filtra
 * @property {{ start: number, end: number, estimated: boolean } | null} fixed
 * @property {{ start: number, end: number }[]} intervals
 * @property {number} stay długość pobytu przy wyszukiwaniu
 * @property {boolean} pinned czy pobyt ma zachować termin z poprzedniego planu
 * @property {number} earliestEnd
 * @property {number} latestStart
 * @property {number | null} cost w groszach; `null` = cena nieznana
 * @property {string[]} interests wybrane zainteresowania, do których pasuje
 * @property {string} titleKey
 * @property {string} venueKey
 * @property {string} pointKey
 *
 * @typedef {object} PlanRequest dane wspólne dla całego żądania
 * @property {import('../normalize.js').Activity[]} activities
 * @property {Date} now
 * @property {string[]} [excludeIds]
 * @property {string[]} [selectedIds] gdy podane, plan układamy wyłącznie z tych wybranych pozycji
 *
 * @typedef {object} Day wszystko, czego potrzebuje wyszukiwanie planu na jeden dzień
 * @property {import('../params.js').Params} params
 * @property {{ start: number, end: number } | null} window
 * @property {Candidate[]} candidates tylko pozycje, które same mieszczą się w planie
 * @property {number | null} budget w groszach
 * @property {boolean} rain
 * @property {Set<string>} keepIds punkty, które warto zachować
 * @property {(from: Candidate | null, to: Candidate) => { mode: string, minutes: number, distanceKm: number, ms: number }} leg
 *   odcinek do kandydata; `from: null` to punkt startu
 */

/**
 * @param {PlanRequest} request
 * @param {import('../params.js').Params} params jeden dzień (`dateTo: null`)
 * @param {{ rain?: boolean, keepIds?: string[], unknownCostIds?: string[] | null }} [options]
 *   `unknownCostIds`: gdy podane, tylko te pozycje mogą mieć nieznaną cenę
 * @returns {Day}
 */
export function createDay({ activities, now, excludeIds = [], selectedIds = [] }, params, options = {}) {
  const { rain = false, keepIds = [], unknownCostIds = null } = options;
  const day = {
    params,
    window: planWindow(params, now),
    candidates: [],
    // Mały margines chroni przed błędem zapisu, np. 1.15 * 100 = 114.99999999999999.
    budget: params.budget === null ? null : Math.floor(params.budget * 100 + 1e-6),
    rain,
    keepIds: new Set(keepIds),
    leg: createLegs(params),
  };
  if (!day.window) return day;

  // Najpierw tanie reguły planera, żeby wspólny filtr dostał tylko pozycje możliwe tego dnia.
  // Kolejność nie ma wpływu na wynik, bo pozycja i tak musi spełnić wszystkie reguły.
  const excluded = new Set(excludeIds);
  const selected = selectedIds.length > 0 ? new Set(selectedIds) : null;
  const readTiming = createTimingReader(params.date, day.window);
  const possible = new Map();
  for (const activity of activities) {
    if (!isPoint(activity) || excluded.has(activity.id)) continue;
    if (selected && !selected.has(activity.id)) continue;
    if (unknownCostIds && activityCost(activity) === null && !unknownCostIds.includes(activity.id)) continue;
    const timing = readTiming(activity);
    if (timing) possible.set(activity.id, { activity, timing });
  }

  const listed = [...possible.values()].map(({ activity }) => activity);
  const available = filterActivities(listed, params, { now, interestMode: 'boost' });
  const interests = matchInterests(available, params, now);
  day.candidates = available
    .map(({ id }, index) => {
      const { activity, timing } = possible.get(id);
      return { ...describe(activity), ...timing, index, interests: interests.get(id) ?? [] };
    })
    .filter((candidate) => isAllowed([candidate], day) && schedule([candidate], day));
  return day;
}

function describe(activity) {
  const cost = activityCost(activity);
  return {
    activity,
    // W górę, żeby zaokrąglenie nigdy nie zaniżyło kosztu.
    cost: cost === null ? null : Math.ceil(cost * 100 - 1e-6),
    titleKey: nameKey(activity.title),
    venueKey: nameKey(activity.venueName),
    pointKey: `${activity.lat},${activity.lon}`,
    pinned: false,
  };
}

/** Pyta wspólny filtr o każde zainteresowanie osobno, więc reguła dopasowania jest tylko w nim. */
function matchInterests(activities, params, now) {
  const matches = new Map();
  for (const interest of params.interests) {
    for (const { id } of filterActivities(activities, { ...params, interests: [interest] }, { now })) {
      matches.set(id, [...(matches.get(id) ?? []), interest]);
    }
  }
  return matches;
}

/** Odcinki liczymy raz, bo wyszukiwanie pyta o te same pary wiele razy. */
function createLegs(params) {
  const none = { mode: 'walk', minutes: 0, distanceKm: 0, ms: 0 };
  const legs = new Map();
  return (from, to) => {
    const origin = from ? from.activity : params.start;
    if (!origin) return none;
    const fromIndex = from ? from.index + 1 : 0;
    let row = legs.get(fromIndex);
    if (!row) legs.set(fromIndex, row = new Map());
    let leg = row.get(to.index);
    if (!leg) {
      const travel = estimateTravel(origin, to.activity, params);
      leg = { ...travel, ms: travel.minutes * MINUTE_MS };
      row.set(to.index, leg);
    }
    return leg;
  };
}

/**
 * Zwraca funkcję, która ustala, kiedy można zaplanować pozycję (`null` = wcale).
 * Używa tylko godzin podanych w źródle:
 * - wydarzenie z godziną zajmuje dokładnie `start`–`end` (bez końca: 90 min), musi się
 *   jeszcze nie zacząć i skończyć przed końcem okna;
 * - miejsce stałe, wydarzenie bez godziny oraz wydarzenie dłuższe niż doba są dostępne tylko
 *   w podanych godzinach otwarcia. Nie łączymy sąsiednich przedziałów;
 * - to samo dotyczy kolejnych dni wydarzenia, które ma `start`, późniejsze `dateEnd` i nie ma
 *   `end`. W dniu `start` liczy się sama godzina rozpoczęcia.
 */
function createTimingReader(date, window) {
  const toMs = createMinuteReader(date);

  const fixed = (start, end) => {
    const finish = end ?? start + ASSUMED_DURATION;
    if (finish <= start || start < window.start || finish > window.end) return null;
    return {
      fixed: { start, end: finish, estimated: end === null },
      intervals: [],
      stay: finish - start,
      earliestEnd: finish,
      latestStart: start,
    };
  };

  const visits = ({ openingHours, kind, dateStart }, limits) => {
    // Pierwszego dnia wydarzenia nie liczymy nocnych godzin z dnia poprzedniego.
    const hours = kind === 'event' && dateStart === date
      ? openingHours?.filter(({ day }) => day === weekday(date))
      : openingHours;
    return visitTiming(openIntervals(hours ?? null, date).flatMap(({ start, end }) => {
      const open = toMs(start, 'later');
      const close = toMs(end, 'earlier');
      if (open === null || close === null) return [];
      return [{
        start: Math.max(open, window.start, limits.start),
        end: Math.min(close, window.end, limits.end),
      }];
    }));
  };

  return (activity) => {
    const anyTime = { start: -Infinity, end: Infinity };
    if (activity.kind === 'place' || activity.start === null) return visits(activity, anyTime);

    const start = parseIso(activity.start);
    const end = activity.end === null ? null : parseIso(activity.end);
    if (end !== null && end - start > DAY_MS) return visits(activity, { start, end });
    const isLaterDay = end === null && activity.dateEnd !== null && activity.dateStart < date;
    return isLaterDay ? visits(activity, anyTime) : fixed(start, end);
  };
}

/** @returns {Pick<Candidate, 'fixed' | 'intervals' | 'stay' | 'earliestEnd' | 'latestStart'> | null} */
function visitTiming(all, stay = STAYS[0]) {
  const intervals = all.filter(({ start, end }) => end - start >= stay);
  if (intervals.length === 0) return null;
  return {
    fixed: null,
    intervals,
    stay,
    earliestEnd: Math.min(...intervals.map(({ start }) => start)) + stay,
    latestStart: Math.max(...intervals.map(({ end }) => end)) - stay,
  };
}

/**
 * Minuty od północy → chwila. Godzina, która przy zmianie czasu nie istnieje, daje `null`.
 * Przy powtórzonej godzinie otwarcie liczymy później, a zamknięcie wcześniej, żeby nikogo
 * nie wysłać do zamkniętego miejsca.
 */
function createMinuteReader(date) {
  const known = new Map();
  return (minutes, fold) => {
    const key = `${minutes} ${fold}`;
    if (!known.has(key)) {
      const day = addDays(date, Math.floor(minutes / DAY_MINUTES));
      known.set(key, localToMs(day, minutesToTime(minutes % DAY_MINUTES), { fold }));
    }
    return known.get(key);
  };
}

/**
 * Ten sam pobyt, ale w dokładnie takim terminie jak w poprzednim planie.
 * Wydarzenia z godziną zwraca bez zmian.
 *
 * @param {Candidate} candidate
 * @param {{ start: number, end: number }} step
 * @returns {Candidate}
 */
export function pinVisit(candidate, { start, end }) {
  return candidate.fixed
    ? candidate
    : { ...candidate, ...visitTiming([{ start, end }], end - start), pinned: true };
}

/**
 * Zawęża godziny, w których można przyjść. Wydarzenia z godziną zwraca bez zmian.
 *
 * @param {Candidate} candidate
 * @param {{ start: number, end: number }} limits
 * @returns {Candidate | null} `null`, gdy pobyt się już nie mieści
 */
export function limitVisits(candidate, limits) {
  if (candidate.fixed) return candidate;
  const timing = visitTiming(candidate.intervals.map(({ start, end }) => ({
    start: Math.max(start, limits.start), end: Math.min(end, limits.end),
  })));
  return timing && { ...candidate, ...timing };
}
