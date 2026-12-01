/**
 * Czas w strefie Europe/Warsaw, niezależnie od strefy systemu.
 *
 * Formaty: data `'YYYY-MM-DD'`, godzina `'HH:MM'`, chwila `'YYYY-MM-DDTHH:MM:SS+01:00'`.
 * Funkcje zwracają `null` dla niepoprawnych danych (np. 31 lutego).
 *
 * Zmiana czasu:
 * - godzina, której nie ma (np. 29.03.2026 02:30): `toIso` zwraca `null`, bo taka chwila nie
 *   istnieje. `localToMs` z `gap: 'forward'` przesuwa ją o lukę do przodu (tylko granice okien);
 * - godzina, która występuje dwa razy (np. 25.10.2026 02:30): wybieramy pierwsze wystąpienie
 *   (czas letni), więc użytkownik się nie spóźni. `localToMs` z `fold: 'later'` wybiera drugie.
 */

export const TIME_ZONE = 'Europe/Warsaw';
export const MINUTE_MS = 60_000;
export const DAY_MS = 24 * 60 * MINUTE_MS;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ISO_PATTERN = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2})(?:[.,]\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i;

const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  calendar: 'iso8601',
  numberingSystem: 'latn',
  hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});

const pad = (number, length = 2) => String(number).padStart(length, '0');

/** Milisekundy UTC z daty, albo `null`, gdy takiej daty nie ma w kalendarzu. */
function dateToUtcMs(date) {
  const match = typeof date === 'string' ? DATE_PATTERN.exec(date) : null;
  if (!match) return null;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Date(ms).toISOString().slice(0, 10) === date ? ms : null;
}

/** @param {unknown} date @returns {boolean} czy to prawdziwa data `YYYY-MM-DD` */
export function isValidDate(date) {
  return dateToUtcMs(date) !== null;
}

/** @param {unknown} time @returns {boolean} czy to godzina `HH:MM` od 00:00 do 23:59 */
export function isValidTime(time) {
  return typeof time === 'string' && TIME_PATTERN.test(time);
}

/**
 * Składa datę z liczb.
 * @returns {string | null} `YYYY-MM-DD` albo `null`, gdy takiej daty nie ma
 */
export function makeDate(year, month, day) {
  const date = `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
  return isValidDate(date) ? date : null;
}

/** Przesunięcie strefy względem UTC w danej chwili, w minutach. */
function offsetAt(ms) {
  const parts = {};
  for (const { type, value } of formatter.formatToParts(ms)) parts[type] = Number(value);
  const local = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return Math.round((local - Math.floor(ms / 1000) * 1000) / MINUTE_MS);
}

/**
 * Chwila dla lokalnej daty i godziny w Warszawie.
 *
 * @param {string} date
 * @param {string} time
 * @param {{ gap?: 'reject' | 'forward', fold?: 'earlier' | 'later' }} [options]
 * @returns {number | null} milisekundy epoki
 */
export function localToMs(date, time, { gap = 'reject', fold = 'earlier' } = {}) {
  const day = dateToUtcMs(date);
  const minutes = timeToMinutes(time);
  if (day === null || minutes === null) return null;

  const local = day + minutes * MINUTE_MS;
  const offsets = [offsetAt(local - DAY_MS), offsetAt(local + DAY_MS)];
  const matches = offsets
    .map((offset) => local - offset * MINUTE_MS)
    .filter((ms, index) => offsetAt(ms) === offsets[index]);

  if (matches.length === 0) return gap === 'forward' ? local - offsets[0] * MINUTE_MS : null;
  return fold === 'later' ? Math.max(...matches) : Math.min(...matches);
}

/**
 * Lokalna data i godzina w Warszawie → ISO 8601 z właściwym przesunięciem.
 * @returns {string | null}
 */
export function toIso(date, time) {
  const ms = localToMs(date, time);
  return ms === null ? null : msToIso(ms);
}

/** Chwila → ISO 8601 z przesunięciem Warszawy. @param {Date | number} value @returns {string | null} */
export function msToIso(value) {
  const ms = value instanceof Date ? value.getTime() : value;
  if (!Number.isFinite(ms)) return null;
  const offset = offsetAt(ms);
  const local = new Date(ms + offset * MINUTE_MS).toISOString().slice(0, 19);
  const abs = Math.abs(offset);
  return `${local}${offset < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/**
 * Odczytuje ISO 8601. Tekst bez przesunięcia oznacza czas w Warszawie.
 *
 * Ujemne przesunięcie bez sekund (`2026-12-07T10:00-12:00`, `2026-12-07 15:00-17:00`) nie jest
 * chwilą: w naszych źródłach to przedział godzin, a strefa `-12:00` naprawdę istnieje, więc
 * samo sprawdzenie strefy nie wystarczy. Taki tekst daje `null` (patrz `isoTimeRange`).
 * Ujemna strefa z sekundami, dodatnia strefa i `Z` działają jak dotąd.
 *
 * @param {unknown} value
 * @returns {number | null} milisekundy epoki; `null` także dla samej daty bez godziny
 */
export function parseIso(value) {
  const match = typeof value === 'string' ? ISO_PATTERN.exec(value.trim()) : null;
  if (!match) return null;
  const [, date, time, rawSeconds, zone] = match;
  const seconds = rawSeconds ?? '00';
  if (Number(seconds) > 59) return null;
  if (zone?.startsWith('-') && rawSeconds === undefined) return null;
  if (!zone) {
    const ms = localToMs(date, time);
    return ms === null ? null : ms + Number(seconds) * 1000;
  }

  const day = dateToUtcMs(date);
  const minutes = timeToMinutes(time);
  if (day === null || minutes === null) return null;
  return day + (minutes - zoneToMinutes(zone)) * MINUTE_MS + Number(seconds) * 1000;
}

const ISO_TIME_RANGE = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})$/i;

/**
 * Data z przedziałem godzin w zapisie podobnym do ISO: `2026-12-07 15:00-17:00`,
 * `2026-12-07T10:00-12:00`. Ujemna strefa z sekundami nie jest przedziałem.
 *
 * @param {unknown} value
 * @returns {{ date: string, from: string, to: string } | null}
 */
export function isoTimeRange(value) {
  const match = typeof value === 'string' ? ISO_TIME_RANGE.exec(value.trim()) : null;
  if (!match) return null;
  const [, date, from, to] = match;
  return dateToUtcMs(date) !== null && TIME_PATTERN.test(from) && TIME_PATTERN.test(to)
    ? { date, from, to }
    : null;
}

function zoneToMinutes(zone) {
  if (zone.toUpperCase() === 'Z') return 0;
  const digits = zone.replace(/\D/g, '');
  const minutes = Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2));
  return zone.startsWith('-') ? -minutes : minutes;
}

/**
 * Chwila → lokalna data i godzina w Warszawie.
 * @param {Date | number | string} value `Date`, milisekundy albo ISO 8601
 * @returns {{ date: string, time: string } | null}
 */
export function toLocal(value) {
  const iso = msToIso(typeof value === 'string' ? parseIso(value) : value);
  return iso && { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

/** Dzisiejsza data w Warszawie. @param {Date} now @returns {string} */
export function today(now) {
  return toLocal(now).date;
}

/** Dzień tygodnia: 0 = niedziela … 6 = sobota. @returns {number | null} */
export function weekday(date) {
  const ms = dateToUtcMs(date);
  return ms === null ? null : new Date(ms).getUTCDay();
}

/** @param {string} date @param {number} days @returns {string | null} */
export function addDays(date, days) {
  const ms = dateToUtcMs(date);
  if (ms === null || !Number.isInteger(days)) return null;
  const result = new Date(ms + days * DAY_MS);
  return Number.isNaN(result.getTime()) ? null : result.toISOString().slice(0, 10);
}

/** Liczba dni kalendarzowych od `from` do `to` (ujemna, gdy `to` jest wcześniej). @returns {number | null} */
export function diffDays(from, to) {
  const start = dateToUtcMs(from);
  const end = dateToUtcMs(to);
  return start === null || end === null ? null : Math.round((end - start) / DAY_MS);
}

/** `'HH:MM'` → minuty od północy. @returns {number | null} */
export function timeToMinutes(time) {
  const match = typeof time === 'string' ? TIME_PATTERN.exec(time) : null;
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** Minuty od północy (0–1439) → `'HH:MM'`. @returns {string | null} */
export function minutesToTime(minutes) {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes >= 24 * 60) return null;
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/**
 * Dodaje minuty do godziny zegarowej w obrębie jednej doby.
 * @returns {string | null} `null`, gdy wynik wychodzi poza dobę
 */
export function addMinutes(time, minutes) {
  const base = timeToMinutes(time);
  return base === null ? null : minutesToTime(base + minutes);
}

/** Stałe święta ustawowe (MM-DD), także Wigilia (dzień wolny od 2025 r.). */
const FIXED_HOLIDAYS = new Set(['01-01', '01-06', '05-01', '05-03', '08-15', '11-01', '11-11', '12-24', '12-25', '12-26']);
/** Ruchome święta: dni od Wielkanocy (Wielkanoc, Poniedziałek Wielkanocny, Zielone Świątki, Boże Ciało). */
const EASTER_OFFSETS = [0, 1, 49, 60];

/** Niedziela Wielkanocna w kalendarzu gregoriańskim (algorytm Meeusa/Jonesa/Butchera). */
function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return makeDate(year, month, day);
}

/**
 * Święto ustawowe w Polsce. Tego dnia tygodniowe godziny otwarcia miejsc nie obowiązują.
 * @param {string} date `YYYY-MM-DD`
 * @returns {boolean}
 */
export function isPublicHoliday(date) {
  if (dateToUtcMs(date) === null) return false;
  if (FIXED_HOLIDAYS.has(date.slice(5))) return true;
  const sunday = easter(Number(date.slice(0, 4)));
  return EASTER_OFFSETS.some((days) => addDays(sunday, days) === date);
}
