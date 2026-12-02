/**
 * Zapisane wydarzenia i plik .ics. Czyste funkcje, bez DOM-u i zapisu. Zapisujemy tylko pola
 * ze źródła, więc brak godziny albo miejsca zostaje brakiem także w pliku.
 */
import { addDays, isValidDate, parseInstant, toWarsaw } from './dates.js';
import { safeHref } from './facts.js';

const TEXT_FIELDS = ['venueName', 'address', 'start', 'end', 'dateStart', 'dateEnd'];
const LINE_BYTES = 75;

/**
 * @typedef {object} SavedEvent
 * @property {string} id
 * @property {string} title
 * @property {'event'} kind
 * @property {string | null} venueName
 * @property {string | null} address
 * @property {string | null} start
 * @property {string | null} end
 * @property {string | null} dateStart
 * @property {string | null} dateEnd
 * @property {null} openingHours
 * @property {{ name: string, url: string }} source
 * @property {string} savedOn dzień zapisania
 */

/** Pierwszy dzień wydarzenia albo `null`. @param {Pick<SavedEvent, 'start' | 'dateStart' | 'dateEnd'>} event */
export function firstDay({ start, dateStart, dateEnd }) {
  const instant = parseInstant(start);
  return instant === null ? dateStart ?? dateEnd ?? null : toWarsaw(instant).date;
}

/** Ostatni dzień wydarzenia albo `null`. @param {SavedEvent} event */
export function finalDay(event) {
  const end = parseInstant(event.end);
  const days = [firstDay(event), event.dateEnd, end === null ? null : toWarsaw(end).date].filter(Boolean);
  return days.length > 0 ? days.sort().at(-1) : null;
}

/** Wydarzenia przypadające na wskazany dzień, także wielodniowe i przechodzące przez północ. */
export function eventsOnDay(events, date) {
  return events.filter((event) => {
    const first = firstDay(event);
    const last = finalDay(event);
    return first !== null && last !== null && first <= date && last >= date;
  });
}

/**
 * @param {import('./facts.js').Activity} activity
 * @param {string} today
 * @returns {SavedEvent | null} `null` dla miejsca stałego albo wydarzenia bez daty
 */
export function toSavedEvent(activity, today) {
  if (activity.kind !== 'event' || firstDay(activity) === null) return null;
  const texts = Object.fromEntries(TEXT_FIELDS.map((name) => [name, activity[name] ?? null]));
  const { id, title, source } = activity;
  return {
    id, title, kind: 'event', ...texts, openingHours: null,
    source: { name: source.name, url: source.url }, savedOn: today,
  };
}

function isSavedEvent(event) {
  return typeof event?.id === 'string' && typeof event.title === 'string' && event.kind === 'event'
    && TEXT_FIELDS.every((name) => event[name] === null || typeof event[name] === 'string')
    && [event.dateStart, event.dateEnd].every((date) => date === null || isValidDate(date))
    && [event.start, event.end].every((time) => time === null || parseInstant(time) !== null)
    && firstDay(event) !== null && event.openingHours === null && isValidDate(event.savedOn)
    && typeof event.source?.name === 'string' && safeHref(event.source.url) !== null;
}

/** Kolejność terminów: dzień, a w nim godzina. Wydarzenia bez godziny są na początku dnia. */
export function sortEvents(events) {
  const key = (event) => `${firstDay(event)} ${String(parseInstant(event.start) ?? 0).padStart(15, '0')}`;
  return [...events].sort((a, b) => (key(a) < key(b) ? -1 : Number(key(a) > key(b))));
}

/** Odczytuje zapis. Pomija tylko niepoprawne wpisy. @param {string | null} json @returns {SavedEvent[]} */
export function parseEvents(json) {
  try {
    const data = JSON.parse(json);
    return Array.isArray(data) ? sortEvents(data.filter(isSavedEvent)) : [];
  } catch {
    return [];
  }
}

const escapeText = (text) => text.replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n');
const utc = (instant) => `${new Date(instant).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
const day = (date) => date.replaceAll('-', '');

/** Dzieli wiersz tak, żeby miał najwyżej 75 bajtów (RFC 5545), bez rozcinania znaków. */
function foldLine(line) {
  const encoder = new TextEncoder();
  const parts = [''];
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > LINE_BYTES) {
      parts.push('');
      // Dalsze części zaczynają się od spacji.
      size = 1;
    }
    parts[parts.length - 1] += char;
    size += bytes;
  }
  return parts.join('\r\n ');
}

function eventLines(event, stamp) {
  const start = parseInstant(event.start);
  const end = parseInstant(event.end);
  const first = firstDay(event);
  // Bez godziny to wydarzenie całodniowe. `DTEND` z samą datą wskazuje dzień po ostatnim.
  const times = start === null
    ? [`DTSTART;VALUE=DATE:${day(first)}`, `DTEND;VALUE=DATE:${day(addDays(finalDay(event), 1))}`]
    : [`DTSTART:${utc(start)}`, end !== null && end > start && `DTEND:${utc(end)}`];
  const place = [event.venueName, event.address].filter(Boolean).join(', ');
  return [
    'BEGIN:VEVENT',
    `UID:${escapeText(event.id)}@sledz-gdansk.invalid`,
    `DTSTAMP:${stamp}`,
    ...times,
    `SUMMARY:${escapeText(event.title)}`,
    place && `LOCATION:${escapeText(place)}`,
    `URL:${safeHref(event.source.url)}`,
    'END:VEVENT',
  ].filter(Boolean);
}

/**
 * Plik iCalendar. Gdy źródło nie podaje końca, pomijamy go, zamiast zgadywać.
 * @param {SavedEvent[]} events
 * @param {Date} now
 */
export function toIcs(events, now) {
  const stamp = utc(now.getTime());
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//sledz-gdansk//PL', 'CALSCALE:GREGORIAN',
    ...events.flatMap((event) => eventLines(event, stamp)),
    'END:VCALENDAR',
  ];
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}
