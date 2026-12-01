# Przekazanie pracy (stan: 1.12.2026)

Przeczytaj kolejno: `CLAUDE.md`, `docs/PROMPT_v1.md`, `docs/SPEC.md`, `docs/PLAN.md`, `docs/decisions.md`, `docs/sources.md`. Orkiestrator zleca zadania workerom, sam przegląda ich kod i testy, a dopiero potem je commituje. Praca idzie na gałęzi `michu/gdansk-na-dzis-v1`, nigdy prosto na `main`. Jednocześnie kontynuuje ją **tylko jedna osoba**, chyba że podzielicie się zadaniami (niżej).

## Najpierw: zakazy

- **Nie łącz się z `wbpg.org.pl`** (także `--dry-run` i robots.txt), dopóki nie będzie gotowy punkt 1 poniżej. Strona zwróciła 41 błędów 500 na 147 zapytań; nie wiadomo, czy przez nas.
- **Nie uruchamiaj `npm run dev`, `npm start` ani `npm run scrape` bez `--source` innego niż `wbpg`**, dopóki punkt 1 nie jest gotowy: serwer sam pobiera w tle dane ze wszystkich źródeł, także z bibliotek. Testy (`npm test`) nie używają sieci.
- Nie używaj Nominatim ani overpass-api.de (zakaz w robots.txt). Dane OSM: tylko Overpass Private.coffee, rzadko.
- `jzg` (Jestem z Gdańska) czeka na decyzję zespołu. Nie buduj tego adaptera.

## Przyjęte (przejrzane i zacommitowane)

Szkielet, rekonesans, moduł danych, adaptery `ikm` (17 rekordów), `nck` (13) i `gak` (47). Liczby pochodzą z próbnych pobrań. Nie ma jeszcze `data/cache/activities.json`, `data/venues.json` jest puste, a strona pokazuje tylko nazwę aplikacji.

## Niedokończone i NIEPRZEJRZANE (commit „WIP”)

Workerów zatrzymano w trakcie pracy, więc traktuj ten kod jak szkic do sprawdzenia. Po zatrzymaniu pełne testy dały 416 z 417 w dwóch przebiegach i 417 z 417 w jednym, a linter nie zgłosił błędów. Zielone testy nie zastępują przeglądu.

1. **`wbpg` (`server/sources/wbpg.js`, `server/sources/wbpg/`).** Kod główny, `notices.js` i `branches.js` przejrzano, a `pages.js`, `events.js` i testów nie. Logika komunikatów i godzin jest dobra, nie zmieniaj jej. **Poprawki odciążającej stronę nie zaczęto.** Offline, bez żadnych zapytań do biblioteki, zrób:
   - w `core/http.js` opcjonalne, zgodne wstecz `minIntervalMs` (może tylko wydłużać przerwę; obejmuje robots.txt, ponowienia i przekierowania w obrębie hosta) i `maxRetries` (może tylko zmniejszać liczbę ponowień), z testami;
   - w adapterze `minIntervalMs: 3000` i `maxRetries: 1` dla każdego zapytania;
   - przerwanie po 3 kolejnych stronach z błędem 5xx, sieci lub timeoutem (strona z cache nie może tego ukryć) i po 10 odpowiedziach 5xx łącznie, **także tych, po których ponowienie się udało**; 429 i `Retry-After` bez wcześniejszych ponowień; po przerwaniu żadnych kolejnych zapytań, a ostatnie dobre dane zostają;
   - wyliczenie, że najgorszy przypadek mieści się w limicie 15 minut, i liczby zapytań na dobę przy odświeżaniu co 3 h.
   Dopiero po przeglądzie wolno zrobić **jedno** próbne pobranie. Nie pobrano dotąd stron `/wydarzenia/zmiana-godzin-otwarcia/` i `/wydarzenia/przerwa-swiateczno-noworoczna-w-pracy-biblioteki/`. Wynik offline przed poprawką: 94 rekordy (64 wydarzenia, 30 filii, 23 z godzinami). Pobranych surowych stron nie ma w repo (zawierają dane pracowników); są tylko oczyszczone próbki.
2. **Parser (`server/core/parseQuery.js`, `parseQuery/`, `server/routes/parse.js`, testy).** Worker był przed końcowym sprawdzeniem i nie oddał raportu. Sprawdź wymagania z PROMPT §5 i PLAN zadanie 9, zwłaszcza 4 persony, przykład z regulaminu, wszystkie 57 nazw z `districts.json`, zaprzeczenia („bez koncertów”, „niekoniecznie za darmo”), PL/EN/UK i odporność na wrogi tekst.
3. **Planer i pogoda (`planner*`, `modifyPlan.js`, `weather.js`, trasy `plan`, `travel`, `weather`, testy).** Worker kończył testy i nie oddał raportu. Poprawiał test z `structuredClone` (nie kopiuje funkcji pogody) i zbyt słabą asercję; nie wiadomo, czy ta druga poprawka się zapisała. Sprawdź SPEC §4 i PLAN zadanie 10, testy własności, kody `warnings`/`changes`, „zamień” bez zamiennika, czas działania i to, czy robots.txt Open-Meteo pozwala na zapytania (w razie zakazu: `rainRisk: null`).
4. **Niestabilny test:** `test/pipeline.test.js:294` (scheduler) przechodzi tylko czasami, także uruchomiony osobno (2 błędy na 5 prób). Plik jest z zacommitowanego modułu danych. Znajdź przyczynę (podejrzenie: zależność od czasu) i napraw ją, bez osłabiania testu.

## Co dalej

1. Dokończ i przejrzyj punkty 1–4. Każdą część zapisz w osobnym commicie.
2. **PLAN 8b, Core fixes** (po planerze): błąd dat z `2026-12-07 15:00-17:00`, święta, kategorie, cache błędnych stron, stare godziny. Ten błąd dat i święta są ważne przed pokazem.
3. **PLAN 8a, współrzędne** w `data/venues.json` (bez nich większość wydarzeń nie wejdzie do planu dnia). Nazwy i adresy miejsc weź z rekordów adapterów (`--dry-run` dla `ikm`, `nck` i `gak`). Nie dawaj jednego punktu wydarzeniom w dwóch budynkach (NCK 7324), „Stary Chełm” ani „Na Wyspie” (adres tymczasowy). Potem pełny `npm run scrape`.
4. **PLAN 11, frontend i CSS: jeden worker do całości**, w dwóch etapach, według SPEC §5 (motyw: plan jako linia tramwajowa).
5. PLAN 12 (głos; bez klucza tylko kod i `docs/agent.md`), 13 (README) i scenariusze z PROMPT §8.

## Jak podzielić pracę na kilka osób

Każda osoba pracuje na własnej gałęzi utworzonej z `michu/gdansk-na-dzis-v1` (np. `imie/parser`), otwiera pull request **do tej gałęzi**, a nie do `main`, i nie zmienia plików innych osób. Wspólne pliki (`docs/PLAN.md`, `docs/decisions.md`, `filemap.md`, `package.json`) zmienia tylko jedna osoba.

| Osoba | Zadanie | Pliki |
|---|---|---|
| A | `wbpg` i odciążenie strony biblioteki (punkt 1) | `server/sources/wbpg*`, `core/http.js`, `core/hostLimiter.js`, ich testy i fixtures |
| B | parser (punkt 2) i niestabilny test (punkt 4) | `core/parseQuery*`, `routes/parse.js`, ich testy, `test/pipeline.test.js`, `server/scheduler.js` |
| C | planer i pogoda (punkt 3), potem Core fixes | `core/planner*`, `core/modifyPlan.js`, `core/weather.js`, trasy `plan`, `travel` i `weather`, ich testy; Core fixes dopiero po połączeniu A i C |
| D | frontend i CSS, cały | `public/`, testy kontrastu i tłumaczeń. Na start tokeny, układ i ekran startowy. Dane do podglądu tylko prawdziwe, po punkcie 1. |
