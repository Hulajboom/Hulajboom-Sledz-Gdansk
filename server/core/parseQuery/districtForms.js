/**
 * Odmienione nazwy dzielnic. Klucz to `id` z `data/districts.json`. Mianowników i nazw
 * potocznych tu nie ma, bo pochodzą z danych. Parser pomija wpisy, których `id` nie ma w danych.
 *
 * - `gen`: dopełniacz („z Oruni”), `loc`: miejscownik („na Oruni”)
 * - `acc`: biernik, ale tylko inny niż pozostałe formy. Oznacza cel („na Zaspę”), a nie start.
 * - `names`: inne zapisy w mianowniku (ukraińskie nazwy głównych dzielnic)
 *
 * Myślnik jest opcjonalny („Zaspa Młyniec”), a wielkość liter i znaki diakrytyczne nie mają
 * znaczenia. Formy z różnych języków mogą być na jednej liście.
 *
 * @type {Record<string, { gen?: string[], loc?: string[], acc?: string[], names?: string[] }>}
 */
export const DISTRICT_FORMS = {
  aniolki: { gen: ['Aniołków'], loc: ['Aniołkach'] },
  bretowo: { gen: ['Brętowa'], loc: ['Brętowie'] },
  brzezno: {
    gen: ['Brzeźna', 'Бжезна'], loc: ['Brzeźnie', 'Бжезні', 'Бжезно'], names: ['Бжезно', 'Бжезьно'],
  },
  chelm: { gen: ['Chełmu', 'Chełma', 'Хелма', 'Хелму'], loc: ['Chełmie', 'Хелмі'], names: ['Хелм'] },
  jasien: { gen: ['Jasienia'], loc: ['Jasieniu'] },
  kokoszki: { gen: ['Kokoszek'], loc: ['Kokoszkach'] },
  'krakowiec-gorki-zachodnie': {
    gen: ['Krakowca-Górek Zachodnich'], loc: ['Krakowcu-Górkach Zachodnich'],
  },
  letnica: {
    gen: ['Letnicy', 'Летниці'], loc: ['Letnicy', 'Летниці'], acc: ['Letnicę', 'Летницю'], names: ['Летниця'],
  },
  matarnia: { gen: ['Matarni'], loc: ['Matarni'], acc: ['Matarnię'] },
  mlyniska: { gen: ['Młynisk'], loc: ['Młyniskach'] },
  'nowy-port': {
    gen: ['Nowego Portu', 'Нового Порту'],
    loc: ['Nowym Porcie', 'Новому Порту', 'Новому Порті'],
    names: ['Новий Порт'],
  },
  oliwa: {
    gen: ['Oliwy', 'Оліви', 'Оливи'],
    loc: ['Oliwie', 'Оліві', 'Оливі'],
    acc: ['Oliwę', 'Оліву', 'Оливу'],
    names: ['Оліва', 'Олива'],
  },
  olszynka: { gen: ['Olszynki'], loc: ['Olszynce'], acc: ['Olszynkę'] },
  'orunia-sw-wojciech-lipce': {
    gen: ['Oruni-Św. Wojciecha-Lipiec', 'Oruni-Świętego Wojciecha-Lipiec'],
    loc: ['Oruni-Św. Wojciechu-Lipcach', 'Oruni-Świętym Wojciechu-Lipcach'],
  },
  'orunia-gorna-gdansk-poludnie': {
    gen: ['Oruni Górnej-Gdańska Południe', 'Oruni Górnej-Gdańska Południa', 'Oruni Górnej-Gdańsk Południe'],
    loc: ['Oruni Górnej-Gdańsku Południe', 'Oruni Górnej-Gdańsku Południu', 'Oruni Górnej-Gdańsk Południe'],
  },
  osowa: { gen: ['Osowej', 'Osowy'], loc: ['Osowej', 'Osowie'], acc: ['Osową', 'Osowę'] },
  'piecki-migowo': {
    gen: ['Piecek-Migowa', 'Piecków-Migowa', 'Moreny', 'Морени'],
    loc: ['Pieckach-Migowie', 'Morenie', 'Морені'],
    acc: ['Morenę', 'Морену'],
    names: ['Морена'],
  },
  przerobka: { gen: ['Przeróbki'], loc: ['Przeróbce'], acc: ['Przeróbkę'] },
  'przymorze-male': { gen: ['Przymorza Małego'], loc: ['Przymorzu Małym'] },
  'przymorze-wielkie': { gen: ['Przymorza Wielkiego'], loc: ['Przymorzu Wielkim'] },
  rudniki: { gen: ['Rudnik', 'Rudników'], loc: ['Rudnikach'] },
  siedlce: { gen: ['Siedlec', 'Siedlc'], loc: ['Siedlcach'] },
  stogi: { gen: ['Stogów', 'Стогів'], loc: ['Stogach', 'Стогах'], names: ['Стоги'] },
  strzyza: { gen: ['Strzyży'], loc: ['Strzyży'], acc: ['Strzyżę'] },
  suchanino: { gen: ['Suchanina'], loc: ['Suchaninie'] },
  srodmiescie: {
    gen: ['Śródmieścia', 'Середмістя'], loc: ['Śródmieściu', 'Середмісті'], names: ['Середмістя'],
  },
  'ujescisko-lostowice': { gen: ['Ujeściska-Łostowic'], loc: ['Ujeścisku-Łostowicach'] },
  'vii-dwor': {
    gen: ['VII Dworu', 'Siódmego Dworu', '7 Dworu'],
    loc: ['VII Dworze', 'Siódmym Dworze', '7 Dworze'],
    names: ['7 Dwór'],
  },
  'wrzeszcz-dolny': {
    gen: ['Wrzeszcza Dolnego', 'Dolnego Wrzeszcza'], loc: ['Wrzeszczu Dolnym', 'Dolnym Wrzeszczu'],
  },
  'wrzeszcz-gorny': {
    gen: ['Wrzeszcza Górnego', 'Górnego Wrzeszcza'], loc: ['Wrzeszczu Górnym', 'Górnym Wrzeszczu'],
  },
  'wyspa-sobieszewska': {
    gen: ['Wyspy Sobieszewskiej'], loc: ['Wyspie Sobieszewskiej'], acc: ['Wyspę Sobieszewską'],
  },
  'wzgorze-mickiewicza': { gen: ['Wzgórza Mickiewicza'], loc: ['Wzgórzu Mickiewicza'] },
  'zaspa-mlyniec': {
    gen: ['Zaspy-Młyńca', 'Zaspa-Młyńca'], loc: ['Zaspie-Młyńcu', 'Zaspa-Młyńcu'], acc: ['Zaspę-Młyniec'],
  },
  'zaspa-rozstaje': {
    gen: ['Zaspy-Rozstajów', 'Zaspy-Rozstai', 'Zaspy-Rozstaje'],
    loc: ['Zaspie-Rozstajach', 'Zaspie-Rozstaje'],
    acc: ['Zaspę-Rozstaje'],
  },
  'zabianka-wejhera-jelitkowo-tysiaclecia': {
    gen: ['Żabianki-Wejhera-Jelitkowa-Tysiąclecia'], loc: ['Żabiance-Wejhera-Jelitkowie-Tysiąclecia'],
  },
  zaspa: { gen: ['Zaspy', 'Заспи'], loc: ['Zaspie', 'Заспі'], acc: ['Zaspę', 'Заспу'], names: ['Заспа'] },
  przymorze: {
    gen: ['Przymorza', 'Приможа', "Пшимор'я", 'Пшиможа'],
    loc: ['Przymorzu', 'Приможу', 'Приможі', 'Пшиможу', 'Пшиможі'],
    names: ['Приможе', 'Пшиможе', 'Пжиможе'],
  },
  wrzeszcz: {
    gen: ['Wrzeszcza', 'Вжеща', 'Вжешча'],
    loc: ['Wrzeszczu', 'Вжещі', 'Вжещу', 'Вжешчі', 'Вжешчу'],
    names: ['Вжещ', 'Вжешч', 'Вжещч'],
  },
  orunia: { gen: ['Oruni', 'Оруні'], loc: ['Oruni', 'Оруні'], acc: ['Orunię', 'Оруню'], names: ['Оруня'] },
  'swiety-wojciech': {
    gen: ['Świętego Wojciecha', 'Św. Wojciecha'], loc: ['Świętym Wojciechu', 'Św. Wojciechu'],
  },
  lipce: { gen: ['Lipiec'], loc: ['Lipcach'] },
  'orunia-gorna': { gen: ['Oruni Górnej'], loc: ['Oruni Górnej'], acc: ['Orunię Górną'] },
  mackowy: { gen: ['Maćków', 'Maćkowych'], loc: ['Maćkowach', 'Maćkowych'] },
  'stare-miasto': {
    gen: ['Starego Miasta', 'Старого Міста'],
    loc: ['Starym Mieście', 'Старому Місті'],
    names: ['Старе Місто'],
  },
  'glowne-miasto': {
    gen: ['Głównego Miasta', 'Головного Міста'],
    loc: ['Głównym Mieście', 'Головному Місті'],
    names: ['Головне Місто'],
  },
  'dolne-miasto': { gen: ['Dolnego Miasta'], loc: ['Dolnym Mieście'] },
  'stare-przedmiescie': { gen: ['Starego Przedmieścia'], loc: ['Starym Przedmieściu'] },
  zabianka: {
    gen: ['Żabianki', "Жаб'янки"],
    loc: ['Żabiance', "Жаб'янці"],
    acc: ['Żabiankę', "Жаб'янку"],
    names: ["Жаб'янка"],
  },
  jelitkowo: {
    gen: ['Jelitkowa', 'Єліткова', 'Єлітково'], loc: ['Jelitkowie', 'Єліткові', 'Єлітково'], names: ['Єлітково'],
  },
  piecki: { gen: ['Piecek', 'Piecków'], loc: ['Pieckach'] },
  migowo: { gen: ['Migowa'], loc: ['Migowie'] },
  niedzwiednik: { gen: ['Niedźwiednika'], loc: ['Niedźwiedniku'] },
  ujescisko: { gen: ['Ujeściska'], loc: ['Ujeścisku'] },
  lostowice: { gen: ['Łostowic'], loc: ['Łostowicach'] },
  krakowiec: { gen: ['Krakowca'], loc: ['Krakowcu'] },
  'gorki-zachodnie': { gen: ['Górek Zachodnich'], loc: ['Górkach Zachodnich'] },
  sobieszewo: { gen: ['Sobieszewa'], loc: ['Sobieszewie'] },
};

/**
 * Formy równe zwykłym słowom, które są dzielnicą tylko po przyimku. „Lipiec” to też miesiąc,
 * więc rozpoznajemy „z Lipiec”, ale nie samo „lipiec”.
 */
export const FORMS_NEEDING_PREPOSITION = new Set(['lipiec']);

/**
 * Nazwy, które są też zwykłymi słowami. Nie oznaczają dzielnicy, gdy zaraz po nich stoi jedna
 * z tych fraz. Innych zwykłych znaczeń (np. „aniołki” na końcu zdania) nie odróżniamy.
 */
export const NOT_A_PLACE_BEFORE = [
  ['oliwa', 'z oliwek; z pestek; extra; do sałat*; do smażenia'],
  ['zaspa', 'śniegu; śnieżn*'],
  ['przerobka', 'ubrań; odzieży; mebli; zdjęć; rzeczy'],
  ['aniolki', 'z masy; z papieru; z gipsu; z szyszek; na choinkę'],
  ['stogi', 'siana'],
];
