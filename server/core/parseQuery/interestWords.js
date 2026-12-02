/** Zainteresowania (PL, EN, UK) i słowa, które je wykluczają. Wartości to kategorie z `classify.js`. */
import { createMatcher, wordSet } from './phrases.js';

/**
 * „Poznać ludzi” oznacza spotkania i warsztaty (PROMPT §5). Pozostałe frazy o towarzystwie
 * („nie siedzieć sama”, „pogadać”) oznaczają tylko spotkania.
 */
export const INTERESTS = createMatcher([
  [['muzyka'], `
    muzyk|muzyka|muzyki|muzykę|muzyką|muzyce; muzyczn*; koncert*; koncercie; recital*; jazz*; blues*; rock|rocka|rockow*;
    hip -? hop*; orkiestr*; filharmoni*; opera|opery|operę|operze|operowy|operowe; chór|chóru|chóry;
    śpiew|śpiewać|śpiewanie|śpiewania|pośpiewać;
    music; live music; concert|concerts; gig|gigs; choir; orchestra; singing;
    музика|музики|музику|музикою|музиці; музичн*; концерт*; джаз*; рок -? концерт*; оркестр*; опера|опери|оперу; співати
  `],
  [['teatr'], `
    teatr*; spektakl*; przedstawieni*; kabaret*; kabarecie; stand -? up|upy|upu; standup*; musical|musicalu|musicale; balet|baletu|balety|balecie;
    theatre|theatres|theater|theaters; ballet; comedy show;
    театр*; вистава|вистави|виставу|виставі|виставою|вистав; спектакл*; балет*
  `],
  [['film'], `
    film|filmu|filmy|filmów|filmem|filmie|filmow*; kino|kina|kinie|kinem|kinow*; seans|seansu|seanse|seansie;
    films; movie|movies; cinema|cinemas;
    кіно; кінотеатр*; фільм*; кіносеанс*
  `],
  [['wystawa'], `
    wystaw|wystawa|wystawy|wystawę|wystawie|wystawą|wystawach; galeria|galerii|galerię|galerie !handlow*;
    muze*; wernisaż*; sztuka|sztuki|sztukę|sztuką|sztuce;
    exhibition|exhibitions; exhibit|exhibits; gallery|galleries; museum|museums; art;
    виставк*; виставок; виставці; галере*; музе*; мистецтв*
  `],
  [['warsztaty'], `
    warsztat|warsztacie|warsztaty|warsztatów|warsztatach|warsztatami|warsztatowe !samochodow*; kurs|kursie|kursy|kursu|kursów|kursach;
    workshop|workshops; masterclass; master class; course|courses;
    майстер -? клас*; воркшоп*; майстерн*; курс|курси|курсів
  `],
  [['rekodzielo'], `
    rękodzieł*; szydełk*; ceramik|ceramika|ceramiki|ceramikę|ceramice; ceramiczn*; garncar*; haft*; robótki ręczne;
    robótek ręcznych; na drutach; szycie|szycia|szyć; dzierga*; makram*; origami; lepienie|lepić z gliny;
    craft|crafts; handicraft|handicrafts; crochet*; knitting; pottery; ceramics; sewing; embroidery;
    рукоділл*; кераміка|кераміки|кераміку|кераміці; гончар*; в'язання; вишив*; шиття; плетіння
  `],
  [['sport_ruch'], `
    sport|sportu|sporty|sportem|sporcie|sportow*; poruszać się; poruszyć się?; się trochę? poruszyć|poruszać;
    trochę poruszyć; ruszyć się; się trochę? ruszyć; rozruszać się?; się rozruszać; trochę|więcej ruchu; ruchow*;
    aktywność fizyczna|fizyczną; ćwiczyć; poćwiczyć; ćwiczenia|ćwiczeń; gimnasty*; joga|jogi|jogę|jodze; pilates*;
    fitness*; aerobik*; zumba|zumby|zumbę; bieganie|biegania|biegać|pobiegać|bieg|biegu|biegi; taniec|tańca|tańcu|tańce|tańców|tańcem;
    tańczyć|potańczyć; taneczn*; rower|rowery|rowerów|rowerow*; na rowerze; basen|basenu|basenie; pływać|popływać|pływanie|pływania;
    siłowni*; piłka|piłkę nożna|nożną; piłki nożnej; siatkówk*; siatkówce; koszykówk*; koszykówce; tenis|tenisa; nordic walking;
    lodowisko|lodowiska|lodowisku; łyżwy|łyżwach; trening|treningu|treningi;
    sport|sports; exercise; workout; yoga; gym; fitness; running; jogging; dance|dancing; swimming; gymnastics;
    cycling; ice skating; move around? a? bit|little; get moving; be active; physical activity;
    спорт*; рухатися|рухатись|порухатися|порухатись; гімнастик*; гімнастиці; йога|йоги|йогу|йозі; фітнес; бігати|біг; танці|танець|танцювати;
    плавати|плавання|басейн; тренування; вправи
  `],
  [['spotkania'], `
    spotkać|spotkanie|spotkania|spotkań|spotkaniach; nie chcę? siedzieć|być ciągle|znów? sam|sama|samemu|samej|samotnie;
    nie lubię siedzieć|być sam|sama; towarzystwo|towarzystwa|towarzystwie|towarzystwem; towarzysk*;
    pogadać; porozmawiać; pogawędzić; wśród|do|z ludzi|ludźmi; integracj*; integracyjn*; planszówk*; planszówce; gry|gier planszowe|planszowych;
    meetup|meetups; meeting|meetings; hang out; socialise; socialize; some|for company; be|sit with|around people;
    not be|sit|stay alone; chat|talk with|to people; board games;
    не сидіти самій|самому|сама|сам; товариство|товаристві|товариства; поговорити; поспілкуватися|поспілкуватись;
    спілкування; компанія|компанії|компанію; зустріч|зустрічі; серед людей; настільні ігри
  `],
  [['spotkania', 'warsztaty'], `
    poznać|poznawać|poznam|poznamy nowych|innych|ciekawych? ludzi; poznać|poznam kogoś|znajomych; poznać nowych znajomych|przyjaciół;
    zawrzeć|nawiązać nowe? znajomości; nowe znajomości; nowi|nowych znajomi|znajomych;
    meet new|other|some? people; meet someone|others; make|find new? friends; new friends; get to know new? people;
    познайомитися|познайомитись з|із новими? людьми; нові знайомства; знайти|завести нових? друзів
  `],
  [['spotkania', 'warsztaty', 'miasto_spacer'], `
    poznać|poznawać nowych? ludzi i|oraz miasto|gdańsk; poznać miasto|gdańsk i|oraz nowych? ludzi;
    meet new? people and see|explore|discover the? city|town|gdansk;
    meet new? people and get to know the? city|town|gdansk; get to know people and the? city|town|gdansk;
    get to know the? city|town|gdansk and people;
    познайомитися|познайомитись з|із новими? людьми та|і|й з|із? містом|гданськом;
    познайомитися|познайомитись з|із містом|гданськом та|і|й з|із? людьми
  `],
  [['wyklad_nauka'], `
    wykład*; prelekcj*; naukow*; popularnonaukow*; nauka|naukę|nauki !tańca|jazdy|języka|gry|szydełkowania|pływania;
    odczyt|odczyty; debat*; debacie; seminari*; konferencj*;
    lecture|lectures; science; seminar|seminars;
    лекці*; наука|науку|науки; науков*; семінар*
  `],
  [['impreza'], `
    imprez|impreza|imprezę|imprezy|imprezie|imprezow*; poimprezować; dyskotek*; dyskotece; potańcówk*; potańcówce; festyn*; jarmark*;
    party|parties; partying; clubbing; nightclub*; disco;
    вечірк*; вечірці; дискотек*; дискотеці; тусовк*; тусовці
  `],
  [['miasto_spacer'], `
    poznać|zobaczyć miasto|gdańsk|okolicę|zabytki; zwiedzać|zwiedzić|pozwiedzać|zwiedzanie|zwiedzania;
    spacer|spaceru|spacery|spacerów|spacerem|spacerze; spacerować|pospacerować; wycieczk*; wycieczce; zabytk*; przejść się; się przejść;
    explore|discover|see|know the? city|town|gdansk; get to know the? city|town|gdansk; sightseeing; city tour|tours;
    walking tour|tours; go for? a? walk; take? a walk; stroll;
    пізнати|побачити|дослідити місто|гданськ; познайомитися|познайомитись з|із містом|гданськом; прогулянк*; прогулянці;
    прогулятися|прогулятись; погуляти; екскурсі*
  `],
]);

const CHILD_FORMS = `dziećmi|dzieckiem|córką|córeczką|córkami|synem|synkiem|synami|wnukiem|wnuczkiem|wnuczką|wnukami|
  wnuczkami|wnuczętami|maluchem|maluchami|niemowlakiem|bobasem|przedszkolakiem`.replace(/\s+/g, '');
const FOR_CHILD_FORMS = `dzieci|dziecka|córki|córeczki|syna|synka|wnuka|wnuczki|wnuków|maluchów|malucha|rodzin|
  przedszkolaków|najmłodszych`.replace(/\s+/g, '');
const OWNERS = 'moimi|moim|moją|naszymi|naszym|naszą|małymi|małym|małą|swoimi';

/** Samo „dzieci” nie wystarczy, bo może oznaczać np. „dzieci wyjechały”. */
export const FAMILY = createMatcher([[['rodzina_dzieci'], `
  z|ze ${OWNERS}? ${CHILD_FORMS}; z|ze dwójką|trójką|czwórką|dwojgiem|trojgiem|czworgiem dzieci; dla moich|naszych|małych|mojego|mojej? ${FOR_CHILD_FORMS};
  dwoje|troje|czworo|dwójka|trójka|kilkoro dzieci; mam|mamy małe? dzieci|dziecko; rodzinnie; rodzinny|rodzinne|rodzinnego|rodzinnej|rodzinnych;
  z|ze moją|naszą? rodziną; całą rodziną;
  with|for my|our|the|a|two|three|small? kids|kid|children|child|toddler|baby|son|daughter|grandson|granddaughter|grandchildren|grandkids;
  kid|kids|child|children|family -? friendly; with my|our|the? family; family day|activities|events|fun;
  з|із|зі нашими|моїми|маленькими? дітьми|дитиною|донькою|дочкою|сином|онуком|онукою|онучкою|онуками|малюком;
  для наших|моїх|маленьких? дітей|дитини|онуків; з|із|усією|всією родиною|сім'єю; сімейн*
`]]);

/** Dziecko razem z wiekiem („dzieci 4 i 9 lat”) oznacza wspólne wyjście. */
export const CHILD_BEFORE_AGE = wordSet(`
  dzieci dziecko dziećmi dzieckiem córka syn kids children child son daughter діти дитина
`);

/** „Dzieci już dorosłe” to nie zainteresowanie. */
export const GROWN_UP_AFTER = createMatcher([[true, `
  są? już? dorosłe|dorosłych|dorosły|dorosła; , już? dorosłe|dorosłych; are? already? grown|adults; are all? grown;
  вже? дорослі|дорослих; уже дорослі
`]]);

/** Niechęć. Do zainteresowania może dzielić ją kilka słów, np. „nie lubię chodzić do teatru”. */
export const DISLIKE = createMatcher([[true, `
  nie lubię|lubimy|lubi|cierpię|znoszę|przepadam|przepadamy; nie chcę|chcemy|chciałbym|chciałabym;
  nie mam|mamy ochoty; nie interesuje|interesują|kręci|kręcą; nie jestem fanem|fanką; nienawidzę; nie znoszę; unikam;
  nie mogę|możemy; can't; cannot; не можу|можемо;
  don't|doesn't like|want|enjoy|love|care|fancy; do not like|want|enjoy; not into|interested; not a fan; hate; dislike;
  не люблю|любимо|хочу|хочемо|подобається|подобаються|цікавить|цікавлять; ненавиджу
`]]);

/** Po tym słowie zaczyna się inna myśl, więc wcześniejsza niechęć już nie działa. */
export const PIVOTS = wordSet(`
  ale lecz jednak tylko bo żeby więc natomiast za chcę chcemy chciałbym chciałabym lubię lubimy wolę wolimy kocham
  uwielbiam szukam szukamy chętnie wydać wydawać płacić przepłacać sam sama samemu doczekać
  but because so instead rather like love want prefer looking spend pay alone wait
  але бо тому хочу хочемо люблю шукаю краще витрачати платити сама сам
`);

/** Wykluczenie przed przymiotnikiem i zainteresowaniem („bez głośnej muzyki”). */
export const EXCLUSION_PREPOSITIONS = wordSet(`
  bez oprócz prócz żadnych żadnego żadnej without except no без крім окрім жодних жодного жодної
`);
export const ADJECTIVE_ENDINGS = ['ej', 'ego', 'ych', 'ich', 'ої', 'ого', 'их'];
/** Angielskie przymiotniki nie mają charakterystycznej końcówki. */
export const ENGLISH_EXCLUSIONS = wordSet('without no');

/** Łączą kolejne wykluczone zainteresowania („teatru ani kina”). */
export const LIST_LINKS = wordSet('ani i oraz lub albo czy nor or and ні і й та або чи');
