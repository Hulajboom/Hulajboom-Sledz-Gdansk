/** Słowa opisujące daty (PL, EN, UK). */
import { createMatcher, wordSet } from './phrases.js';

/** Liczba dni od dzisiaj. `part` oznacza też porę dnia z `timeWords.js`. */
export const RELATIVE_DAYS = createMatcher([
  [{ days: 0 }, 'dziś; dzisiaj; dzisiejsz*; сьогодні; сьогоднішн*'],
  [{ days: 0, english: true }, 'today'],
  [{ days: 0, english: true, part: 'evening' }, 'tonight; this evening'],
  [{ days: 0, english: true, part: 'afternoon' }, 'this afternoon'],
  [{ days: 0, english: true, part: 'morning' }, 'this morning'],
  [{ days: 1 }, 'jutro; jutra; jutrzejsz*; завтра; завтрашн*'],
  [{ days: 1, english: true }, 'tomorrow'],
  [{ days: 2 }, 'pojutrze; післязавтра'],
  [{ days: 2, english: true }, 'the? day after tomorrow'],
  [{ days: -1 }, 'wczoraj; przedwczoraj; yesterday; вчора; учора; позавчора'],
]);

/** Dzień tygodnia jak w `time.js`: 0 = niedziela. Bez liczby mnogiej („w soboty”), bo powtarza się co tydzień. */
export const WEEKDAYS = createMatcher([
  [{ day: 1 }, 'poniedziałek|poniedziałku|poniedziałkowy|poniedziałkowe; понеділок|понеділка|понеділку'],
  [{ day: 2 }, 'wtorek|wtorku|wtorkowy|wtorkowe; вівторок|вівторка|вівторку'],
  [{ day: 3 }, 'środa|środę|środzie|środowy|środowe; середа|середу|середи'],
  [{ day: 4 }, 'czwartek|czwartku|czwartkowy|czwartkowe; четвер|четверга|четвергу'],
  [{ day: 5 }, "piątek|piątku|piątkowy|piątkowe; п'ятниця|п'ятницю|п'ятниці"],
  [{ day: 6 }, 'sobota|sobotę|sobocie|sobotni|sobotnie; субота|суботу|суботи'],
  [{ day: 0 }, 'niedziela|niedzielę|niedzieli|niedzielny|niedzielne; неділя|неділю|неділі'],
  // Dopełniacz („do soboty”) wygląda jak liczba mnoga („w soboty”).
  [{ day: 3, genitive: true }, 'środy'],
  [{ day: 6, genitive: true }, 'soboty'],
  [{ day: 1, english: true }, 'monday'],
  [{ day: 2, english: true }, 'tuesday'],
  [{ day: 3, english: true }, 'wednesday'],
  [{ day: 4, english: true }, 'thursday'],
  [{ day: 5, english: true }, 'friday'],
  [{ day: 6, english: true }, 'saturday'],
  [{ day: 0, english: true }, 'sunday'],
]);

export const WEEKEND = createMatcher([
  [{}, 'weekend|weekendu|weekendzie|weekendowy|weekendowe; вихідні|вихідних|вікенд|вікенду|уікенд'],
]);

/** Sam „tydzień” nie mówi, który, więc wymaga słowa „ten” albo „przyszły”. */
export const WEEK = createMatcher([[{}, 'tydzień|tygodniu|tygodnia; week; тиждень|тижня|тижні']]);

/** Określenie przed dniem, weekendem lub tygodniem. `next` oznacza następny tydzień kalendarzowy. */
export const MODIFIERS = createMatcher([
  ['none', 'the'],
  ['this', `
    ten|tę|ta|tego|tym|tej|te; ten|tę najbliższy|najbliższą; najbliższy|najbliższą|najbliższej|najbliższym|najbliższa;
    nadchodzący|nadchodzącą|nadchodzącym; bieżący|bieżącym|bieżącego;
    this; this coming; coming;
    цей|цю|цього|цих|ці|ця|цієї; найближчу|найближчої|найближчі|найближчих|найближчий
  `],
  ['next', `
    przyszły|przyszłą|przyszłym|przyszłej|przyszłego|przyszła; następny|następną|następnym|następnej|następnego|następna;
    next; наступний|наступну|наступного|наступної|наступних|наступні|наступна
  `],
  ['unsupported', `
    zeszły|zeszłą|zeszłym|zeszłego|zeszłej; ubiegły|ubiegłą|ubiegłym; miniony|minioną|minionym;
    ostatni|ostatnią|ostatnim; co; każdy|każdą|każdej|każdym;
    last; past; every; each; минулий|минулу|минулого|минулої|минулих|минулі; кожний|кожну|кожного|кожної
  `],
]);

/** „Do końca tygodnia” znaczy to samo, co „w tym tygodniu”. */
export const END_OF_WEEK = createMatcher([[true, `
  do końca tygodnia; until|by the end of the? week; до кінця тижня
`]]);

export const MONTHS = createMatcher([
  [1, 'stycznia|styczeń|january|jan|січня|січень'],
  [2, 'lutego|luty|february|feb|лютого|лютий'],
  [3, 'marca|marzec|march|березня|березень'],
  [4, 'kwietnia|kwiecień|april|apr|квітня|квітень'],
  [5, 'maja|maj|may|травня|травень'],
  [6, 'czerwca|czerwiec|june|jun|червня|червень'],
  [7, 'lipca|lipiec|july|jul|липня|липень'],
  [8, 'sierpnia|sierpień|august|aug|серпня|серпень'],
  [9, 'września|wrzesień|september|sept|sep|вересня|вересень'],
  [10, 'października|październik|october|oct|жовтня|жовтень'],
  [11, 'listopada|listopad|november|nov|листопада|листопад'],
  [12, 'grudnia|grudzień|december|dec|грудня|грудень'],
]);
/** W zapisie „December 5” miesiąc jest pierwszy. „May 5” pomijamy, bo „may” to też czasownik. */
export const ENGLISH_MONTHS = wordSet(`
  january jan february feb march april apr june jun july jul august aug september sept sep
  october oct november nov december dec
`);

export const ORDINAL_SUFFIXES = wordSet('st nd rd th');
export const DAY_SUFFIXES = wordSet('go ego ty ta го');
export const YEAR_WORDS = wordSet('roku r року');

/** Przyimek przed datą, który nie zmienia jej znaczenia. */
export const DATE_PREPOSITIONS = createMatcher([
  ['plain', 'w|we|na|od|on|for|from|since|in|starting; w|we dniu; dnia; на|у|в|з|із|від'],
  ['until', 'do; do dnia; until|till; до'],
  ['between', 'między|pomiędzy|between|між'],
  ['unsupported', 'po|przed|after|before|після|перед'],
]);

export const RANGE_CONNECTORS = wordSet('- do to until till through до по');
export const BETWEEN_CONNECTORS = wordSet('a i and і та й');

/** Po tych słowach „10.12” to godzina, a nie data. */
export const CLOCK_PREPOSITIONS = wordSet('o godz godzina godzinie godziny godzinę at о');
