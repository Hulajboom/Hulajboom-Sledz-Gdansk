/** Słowa bez treści: powitania, pytania ogólne, zaimki, przyimki i częste czasowniki (PL, EN, UK). */
import { CONNECTORS, PREPOSITIONS } from './commonWords.js';
import { createMatcher, wordSet } from './phrases.js';

/** Powitania i życzenia, które wyglądają jak pora dnia albo data („dobry wieczór”). */
export const IGNORED_PHRASES = createMatcher([[true, `
  dzień dobry; dobry wieczór; dobranoc; miłego|udanego dnia|wieczoru|popołudnia|weekendu|tygodnia;
  good morning|afternoon|evening|day|night; have a nice|good|great day|evening|weekend;
  добрий день|вечір|ранок; доброго ранку|дня|вечора; гарного|хорошого дня|вечора; гарних вихідних
`]]);

/** Nie są treścią same w sobie, ale w niezrozumianym fragmencie zostawiamy przeczenie przed nimi. */
export const STOP_WORDS = new Set([...CONNECTORS, ...PREPOSITIONS, ...wordSet(`
  a aby ach albo ale ależ byle wrócić bardzo bo być był była było będzie będę chcę chce chcemy chciałbym chciałabym
  chcielibyśmy chciałoby chętnie ciekawe ciekawego ciekawy co cokolwiek coś czas czasu czego czemu czy czym
  dać dla dlatego dzieje dzieją dziać dobre dobrego dobry dobrze doradź doradzić dostępne dostępny dużo fajne fajnego fajny
  gdańsk gdańska gdańsku gdańskiem gdzie gdzieś go hej helo ich idę idziemy ile im inne innego interesuje
  interesują iść ja jak jaka jaki jakie jakieś jakiś jakaś jadę jedziemy jeden jednak jechać jej jego jest jestem
  jesteśmy jestesmy jeszcze jeśli jeżeli już każdy kiedy kilka ktoś ktokolwiek która które który ku lub lubię
  lubimy lubi ma mam mamy masz mi miasta mieście miejsce miejsca mieszka mieszkam mieszkamy mieszkanie mnie mną
  mogę mogłabym mogłbym mogłoby może możemy możliwe można mój moja moje mojego mojej moich mu musi muszę my nam nami
  nas nasz nasza nasze naszych niech nic nich no np nudzić nudzę nuda o od odwiedzić oferta ok około okay on ona one
  oni ono opcje oraz pa planuję planuje plan plany plany planów pod podaj podpowiedz pokaż pokażcie polecacie polecasz polecić poleć
  polećcie pomóż pomysł pomysły porobić potem potrzebuję potrzebujemy pójść pojechać pojadę pójdę poproszę ponieważ poza proponujesz
  proponujecie propozycja propozycje propozycji proszę przed przepraszam przez przy robić razem raczej ruszam ruszamy
  są sam sama samemu samotnie się siebie sobie spędzić spędzać startuję startujemy start swój super szukam szukamy
  ta tak taki takie takiego tam tamten te tego tej temat ten też to trochę trzeba tu tutaj twoje tylko tym tymi teraz
  uwielbiam uwielbiamy wam was wiem więc według wiadomo wolne wolny wolna wolni wolnego wolę wolimy wszystko
  wybierz wybrać wyruszam wychodzę wyjść wydać wydawać wydam wydamy właśnie wydarzenia wydarzenie wydarzeń
  wyjeżdżam zacząć zaczynam zaczynamy zapytać zająć zajęcia zajęć zaraz zależy zasugeruj zaplanuj zaproponuj zapłacić
  najlepiej najchętniej siedzieć dom domu doczekać preferably ideally
  znaleźć znajdę znajdź zobacz zobaczyć zrobić żeby że życzę cześć witam witajcie siema dzięki dziękuję zatem
  całą cały cała całe dzień dnia dni żebym żebyśmy oferujecie ciekawie fajnie miło

  about activities activity after also am an and any anything are around as ask at available be because been
  bit but by can could day did do does doing don't enjoy event events everything explain feel find for from fun
  gdansk get give go going good got great had happening has have hello help her hey hi him his how i i'd i'll i'm
  i've idea ideas if in interested interesting into is it it's its just know let's like live living located looking
  love may maybe me might mine my near need new nice now of off ok on or our out own pay place places plan please prefer
  recommend really search see she should show so some something somewhere spend start starting stay staying
  still stuff suggest suggestions take thank thanks that that's the their them then there there's these they
  thing things think this those time to too town try up us very visit want wanna was we we'd we're what what's
  when where which while who will with would you your free leaving city i'd we'll options

  а або абощо але б би бо був буде будемо будь була було бути в вам вас вже вийти від він вона вони все всі
  гданськ гданську гданська гайда гарно де день до допоможіть дуже дякую є з за забажаю займатися зараз зі знайти
  змогу зробити і із інше її їй їм їх йому його й куди коли ласка ласкаво люблю любимо має маю маємо мені мене
  ми можемо може можливо можна можу мною мій моя моє моїх на нам нами нас наш наша наші не потрібно нічого
  о ось піти підемо підкажіть по покажи покажіть порадите порадьте порекомендуйте потрібен потім привіт
  пропозиції прошу про робити робиться поїхати роблю саме сама сам себе скільки собі спробувати та так такий там теж
  те тепер ти тим то того тоді той тому тут у хочемо хотів хотіла хотіли хочу хтось ці цікавого цікаве цікаво
  цікавить цікавлять це цей цього час часу чи чим чого ще що щоб щось якась який які якийсь якісь як якщо
  я шукаю шукаємо живу живемо мешкаю мешкаємо вільний вільна вільні вільного відбувається події подія заходи захід
  місто місті міста місце місця провести вітаю починаю вирушаю витратити подобається подобаються найкраще бажано
  трохи
`)]);
