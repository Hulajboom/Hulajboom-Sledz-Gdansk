import { fold } from './text.js';

/** @typedef {typeof CATEGORIES[number]} Category */
export const CATEGORIES = /** @type {const} */ ([
  'muzyka', 'teatr', 'film', 'wystawa', 'warsztaty', 'rekodzielo', 'sport_ruch', 'spotkania',
  'rodzina_dzieci', 'wyklad_nauka', 'impreza', 'miasto_spacer', 'inne',
]);

/** Dopasowuje całe słowa z tekstu po `fold()`, więc „sport” nie pasuje do „transport”. */
const words = (pattern) => new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`);

/** Te kategorie wygrywają niezależnie od miejsca słowa w tekście. */
const PRIORITY_RULES = [
  ['rodzina_dzieci', words('(?:dla|z) (?:\\w+ )?(?:dzieci|dziecmi|dziecka|dzieckiem|najmlodszych|maluchow|maluszkow|przedszkolakow)|dla (?:\\w+ )?rodzin\\w*|rodzinn(?:y|a|e|ych|ego|ej)|familijn\\w+|dzieciec\\w+|bajk(?:a|i|e|owy|owa|owe)|przedszkolak\\w*|niemowl\\w+')],
  ['rekodzielo', words('rekodziel\\w*|ceramik(?:a|i|e)|ceramiczn\\w+|garncar\\w+|szydelk\\w+|szyci(?:e|a)|haft(?:u|y|owanie|owania)?|makram(?:a|y|e)|dziergani(?:e|a)|robotki reczne|decoupage|scrapbooking\\w*|bizuteri(?:a|i)|origami')],
];

/** Wygrywa kategoria, której słowo występuje w tekście najwcześniej („Film o sporcie” to film). */
const RULES = [
  ['muzyka', words('muzyk(?:a|i|e|ow)|muzyczn\\w+|koncert\\w*|recital\\w*|jazz\\w*|rock|rocka|rockow\\w+|hip ?-?hop\\w*|orkiestr\\w*|filharmoni\\w*|symfoniczn\\w+|chor|choru|choraln\\w+|organow\\w+|oper(?:a|y|e|ze|owy|owa|owe)|operetk\\w+|spiew(?:anie|ania|u)?')],
  ['teatr', words('teatr|teatru|teatrze|teatrem|teatry|teatraln\\w+|spektakl\\w*|monodram\\w*|kabaret\\w*|stand-?up\\w*|musical\\w*|balet|baletu|balety|baletem|balecie|baletow|pantomim\\w*')],
  ['film', words('film|filmu|filmy|filmow|filmow(?:y|a|e|ego|ej|ych)|kino|kina|kinie|kinow\\w+|seans\\w*|dkf')],
  ['wystawa', words('wystaw(?:a|y|ie|e|o|om|ami|ach)?|wernisaz\\w*|finisaz\\w*|ekspozycj\\w+')],
  ['warsztaty', words('warsztat\\w*|kurs|kursu|kursy|kursow|masterclass')],
  ['sport_ruch', words('sport|sportu|sporty|sportem|sporcie|sportow\\w*|gimnastyk(?:a|i|e)|gimnastyczn\\w+|jog(?:a|i|e)|yoga|pilates\\w*|fitness\\w*|aerobik\\w*|zumb(?:a|y|e)|taniec|tanca|tance|tancem|taneczn\\w+|baletow\\w+|bieg|biegi|biegu|biegow\\w*|biegani(?:e|a)|nordic walking|marszobieg\\w*|rower|roweru|rowerem|rowery|rowerow\\w+|plywani(?:e|a)|kajak\\w*|siatkowk(?:a|i|e)|koszykowk(?:a|i|e)|pilk(?:a|i|e) nozn(?:a|ej|e)|tenis\\w*|szermierk(?:a|i|e)|tai ?-?chi|zajecia ruchowe|ruchow(?:y|a|e|ych)|aktywnosc(?:i)? fizyczn(?:a|ej)|mecz|meczu|mecze')],
  ['miasto_spacer', words('spacer|spaceru|spacery|spacerem|spacerow\\w*|wycieczk\\w+|zwiedzani(?:e|a)|oprowadzani(?:e|a)|questing\\w*')],
  ['wyklad_nauka', words('wyklad|wykladu|wyklady|wykladow|prelekcj\\w+|nauk(?:a|i) (?:dla|w|i)|naukow\\w+|popularnonaukow\\w+|konferencj\\w+|seminari\\w+|webinar\\w*|debat(?:a|y|e)|sympozj\\w+|odczyt|odczytu|astronomi\\w+|eksperyment\\w*')],
  ['impreza', words('imprez(?:a|y|e)|festyn\\w*|jarmark\\w*|kiermasz\\w*|piknik\\w*|potancowk\\w+|dyskotek\\w+|bal|balu|bale|sylwestr\\w*|karnawal\\w*|karaoke|party')],
  ['spotkania', words('spotkani(?:e|a|u|em)|spotkajmy|dyskusj\\w+|dyskusyjn\\w+|integracj\\w+|integracyjn\\w+|planszowk\\w+|gry planszowe|gier planszowych|rozmow(?:a|y|e)|konwersacj\\w+|sasiedzk\\w+|dkk|book ?club\\w*|klub\\w* (?:ksiazki|ksiazkow\\w+|czytelnicz\\w+|dyskusyjn\\w+)')],
];
/** Sam festiwal nie mówi, jakiego rodzaju jest wydarzenie, więc sprawdzamy go na końcu. */
const FESTIVAL = words('festiwal\\w*');
/**
 * „Jarmark”, „kiermasz” czy „festyn” często są tematem („wykład o jarmarkach”), a nie rodzajem
 * wydarzenia, więc `impreza` przegrywa z każdą inną kategorią z tego samego tekstu.
 */
const WEAK = new Set(['impreza']);

/**
 * Wszystkie kategorie pasujące do tekstu, od najważniejszej, oraz informacja, czy tekst mówi
 * tylko o festiwalu.
 */
function matchCategories(text) {
  const folded = fold(text);
  const priority = PRIORITY_RULES.filter(([, pattern]) => pattern.test(folded)).map(([name]) => name);
  const others = RULES
    .map(([name, pattern]) => ({ name, index: folded.search(pattern) }))
    .filter(({ index }) => index !== -1)
    .sort((a, b) => a.index - b.index)
    .map(({ name }) => name);
  const found = [...priority, ...others];
  const strong = found.filter((name) => !WEAK.has(name));
  const categories = strong.length > 0 ? [...strong, ...found.filter((name) => WEAK.has(name))] : found;
  return { categories, festival: found.length === 0 && FESTIVAL.test(folded) };
}

/**
 * Ustala kategorię z mapy słów kluczowych. Kolejno sprawdza kategorię podaną przez źródło,
 * tytuł i tagi. Opisu używa tylko wtedy, gdy pasuje do dokładnie jednej kategorii.
 *
 * @param {{ category?: string | null, title?: string | null, tags?: string[], description?: string | null }} activity
 * @returns {Category} `inne`, gdy nic nie pasuje
 */
export function categorize({ category, title, tags = [], description } = {}) {
  if (CATEGORIES.includes(category)) return category;
  let festival = false;
  for (const text of [category, title, tags.join(', ')]) {
    const found = text ? matchCategories(text) : { categories: [], festival: false };
    if (found.categories.length > 0) return found.categories[0];
    festival ||= found.festival;
  }
  // Festiwal bez rodzaju (np. festiwal koncertów): rodzaj z opisu, a bez niego `impreza`.
  const { categories } = description ? matchCategories(description) : { categories: [] };
  const strong = categories.filter((name) => !WEAK.has(name));
  if (strong.length === 1) return strong[0];
  if (festival) return 'impreza';
  return categories.length === 1 ? categories[0] : 'inne';
}

const INDOOR_PLACE = words('bibliotek(?:a|i|e|ce)|muzeum|teatr|teatru|teatrze|kino|kina|kinie|dom(?:u|em)? kultury');
/** Nazwa miejsca wskazuje, że może chodzić o teren na zewnątrz („Teatr Leśny”, „plac przed kinem”). */
const UNSURE_PLACE = words('park\\w*|plac|placu|ogrod\\w*|dziedzin\\w+|przed|przy|obok|kolo|amfiteatr\\w*|lesn\\w+|letni\\w*|plener\\w*|skansen\\w*|plaz(?:a|y|e)|mol(?:o|a|u)|skwer\\w*|ulic\\w+|samochodow\\w+|wirtualn\\w+|online');
const OUTDOOR_TEXT = words('plener|pleneru|plenerze|plenerow\\w+|park|parku|parki|spacer|spaceru|spacery|spacerem|spacerze|spacerow(?:y|a|e|ych)?');
/** Nazwy z „parkiem”, które nie oznaczają terenu zielonego, oraz samo sąsiedztwo parku. */
const FALSE_OUTDOOR = words('(?:park|parku) (?:\\w+-)?(?:naukow\\w+|technolog\\w+|wodn\\w+|trampolin|handlow\\w+|rozrywki|inn)|(?:przy|obok|kolo|nieopodal|niedaleko) (?:\\w+ )?parku|wirtualn\\w+ spacer\\w*|spacer\\w* wirtualn\\w+');
/** Przy tych określeniach z tekstu nie wynika jednoznacznie, że wydarzenie jest na zewnątrz. */
const UNSURE_TEXT = words('sal(?:a|i|e)|budynk\\w+|wewnatrz|pod dachem|w razie \\w+(?: \\w+)?|online|wirtualn\\w+|nie (?:\\w+ ){0,3}(?:w )?(?:plener\\w*|park\\w*|spacer\\w*)');
const ONLINE = words('online|on-line|wirtualn\\w+');

/**
 * Pod dachem czy na zewnątrz. Odpowiada tylko na podstawie jednoznacznej reguły.
 * `null`, gdy brak wskazówek albo są sprzeczne (np. spacer zaczynający się w bibliotece).
 *
 * @param {object} signals
 * @param {string | null} [signals.venueType] typ miejsca, np. z `venues.json`
 * @param {string | null} [signals.venueName]
 * @param {boolean | null} [signals.venueIndoor] wartość `indoor` z `venues.json`
 * @param {string | null} [signals.title]
 * @param {string | null} [signals.description]
 * @returns {boolean | null}
 */
export function inferIndoor({ venueType, venueName, venueIndoor = null, title, description } = {}) {
  const place = fold(`${venueType ?? ''}; ${venueName ?? ''}`);
  const text = fold(`${title ?? ''}; ${description ?? ''}`);
  if (ONLINE.test(text)) return null;

  const indoor = venueIndoor === true || (INDOOR_PLACE.test(place) && !UNSURE_PLACE.test(place));
  const outdoorText = OUTDOOR_TEXT.test(text.replace(new RegExp(FALSE_OUTDOOR, 'g'), ' '));
  const outdoor = venueIndoor === false || outdoorText;
  if (indoor === outdoor) return null;
  if (indoor) return true;
  return UNSURE_TEXT.test(text) ? null : false;
}
