/** Słowa wokół nazwy dzielnicy, które mówią, czy to punkt startu, czy cel. */
import { createMatcher, wordSet } from './phrases.js';

/** Dopełniacz po tych przyimkach oznacza, skąd ktoś rusza. */
export const ORIGIN_PREPOSITIONS = wordSet('z ze od from з із зі від');

export const PLACE_PREPOSITIONS = wordSet('na w we koło obok przy in at on на в у біля коло');

/** Po tych przyimkach podajemy cel. Parametry API nie mają celu, więc takie nazwy odrzucamy. */
export const DESTINATION = createMatcher([[true, `
  do; w stronę|kierunku; towards|toward; до; в|у бік; у|в напрямку
`]]);

/** Przyimki, po których „Lipiec” jest dzielnicą, a nie miesiącem. */
export const GENITIVE_PREPOSITIONS = wordSet('z ze od do koło obok niedaleko blisko okolic okolicach okolicy');

/** Wyraźny start, pewniejszy niż miejsce zamieszkania. */
export const START_VERBS = wordSet(`
  start startuję startujemy ruszam ruszamy wyruszam wyruszamy wychodzę wychodzimy wyjeżdżam wyjeżdżamy
  jadę jedziemy idę idziemy zaczynam zaczynamy
  starting leaving departing
  стартую вирушаю вирушаємо виїжджаю виїжджаємо починаю починаємо
`);

export const HOME_VERBS = wordSet(`
  mieszkam mieszkamy mieszka mieszkanie mieszkania dom domu
  live living based staying
  живу живемо мешкаю мешкаємо
`);

/** „Jestem” opisuje miejsce tylko tuż przed nim (por. „jestem fanką koncertów w Oliwie”). */
export const BE_VERBS = wordSet("jestem jesteśmy będę i'm am we're знаходжуся знаходимося я");

/** „Pojechać na Przymorze” to cel, chociaż biernik jest taki sam jak mianownik. */
export const MOVEMENT_VERBS = wordSet(`
  jadę jedziemy jechać pojadę pojechać dojechać iść idę pójść pójdę wybrać wybieram się dotrzeć dojść
  go going get travel head heading
  їду їдемо їхати поїхати піти йти йду доїхати дістатися
`);

/** Dodatkowe słowa między przeczeniem a dzielnicą („nie mieszkam na Zaspie”). */
export const START_NEGATION_FILLERS = wordSet(`
  mieszkam jestem lubię chcę chcemy iść jechać jadę
  live like want going go
  живу мешкаю люблю хочу їхати
`);
