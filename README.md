# Hulajboom – Śledź Gdańsk

Codzienny pomocnik mieszkańca Gdańska, który odpowiada na pytanie: **„Mam trochę wolnego czasu. Co ciekawego mogę dziś zrobić w Gdańsku?”** Aplikacja pokazuje prawdziwe wydarzenia z instytucji kultury i układa z nich plan dnia z godzinami, dojściami, kosztami i planem B na deszcz.

Jest dla każdego mieszkańca, a szczególnie dla osób 60+, osób o niższych kompetencjach cyfrowych, rodzin z dziećmi, osób z niepełnosprawnościami i osób, które lepiej mówią po ukraińsku lub angielsku niż po polsku. Interfejs działa po polsku, ukraińsku i angielsku.

## Uruchomienie krok po kroku

Wymagany jest Node.js 22 lub nowszy.

Najpierw pobierz repozytorium:

```bash
git clone https://github.com/Hulajboom/Hulajboom-Sledz-Gdansk.git
cd Hulajboom-Sledz-Gdansk
```

macOS / Linux:

```bash
npm ci
cp -n .env.example .env
npm run dev
```

Windows (PowerShell):

```powershell
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm run dev
```

Po starcie otwórz adres wypisany przez serwer (domyślnie `http://localhost:3000`). Serwer od razu ma dane z zapisanego snapshotu `data/cache/activities.json` i odświeża je w tle. Zatrzymanie: **Ctrl+C**.

**Klucze ElevenLabs** (asystent głosowy) przekazujemy jury osobno, na Discordzie na kanale drużyny. Wpisz je do pliku `.env` jako `ELEVENLABS_API_KEY` i `ELEVENLABS_AGENT_ID`, a potem uruchom serwer ponownie. Bez kluczy aplikacja działa w pełni tekstowo, a przycisk rozmowy głosowej jest ukryty.

## Co robi aplikacja

- **Inspektor Śledź (start):** rozmowa głosowa lub tekstowa z asystentem, który pyta o czas, miejsce, budżet i zainteresowania. Asystent tylko zamienia wypowiedź na parametry i wybiera wyniki z naszego API — nie wymyśla wydarzeń, cen ani godzin.
- **Mapa i propozycje:** wyszukiwanie jednym zdaniem („Mieszkam na Zaspie, mam wolne od 12 do 20, do 50 zł…”), zrozumiane parametry jako chipy, lista propozycji i mapa z punktami. Karta pokazuje kiedy, gdzie, cenę albo „brak danych”, odległość i „ok. X min” dojścia, dostępność i link do źródła.
- **Plan dnia:** zakładka „Plan dnia” na Mapie układa plan z tego samego wyszukiwania: oś czasu z dojściami (powyżej 25 min — komunikacją, z linkiem do trasy), przerwą na posiłek, sumą kosztów i planem B pod dachem przy ryzyku deszczu. Przyciski „Coś bliżej”, „Bez wieczoru”, „Taniej”, „Tylko pod dachem”, „Odpada? Zamień”, „Cofnij” i wydruk. Na mapie przystanki są ponumerowane, a dojścia narysowane schematycznie.
- **Kalendarz:** zapisane wydarzenia w widoku tygodnia, plan dnia z zapisanych wydarzeń (posiłek nigdy nie wypycha wybranego wydarzenia) i eksport do `.ics`.
- **Profil:** wiek (zapisujemy tylko kategorię), zainteresowania, dzielnica, budżet, potrzeby (wózek, laska — wolniejsze dojście, pętla indukcyjna, tylko pod dachem), tryb uproszczony i język. Profil uzupełnia tylko to, czego nie ma w pytaniu. Znajomi i ich propozycje są tylko w tej przeglądarce.
- **Tryb prosty:** przełącznik w menu — tekst 20 px, mocniejszy kontrast, najwyżej 3 propozycje naraz i lista zamiast samej mapy.
- **Dostępność:** semantyczny HTML, pełna obsługa klawiaturą, widoczny fokus, kontrast WCAG AA (sprawdzany testem dla jasnego i ciemnego motywu), `prefers-reduced-motion`, informacja nigdy tylko kolorem.
- **Ustawienia:** język, usunięcie profilu i kalendarza oraz wszystkie źródła danych z czasem ostatniej aktualizacji.

### Nasze własne funkcjonalności — jaki problem rozwiązują i dla kogo

| Funkcja | Problem | Dla kogo |
|---|---|---|
| Plan dnia z planem B na deszcz | Lista wydarzeń nie mówi, jak spędzić cały wolny czas ani co zrobić, gdy pada | Każdy mieszkaniec, rodziny |
| Inspektor Śledź (głos i tekst) | Formularze i filtry są trudne dla osób o niższych kompetencjach cyfrowych | Seniorzy, osoby słabowidzące |
| Tryb prosty i druk planu | Mały tekst i nadmiar informacji męczą; nie każdy chce telefon w ręku | Seniorzy (np. persona Krystyna) |
| Potrzeby w profilu (wózek, laska, pętla) | Brak informacji, czy da się dotrzeć i skorzystać z wydarzenia | Osoby z niepełnosprawnościami, rodziny z wózkiem |
| Trzy języki interfejsu | Bariera językowa przy szukaniu wydarzeń | Nowi mieszkańcy (np. persona Olena) |
| Kalendarz i plan z zapisanych wydarzeń | Wybrane wydarzenia trzeba samodzielnie poskładać w dzień | Każdy, kto planuje z wyprzedzeniem |

## Źródła danych

Każde wydarzenie pochodzi ze źródła i ma link do swojej strony. Braków nie uzupełniamy: nieznana cena, godzina czy dostępność to „brak danych”, a nie „za darmo” czy „tak”.

- [Gdański Archipelag Kultury](https://gak.gda.pl/) — wydarzenia.
- [Instytut Kultury Miejskiej (Otwarty IKM)](https://ikm.gda.pl/) — wydarzenia.
- [Nadbałtyckie Centrum Kultury](https://nck.org.pl/) — wydarzenia.
- [Polska Filharmonia Bałtycka](https://filharmonia.gda.pl/) — koncerty i warsztaty (RSS repertuaru i strony wydarzeń).
- [Opera Bałtycka](https://operabaltycka.pl/) — spektakle i koncerty (repertuar i strony spektakli).
- [Gdański Teatr Szekspirowski](https://teatrszekspirowski.pl/) — spektakle, koncerty i warsztaty (kalendarium).
- [Europejskie Centrum Solidarności](https://ecs.gda.pl/) — spotkania, pokazy filmów, warsztaty i koncerty (kalendarz wydarzeń).
- [Teatr Wybrzeże](https://teatrwybrzeze.pl/) — spektakle i wydarzenia na scenach w Gdańsku (repertuar; Scena Kameralna w Sopocie pominięta).
- [Wojewódzka i Miejska Biblioteka Publiczna w Gdańsku](https://wbpg.org.pl/) — adapter jest w repozytorium, ale **wyłączony** (`enabled: false`): czeka na zgodę biblioteki (Issue #4), a serwis odpowiadał błędami 5xx.
- Uniwersytet Gdański i Politechnika Gdańska — warunki sprawdzone 2.12.2026, adapterów jeszcze nie ma. Jestem z Gdańska — czeka na zgodę. Trójmiasto.pl, gr3miasto.pl i rejestry z BIP — nie używamy (warunki albo brak danych).
- Mapa: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), kafelki [Stadia Maps](https://stadiamaps.com/) i [OpenMapTiles](https://openmaptiles.org/).
- Pogoda: [MET Norway](https://api.met.no/doc/License) (Data from MET Norway).
- Współrzędne dzielnic i miejsc: [Państwowy Rejestr Granic (GUGiK)](https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/).

Metody pobierania, `robots.txt`, licencje i odrzucone źródła opisuje [docs/sources.md](docs/sources.md).

## Architektura

Node.js 22+, Express i moduły ES. Jeden serwis serwuje API i frontend (czysty HTML, CSS i JS, bez frameworka i bundlera; mapa Leaflet). Adaptery w `server/sources/` normalizują dane do wspólnego schematu i zapisują snapshot w `data/cache/activities.json`. Serwer łączy się z siecią przez `server/core/http.js` (robots.txt, 1 zapytanie/s na host, cache). Planer dnia (`server/core/planner.js`) to czysta, przetestowana funkcja. Opis plików: [filemap.md](filemap.md), kontrakty API: [docs/SPEC.md](docs/SPEC.md).

- `npm run dev` — serwer deweloperski, `npm start` — zwykły serwer.
- `npm test` — testy (`node --test`), `npm run lint` — ESLint.
- `npm run scrape -- --source=ikm --dry-run` — podgląd pobierania bez zapisu.
- `npm run agent:setup` — utworzenie lub aktualizacja agenta ElevenLabs (opis w [docs/agent.md](docs/agent.md)).

## Zmienne środowiskowe

| Zmienna | Znaczenie |
|---|---|
| `PORT` | Port serwera; domyślnie `3000`. |
| `AUTO_REFRESH` | `off` wyłącza pobieranie danych w tle (domyślnie w `.env.example`; puste albo `on` = pobieranie co 3 h). |
| `ELEVENLABS_API_KEY` | Opcjonalny klucz, tylko po stronie serwera. |
| `ELEVENLABS_AGENT_ID` | Opcjonalny identyfikator agenta ElevenLabs. |

Sekretów nie dodawaj do repozytorium, Issues ani zrzutów ekranu. `.env.example` zawiera wyłącznie nazwy zmiennych. Konfigurację agenta wgrywa do ElevenLabs dopiero `npm run agent:setup`.

## Znane ograniczenia

- Działa osiem źródeł wydarzeń (GAK, IKM, NCK, Filharmonia, Opera, Teatr Szekspirowski, ECS, Teatr Wybrzeże); biblioteka (WBPG) jest wyłączona do czasu zgody.
- Nie ma jeszcze miejsc stałych z godzinami otwarcia (np. bibliotek i domów kultury), więc plan składa się tylko z wydarzeń.
- Część wydarzeń nie ma współrzędnych w źródle — nie liczymy dla nich odległości i nie planujemy dojścia.
- Profil, znajomi i kalendarz są tylko w `localStorage` tej przeglądarki; nie ma kont ani synchronizacji. Plik `.ics` nie aktualizuje się po zmianie danych źródłowych.
- Czasy dojścia i dojazdu to szacunki („ok. X min”), a linie na mapie to schemat, nie dokładna trasa.
