# PLAN v1

Wymagania: [PROMPT_v1.md](PROMPT_v1.md). Kontrakty i UI: [SPEC.md](SPEC.md). Status: ☐ do zrobienia, ◐ w toku, ☑ przyjęte.

Zasady dla wszystkich zadań: workerzy nie commitują i nie pushują (commituje orkiestrator po przeglądzie). Edytują tylko pliki swojego zadania. W zadaniach równoległych nie zmieniają `package.json`, `filemap.md` ani `docs/*`, chyba że opis zadania na to pozwala; potrzebne wpisy podają w raporcie. Jeden problem zajmuje maks. ok. 15 minut, potem trzeba go opisać i iść dalej.

## Stan na 2026-12-01

Po włączeniu pracy z `michu/dokonczenie` do `main` wspólna gałąź zawiera współrzędne miejsc, profil, kalendarz i ustawienia. W audycie 26 gałęzi tylko `michu/dokonczenie` miała commity spoza wcześniejszego `main`; pozostałe gałęzie wskazywały na starsze commity, które są już w historii `main`. Następnie wszystkie 26 zdalnych gałęzi wyrównano do wspólnego commita `bd88766` (1.12.2026). Przed kolejnym zadaniem pobierz `main` i utwórz od niego nowy branch. Nie usuwaj starych branchy automatycznie.

| # | Zadanie | Poziom | Po | Status na main |
|---|---|---|---|---|
| 1 | Scaffold | medium | – | ☑ |
| 2 | Source recon | heavy | 1 | ☑ |
| 3 | Data core | careful | 1 | ☑ |
| 4–7 | Source adapters: IKM, NCK, GAK działają; WBPG niezweryfikowane i odłożone poza v1 | medium / careful | 2, 3 | ◐ |
| 8 | Source adapter jzg: wstrzymane do decyzji zespołu (docs/sources.md) | medium | decyzja | ☐ |
| 8a | Venue coordinates: 12/12 miejsc i 63/76 wydarzeń ma współrzędne; 13 wydarzeń bez punktu | careful | 4–7 | ◐ |
| 8b | Core fixes | careful | 7, 10 | ☑ |
| 9 | Query parser | careful | 3 | ☑ |
| 10 | Planner and weather: plan jest; prognoza niedostępna z powodu robots.txt źródła | careful | 3 | ◐ |
| 11 | Frontend and CSS: wyszukiwanie, mapa, plan, profil, kalendarz i ustawienia; brak trybu prostego | careful | A: pierwszy adapter; B: 9, 10 | ◐ |
| 12 | Voice assistant: odświeżona strona, dyktowanie, potwierdzanie widoku i narzędzia planowania są na `main` (PR #27; limit 180 s); pozostałe poprawki i sprawdzenie rozmowy są w #23 | careful | 11 | ◐ |
| 13 | README and docs | light | 12 | ☑ |
**1. Scaffold.** `package.json` (ESM, `engines >= 22`; skrypty `dev`, `start`, `test`, `lint`, `scrape`, `agent:setup`), zależności: express, cheerio, leaflet i font według SPEC §5; ESLint jako devDependency. `createApp()` i nasłuch według SPEC §2, katalogi, `.env.example` (`PORT`, `ELEVENLABS_API_KEY`, `ELEVENLABS_AGENT_ID` bez wartości), `.env` wczytywany przez wbudowaną obsługę w Node (brak pliku nie może być błędem). Skrypty, które dopiero powstaną w innych zadaniach, kończą się jasnym komunikatem i kodem ≠ 0. Trasa `GET /api/health`, strona z samą nazwą aplikacji i test dymny. Pliku `index.html` z głównego katalogu nie ruszamy, aplikacja jest w `public/`. Weryfikacja: `npm install`, `npm test`, `npm run lint`, start serwera i `curl /api/health`.

**2. Source recon.** Sprawdź wszystkie 11 źródeł z PROMPT §4.1 w podanej tam kolejności metod, a do tego źródła miejsc stałych z godzinami otwarcia i danymi o dostępności. Najpierw robots.txt i regulamin, potem najwyżej 1 zapytanie na sekundę na host z User-Agentem ze SPEC §2. Nie obchodź żadnych blokad. W `docs/sources.md` zapisz dla każdego źródła: URL, metodę, dokładne endpointy, dostępne pola, stronicowanie, robots i regulamin (z linkiem), liczbę nadchodzących wydarzeń, decyzję i powód. Wybierz 3–5 źródeł i ustal kolejność od najpewniejszego, w tym co najmniej jedno z miejscami stałymi, jeśli to możliwe. Małe, prawdziwe odpowiedzi źródeł zapisz w `test/fixtures/<id>/` wraz z adresem i datą pobrania. Nie pisz adapterów. Weryfikacja: orkiestrator powtarza wybrane zapytania.

**3. Data core.** `http`, `normalize`, `time`, `dedupe`, `geo`, `geocode`, `store`, `filter`, `pipeline`, `scheduler`, `scripts/scrape.js`, trasy `sources`, `activities`, `districts` i `geocode` (bez GTFS) oraz `data/districts.json` (35 dzielnic + nazwy potoczne) i `data/venues.json` według SPEC §3. Współrzędne dzielnic pobierz z OSM/Nominatim przez `core/http.js` i zapisz razem z `sourceUrl`; jeśli się nie uda, zostaw `null` i zgłoś to. Sieć w testach zastępuje lokalny serwer lub wstrzyknięty `fetch`. Testy muszą objąć daty i zmianę czasu, ceny (także „wstęp wolny dla dzieci”), robots.txt, limit zapytań, zachowanie ostatnich dobrych danych, deduplikację, budżet 0, `null` i `stepFree`. Weryfikacja: `npm test`, `npm run lint`.

**4–8. Source adapters.** Jeden adapter w `server/sources/<id>.js` według SPEC §2 i wpisu w `docs/sources.md`, z testem `test/sources/<id>.test.js` na prawdziwym fixture. Pola, których nie ma w źródle, zostają `null`. Weryfikacja: testy, `npm run scrape -- --source=<id> --dry-run` i porównanie 5 rekordów ze stroną źródła (wyniki w raporcie). Pełny `npm run scrape` uruchamia wyłącznie orkiestrator, po przyjęciu adaptera, żeby geokodowanie szło z jednego procesu.

**8a. Venue coordinates.** `data/venues.json` i `scripts/build-venues.js`: współrzędne miejsc, które naprawdę występują w rekordach adapterów. Jedno zapytanie do Overpass Private.coffee przez `core/http.js`, dopasowanie po nazwie i adresie, `sourceUrl` do obiektu OSM. Niejednoznaczne miejsca zostają bez współrzędnych i trafiają do raportu. Dostępność tylko zgodnie z `docs/sources.md`. Weryfikacja: orkiestrator porównuje próbkę z mapą i sprawdza, ile rekordów ma współrzędne.

**8b. Core fixes.** Błędy wspólnego kodu znalezione przy przeglądzie scraperów. (1) Daty: `2026-12-07 15:00-17:00` i `2026-12-07T10:00-12:00` to przedziały godzin, a nie strefy czasowe; dziś dają zły dzień lub złą godzinę. Samo odrzucenie nieistniejących stref nie wystarczy, bo `-12:00` istnieje. Poprawne zapisy ISO ze strefą mają nadal działać. (2) Święta ustawowe (także ruchome i 24.12): tygodniowe godziny miejsc i wystaw są wtedy nieznane, więc nie trafiają one do planu. (3) Kategorie: wykład o jarmarkach i festiwal koncertów (NCK 7323, 7324) to nie `impreza`, „Baletowe demi-plié” (gimnastyka) to nie `teatr`, a kluby czytelnicze (DKK, Book Club) mają pasującą kategorię; bez wyjątków dla pojedynczych wydarzeń. (4) Strona z kodem 200, którą adapter odrzuca jako błędną, nie może zostać w cache. (5) Zbyt stare godziny miejsc po nieudanych pobraniach są nieznane. Każda poprawka ma test, a wszystkie testy adapterów nadal przechodzą. Weryfikacja: `npm test`, `npm run lint` i porównanie rekordów z próbek przed zmianą i po niej.

**9. Query parser.** `server/core/parseQuery.js` (PL/EN/UK) i trasa `parse` według PROMPT §5 i SPEC §4. Trzeba uwzględnić polską odmianę („na Zaspie”, „z Oruni”, „we Wrzeszczu”), zapis bez polskich znaków oraz sprzeczne lub niepełne zapytania. Testy: 4 pytania person i przykład z regulaminu słowo w słowo, warianty dat z ustalonym `now` (też niedziela i przełom roku), budżety, niezrozumiane fragmenty. Nie edytuje plików zadania 10.

**10. Planner and weather.** `planner`, `modifyPlan`, `weather` oraz trasy `weather`, `travel` i `plan` (w tym `modify`) według PROMPT §5 i SPEC §4. Testy jednostkowe na danych z `test/` i test własności na wielu losowych (z ustalonym ziarnem) zestawach: brak nakładania, dotarcie na czas, okno, godziny otwarcia, budżet, maks. jedna nieznana cena, tylko darmowe przy budżecie 0. Osobno: plan B, brak pogody, „zamień” bez zamiennika, każde polecenie zmiany w PL/EN/UK. Nie edytuje plików zadania 9.

**11. Frontend and CSS.** Jeden worker robi całe `public/` według SPEC §5, żeby styl był spójny. Etap A (pionowy przekrój): tokeny, podstawowy układ, ekran startowy, lista kart i mapa na prawdziwych danych z `/api/activities`. Etap B: plan, chipy, pogoda i plan B, zmiany, tryb prosty, języki, druk, stany, stopka i `actions.js`. Etap B dostaje ten sam worker, z zachowanym kontekstem. Testy: kontrast tokenów i kompletność tłumaczeń. Weryfikacja: zrzuty ekranu 390 i 1440 px, obsługa klawiaturą, brak błędów w konsoli; wygląd ocenia orkiestrator.

**12. Voice assistant.** Według PROMPT §7 i SPEC §6: najpierw aktualna dokumentacja ElevenLabs, potem trasy agenta, `public/js/voice.js`, panel głosowy w istniejącym stylu (nowe elementy interfejsu według SPEC §5, bez nowych kolorów), `scripts/agent-setup.js` i `docs/agent.md`. Nie uruchamia `agent:setup` i nie tworzy agenta na koncie. Bez kluczy: przycisk ukryty, token zwraca 503, a reszta działa. Testy z zastąpioną siecią.

**13. README and docs.** README według PROMPT §9, aktualizacja `CLAUDE.md` i `filemap.md`. Tylko fakty zgodne z kodem i `docs/sources.md`.

Między zadaniami orkiestrator: przegląda zmiany, uruchamia testy, robi pełny `scrape`, sprawdza scenariusze z PROMPT §8 i commituje każdą działającą fazę.
