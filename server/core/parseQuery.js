import { DEFAULT_SPEED_KMH } from './geo.js';
import { extractBudget } from './parseQuery/budget.js';
import { claim, createContext, quote } from './parseQuery/context.js';
import { extractDates } from './parseQuery/dates.js';
import { extractInterests } from './parseQuery/interests.js';
import { findLeftovers } from './parseQuery/leftovers.js';
import { extractLimits, rejectAges } from './parseQuery/limits.js';
import { extractNeeds } from './parseQuery/needs.js';
import { extractStart } from './parseQuery/start.js';
import { IGNORED_PHRASES } from './parseQuery/stopWords.js';
import { extractTimes } from './parseQuery/times.js';
import { today } from './time.js';

/**
 * @typedef {object} ParsedQuery
 * @property {import('./params.js').Params} params zawsze poprawne według `validateParams`
 * @property {{ field: string, text: string }[]} understood kolejne fragmenty z pierwotną pisownią.
 *   `field` to nazwa pola z `Params`. Gdy fragment ustawia parę pól, jest to pierwsze z nich:
 *   `date` (także `dateTo`) albo `from` (także `to`). Wyjątek to `needs`, czyli wolne tempo
 *   (`speedKmh` i `maxWalkMin`).
 * @property {string[]} notUnderstood fragmenty z treścią, których nie użyliśmy, w kolejności z tekstu
 * @property {('start' | 'time' | 'budget' | 'interests')[]} missing o co warto dopytać, zawsze
 *   w tej kolejności. Wartość domyślna nie oznacza, że użytkownik ją podał, a „bez limitu” to
 *   podany budżet.
 */

/**
 * Zamienia pytanie po polsku, angielsku lub ukraińsku na parametry wyszukiwania. Działa na
 * regułach, bez modelu językowego i sieci, więc ten sam tekst zawsze daje ten sam wynik.
 * Języki można mieszać; `lang` rozstrzyga tylko słowa, które w kilku językach znaczą co innego
 * („no”, „to”, „to do”).
 *
 * Kolejność kroków ma znaczenie: każdy zajmuje swoje słowa, więc ta sama liczba nie może być
 * jednocześnie kwotą, datą i godziną. Reguły są opisane przy funkcjach `extract…`. Każdy
 * fragment jest albo zrozumiany, albo niezrozumiany. Przy sprzeczności przegrana część trafia
 * do `notUnderstood`.
 *
 * @param {string} text
 * @param {{ lang?: 'pl' | 'uk' | 'en', now: Date, districts: import('./places.js').District[], selectedDate?: string }} options
 * @returns {ParsedQuery}
 */
export function parseQuery(text, { lang = 'pl', now, districts, selectedDate }) {
  const ctx = createContext(text, lang);
  IGNORED_PHRASES.all(ctx).forEach((phrase) => claim(ctx, phrase));

  const start = extractStart(ctx, districts);
  const ageStarts = rejectAges(ctx);
  const limits = extractLimits(ctx);
  const { budget, isStated: hasBudget } = extractBudget(ctx);
  const parsedDate = extractDates(ctx, today(now));
  const hasTextDate = ctx.used.some(({ field }) => field === 'date');
  const { parts } = parsedDate;
  const date = hasTextDate || !selectedDate ? parsedDate.date : selectedDate;
  const dateTo = hasTextDate ? parsedDate.dateTo : null;
  const { from, to, isStated: hasTime } = extractTimes(ctx, { date, dateTo, parts, now });
  const needs = extractNeeds(ctx, limits);
  const interests = extractInterests(ctx, ageStarts);

  const isMissing = { start: !start, time: !hasTime, budget: !hasBudget, interests: interests.length === 0 };
  const byPosition = (a, b) => a.start - b.start;
  return {
    params: {
      date, dateTo, from, to, start, budget, interests,
      speedKmh: DEFAULT_SPEED_KMH, ...limits, stepFree: false, indoorOnly: false, ...needs,
    },
    understood: ctx.used.sort(byPosition).map((span) => ({ field: span.field, text: quote(ctx, span) })),
    notUnderstood: [...ctx.rejected, ...findLeftovers(ctx)].sort(byPosition).map((span) => quote(ctx, span)),
    missing: ['start', 'time', 'budget', 'interests'].filter((name) => isMissing[name]),
  };
}
