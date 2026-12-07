# Źródła danych: rekonesans

Sprawdzono **1 grudnia 2026 r., 11:17–11:36** (Europe/Warsaw); dotyczy to wszystkich sekcji poniżej. Próbki odpowiedzi: `test/fixtures/<id>/` (opis i czas pobrania w `meta.json`).

## Podsumowanie

„Nadchodzące” to wpisy od 1.12.2026. „7 dni” to **1–7.12.2026 włącznie**, według dat podanych w źródle (także te z 1.12, które mogły się zacząć przed sprawdzeniem). Liczby obejmują tylko to, co było w pobranych odpowiedziach.

| # | Źródło | Decyzja | Metoda | Nadchodzące (w tym 7 dni) | Powód |
|---|---|---|---|---|---|
| 1 | Otwarty IKM → kalendarz IKM (`ikm`) | **wybrane** | HTML, 1 strona listy | 15 wierszy, w tym 1 nabór, który nie jest wydarzeniem (7 dni: **5**, wszystkie z godziną i miejscem) | Data, godzina, miejsce i tekst o wstępie są już na liście; bez błędów |
| 2 | Nadbałtyckie Centrum Kultury (`nck`) | **wybrane** | HTML: lista + strony wydarzeń | 14, z tego 12 w Gdańsku (7 dni: 6, w Gdańsku z godziną i miejscem: **4**) | Stałe etykiety; udogodnienia podane przy wydarzeniach; bez błędów |
| 3 | Gdański Archipelag Kultury (`gak`) | **wybrane** | HTML: kalendarz + strony wydarzeń | 43 karty na stronie grudnia (7 dni: **12** z jawną datą, godziną i miejscem + 4 terminy wynikające z reguły, np. „w każdą środę”) | Dzieci, rodziny, seniorzy, migranci, dużo bezpłatnych zajęć; bez błędów, ale trudne daty cykli |
| 4 | Wojewódzka i Miejska Biblioteka Publiczna (`wbpg`) | **odłożone poza v1** (adapter zostaje w repozytorium) | HTML: lista, wydarzenia, filie; sitemap filii | Rekonesans wykazał 70 pozycji i godziny w 6 filiach; to nie potwierdza stabilnego pobierania | Automatyczne pobrania zwracały 5xx, a regulamin usługi zwraca 404; brak potwierdzonej zgody |
| 5 | Jestem z Gdańska – Wydarzenia (`jzg`) | **wybrane warunkowo** (decyzja zespołu, niżej) | HTML: lista + linki tagów + strony wydarzeń | strona podaje 470; **zebrano 58** z datą od 1.12 (7 dni: 55, w tym **52** z godziną i miejscem) | Najbardziej różnorodne, m.in. sport i koncerty, część ze współrzędnymi; niejasne warunki, niepełne pokrycie |
| – | Najbliższe wydarzenia – UG | rezerwa | HTML | 5 (7 dni: 2) | Mało wpisów, głównie akademickie; warunków nie sprawdzono |
| – | Wydarzenia – Politechnika Gdańska | rezerwa | HTML | 4 (7 dni: 3; miejsc nie ma na liście) | Głównie konferencje i gala; warunków nie sprawdzono |
| – | Trójmiasto.pl – Kultura | **odrzucone** | – | nie liczono | Brak zgody na masowe pobieranie i redystrybucję; robots blokuje iCal |
| – | gr3miasto.pl | **odrzucone** | – | nie liczono | Regulamin zakazuje kopiowania i przechowywania treści w systemach wyszukiwania bez pisemnej zgody |
| – | Kluby i domy sąsiedzkie (BIP) | **odrzucone** | – | 0 miejsc spełniających wymagania | Jedna tabela: brak godzin i stron poszczególnych miejsc w tym źródle |
| – | Kluby sportowe (BIP) | **odrzucone** | – | 0 miejsc spełniających wymagania | Rejestr bez linków i godzin; może zawierać prywatne dane kontaktowe |
| – | OSM przez Overpass | **nieużyte** (decyzja zespołu) | – | nie pytano | `robots.txt` ma `Disallow: /api/`, a zapytania idą przez `/api/interpreter` |

Kolejność 1–5 to ocena **niezawodności** (błędy podczas sprawdzania i trudność parsowania). Najwięcej treści dla person dają `gak`, `wbpg` i `jzg`.

Pasujące przykłady z pobranych danych (nie statystyka): muzyka – `nck`, `jzg`; ruch – gimnastyka 50+ (`wbpg`), treningi cyrkowe (`gak`), bieganie (`jzg`); spotkania – `gak`, `wbpg`; dzieci i rodziny – `gak`, `wbpg`, `ikm`; bezpłatne – `gak`, `nck`, `ikm`.

## Ponowna ocena warunków — 2.12.2026

Sprawdzono **2 grudnia 2026 r., 19:21–19:24** (Europe/Warsaw), przez `server/core/http.js` (User-Agent `HackathonCityGuide/0.1`, 1 zapytanie/s na host), tylko GET. Wydarzeń z tych stron nie pobierano poza dwiema listami UG i PG (do oceny struktury).

| Źródło | robots.txt (ścieżki, których potrzebujemy) | Warunki | API / iCal / RSS / JSON-LD | Decyzja |
|---|---|---|---|---|
| Gdański Archipelag Kultury (`gak`) | `Disallow:` puste – wszystko dozwolone | bez zmian względem 1.12 (brak zakazu) | sitemapy, RSS tylko wiadomości | **ZIELONE**, aktywne |
| Otwarty IKM (`ikm`) | `Disallow:` puste | bez zmian (brak zakazu) | sitemap | **ZIELONE**, aktywne |
| Nadbałtyckie Centrum Kultury (`nck`) | blokuje tylko `/core/`, `/profiles/` itp. (Drupal) | bez zmian (brak zakazu) | – (iCal ma błędne godziny, nie używamy) | **ZIELONE**, aktywne |
| Najbliższe wydarzenia – UG | blokuje tylko ścieżki techniczne Drupala; `/news/pl/events` dozwolone | na stronie głównej brak regulaminu i znaku ©; podlinkowana jest tylko deklaracja dostępności | – (brak JSON-LD i iCal na liście) | **ZIELONE** (jak GAK/IKM/NCK: brak zakazu) |
| Wydarzenia – Politechnika Gdańska | jak UG; `/wydarzenia` dozwolone | brak regulaminu; [polityka prywatności](https://pg.edu.pl/polityka-prywatnosci) dotyczy cookies i danych osobowych, bez zapisów o kopiowaniu treści | JSON-LD na stronach (dane uczelni) | **ZIELONE** (jak wyżej) |
| Wojewódzka Biblioteka Publiczna (`wbpg`) | `Disallow:` puste | bez zmian; pobieranie niestabilne (5xx) | sitemap | **ŻÓŁTE**: adapter wyłączony (`enabled: false`) do zgody biblioteki (Issue #4) |
| Jestem z Gdańska | plik pusty (0 B) | stopka zastrzega wszystkie prawa (bez zmian) | brak; część listy tylko przez POST | **ŻÓŁTE**: potrzebna zgoda Gdańskiej Organizacji Turystycznej |
| Trójmiasto.pl – Kultura | `Disallow: /*.ical$`, `/ajax/`, `/_ajax/`; `Content-Signal: ai-train=no` | bez zmian (regulaminy przeczytane 1.12) | iCal zablokowany | **CZERWONE** |
| gr3miasto.pl | blokuje `/admin`, `/panel`, `/storage` i in. | regulamin, cz. VIII: zakaz przechowywania treści bez pisemnej zgody (bez zmian) | – | **CZERWONE** |
| Kluby i domy sąsiedzkie (BIP) | blokuje tylko 2 podstrony | zasady ponownego wykorzystywania BIP (bez zmian) | – | **CZERWONE** z powodu danych: brak godzin i stron miejsc |
| Kluby sportowe (BIP) | jak wyżej | jak wyżej | – | **CZERWONE** z powodu danych: rejestr bez linków i godzin, możliwe dane osobowe |

**Zapytania (2.12.2026, czas Warszawy):**
- 19:21 i 19:22–19:23: robots.txt wszystkich 10 hostów (BIP, trojmiasto.pl, gak, ug, pg, ikm, nck, gr3miasto, wbpg, jestemzgdanska) – wszystkie 200. Pierwsze przejście się powtórzyło, bo skrypt nie zapisał wyniku; razem 20 zapytań o robots.txt.
- 19:22: `https://ug.edu.pl/` (200), `https://ug.edu.pl/news/pl/events` (200), `https://pg.edu.pl/` (200), `https://pg.edu.pl/wydarzenia` (200).
- 19:23: `https://pg.edu.pl/polityka-prywatnosci` (200).
- Wcześniej tego dnia (ok. 07:55) pełne `npm run scrape` uruchomiło przez pomyłkę także `wbpg`: ok. 10 odpowiedzi 5xx, adapter przerwał, nic nie zapisano. Od teraz `wbpg` ma `enabled: false`, więc ani `npm run scrape`, ani odświeżanie w tle go nie wywołują.

## Nowe źródła spoza listy organizatora — 2.12.2026

Sprawdzono **2 grudnia 2026 r., 19:35–19:47** (Europe/Warsaw), przez `server/core/http.js`, tylko GET. Szukaliśmy organizatorów wydarzeń w Gdańsku (nie agregatorów), z danymi do pobrania bez logowania, kluczy i formularzy.

| Źródło | robots.txt | Warunki | Dane | Decyzja |
|---|---|---|---|---|
| **Polska Filharmonia Bałtycka** (`pfb`) | standardowe reguły Joomla; `/repertuar` dozwolone | brak regulaminu serwisu; w stopce „© 2020 Polska Filharmonia Bałtycka” bez zakazu | RSS repertuaru (`/repertuar?format=feed&type=rss`, 10 pozycji, `pubDate` = początek); strona wydarzenia: data, cena, miejsce, kategorie | **ZIELONE, aktywne** (adapter `pfb`) |
| Muzeum Gdańska | 404 (brak pliku = brak zakazów) | regulaminy zwiedzania i lekcji, bez zapisów o treściach serwisu | HTML (TYPO3), lista `/wydarzenia/` | ZIELONE, adapter do zrobienia |
| **Europejskie Centrum Solidarności** (`ecs`) | `Disallow:` puste | [regulaminy](https://ecs.gda.pl/regulamin) dotyczą przestrzeni, parkingu, biblioteki; stopka „Wszelkie prawa zastrzeżone” | HTML `/wydarzenia` (karty `l-calendar__item`) + strona każdego wydarzenia z terminem w `<time>` (RSS ma tylko datę publikacji) | **ZIELONE, aktywne** (adapter `ecs`, 7.12.2026; prawa zastrzeżone jak przy innych instytucjach – bierzemy tylko fakty i link) |
| **Gdański Teatr Szekspirowski** (`szekspir`) | zezwala; `Content-Signal: search=yes, ai-input=yes, ai-train=no` (nie trenujemy modeli) | regulaminy widowni i bonów, bez zakazu pobierania | HTML `/kalendarium/`: karty `type-bilety` z datą, godziną, czasem trwania i rodzajem (REST WordPressa bez dat) | **ZIELONE, aktywne** (adapter `szekspir`, 7.12.2026) |
| **Teatr Wybrzeże** (`wybrzeze`) | `Disallow: /admin/*`, `/api/*` (API nie używamy) | `/regulamin` to tylko link do PDF „Regulamin sprzedaży biletów oraz zasad uczestnictwa” (24.09.2025): bilety, rezerwacje, zachowanie na widowni (zakaz filmowania w czasie spektakli), bez zakazu pobierania treści strony | HTML `/repertuar` (renderowany na serwerze, ok. 590 kB): `<article>` z `<time dateTime>`, sceną i miastem | **ZIELONE, aktywne** (adapter `wybrzeze`, 7.12.2026; bierzemy tylko fakty i link) |
| **Opera Bałtycka** (`opera`) | brak reguł | regulaminy uczestnictwa i imprez; stopka „Wszelkie prawa zastrzeżone” (bez zakazu pobierania) | HTML `/repertuar` (20 kart), termin w adresie spektaklu; strona spektaklu: czas trwania, cena | **ZIELONE, aktywne** (adapter `opera`, 7.12.2026) |
| gdansk.pl – wydarzenia | blokuje m.in. szablon `/wydarzenia/%tytul2%…` | stopka „© Gdańskie Centrum Multimedialne”, regulaminu nie znaleziono | HTML | **nie używamy**: kalendarz zbiorczy (przepisuje wydarzenia innych organizatorów); bierzemy dane od organizatorów |
| Otwarte dane Gdańska (CKAN) | `Disallow: /api/` | – | API zablokowane w robots.txt | **nie używamy API**; pliki zbiorów do sprawdzenia osobno |

**Zasady `wybrzeze`:** jedno zapytanie o `/repertuar` (GET); `<article>` = jeden termin z `<time dateTime="2026-12-08T19:00">` (czas w Warszawie), sceną i miastem. Bez pełnego terminu i odwołane pomijamy. Sceny w Gdańsku z adresami ze strony `/kontakt` teatru: Duża Scena – ul. Św. Ducha 2 (`wybrzeze-duza-scena`), Scena Malarnia i Stara Apteka – ul. Teatralna 2 (`wybrzeze-teatralna`); inna scena w Gdańsku zostaje samą nazwą bez adresu; Scena Kameralna w Sopocie pominięta (poza Gdańskiem). Cena tylko z „wstęp wolny”; „Kup bilet” bez kwoty to cena nieznana. Link do strony spektaklu lub wydarzenia w serwisie teatru; opisu nie kopiujemy. Zapytania 7.12.2026 (czas Warszawy): ok. 01:55 `robots.txt` i `/regulamin` w panelu przeglądarki; 02:04 PDF regulaminu (jedno pobranie do odczytu, poza repozytorium); 02:06 `/repertuar` (próbka do testów); 02:06–02:07 `/komunikacja` i `/kontakt` (adresy scen); dwa zapytania do PRG z dopasowaniem „*Ducha*” i „*Teatraln*” oraz jedno dopisujące punkty; potem `npm run scrape -- --source=wybrzeze --dry-run` i zapis.

**Zasady `ecs`:** jedno zapytanie o `/wydarzenia` i po jednym o stronę każdego wydarzenia z listy (GET, 1 zapytanie/s, cache 12 h). Termin tylko z `<time>` na stronie („3/12/2026, 18.00”, „18.00–20.30”, zakres dat albo sama data, czas w Warszawie); bez rozpoznanego terminu rekord pomijamy. Miejsce: „ECS” albo sala z kalendarza ECS (piętro, sala, ogród zimowy, mediateka, biblioteka, wystawa stała, plac Solidarności) to budynek przy pl. Solidarności 1 (adres ze stopki strony ECS, punkt z PRG: `ecs`); inne miejsce w Gdańsku zostaje samą nazwą bez adresu; inne miasta, online i wydarzenia odwołane pomijamy. Cena tylko z „wstęp wolny”/„bezpłatne” albo kwoty; opisu nie kopiujemy. Zapytania 7.12.2026 (czas Warszawy): 01:27 jedna strona wydarzenia (próbka do testów; lista pobrana 2.12.2026); jedno zapytanie do PRG z dopasowaniem „*Solidarno*” i jedno dopisujące punkt; potem `npm run scrape -- --source=ecs --dry-run` i zapis (lista + 24 strony wydarzeń, część z cache).

**Zasady `szekspir`:** jedno zapytanie o `/kalendarium/`; karta `type-bilety` = jeden termin („12 gru 2026” + „18.00”, czas w Warszawie). Karty bez dokładnego terminu (zakresy wystaw, stałe zwiedzanie) pomijamy. Koniec z „Czas:1h30”. Cena tylko z oznaczenia „wstęp wolny” (klasa `wydarzenie-wstep-wolny`), inaczej nieznana. Miejsce: budynek teatru, ul. Wojciecha Bogusławskiego 1 (adres ze stopki strony teatru, punkt z PRG: `szekspir-boguslawskiego`). Link tylko do strony wydarzenia w serwisie teatru (bez sprzedawców biletów); opisu nie kopiujemy. Zapytania 7.12.2026 (czas Warszawy): 01:10 jedna strona wydarzenia (archiwalna, bez terminu – stąd odczyt z listy); 01:13 jedno zapytanie do PRG z dopasowaniem „*Bogus*” i jedno dopisujące punkt; potem `npm run scrape -- --source=szekspir --dry-run` i zapis (po jednym zapytaniu o kalendarium).

**Zasady `opera`:** termin z adresu spektaklu (`/wydarzenie/<slug>/2026-12-05_18:00`, czas w Warszawie); koniec tylko z „Czas trwania” w minutach; cena tylko z pola „Cena” z kwotą. Strony nie podają miejsca – to repertuar Opery, więc miejscem jest jej budynek przy al. Zwycięstwa 15 (adres ze stopki stron Opery, punkt z PRG: `opera-baltycka`, ulica w PRG zapisana „Aleja Zwycięstwa”). Opisu nie kopiujemy. Zapytania 7.12.2026 (czas Warszawy): 00:48 jedna strona spektaklu; 00:49–00:50 trzy zapytania do PRG (dwa z błędną nazwą ulicy, jedno z dopasowaniem „*Zwyci*”) i jedno dopisujące punkt; potem `npm run scrape -- --source=opera --dry-run` i zapis (`--source=opera`), po liście + 20 stron spektakli.

**Zasady `pfb`:** termin ze strony wydarzenia („piątek, 4/12/2026, 19:00”), a gdy strona nie działa – `pubDate` z RSS. Sale Filharmonii („Sala Koncertowa”, „Sala Kameralna”, „Foyer”) to budynek przy ul. Ołowianka 1 (adres ze stopki strony Filharmonii, punkt z PRG: `pfb-olowianka` w `data/venues.json`); inne miejsce zostaje samą nazwą bez adresu. Cena tylko z pola „Cena” z kwotą; „Wyprzedany” = nieznana cena. Opisu nie kopiujemy.

**Zapytania (2.12.2026, czas Warszawy):**
- 19:35–19:36: robots.txt i strona główna: muzeumgdansk.pl (robots 404), ecs.gda.pl, teatrszekspirowski.pl, filharmonia.gda.pl, teatrwybrzeze.pl, operabaltycka.pl, www.gdansk.pl, ckan.multimediagdansk.pl.
- 19:38–19:39: `ecs.gda.pl/regulamin`, `teatrwybrzeze.pl/regulamin`, `operabaltycka.pl/regulaminy-i-procedury`, listy: `muzeumgdansk.pl/wydarzenia/`, `teatrszekspirowski.pl/kalendarium/`, `teatrszekspirowski.pl/wp-json/`, `ecs.gda.pl/wydarzenia`, `filharmonia.gda.pl/repertuar`, `teatrwybrzeze.pl/repertuar`, `operabaltycka.pl/repertuar`, `www.gdansk.pl/wydarzenia`.
- 19:43: `teatrszekspirowski.pl/wp-json/wp/v2/types`, RSS Filharmonii, RSS wydarzeń ECS; 19:45: jedna strona koncertu Filharmonii i `/wp-json/wp/v2/event?per_page=3`.
- 19:46: PRG (GUGiK WFS) – jedno zapytanie o adres Ołowianka 1.
- Potem: `npm run scrape -- --source=pfb --dry-run` i `npm run scrape -- --source=pfb` (po RSS + 10 stron wydarzeń każde; przy zapisie robots.txt Nominatim zablokował geokodowanie, czego się spodziewaliśmy).

## Współrzędne miejsc

- **Państwowy Rejestr Granic (PRG, GUGiK):** punkty adresowe z oficjalnej usługi WFS. [Geoportal](https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/) podaje, że dane są bezpłatne i do dowolnego wykorzystania (sprawdzone 1.12.2026). Przyjmujemy tylko jedyny punkt z dokładną ulicą i numerem w Gdańsku. Z PRG jest 11 z 12 miejsc.
- **GAK Gama:** nie ma punktu w PRG. Punkt pochodzi z linku „jak dojechać” na [stronie Gamy](https://gak.gda.pl/placowki/gama/).
- **Typ „dom kultury”:** [GAK](https://gak.gda.pl/kim-jestesmy/) opisuje się jako sieć ośmiu domów kultury i wymienia tam osiem miejsc, w tym siedem z naszej listy (sprawdzone 1.12.2026). Z typu wynika `indoor: true` (PROMPT §4).
- Współrzędne ma 63 z 76 wydarzeń. Miejsca niejednoznaczne zostają bez nich.

## Do decyzji zespołu

1. **Warunki wszystkich 5 wybranych źródeł są niejasne.** W tym, co dało się przeczytać, nie ma ani zakazu, ani zgody na automatyczne pobieranie. **„Nie znaleziono” nie znaczy „wolno”.** Proponujemy przechowywać fakty, krótki opis i link, a przed publikacją poprosić o zgodę.
2. **`jzg` jest najbardziej ryzykowne:** stopka zastrzega wszystkie prawa (Gdańska Organizacja Turystyczna), a duży kalendarz może być też chroniony jako baza danych (to nasz wniosek, nie porada prawna). Bez zgody zespołu nie budujemy tego adaptera; pozostałe 4 źródła nadal spełniają wymaganie min. 3.
3. **`jzg`: nie używamy filtra ani „Pokaż więcej”.** Oba wysyłają formularz metodą POST (`n-filtruj-wydarzenia`), a zasady rekonesansu zabraniały wysyłania formularzy. Dlatego mamy tylko część z 470 wpisów.
4. **Overpass:** instrukcja opisuje korzystanie z API i limity, ale robots.txt zabrania `/api/`. Przestrzegamy robots.txt i nie omijamy go przez inne instancje. `core/http.js`, działając według SPEC, też zablokuje te zapytania. **Nominatim nie był sprawdzany**, robi to inne zadanie; warto upewnić się, że jego robots.txt pozwala na używaną ścieżkę.
5. **Wyjątki od godzin bibliotek** są osobnymi wpisami na liście wydarzeń, np. „Skrócone godziny działania Biblioteki na Grobli” (**2.12**) i przerwa świąteczna w Bibliotece Manhattan. Same godziny tygodniowe mogą więc wysłać kogoś do zamkniętej filii. Propozycja: jeśli tytuł komunikatu wskazuje filię i zmianę godzin, ustawić jej `openingHours: null` (wtedy nie trafi do planu) i pokazać link. Schemat nie ma wyjątków na pojedyncze dni.
6. **Trójmiasto.pl i gr3miasto.pl** można rozważyć tylko po pisemnej zgodzie właściciela (Trójmiasto.pl dopuszcza też zgodę e-mailem).

## Zalecenia dla wszystkich adapterów

Przykłady z danych są zweryfikowane. Same zalecenia to nasze propozycje; przy sprzeczności wygrywają PROMPT i SPEC.

- **Nie ufaj linkom „Dodaj do kalendarza” i iCal.** W `nck` i `ikm` zawierają błędne godziny (przykłady niżej). Używaj tekstu ze strony.
- `00:00` w `jzg` oznacza brak godziny: `start: null` i `dateStart`.
- Odrzucaj odwołane wydarzenia po tytule (np. `WYDARZENIE ODWOŁANE`), bo strona nadal podaje zwykłą datę. Odrzucaj też ankiety, promocje, nabory i komunikaty o godzinach.
- Odrzucaj miejsca spoza Gdańska (w `nck`: Ustka, Kwidzyn), chyba że zespół obejmie też Sopot i Gdynię.
- W cyklach twórz osobny rekord dla **każdego jawnie podanego terminu**. Z reguły („w każdą środę”) wyliczaj terminy tylko wtedy, gdy jest jednoznaczna i ma datę końca, oraz uwzględniaj wyjątki z opisu. W innym razie `start: null`.
- Godzina wernisażu to nie godziny otwarcia wystawy. Godziny wydarzenia to nie godziny otwarcia miejsca.
- **Telefon bierz tylko z pola kontaktu instytucji lub filii, nigdy z opisu.** W opisach są numery komórkowe i imienne adresy e-mail, także wewnątrz linków iCal (base64). Nie pobieraj ich. Nie zapisuj też nazwisk kierowników.
- Nieznana lub niejednoznaczna cena to `null`. „Bezpłatne zapisy” nie oznaczają bezpłatnego wydarzenia. „0–15 zł” to `min: 0`, `max: 15` i na pewno nie `free: true` (`false` czy `null` rozstrzyga `normalize.js`).
- Te same wydarzenia pojawiają się w kilku źródłach pod innymi tytułami (np. wydarzenia GAK w `jzg`), więc sama zgodność tytułu nie wystarczy. Odwrotnie: „Danka złodziejka świąt” ma 6.12 dwa spektakle (11:00 Winda, 15:00 Dom Sztuki). To dwa różne rekordy.
- Nie zamieniaj ogólnych etykiet dostępności na konkretne pola (patrz „Dostępność”).

---

## 1. `ikm` – Instytut Kultury Miejskiej (Otwarty IKM)

**Nazwa jest niejednoznaczna.** Kandydaci: (a) kalendarz całego IKM, `https://ikm.gda.pl/kalendarium/` – **wybrany**, bo ma daty wydarzeń; (b) strona programu „Otwarty IKM” (wyszukiwarka wskazuje `www.ikm.gda.pl/otwarty-ikm`, nie pobierano). IKM wymienia „Otwarty IKM” wśród swoich projektów. **Nie sprawdzono, czy kalendarz obejmuje wszystkie wydarzenia tego programu.**

- **Lista:** `GET https://ikm.gda.pl/kalendarium/` – bez parametrów; wszystkie 15 wierszy na jednej stronie, bez stronicowania ani filtra dat. UTF-8.
- **Strona wydarzenia:** link z wiersza, `https://ikm.gda.pl/wydarzenie/<slug>/`.
- **Metody po kolei:** `/wp-json/` (200) nie ma typu wydarzeń ani przestrzeni `tribe/events` (samego endpointu Tribe nie wywoływano) → brak iCal (jest tylko link do Kalendarza Google) → jedyny wskazany RSS to podcast → JSON-LD bez `Event` → sitemap wskazana w robots, nie pobierana → **HTML**.

| Pole | Źródło |
|---|---|
| title, source.url | `.calendarium-row a[href*="/wydarzenie/"]`, `.calendarium-event-title` |
| start | `.daterow strong` („8.12 ● WT.”) + godzina po `<br>`; rok z najbliższego wcześniejszego `h2.month-header` („Grudzień 2026”); strefa Europe/Warsaw |
| dateStart / dateEnd | zakresy w `.newdate` („2.11-21.12”, „22-23.04”); godziny brak |
| miejsce / adres | pierwszy `p` w `.col-md-4`; czasem tylko „różne lokalizacje” albo „nabór online” |
| cena (surowy tekst) | kolejny `p` w `.col-md-4`; na stronie wydarzenia etykieta „Bilety:” |
| opis, udogodnienia | strona wydarzenia, `.eventcontent` („Termin”, „Bilety”, „Udogodnienia”, „Miejsce”) |
| brak | współrzędne, kategoria, telefon, godziny otwarcia; `end` i grupa odbiorców tylko czasem w opisie |

**Pułapki (zweryfikowane)**
- Link do Kalendarza Google dla 8.12 ma `dates=20261208T180000Z/20261130T175200Z`: godzina lokalna zapisana jako UTC i koniec **przed** początkiem. Dla 6.12 jest tak samo. Nie używać.
- Zakres z nagłówka „Grudzień 2026” może zaczynać się w listopadzie, więc rok początku trzeba ustalić osobno. „Nabór na wystąpienia” nie jest wydarzeniem.
- „49 zł … do 11 grudnia, 59 zł … w dniu koncertu, 25 zł …” – nie pomyl dat z cenami. „Obowiązują zaproszenia” i „Bezpłatne zapisy” nie oznaczają `free: true`.
- Mikołajki 6.12: cztery seanse (10:00, 12:00, 14:00, 16:00) są tylko w opisie, a pole daty podaje 10:00. Cena (15 zł) jest na liście, a nie ma jej w pobranej treści strony wydarzenia.

**robots.txt:** <https://ikm.gda.pl/robots.txt> – 200, grupa `*`, brak zakazów i `Crawl-delay`.
**Warunki:** regulaminu strony WWW nie znaleziono. [Regulamin Kunsztu Wodnego](https://ikm.gda.pl/regulamin-kunszt-wodny/) (wizyty i wydarzenia) oraz [polityka prywatności](https://ikm.gda.pl/polityka-prywatnosci-ikm/) nie zawierają szukanych zapisów o automatycznym pobieraniu ani ponownym wykorzystaniu treści (przeszukano słowa kluczowe). Stopka: © 2026 IKM. Licencji ani wymogu atrybucji nie znaleziono.
**Zapytania na pobranie:** 1 + strony wydarzeń z najbliższych 14 dni (ok. 10), strony w cache. **Błędy: 0/10** (z robots.txt).

---

## 2. `nck` – Nadbałtyckie Centrum Kultury

- **Lista:** `GET https://www.nck.org.pl/pl/kalendarium` – 15 pozycji, **od najdalszej daty do minionych**. Kolejność zależy od daty **rozpoczęcia**, więc minione wydarzenie nie oznacza, że dalej nie ma trwających. Przykład: wystawa 7297 (19.11.2026–24.01.2027) była na 2. stronie, choć 1. kończyła się wydarzeniem z 25.11, dlatego nie obejmują jej liczby w podsumowaniu. Kolejne: `?page=1` … `?page=281`. Adapter zawsze pobiera 3 pierwsze strony (bez parametru, `?page=1`, `?page=2`), chyba że nawigacja jasno pokazuje, że jest ich mniej. Błąd którejkolwiek przerywa pobieranie. Pomija pozycje z jedną, minioną datą, a o końcu zakresu decyduje strona wydarzenia. Nadal może pominąć trwające wydarzenie, które zaczęło się wcześniej niż ostatnia pozycja na 3. stronie (1.12.2026: 11.10). Na stronie głównej są też linki do dnia `?start=DD.MM.RRRR&day=1` (nie testowano). UTF-8.
- **Strona wydarzenia:** `https://www.nck.org.pl/pl/wydarzenie/<numer>/<slug>`.
- **Metody po kolei:** Drupal; linku do API ani RSS nie znaleziono (`/jsonapi` nie testowano) → **iCal jest, ale ma błędne dane** → brak JSON-LD → nie jest to WordPress → sitemapy nie ma w robots → **HTML**.

| Pole | Źródło |
|---|---|
| title, source.url | `.c-events-list-view > li h2 a` |
| dateStart / dateEnd | strona wydarzenia: data na początku `article.node--type-events-news`; na liście `.c-event--teaser__date`, która bywa błędna |
| start / end | etykieta **„Termin:”**, np. „18.12.2026, godz. 18:00-20:00”; strefa Europe/Warsaw; brak drugiej godziny → `end: null` |
| miejsce | `.c-event--teaser__place` lub „Miejsce wydarzenia:” |
| cena (surowy tekst) | „Wstęp:” (np. „wolny”, „bilety 80/100 zł”); tagi „wydarzenia bezpłatne/płatne” tylko pomocniczo |
| kategoria | `.c-event--teaser__tags li` (mieszanka kategorii, tematów i oznaczeń) |
| access | „Udogodnienia: pętla indukcyjna” → `inductionLoop: true`, `sourceUrl` = strona wydarzenia |
| odbiorcy | „Dla kogo:” tylko w części wpisów |
| brak | współrzędne, telefon wydarzenia, godziny otwarcia; zwykle adres (jest nazwa sali lub budynku) |

**Pułapki (zweryfikowane)**
- **iCal jest błędny.** Dla 7303 `DTSTAMP`, `DTSTART` i `DTEND` to `20261203T130334Z` (14:03:34 czasu polskiego), a na stronie jest **12:00–15:00**. Dla 7324 iCal podaje start 17:55:10. Prawdopodobnie jest to znacznik czasu zapisu (wniosek). Linki Google mają te same błędy. W 7303 oba linki zawierają też imienny adres e-mail.
- Błędny rok na liście: „04.12-24.01/2026”, a na stronie **4.12.2026 – 24.01.2027**.
- Wydarzenia poza Gdańskiem: **Ustka** (wystawa) i **Kwidzyn** (seminarium).
- 7324 (9–13.12): „Termin” podaje 18:00 i 20:00, opis 17:30 i 20:00, a program NCK wymienia tylko koncerty w NCK. Bez jednoznacznych godzin: `start: null` i zakres dat.
- „Udogodnienia: parter” nie oznacza braku stopni. „Wstęp: zapisy online” nie określa ceny. W miejscu z 7300 jest literówka („Satromiejski”).

**robots.txt:** <https://www.nck.org.pl/robots.txt> – 200, standardowe reguły Drupala (m.in. `/search/`, `/admin/`, `/user/login`); użyte ścieżki dozwolone, brak `Crawl-delay`.
**Warunki:** <https://www.nck.org.pl/pl/regulamin> – ok. 4 tys. znaków, wygląda na informację o prywatności; szukanych zapisów o automatyzacji lub ponownym wykorzystaniu brak. Na liście nie ma informacji o prawach autorskich. Licencji ani wymogu atrybucji nie znaleziono.
**Zapytania na pobranie:** robots.txt, 3 strony listy i strony wydarzeń, których nie wykluczono na podstawie listy, także zakresów dat (1.12.2026: 21); strony wydarzeń w cache na 12 godzin. **Błędy: 0/9** (z robots.txt).

---

## 3. `gak` – Gdański Archipelag Kultury

- **Kalendarz:** `GET https://gak.gda.pl/kalendarz-wydarzen/` – strona bieżącego miesiąca (43 karty). Inne miesiące: opublikowany link `?msc=MM-RRRR` (np. `?msc=01-2027`, nie pobierano); pod koniec miesiąca pobieraj też następny. Są też linki `?tag=…`. Bez stronicowania w obrębie strony. UTF-8.
- **Strona wydarzenia:** link karty, `https://gak.gda.pl/<slug>/`. **Data i godzina są potrzebne ze strony wydarzenia.**
- **Metody po kolei:** w `/wp-json/` brak typu wydarzeń i `tribe/events`; nie znaleziono iCal; wskazany RSS `rsslatest.xml` (nie pobierany); JSON-LD bez `Event`; sprawdzone wpisy REST (2) mają opis i tagi, ale `acf` jest puste, więc nie ma pól daty ani ceny; sitemap wskazana w robots, nie pobierana → **HTML**.

| Pole | Źródło |
|---|---|
| title, source.url | `h1.gak-event-header__text`, link karty |
| dateStart / start | `ol.gak-event-details .gak-event-details__element`: pary etykieta–wartość „data” (`DD.MM.RR`), „godzina”; dla cykli także „Kiedy:” w `.gak-event-editable`; strefa Europe/Warsaw |
| end | tylko jeśli jest jawny zakres w „godzina” lub „Kiedy:”; „około 60 minut” to przybliżenie, więc `null` |
| cena (surowy tekst) | „wstęp”: „bezpłatny”, „bezpłatny, zapisy”, „bilety 10 zł”, „0–15 zł” |
| adres / miejsce | „adres” (różne formaty; czasem kilka domów kultury → brak współrzędnych) oraz „Gdzie:” |
| odbiorcy | „dla kogo?” (Dzieci, Familijne, Młodzież, Dorośli, Seniorzy; warianty pisowni, np. „Famillijne”) |
| kategoria | `.gak-event-category` (czasem kilka) |
| access | część stron ma w opisie blok „Dostępność” (patrz „Dostępność”) |
| brak | współrzędne, telefon jako pole, godziny otwarcia |

**Pułapki (zweryfikowane)**
- **Daty karty są niejednoznaczne.** „Twórczy stół” ma na karcie „5 październik – 19 październik” (dwa pierwsze terminy cyklu), a w „data” 05.10.26, ale odbywa się też **7 i 14 grudnia** (tylko w „Kiedy:”). Inne karty pokazują prawdziwy zakres (np. 28.01–31.12). Kolejność kart wygląda na sortowanie po najbliższym terminie (wniosek z przejrzanych kart 10–24).
- „godzina” może być pusta („Weekend Mikołajkowy”, 4–6.12) albo nie oznaczać jednej godziny początku: „różne godziny”, „wernisaż 18:00”, „środy 15:30”, „12:00, 13:00 i 17:30”, „od 10:00”. W „Kiedy:” może brakować roku.
- Reguły cykli: „w każdą środę do 16 grudnia 2026”, „każdy pierwszy wtorek miesiąca”, „każdy poniedziałek od 28 września 2026”, „w każdą środę” (na karcie 28.01–31.12). Dwie środkowe nie podają w odczytanym fragmencie daty końca. Cztery terminy w tabeli to 1.12, 2.12 (×2) i 7.12; **sprawdź całe opisy** pod kątem wyjątków, zanim je wygenerujesz.
- Wydarzenia online mogą mieć adres stacjonarny. Nie mieszaj ich bez sprawdzenia opisu.

**robots.txt:** <https://gak.gda.pl/robots.txt> – 200, bez zakazów, brak `Crawl-delay`.
**Warunki:** [Regulaminy](https://gak.gda.pl/regulaminy/) zawierają jeden dokument, [regulamin uczestnictwa w wydarzeniach](https://gak.gda.pl/wp-content/uploads/2026/02/Regulamin-uczestnictwa-w-wydarzeniach-organizowanych-przez-Gdanski-Archipelag-Kultury-.pdf), bez znalezionych zapisów o automatycznym pobieraniu strony; w polityce prywatności też ich nie znaleziono. Regulaminu strony WWW nie znaleziono. Stopka: © GAK. Licencji ani wymogu atrybucji nie znaleziono.
**Zapytania na pobranie:** 1–2 + strony wydarzeń (ok. 43 przy pustym cache, potem tylko nowe lub po wygaśnięciu cache). **Błędy: 0/39** (z robots.txt).

---

## 4. `wbpg` – biblioteki (wydarzenia i miejsca stałe)

Nazwa na stronie: Wojewódzka i **Miejska** Biblioteka Publiczna im. Josepha Conrada Korzeniowskiego w Gdańsku, <https://wbpg.org.pl/>.

- **Lista wydarzeń:** `GET https://wbpg.org.pl/nadchodzace-wydarzenia/`, kolejne strony `?paged1=N&paged2=1`. Strony 1–5 miały 15+15+15+15+10 = 70 pozycji (1–24.12). Pobieraj kolejne opublikowane strony; w HTML `&` jest zapisane jako `&#038;`. Formularza filtrów (POST `/s/`) nie używamy. UTF-8, ok. 0,7 MB na stronę.
- **Strona wydarzenia:** `https://wbpg.org.pl/wydarzenia/<slug>/` (link z karty).
- **Filie:** adresy z `GET https://wbpg.org.pl/filia-sitemap.xml` (33 wpisy, w tym strona listy `/filia/`, której trzeba unikać) → strona filii `https://wbpg.org.pl/filia/<slug>/` (ok. 0,7–1 MB). Nie każdy wpis musi być zwykłą biblioteką, np. Dział Regionalny i Pracownia Regionalna.
- **Metody po kolei:** w `/wp-json/` brak `tribe/events` oraz typów `wydarzenia` i `filia`; nie znaleziono iCal ani linku do RSS; JSON-LD bez `Event`; sitemapy dają tylko adresy i `lastmod` → **HTML** (sitemap jako lista filii).

| Pole wydarzenia | Źródło |
|---|---|
| title, source.url | `.event-box h3`, `a[href*="/wydarzenia/"]`; na stronie wydarzenia `h1.post-title` |
| dateStart / start | `.event-box .meta span` (data, opcjonalnie godzina) oraz „Data wydarzenia” i „Godzina wydarzenia” w `.content-place-right`; strefa Europe/Warsaw |
| dateEnd / end | „Data zakończenia wydarzenia” (`DD/MM/RRRR`) to data, nie godzina; `end` tylko z jawnego zakresu |
| miejsce / adres | `.sidebar-post-filia a` → strona filii (to nie jest zawsze miejsce wydarzenia, sprawdź opis) |
| odbiorcy | etykiety nad tytułem, np. „Wydarzenia dla seniorów” |
| cena | brak pola; `free: true` tylko przy jednoznacznym zdaniu o tym wydarzeniu (np. „Zajęcia są bezpłatne”), nie o bezpłatnym internecie itp. |
| brak | współrzędne i kategoria jako pola wydarzenia |

| Pole miejsca | Źródło |
|---|---|
| title, source.url | `h1`, adres strony filii |
| phone / address | `.details-column`: wartość po etykiecie „Numer telefonu” / „Adres”; format telefonu bywa różny („58 309-41-16”, „48-58/301 0800”) |
| openingHours | `.days-row`: `.day` + `.hour`; formaty `9.00-19.00`, `11:00-19:00`, `09.00-15.00`, `nieczynne`; poniedziałek = 1, niedziela = 0 |
| lat / lon | link „Jak dojechać?” (`daddr=lat+lon`): znaleziony w 2 z 3 filii sprawdzonych pod tym kątem (American Corner, Filia Naukowa); w Ratuszowej brak |
| indoor | można ustawić `true` zgodnie z regułą typu miejsca w PROMPT (biblioteka) |
| brak | jednoznaczne dane o braku stopni itp. (patrz „Dostępność”) |

**Miejsca – zakres potwierdzenia:** kompletne godziny tygodniowe na **6** stronach: Manhattan, Ratuszowa (Orunia), Oliwska, American Corner, Filia Naukowa, Biblioteka bez Barier. `pracownia-regionalna` zwróciła HTTP 500. Pozostałych **25** wpisów nie pobierano. Brak godzin w którejkolwiek filii → `openingHours: null`.

**Pułapki (zweryfikowane)**
- **Błędy HTTP 500: 3 z 28 zapytań** (z robots.txt i dokumentami): lista wydarzeń, `/filie/`, `pracownia-regionalna`. Listę ponowiono raz po ponad 5 minutach i zwróciła 200; jej pierwsza odpowiedź zawierała komunikat o błędzie krytycznym WordPressa. Pozostałych dwóch nie ponawiano. W adapterze trzeba stosować limity ponowień z SPEC i zachować ostatnie dobre dane. Nieudana strona listy nie może wyglądać jak brak wydarzeń.
- `WYDARZENIE ODWOŁANE. …` nadal ma zwykłą datę (8.12, 16:30).
- Pozycje, które nie są wydarzeniami: „Ankieta …” (1.12), „Skrócone godziny działania Biblioteki na Grobli” (2.12), promocja „Wypożycz 3 książki …” (4.12), „Godziny otwarcia Biblioteki Oliwskiej w okresie świąteczno-noworocznym” (24.12). „KONIEC ZAPISÓW/ …” to wydarzenie bez wolnych miejsc na zapisy: oznacz to albo pomiń, ale nie polecaj bez informacji.
- Wyjątki od godzin filii są w osobnych wpisach (także na stronie filii). Patrz pkt 5 decyzji.
- Na stronach filii są nazwiska kierowników i przycisk odsłaniający e-mail. Nie pobieramy ich. Ikona „Dla inwalidów” nie mówi nic konkretnego o udogodnieniach.

**robots.txt:** <https://wbpg.org.pl/robots.txt> – 200, grupa `*`, brak zakazów i `Crawl-delay`.
**Warunki:** [lista regulaminów](https://wbpg.org.pl/regulaminy-2/). Najbardziej pasujący „Regulamin świadczenia usług drogą elektroniczną” **jest niedostępny (HTTP 404)** pod [podanym adresem](https://wbpg.org.pl/wp-content/uploads/2023/03/Regulamin-swiadczenia-uslug-droga-elektroniczna.pdf), więc jego treści **nie znamy**. Pozostałych regulaminów z listy nie czytano. W [polityce prywatności](https://wbpg.org.pl/cookie/) nie znaleziono szukanych zapisów. Stopka: © 2022 WMBP. Licencji ani wymogu atrybucji nie znaleziono.
**Zapytania na pobranie:** 5 stron listy + strony wydarzeń z najbliższych 7 dni (ok. 33, w cache). Filie najwyżej raz na dobę: 1 sitemap + do 32 stron (łącznie ok. 25–30 MB). Dobrze pobierać ponownie tylko filie ze zmienionym `lastmod` i okresowo odświeżać całość.

---

## 5. `jzg` – Jestem z Gdańska – Wydarzenia

Operator: Gdańska Organizacja Turystyczna. **Wybrane warunkowo, patrz pkt 1–3 decyzji.**

- **Lista:** `GET https://jestemzgdanska.pl/pl/wydarzenia` – 21 kart (20 z datą 1.12 i trwająca wystawa z datą 27.11). Reszta wymaga POST, którego nie używamy.
- **Dodatkowe terminy:** opublikowane linki `GET /pl/wydarzenia?iTag=<tag>` (też najwyżej 21 kart, np. `KartaPoleca` pokazuje 21 z 43). Sprawdzono `seniorzy`, `warsztaty`, `mikołajki`, `święta`, `KartaPoleca`, `GAK`, `Stogi`. Razem z listą dały **59 unikalnych identyfikatorów**. Nie zgaduj nazw tagów: odczytuj je z linków. **Pokrycie jest częściowe i zależy od tagów.** Terminy w 7 dniach: 1.12 – 20, 2.12 – 3, 3.12 – 6, 4.12 – 2, 5.12 – 5, 6.12 – 18, 7.12 – 1.
- **Strona wydarzenia:** `…/pl/wydarzenia/<slug>-<id>` (w slugu może być `/` i znaki specjalne; adres tworzy `new URL(href, base)`). Jako `source.url` użyj linku **bez `dataFiltra`**. Sprawdzono jeden taki adres („Aniołki po Angielsku”): 200 i właściwe wydarzenie. Strona sama publikuje takie linki.
- **Metody po kolei:** nie znaleziono linku do API, iCal ani RSS; JSON-LD brak; to nie WordPress; strony `/mapa-strony` nie pobierano → **HTML**. UTF-8, ok. 0,18–0,25 MB na stronę.

| Pole | Źródło |
|---|---|
| title | `h3.postbox__title` (na liście tytuł bywa skrócony, pełny jest w `aria-label`) |
| start / dateStart | `h3 a[aria-label]`: „Kiedy? RRRR-MM-DD GG:MM”; **`00:00` = brak godziny**; strefa Europe/Warsaw |
| end | strona wydarzenia: „Godzina: 18:00 do 19:30” |
| kolejne terminy | `#listaDat li h6` („RRRR-MM-DD GG:MM”, wszystkie są w HTML); nie zawsze podają koniec, więc nie kopiuj `end` bez potwierdzenia |
| miejsce / adres | „Gdzie?” z `aria-label` i widżet „Lokalizacja” (adres **albo** nazwa miejsca) |
| lat / lon | `lokalizacjaLat`/`lokalizacjaLng` **tylko z wywołania `googleMapsInit({…})` danego wydarzenia**; są w 3 z 5 zapisanych stron; przed użyciem sprawdź granice Gdańska |
| cena | „Wstęp Bezpłatny” → `free: true`; „Wstęp Płatny” bez kwoty → `free: false`, `min`/`max: null` |
| odbiorcy | etykiety, np. „Dedykowane dla rodzin z dziećmi” |
| tagi / kategoria | `.tagcloud a` na liście (wielkość liter jest niespójna; mieszanka dzielnic i tematów) |
| brak | jednoznaczne pole telefonu i kategorii, godziny otwarcia miejsca |

**Pułapki (zweryfikowane)**
- **`dataFiltra` to filtr przeglądania, a nie data wydarzenia.** Wszystkie 38 kart z datą inną niż dziś miały `dataFiltra=2026-12-01`. Strona wydarzenia z 5.12 poprawnie pokazuje 5 grudnia. Ten parametr zmienia się z dnia na dzień, więc z nim stabilne `id` byłoby niemożliwe.
- **`00:00` oznacza brak godziny.** Strona kursu dla osób 60+ (karta 00:00) nie ma pola „Godzina”. Trzy z 59 rekordów mają 00:00.
- Kod strony zawiera też domyślne współrzędne mapy (54.519…, 54.439/18.579). Nie bierz pierwszej znalezionej pary.
- Jarmark: pole „Godzina” mówi 07:00–23:00, a opis np. 11:00–20:00 od poniedziałku do czwartku. To nie są wiarygodne godziny otwarcia. Przy sprzeczności nie używaj ich do planu bez zasady zatwierdzonej przez zespół.
- „Jucho” (1.12.2026) ma w opisie trasę „2025”, więc opis może być stary albo skopiowany. Nie zmieniaj na jego podstawie daty.
- „Wtorkowe bieganie” ma oznaczenie „Wstęp Płatny” bez kwoty. Nie zgadujemy ceny.

**robots.txt:** <https://jestemzgdanska.pl/robots.txt> – 200, **pusty plik (0 B)**, więc brak zakazów.
**Warunki:** [strona regulaminu](https://jestemzgdanska.pl/pl/regulamin) prowadzi do [regulaminu Gdańskiej Karty Mieszkańca (PDF)](https://jestemzgdanska.pl/cmsImages/GKM_Regulamin.pdf). Po usunięciu znaków o zerowej szerokości nie znaleziono w nim szukanych zapisów o automatyzacji, kopiowaniu ani bazach danych (wyszukiwanie słów, a nie pełna analiza prawna). W polityce prywatności też ich nie znaleziono. **Stopka zastrzega wszystkie prawa.** Licencji ani wymogu atrybucji nie znaleziono.
**Zapytania na pobranie:** 1 lista + 7 tagów + do ok. 55 stron wydarzeń z 7 dni (ok. 10 MB przy pustym cache). **Błędy: 0/20** (z robots.txt i PDF).

---

## Rezerwa

### Uniwersytet Gdański – <https://ug.edu.pl/news/pl/events>
- Tytuł strony to dokładnie „Najbliższe wydarzenia”. HTML na serwerze, bez JSON-LD; na pobranej liście nie było linków do kolejnych stron; nie znaleziono RSS ani iCal. Innych metod nie sprawdzano.
- **5 wpisów**: wystawa (5.11–14.12), 2.12 10:00, 4.12 11:30, 10.12 14:30, cykl z terminem 16.12 17:30. W 7 dniach z godziną i miejscem: **2** (konferencja dla studentów, seminarium). Wpisy prowadzą do `/news/pl/event/<id>/<slug>`.
- Na liście: tytuł, data/zakres lub kilka terminów w jednym polu („25 lis 2026 17:30, 16 gru 2026 17:30”), miejsce, początek opisu. Na liście nie zauważono cen, odbiorców, dostępności, współrzędnych ani telefonu. Stron wydarzeń nie pobierano. Szacunek przy użyciu: 1 + ok. 5 zapytań.
- [robots.txt](https://ug.edu.pl/robots.txt): 200, reguły Drupala, użyta ścieżka dozwolona, brak `Crawl-delay`. **Warunków nie szukano poza linkami strony głównej (regulaminu tam nie było). Sprawdzić przed użyciem.**

### Politechnika Gdańska – <https://pg.edu.pl/wydarzenia>
- HTML na serwerze; JSON-LD opisuje uczelnię, nie wydarzenia. Nie znaleziono linków iCal ani RSS; innych metod nie sprawdzano.
- **4 wpisy**: 3–4.12 (09.00–18.00), 3.12 (16:00–20:00), 7.12 (09.00–16.35), 16.12 (11.15–13.15 według strony głównej). W 7 dniach **3**, wszystkie z godziną, ale **bez miejsca na liście**. Głównie konferencje, warsztaty dla startupów i uroczystość.
- Karta: `a.event` (`/wydarzenia/<id>-<slug>`), `.text-heading-4` (data), `.time` (dwa formaty: `09.00 - 18.00` i `16:00-20:00`), `h2` (tytuł). Na liście nie zauważono cen, odbiorców, dostępności, współrzędnych ani telefonu. Stron wydarzeń i stronicowania nie sprawdzano. Na stronie głównej jest też link do filtra z pustymi parametrami dat (`field_start_date_value`, `field_end_date_value`), nie testowano go. Szacunek przy użyciu: 1 + ok. 4 zapytania.
- [robots.txt](https://pg.edu.pl/robots.txt): 200, reguły Drupala, użyta ścieżka dozwolona, brak `Crawl-delay`. **Regulaminu nie znaleziono w linkach strony głównej, a [polityki prywatności](https://pg.edu.pl/polityka-prywatnosci) nie czytano. Sprawdzić przed użyciem.** Stopka: © 2026 PG.

## Odrzucone

### Trójmiasto.pl – Kultura
- `https://kultura.trojmiasto.pl` – pobrano tylko robots.txt: 301 → `https://www.trojmiasto.pl/kultura/robots.txt` (200). [robots.txt serwisu](https://www.trojmiasto.pl/robots.txt) zabrania m.in. **`/*.ical$`**, `/ajax/` i `/_ajax/`. Zawiera też `Content-Signal: search=yes, ai-train=no, ai-input=yes`. Nie traktujemy tego jako zgody na przechowywanie i redystrybucję.
- [Regulamin portalu](https://www.trojmiasto.pl/regulaminy/Regulamin-Portalu-Trojmiasto-pl-reg8.html) i [regulamin kalendarza imprez](https://www.trojmiasto.pl/regulaminy/REGULAMIN-KALENDARZA-IMPREZ-PORTALU-TROJMIASTO-PL-reg20.html) przeczytano w całości. Nie regulują automatycznego pobierania przez inne aplikacje.
- [Regulamin ogłoszeń](https://www.trojmiasto.pl/regulaminy/Regulamin-serwisu-ogloszenia-Trojmiasto-pl-reg5.html) zawiera brak zgody na pobieranie danych w celu masowego gromadzenia, kopiowania lub redystrybucji. Dopuszcza przetwarzanie dla użytkownika w czasie rzeczywistym (przy poszanowaniu robots i z własnym User-Agentem) oraz za zgodą pisemną lub e-mailową.
- **Wniosek:** formalny zakres tego zapisu obejmuje ogłoszenia, a dla kalendarza imprez jest niejasny. Jego treść mówi jednak ogólnie o braku zgody Trojmiasto.pl, a nasza aplikacja zapisuje dane co 3 h i pokazuje je innym. Po przeczytaniu zakazu przerwano zapytania. Danych kalendarza nie pobierano ani nie liczono, więc metod i pól nie oceniano.

### gr3miasto.pl
- Strona główna zwróciła 200. [robots.txt](https://gr3miasto.pl/robots.txt) (200) pozwala na stronę główną, a zabrania m.in. `/admin`, `/panel`, `/trip_bookings`, `/storage`.
- [Regulamin serwisu (PDF)](https://vakanza-storage.s3.waw.io.cloud.ovh.net/storage/tenantgrmiasto/app/public/docs/Regulamin_serwisu.pdf), część VIII, bez pisemnej lub elektronicznej zgody właściciela zabrania używania, kopiowania i **przechowywania treści w systemach wyszukiwania**, z wyjątkiem wskazanych wyszukiwarek. Dopuszcza wykorzystywanie samych informacji prasowych, ale nie kopiowanie tekstów. Nasza aplikacja przechowywałaby treści w wyszukiwarce, więc źródło odrzucamy. Nie pobierano wydarzeń ani nie oceniano dalszych metod i pól.
- robots.txt hosta PDF (`vakanza-storage.s3.waw.io.cloud.ovh.net`) zwrócił **403**. Zgodnie z regułą dla robots 4xx pobrano tylko ten publiczny dokument, podlinkowany na stronie (200), i nic więcej.

### Kluby i domy sąsiedzkie – <https://bip.gdansk.pl/urzad-miejski/wydzial-rozwoju-spolecznego/Kluby-i-domy-sasiedzkie,a,2785>
- **Kandydaci:** (a) ta strona BIP, której nazwa w adresie dokładnie odpowiada nazwie organizatora (nagłówek: „Gdańskie Domy i Kluby Sąsiedzkie”); (b) artykuł `www.gdansk.pl/wiadomosci/domy-sasiedzkie-gdansk,a,187786`; (c) strona `www.gdansk.pl/wydarzenia/Gdanskie-Dni-Sasiedzkie,w,38869`, w której według wyszukiwarki są godziny części domów. Stron b i c **nie pobierano**. Godziny w (c) mogą dotyczyć wydarzenia, a nie stałego otwarcia, więc trzeba to sprawdzić przed użyciem.
- Strona a (HTML, 200) ma jedną tabelę miejsc: organizacja, nazwa, adres i link. **Nie ma godzin otwarcia ani stron poszczególnych miejsc w BIP**: prawie wszystkie linki prowadzą do Facebooka, kilka do stron organizacji, których nie sprawdzano. W zapisanym HTML nie było wypełnionych dat aktualizacji. To nie spełnia reguły `source.url` ze SPEC §2. Nie ma też danych do filtrowania dat ani stronicowania; to lista miejsc, nie wydarzeń. Szacunek: 1 zapytanie.
- [robots.txt](https://bip.gdansk.pl/robots.txt): 200, użyte ścieżki dozwolone. [Zasady ponownego wykorzystania](https://bip.gdansk.pl/urzad-miejski/informacja-publiczna/Zasady-ponownego-wykorzystywania-informacji-sektora-publicznego,a,33906) wymagają m.in. podania źródła oraz czasu wytworzenia i pozyskania informacji, oznaczenia przetworzenia i dalszego udostępniania informacji w pierwotnie pozyskanej formie. Zastrzegają granice praw do utworów i baz danych. **Przy ewentualnym użyciu zespół powinien ocenić wszystkie te warunki.**

### Kluby sportowe – <https://bip.gdansk.pl/urzad-miejski/wydzial-rozwoju-spolecznego/Kluby-sportowe,a,13529>
- **Kandydaci:** (a) ten „Rejestr klubów sportowych” (ten sam numer `a,13529` wyszukiwarka pokazuje też w dziale edukacji BIP i na `www.gdansk.pl`); (b) „Centra sportowo-rekreacyjne” na `www.gdansk.pl` (`a,13508`, `a,3825`); (c) artykuły o dotacjach dla klubów. Stron b i c nie pobierano. Wybrano (a) na podstawie nazwy, ale nie wiadomo, czy właśnie ją miał na myśli organizator.
- Strona (HTML, 200) ma sześć tabel z rejestrami klubów i organizacji, **bez linków do poszczególnych wpisów i bez znalezionych godzin**. Według wyników wyszukiwania rejestr zawiera nazwy, adresy, telefony i dyscypliny. Mogą to być prywatne dane kontaktowe, więc szczegółów nie przetwarzano i nie zapisano fixture. To nie jest lista zajęć z terminami. Stronicowania nie stwierdzono; szacunek: 1 zapytanie. robots.txt i zasady ponownego wykorzystania jak wyżej.
- Z `www.gdansk.pl` pobrano tylko [robots.txt](https://www.gdansk.pl/robots.txt) (200). Warunków tego serwisu nie czytano.

---

## Miejsca stałe

| Źródło | Godziny | Wynik |
|---|---|---|
| `wbpg` – filie | tak, tygodniowe | W rekonesansie potwierdzono 6 filii; źródło obecnie odłożone poza v1. Wyjątki i 25 niepobranych wpisów opisano wyżej |
| NCK – Galeria w Ratuszu | „codziennie 9:00–18:00” w [deklaracji dostępności](https://www.nck.org.pl/pl/deklaracja-dostepnosci) | Rezerwa (1 miejsce). To godziny samej galerii, nie całego budynku. Brak osobnej strony miejsca, więc potrzebna decyzja, czy deklaracja może być `source.url` |
| GAK – domy kultury | nie sprawdzono | `GET https://gak.gda.pl/wp-json/wp/v2/placowki?per_page=100` (200) zwraca 60 wpisów: placówki **i ich podstrony**, bez treści i godzin. Samych stron placówek nie pobierano |
| Kluby i domy sąsiedzkie | brak w BIP | Odrzucone (powód wyżej) |
| OSM | nie pobierano | Nieużyte (niżej) |

## Dostępność

Pole dostępności ustawiamy tylko na podstawie **konkretnego, aktualnego** stwierdzenia z linkiem i tylko w zakresie, którego ono dotyczy. Udogodnienie jednej sali lub jednego wydarzenia nie opisuje całego budynku. Sprzeczność albo niejasność oznacza `null`.

| Źródło | Co zawiera (przeczytany zakres) | Uwagi do mapowania |
|---|---|---|
| NCK, [deklaracja](https://www.nck.org.pl/pl/deklaracja-dostepnosci) (aktualizacja 21.04.2026 według strony) | **Ratusz Staromiejski:** brak windy; na pierwsze piętro prowadzą 24 stopnie (pomoc po zgłoszeniu); parter dostępny dla wózków; dostosowana toaleta na parterze; pętle m.in. w Sali Mieszczańskiej | `elevator: false`. Toaletę (parter) i pętlę (Sala Mieszczańska) mapuj tylko dla odpowiedniej części budynku. Deklaracja mówi też ogólnie, że Ratusz **nie jest dostosowany**, więc `stepFree: null` dla całego obiektu. Dla Centrum św. Jana jest osobna sekcja, **nieprzeanalizowana** |
| NCK, strony wydarzeń | „pętla indukcyjna”, „tłumaczenie PJM”, „parter” | Tylko „pętla indukcyjna” → `inductionLoop: true` dla tego wydarzenia. PJM nie ma pola w schemacie. „Parter” nie wystarcza do `stepFree` |
| IKM | Strona 8.12: tłumaczenie PJM. [Deklaracja](https://ikm.gda.pl/dostepnosc/) prowadzi do opisu architektury na `deklaracja-dostepnosci.info` | [robots.txt](https://deklaracja-dostepnosci.info/robots.txt) tego hosta (200) zabrania tylko `/monitor`. **Samego opisu nie pobierano** |
| GAK, [dokumenty 7 domów kultury](https://gak.gda.pl/dostepnosc/) | W dokumentach Stacji Orunia i Plamy przejrzano tylko fragmenty z wybranymi słowami. [Stacja Orunia](https://gak.gda.pl/wp-content/uploads/2026/09/Opis-dostepnosci-domu-kultury-GAK-Stacja-Orunia.pdf): podjazd przy wejściu, brak windy, schody na piętro, pętla w sali widowiskowej, toaleta dla OzN na parterze, ale zagracona | Nie ustawiaj `accessibleToilet: true` bez informacji o tym ograniczeniu. Przed użyciem przeczytaj całe dokumenty; pozostałych pięciu nie pobierano. Opisy na stronie mówią o plikach docx/odt/pdf, ale wszystkie linki prowadzą do PDF |
| GAK, [Plama](https://gak.gda.pl/wp-content/uploads/2026/09/Opis-dostepnosci-domu-kultury-GAK-Plama.pdf) | **Sprzeczność:** strony wydarzeń piszą o braku barier w postaci schodów i wysokich progów, a dokument wymienia schody i bardzo stromy podjazd po jednej stronie, obniżenia po drugiej oraz próg utrudniający korzystanie z wózka | **`stepFree: null`**, dopóki zespół nie wyjaśni konkretnej trasy i sali |
| GAK, strony wydarzeń | Konkretne informacje o podjazdach, toaletach i salach, np. „Piątki z Klasyką”: toaleta dla OzN, ale sala na piętrze niedostępna dla wózków | `accessibleToilet` można ustawić dla wydarzenia, jeśli tekst jest jednoznaczny. Sam podjazd nie oznacza całej trasy bez stopni. Dla sali „niedostępnej dla wózków” proponujemy `stepFree: false`, ale to **nasz wniosek** (źródło nie mówi wprost o stopniach), do potwierdzenia przez zespół |
| WBPG, [strona „Dostępność”](https://wbpg.org.pl/dostepnosc/) | Zapowiedzi artykułów o windzie w Bibliotece Głównej oraz pętlach w Bibliotece Głównej i Manhattan (od grudnia 2022). Samych artykułów nie pobierano | Przed ustawieniem pól sprawdź pełne artykuły i aktualność. Ikona „Dla inwalidów” → `null` |
| JZG | „Dostosowany”, „Dostępne zadaszenie”, filtry ogólne | „Dostosowany” nie mówi, co jest dostępne, więc wszystkie pola `access` to `null`. „Dostępne zadaszenie” nie rozstrzyga `indoor` (do decyzji) |

Nie znaleziono licencji ani warunków ponownego wykorzystania **tych** dokumentów instytucji, ale nie szukano ich osobno na wszystkich hostach. Zapisujemy krótkie fakty z linkiem, bez kopiowania dokumentów.

### OpenStreetMap
- **Dane:** [ODbL](https://www.openstreetmap.org/copyright) – wymagane podanie autorów („© autorzy OpenStreetMap”) i informacji o licencji. Publiczne udostępnianie zmienionej bazy może podlegać warunkowi share-alike. Przed jej publikacją trzeba sprawdzić pełną licencję.
- **Overpass:** [robots.txt](https://overpass-api.de/robots.txt) (200, grupa `*`) ma **`Disallow: /api/`**. [Instrukcja](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html) podaje orientacyjnie do 10 000 zapytań i 1 GB na dobę oraz odpowiedzi 429 przy limicie. **Nie wysłano żadnego zapytania do API**, więc nie wiemy, ile obiektów ma tagi dostępności. Gdyby zespół wyraźnie rozstrzygnął ten konflikt, wystarczyłoby jedno małe zapytanie na odświeżenie, np. o biblioteki i domy kultury w granicach Gdańska, z tagami `wheelchair`, `toilets:wheelchair`, `opening_hours`, i wynik w cache.
- Tagi OSM mają ograniczony zakres: np. `wheelchair=yes` nie zawsze oznacza dostęp bez stopni do każdej sali. Mapowanie na `stepFree` trzeba osobno uzasadnić; nie wynika z tego rekonesansu.
- [robots.txt OSM](https://www.openstreetmap.org/robots.txt) zabrania automatycznego pobierania m.in. `/node/`, `/way/` i `/relation/`. Linki do obiektów mogą służyć użytkownikom, ale adapter nie powinien ich pobierać. Innych instancji Overpass i plików z danymi OSM (np. Geofabrik) nie sprawdzano. Nie należy ich używać do obejścia zakazu.

### Kafelki mapy: Stadia Maps
- Przeglądarka pobiera kafelki z `tiles.stadiamaps.com` (style „OSM Bright” i „Alidade Smooth Dark”, dane OSM i OpenMapTiles). Na localhost działa bez klucza; po wdrożeniu trzeba dodać domenę w darmowym koncie Stadia (bez klucza w kodzie). Wymagana atrybucja: © Stadia Maps, © OpenMapTiles, © OpenStreetMap (jest w rogu mapy i w stopce). Serwis widzi adres IP użytkownika, tak jak wcześniej serwery kafelków OSM.
- Odrzucone: mapy Google (klucz API w przeglądarce, regulamin zabrania pobierania kafelków bez API) i CARTO (od 2026 zwraca „API KEY REQUIRED”).

---

## Jak sprawdzano

- Skrypt Node pracował sekwencyjnie w jednym procesie: User-Agent `HackathonCityGuide/0.1`, timeout 15 s, najpierw robots.txt (RFC 9309: grupy, `Allow`/`Disallow`, `*`, `$`, `Crawl-delay`), kontrola każdego przekierowania, trwały cache. Wyszukiwarki używano osobno, tylko do znajdowania adresów. Wyniki wyszukiwania są wskazówką, a nie potwierdzeniem treści strony.
- **134 zapytania HTTP** (z robots.txt). Dla każdego hosta kolejne zapytanie wysyłano najwcześniej 1,1 s po zakończeniu poprzedniego. W żadnym sprawdzonym robots.txt nie było `Crawl-delay` dla naszego User-Agenta ani `*`. Nie omijano blokad, nie logowano się i nie wysyłano formularzy.
- Odpowiedzi inne niż 2xx: jedno przekierowanie 301 (robots Trójmiasto.pl), 403 dla robots.txt hosta PDF gr3miasto, 404 dla regulaminu WBPG i trzy odpowiedzi 500 z WBPG. Ponowiono tylko jedną z nich, jeden raz.
- Strony wydarzeń: dla `ikm` 3, `nck` 4, `gak` 25, `wbpg` 3 i `jzg` 5 porównano tytuł z listy z tytułem na stronie (200); wszystkie się zgadzały. Osobno potwierdzono dwa dodatkowe adresy `jzg` (bez `dataFiltra` i dla 5.12) oraz 6 stron filii `wbpg`. Pozostałych stron **nie sprawdzano**.
- **Fixtures (29 plików + `meta.json` dla każdego źródła, każdy plik poniżej 100 KB)** sprawdzono offline: pliki HTML i XML się parsują, a wartości tekstowe i linki zgadzają się z pobraną odpowiedzią, z wyjątkiem opisanych redakcji. HTML zapisano ponownie przez cheerio, więc poza `filia-sitemap.xml` pliki nie są identyczne bajtowo. Usunięto nieużywane części stron i wybrane całe rekordy. Z danych osobowych usunięto: imienne adresy e-mail, linki kalendarza z takim adresem, adresy `mailto:`, numer komórkowy przypisany do osoby, akapit z numerem komórkowym do zapisów, nazwiska kierowników filii i akapit z nazwiskiem osoby prowadzącej zajęcia. Zostały publiczne numery i adresy e-mail instytucji (w tym komórkowy numer do zapisów, który GAK podaje jako numer Sceny Muzycznej) oraz nazwiska autorów i artystów z opisów. Szczegóły są w `notes`.
- Fixtures obejmują m.in. datę bez godziny, cykl, wydarzenie wielodniowe, odwołane i spoza Gdańska, brak ceny oraz sprzeczne godziny. Ponieważ część rekordów usunięto, **nie używaj fixtures do liczenia wydarzeń**.
- W przejrzanych odpowiedziach nie zauważono poleceń skierowanych do narzędzi AI. Nie był to pełny audyt wszystkich stron.
