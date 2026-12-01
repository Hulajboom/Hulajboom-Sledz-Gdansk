/** Słowa wspólne dla wszystkich kroków parsera: spójniki, przyimki i przeczenia (PL, EN, UK). */
import { createMatcher, wordSet } from './phrases.js';

/** Po tych skrótach kropka nie kończy zdania. */
export const ABBREVIATIONS = wordSet('ul al pl os św godz nr tel ok np min max maks im вул год св');

/** Spójniki łączące równorzędne elementy. */
export const CONNECTORS = wordSet('i oraz lub albo czy bądź ewentualnie and or і й та або чи , / & +');

/** Spójniki, które dają wybór. */
export const ALTERNATIVES = wordSet('lub albo czy bądź ewentualnie or або чи /');

/** Po tych słowach zaczyna się nowa część zdania. */
export const SENTENCE_LINKS = wordSet('a ale lecz więc tylko but so а але тому');

export const PREPOSITIONS = wordSet(`
  na w we do o z ze za po od u przy
  on in at to for from of the a an any
  на в у до о з із зі за по від
`);

export const NEGATORS = wordSet(`
  nie niekoniecznie bez oprócz prócz poza żaden żadna żadne żadnego żadnej żadnych ani
  not don't doesn't didn't isn't aren't won't can't cannot needn't never without except avoid nor
  не без крім окрім жодних жодного жодної
`);

/** „No” przed takim słowem jest przeczeniem niezależnie od `lang`. */
export const EN_ONLY_AFTER_NO = wordSet(`
  music concert concerts gigs theatre theater movie movies cinema museum museums exhibitions workshops
  sports crafts lectures parties clubs kids children dancing crowds transfers changes outdoor indoor
  walking evening morning afternoon today tomorrow
`);

/** Słowa, które mogą stać między przeczeniem a zainteresowaniem („nie tylko kino” to nie przeczenie). */
export const STRICT_NEGATION_FILLERS = new Set([...PREPOSITIONS, ...wordSet(`
  musi muszą być koniecznie to specjalnie
  necessarily be have has need needs must really too
  обов'язково бути має мусить повинно це
`)]);

export const NEGATION_FILLERS = new Set([...STRICT_NEGATION_FILLERS, ...wordSet('tylko only just тільки лише')]);

/** Dodatkowe słowa przy budżecie i potrzebach („nie mam 50 zł”, „nie chodzę o lasce”). */
export const VERB_NEGATION_FILLERS = new Set([...NEGATION_FILLERS, ...wordSet(`
  mam mamy ma jestem jesteśmy jest będzie będę używam używamy potrzebuję potrzebujemy chodzę chodzi
  jeżdżę poruszam się szukam szukamy chcę chcemy interesuje interesują mnie nas
  am is are use using want looking interested
  маю маємо користуюся ходжу потрібно потрібна потрібен шукаю хочу буде
`)]);

/** Przeczenie po fragmencie. Działa tylko na końcu części zdania („dziś nie mogę, jutro tak”). */
export const AFTER_NEGATION = createMatcher([[true, `
  nie; niekoniecznie; nie mogę|możemy|pasuje|pasują; nie musi|muszą być?; nie mam|mamy czasu; odpada; odpadają;
  not; i can't; doesn't|don't work; is not necessary|required; isn't necessary|required|needed;
  ні; не; не можу|можемо|підходить|обов'язково; не маю часу
`]]);

/** Przed angielskim czasownikiem „do”. */
export const EN_AUXILIARIES = wordSet('can could should would will shall must might do did');
export const TO_DO_OPENERS = wordSet('what things thing something anything nothing stuff want like how');
