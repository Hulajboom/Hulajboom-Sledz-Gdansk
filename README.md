# Śledź Gdańsk

Śledź Gdańsk pomaga znaleźć prawdziwe wydarzenia kulturalne w Gdańsku i ułożyć z nich plan dnia. Aplikacja jest przeznaczona dla mieszkańców o różnych potrzebach, w tym dla osób starszych, rodzin i osób z ograniczoną mobilnością. Interfejs obsługuje polski, ukraiński i angielski.

## Co jest w aplikacji

- Wyszukiwanie wydarzeń z uwzględnieniem dnia, dzielnicy, budżetu i zainteresowań.
- Lista propozycji, mapa oraz plan dnia z orientacyjnymi dojściami i kosztami.
- Profil z preferencjami zapisywany lokalnie w przeglądarce.
- Kalendarz zapisanych wydarzeń w tej przeglądarce oraz eksport do pliku `.ics`.
- Ustawienia języka, czyszczenie lokalnego profilu i kalendarza oraz informacja o aktualizacji źródeł.
- Asystent głosowy ElevenLabs — wymaga konfiguracji klucza; narzędzia planowania głosem są obecnie wyłączone.

Treści wydarzeń pochodzą ze źródeł, nie z generowania AI. Brakująca cena, godzina, lokalizacja lub informacja o dostępności pozostaje oznaczona jako brak danych.

## Źródła i ograniczenia danych

Wspólny snapshot zawiera wydarzenia z [Otwartego IKM](https://ikm.gda.pl/), [Nadbałtyckiego Centrum Kultury](https://nck.org.pl/) i [Gdańskiego Archipelagu Kultury](https://gak.gda.pl/). Szczegóły metod, ograniczeń i licencji są w [docs/sources.md](docs/sources.md).

Współrzędne 12 miejsc pochodzą z Państwowego Rejestru Granic. W snapshotcie współrzędne ma część wydarzeń; rekordy bez punktu nie są używane do obliczania odległości ani planowania przejazdów.

Prognoza pogody nie jest obecnie dostępna: sprawdzone źródło zabrania automatycznego pobierania w swoim `robots.txt`. Aplikacja nie obiecuje planu B na deszcz bez dostępnej prognozy. Otwarte braki i aktualny podział pracy opisuje [docs/HANDOFF.md](docs/HANDOFF.md), a wymagania v1 — [docs/PROMPT_v1.md](docs/PROMPT_v1.md).

Profil i zapisane wydarzenia są przechowywane wyłącznie w `localStorage` bieżącej przeglądarki. Nie ma kont ani synchronizacji między urządzeniami. Wyeksportowany plik `.ics` nie aktualizuje się po zmianie danych źródłowych.

## Uruchomienie lokalne

Wymagany jest Node.js 22 lub nowszy.

```powershell
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
npm run dev
```

W `.env` pozostaw klucze ElevenLabs puste, jeśli nie uruchamiasz asystenta. Ustaw `AUTO_REFRESH=off`, aby serwer nie pobierał danych w tle. Nie kopiuj istniejącego `.env` ponownie — zawiera lokalne ustawienia.

Po starcie otwórz adres wypisany przez serwer (domyślnie `http://localhost:3000`). Zatrzymaj serwer przez **Ctrl+C** w jego terminalu.

## Zmienne środowiskowe

| Zmienna | Znaczenie |
|---|---|
| `PORT` | Port serwera; domyślnie `3000`. |
| `AUTO_REFRESH` | `off` wyłącza pobieranie danych w tle. |
| `ELEVENLABS_API_KEY` | Opcjonalny klucz, tylko po stronie serwera. |
| `ELEVENLABS_AGENT_ID` | Opcjonalny identyfikator agenta ElevenLabs. |

Sekretów nie dodawaj do repozytorium, Issues ani zrzutów ekranu. `.env.example` zawiera wyłącznie nazwy zmiennych.

> **Konfiguracja asystenta ElevenLabs (skrót z [docs/agent.md](docs/agent.md)):**
> 1. W panelu ElevenLabs utwórz klucz API z zakresem **Agents** (z limitem kredytów) i wpisz go wyłącznie do lokalnego `.env` jako `ELEVENLABS_API_KEY`.
> 2. Sprawdź konfigurację bez wysyłania żądań: `npm run agent:setup -- --dry-run`.
> 3. Utwórz lub zaktualizuj agenta: `npm run agent:setup`, a wypisane ID zapisz w lokalnym `.env` jako `ELEVENLABS_AGENT_ID`.
> 4. Na tej gałęzi w `scripts/agent/config.js` włączono `ENABLE_PLAN_TOOLS = true`, widok `plan` w `switch_view` oraz limit czasu rozmowy `MAX_CONVERSATION_SECONDS = 180` (do wgrania w ElevenLabs dopiero po uruchomieniu `npm run agent:setup`).

## Architektura i polecenia

Node.js 22+, Express i JavaScript ES modules obsługują API oraz statyczny frontend bez frameworka. Dane źródłowe są normalizowane do wspólnego schematu i zapisywane w `data/cache/activities.json`. Aplikacja używa Leaflet i kafelków OpenStreetMap z atrybucją.

- `npm run dev` — serwer deweloperski.
- `npm start` — zwykły serwer.
- `npm test` — testy automatyczne.
- `npm run lint` — ESLint.
- `npm run scrape -- --source=ikm --dry-run` — podgląd pobierania bez zapisu.

Przed pobraniem danych albo zmianą zewnętrznego agenta przeczytaj [docs/sources.md](docs/sources.md), [docs/agent.md](docs/agent.md) i otwarte Issues. Pracuj na osobnym branchu i przygotuj PR do `main`.
