import { fold, toPlainText } from './text.js';

/**
 * @typedef {object} Price
 * @property {boolean | null} free `true` tylko wtedy, gdy całe wydarzenie jest bezpłatne
 * @property {number | null} min
 * @property {number | null} max
 * @property {'PLN'} currency
 * @property {string | null} raw tekst ze źródła
 */

const CURRENCY = '(?:zlotych|zlote|zloty|zl|pln)(?![a-z])';
const NOT_INSIDE_NUMBER = '(?<![a-z\\d])(?<!\\d[.,:])';
const WHOLE = '(?:\\d{1,3}(?:[ .]\\d{3})+|\\d+)';
const AMOUNT = `${NOT_INSIDE_NUMBER}${WHOLE}(?:[.,]\\d{1,2})?(?!\\d)(?:,-+)?`;
// Liczba bez własnej waluty nie może mieć kropki dziesiętnej: „5.12 - 20 zł” zaczyna się od daty.
const LISTED_AMOUNT = `(?:${AMOUNT}\\s*${CURRENCY}|${NOT_INSIDE_NUMBER}${WHOLE}(?:,\\d{1,2})?(?!\\d|\\.\\d))`;
const SEPARATOR = '\\s*(?:-|/|do(?![a-z])|lub(?![a-z])|albo(?![a-z]))\\s*';
const AMOUNTS = new RegExp(
  `(?:${LISTED_AMOUNT}${SEPARATOR}){0,3}${AMOUNT}\\s*${CURRENCY}|(?<![a-z])pln\\s*${WHOLE}(?:[.,]\\d{1,2})?(?![.,]?\\d)`,
  'g',
);
const SINGLE_AMOUNT = new RegExp(`${WHOLE}(?:[.,]\\d{1,2})?(?!\\d)`, 'g');

/** „Strefa 1 - 40 zł”: pierwsza liczba jest numerem, a nie ceną. */
const LABEL_BEFORE = /\b(?:grupa|strefa|sektor|rzad|nr|numer|lat|lata|wiek|kategoria|kat\.?|etap|sala|dzien|tura|pula|poziom|semestr)\s*$/;
const LOWER_BOUND = /\b(?:od|min\.?|minimum|najmniej|powyzej|ponad)\s*$/;
const UPPER_BOUND = /\b(?:do|max\.?|maks\.?|maksymalnie|maksimum|ponizej)\s*$/;
const APPROXIMATE = /\b(?:ok\.?|okolo)\s*$/;
/** Kwoty, które nie są ceną udziału. */
const NOT_A_PRICE = /\b(?:nagrod|wygra|pul[aie]\b|dofinansow|budzet|stypend|grant|wartosc|wart[aey]\b|rabat|taniej|kaucj|depozyt|zwrot|parking|szatni|zbiork|darowizn|sponsor)|(?<!\bze )\bznizka/;

const FREE_WORD = '(?:bezplatn(?:y|a|e|ie|ych)|darmow(?:y|a|e|ych)|nieodplatn(?:y|a|e|ie)|za darmo|gratis|bez oplat|bez oplaty|free)';
const EVENT_WORD = '(?:wstep|wejscie|udzial|uczestnictwo|wydarzeni\\w+|imprez\\w+|koncert\\w*|warsztat\\w*|zajecia|spotkani\\w+|wyklad\\w*|spektakl\\w*|seans\\w*|pokaz\\w*|projekcj\\w+|prelekcj\\w+|wystaw\\w+|spacer\\w*|zwiedzani\\w+|bilety|wejsciowki|entry|admission)';
// Po przymiotniku nie może stać inny rzeczownik („wstęp i bezpłatny napój”, „bezpłatne zapisy”).
const PHRASE_END = '(?=\\s*$|\\s+(?:dla|na|do|w|we|od|po|przy|pod|z|za|i|oraz|ale|a|jednak|obowiazuj\\w+|wymagan\\w+|dzieki)\\b)';
/** Dopuszczalne słowa między wydarzeniem a ceną: „wstęp na wszystkie koncerty jest wolny”. */
const DETAILS = '(?:\\s+(?:na|do|w)\\s+\\w+(?:\\s+\\w+)?)?(?:\\s+(?:dla\\s+\\w+|jest|sa|calkowicie))*';
const FREE_PHRASES = new RegExp([
  // „Wolny” znaczy „darmowy” tylko przy wstępie, bo „wolny spacer” to powolny spacer.
  '\\b(?:wolny wstep|wolne wejscie)\\b',
  `\\b(?:wstep|wejscie)(?:${DETAILS})\\s+woln[ye]${PHRASE_END}`,
  `\\b${FREE_WORD}\\s+${EVENT_WORD}\\b`,
  `\\b${EVENT_WORD}(?:${DETAILS})\\s+${FREE_WORD}${PHRASE_END}`,
  `^(?:(?:cena|ceny|koszt|oplata|bilety)\\s+)?${FREE_WORD}${PHRASE_END}`,
].join('|'));

/** Jedno z tych określeń wystarczy, żeby nie uznać całego wydarzenia za bezpłatne. */
const CONDITIONS = new RegExp([
  '\\?',
  '\\b(?:nie|dla|tylko|wylacznie|jesli|jezeli|gdy|juz|bez)\\b',
  '\\b(?:od|do|po|przed|powyzej|ponizej)\\s+(?:godz\\w*\\.?\\s*)?\\d',
  '\\bdo\\s+(?:lat|ukonczenia|konca)\\b',
  '\\d\\s*(?:\\+|lat\\b|rok)',
  '\\b(?:warun|okazani|posiada|czlon|abonament|karnet|student|uczn|uczen|senior|dziec|mlodziez|emeryt|rencist|mieszka|klient|opiekun|rodzic|niepelnospr)',
  '\\bkart(?:a|e|y|ami)?\\b',
  '\\b(?:oprocz|poza|wyjat|czesc|niektor|wybran|pierwsz|ostatni|poniedzial|wtor|srod|czwart|piat|sobot|niedziel|(?:pon|wt|sr|czw|pt|sob|nd|niedz)\\b|w dniu|w dni\\b|codziennie po)',
  '\\b(?:platn|odplatn|oplat|doplat|bilet|cen[aeyi]\\b|koszt|zakup|kup|sprzedaz|kaucj|depozyt|datk|datek|cegiel|sklad|parking|szatni|konsumpcj)',
  '\\bco laska\\b',
  '\\b(?:zl|pln|eur|euro|usd)\\b|[€$]',
  '\\b(?:odwola|zniesi)',
].join('|'));

/** Kropka po skrócie nie kończy fragmentu („wstęp wolny do godz. 18”). */
const ABBREVIATIONS = /\b(godz|g|r|z|ok|min|max|maks|tel|nr|kat|os|ul|al|pl|im|sw|wg|tzw|ew|dot|tys|pon|wt|sr|czw|pt|sob|nd|niedz)\./g;

const PAID_PHRASES = /\b(?:wstep|udzial|uczestnictwo)(?:\s+jest)?\s+(?:od)?platn[yae]\b|^(?:od)?platn[yae]$/;

const result = (raw, free, min, max) => ({ free, min, max, currency: 'PLN', raw });

/**
 * Odczytuje cenę z polskiego tekstu. `raw` zawsze zachowuje tekst źródła.
 *
 * - `free: true` (z `min` i `max` równymi 0) tylko przy jednoznacznym tekście, bez warunków,
 *   zaprzeczeń i innych opłat. „Wstęp wolny dla dzieci” daje `null`.
 * - Darmowy wstęp i osobna opłata („wstęp wolny, warsztaty 20 zł”): `free` i `min` to `null`,
 *   a `max` to najwyższa kwota. Darmowy wstęp tylko dla części osób i cena dla pozostałych:
 *   `free: false` i podana cena.
 * - „od 20 zł” ustawia tylko `min`, a „do 40 zł” tylko `max`. „od 0 zł” nie oznacza darmowego
 *   wydarzenia, więc `free` to `null`.
 * - „ok. 20 zł” i dopłaty („20 zł + 5 zł”) nie dają pewnej kwoty, więc `min` i `max` to `null`.
 * - Nie są cenami m.in. liczby bez waluty, nagrody, zniżki i kaucje.
 *
 * @param {unknown} text
 * @returns {Price}
 */
export function parsePrice(text) {
  const raw = toPlainText(text, { maxLength: 500 });
  if (!raw) return result(null, null, null, null);

  const clean = normalizeText(raw);
  const { amounts, openMin, openMax, uncertain, rest } = findAmounts(clean);
  const clauses = splitClauses(rest);
  const freeClauses = clauses.filter((clause) => FREE_PHRASES.test(clause));
  const hasCondition = clauses.some((clause) => CONDITIONS.test(withoutHarmlessPhrases(clause)));
  const isFree = freeClauses.length > 0 && !hasCondition;

  if (amounts.length === 0) {
    if (isFree && rest === clean) return result(raw, true, 0, 0);
    const isPaid = freeClauses.length === 0 && clauses.some((clause) => PAID_PHRASES.test(clause));
    return result(raw, isPaid ? false : null, null, null);
  }

  const min = openMin ? null : Math.min(...amounts);
  const max = openMax ? null : Math.max(...amounts);
  if (Math.max(...amounts) === 0) {
    if (openMin || openMax) return result(raw, null, min, max);
    return hasCondition ? result(raw, null, null, null) : result(raw, true, 0, 0);
  }
  if (uncertain) return result(raw, freeClauses.length > 0 ? null : false, null, null);

  const freeForEveryone = freeClauses.some((clause) => !CONDITIONS.test(withoutHarmlessPhrases(clause)));
  if (freeForEveryone) return result(raw, null, null, max);
  return result(raw, min === 0 || min === null ? null : false, min, max);
}

/**
 * Cena z pól źródła. Przyjmuje tylko prawdziwe liczby i wartości logiczne.
 * Samo `min: 0` nie znaczy „za darmo”, bo serwisy często wpisują 0, gdy nie znają ceny.
 *
 * @param {unknown} price
 * @returns {Price}
 */
export function normalizePrice(price) {
  const source = price !== null && typeof price === 'object' ? price : {};
  const amount = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);
  let min = amount(source.min);
  let max = amount(source.max);
  if (min !== null && max !== null && min > max) [min, max] = [null, null];

  let free = typeof source.free === 'boolean' ? source.free : null;
  const contradiction = free === true ? min > 0 || max > 0 : free === false && max === 0;
  if (contradiction) free = null;
  if (free === true) [min, max] = [0, 0];
  return result(toPlainText(source.raw, { maxLength: 500 }), free, min, max);
}

function normalizeText(raw) {
  return fold(raw)
    .replace(/\p{Pd}|−/gu, '-')
    .replace(ABBREVIATIONS, '$1 ')
    .replace(/\b(wstep|udzial|cena|ceny|koszt|oplata|bilety)\s*[:-]\s*/g, '$1 ')
    .replace(/\s+/g, ' ');
}

/** Przecinek lub kropka między cyframi nie kończy fragmentu. */
function splitClauses(text) {
  return text.split(/[;()|\n]|[.,!](?!\d)|\s-\s/).map((clause) => clause.trim()).filter(Boolean);
}

function withoutHarmlessPhrases(clause) {
  return clause
    .replace(/\bdla (?:wszystkich|kazdego)\b/g, '')
    .replace(/\bbez (?:oplat|oplaty|zapisow|rezerwacji|rejestracji)\b/g, '')
    .replace(new RegExp(`\\b${FREE_WORD} (?:bilety|wejsciowki)\\b`, 'g'), '')
    .replace(new RegExp(`^(?:cena|ceny|koszt|oplata|bilety) (?=${FREE_WORD})`), '');
}

function findAmounts(text) {
  const amounts = [];
  let openMin = false;
  let openMax = false;
  let uncertain = false;

  const rest = text.replace(AMOUNTS, (match, offset) => {
    const before = text.slice(0, offset);
    const clauseStart = before.split(/[;()|\n]|[.,!](?!\d)/).at(-1);
    const clauseEnd = text.slice(offset + match.length).split(/[;()|\n]|[.,!](?!\d)/)[0];
    if (NOT_A_PRICE.test(clauseStart + clauseEnd)) return ' zl ';

    if (/\+\s*$/.test(before) || /^\s*\+/.test(text.slice(offset + match.length)) || APPROXIMATE.test(before)) {
      uncertain = true;
    }
    const values = [...match.matchAll(SINGLE_AMOUNT)].map(([number]) => toNumber(number));
    if (values.length > 1 && LABEL_BEFORE.test(before)) values.shift();
    if (values.length === 1 && UPPER_BOUND.test(before)) openMin = true;
    if (LOWER_BOUND.test(before) && !/ do /.test(match) && !/\d\s*-\s*\d/.test(match)) openMax = true;
    amounts.push(...values);
    return ' ';
  });
  return { amounts, openMin, openMax, uncertain, rest };
}

function toNumber(text) {
  return Number(text.replace(/[ .](?=\d{3}(?!\d))/g, '').replace(',', '.'));
}
