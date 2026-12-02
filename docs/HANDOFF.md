# Przekazanie pracy

Stan: 1 grudnia 2026. `main` jest wspólną, kanoniczną wersją. Po zmianie branchu wykonaj `git switch main` i `git pull origin main`. Nie kontynuuj starego brancha bez sprawdzenia jego różnicy z `main`.

## W skrócie

- Zmiany Michała z `michu/dokonczenie` zostały włączone do wspólnej wersji: współrzędne, Profil, Kalendarz, Ustawienia oraz zapis lokalny i eksport kalendarza do `.ics`.
- W przeglądzie 26 branchy tylko `michu/dokonczenie` miała unikalne commity. Pozostałe wskazywały na starsze commity znajdujące się już w historii `main`. Zachowaj stare branche jako historię; nowe zadania zaczynaj od `main`.
- Snapshot `data/cache/activities.json` ma 76 wydarzeń ze źródeł GAK (45), IKM (18) i NCK (13). Współrzędne ma 63 wydarzeń; 13 rekordów ich nie ma. Wszystkie 12 wpisów w `data/venues.json` ma współrzędne i adres źródłowy.
- Profil i kalendarz zapisują dane wyłącznie w `localStorage` bieżącej przeglądarki. Kalendarz pozwala usuwać zapisane wydarzenia i eksportować `.ics`; nie synchronizuje się między urządzeniami.
- Aktywne Issues: [#4](https://github.com/Hulajboom/Aplikacja/issues/4) (WBPG), [#23](https://github.com/Hulajboom/Aplikacja/issues/23) (asystent ElevenLabs), [#25](https://github.com/Hulajboom/Aplikacja/issues/25) (poprawki planu i mapy). [#12](https://github.com/Hulajboom/Aplikacja/issues/12) jest archiwalne.

## Co działa

- Wyszukiwanie i propozycje wydarzeń z IKM, NCK i GAK, parser PL/EN/UK, mapa i planer dnia.
- Profil z dzielnicą startu, budżetem, zainteresowaniami i potrzebami.
- Asystent AI ma odświeżoną stronę, dyktowanie, potwierdzanie zmiany widoku oraz narzędzia planowania; pojedyncza rozmowa jest ograniczona do 180 sekund (PR #27).
- Kalendarz zapisanych wydarzeń, usuwanie wpisów i pobieranie pliku `.ics`.
- Ustawienia języka, czyszczenie lokalnego profilu/kalendarza oraz podgląd źródeł i czasu ostatniego pobrania.
- Współrzędne miejsc oraz części wydarzeń. Brak punktu w danych nie jest uzupełniany zgadywaniem.
- README z lokalnym uruchomieniem, funkcjami, źródłami, konfiguracją i ograniczeniami.

Zgłoszone w Issue #25 wyniki `555/555` testów i czysty lint pochodziły z brancha Michała. Na tamtym commicie GitHub nie pokazywał statusu CI; w tej aktualizacji nie uruchamiano testów automatycznych.

## Braki i blokery

| Temat | Stan | Następny krok |
|---|---|---|
| Wydarzenia bez współrzędnych | 13 z 76 nie ma punktu; nie trafiają do odległości ani planowania | Zachować `null`; uzupełniać wyłącznie na podstawie dozwolonego, sprawdzalnego źródła |
| Błędy planu i mapy | Siedem zgłoszeń w #25: brak zamiennika/cofnięcia, „Coś bliżej”, plan rodzinny, etykiety, podwójny komunikat pogody, suma kosztów, zakładka telefonu | Mikołaj naprawia po kolei; przed zmianą reguły dla rodzin pokazać plan i uzyskać decyzję |
| Pogoda i plan B | Na branchu `codex/jedrek-asystent-23` kod korzysta z MET Norway z regułą 50% w oknie 6 h; prawdziwej odpowiedzi jeszcze nie pobrano | Uzgodnić kontakt w User-Agencie (repozytorium jest prywatne); potem jedno próbne zapytanie z sieci, która ma dostęp do `api.met.no` |
| ElevenLabs | Integracja, przebudowany ekran AI i narzędzia planu są na `main` (PR #27); limit jednej rozmowy wynosi 180 sekund | Jędrek może wykonać uzgodniony test do 3 minut na swoim koncie. `agent:setup` tylko po sprawdzeniu lokalnego `.env`, istniejącego ID agenta i dokładnego zakresu zmian |
| WBPG | Adapter nie ma potwierdzonego udanego pobrania; źródło odłożone poza v1 po błędach 5xx i nieznanym regulaminie | Wrócić dopiero po uzyskaniu zgody biblioteki i uzgodnieniu limitu; nie ponawiać teraz pobierania |
| Tryb prosty | Wymagany w PROMPT v1, jeszcze go nie ma | Dodać po poprawkach planu i mapy |
| Akceptacja na prawdziwym telefonie | Brak wspólnego końcowego przejścia scenariuszy | Po zmianach przejść scenariusze z PROMPT §8 oraz sprawdzić telefon i wydruk |

## Podział najbliższych prac

- **Mikołaj:** poprawki 1–7 z #25. Nie zmieniaj reguły odległości „Coś bliżej”. Zanim zmienisz logikę doboru wydarzeń dla dzieci, przedstaw przyczynę, plan i sposób sprawdzenia.
- **Jędrek:** #23 — krótki test asystenta na aktualnych danych i zapis wyników; #4 — WBPG odłożone, wrócić dopiero po uzyskaniu zgody biblioteki. Rekomendacja źródła pogody jest w #25.
- **Maks:** kontynuuje swoje osobne zadania poza tym podziałem.
- **Michał:** zakładka „Główna” (start, wyniki, karty, mapa, panel „Zapytaj AI” na wynikach).

## Plan dnia przechodzi do Kalendarza (decyzja 2026-12-02, dla Mikołaja)

> **Aktualizacja (wersja finalna, 2026-12-02):** plan dnia z wyszukiwania jest znowu na Mapie jako zakładka „Plan dnia” w panelu (z numerami przystanków i podpisem „Schemat, nie dokładna trasa”), a Kalendarz układa plan z zapisanych wydarzeń. Opis poniżej dotyczy stanu sprzed tej zmiany; patrz `docs/decisions.md`.

Na Głównej nie ma już przycisku „Plan dnia”, widoku planu ani linii planu na mapie (wraz z paskiem „Schemat, nie dokładna trasa”). Plan ma się pojawić w Kalendarzu, dopasowany do jego nowego wyglądu. Kod planu zostaje w repozytorium do przeniesienia:

- `public/js/ui/planView.js` (widok, zmiany, „Cofnij”, druk) i `public/js/ui/planHelpers.js` (numery przystanków, odcinki na mapie, komunikaty), style w `public/css/plan.css`, teksty `plan.*` w `i18n.js`.
- `actions.js`: `buildPlan`, `modifyPlan`, `weather`; stan `state.plan` i `state.planBVisible`; API `/api/plan` i `/api/plan/modify` bez zmian.
- `map.js` nadal umie rysować plan: `setData` przyjmuje opcjonalne `planNumbers` i `planSegments` (Główna ich nie podaje). Linie planu muszą mieć opis „Schemat, nie dokładna trasa”. Klucze `plan.tab` i `plan.mapNote` usunęliśmy z `i18n.js`, bo nic ich nie używało (test nieużywanych kluczy); przy przenoszeniu dodaj je z powrotem: PL „Plan dnia” / „Schemat, nie dokładna trasa”, UK „План дня” / „Схема, не точний маршрут”, EN „Day plan” / „Schematic, not an exact route”.
- Asystent (strona AI) nadal może ułożyć plan (`build_day_plan`) i zaproponować widok planu; do czasu przeniesienia Główna pokazuje wtedy listę.
- Punkty planu z #25 (zamiana, „Coś bliżej”, plan rodzinny, koszty, pogoda) dotyczą teraz planu w Kalendarzu.
- Przeniesione: Kalendarz i plan to jeden widok (`ui/pages/calendarPage.js`), plan stoi pod wydarzeniami wybranego dnia. Plan w Kalendarzu powstaje z wydarzeń zapisanych na wybrany dzień (`POST /api/plan/saved`, `server/core/planner/saved.js`, `state.savedPlan`, `planView` z `saved: true`). Plan z wyszukiwania (`/api/plan`, `state.plan`, polecenia zmiany) nie ma teraz miejsca w UI.

## Reguły pracy i uruchomienia

1. Przed zadaniem sprawdź Issues i `git status`; pracuj na osobnym branchu od aktualnego `main`.
2. PR do `main` opisuje zakres, wyniki sprawdzeń i rzeczy niezweryfikowane. Issue zamykaj dopiero po scaleniu i aktualizacji statusu.
3. Nie publikuj sekretów. Przed `agent:setup` sprawdź `docs/agent.md`, lokalny `.env`, ID obecnego agenta i dokładny zakres zmian. Scraperów ani żądań do innych zewnętrznych źródeł nie uruchamiaj, dopóki nie spełniono warunków z odpowiedniego Issue i `docs/sources.md`.
4. Lokalnie: Node.js 22+, `npm ci`, utwórz `.env` tylko jeśli go nie ma (z `.env.example`, gdzie `AUTO_REFRESH=off` jest już domyślne), potem `npm run dev`. Adapter z `enabled: false` (teraz `wbpg`) nie jest wywoływany ani przez `npm run scrape`, ani w tle. Klucze ElevenLabs nie są potrzebne do pracy tekstowej.
