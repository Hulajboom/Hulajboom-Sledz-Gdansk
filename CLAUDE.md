# Śledź Gdańsk

Node 22+ (ESM, JS + JSDoc), Express 5, frontend bez frameworka i bundlera, dane w plikach JSON. Z zespołem rozmawiamy po polsku.

Komendy: `npm install` · `npm run dev` · `npm test` · `npm run lint` · `npm run scrape -- [--source=id] [--dry-run]` · `npm run agent:setup`

Czytaj: `docs/PROMPT_v1.md` (wymagania), `docs/SPEC.md` (kontrakty API, dane, UI), `docs/PLAN.md` (zadania i status), `docs/sources.md` (źródła), `filemap.md` (gdzie co jest). Nowe decyzje: 1–2 zdania w `docs/decisions.md`.

## Twarde zasady

- Tylko prawdziwe dane: każdy rekord ma link do swojej strony źródłowej. Żadnych przykładowych rekordów poza `test/`, nawet na chwilę.
- Brak pola w źródle → `null` → „brak danych” w UI. Nie zgadujemy; nieznana cena nie oznacza, że coś jest za darmo. To samo dotyczy dostępności, godzin i współrzędnych.
- Model językowy nie pisze faktów: tylko zamienia wypowiedź na parametry i wybiera wyniki z API.
- Wyliczone czasy zawsze oznaczamy „ok. X min”.
- Klucze tylko w `.env`, nigdy we frontendzie ani w repo.
- Serwer łączy się z siecią przez `server/core/http.js` (robots.txt, 1 req/s na host, cache). Nie obchodzimy blokad ani odmów.
- Czas zawsze w strefie Europe/Warsaw; korzystaj z `server/core/time.js`, nie ze strefy systemu.

## Konwencje

- `planner.js`, `modifyPlan.js` i `parseQuery.js` to czyste funkcje; `now` jest argumentem.
- Adapter = jeden plik w `server/sources/`, wykrywany automatycznie. Nie geokoduje i nie zapisuje plików.
- Kolory, odstępy i rozmiary tylko z `public/css/tokens.css`. Teksty UI tylko w `public/js/i18n.js` (PL, UK i EN).
- Treści ze źródeł wstawiamy przez `textContent`, nigdy przez `innerHTML`.
- Praca na osobnej gałęzi od aktualnego `origin/main`, nigdy bezpośrednio na `main`.
- Commit, push i PR tylko na prośbę osoby z zespołu. „Wyślij na GitHuba” oznacza wszystkie trzy dla bieżącej gałęzi, ale nie scalenie. PR scalamy tylko na osobną, wyraźną prośbę.

## Start i koniec pracy

Dotyczy sesji, która rozmawia z osobą z zespołu. Workerzy nadal nie commitują i nie pushują (`docs/PLAN.md`).

**Start:** `git status -sb`, potem `git fetch origin`. Jeśli są niezapisane zmiany, najpierw powiedz o nich. Nie usuwaj ich, nie nadpisuj i nie chowaj do `stash` bez zgody.

**Publikacja, gdy ktoś o nią poprosi:**

1. Przejrzyj `git status -sb`, `git diff` i treść nowych plików. Dodaj wszystkie pliki zadania, także nowe, ale bez `.env`, kluczy i cudzych zmian. Zrób commit.
2. Pobierz `origin/main` i scal go ze swoją gałęzią. Przy konflikcie zachowaj pracę obu stron; jeśli nie wiadomo jak, zapytaj. Bez force push.
3. Uruchom `npm test` i `npm run lint`. Błędów nie ukrywaj: podaj je w PR i w raporcie.
4. Wypchnij gałąź i otwórz PR do `main` (albo zaktualizuj istniejący). Sprawdź, czy hash z `git rev-parse HEAD` jest taki sam jak na GitHubie (`git ls-remote --heads origin <gałąź>`).

**Raport:** link i status PR, hash, wyniki testów i lintu, `git status -sb` oraz lista tego, co zostało tylko lokalnie. Nie pisz samego „wysłane”. Podaj dokładny etap: tylko lokalnie, commit, gałąź na GitHubie, otwarty PR albo scalone. Dopóki PR nie jest scalony, napisz: „TEGO JESZCZE NIE MA W MAIN”. Zadanie jest we wspólnej aplikacji dopiero wtedy, gdy PR ma status „Merged”.

**Po scaleniu:** przy czystym `git status -sb` każdy robi `git switch main` i `git pull --ff-only origin main`, uruchamia serwer ponownie i odświeża stronę przez Ctrl+F5. Wersje porównujemy przez `git log -1 --oneline` i `git status -sb`. Profil i kalendarz mogą się różnić, bo są w `localStorage`.
