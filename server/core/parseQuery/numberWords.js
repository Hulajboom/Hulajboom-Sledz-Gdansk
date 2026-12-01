/** Słowa przy liczbach: jednostki, limity i waluta (PL, EN, UK). */
import { STRICT_NEGATION_FILLERS } from './commonWords.js';
import { createMatcher, wordSet } from './phrases.js';

export const CURRENCY = wordSet(`
  zł złoty złote złotych złotówek złotówki pln zloty zlotys
  зл злотий злоті злотих злотого
`);

/** Potocznie dziesiątki złotych: „5 dych” to 50 zł. */
export const TENS_OF_ZLOTY = wordSet('dycha dychy dych dyszka dyszki dyszek');

export const HOUR_UNITS = wordSet('godzina godzinę godziny godzin godzinach godz h hour hours година годину години годин');
export const MINUTE_UNITS = wordSet('minuta minutę minuty minut minutach min minute minutes mins хвилина хвилину хвилини хвилин хв');
export const KM_UNITS = wordSet('km kilometr kilometra kilometry kilometrów kilometre kilometres kilometer kilometers км кілометр кілометри кілометрів');
export const METRE_UNITS = wordSet('m metr metry metrów metres meters м метр метри метрів');
export const AGE_UNITS = wordSet(`
  lat lata latek latka latki latkiem latkę latkowie roku rok roczek letni letnia letnie letnim letnią letniego letniej
  letnich letnimi years year yo
  рік роки років року річний річна річним річною
`);

/** Liczba przed takim słowem nie jest godziną, nawet po „od” lub „do”. */
export const UNITS = new Set([
  ...CURRENCY, ...TENS_OF_ZLOTY, ...HOUR_UNITS, ...MINUTE_UNITS, ...KM_UNITS, ...METRE_UNITS, ...AGE_UNITS,
  ...wordSet(`
    euro eur usd dolarów funtów groszy gr procent % ° stopni
    osób osoby osobę osobą osobami ludzi dzieci dziecka znajomych koleżanek kolegów gości uczestników miejsc biletów
    dzień dni dnia dniach tydzień tygodni tygodnie tygodniach miesiąc miesięcy miesiące razy raz kroków piętro piętrze
    people person persons kids children friends adults tickets days day weeks week months month times steps floor
    осіб особи людей дітей друзів квитків днів дні тижнів тижні місяців місяці разів кроків
  `),
]);

const MAX = 'max';
const MIN = 'min';
const ABOUT = 'about';
const NEGATIVE = 'negative';

/** Słowa przed kwotą, odległością lub czasem dojścia. */
export const LIMIT_MARKERS = createMatcher([
  [MAX, `
    do; max .?; maks .?; maksymalnie; maksimum; maximum; najwyżej; co najwyżej; góra;
    nie więcej|drożej|dłużej|dalej niż; poniżej; taniej|mniej|bliżej|krócej niż; w promieniu; w odległości;
    zmieścić się w;
    up to; at most; no|not more than; under; below; less|cheaper than; within; no|not further|farther than;
    до; не більше|дорожче|далі ніж|за?; максимум; щонайбільше; менше|дешевше ніж|за?; у|в радіусі
  `],
  [MIN, `
    od; ponad; powyżej; minimum; min .?; co najmniej; przynajmniej; więcej|drożej|dłużej|dalej niż;
    from; over; above; more|longer|further than; at least;
    від; понад; більше|дорожче|далі ніж|за?; щонайменше; мінімум
  `],
  [ABOUT, `
    za; po; około; ok .?; koło; blisko; mniej więcej; circa; tylko; jakieś;
    for; about; around; only; за; по; близько; приблизно
  `],
  [NEGATIVE, 'minus; мінус'],
]);

/** Słowa między „nie” a „więcej niż” („nie chcę wydać więcej niż 50 zł”). */
export const LIMIT_NEGATION_FILLERS = new Set([...STRICT_NEGATION_FILLERS, ...wordSet(`
  chcę chcemy mogę możemy wydać wydawać zapłacić płacić przeznaczyć iść chodzić dojść
  want spend pay walk go can
  хочу можу витрачати витратити платити йти ходити
`)]);

export const WALK_AFTER = createMatcher([[true, `
  pieszo; piechotą; na piechotę; na nogach; spacerem; spaceru; marszu; drogi pieszo|piechotą;
  walk; walking; walk away; on foot; пішки; ходьби; ходи
`]]);

export const WALK_BEFORE = createMatcher([[true, `
  dojście|dojścia|pieszo|piechotą|iść|chodzić|marsz; na piechotę; walk|walking; on foot; пішки; йти|ходити
`]]);

/** „3 km od domu” ogranicza odległość także bez „do”. */
export const DISTANCE_AFTER = createMatcher([[true, `
  od domu|mieszkania; ode mnie; stąd; from home|here|me; away; від дому|мене; звідси
`]]);
export const DISTANCE_FROM = wordSet('od from від');

/** Między liczbami w wyliczeniu wieku („3, 5 i 9 lat”). */
export const AGE_CONNECTORS = wordSet('i oraz lub and or і й та або , -');
export const AGE_PREFIX = createMatcher([[true, `
  w wieku; w wieku od; od; do; powyżej; poniżej; ponad; aged; ages; age; over; under; віком; від; до
`]]);
export const AGE_HEADERS = createMatcher([[true, 'w wieku od?; aged; ages; віком від?']]);
