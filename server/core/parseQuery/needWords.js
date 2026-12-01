/** Potrzeby (PL, EN, UK). Wieku, zdrowia i płci nie zapisujemy: liczą się tylko poniższe parametry. */
import { createMatcher, wordSet } from './phrases.js';

/** Wolne tempo i krótkie dojścia. */
export const SLOW_WALK = createMatcher([[true, `
  chodzę|chodzi|chodzimy|poruszam|poruszać się? o lasce|kulach; o lasce; o kulach;
  chodzę|chodzi|poruszam z laską;
  chodzę o lasce i|oraz bardzo? wolno|powoli;
  bardzo? wolno|powoli chodzę|chodzi|chodzimy|idę|spaceruję; bardzo? wolno się poruszam;
  chodzę|chodzi|chodzimy|idę|spaceruję się? bardzo|dość|raczej? wolno|powoli;
  poruszam|porusza|poruszać się bardzo|dość|raczej? wolno|powoli;
  nie mogę szybko chodzić|iść; wolnym krokiem|tempem; w? wolnym tempie; w? powolnym tempie; powoli;
  trudno|ciężko mi? się? chodzić|poruszać; ciężko mi? się? chodzi;
  problem|problemy|trudność|trudności|kłopot|kłopoty z chodzeniem; problem|problemy|trudności z poruszaniem się;
  i? walk|walks very? slowly|slow; slowly; at? a? slow pace; slow walker; with? a? walking stick;
  with? a cane; on crutches; trouble|difficulty walking;
  з паличкою|палицею|ціпком; на милицях; дуже? повільно ходжу|ходить; ходжу|ходить дуже? повільно; повільно;
  важко ходити; повільним кроком
`]]);

export const SHORT_WALKS = createMatcher([[true, `
  krótkie dojścia|dojście; mało chodzenia; nie mogę daleko|długo|dużo chodzić; short walks; little walking;
  не можу далеко|довго|багато ходити
`]]);

export const STEP_FREE = createMatcher([[true, `
  na|z wózku|wózkiem; wózek; wózku; wózkiem; wózka; spacerówka; spacerówką; spacerówki;
  bez schodów|barier; unikam schodów; nie mogę wchodzić|chodzić? po schodach; nie wejdę po schodach;
  in|with? a? wheelchair|wheelchairs; wheelchair accessible|user?; with? a? stroller|pram|pushchair|buggy;
  step|barrier -? free; no|without|avoid stairs|steps;
  на|з|із возику|візку|візком|коляскою|колясці; візок; візка; коляска; коляски; без сходів; без бар'єрів
`]]);

/**
 * Po frazie `open` może stać dowolne miejsce. Przed dzielnicą („niedaleko Oliwy”) nadal ogranicza
 * odległość, ale przed nieznanym słowem („niedaleko morza”) nie dotyczy punktu startu.
 */
export const NEARBY = createMatcher([
  ['home', `
    niedaleko|blisko|obok|nieopodal od? domu|mieszkania !kultury|sąsiedzkiego; niedaleko|blisko ode? mnie;
    w pobliżu domu|mieszkania !kultury|sąsiedzkiego; w mojej|najbliższej|bliskiej okolicy; po sąsiedzku;
    nie za|zbyt? daleko od? domu|mieszkania|mnie; niezbyt daleko od? domu|mnie;
    nearby; not too? far from home|me|here; near my? home|house|place; near me|here; close to my? home|house|place; close to me; close by;
    in the area|neighbourhood|neighborhood; around here;
    недалеко|неподалік|близько від|до? дому|мене; поруч із|з домом; поблизу|біля дому; біля мене
  `],
  ['open', `
    niedaleko; nie za|zbyt? daleko; niezbyt daleko; blisko; nieopodal; w pobliżu; w okolicy; w okolicach;
    near; close to; not too? far;
    недалеко; неподалік; поруч; поблизу; близько
  `],
]);

const RAIN_IF = 'jeśli|jeżeli|gdy|gdyby|kiedy|jak|skoro|bo';

/** Deszcz i „pod dachem”. Tylko dla wyraźnych fraz, bo filtr jest ścisły. */
export const INDOOR = createMatcher([[true, `
  ${RAIN_IF}? ma|będzie|zacznie padać|lać; ${RAIN_IF}? pada|popada|leje deszcz?; ${RAIN_IF} padało|deszcz|ulewa;
  ${RAIN_IF} będzie|jest deszcz|deszczowo|ulewa; pada deszcz; deszczow*; w|na deszcz|deszczu|ulewę; w czasie deszczu;
  podczas deszczu; w razie|przypadku deszczu|ulewy|niepogody; w razie złej pogody;
  pod dachem; w budynku; w pomieszczeniu|pomieszczeniach; wewnątrz;
  indoor; indoors; inside; under a? roof;
  if|when|because|since? it rains; if|when|because|since? it's raining; if|when it is raining;
  if|when? it's? going to rain; if|when it starts raining; in case of rain; in the rain; in rain; rainy;
  якщо|коли|бо? буде|йде|піде|йтиме|іде дощ; якщо|коли дощ|дощитиме|дощить; у|в|під дощ; під час дощу;
  на випадок|у разі|в разі дощу; дощов*; під дахом; у|в приміщенні; всередині; усередині
`]]);

/** „Nawet gdy pada” nie oznacza, że musi być pod dachem. */
export const RAIN_IS_FINE_BEFORE = createMatcher([[true, `
  nawet; mimo; pomimo; even; despite; навіть; попри
`]]);
export const RAIN_IS_FINE_AFTER = createMatcher([[true, `
  mi? nie przeszkadza; nie jest problemem; to nie problem; doesn't matter|bother me?; is fine; is ok; не заважає
`]]);

/** API nie ma filtra miejsc na zewnątrz, więc te frazy są niezrozumiane. */
export const OUTDOOR = createMatcher([[true, `
  na? świeżym powietrzu; na zewnątrz; na dworze|dworzu; w? plenerze; plener; plenerow*; pod chmurką; pod gołym niebem;
  outdoor; outdoors; outside; open -? air; in the open; in? the? fresh air;
  на? свіжому повітрі; надворі; просто неба; під відкритим небом
`]]);

/** Między wykluczającymi się frazami, np. „pod dachem albo na zewnątrz”. */
export const CHOICE_WORDS = wordSet('i oraz lub albo czy and or і та або чи /');
