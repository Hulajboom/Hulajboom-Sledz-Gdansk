import { MINUTE_MS } from '../time.js';

/** Wszystkie progi planera w jednym miejscu. Czasy są w milisekundach. */

/** Dziś plan zaczyna się najwcześniej od `now` zaokrąglonego w górę do 5 minut. */
export const NOW_STEP = 5 * MINUTE_MS;

/** Wydarzenie bez godziny końca (`endEstimated: true`). */
export const ASSUMED_DURATION = 90 * MINUTE_MS;
/** Na wydarzenie z godziną przychodzimy co najmniej tyle wcześniej. */
export const ARRIVE_EARLY = 5 * MINUTE_MS;
/** Wolny czas między punktami. Nie wliczamy do niego dojazdu, posiłku ani `ARRIVE_EARLY`. */
export const MIN_GAP = 15 * MINUTE_MS;

/** Możliwe długości pobytu, od najkrótszej. Podczas wyszukiwania używamy pierwszej. */
export const STAYS = [60, 75, 90].map((minutes) => minutes * MINUTE_MS);
/** Co ile próbujemy opóźnić początek planu, żeby skrócić czekanie. */
export const SHIFT_STEP = 15 * MINUTE_MS;

export const MEAL = 45 * MINUTE_MS;
/** Posiłek wypada po tym czasie od początku planu albo końca poprzedniego posiłku. */
export const MEAL_AFTER = 180 * MINUTE_MS;
/** Jeśli po tej porze zostaje mniej planu, posiłku nie ma. */
export const MEAL_MIN_REST = 60 * MINUTE_MS;
/** Jeśli po tej porze zostaje co najmniej tyle planu, posiłek jest obowiązkowy. */
export const MEAL_REQUIRED_REST = 120 * MINUTE_MS;
/** Posiłek nie może być wcześniej, nawet przed długim wydarzeniem. */
export const MEAL_MIN_ELAPSED = 60 * MINUTE_MS;

export const MAX_ACTIVITIES = 6;
/** Od tylu punktów każdy kolejny dostaje karę `extraActivity`. */
export const COMFORT_ACTIVITIES = 3;
/** Miejsca stałe tylko uzupełniają plan. Dodatkowo każde musi mieć inną kategorię. */
export const MAX_PLACES = 2;

/**
 * Punkty za plan, od najważniejszych. Nowe zainteresowanie jest warte więcej niż wszystko
 * poniżej razem. Dla jednego punktu każda kolejna cecha, aż do rodzaju pozycji, jest warta więcej
 * niż wszystkie następne razem (przy deszczu różnica między `true` i `false` to 400).
 */
export const POINTS = {
  /** Każde wybrane zainteresowanie, do którego pasuje co najmniej jeden punkt. */
  interest: 50_000,
  /** Tylko przy zmianie planu: każdy zachowany punkt. */
  kept: 3000,
  /** Drugi punkt dla tego samego zainteresowania. Trzeci i kolejne nic nie dodają. */
  secondMatch: 1400,
  /** Potwierdzone `stepFree: true`, gdy użytkownik tego potrzebuje. */
  stepFree: 600,
  /** Przy ryzyku deszczu: plus dla `indoor: true`, minus dla `indoor: false`. */
  indoorInRain: 200,
  knownCost: 100,
  timedEvent: 200,
  eventWithHours: 170,
  place: 140,
  /** Czwarty i każdy kolejny punkt dodajemy tylko, gdy jest wyraźnie wartościowy. */
  extraActivity: -150,
  repeatedCategory: -80,
  repeatedVenue: -40,
  transitLeg: -20,
  travelMinute: -1,
  /** Za każde pełne 10 minut czekania ponad wymagane minimum. */
  tenMinutesOfWaiting: -1,
};

/**
 * Granice wyszukiwania. Listę skraca się według zainteresowań, kategorii i godzin
 * (patrz `pickShortlist`), a na końcu sprawdza jeszcze wszystkich kandydatów.
 */
export const SHORTLIST_SIZE = 48;
export const MIN_PER_GROUP = 3;
export const BEAM_WIDTH = 40;
export const MAX_IMPROVEMENTS = 4;

/** Podpowiedzi przy pustym planie. */
export const LONGER_WINDOW_MINUTES = 120;
export const OTHER_DAYS = 7;

/** Zmiany planu (`modifyPlan`). */
export const CLOSER_FACTOR = 0.6;
/** „Bliżej” nie zejdzie poniżej tej odległości. */
export const MIN_MAX_KM = 0.5;
/** Podstawa dla „bliżej”, gdy nie ma ani `maxKm`, ani punktów planu. */
export const DEFAULT_MAX_KM = 5;
export const CHEAPER_FACTOR = 0.7;
export const EVENING_START = '18:00';
export const WINDOW_STEP_MINUTES = 60;
/** „Krócej” zostawia co najmniej tyle okna (dziś liczonego od teraz). */
export const MIN_WINDOW_MINUTES = 60;

/** Największa różnica początku i odległości między odrzuconym punktem a zamiennikiem. */
export const SWAP_MAX_SHIFT = 120 * MINUTE_MS;
export const SWAP_MAX_EXTRA_KM = 3;

/** Limity treści żądania. */
export const MAX_COMMAND_LENGTH = 300;
export const MAX_ID_LENGTH = 100;
export const MAX_EXCLUDED = 100;
export const MAX_CURRENT_ITEMS = 10;
