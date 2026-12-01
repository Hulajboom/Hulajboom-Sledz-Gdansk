# Gdańsk na dziś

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
- Praca na osobnej gałęzi, nigdy bezpośrednio na `main`. Bez pusha i łączenia, dopóki zespół o to nie poprosi.
