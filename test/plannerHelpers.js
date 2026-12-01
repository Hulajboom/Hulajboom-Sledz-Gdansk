/** Dane i pomoc dla testów planera. Wszystkie rekordy są zmyślone i nie mogą trafić do API. */
import { CATEGORIES } from '../server/core/normalize.js';
import { validateParams } from '../server/core/params.js';
import { WEATHER_SOURCE } from '../server/core/weather.js';
import { makeActivity, makeTimed } from './helpers.js';

export const NOW = new Date('2026-12-01T10:00:00Z'); // wtorek, 11:00 w Warszawie
export const DAY = '2026-12-05'; // sobota
/** Przybliżony punkt na Zaspie; w testach liczą się tylko odległości. */
export const START = { label: 'Zaspa', lat: 54.39, lon: 18.6 };

export const at = (time, date = DAY) => `${date}T${time}:00+01:00`;
/** Punkt na północ od startu. Jeden stopień szerokości to 111,195 km. */
export const north = (km, from = START) => ({ lat: from.lat + km / 111.19492664455873, lon: from.lon });
export const params = (changes = {}, now = NOW) => validateParams({ date: DAY, start: START, ...changes }, { now });

export const FREE = { free: true, min: 0, max: 0 };
export const paid = (max) => ({ free: false, min: max, max });

/** Wydarzenie z godziną w punkcie startu. Inne miejsca podaj przez `north(km)`. */
export function event(id, start, end = null, changes = {}) {
  return makeTimed(at(start), end && at(end), {
    id, title: `Wydarzenie ${id}`, lat: START.lat, lon: START.lon, price: FREE, ...changes,
  });
}

/** Miejsce stałe otwarte w sobotę. */
export function place(id, open, close, changes = {}) {
  return makeActivity({
    id, kind: 'place', title: `Miejsce ${id}`, dateStart: null, lat: START.lat, lon: START.lon, price: FREE,
    openingHours: [{ day: 6, open, close }], ...changes,
  });
}

export function weather(rainRisk, changes = {}) {
  return {
    date: DAY,
    hours: [],
    rainRisk,
    rainFrom: rainRisk ? '15:00' : null,
    source: WEATHER_SOURCE,
    message: rainRisk === null ? { code: 'WEATHER_UNAVAILABLE', data: {} } : null,
    ...changes,
  };
}

export const time = (iso) => iso.slice(11, 16);
export const ids = ({ items }) => items.filter(({ type }) => type === 'activity').map(({ id }) => id);
export const codes = (messages) => messages.map(({ code }) => code);
export const find = (messages, code) => messages.find((message) => message.code === code)?.data;

/** Czytelna oś czasu, np. `12:00-12:20 walk`. */
export function timeline({ items }) {
  return items.map((item) => {
    const label = item.type === 'activity' ? item.id : item.mode ?? item.kind;
    return `${time(item.start)}-${time(item.end)} ${label}`;
  });
}

/** Przykład z regulaminu: Zaspa, 12–20, do 50 zł, muzyka i ruch. */
export const regulationParams = () => params({
  from: '12:00', to: '20:00', budget: 50, interests: ['muzyka', 'sport_ruch'],
});

export const regulationActivities = () => [
  event('gimnastyka', '12:30', '13:30', {
    title: 'Gimnastyka', category: 'sport_ruch', venueName: 'Klub na Zaspie', indoor: false, price: paid(10), ...north(0.8),
  }),
  event('koncert', '18:00', '19:30', {
    title: 'Koncert', category: 'muzyka', venueName: 'Sala koncertowa', indoor: true, price: paid(35), ...north(-5),
  }),
  event('drogi-koncert', '18:00', '19:45', {
    title: 'Drogi koncert', category: 'muzyka', venueName: 'Duża sala', indoor: true, price: paid(120), ...north(-5.2),
  }),
  event('warsztaty', '15:30', '17:00', {
    title: 'Warsztaty', category: 'warsztaty', venueName: 'Pracownia', indoor: true, price: FREE, ...north(-4.8),
  }),
  place('biblioteka', '10:00', '18:00', { title: 'Biblioteka', indoor: true, ...north(-4.5) }),
];

/** Generator liczb losowych z ustalonym ziarnem (mulberry32). */
export function makeRandom(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min, max) => min + Math.floor(next() * (max - min + 1));
  return {
    int,
    chance: (probability) => next() < probability,
    pick: (list) => list[int(0, list.length - 1)],
    shuffle(list) {
      const result = [...list];
      for (let i = result.length - 1; i > 0; i -= 1) {
        const j = int(0, i);
        [result[i], result[j]] = [result[j], result[i]];
      }
      return result;
    },
  };
}

const clock = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Losowa aktywność 4–6 grudnia 2026, także z brakami danych, nocnymi godzinami i wielodniowa. */
export function randomActivity(random, index) {
  const date = random.pick(['2026-12-04', DAY, DAY, '2026-12-06']);
  const spot = { lat: 54.34 + random.int(0, 12) / 100, lon: 18.55 + random.int(0, 12) / 100 };
  const base = {
    id: `a${index}`,
    title: random.chance(0.2) ? `Powtórka ${random.int(1, 3)}` : `Tytuł ${index}`,
    venueName: random.chance(0.3) ? null : `Miejsce ${random.int(1, 8)}`,
    category: random.pick(random.chance(0.6) ? ['muzyka', 'sport_ruch', 'film'] : CATEGORIES),
    audience: random.chance(0.1) ? ['dzieci'] : [],
    indoor: random.pick([true, false, null]),
    price: random.pick([FREE, FREE, {}, { min: 0 }, paid(random.int(1, 60)), paid(random.int(100, 4000) / 100), { min: 5, max: 20 }]),
    access: random.pick([{}, {}, { stepFree: true, sourceUrl: 'https://a.example/d' }, { stepFree: false, sourceUrl: 'https://a.example/d' }]),
    source: { url: `https://a.example/${index}` },
    ...(random.chance(0.1) ? {} : spot),
  };
  const openingHours = () => Array.from({ length: random.int(1, 4) }, () => {
    const open = random.int(0, 23) * 60 + random.pick([0, 30]);
    const close = (open + random.int(1, 20) * 30) % 1440;
    return { day: random.pick([4, 5, 6, 0]), open: clock(open), close: close === 0 ? '24:00' : clock(close) };
  });

  const kind = random.pick(['timed', 'timed', 'timed', 'place', 'days', 'long', 'launch']);
  if (kind === 'place') {
    return makeActivity({ ...base, kind: 'place', dateStart: null, openingHours: random.chance(0.15) ? null : openingHours() });
  }
  if (kind === 'days') {
    return makeActivity({
      ...base,
      dateStart: random.pick([null, '2026-11-01', date]),
      dateEnd: random.pick([null, '2026-12-20']),
      openingHours: random.chance(0.5) ? openingHours() : null,
    });
  }
  if (kind === 'long') {
    return makeTimed(at('10:00', '2026-12-03'), at('18:00', '2026-12-20'), {
      ...base, openingHours: random.chance(0.7) ? openingHours() : null,
    });
  }
  const start = random.int(0, 287) * 5;
  if (kind === 'launch') {
    return makeTimed(at(clock(start), date), null, { ...base, dateEnd: '2026-12-20', openingHours: random.chance(0.6) ? openingHours() : null });
  }
  const end = Date.parse(at(clock(start), date)) + random.pick([15, 30, 45, 60, 90, 120, 210, 300]) * 60_000;
  const endIso = `${new Date(end + 3_600_000).toISOString().slice(0, 19)}+01:00`;
  return makeTimed(at(clock(start), date), random.chance(0.3) ? null : endIso, base);
}

export function randomParams(random, now) {
  const fromHour = random.int(0, 20);
  const to = random.chance(0.25) ? '23:59' : clock(Math.min(fromHour * 60 + random.int(1, 14) * 60, 1439));
  return validateParams({
    date: random.pick(['2026-12-04', DAY, DAY, '2026-12-06']),
    dateTo: random.chance(0.15) ? '2026-12-06' : null,
    from: clock(fromHour * 60 + random.pick([0, 0, 15])),
    to: to <= clock(fromHour * 60 + 15) ? '23:59' : to,
    start: random.chance(0.8) ? { label: random.pick([null, 'Dom']), lat: 54.34 + random.int(0, 12) / 100, lon: 18.55 + random.int(0, 12) / 100 } : null,
    budget: random.pick([null, 0, 10, 25.5, 50, 100]),
    interests: random.pick([[], ['muzyka'], ['muzyka', 'sport_ruch'], ['rodzina_dzieci', 'film', 'teatr'], [...CATEGORIES]]),
    speedKmh: random.pick([4.5, 3]),
    maxWalkMin: random.pick([null, null, 0, 10, 40]),
    maxKm: random.pick([null, null, 1, 3, 8]),
    stepFree: random.chance(0.3),
    indoorOnly: random.chance(0.2),
  }, { now });
}

const MINUTE = 60_000;

/**
 * Niezależnie sprawdza plan. Celowo nie korzysta z kodu planera ani z modułów czasu
 * i odległości. Działa tylko dla dat w czasie zimowym (+01:00).
 *
 * @returns {string[]} lista błędów; pusta oznacza poprawny plan
 */
export function checkPlan(plan, {
  activities, params: query, now, excludeIds = [], indoorOnly = query.indoorOnly,
}) {
  const errors = [];
  const check = (ok, message) => { if (!ok) errors.push(message); };
  const minutesOf = (text) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));
  const midnight = Date.parse(`${query.date}T00:00:00+01:00`);
  const windowStart = Math.max(midnight + minutesOf(query.from) * MINUTE, now.getTime());
  const windowEnd = midnight + (query.to === '23:59' ? 1440 : minutesOf(query.to)) * MINUTE;
  const items = plan.items.map((item) => ({
    ...item, startMs: Date.parse(item.start), endMs: Date.parse(item.end),
  }));

  check(query.dateTo === null, 'plan nie dotyczy jednego dnia');
  items.forEach((item, index) => {
    check(item.start.endsWith('+01:00') && item.end.endsWith('+01:00'), 'zła strefa czasowa');
    check(item.startMs < item.endMs, 'pusty albo odwrócony element');
    check(item.startMs >= windowStart && item.endMs <= windowEnd, 'element poza oknem');
    const next = items[index + 1];
    if (!next) return;
    check(item.endMs >= next.startMs, 'luka na osi czasu');
    check(item.endMs <= next.startMs, 'elementy się nakładają');
    check(item.kind !== 'buffer' || next.kind !== 'buffer', 'dwa wolne czasy obok siebie');
  });
  if (items.length > 0) {
    check(items[0].type !== 'break', 'plan zaczyna się od przerwy');
    check(items.at(-1).type === 'activity', 'plan nie kończy się aktywnością');
  }

  const visits = items.filter(({ type }) => type === 'activity');
  for (const visit of visits) checkVisit(visit, { activities, query, excludeIds, indoorOnly, midnight, check });
  checkSet(visits, plan, query, check);
  visits.forEach((visit, index) => {
    const previous = visits[index - 1] ?? null;
    const gap = items.slice(previous ? items.indexOf(previous) + 1 : 0, items.indexOf(visit));
    checkGap({ visit, previous, gap, windowStart, query, check });
  });
  checkMeals(items, visits, check);
  return errors;
}

function checkVisit(visit, { activities, query, excludeIds, indoorOnly, midnight, check }) {
  const { activity } = visit;
  const source = activities.find(({ id }) => id === visit.id);
  check(JSON.stringify(source) === JSON.stringify(activity), 'aktywność różni się od danych');
  check(!excludeIds.includes(visit.id), 'wykluczona aktywność');
  check(Number.isFinite(activity.lat) && Number.isFinite(activity.lon), 'brak współrzędnych');
  check(!query.stepFree || activity.access.stepFree !== false, 'stepFree: false');
  check(!indoorOnly || activity.indoor === true, 'aktywność nie jest pod dachem');
  if (query.start && query.maxKm !== null) {
    check(kilometres(query.start, activity) <= query.maxKm + 1e-9, 'aktywność dalej niż maxKm');
  }

  const start = activity.start === null ? null : Date.parse(activity.start);
  const end = activity.end === null ? null : Date.parse(activity.end);
  const isLong = end !== null && end - start > 1440 * MINUTE;
  if (!visit.flexible) {
    check(activity.kind === 'event' && start === visit.startMs && !isLong, 'zły początek wydarzenia');
    check(visit.endMs === (end ?? start + 90 * MINUTE), 'zły koniec wydarzenia');
    check(visit.endEstimated === (end === null), 'złe endEstimated');
    return;
  }

  const duration = visit.endMs - visit.startMs;
  check(visit.endEstimated === false, 'złe endEstimated');
  check(duration >= 60 * MINUTE && duration <= 90 * MINUTE, 'zła długość wizyty');
  if (activity.kind === 'event') {
    const { dateStart, dateEnd } = activity;
    const isLaterDay = start !== null && end === null && dateEnd !== null && dateStart < query.date;
    check(start === null || isLong || isLaterDay, 'wydarzenie z godziną potraktowane jak miejsce');
    check(dateStart !== null && dateStart <= query.date && query.date <= (dateEnd ?? dateStart), 'zły dzień wydarzenia');
    if (isLong) check(visit.startMs >= start && visit.endMs <= end, 'wizyta poza terminem wydarzenia');
  }
  check(isOpenDuring(visit, query.date, midnight), 'miejsce zamknięte podczas wizyty');
}

/** Szuka przedziału z tego dnia albo nocnego z poprzedniego, który obejmuje całą wizytę. */
function isOpenDuring({ activity, startMs, endMs }, date, midnight) {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const isFirstDay = activity.kind === 'event' && activity.dateStart === date;
  return (activity.openingHours ?? []).some(({ day, open, close }) => {
    const [opens, closes] = [open, close].map((text) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3)));
    const daysAgo = (weekday - day + 7) % 7;
    if (daysAgo > 1 || (daysAgo === 1 && isFirstDay)) return false;
    const base = midnight - daysAgo * 1440 * MINUTE;
    const closing = closes < opens ? closes + 1440 : closes;
    return base + opens * MINUTE <= startMs && endMs <= base + closing * MINUTE;
  });
}

function checkSet(visits, plan, { budget }, check) {
  let total = 0;
  let unknown = 0;
  for (const { activity: { price }, cost } of visits) {
    const highest = price.max === null ? price.min : price.max;
    const known = highest === 0 ? null : highest;
    const expected = price.free === true ? 0 : known;
    check(cost === expected, 'zły koszt');
    if (expected === null) unknown += 1;
    else total += Math.round(expected * 100);
    check(budget !== 0 || price.free === true, 'płatna pozycja przy budżecie 0');
  }
  check(unknown <= 1, 'więcej niż jedna nieznana cena');
  check(plan.unknownCostCount === unknown, 'zła liczba nieznanych cen');
  check(Math.round(plan.totalKnownCost * 100) === total, 'zła suma kosztów');
  check(budget === null || total <= Math.round(budget * 100), 'przekroczony budżet');
  check((unknown > 0) === plan.warnings.some(({ code }) => code === 'UNKNOWN_PRICE'), 'zły UNKNOWN_PRICE');

  check(visits.length <= 4, 'za dużo punktów');
  check(visits.filter(({ activity }) => activity.kind === 'place').length <= 2, 'za dużo miejsc stałych');
  visits.forEach(({ activity: a }, index) => {
    for (const { activity: b } of visits.slice(index + 1)) {
      const sameVenue = (a.venueName !== null && a.venueName === b.venueName) || (a.lat === b.lat && a.lon === b.lon);
      check(a.id !== b.id, 'powtórzona aktywność');
      check(a.title !== b.title || !sameVenue, 'powtórzony tytuł w tym samym miejscu');
    }
  });
}

function checkGap({ visit, previous, gap, windowStart, query, check }) {
  const early = (visit.flexible ? 0 : 5) * MINUTE;
  const origin = previous?.activity ?? query.start;
  const expected = origin ? journey(origin, visit.activity, query) : { minutes: 0 };
  const travels = gap.filter(({ type }) => type === 'travel');
  check(travels.length === (expected.minutes > 0 ? 1 : 0), 'zła liczba dojazdów');

  for (const travel of travels) {
    const minutes = (travel.endMs - travel.startMs) / MINUTE;
    check(minutes === expected.minutes && travel.minutes === expected.minutes, 'zły czas dojazdu');
    check(travel.mode === expected.mode && travel.estimated === true, 'zły rodzaj dojazdu');
    check(Math.abs(travel.distanceKm - expected.km) < 0.006, 'zła odległość');
    const to = visit.activity;
    const url = 'https://www.google.com/maps/dir/?api=1'
      + `&origin=${origin.lat},${origin.lon}&destination=${to.lat},${to.lon}&travelmode=transit`;
    check(travel.transitUrl === (travel.mode === 'transit' ? url : null), 'zły link');
    check(travel.from.lat === origin.lat && travel.from.lon === origin.lon, 'zły początek dojazdu');
    check(travel.to.lat === to.lat && travel.to.lon === to.lon, 'zły koniec dojazdu');
    check(visit.startMs - travel.endMs >= early, 'za późne dotarcie');
  }

  if (!previous) {
    check(visit.startMs - windowStart >= expected.minutes * MINUTE + early, 'za mało czasu na pierwszy dojazd');
    return;
  }
  const free = gap.filter(({ kind }) => kind === 'buffer').reduce((sum, { startMs, endMs }) => sum + endMs - startMs, 0);
  check(free >= 15 * MINUTE + early, 'za krótka przerwa');
}

/** Reguły posiłków zapisane od nowa, na podstawie gotowej osi czasu. */
function checkMeals(items, visits, check) {
  if (items.length === 0) return;
  const planEnd = items.at(-1).endMs;
  let since = items[0].startMs;

  for (const meal of items.filter(({ kind }) => kind === 'meal')) {
    const due = since + 180 * MINUTE;
    const next = visits.find(({ startMs }) => startMs >= meal.endMs);
    check(meal.endMs - meal.startMs === 45 * MINUTE, 'zła długość posiłku');
    check(next && visits.some(({ endMs }) => endMs <= meal.startMs), 'posiłek nie jest między punktami');
    check(meal.startMs - since >= 60 * MINUTE, 'posiłek za wcześnie');
    check(meal.startMs > due - 15 * MINUTE || next?.endMs > due, 'posiłek przed porą bez powodu');
    const overdue = visits.find(({ endMs }) => endMs >= due && endMs < meal.startMs);
    check(!overdue, 'posiłek nie jest zaraz po punkcie, w którym minęła pora');
    since = meal.endMs;
  }

  const due = since + 180 * MINUTE;
  const [previous, last] = visits.slice(-2);
  if (!last) return;
  const rest = planEnd - Math.max(due, previous.endMs);
  const latestMeal = last.startMs - (15 + (last.flexible ? 0 : 5) + 45) * MINUTE;
  check(rest < 120 * MINUTE || latestMeal < since + 60 * MINUTE, 'brak obowiązkowego posiłku');
}

/** Cięciwa między punktami na kuli zamiast wzoru haversine. */
function kilometres(a, b) {
  const vector = ({ lat, lon }) => {
    const [phi, lambda] = [(lat * Math.PI) / 180, (lon * Math.PI) / 180];
    return [Math.cos(phi) * Math.cos(lambda), Math.cos(phi) * Math.sin(lambda), Math.sin(phi)];
  };
  const [p, q] = [vector(a), vector(b)];
  return 2 * 6371 * Math.asin(Math.min(1, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / 2));
}

function journey(from, to, { speedKmh, maxWalkMin }) {
  const km = kilometres(from, to);
  const toFives = (minutes) => 5 * Math.ceil(minutes / 5 - 1e-7);
  const walk = toFives((km * 1.3 * 60) / speedKmh);
  if (walk <= Math.min(25, maxWalkMin ?? 25)) return { km, minutes: walk, mode: 'walk' };
  return { km, minutes: toFives(10 + (km * 1.3 * 60) / 18), mode: 'transit' };
}
