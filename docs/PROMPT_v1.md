# Zadanie: zbuduj v1 aplikacji webowej „Gdańsk na dziś”

Jesteś głównym developerem naszej drużyny na hackathonie BEST Coding Marathon (V edycja), temat: SmartApp „Gdańsk na dziś”. Zbuduj w tym repozytorium pierwszą działającą wersję aplikacji, którą od razu otworzymy w przeglądarce. Potem będziemy ją poprawiać w kolejnych iteracjach.

Sposób pracy: działaj samodzielnie, nie pytaj o zgodę na każdy krok. Podejmuj rozsądne decyzje i zapisuj je w 1–2 zdaniach w docs/decisions.md. Zatrzymaj się i zapytaj tylko wtedy, gdy bez nas nie da się iść dalej (np. brak kluczy API). Nie utknij na jednym problemie dłużej niż ok. 15 minut: pomiń go, zanotuj i idź dalej.

## 1. Cel produktu

Codzienny cyfrowy pomocnik mieszkańca, który zamiast kolejnej listy wydarzeń odpowiada na jedno pytanie:

„Mam trochę wolnego czasu. Co ciekawego mogę dziś zrobić w Gdańsku?”

Odpowiedź uwzględnia, ile ktoś ma czasu, skąd rusza, ile może wydać, co lubi i czego potrzebuje. Rozwiązanie jest dla każdego mieszkańca, ale dużym atutem jest uwzględnienie osób 60+, osób o niższych kompetencjach cyfrowych i osób ze szczególnymi potrzebami.

Najbardziej oczekiwana funkcja to plan całego dnia. Przykład z regulaminu: „Mieszkam na Zaspie, mam wolne od 12 do 20, chcę wydać maksymalnie 50 zł, lubię muzykę i chcę się trochę poruszyć.” → zajęcia ruchowe w pobliżu, przejazd tramwajem, obiad, warsztaty albo koncert wieczorem — z godzinami, kosztami i planem B na deszcz.

Persony (projektujemy pod nie i na nich testujemy):

| Persona | Kim jest | Jej pytanie |
|---|---|---|
| Pani Krystyna, 68 | mieszka sama na Oruni, zwykły telefon komórkowy, chodzi o lasce, nie lubi przesiadek | „Co mogę dziś po południu zrobić niedaleko domu, żeby nie siedzieć sama?” |
| Kuba, 21 | student, akademik we Wrzeszczu, budżet 0 zł | „Mam wolne od 18, nie mam kasy. Co się dzieje?” |
| Rodzina Nowaków | Morena, dwoje dzieci (4 i 9 lat), wózek, wolna sobota | „Gdzie spędzić sobotę z dziećmi, jeśli ma padać?” |
| Olena, 34 | od roku w Gdańsku, Przymorze, lepiej mówi po ukraińsku i angielsku niż po polsku | „Chcę poznać ludzi i miasto. Gdzie mogę pójść w tym tygodniu?” |

Punktacja (100 pkt): wymagania 33 pkt (B1–B3 po 3 pkt, C1 0–9, C2 0–9, C3 3, C4 3) + kryteria 67 pkt: doświadczenie użytkownika 14, trafność propozycji 14, kreatywność 14, dostępność i inkluzywność 9, jakość techniczna 8 (najwyżej: „działa stabilnie na żywo, na aktualnych danych”), prezentacja 8. Szczegóły wymagań w sekcjach 4–7.

## 2. Twarde zasady — nie łam ich nigdy

Za podsuwanie wydarzeń wymyślonych przez AI jury daje 0 pkt za wymaganie i sprawdza linki do źródeł.

- Tylko prawdziwe dane. Każde wydarzenie i miejsce pochodzi ze źródła i ma link do swojej strony źródłowej. Żadnych przykładowych, testowych ani wygenerowanych rekordów w danych serwowanych użytkownikowi — także „na chwilę, żeby UI wyglądało”. Fixtures wyłącznie w test/, nigdy w API.
- Nie uzupełniamy braków. Brak ceny, godziny, adresu czy udogodnienia w źródle → null → w UI „brak danych”. Nie zgadujemy. Nieznana cena ≠ za darmo.
- AI nie pisze faktów. Model językowy (np. w asystencie głosowym) może tylko zamieniać wypowiedź użytkownika na parametry i wybierać wyniki zwrócone przez nasze API. Ceny, godziny, adresy i dostępność zawsze renderujemy z naszych danych.
- Szacunki oznaczamy. Czasy dojścia i dojazdu liczone algorytmem pokazujemy jako „ok. X min”.
- Klucze tylko w .env (w .gitignore); w repo .env.example z nazwami kluczy bez wartości. Zero kluczy we frontendzie.
- Szanujemy źródła. Przed pobieraniem sprawdź robots.txt i regulamin. Jeśli zabraniają automatycznego pobierania — pomiń źródło i zapisz to w docs/sources.md. Maks. 1 zapytanie/s na host, własny User-Agent, cache.
- Czas zawsze w strefie Europe/Warsaw.

## 3. Stack i struktura

- Backend: Node.js 22+ (ESM, JavaScript z JSDoc), Express. Jeden serwis serwuje API i frontend; npm run dev uruchamia całość.
- Frontend: czysty HTML + CSS + JS (moduły ES), bez frameworka. Mapa: Leaflet + kafelki OpenStreetMap (z atrybucją). Jeśli integracja ElevenLabs będzie wymagać bundlera, dodaj minimalny build (esbuild) tylko dla tego modułu — nie przepisuj aplikacji na framework.
- Dane: pliki JSON w data/, bez bazy. Scraper zapisuje snapshot data/cache/activities.json; serwer ładuje go przy starcie (od razu ma co pokazać), odświeża w tle co ok. 3 h i na żądanie (npm run scrape). Gdy źródło padnie, zostaje ostatni dobry snapshot.
- Testy: node --test — parser zapytań, normalizacja, planer.

server/
  index.js              # Express, routing, pliki statyczne
  routes/               # activities, plan, parse, geocode, weather, sources, agent
  sources/              # jeden plik na źródło: pobranie + parsowanie → wspólny schemat
  core/                 # normalize, dedupe, geo, parseQuery, planner, weather
  scheduler.js          # odświeżanie danych w tle
data/
  venues.json           # miejsca: współrzędne, typ, indoor, dostępność (ze źródłem)
  districts.json        # dzielnice Gdańska + nazwy potoczne → współrzędne
  cache/                # snapshoty, cache geokodowania
public/
  index.html  css/  js/ (app, api, state, i18n, map, voice, ui/*)
docs/  sources.md  decisions.md  agent.md
test/


## 4. Faza 1 — dane (B1: min. 3 źródła we wspólnym formacie: co, kiedy, gdzie, ile kosztuje, kategoria, link)

1. Rekonesans. Z listy organizatora wybierz min. 3, najlepiej 4–5 źródeł najłatwiejszych i najpewniejszych do pobrania. Sprawdzaj w tej kolejności: API/JSON → eksport iCal (.ics, ?ical=1) → RSS → JSON-LD schema.org/Event w HTML → REST WordPressa (/wp-json/, np. /wp-json/tribe/events/v1/events) → sitemap → dopiero na końcu parsowanie HTML (cheerio). Możesz zrównoleglić rekonesans subagentami. Wyniki (URL, metoda, dostępne pola, robots/regulamin, decyzja) zapisz w docs/sources.md.

Lista organizatora (URL-e znajdź sam):

- Kluby i domy sąsiedzkie
- Kluby sportowe
- Trójmiasto.pl – Kultura
- Gdański Archipelag Kultury
- Najbliższe wydarzenia – Uniwersytet Gdański
- Wydarzenia – Politechnika Gdańska
- Otwarty IKM
- Nadbałtyckie Centrum Kultury
- gr3miasto.pl
- Wojewódzka Biblioteka Publiczna w Gdańsku
- Jestem z Gdańska – Wydarzenia

Linki z Discorda organizatora (jeśli są tu wklejone, użyj ich): [WKLEJ TU]

Zbieraj też miejsca stałe z godzinami otwarcia podanymi w źródle (biblioteki, kluby i domy sąsiedzkie, domy kultury). W zwykły dzień wypełnią plan, gdy pasujących wydarzeń jest mało.

2. Wspólny schemat (server/core/normalize.js, opisany JSDoc):

{
  id, kind,                 // 'event' | 'place'
  title, description,       // description: string | null
  category,                 // muzyka | teatr | film | wystawa | warsztaty | rekodzielo | sport_ruch |
                            // spotkania | rodzina_dzieci | wyklad_nauka | impreza | miasto_spacer | inne
  tags,                     // string[]
  start, end,               // event: ISO 8601 z offsetem; null gdy brak
  openingHours,             // place: [{ day: 0-6, open: 'HH:MM', close: 'HH:MM' }] | null
  venueId, venueName, address, district, lat, lon,          // każde może być null
  price: { free, min, max, currency: 'PLN', raw },          // free: true | false | null
  indoor,                   // true | false | null
  audience,                 // np. ['dzieci', 'seniorzy'] — tylko gdy podaje źródło
  access: { stepFree, elevator, accessibleToilet, inductionLoop, sourceUrl },  // true | false | null
  phone,                    // string | null
  source: { name, url, fetchedAt },   // url = strona konkretnego wydarzenia/miejsca
  alsoIn                    // [{ name, url }] po deduplikacji
}

3. Parsowanie: polskie daty i godziny („1 grudnia 2026, godz. 18:00”, „1.12, 18:00–20:00”); ceny: „wstęp wolny / bezpłatne / wstęp darmowy” → free: true; „20 zł”, „20–40 zł”, „25/35 zł” → min/max; reszta → null + raw. Kategorie przez mapę słów kluczowych; nieznane → inne.

4. Geokodowanie: najpierw data/venues.json, potem Nominatim (format=jsonv2, countrycodes=pl, 1 req/s, User-Agent, cache w data/cache/geocode.json).

5. indoor: tylko z jednoznacznej reguły (typ miejsca: biblioteka, muzeum, teatr, kino, dom kultury → true; „plener”, „park”, „spacer” w opisie źródła → false), inaczej null.

6. access: tylko z danych, które mają źródło (np. deklaracje dostępności instytucji albo tagi OSM wheelchair, toilets:wheelchair), zawsze z sourceUrl. Nigdy z domysłu.

7. Deduplikacja: znormalizowany tytuł + data + miejsce → jeden rekord, drugi link trafia do alsoIn.

8. Status źródeł: ostatnie pobranie, liczba rekordów, ostatni błąd — zapisywane i dostępne w API.

## 5. Faza 2 — API (B2, C1, C4)

- GET /api/sources — status źródeł i czas ostatniej aktualizacji.

- GET /api/activities?date&from&to&lat&lon&maxKm&budget&interests&indoorOnly&stepFree — przefiltrowane, posortowane propozycje; każda z distanceKm i walkMin.

- POST /api/parse { text, lang } → parametry. Parser regułowy, bez LLM. Rozpoznaje:

  - datę: dziś, jutro, w sobotę, weekend, w tym tygodniu;
  - okno czasu: „od 12 do 20”, „po 18”, „po południu”, „wieczorem”;
  - budżet: „50 zł”, „bez kasy”, „za darmo” → 0;
  - punkt startu: 35 dzielnic Gdańska + nazwy potoczne (Zaspa, Morena, Orunia, Przymorze, Wrzeszcz, Oliwa, Stare Miasto…);
  - zainteresowania → kategorie („poruszać się” → sport_ruch, „poznać ludzi” → spotkania + warsztaty, „z dziećmi” → rodzina_dzieci);
  - potrzeby: „o lasce”, „wolno chodzę” → tempo 3 km/h i krótkie dojścia; „wózek” → preferuj stepFree.

Zwraca też listę fragmentów, których nie zrozumiał.

- GET /api/geocode?q — dzielnice → (opcjonalnie) przystanki z GTFS ZTM Gdańsk → Nominatim.

- GET /api/weather?date — Open-Meteo bez klucza (hourly=precipitation_probability,precipitation,temperature_2m,weather_code, timezone=Europe/Warsaw), cache 30 min. Ryzyko deszczu = prawdopodobieństwo opadu ≥ 50% w którejś godzinie okna.

- GET /api/travel?from&to&speed — czas dojścia (szacunek) + link do trasy komunikacją (patrz planer).

- POST /api/plan — planer dnia jako czysta funkcja core/planner.js, w pełni otestowana:

  - wejście: data, punkt startu, okno czasu, budżet, zainteresowania, tempo marszu (domyślnie 4,5 km/h; wolne 3 km/h), maks. dojście, stepFree, indoorOnly;
  - dojście: haversine × 1,3 / tempo, zaokrąglone w górę do 5 min. Dojście > 25 min → odcinek „komunikacją” z czasem szacunkowym (wyraźnie oznaczonym) i linkiem https://www.google.com/maps/dir/?api=1&origin=LAT,LON&destination=LAT,LON&travelmode=transit;
  - wydarzenie: dotarcie min. 5 min przed startem, koniec przed końcem okna; miejsce stałe: otwarte przez cały pobyt (60–90 min);
  - przerwy: min. 15 min między punktami; po ok. 3 h przerwa na posiłek 45 min (bez polecania lokali, chyba że są w danych);
  - punkty nigdy się nie nakładają; suma znanych cen ≤ budżet; przy budżecie 0 tylko free: true; maks. 1 pozycja z nieznaną ceną, z ostrzeżeniem i osobnym licznikiem;
  - przy ryzyku deszczu: preferuj indoor: true i zwróć plan B (wariant tylko pod dachem);
  - wynik: { items: [{ type: 'activity' | 'travel' | 'break', start, end, ... }], totalKnownCost, unknownCostCount, warnings, weather, params, planB }.

- POST /api/plan/modify { params, command, itemId? } — zmiana planu prostym poleceniem (reguły PL / EN / UK): „coś bliżej” (maxKm × 0,6), „bez wieczoru” (koniec ≤ 18:00), „taniej”, „tylko pod dachem”, „dłużej / krócej”, „zamień” (zamiennik dla itemId: podobna godzina, kategoria i odległość — to też scenariusz „coś odpadło”). Zwraca nowy plan i opis zmian.

## 6. Faza 3 — frontend (B3, C3, UX)

Zasada nadrzędna: pierwsza propozycja w maks. 2–3 krokach, bez czytania instrukcji.

- Ekran startowy: duże pytanie „Masz wolny czas? Co dziś robimy?”, jedno pole tekstowe z przykładem w placeholderze, przycisk „Pokaż propozycje”, „Użyj mojej lokalizacji” i 4 skróty odpowiadające personom: „Blisko domu, po południu”, „Wieczór za 0 zł”, „Z dziećmi, gdy pada”, „Poznać ludzi w tym tygodniu”. Wybór dnia: dziś / jutro / weekend / data. Brak punktu startu → jedno kliknięcie: lista dzielnic albo lokalizacja.

- Zrozumiane pytanie jako edytowalne chipy: start · godziny · budżet · zainteresowania · potrzeby. Kliknięcie zmienia wartość i przelicza wyniki.

- Wyniki w dwóch zakładkach:

  - „Plan dnia”: oś czasu (punkt → dojście → przerwa…), suma kosztów, przyciski „Coś bliżej”, „Bez wieczoru”, „Taniej”, „Tylko pod dachem”, a przy każdym punkcie „Odpada? Zamień”;
  - „Propozycje”: lista kart.

Mapa obok (desktop: dwie kolumny, mapa przyklejona; mobile: przełącznik Lista/Mapa), punkty planu ponumerowane w kolejności.

- Karta propozycji: tytuł, kategoria, kiedy, gdzie (adres), cena albo „brak danych”, odległość + „ok. X min pieszo”, pod dachem: tak / nie / brak danych, dostępność (ikona i tekst: bez schodów, winda, dostępna toaleta, pętla indukcyjna — albo „brak danych”), telefon jako link tel:, jeśli jest w źródle, przycisk „Źródło ↗”.

- Pogoda: pasek z prognozą dla wybranego okna; przy ryzyku deszczu baner „Od 15:00 może padać — mamy plan B” z przełącznikiem planu.

- Tryb prosty (przełącznik w nagłówku, zapamiętany w localStorage): min. 20 px tekstu, wysoki kontrast, maks. 3 propozycje, duże przyciski-pytania („Blisko domu?”, „Za darmo?”, „Z ludźmi?”), domyślnie bez mapy. Plan do wydruku (CSS print, duża czcionka).

- Języki interfejsu: PL / UK / EN (słownik w i18n.js, przełącznik w nagłówku, atrybut lang na <html>). Treści wydarzeń zostają w języku źródła — nie tłumaczymy ich automatycznie.

- Dostępność: semantyczny HTML, etykiety pól, widoczny fokus, pełna obsługa klawiaturą, aria-live dla wyników, kontrast WCAG AA, prefers-reduced-motion, informacja nigdy przekazywana tylko kolorem lub ikoną.

- Stopka: źródła z czasem ostatniej aktualizacji (z /api/sources) + atrybucja OSM.

- Stany: ładowanie (szkielety kart), brak wyników (podpowiedź, co poluzować), niedostępne źródło (komunikat, reszta działa).

- Wygląd: dopracowany produkt, nie szablon. Mobile-first, dużo powietrza, zaokrąglone karty, wyraźna hierarchia. Paleta inspirowana Gdańskiem: gdańska czerwień (akcent), złoto (drugi akcent), granat (morze), ciepła biel tła — sprawdź kontrast AA. Font o wysokiej czytelności z polskimi znakami i cyrylicą (np. Atkinson Hyperlegible Next, jeśli ma cyrylicę; inaczej Noto Sans) z fallbackiem systemowym. Ikony: proste inline SVG z podpisami.

## 7. Faza 4 — asystent głosowy ElevenLabs (C2)

Zacznij dopiero, gdy fazy 1–3 działają. Wymagania C2: 3 pkt — agent rozmawia po polsku i wywołuje min. jedno nasze narzędzie (samo czytanie wyników na głos = 0 pkt); 6 pkt — dopytuje o brakujące informacje, zmienia plan w trakcie rozmowy, daje sobie przerwać, odpowiada bez długich pauz; 9 pkt — łączy głos z obrazem (np. pokazuje plan na mapie w trakcie rozmowy), a głos i sposób mówienia są dopasowane do rozmówcy.

Najpierw przeczytaj aktualną dokumentację (start: https://elevenlabs.io/docs/llms.txt): ElevenLabs Agents — client tools, webhook tools, JavaScript SDK (@elevenlabs/client), language detection, overrides, uwierzytelnianie (signed URL / token). Nie pisz z pamięci — API się zmienia.

- Narzędzia: logika zostaje w backendzie. W przeglądarce rejestrujemy client tools, które wołają nasze API, od razu aktualizują UI i zwracają wynik agentowi (z włączonym oczekiwaniem na odpowiedź). Dzięki temu demo działa lokalnie, bez publicznego URL. Projektuj je tak, by dało się je później wystawić jako webhook tools — np. dla kanału telefonicznego dla osób bez smartfona (opisz to w docs/agent.md, nie implementuj teraz).

Zestaw: search_activities, build_day_plan, modify_plan, get_travel, get_weather, show_on_map (podświetla i centruje punkty), switch_view (plan / lista / mapa).

- Prompt agenta: po polsku (ukraiński i angielski przez detekcję języka); dopytuje o brakujące informacje (skąd rusza, w jakich godzinach, budżet, co lubi, potrzeby); krótkie zdania; mówi wyłącznie o tym, co zwróciły narzędzia, a brak pola nazywa „brak danych”; przy poleceniu typu „coś bliżej” woła modify_plan i pokazuje wynik na mapie; dopasowuje styl — wolniej i prościej w trybie prostym, swobodniej przy młodszych, w języku rozmówcy.

- Konfiguracja jako kod: npm run agent:setup tworzy lub aktualizuje agenta i narzędzia przez API (albo CLI ElevenLabs) i wypisuje ELEVENLABS_AGENT_ID do wpisania w .env.

- Klucze: ELEVENLABS_API_KEY tylko na serwerze; GET /api/agent/token wydaje frontendowi token / signed URL. Bez kluczy przycisk mikrofonu jest ukryty, a aplikacja działa w pełni tekstowo.

- UI: pływający przycisk „Porozmawiaj”, panel z napisami na żywo (dla osób niedosłyszących), stan (słucham / mówię), przycisk „Zakończ”.

- Jeśli w .env nie ma kluczy: zaimplementuj kod, opisz kroki w docs/agent.md i zatrzymaj się na tym etapie.

## 8. Scenariusze akceptacyjne (na prawdziwych danych)

- Przykład z regulaminu: Zaspa, 12–20, do 50 zł, muzyka + ruch → plan z godzinami, dojściami, przerwą, sumą kosztów i planem B.
- Krystyna: Orunia, dziś po południu, wolne tempo, krótkie dojścia, towarzysko → blisko domu; tryb prosty czytelny.
- Kuba: Wrzeszcz, od 18, 0 zł → wyłącznie free: true.
- Nowakowie: Morena, sobota, deszcz, dzieci, wózek → pod dachem, rodzinne, stepFree preferowane, „brak danych” tam, gdzie nie wiemy.
- Olena: Przymorze, ten tydzień, poznać ludzi, interfejs po ukraińsku.
- „Coś bliżej” i „Bez wieczoru” zmieniają plan; „Odpada? Zamień” podsuwa zamiennik.
- Żadne punkty planu się nie nakładają, każdy ma link do źródła, nigdzie nie ma zmyślonych pól.

Sprawdzaj po każdej fazie (testy, curl). Jeśli masz narzędzie do przeglądarki (np. Playwright), zrób zrzuty ekranu desktop i mobile i popraw to, co wygląda źle.

## 9. Repo i dokumentacja

- README.md (wymagany przez organizatora): (a) jak uruchomić projekt krok po kroku, (b) krótki opis rozwiązania i dla kogo jest, (c) nasze własne funkcjonalności — jaki problem rozwiązują i dla kogo, (d) z jakich źródeł danych korzystamy (z linkami). Do tego: architektura, zmienne .env, znane ograniczenia.
- .env.example, .gitignore (.env, node_modules, ewentualne pliki build).
- CLAUDE.md: krótki kontekst projektu, twarde zasady z sekcji 2, struktura i komendy — żeby każda kolejna sesja Claude Code je znała. Utwórz go na samym początku i aktualizuj na końcu.
- Commit po każdej działającej fazie, z czytelnym opisem. Bez push — zrobimy to sami.

## 10. Kolejność pracy

- Krótki plan zadań + CLAUDE.md.
- Pionowy przekrój: 1 źródło → API → lista + mapa działają w przeglądarce → commit.
- Kolejne źródła (min. 3 łącznie) → commit.
- Parser, planer, pogoda, polecenia zmiany planu + testy → commit.
- Dopracowanie UI: tryb prosty, języki, dostępność, stany → commit.
- Faza 4 (głos) → commit.
- README, aktualizacja CLAUDE.md → commit.

Na koniec napisz: jak uruchomić, co działa, czego nie zrobiłeś i dlaczego, które źródła wybrałeś (i które odrzuciłeś), co proponujesz poprawić w następnej iteracji.
