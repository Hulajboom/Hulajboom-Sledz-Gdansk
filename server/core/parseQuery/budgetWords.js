/** Słowa o pieniądzach (PL, EN, UK). Kwoty z walutą rozpoznaje `budget.js`. */
import { createMatcher, wordSet } from './phrases.js';

/** Budżet 0. Samo angielskie „free” sprawdza `budget.js`, bo „I'm free” to wolny czas. */
export const FREE = createMatcher([[true, `
  za darmo; darmo; darmow*; bezpłatn*; gratis; za free; bez opłat; wstęp wolny; wolny wstęp;
  bez kasy|pieniędzy|forsy|hajsu; brak kasy|pieniędzy|forsy|hajsu; zero kasy|zł|złotych; za zero;
  nie mam|mamy teraz|żadnej|żadnych? kasy|pieniędzy|forsy|hajsu;
  nic nie płacić|wydawać|wydać; nie chcę|chcemy nic? płacić|wydawać !więcej|dużo|za|na|od;
  nie chcę|chcemy nic wydać; bez wydawania pieniędzy;
  free of charge; no money|cash|cost; without money|paying; without spending money|anything;
  don't have any? money|cash; i'm|am broke;
  безкоштовн*; безплатн*; задарма; без грошей; нема|немає грошей; не маю|маємо грошей; вільний вхід
`]]);

/** Trzeci token to data, którą odczyta jeszcze krok z datami. */
export const FREE_AROUND_DATE = createMatcher([[true, `
  nie mam|mamy dziś|dzisiaj|jutro kasy|pieniędzy|forsy|hajsu;
  не маю|маємо сьогодні|завтра грошей
`]]);

/** `false`: limit nie dotyczy pieniędzy. */
export const NO_LIMIT = createMatcher([[true, `
  bez limitu; bez limitu pieniędzy|ceny|cenowego|budżetu|kosztów|wydatków;
  bez ograniczeń cenowych|finansowych|budżetowych;
  cena|koszt|koszty bez znaczenia; cena nie ma znaczenia; cena nie gra roli; cena jest? obojętna;
  pieniądze nie grają roli; budżet jest? nieograniczony|dowolny; nieograniczony budżet;
  no limit; no budget|price limit; without limit; unlimited budget;
  price|money|cost doesn't matter; money is no object; any price|budget;
  без ліміту; без обмежень; ціна не має значення; ціна неважлива; будь -? яка ціна
`], [false, `
  bez limitu czasu|czasowego|godzin|km|kilometrów|odległości|wieku;
  no time|age|distance limit; no limit on time|distance; без ліміту|обмежень часу|віку
`]]);

/** Przy „free” te słowa wcześniej oznaczają cenę. */
export const FREE_PRICE_BEFORE = wordSet(`
  for something anything stuff things events activities completely totally entirely that which that's
  concerts workshops museums
`);
export const FREE_PRICE_BEFORE_BE = wordSet('must should to');

/** „I'm free”: wolny czas. */
export const FREE_PERSON_BEFORE = wordSet("i'm am we're i'll we'll get being");
/** „We are free”, „Saturday is free” to wolny czas, jeśli nie ma po nich rzeczownika. */
export const FREE_MAYBE_BEFORE = wordSet('are is have got be my our some');
export const FREE_TIME_AFTER = wordSet(`
  time day days evening evenings afternoon afternoons morning mornings hour hours slot
  from after until till before between at on this today tomorrow tonight now weekend weekends in all for
  monday tuesday wednesday thursday friday saturday sunday
`);
export const FREE_LINKS_AFTER = wordSet('and but so');
/** „Step-free” i podobne nie mówią o cenie. */
export const FREE_SUFFIX_BEFORE = wordSet('- step barrier stair smoke alcohol gluten sugar');

/** Kwoty w dychach zapisane słowami. Same cyfry („5 dych”) czyta `budget.js`. */
export const SPOKEN_TENS = createMatcher([
  [20, 'dwie|dwóch dychy|dych|dyszki|dyszek'], [30, 'trzy|trzech dychy|dych|dyszki|dyszek'],
  [40, 'cztery|czterech dychy|dych|dyszki|dyszek'], [50, 'pięć|pięciu dych|dyszek'],
  [60, 'sześć|sześciu dych|dyszek'], [70, 'siedem|siedmiu dych|dyszek'],
  [80, 'osiem|ośmiu dych|dyszek'], [90, 'dziewięć|dziewięciu dych|dyszek'],
]);

/** Luźna preferencja: konkretna kwota ma przed nią pierwszeństwo. */
export const PREFERENCE = createMatcher([[true, `
  najlepiej; najchętniej; chętnie; może być; preferably; ideally; maybe; найкраще; бажано; краще
`]]);

/** Część cytowanego fragmentu. Pozwala pominąć walutę („budżet 50”). */
export const BUDGET_LABEL = createMatcher([[true, `
  budżet|budżetu|budżetem|budżecie to|wynosi|mam|jest? :|-?; budget is|of? :|-?; бюджет :|-?
`]]);
/** Też pozwala pominąć walutę, ale nie należy do fragmentu („wydać maks. 50”). */
export const SPEND_VERBS = wordSet(`
  wydać wydawać wydam wydamy zapłacić spend pay витратити витрачати заплатити
`);

/** Początek zakresu kwot, np. „od 20 do 50 zł”. */
export const RANGE_OPENERS = wordSet('od między pomiędzy from between від між');
export const BETWEEN_OPENERS = wordSet('między pomiędzy between між');
export const RANGE_CONNECTORS = wordSet('- do to до');
export const BETWEEN_CONNECTORS = wordSet('a i and і та й');
/** Po tych słowach liczba to godzina („po 18 do 50 zł”). */
export const TIME_OPENERS = wordSet('po o do przed godz godzinie at after until till by before після о до перед -');
/** „Wolne od 18 do 50 zł” to godzina i budżet, a nie zakres cen. */
export const AVAILABILITY = wordSet('wolne wolny wolna wolni wolnego czas free вільний вільна вільні');

/** Dopiski po kwocie. */
export const AMOUNT_SUFFIX = createMatcher([
  ['included', `
    na|od|za osobę|osoby|głowę; od łebka; / os|osoba|osobę .?; za bilet;
    lub|albo mniej;
    per person|ticket; a person|head|ticket; each; or less;
    з|на|за особи|особу|людини|людину; або менше
  `],
  ['unsupported', `
    taniej; mniej !więcej; drożej; więcej; lub|albo|i więcej; zniżki; rabatu; +;
    za|na godzinę|miesiąc|dzień|noc; / h|godz|h; miesięcznie; dziennie;
    cheaper; less; more; or more; off; discount; per|an hour|month|day;
    дешевше; менше; більше; або більше; знижки; на|за годину
  `],
]);
