# Śledź Gdańsk

Aplikacja pomaga znaleźć wydarzenia kulturalne w Gdańsku i ułożyć plan dnia. Interfejs obsługuje polski, ukraiński i angielski. Dane w repozytorium pochodzą ze źródeł IKM, NCK i GAK.

## Stan projektu

Aktualny stan gałęzi main, otwarte problemy i zmiany czekające na przegląd opisuje [przekazanie pracy](docs/HANDOFF.md). Przed rozpoczęciem zadania sprawdź Issues i pracuj na osobnej gałęzi z PR-em do main.

## Uruchomienie lokalne

Wymagany jest Node.js 22 lub nowszy.

~~~powershell
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
~~~

Jeśli plik .env już istnieje, nie kopiuj szablonu ponownie — otwórz istniejący plik. Do zwykłego uruchomienia pozostaw klucze ElevenLabs puste i ustaw AUTO_REFRESH=off.

~~~powershell
npm run dev
~~~

Serwer wypisze adres lokalny w terminalu. AUTO_REFRESH=off wyłącza pobieranie danych w tle. Nie wpisuj sekretów do repozytorium, Issues ani zrzutów ekranu.

## Polecenia

- npm run dev — serwer deweloperski z obserwowaniem zmian.
- npm start — zwykły serwer.
- npm test — testy.
- npm run lint — lint.
- npm run scrape -- --source=ikm --dry-run — podgląd pobierania jednego źródła bez zapisu.
- npm run agent:setup -- --dry-run — podgląd konfiguracji agenta bez żądań do ElevenLabs.

Przed pobieraniem danych albo zmianą zewnętrznego agenta sprawdź aktualne ograniczenia w przekazaniu pracy, docs/sources.md i docs/agent.md.
