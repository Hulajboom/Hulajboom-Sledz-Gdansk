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
| Pogoda i plan B | Kod jest, ale Open-Meteo blokuje pobieranie w `robots.txt`; prognoza jest niedostępna | Jędrek przygotowuje ocenę dozwolonego źródła; bez zapytań API przed wyborem źródła |
| ElevenLabs | Podstawowa rozmowa działa; narzędzia planu pozostają wyłączone. Nadal trzeba rozstrzygnąć kwestie konta/klucza i uzyskać zgodę zapisaną w #23 | Jędrek zbiera odpowiedzi i warunki; bez `agent:setup` do czasu decyzji |
| WBPG | Adapter nie ma potwierdzonego udanego pobrania | Jędrek sprawdza stronę i warunki. Jedna kolejna próba dopiero po jawnej zgodzie Mikołaja w #4 |
| Tryb prosty | Wymagany w PROMPT v1, jeszcze go nie ma | Dodać po poprawkach planu i mapy |
| Akceptacja na prawdziwym telefonie | Brak wspólnego końcowego przejścia scenariuszy | Po zmianach przejść scenariusze z PROMPT §8 oraz sprawdzić telefon i wydruk |

## Podział najbliższych prac

- **Mikołaj:** poprawki 1–7 z #25. Nie zmieniaj reguły odległości „Coś bliżej”. Zanim zmienisz logikę doboru wydarzeń dla dzieci, przedstaw przyczynę, plan i sposób sprawdzenia.
- **Jędrek:** #23 — warunki ElevenLabs i wyniki do decyzji Mikołaja; #4 — stan WBPG. Dodatkowo przygotuj rekomendację dozwolonego źródła pogody bez pobierania danych.
- **Maks:** kontynuuje swoje osobne zadania poza tym podziałem.
- **Michał:** po powrocie bierze osobne zadanie; jego dotychczasowe zmiany są już wspólne w `main`.

## Reguły pracy i uruchomienia

1. Przed zadaniem sprawdź Issues i `git status`; pracuj na osobnym branchu od aktualnego `main`.
2. PR do `main` opisuje zakres, wyniki sprawdzeń i rzeczy niezweryfikowane. Issue zamykaj dopiero po scaleniu i aktualizacji statusu.
3. Nie publikuj sekretów. Nie uruchamiaj `agent:setup`, scraperów ani żądań do zewnętrznych usług, dopóki nie spełniono warunków z odpowiedniego Issue i `docs/sources.md`.
4. Lokalnie: Node.js 22+, `npm ci`, utwórz `.env` tylko jeśli go nie ma, ustaw `AUTO_REFRESH=off`, potem `npm run dev`. Klucze ElevenLabs nie są potrzebne do pracy tekstowej.
