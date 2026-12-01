/** Wydarzenia: co pomijamy oraz termin, miejsce, cena i opis. */
import { inferIndoor } from '../../core/classify.js';
import { parsePrice } from '../../core/price.js';
import { fold } from '../../core/text.js';
import { toIso } from '../../core/time.js';
import { namePatterns } from './branches.js';
import { findDates, noticeKind } from './notices.js';

const MAX_DESCRIPTION = 300;
const AUDIENCES = new Map([
  ['Wydarzenia dla dzieci', 'dzieci'],
  ['Wydarzenia dla rodzin', 'rodziny'],
  ['Wydarzenia dla młodzieży', 'młodzież'],
  ['Wydarzenia dla dorosłych', 'dorośli'],
  ['Wydarzenia dla seniorów', 'seniorzy'],
]);

const EVENT_NOUN = '(?:wydarzeni[ea]|spotkani[ea]|zajecia|warsztaty|koncert|spektakl|wyklad|seans|projekcja|wernisaz|impreza)';
const CANCELLED_TITLE = new RegExp(
  `^\\W*odwolan[aey]\\s*(?:[\\]).:!|–—-]|$)|[[(|–—-]\\s*odwolan[aey]\\s*(?:[\\]).:!|]|$)|\\b${EVENT_NOUN} (?:\\w+ ){0,2}odwolan[aey]\\b`,
);
const CANCELLED_TEXT = new RegExp(
  `\\b${EVENT_NOUN} (?:\\w+ ){0,3}odwolan[aey]\\b|\\b${EVENT_NOUN} (?:\\w+ )?(?:nie odbedzie sie|nie odbeda sie)\\b`
  + `|\\b${EVENT_NOUN} (?:\\w+ ){0,3}(?:przelozon|przeniesion)\\w+ (?:bezterminowo|na inny termin)`,
);
const NO_PLACES = /\bkoniec zapisow\b|\bzapisy (?:(?:sa|zostaly) )?(?:juz )?(?:zakonczone|zamkniete)\b|\bbrak (?:wolnych )?miejsc\b(?! (?:siedz|park))|\b(?:wszystkie )?miejsca (?:(?:sa|zostaly) )?(?:juz )?zajete\b|\bkomplet (?:uczestnikow|miejsc)\b|\blista (?:uczestnikow |zapisow )?(?:jest |zostala )?(?:juz )?(?:zamknieta|pelna)\b/;
const ONLINE_ONLY = new RegExp(
  `^\\W*webinar\\b|\\b${EVENT_NOUN} (?:\\w+ ){0,3}(?:online|on-line)\\b|\\b(?:odbedzie|odbywa|odbeda) sie (?:\\w+ ){0,2}(?:online|on-line|na platformie (?:zoom|teams|meet))\\b|\\b(?:tylko|wylacznie) (?:online|on-line)\\b`,
);
const ALSO_ON_SITE = /\bstacjonarn\w+|\bhybrydow\w+|\boffline\b|\b(?:w|we) (?:naszej )?(?:bibliotece|filii)\b/;
/** Całe słowo na początku tytułu i znak po nim, więc „Ankieta na żywo – quiz” zostaje. */
const SURVEY = /^\W*ankieta\s*(?:[–—:!?-]|$)|\bwypelnij ankiete\b/;
const PROMOTION = /^\W*wypozycz \d+ .*\b(?:odbierz|otrzymaj|zyskaj|prezen\w+|gratis)\b/;
const CALL_FOR_ENTRIES = /^\W*(?:nabor|zglos)\b|\bnabor (?:wnioskow|zgloszen|prac|do)\b|\bkonkurs (?:fotograficzny|plastyczny|literacki|poetycki|recytatorski|na )/;
const CONTEST_EVENT = /\b(?:final|gala|rozstrzygniecie|wreczenie|rozdanie|spotkanie|warsztaty|wernisaz)\b/;

const PLACE_LABEL = /^\W*(?:miejsce(?: zbiorki| spotkania| wydarzenia)?|gdzie|lokalizacja|adres|zbiorka)\s*[:–—-]|^(?:📍|📌)/u;
const OTHER_TOWN = /\b(?:sopo(?:t|cie)|gdyni[ai]?|rumi[ai]|red(?:a|zie)|wejherow(?:o|ie)|pruszcz\w*|tczew\w*|malbork\w*|starogard\w*|koscierzyn\w+|kartuz\w+|zukow(?:o|ie)|slupsk\w*|ustk?c?[aei]|lebork\w*|puck\w*|wladyslawow\w+|chojnic\w*|kwidzyn\w*|bytow\w*)\b/;
const OTHER_POSTCODE = /\b\d{2}-\d{3} (?!gdansk)[a-z]/;

/**
 * Dlaczego pomijamy wpis. Tytuł wystarcza, a ze strony szczegółów czytamy też treść.
 * Wiersz z datą innego terminu („11 grudnia – wszystkie miejsca zajęte”) nie dotyczy tego.
 *
 * @param {string} title
 * @param {import('./pages.js').EventPage | null} page
 * @param {Date} now
 * @returns {string | null} powód albo `null`, gdy to wydarzenie, które można polecić
 */
export function exclusionReason(title, page, now) {
  const heading = fold(`${title}\n${page?.title ?? ''}`);
  const titles = heading.split('\n');
  const inTitle = (pattern) => titles.some((text) => pattern.test(text));
  if (noticeKind(title) || (page && noticeKind(page.title))) return 'komunikat';
  if (inTitle(CANCELLED_TITLE)) return 'odwołane';
  if (inTitle(NO_PLACES)) return 'brak miejsc lub koniec zapisów';
  if (inTitle(SURVEY)) return 'ankieta';
  if (inTitle(PROMOTION)) return 'promocja';
  if (inTitle(CALL_FOR_ENTRIES) && !inTitle(CONTEST_EVENT)) return 'nabór lub konkurs';
  if (inTitle(ONLINE_ONLY) && !inTitle(ALSO_ON_SITE)) return 'tylko online';
  if (!page) return null;

  const lines = [...page.intro, ...page.body];
  const current = lines.filter((line) => !isOtherDate(line, page.date, now)).map(fold);
  if (current.some((line) => CANCELLED_TEXT.test(line))) return 'odwołane';
  if (current.some((line) => NO_PLACES.test(line))) return 'brak miejsc lub koniec zapisów';
  const text = lines.map(fold).join('\n');
  if (ONLINE_ONLY.test(text) && !ALSO_ON_SITE.test(text)) return 'tylko online';
  const places = lines.map(fold).filter((line) => PLACE_LABEL.test(line));
  const elsewhere = places.some((line) => (
    !line.includes('gdansk') && (OTHER_TOWN.test(line) || OTHER_POSTCODE.test(line))
  ));
  return elsewhere ? 'inna miejscowość' : null;
}

function isOtherDate(line, date, now) {
  const dates = findDates(line, now);
  return date !== null && dates.length > 0 && !dates.some((item) => item.date === date);
}

/**
 * @param {string} text „17.00”, „11:45” albo „9.00-15.00”
 * @returns {{ from: string, to: string | null } | null} `null`, gdy brak godziny lub jest niejasna
 */
export function parseTime(text) {
  const match = /^(\d{1,2})[.:](\d{2})(?: ?[-–—] ?(\d{1,2})[.:](\d{2}))?$/.exec(text);
  if (!match) return null;
  const from = `${match[1].padStart(2, '0')}:${match[2]}`;
  const to = match[3] ? `${match[3].padStart(2, '0')}:${match[4]}` : null;
  // Północ w źródłach oznacza zwykle brak godziny.
  return from === '00:00' || (to && to <= from) ? null : { from, to };
}

/**
 * Termin. Bez strony szczegółów liczy się lista. Ze stroną:
 * - pełne i czytelne pola strony (data i godzina) wygrywają z listą;
 * - bez godziny na stronie `start` to `null`, nawet jeśli lista ją podaje;
 * - bez daty na stronie zostaje sama data z listy.
 * „Data zakończenia” to tylko data. `end` pochodzi wyłącznie z zakresu godzin.
 *
 * @param {import('./pages.js').EventBox} box
 * @param {import('./pages.js').EventPage | null} page
 */
export function eventDates(box, page) {
  const date = page ? page.date ?? box.date : box.date;
  if (!date) return { start: null, end: null, dateStart: null, dateEnd: null };
  const time = page?.date || !page ? parseTime((page ?? box).timeText) : null;
  const dateEnd = page?.dateEnd && page.dateEnd >= date ? page.dateEnd : null;
  const start = time && toIso(date, time.from);
  // Przy kilku dniach godzina końca może dotyczyć każdego dnia osobno.
  const end = start && time.to && (!dateEnd || dateEnd === date) ? toIso(date, time.to) : null;
  return { start, end, dateStart: date, dateEnd };
}

const OUTDOOR = /\bplener\w*|\bspacer\w*|\bwycieczk\w*|\bgra (?:terenowa|miejska)\b/;
const MOVED = /\b(?:odbedzie|odbeda|odbywa|odbywaja|spotykamy|zapraszamy)\b.{0,60}\b(?:w plenerze|(?:w|do) parku|na plazy|na plaze|na spacer\w*)|\b(?:zbiorka|wyruszamy|spotykamy sie (?:przy|pod|przed))\b/;
const OTHER_PLACE = /\b(?:w|we|do) (?:\w+ )?(?:muzeum|szkole|domu (?:kultury|sasiedzkim)|kosciele|teatrze|kinie|galerii|hali|przedszkolu|parku|ogrodzie|kawiarni|ratuszu)\b/;
const STREET = /\b(?:ul|al|pl)\. ?([\p{L}. ]*?\p{L}{3,}) (\d+)/gu;

/**
 * Filia jako miejsce wydarzenia, jeśli strona nie wskazuje innego. Bez linku do filii wystarczy
 * jedna filia nazwana wprost jako miejsce („w Bibliotece Babie Lato”). Wynik to `null`, gdy:
 * - jest kilka linków, strona filii się nie wczytała albo tekst wymienia też inną filię;
 * - tekst podaje inny adres albo inne miejsce po etykiecie („Miejsce:”, 📍);
 * - wydarzenie jest w terenie (spacer, park, zbiórka w innym miejscu);
 * - tekst wspomina inną instytucję i nie nazywa filii.
 *
 * @param {import('./pages.js').EventPage} page
 * @param {import('./branches.js').Branch[]} branches filie, które można odwiedzić
 * @returns {import('./branches.js').Branch | null}
 */
export function findVenue(page, branches) {
  const lines = [page.title, ...page.intro, ...page.body].map(fold);
  const text = lines.join('\n');
  const named = branches.filter(({ title }) => namePatterns(title).name.test(text));
  const branch = page.branches.length === 0
    ? named.find(({ title }) => new RegExp(`\\b(?:w|we|do) ${namePatterns(title).name.source}`).test(text))
    : branches.find(({ url }) => page.branches.length === 1 && url === page.branches[0]);
  if (!branch || named.some((other) => other !== branch)) return null;

  // W opisach adres bywa bez „ul.”: „📌 Opata J. Rybińskiego 9”.
  const street = fold(branch.street).replace(/^(?:ul|al|pl)\. ?/, '');
  const isNamed = (line) => namePatterns(branch.title).name.test(line) || line.includes(street);
  const otherAddress = [...text.matchAll(STREET)].some(([, name, number]) => (
    !new RegExp(`\\b${name.split(/[. ]+/).at(-1)} ${number}\\b`).test(street)
  ));
  const otherLabel = lines.some((line) => PLACE_LABEL.test(line) && !isNamed(line));
  const outdoors = OUTDOOR.test([page.title, ...page.intro].map(fold).join('\n')) || MOVED.test(text);
  const unsure = (OUTDOOR.test(text) || OTHER_PLACE.test(text)) && !lines.some(isNamed);
  return otherAddress || otherLabel || outdoors || unsure ? null : branch;
}

const PHONE = /(?<![\d.])(?:\+?48[ -]?)?(?:\(?0?\d{2}\)?[ -]?\d{3}[ -]?\d{2}[ -]?\d{2}|\d{3}[ -]?\d{3}[ -]?\d{3}|\d{3}[ -]\d{2}[ -]\d{2})(?!\d)/g;
const EMAIL = /[\w.+-]+(?:@| ?\[at\] ?| ?\(at\) ?)[\w-]+(?:\.[\w-]+)+|\*?protected email\*?/gi;
/** Kontakt, link albo nazwisko osoby prowadzącej lub kierującej filią. */
const PRIVATE = /https?:|www\.|\btel(?:\.|efon:)|\be-?mail|\bkontakt\b|kierowni(?:k|cz)|english below/i;
// Bez flagi `i`: z nią `\p{Lu}` pasuje też do małych liter i usuwa zwykłe zdania.
const LEADER = /(?:Prowadząc[aey]|Prowadzi|Poprowadzi|Koordynator\p{L}*|prowadząc[aey]|prowadzon[aey]|prowadzi|poprowadzi|koordynator\p{L}*)(?!\p{L}).*\p{Lu}\p{Ll}+ \p{Lu}/u;
/** Same dane praktyczne (mają własne pola) albo zdanie urwane po usuniętym kontakcie. */
const NOT_PROSE = /^(?:godz\.|ul\.|📍|📌|📅|🗓|💰)|(?:[Zz]apis\p{L}*|[Pp]ytania|[Mm]ailow\p{L}*|poprzez)\s*:$/u;

function withoutContacts(text) {
  return text.replace(EMAIL, '').replace(PHONE, '').replace(/\s+([,.;!?])/g, '$1').replace(/\s+/g, ' ').trim();
}

const ABBREVIATION = /(?:^|[\s(„])(?:\p{Lu}|prof|dr|hab|im|ul|al|św|ks|red|np|tzw|m\.in|wyd|godz)\.$/u;

/** Dzieli wiersz na zdania, ale nie po skrócie („prof. A. Misztal”) ani w cudzysłowie („Delta. Przez…”). */
function sentences(line) {
  const result = [];
  for (const part of line.split(/(?<=[.!?…][”")]?)\s+(?=[„"(]?\p{Lu})/u)) {
    const last = result.at(-1) ?? '';
    const inQuote = last.lastIndexOf('„') > last.lastIndexOf('”');
    if (inQuote || ABBREVIATION.test(last)) result.push(`${result.pop()} ${part}`);
    else result.push(part);
  }
  return result;
}

const ADMISSION = new RegExp([
  '^(?:wstep|wejscie|udzial|uczestnictwo)\\b.*(?:\\bwoln[ye]\\b|bezplatn|darmow|platn|\\d ?zl\\b)',
  `^${EVENT_NOUN} (?:sa|jest) (?:calkowicie )?(?:bezplatn|darmow|nieodplatn|platn|odplatn)`,
  '^(?:koszt|cena|bilety|bilet|oplata)\\b.*\\d ?zl\\b',
].join('|'));
const OTHER_SERVICE = /\binternet|\bwi-?fi\b|\bkart[aey]? (?:bibliotecz|czytelni)|\bksero|\bdruk|\bparking|\bmaterial|\bkonkurs/;
const FEE = /\b(?:odplatn\w*|platn[aey]|oplat\w*|doplat\w*|koszt\w*|cen[ay])\b/;

/**
 * Zdanie o cenie udziału w tym wydarzeniu, bez telefonów i e-maili. O tym, co znaczy, decyduje
 * `parsePrice`. Zwraca `undefined`, gdy takich zdań brak, są sprzeczne albo inne zdanie mówi
 * o opłacie. Samo „Bezpłatnie” uznajemy tylko po ikonie 💰, bo mogłoby dotyczyć innej usługi.
 *
 * @param {import('./pages.js').EventPage} page
 * @returns {string | undefined}
 */
export function findPriceText(page) {
  const all = [...page.intro, ...page.body].flatMap(sentences);
  const matches = [];
  for (const sentence of all) {
    const marked = /^💰\s*(\p{L}.*)$/u.exec(sentence)?.[1];
    const text = withoutContacts(marked ?? sentence).replace(/^[^\p{L}]+/u, '');
    const folded = fold(text);
    const isPrice = ADMISSION.test(folded) || (marked && /^(?:bezplatnie|za darmo)\W*$/.test(folded));
    if (isPrice && !OTHER_SERVICE.test(folded)) matches.push(text);
    else if (FEE.test(folded)) return undefined;
  }
  const results = new Set(matches.map((text) => {
    const { free, min, max } = parsePrice(text);
    return JSON.stringify([free, min, max]);
  }));
  return results.size === 1 ? matches[0] : undefined;
}

/**
 * Krótki opis: całe zdania do 300 znaków, a gdy pierwsze jest dłuższe, ucięte po słowie.
 * Zdania z kontaktem, linkiem albo nazwiskiem osoby prowadzącej pomijamy razem z resztą
 * akapitu, która mogłaby się do nich odnosić.
 *
 * @param {import('./pages.js').EventPage} page
 * @returns {string | null}
 */
export function makeDescription(page) {
  const isUsable = (sentence) => (
    /\p{L}{2}/u.test(sentence) && sentence === withoutContacts(sentence)
      && ![PRIVATE, LEADER, NOT_PROSE].some((pattern) => pattern.test(sentence))
  );
  const usable = [...page.intro, ...page.body].flatMap((line) => {
    const parts = sentences(line);
    const end = parts.findIndex((sentence) => !isUsable(sentence));
    return end === -1 ? parts : parts.slice(0, end);
  });
  let text = '';
  for (const sentence of usable) {
    const longer = text ? `${text} ${sentence}` : sentence;
    if (longer.length > MAX_DESCRIPTION) break;
    text = longer;
  }
  if (text || usable.length === 0) return text || null;
  return `${usable[0].slice(0, MAX_DESCRIPTION - 1).replace(/\s+\S*$/, '').replace(/[\s,;:–-]+$/, '')}…`;
}

/**
 * Bez strony szczegółów podajemy tylko pewne dane z listy: tytuł, adres strony, datę i godzinę.
 * Kategorii nie podajemy, bo źródło ma tylko etykiety odbiorców i ogólne „literackie”.
 *
 * @param {import('./pages.js').EventBox} box
 * @param {import('./pages.js').EventPage | null} page
 * @param {import('./branches.js').Branch[]} branches filie, które można odwiedzić
 * @returns {import('../../core/normalize.js').RawActivity}
 */
export function makeEvent(box, page, branches) {
  const event = {
    kind: 'event', title: page?.title ?? box.title, ...eventDates(box, page), source: { url: box.url },
  };
  if (!page) return event;

  const description = makeDescription(page);
  const venue = findVenue(page, branches);
  return {
    ...event,
    description,
    audience: page.labels.map((label) => AUDIENCES.get(label)).filter(Boolean),
    priceText: findPriceText(page),
    ...(venue && {
      venueName: venue.title,
      address: venue.address,
      district: venue.district,
      lat: venue.point?.lat ?? null,
      lon: venue.point?.lon ?? null,
      indoor: inferIndoor({ venueType: 'biblioteka', title: event.title, description }),
    }),
  };
}
