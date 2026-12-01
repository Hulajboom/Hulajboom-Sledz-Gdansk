/** Słowa opisujące godziny, pory dnia i czas trwania (PL, EN, UK). */
import { createMatcher, wordSet } from './phrases.js';

const hours = (from, to) => ({ from: from * 60, to: to * 60 });

/** Koniec dnia. W parametrach zapisujemy go jako `23:59`. */
export const END_OF_DAY = 24 * 60;

/** Pory dnia w minutach od północy. */
export const DAY_PARTS = {
  morning: hours(8, 12),
  beforeNoon: hours(9, 12),
  noon: hours(12, 14),
  afternoon: hours(12, 18),
  evening: hours(17, 23),
  allDay: hours(9, 21),
};

/** Okno, gdy tekst nie mówi nic o godzinach. */
export const DEFAULT_WINDOW = hours(9, 21);

export const DAY_PART_NAMES = createMatcher([
  ['morning', `
    rano; z rana; rankiem; poranek; w godzinach porannych; in the morning; morning; mornings;
    вранці; уранці; зранку; ранок; ранком
  `],
  ['beforeNoon', `
    przed południem; przedpołudnie; przedpołudniem; do południa; w godzinach przedpołudniowych;
    before|until|by noon|midday; до обіду; до полудня
  `],
  ['noon', 'w południe; w samo południe; at noon|midday|lunchtime; опівдні; в|у обід'],
  ['afternoon', `
    po południu; popołudnie; popołudniu; popołudniem; w godzinach popołudniowych;
    in the afternoon; afternoon; afternoons; після обіду; після полудня; по обіді; пообіді
  `],
  ['evening', `
    wieczorem; wieczór; wieczorny; wieczorne; wieczorna; wieczorową porą; w godzinach wieczornych;
    in the evening; evening; evenings; увечері; ввечері; вечором; вечір
  `],
  ['allDay', `
    cały|całe dzień; przez cały dzień; od rana do wieczora;
    all day long?; the? whole|entire day; весь|увесь|цілий день; з|від ранку до вечора
  `],
]);

/** „Od rana” ma tylko początek. */
export const OPEN_STARTS = createMatcher([[DAY_PARTS.morning.from, 'od rana; since morning; від|з ранку']]);

/** Słowa w miejscu godziny („od południa do północy”). */
export const CLOCK_WORDS = new Map([
  ...[...wordSet('południa noon midday полудня')].map((word) => /** @type {const} */ ([word, 12])),
  ...[...wordSet('północ północy midnight півночі опівночі')].map((word) => /** @type {const} */ ([word, 24])),
]);

/** Pora dnia zaraz po godzinie 1–11 („o 7 wieczorem”) oraz angielskie „am” i „pm”. */
export const MERIDIEMS = createMatcher([
  ['am', 'am; a . m .?; rano; in the morning; ранку'],
  ['pm', `
    pm; p . m .?; wieczorem; po południu; in the evening|afternoon; вечора; ввечері; увечері
  `],
]);
/** Skrót w każdym kontekście oznacza godzinę, a „rano” dopiero po „o”, „od” itp. */
export const SHORT_MERIDIEMS = wordSet('am a pm p');
export const HOUR_SUFFIXES = wordSet("tej ta ej iej stej mej ої та й ї");

/** Słowo „godzina” przed liczbą. */
export const HOUR_LABEL = createMatcher([[true, `
  godz|godziny|godzinie|godzinę|godzina|godzinach .?; год|годині|години|годину .?; hour|hours
`]]);

export const CLOCK_MARKERS = createMatcher([
  ['from', `
    od; po; nie wcześniej niż od|o?; później niż o?; najwcześniej od|o|po?;
    from; after; since; starting at|from; not before; not|no earlier than; later than;
    від; з; із; після; не раніше ніж? о?; пізніше ніж? о?
  `],
  ['to', `
    do; przed; nie później|dłużej niż do|o?; wcześniej niż o?; najpóźniej do|o?; najdłużej do?;
    until; till; by; before; not|no later than; earlier than;
    до; перед; не пізніше ніж? о?; раніше ніж? о?
  `],
  ['at', 'o; około; koło; at; around; о; об; близько'],
]);

/**
 * „Muszę wrócić o 20” podaje koniec. „Wracam” i „kończę” tu nie pasują: „kończę pracę o 17”
 * oznacza, że ktoś jest wolny od 17.
 */
export const RETURN_WORDS = wordSet('wrócić повернутися повернутись');

export const RANGE_OPENERS = createMatcher([
  ['range', 'od; from; від; з; із; w godzinach|godz .? od?'],
  ['between', 'między; pomiędzy; between; між'],
]);
export const RANGE_CONNECTORS = wordSet('- do to until till до по');
export const BETWEEN_CONNECTORS = wordSet('a i and і та й');

/** Przed samym „12-14” takie słowa oznaczają adres, klasę lub linię, a nie godziny. */
export const NUMBER_LABELS = wordSet(`
  ul ulica ulicy ulicą al aleja alei plac placu pl nr numer klasa klasy klas klasie linia linii linią tramwaj
  tramwajem autobus autobusem wiek wieku pokój pokoju tel telefon
  street number room line tram bus phone вул вулиця номер клас трамвай автобус
`);

/** Przed czasem trwania. Słowa z `OWNERS` nie należą do fragmentu. */
export const DURATION_PREPOSITIONS = wordSet('na przez for на протягом');
export const DURATION_OWNERS = wordSet('mam mamy have маю маємо');
/** „Za 2 godziny” i „co 2 godziny” to nie czas trwania. */
export const NOT_DURATION_BEFORE = wordSet('za po co in every через за кожні');
export const NOT_DURATION_AFTER = wordSet(`
  temu ago тому drogi jazdy dojazdu pieszo piechotą samochodem autobusem tramwajem
  drive ride walk away їзди пішки
`);
/** „2 godziny od domu” to odległość, ale „2 godziny od 17” to czas trwania. */
export const DISTANCE_FROM = wordSet('od from від');
export const CLOCK_OPENERS = wordSet('od po o at from after від після о');
export const CLOCK_ENDS = wordSet('do - to until till до');
export const SHORT_HOUR_UNITS = wordSet('h godz');
