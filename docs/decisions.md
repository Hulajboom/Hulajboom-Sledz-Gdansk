# Decyzje

- **Źródło wymagań.** `docs/PROMPT_v1.md` powstał automatycznie z `Prompt_v1.docx`, który był w `main`. Plik Word zostaje bez zmian.
- **Bez osobnego zatwierdzania specyfikacji.** PROMPT każe działać samodzielnie, więc SPEC i PLAN nie czekały na akceptację. Można je zmieniać w kolejnych iteracjach.
- **Praca lokalna na gałęzi.** Aplikację trzeba uruchamiać i testować, dlatego pracujemy w lokalnym klonie na gałęzi `michu/gdansk-na-dzis-v1`. Zgodnie z PROMPT §9 bez pusha.
- **Istniejące pliki.** Demo `index.html`, `testowo` i `testowa2` zostają, bo są pracą zespołu. Aplikacja jest w `public/`.
- **Data bez godziny.** Dodaliśmy `dateStart` i `dateEnd`, żeby nie wpisywać zmyślonej godziny 00:00. Takie wydarzenia są w propozycjach, ale nie w planie.
- **Brak godziny zakończenia.** Planer przyjmuje 90 minut i oznacza to jako szacunek; w danych `end` zostaje `null`.
- **Przedział cen.** Do budżetu liczymy najwyższą znaną cenę, żeby plan nie okazał się droższy niż obiecany.
- **„Bez schodów” to preferencja.** Wykluczamy tylko miejsca, o których źródło mówi, że mają bariery. Brak danych nie oznacza dostępności i jest wyraźnie opisany.
- **Plan jako linia tramwajowa.** Lista i mapa mają te same numery i rodzaje linii. Nie używamy herbu ani logo miasta, żeby nie udawać oficjalnego serwisu.
- **User-Agent.** `HackathonCityGuide/0.1`, bez danych osobowych i kontaktowych.
- **Lokalizacja.** Stan zapytania jest w `sessionStorage`, a nie w adresie strony. O lokalizację prosimy dopiero po kliknięciu.
- **Snapshot w repo.** Commitujemy go, żeby pierwsze uruchomienie pokazało prawdziwe dane. Zakończone wydarzenia są ukrywane, a UI podaje czas pobrania.
- **Źródła v1.** Używamy `ikm`, `nck` i `gak`. Adapter `wbpg` pozostaje w kodzie, ale źródło jest odłożone poza v1 do czasu wyjaśnienia regulaminu i stabilności pobierania (#4). `jzg` (zastrzeżone prawa, duża baza) czeka na decyzję zespołu; szczegóły są w `docs/sources.md`.
- **Geokodowanie.** robots.txt Nominatim zabrania `/search`, a overpass-api.de `/api/`, więc nie wysyłamy tam zapytań. `/api/geocode` znajduje dzielnice, a dla innych adresów zwraca błąd 503. Współrzędne miejsc pochodzą ze źródeł i z `venues.json`.
- **Dane OSM.** Pobieramy je rzadko, skryptami, z Overpass Private.coffee. To niezależny serwis: jego regulamin (10.04.2026) pozwala używać API w dowolnym projekcie, a robots.txt nie istnieje (404). Zaleca też podanie kontaktu w User-Agent, ale nie wysyłamy danych osobowych. Dane są na licencji ODbL (© autorzy OpenStreetMap).
- **Współrzędne dzielnic.** Pochodzą z OSM (dane z 24.07.2026). Zaspa, Przymorze i Wrzeszcz używają punktu dzielnicy z większą liczbą mieszkańców (`covers`, `pointFrom`), bo w OSM nie mają własnego.
- **Wyjątki od godzin bibliotek.** Jeśli aktualny komunikat wskazuje konkretną filię i zmianę godzin, ustawiamy jej `openingHours: null`, więc nie trafi do planu. Wolimy pominąć miejsce, niż wysłać kogoś pod zamknięte drzwi.
- **Sala niedostępna dla wózków.** Gdy źródło mówi to wprost o sali danego wydarzenia, ustawiamy `stepFree: false` z linkiem. Sprzeczne lub ogólne opisy to `null`.
- **Tylko Gdańsk.** Adaptery pomijają wydarzenia, przy których źródło podaje inną miejscowość.
- **Brak roku w dacie.** Wybieramy pierwszą datę, która była najwyżej 60 dni temu i będzie najpóźniej za 310 dni. W zakresie dat tę regułę stosujemy do daty końca.
- **Koszt 0 bez `free: true`** (np. „od 0 zł”) to cena nieznana, a nie darmowe wydarzenie.
- **Okno czasu** nie przechodzi przez północ, a 23:59 oznacza koniec dnia. Zakres dat ma najwyżej 31 dni.
- **Snapshot.** Rekordy każdego źródła zapisujemy przed deduplikacją. Wspólna blokada nie pozwala, żeby serwer i CLI pobierały dane jednocześnie.
- **Zależności tras.** Trasy czytają je z `req.app.locals.services`. Domyślnie `createApp()` ma puste dane i wyłączoną sieć.
- **Font Noto Sans.** Pakiet Fontsource z Atkinson Hyperlegible Next (5.3.0) ma tylko latin i latin-ext, bez cyrylicy. Noto Sans ma wszystkie cztery potrzebne podzbiory.
- **`npm run dev` śledzi tylko importowane moduły.** Dlatego zapis w `data/` nie restartuje serwera, o ile pliki JSON czytamy przez `fs`, a nie przez `import`. Po dodaniu nowego pliku trasy serwer trzeba uruchomić ponownie.
- **Snapshot danych z 01.12.2026:** `ikm`, `nck`, `gak`; biblioteka odłożona (#4).

## Decyzja zespołu ElevenLabs — 2026-12-01

Zespół potwierdził, że sprawdził warunki i akceptuje użycie integracji ElevenLabs w projekcie, w tym serwerowe wywołania oficjalnego API zgodnie z dokumentacją. To decyzja projektowa zespołu, nie pisemne potwierdzenie dostawcy. Wyjątek dotyczy wyłącznie hosta API i ścieżek obsługiwanych przez `server/core/elevenlabs.js`; nie jest zgodą na scraping stron ElevenLabs ani obchodzenie innych reguł `robots.txt`.

Kluczy nie commitujemy, nie umieszczamy w Issues ani nie kopiujemy między osobami. Każdy testujący korzysta z klucza/konta, do którego ma uprawnienie. `npm run agent:setup` może modyfikować zdalną konfigurację agenta, więc przed jego uruchomieniem sprawdź bieżący `.env`, identyfikator istniejącego agenta i zakres zmian. Decyzją zespołu narzędzia planowania agenta są włączone; pojedyncza rozmowa ma limit 180 sekund (3 minuty). Pozostałe poprawki produktu i sprawdzenia są śledzone w [Issue #23](https://github.com/Hulajboom/Aplikacja/issues/23) i [Issue #25](https://github.com/Hulajboom/Aplikacja/issues/25).

## Publikowanie zmian — 2026-12-01

„Wyślij na GitHuba” oznacza commit, push gałęzi i PR; scalenie wymaga osobnej prośby, a zmiana jest wspólna dopiero po scaleniu PR-a. Zasady są w `CLAUDE.md`, a `AGENTS.md` do nich odsyła, żeby Claude i Codex pracowały tak samo.

## Asystent i pogoda (#23, #25) — 2026-12-01

- **Pogoda: MET Norway** zamiast Open-Meteo (robots.txt Open-Meteo zabrania pobierania). Reguła zespołu: ryzyko deszczu, gdy prawdopodobieństwo opadu w 6-godzinnym oknie MET obejmującym godzinę wynosi co najmniej 50%. Okna bierzemy z bloków 00/06/12/18 UTC, więc mogą sięgać poza godziny wyszukiwania. Cache trwa co najmniej 30 min i do nagłówka `Expires`.
- **Najbliższy termin** liczy serwer (`/api/activities/next`) tymi samymi filtrami co wyszukiwanie; liczą się tylko wydarzenia, nie otwarte miejsca stałe. Narzędzie `search_activities` dokłada `next` przy pustym wyniku, więc agent nie wymaga nowego narzędzia ani `agent:setup`.
- **Propozycja zmiany języka** powstaje w przeglądarce z ostatecznej transkrypcji wypowiedzi użytkownika (`speechLanguage.js`), bo biblioteka ElevenLabs nie przekazuje wykrytego języka. Przy wątpliwościach (krótkie lub mieszane wypowiedzi, rosyjski) nie proponujemy zmiany.

## Profil i pierwsze uruchomienie — 2026-12-02

Użytkownik wpisuje wiek, a aplikacja zapisuje wyłącznie kategorię: dzieci 0–12, młodzież 13–17, dorośli 18–59, seniorzy 60+. Liczba wieku nie trafia do profilu ani do ElevenLabs. Rozmowa ElevenLabs jest dostępna wyłącznie po lokalnym potwierdzeniu pełnoletności; osoby poniżej 18 lat konfigurują profil ręcznie. Profil zachowuje dotychczasowe preferencje i zapisuje też preferowane imię, zainteresowania, dzielnicę, tryb uproszczony i język.

## Główna: prostszy start — 2026-12-02

Osoba z profilem trafia od razu na propozycje, a formularz ma jeden nagłówek „Co chcesz dziś zrobić?” bez drobnych opisów; podpowiedzi zostały tylko dla czytników ekranu. Przykład w polu skróciliśmy, bo długi wyglądał jak wpisane pytanie i ktoś wysyłał puste pole, dostając same wyniki z profilu (po ukraińsku bez „напр.”, bo parser tego słowa nie zna).

## Główna: zwarte wyniki i mapa — 2026-12-02

Karta pokazuje tylko kiedy, gdzie, cenę i odległość; reszta faktów jest pod „Szczegóły”, a źródło to mały link, ale „brak danych” nadal widać po rozwinięciu. Podpisu OpenStreetMap nie usuwamy, bo wymaga go licencja i zasady kafelków OSM: na mapie jest mała ikonka „i”, która go rozwija, a pełny podpis zostaje w stopce. Dodawanie do kalendarza przeniosło się z rogu mapy do okienka znacznika.

## Główna: rozmowa z asystentem obok mapy — 2026-12-02

Panel rozmowy korzysta z publicznych `createVoiceAssistant` i `createClientTools` z `voice.js` (bez zmian w nim) i opakowuje narzędzia, żeby z ich odpowiedzi wziąć tylko id rekordów; nazwy, godziny i miejsca bierzemy z wyników API. Narzędzia działają z `confirmView`, więc nie przełączają ekranu, a rozmowa, tak jak na stronie AI, może zapisać w profilu dzielnicę i zainteresowania.

## Plan dnia w Kalendarzu — 2026-12-02

Michał zdecydował, że plan dnia przechodzi z Głównej do Kalendarza; przeniesie go Mikołaj razem z nowym wyglądem Kalendarza (szczegóły w `docs/HANDOFF.md`). Główna pokazuje tylko listę i mapę, a podsumowanie nie pokazuje zainteresowań ani potrzeb, bo ustawia się je w Profilu.

## Krótka nazwa na karcie — 2026-12-02

Nagłówek karty to pierwszy człon prawdziwego tytułu (do „ | ” albo „ – ”), a pełny tytuł jest mniejszy pod spodem. Niczego nie dopisujemy ani nie streszczamy, więc nazwa zawsze pochodzi ze źródła; tytuł bez członów pokazujemy raz.

## Znajomi w profilu — 2026-12-02

Sekcja „Znajomi” w „Mój profil” pokazuje wyłącznie znajomych dodanych przez użytkownika (imię, kategoria wieku, zainteresowania; bez liczby lat), zapisanych tylko w tej przeglądarce. Tryb pokazowy z przykładowymi osobami usunęliśmy, więc nie ma wyjątku od zasady „tylko prawdziwe dane”. „Na co chce iść” pokazuje prawdziwe wydarzenia z `/api/activities` z linkiem do źródła.

## Minimalistyczny plan dnia — 2026-12-02

Plan dnia pokazuje tylko dwa ostrzeżenia z prognozy: deszcz (reguła MET ≥ 50%) i silny mróz, gdy najniższa temperatura w oknie planu wynosi −15 °C lub mniej (próg 1. stopnia ostrzeżenia IMGW). Pozostałe ostrzeżenia API nie są wyświetlane w planie, krótkie przerwy-bufory nie mają osobnych wierszy, a polecenia zmiany planu są schowane pod przyciskiem „Zmień plan”.

## Główna jak Profil, mapa złożona — 2026-12-02

Propozycje na Głównej są wierszami `choice-line` jak w Profilu (wspólne `rowIcon` i `chevron` w `ui/choiceLine.js`); wszystkie pola karty są w rozwinięciu. Mapa jest domyślnie złożona (na komputerze do wąskiego paska przy prawej krawędzi, z którego wysuwa się w lewo, a lista zajmuje wtedy całą wolną szerokość i zwęża się przy rozwinięciu mapy; na telefonie do niskiego paska nad listą) i rozwija się po najechaniu (200 ms, tylko mysz), fokusie albo kliknięciu wydarzenia; zastąpiła przełącznik „Lista / Mapa”, bo jeden pasek nad listą jest prostszy niż dwa widoki, a mapa jest stale widoczna.

## Tryb ciemny — 2026-12-02

Motyw ciemny to te same tokeny nadpisane w `:root[data-theme="dark"]` (tylko `@media screen`, więc druk zostaje jasny); domyślnie decyduje system, a wybór z menu zapisuje się na urządzeniu osobno od profilu. Złoto, aqua i `--on-dark` mają w ciemnym motywie odwrócone role jasności (jasny tekst na ciemniejszym złocie, granatowy tekst na jasnoniebieskich przyciskach), żeby te same pary przechodziły test kontrastu. Kafelki OSM tylko przygaszamy filtrem, bo zmiana dostawcy jest zakazana, a odwrócenie kolorów zniekształcałoby mapę.

Rozwinięty wiersz nie pokazuje długiego opisu wydarzenia (pole `description` zostaje w danych i API): zajmował większość wiersza, a pełny opis jest pod „Źródło ↗”.

## Kalendarz i plan dnia w jednym widoku — 2026-12-02

Kalendarz nie ma już przełącznika „Kalendarz / Plan dnia”: tytuły zapisanych wydarzeń stoją w kafelkach dni, a plan z dojazdami jest pod wybranym dniem. Plan układa nowe `POST /api/plan/saved` z wydarzeń zapisanych na ten dzień: niczego nie dobiera, filtry wyszukiwania i limity zestawu nie obowiązują, przy kolizji zostaje wcześniejsze wydarzenie, a pominięte mają powód. Kalendarz to siatka miesiąca, wydarzenia wybranego dnia są tylko w planie, a ostrzeżenia pogodowe w planie są granatowe zamiast żółtych.

## Mapa domyślnie rozwinięta, kalendarz tygodniowy — 2026-12-02

Na Głównej mapa wyników jest domyślnie rozwinięta (`state.layout === 'map'` po każdym wyszukiwaniu), a „Zwiń mapę” składa ją do następnego wyszukiwania; rozwinięta jest o 20% mniejsza (`--map-open-scale: 0.8`: szerokość na komputerze, wysokość na telefonie). Kalendarz pokazuje jeden tydzień od poniedziałku do niedzieli ze strzałkami „Poprzedni / Następny tydzień” zamiast siatki miesiąca, więc kafelek dnia jest wyższy i mieści do 5 tytułów.

## Mapa jako główny ekran — 2026-12-02

Zakładka „Główna” to teraz „Mapa”: mapa na cały ekran od razu pokazuje punkty na dziś według profilu (bez profilu: bez filtrów i bez startu, środek w Śródmieściu), a lista jest dodatkiem w wysuwanym panelu (z lewej na komputerze, z dołu na telefonie), domyślnie zamkniętym. Znacznik otwiera kwadratowy kafelek (`ui/mapTile.js`) z faktami z wiersza listy i pierwszym zdaniem opisu ze źródła, bez zdjęć: w danych ich nie ma, a zdjęcia ze stron źródeł to cudze utwory bez licencji. Złożona mapa i `--map-open-scale` z poprzedniego wpisu zniknęły.

## Mapa pod całą stroną, kafelki Stadia Maps, krótki kafelek punktu — 2026-12-02

Na komputerze mapa leży pod całą stroną (`position: fixed`), a menu i logo pływają nad nią; zwinięte menu nie dodaje już paska u góry. Zamiast map Google (klucz API w przeglądarce, regulamin zabrania pobierania kafelków bez API) i CARTO (od niedawna wymaga klucza) używamy Stadia Maps: „OSM Bright” i „Alidade Smooth Dark”, bez klucza na localhost, z atrybucją Stadia, OpenMapTiles i OSM. Kafelek punktu ma stały rozmiar i tylko kiedy, gdzie i cenę; opis i źródło są pod „Szczegóły” na liście.

## Inspektor Śledź jako logo i mówiący śledź — 2026-12-02

Logo to kreskówkowy śledź z boku w kapeluszu detektywa (deerstalker z tweedu), rysowany w `ui/herring.js` jako SVG z kodu: duże oko, brew, rumieniec i pysk z językiem. Wersję ze zdjęciem (domena publiczna, FDA) zastąpiliśmy kreskówką, bo lepiej pasuje do aplikacji. W logo śledź jest mały; przy rozmowie z AI (strona AI, rozmowa na mapie, pływający wskaźnik) rośnie, gdy asystent mówi głosem albo odsłania odpowiedź, i rusza szczęką. Przy ograniczonym ruchu nie rośnie płynnie i pysk stoi.

## Wersja finalna: plan dnia na Mapie, tryb prosty, źródła w Ustawieniach — 2026-12-02

- **Plan dnia z wyszukiwania** wraca do interfejsu jako zakładka „Plan dnia” w panelu Mapy (i chip w pasku), bo to najważniejsza funkcja z PROMPT v1 (plan B, „Coś bliżej”, „Bez wieczoru”, „Odpada? Zamień”). Kalendarz zostaje przy planie z zapisanych wydarzeń.
- **Plan z kalendarza:** posiłek dodajemy, gdy się mieści, ale nie usuwa on wydarzenia wybranego przez użytkownika; wtedy plan pokazuje jedną uwagę „Między wydarzeniami nie ma czasu na posiłek” (wyjątek od minimalistycznego planu, bo wyjaśnia brak przerwy).
- **Tryb prosty** ma przełącznik w menu: tekst 20 px, mocniejszy kontrast, najwyżej 3 propozycje z „Pokaż wszystkie” i lista zamiast samej mapy.
- **Źródła danych** z czasem aktualizacji są w Ustawieniach zamiast stopki na każdej stronie (prośba zespołu). Atrybucja OSM, Stadia i OpenMapTiles zostaje na samej mapie (przycisk „i”), bo wymagają jej licencje kafelków.

## Kto uruchamia `agent:setup` — 2026-12-02

`npm run agent:setup` może uruchomić każda osoba z zespołu, nie tylko Mikołaj, kluczem z konta lub workspace, do którego ma uprawnienie. Przed uruchomieniem robi `git pull`, sprawdza `ELEVENLABS_AGENT_ID` i `--dry-run`, a po aktualizacji wspólnego agenta zapisuje to w Issue #23; listę kroków opisuje `docs/agent.md`.

## Plan z kilkoma punktami, pytanie i wiek — 2026-12-02

Plan z pytania ma do 6 punktów, a nieznana cena nie blokuje punktu (większość źródeł jej nie podaje); zostaje ostrzeżenie i liczba punktów bez ceny, nigdy „0 zł”. Pytanie po wywiadzie i nagłówek AI brzmią „Co chcesz dzisiaj robić?”. Wiek (kategoria) podaje się raz: zapis profilu, wywiad i głos go nie zmieniają, a od nowa można zacząć tylko przez „Usuń profil” w Ustawieniach.

## Tryb uproszczony, plan na szkle i ciągła rozmowa głosowa — 2026-12-02

Od 60 lat wywiad (tekstowy i agent głosowy) po wieku pyta o tryb uproszczony i włącza go po „tak”. Tryb uproszczony powiększa cały interfejs (rozmiar bazowy na <html>) i chowa „Profil” w menu. Plan dnia jest szklaną kartą jak pozostałe kafelki. Wypowiedź z dyktowania nie wycisza już mikrofonu agenta, a mikrofon w trakcie rozmowy wznawia słuchanie, więc po przerwie rozmowa dalej idzie głosem bez klikania „Wyślij”.

## Okienka wyboru w AI zostają do wyboru — 2026-12-02

Okienka „Przejdź na mapę” i „Przełączyć język?” zostają na ekranie, aż użytkownik wybierze: przyciskiem albo mówiąc lub pisząc „tak” (działa jak przycisk) albo „nie” (zamyka). Zakończenie rozmowy (X), mikrofon, zmiana zakładki i rozmowa o czymś innym ich nie usuwają. Rozmowa w AI zawsze przewija się do bieżącej wypowiedzi: zatrzymuje ją tylko przewinięcie przez użytkownika, a każda nowa wypowiedź wraca na dół.

## Wybrany punkt zaznaczony po przejściu z czatu na mapę — 2026-12-02

Po „Przejdź na mapę” najpierw przełączamy ekran, a dopiero potem zaznaczamy punkt i otwieramy jego kafelek (ukryta mapa nie umie go pokazać). Gdy propozycja nie wskazuje punktu, bierzemy ten, którego tytuł jako jedyny pada w ostatniej wypowiedzi; lista kilku propozycji niczego nie przesądza.

## Mikrofon w AI jako przełącznik — 2026-12-02

Mikrofon słucha tylko po włączeniu (przycisk mikrofonu albo „Pogadać”) i aż do wyłączenia; włączony słucha w sposób ciągły i sam wysyła wypowiedzi po przerwach. Nic nie włącza go samo, a przycisk zawsze pokazuje stan.

## Wyłączanie źródeł i Filharmonia — 2026-12-02

Adapter może mieć `enabled: false` z powodem: nie wywołuje go ani `npm run scrape`, ani odświeżanie w tle, a `/api/sources` i Ustawienia pokazują go jako wyłączony. Tak wyłączyliśmy WBPG do czasu zgody biblioteki. `.env.example` ma `AUTO_REFRESH=off`. Doszło piąte źródło wydarzeń: Polska Filharmonia Bałtycka (RSS repertuaru + strony wydarzeń, warunki w docs/sources.md).

## Opera Bałtycka jako źródło — 2026-12-07

Doszło szóste źródło wydarzeń: Opera Bałtycka (termin z adresu spektaklu, miejsce = budynek Opery przy al. Zwycięstwa 15 z jej stopki, bo strony spektakli nie podają miejsca; warunki w docs/sources.md).

## Teatr Szekspirowski jako źródło — 2026-12-07

Doszło siódme źródło wydarzeń: Gdański Teatr Szekspirowski (jedno zapytanie o kalendarium, karty bez dokładnego terminu pomijamy, cena tylko z „wstęp wolny”, miejsce = budynek teatru z jego stopki; warunki w docs/sources.md).

## ECS jako źródło — 2026-12-07

Doszło ósme źródło wydarzeń: Europejskie Centrum Solidarności (lista i strona każdego wydarzenia, termin tylko ze strony, sale ECS = budynek przy pl. Solidarności 1, inne miasta i online pomijamy; warunki w docs/sources.md).

## Teatr Wybrzeże jako źródło — 2026-12-07

Doszło dziewiąte źródło wydarzeń: Teatr Wybrzeże (jedno zapytanie o repertuar, bez `/api`; sceny w Gdańsku z adresami ze strony kontaktu, Sopot pomijamy, cena tylko z „wstęp wolny”; regulamin dotyczy biletów i widowni, warunki w docs/sources.md).
