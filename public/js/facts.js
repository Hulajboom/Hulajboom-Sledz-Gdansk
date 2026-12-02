/**
 * Zamienia fakty z rekordu na teksty karty. Czyste funkcje: brak danych pokazujemy jako
 * „brak danych” i niczego nie zgadujemy.
 */
import {
  addDays, formatDays, formatTime, formatWeekday, listDays, parseInstant, toWarsaw, weekdayOf,
} from './dates.js';
import { formatKm, formatPrice, formatPriceRange, translate } from './i18n.js';
import { isPoint, lastDay } from './query.js';

/** @typedef {import('../../server/core/normalize.js').Activity & { distanceKm: number | null, walkMin: number | null }} Activity */

export const ACCESS_FIELDS = ['stepFree', 'elevator', 'accessibleToilet', 'inductionLoop'];
/** Wartości `audience`, które mają tłumaczenie. Inne pokazujemy tak, jak podaje źródło. */
export const AUDIENCES = {
  dzieci: 'children',
  'młodzież': 'youth',
  'dorośli': 'adults',
  seniorzy: 'seniors',
  rodzice: 'parents',
  rodziny: 'families',
};

const WEEK_DAYS = 7;

/**
 * Termin wydarzenia. Dla miejsc stałych `null`, bo mają tylko godziny otwarcia.
 *
 * @param {Activity} activity
 * @param {string} lang
 * @param {string} today
 * @returns {string | null}
 */
export function whenText(activity, lang, today) {
  const { kind, dateStart, dateEnd, openingHours } = activity;
  if (kind === 'place') return null;
  const t = (key, params) => translate(lang, key, params);
  const days = (date, dateTo = null, weekday = 'short') => formatDays({ date, dateTo }, lang, { today, weekday });

  const start = parseInstant(activity.start);
  const end = parseInstant(activity.end);
  if (start !== null) {
    const startDay = toWarsaw(start).date;
    const from = `${days(startDay)}, ${formatTime(start, lang)}`;
    if (end !== null) {
      const endDay = toWarsaw(end).date;
      return endDay === startDay
        ? `${from}–${formatTime(end, lang)}`
        : `${from} – ${days(endDay)}, ${formatTime(end, lang)}`;
    }
    if (dateEnd > startDay) return t('when.fromTo', { from, to: days(dateEnd) });
    return t('when.startsAt', { day: days(startDay), time: formatTime(start, lang) });
  }

  if (dateStart) {
    const isRange = dateEnd > dateStart;
    const text = days(dateStart, isRange ? dateEnd : null);
    if (openingHours) return text;
    return t(isRange ? 'when.noTimes' : 'when.noTime', { days: text });
  }
  return dateEnd ? t('when.until', { day: days(dateEnd) }) : t('fact.noData');
}

/** Godziny otwarcia jednego dnia, razem z nocnymi godzinami z poprzedniego dnia. */
function hoursOfDay(openingHours, date, lang) {
  const weekday = weekdayOf(date);
  const previous = weekdayOf(addDays(date, -1));
  const isOvernight = ({ open, close }) => close !== '24:00' && close !== '00:00' && close < open;

  const night = openingHours
    .filter((hours) => hours.day === previous && isOvernight(hours))
    .map(({ close }) => `00:00–${close}`);
  const own = openingHours.filter(({ day }) => day === weekday).map((hours) => {
    const text = `${hours.open}–${hours.close === '00:00' ? '24:00' : hours.close}`;
    return isOvernight(hours) ? translate(lang, 'hours.nextDay', { hours: text }) : text;
  });
  return [...night, ...own].join(', ') || null;
}

/**
 * Godziny otwarcia w szukanych dniach. Dzień bez godzin w źródle to „brak danych”, bo nie
 * wiemy, czy miejsce jest wtedy zamknięte.
 *
 * @param {Activity} activity
 * @param {string} lang
 * @param {{ range: import('./dates.js').DayRange, today: string }} search
 * @returns {string | null} `null`, gdy to wydarzenie bez godzin otwarcia albo poza zakresem dni
 */
export function hoursText({ kind, openingHours, dateStart, dateEnd }, lang, { range, today }) {
  const t = (key, params) => translate(lang, key, params);
  if (!openingHours) return kind === 'place' ? t('hours.label', { hours: t('fact.noData') }) : null;

  let from = range.date < today ? today : range.date;
  let to = lastDay(range);
  if (kind !== 'place' && dateStart) {
    const eventEnd = dateEnd ?? dateStart;
    if (dateStart > from) from = dateStart;
    if (eventEnd < to) to = eventEnd;
  }
  const days = listDays(from, to).slice(0, WEEK_DAYS);
  if (days.length === 0) return null;

  // Kolejne dni z takimi samymi godzinami łączymy: „śr.–pt. 12:00–20:00”.
  const groups = [];
  for (const day of days) {
    const hours = hoursOfDay(openingHours, day, lang) ?? t('fact.noData');
    const last = groups.at(-1);
    if (last?.hours === hours) last.to = day;
    else groups.push({ from: day, to: day, hours });
  }
  const text = groups.map((group) => {
    const first = formatWeekday(group.from, lang);
    return `${group.from === group.to ? first : `${first}–${formatWeekday(group.to, lang)}`} ${group.hours}`;
  }).join('; ');
  return t('hours.label', { hours: text });
}

/** Zero bez `free: true` (np. „od 0 zł”) to nieznana cena, a nie darmowe wydarzenie. */
function knownAmount(value) {
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** @param {Activity['price']} price @param {string} lang @returns {string} */
export function priceText({ free, min, max }, lang) {
  const t = (key, params) => translate(lang, key, params);
  if (free === true) return t('price.free');

  const low = knownAmount(min);
  const high = knownAmount(max);
  if (low !== null && high !== null) {
    const [from, to] = low <= high ? [low, high] : [high, low];
    return from === to
      ? formatPrice(from, lang)
      : formatPriceRange(from, to, lang);
  }
  if (low !== null) return t('price.from', { amount: formatPrice(low, lang) });
  if (high !== null) return t('price.upTo', { amount: formatPrice(high, lang) });
  return t(free === false ? 'price.paidUnknown' : 'fact.noData');
}

/**
 * Czy obok ceny pokazać tekst ze źródła. Tak, gdy kwota jest nieznana albo sama mogłaby
 * wprowadzić w błąd: nie wiadomo, czy wydarzenie jest płatne, dolna kwota to zero, kwoty są
 * odwrócone albo przeczą temu, że wydarzenie jest bezpłatne.
 *
 * @param {Activity['price']} price
 * @returns {boolean}
 */
export function needsRawPrice({ free, min, max, raw }) {
  if (!raw) return false;
  if (free === true) return knownAmount(min) !== null || knownAmount(max) !== null;
  const isKnown = knownAmount(min) !== null || knownAmount(max) !== null;
  return !isKnown || free !== false || min === 0 || max === 0 || (max !== null && min > max);
}

/**
 * @param {Pick<Activity, 'distanceKm' | 'walkMin'>} activity
 * @param {string} lang
 * @param {boolean} hasStart
 * @returns {string}
 */
export function distanceText({ distanceKm, walkMin }, lang, hasStart) {
  if (!hasStart) return translate(lang, 'distance.noStart');
  const parts = [
    Number.isFinite(distanceKm) && formatKm(distanceKm, lang),
    Number.isFinite(walkMin) && translate(lang, 'distance.walk', { minutes: walkMin }),
  ].filter(Boolean);
  return parts.join(', ') || translate(lang, 'fact.noData');
}

/** @param {boolean | null} value @param {string} lang @returns {string} */
export function yesNoText(value, lang) {
  if (value === true) return translate(lang, 'fact.yes');
  return translate(lang, value === false ? 'fact.no' : 'fact.noData');
}

/** Separatory, którymi źródła doklejają do nazwy cykl, rodzaj wydarzenia albo organizatora. */
const TITLE_PARTS = /\s+[|–—]\s+/;

/**
 * Krótka nazwa na kartę: pierwszy człon prawdziwego tytułu, do pierwszego „ | ” albo „ – ”.
 * Niczego nie dopisujemy ani nie zmieniamy, więc to zawsze fragment tytułu ze źródła.
 * `null`, gdy tytuł nie ma członów i krótka nazwa byłaby taka sama jak pełna.
 *
 * @param {string} title
 * @returns {string | null}
 */
export function shortTitle(title) {
  if (typeof title !== 'string') return null;
  const full = title.trim();
  const [first] = full.split(TITLE_PARTS);
  const short = first.trim();
  return short && short !== full ? short : null;
}

/** Domyślna długość krótkiego opisu w kafelku mapy. */
export const SHORT_DESCRIPTION_MAX = 160;
/**
 * Koniec zdania: kropka, wykrzyknik, pytajnik albo wielokropek przed spacją i wielką literą.
 * Cyfra po kropce nie kończy zdania („ok. 18:00”, „godz. 19”).
 */
const SENTENCE_END = /[.!?…](?=\s+[\p{Lu}„"(])/u;

/**
 * Krótki opis do kafelka: pierwsze zdanie opisu ze źródła, najwyżej `max` znaków, ucięte na
 * granicy słowa z „…”. Niczego nie dopisujemy ani nie streszczamy: to zawsze początek tekstu
 * ze źródła (wstawiany tylko jako tekst, więc znaczniki HTML zostają zwykłymi znakami).
 *
 * @param {unknown} description
 * @param {number} [max]
 * @returns {string | null} `null`, gdy opisu nie ma
 */
export function shortDescription(description, max = SHORT_DESCRIPTION_MAX) {
  if (typeof description !== 'string') return null;
  const text = description.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const end = text.search(SENTENCE_END);
  const sentence = end === -1 ? text : text.slice(0, end + 1);
  if (sentence.length <= max) return sentence;
  const cut = sentence.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  const words = space > 0 ? cut.slice(0, space) : cut;
  return `${words.replace(/[\s,;:–—-]+$/u, '')}…`;
}

/** Dzielnicę pokazujemy tylko wtedy, gdy nie ma jej już w nazwie miejsca ani w adresie. */
export function extraDistrict({ venueName, address, district }) {
  if (!district) return null;
  const place = `${venueName ?? ''} ${address ?? ''}`.toLocaleLowerCase('pl');
  return place.includes(district.toLocaleLowerCase('pl')) ? null : district;
}

/**
 * Numer do linku `tel:`: same cyfry i ewentualny plus na początku.
 * @param {string | null} phone
 * @returns {string | null}
 */
export function telHref(phone) {
  const digits = phone?.replace(/\D/g, '');
  return digits ? `tel:${phone.trim().startsWith('+') ? '+' : ''}${digits}` : null;
}

/**
 * Adres linku z danych.
 * @param {unknown} url
 * @returns {string | null} `null`, gdy to nie jest poprawny adres http(s)
 */
export function safeHref(url) {
  if (typeof url !== 'string' || !URL.canParse(url)) return null;
  const { protocol, href } = new URL(url);
  return protocol === 'http:' || protocol === 'https:' ? href : null;
}

/** @param {Activity} activity @returns {boolean} czy pozycję można pokazać na mapie */
export function hasPoint(activity) {
  return isPoint(activity);
}

/**
 * Kolejność w panelu z listą: najpierw pozycje z punktem na mapie (w kolejności wyników),
 * na końcu te bez miejsca na mapie.
 * @template {Activity} T
 * @param {T[]} items
 * @returns {T[]}
 */
export function pointsFirst(items) {
  return [...items.filter(hasPoint), ...items.filter((item) => !hasPoint(item))];
}
