# SPEC: „Gdańsk na dziś” v1

Źródło wymagań: [PROMPT_v1.md](PROMPT_v1.md) (dalej „PROMPT”). Ten plik go nie powtarza: ustala kontrakty między modułami i projekt UI. Przy sprzeczności wygrywa PROMPT, a twarde zasady z jego sekcji 2 obowiązują zawsze.

## 1. Zakres

- Cel: plan dnia i propozycje na prawdziwych danych, działające lokalnie po `npm install && npm run dev` (port z `PORT`, domyślnie 3000).
- Poza v1: konta użytkowników, baza danych, tłumaczenie treści wydarzeń, kanał telefoniczny, rezerwacje, droga powrotna do domu, dokładne rozkłady jazdy.
- Stack: Node 22+ (ESM, JS + JSDoc), Express 5, cheerio (tylko do HTML), `node --test`. Frontend bez frameworka i bez bundlera. Leaflet i font są serwowane z `node_modules` przez Express (bez CDN). esbuild tylko dla modułu głosu i tylko, jeśli jest konieczny.
- Przeglądarka łączy się tylko z naszym serwerem i kafelkami mapy Stadia Maps (dane OSM; oraz ElevenLabs po włączeniu głosu).

## 2. Moduły

| Plik | Odpowiedzialność |
|---|---|
| `server/index.js` | Express, pliki statyczne, montowanie tras, start schedulera; eksportuje `createApp()` bez nasłuchu (do testów) |
| `server/routes/*.js` | walidacja wejścia i odpowiedzi; bez logiki domenowej |
| `server/core/http.js` | JEDYNE wyjście do sieci: robots.txt, 1 req/s na host, cache, timeout, User-Agent |
| `server/core/normalize.js` | schemat (JSDoc), `normalizeActivity`, `parsePrice`, `parsePolishDateTime`, `categorize`, `inferIndoor` |
| `server/core/time.js` | operacje na czasie Europe/Warsaw, w tym zmiana czasu |
| `server/core/dedupe.js`, `geo.js`, `geocode.js` | deduplikacja; haversine, dojścia; miejsca → Nominatim z cache |
| `server/core/store.js` | snapshot w pamięci i na dysku (zapis atomowy), statusy źródeł |
| `server/core/filter.js` | filtrowanie i ranking, wspólne dla `/api/activities` i planera |
| `server/core/pipeline.js` | źródła → normalizacja → geokodowanie → deduplikacja → store |
| `server/core/parseQuery.js` | parser regułowy PL/EN/UK |
| `server/core/planner.js`, `modifyPlan.js` | czyste funkcje: bez sieci, plików i zegara (`now` jest argumentem) |
| `server/core/weather.js` | MET Norway Locationforecast 2.0 (`complete`), cache co najmniej 30 min i do nagłówka `Expires` |
| `server/core/nextDate.js` | najbliższy dzień z wydarzeniami po wyszukiwanym zakresie (czysta funkcja) |
| `server/sources/<id>.js` | jeden adapter na źródło, wykrywany automatycznie (bez wspólnego rejestru do edycji) |
| `server/scheduler.js` | odświeżanie co 3 h; równoległe uruchomienia są łączone w jedno |
| `scripts/scrape.js` | CLI: `npm run scrape -- [--source=id] [--dry-run]` |

### Adapter źródła

```js
export default {
  id: 'nazwa', name: 'Nazwa dla człowieka', homepage: 'https://…',
  /** @param {{ http: Http, now: Date }} ctx  @returns {Promise<RawActivity[]>} */
  async fetch(ctx) {},
  /** Czysta funkcja testowana na fixture. */
  parse(payload, ctx) {},
};
```

- `RawActivity` ma pola schematu z PROMPT §4.2; pominięte pole staje się `null`. Może też zawierać surowe `priceText`, `dateText` i `placeText`, które przetwarza `normalizeActivity`.
- Rekord bez `title` albo bez `source.url` prowadzącego do strony konkretnego wydarzenia lub miejsca jest odrzucany i liczony w statusie.
- Adapter korzysta tylko z `ctx.http`, nie geokoduje i nie zapisuje plików. `--dry-run` niczego nie zapisuje i nie geokoduje.
- Błąd jednego źródła nie przerywa pozostałych. Wynik pusty, gdy poprzednio były rekordy, jest traktowany jak błąd. W obu przypadkach zostają ostatnie dobre rekordy tego źródła.

### `core/http.js`

- Przed pierwszym zapytaniem do hosta pobiera i respektuje robots.txt (także `Crawl-delay`, jeśli dłuższy niż 1 s). Zakaz → `RobotsDisallowedError`. Odpowiedź 4xx dla robots.txt = brak ograniczeń; 5xx albo błąd sieci = nie pobieramy.
- Najwyżej 1 zapytanie na sekundę na host w całym procesie, też przy przekierowaniach. Timeout 15 s, maks. 2 ponowienia tylko dla 429/5xx i błędów sieci, z poszanowaniem `Retry-After`.
- User-Agent: `HackathonCityGuide/0.1`. Bez danych osobowych i kontaktowych.
- Nie obchodzimy logowania, CAPTCHA, blokad botów ani odmów 401/403.

## 3. Dane

Schemat jak w PROMPT §4.2, z dwoma polami dodatkowymi, dzięki którym nie trzeba wymyślać godzin:

- `dateStart`, `dateEnd`: `'YYYY-MM-DD' | null`, daty podane w źródle. Wydarzenie z datą bez godziny ma `start: null` i `dateStart` ustawione. Nigdy nie zapisujemy umownej godziny 00:00.
- Wydarzenie bez godziny rozpoczęcia pojawia się w „Propozycjach” („godzina: brak danych”), ale nigdy w planie. Wystawa wielodniowa może wejść do planu tylko wtedy, gdy źródło podaje godziny otwarcia.

Ustalenia:

- `openingHours.day`: 0 = niedziela … 6 = sobota (jak `Date#getDay`), czas lokalny.
- Cena: koszt w planie = `price.max ?? price.min` (ostrożnie, najwyższa znana). `free: true` tylko przy jednoznacznym tekście. „Wstęp wolny dla dzieci” albo „od 0 zł” nie oznacza darmowego wydarzenia.
- `id`: stabilny skrót z id źródła, URL-a źródła i daty/godziny terminu, żeby każde wystąpienie wydarzenia cyklicznego było osobnym rekordem.
- `access`: każde pole `true | false | null`; bez `sourceUrl` wszystkie pola są `null`.
- Każdy wpis w `venues.json` i `districts.json` ma `sourceUrl` (np. obiekt OSM). Współrzędne pochodzą z pobranych danych, a nie z pamięci modelu.
- Geokoder nie może zmyślać: przyjmujemy tylko wynik w granicach Gdańska (lub Trójmiasta, gdy źródło podaje Sopot lub Gdynię), który odpowiada szukanemu adresowi lub miejscu. W innym razie `null`.
- Snapshot i cache geokodowania są commitowane, żeby pierwsze uruchomienie miało co pokazać. Zakończone wydarzenia są ukrywane przy odczycie, a UI pokazuje czas pobrania danych.

## 4. Kontrakt API

JSON. Błąd: `{ "error": { "code", "message" } }` z odpowiednim statusem 4xx/5xx, bez stack trace. Limit treści żądania 32 KB.

```js
/** Params — wspólne dla parse, activities, plan, modify i UI */
{
  date: 'YYYY-MM-DD', dateTo: 'YYYY-MM-DD' | null,   // dateTo przy „weekend” / „w tym tygodniu”
  from: 'HH:MM', to: 'HH:MM',
  start: { label, lat, lon } | null,
  budget: number | null,                             // null = bez limitu, 0 = tylko free:true
  interests: Category[],
  speedKmh: 4.5 | 3, maxWalkMin: number | null, maxKm: number | null,
  stepFree: boolean, indoorOnly: boolean
}
```

| Endpoint | Odpowiedź |
|---|---|
| `GET /api/sources` | `{ lastUpdated, sources: [{ id, name, homepage, ok, lastSuccess, lastAttempt, count, rejected, lastError }] }` |
| `GET /api/activities?…` | `{ items: Activity[], total, params }`; każdy element ma też `distanceKm` i `walkMin` (`null`, gdy brak współrzędnych lub punktu startu). Poza parametrami z PROMPT przyjmuje `dateTo`, `speed` i `limit` (domyślnie 60) |
| `GET /api/activities/next?…` | te same parametry; `{ date: string \| null, items, total, searchedFrom, searchedTo, params }` — pierwszy dzień po `dateTo ?? date` (najwyżej 31 dni), w którym są **wydarzenia** pasujące do tych samych filtrów. `date: null`: w tym okresie nic nie ma |
| `POST /api/parse` `{text, lang}` | `{ params, understood: [{ field, text }], notUnderstood: string[], missing: string[] }` |
| `GET /api/districts` | `{ items: [{ id, name, aliases, lat, lon }] }` dla listy startu w UI |
| `GET /api/geocode?q` | `{ items: [{ label, lat, lon, kind }] }` |
| `GET /api/weather?date&from&to` | `{ date, hours: [{ time, temp, precipProb, precip, code }], rainRisk: boolean \| null, rainFrom: 'HH:MM' \| null, source }`; `precipProb` to prawdopodobieństwo z 6-godzinnego okna MET obejmującego godzinę, `code` to `symbol_code` MET; gdy pogoda jest niedostępna, `rainRisk: null` i komunikat |
| `GET /api/travel?from&to&speed` | `from`/`to` jako `lat,lon`; `{ mode: 'walk' \| 'transit', minutes, estimated: true, distanceKm, transitUrl }` |
| `POST /api/plan` | `{ items, totalKnownCost, unknownCostCount, warnings, weather, params, planB }` |
| `POST /api/plan/modify` `{params, command, itemId?, currentItemIds?, excludeIds?}` | to samo co plan + `{ changes, understood: boolean, excludeIds }` |
| `POST /api/plan/saved` `{...Params jednego dnia, ids}` | plan z wydarzeń zapisanych w kalendarzu (1–10 `ids`, bez `dateTo`): to samo co plan (`planB: null`) + `notPlaced: [{ id, reason: 'unknown' | 'noLocation' | 'unavailable' | 'conflict' }]`. Niczego nie dobiera ani nie usuwa filtrami wyszukiwania; punkty w kolejności czasu, przy kolizji zostaje wcześniejszy (`server/core/planner/saved.js`) |
| `GET /api/agent/config` | `{ enabled: boolean }` |
| `GET /api/agent/token` | poświadczenie sesji; 503 bez kluczy |

`warnings` i `changes` to tablice obiektów `{ code, data }`, a nie gotowe zdania. Tłumaczy je frontend.

Elementy planu:

```js
{ type: 'activity', id, start, end, endEstimated: boolean, activity: Activity, cost: number | null }
{ type: 'travel', start, end, mode: 'walk' | 'transit', minutes, estimated: true, distanceKm, from, to, transitUrl: string | null }
{ type: 'break', start, end, kind: 'meal' | 'buffer' }
```

`planB`: `null` albo `{ items, totalKnownCost, unknownCostCount, warnings }`.

### Zasady filtrowania i planowania

- `stepFree` to preferencja: `true` przed `null`, a `false` jest wykluczane. Brak danych nigdy nie oznacza dostępności. `indoorOnly` jest ścisłe: tylko `indoor === true`.
- Budżet > 0: odrzuć pozycje o koszcie wyższym niż budżet. Nieznane ceny są dozwolone z oznaczeniem i nie są liczone jako 0 (`unknownCostCount`, ostrzeżenie `UNKNOWN_PRICE`); ich liczba w planie nie jest ograniczona. Budżet 0: wyłącznie `free === true`, bez nieznanych.
- Plan z pytania ma najwyżej 6 punktów, w tym najwyżej 2 miejsca stałe różnych kategorii; czwarty i każdy kolejny punkt dostaje karę w ocenie, więc wchodzi tylko, gdy jest wyraźnie wartościowy.
- Zainteresowania zwiększają ranking, ale nie są filtrem w planie. Gdy pasujących pozycji jest mało, plan dopełniają inne pozycje lub miejsca stałe, z ostrzeżeniem.
- Gdy data to dziś, okno zaczyna się najwcześniej od `now`. Wydarzenia, które już się zaczęły, nie wchodzą do planu.
- Wydarzenie bez godziny zakończenia: do planowania przyjmujemy 90 min z `endEstimated: true`. W UI „do ok. HH:MM (szacunek)”. W danych `end` zostaje `null`.
- Pozycje bez współrzędnych nie wchodzą do planu. Bez punktu startu plan zaczyna się przy pierwszym punkcie, a API dodaje ostrzeżenie.
- Komunikacja (szacunek): `10 min + odległość × 1,3 / 18 km/h`, w górę do 5 min. Zawsze pokazujemy oznaczenie szacunku.
- `maxWalkMin` ogranicza pojedyncze dojście pieszo. Dłuższa trasa to odcinek komunikacją, a próg 25 min obowiązuje także wtedy, gdy `maxWalkMin` ma wyższą wartość. `maxKm` ogranicza odległość od punktu startu.
- Zakres dat: „Propozycje” obejmują cały zakres. Plan dotyczy jednego dnia, tego z najlepszym planem, a API zwraca go w `params.date` z ostrzeżeniem `DAY_CHOSEN`.
- Plan B jest potrzebny, gdy `rainRisk === true`. Gdy pogoda jest nieznana, plan B nie powstaje, a API zwraca ostrzeżenie.
- Planer działa deterministycznie: te same dane dają ten sam plan. Pusty plan jest poprawnym wynikiem i ma ostrzeżenie z podpowiedzią, co poluzować.
- „Zamień” wyklucza odrzuconą pozycję (`excludeIds`). Gdy nie ma zamiennika, API to mówi i nie wstawia przypadkowej pozycji.

## 5. Projekt UI

Tryb Operate: najważniejsze są szybkość, czytelność i zaufanie. Używamy w telefonie, często na zewnątrz i w świetle dziennym, dlatego motyw jest jasny domyślnie, a ciemny do wyboru (przełącznik w menu; bez wyboru decyduje ustawienie systemu).

### Motyw przewodni: plan jako linia tramwajowa

Plan dnia wygląda jak schemat linii tramwajowej: pionowa linia i ponumerowane przystanki (aktywności). Dojście pieszo to odcinek kropkowany, komunikacja to odcinek ciągły, a przerwa to mniejszy pusty przystanek. Te same numery i rodzaje linii są na mapie, więc łatwo powiązać listę z mapą. To jedyny wyrazisty element; reszta interfejsu jest spokojna. Rodzaj odcinka zawsze jest też opisany tekstem. Linie na mapie są proste i mają opis „schemat, nie dokładna trasa”.

Nie używamy herbu, logo ani identyfikacji wizualnej miasta: aplikacja nie może wyglądać na oficjalny serwis Gdańska.

### Tokeny (`public/css/tokens.css`)

| Token | Wartość | Użycie |
|---|---|---|
| `--bg` | `#F2F8FD` | tło strony (prawie biały błękit) |
| `--surface` | `#FFFFFF` | karty, pola |
| `--glow-aqua` / `--glow-blue` / `--glow-mint` | `#BFE9F5` / `#C8DCFF` / `#CDF3EA` | gradient w tle |
| `--bubble` | `#BCDFF2` | brzeg baniek w tle |
| `--surface-2` | `#E1EFF8` | paski, tło przełączników |
| `--ink` | `#0A1F3C` | tekst główny, granat |
| `--ink-2` | `#3A526E` | tekst pomocniczy |
| `--line` | `#C3DCEB` | dekoracyjne linie podziału |
| `--control-line` | `#557790` | obramowania pól i kontrolek (≥ 3:1) |
| `--red` / `--red-strong` | `#B3202C` / `#8E1520` | błędy, element wybrany na liście i mapie, linia planu / jej hover |
| `--gold` | `#E8B23A` | tło ostrzeżeń i zaznaczonego tekstu, z tekstem `--ink`; nigdy kolor tekstu |
| `--aqua` | `#9BE1F0` | tło wybranej opcji z tekstem `--ink`; nigdy kolor tekstu |
| `--sea` / `--sea-bright` / `--sea-strong` | `#0A58A8` / `#1470D6` / `#084482` | główna akcja, linki, odcinki komunikacją, fokus / górna część niebieskiego szkła / hover i kliknięcie |
| `--ok` | `#1F6B45` | stany pozytywne, zawsze z tekstem |

- Motyw ciemny: te same tokeny nadpisane w `:root[data-theme="dark"]` (tylko na ekranie; druk zostaje jasny). Kontrast sprawdza ten sam test, tymi samymi parami i progami. Złoto i aqua są ciemniejsze, bo tekst na nich jest jasny, a `--on-dark` to w tym motywie granat (tekst na jasnoniebieskich i czerwonych tłach). Kafelki OSM są tylko przygaszone filtrem `--map-tiles`; znaczniki i podpisy bez filtra.

  | Token (ciemny) | Wartość |
  |---|---|
  | --bg | #0B1729 |
  | --surface | #13243B |
  | --surface-2 | #1B3150 |
  | --glow-aqua / --glow-blue / --glow-mint | #0F3242 / #172C57 / #0F3533 |
  | --bubble | #1C4260 |
  | --ink | #EAF2FB |
  | --ink-2 | #A9BED6 |
  | --line | #2B4664 |
  | --control-line | #7F9DBB |
  | --red / --red-strong | #FFA5AC / #FFC7CB |
  | --gold | #8A5F12 |
  | --aqua | #1E6377 |
  | --sea / --sea-bright / --sea-strong | #7DB9FF / #A3CDFF / #B9DAFF |
  | --ok | #6EDBA6 |
  | --tile / --tile-hover / --tile-selected | #163E50 / #1D4C62 / #22607A |
  | --on-dark | #0B1729 |
- Kontrast par kolorów sprawdza test (`test/contrast.test.js`): tekst ≥ 4,5:1, kontrolki, fokus i grafika znacząca ≥ 3:1. Jeśli para nie przechodzi, zmień wartość tokenu, nie próg.
- Tło: miękki gradient i nieruchome bańki, zawsze pod treścią. Na szerokim ekranie bańki są po bokach formularza, na węższym bledsze i tylko z prawej, a w wynikach ich nie ma. Tekst na tle strony musi mieć wymagany kontrast także na kolorach `--glow-*` i `--bubble`. Ozdób nie ma w druku ani przy wymuszonych kolorach.
- Szkło: przyciski, menu i przełączniki są półprzezroczyste, z rozmyciem, jasną krawędzią i miękkim cieniem. Karty są prawie białe i bez rozmycia. Główny przycisk i wybrana pozycja menu to nieprzezroczyste niebieskie szkło. Test sprawdza tekst i fokus na szklanych przyciskach i w menu także nad czarnym i białym tłem. Przy `prefers-reduced-transparency`, `prefers-contrast: more` i bez `backdrop-filter` szkło jest białe i nieprzezroczyste.
- Układ: nie ma górnego paska. Od 1024 px (i 600 px wysokości) nazwa i menu są w pływającym panelu z lewej. Na węższym ekranie menu to pływający pasek na dole, a nazwa jest nad treścią. Przełącznik motywu („Tryb ciemny”, `aria-pressed`, słońce/księżyc) jest na telefonie po lewej stronie dolnego paska jako sama ikona, a na komputerze na dole bocznego panelu z tekstem. Wybór zapisuje się w `localStorage` (`sledz-gdansk.theme`), osobno od profilu, więc „Wyczyść dane” go nie usuwa; `theme-init.js` w `<head>` ustawia motyw przed narysowaniem strony. Język wybiera się w Ustawieniach. Bez zapisanego wyboru bierzemy język przeglądarki, jeśli go obsługujemy.
- Wysokość: zwykłe przyciski i pola 52 px, główne przyciski 64 px, przyciski języka 52 px.
- Odstępy: 4, 8, 12, 16, 24, 32, 48, 64 px. Promienie: pola 20 px, przyciski 32 px, karty, panele i pole pytania 28 px, chipy w pełni zaokrąglone. Miękkie cienie: mocniejszy dla warstw nad treścią, delikatny dla kart i pól.
- Font: rodzina jest jedna. Najpierw sprawdź w metadanych pakietu, czy Atkinson Hyperlegible Next ma cyrylicę. Jeśli nie, użyj Noto Sans (pakiet npm z podzbiorami latin, latin-ext, cyrillic i cyrillic-ext). Fallback `system-ui, sans-serif`. Skala w rem: 0,875 / 1 / 1,125 / 1,375 / 1,75 / 2,25 / 3,25 (tytuł startowy od 1024 px), a podpisy menu mają 0,8125 poniżej 430 px i 0,75 poniżej 380 px; tekst podstawowy 1,0625 rem, interlinia 1,55. Godziny i ceny: `tabular-nums`.
- Cele dotykowe min. 44 × 44 px (tryb prosty: 56 px). Fokus: 3 px `--sea` z odstępem 2 px; na ciemnym lub czerwonym tle dodatkowa biała obwódka.
- Zaznaczenie tekstu i `caret-color` z palety. Ruch 150–200 ms i tylko przy zmianie stanu; wyłączony przy `prefers-reduced-motion`.
- Ikony: własne inline SVG, siatka 24 px, kreska 2 px, zaokrąglone końce, zawsze z tekstem. Bez emoji.
- Zakazane: tekst nad nagłówkiem (eyebrow), kolorowe boczne krawędzie kart, gradientowy tekst, karty w kartach, kolor jako jedyny nośnik informacji.

### Ekrany

1. **Start** (jedna kolumna, maks. 720 px). Nagłówek: nazwa, przełącznik języka (PL / УКР / EN), „Tryb prosty”. Pod nim nagłówek „Co chcesz dziś zrobić?”, który jest też etykietą dużego pola tekstowego z krótkim przykładem (np. „np. koncert we Wrzeszczu po 18, do 30 zł”), wybór dnia (dziś / jutro / weekend / data), wybór startu: lista dzielnic albo „Użyj mojej lokalizacji”, a niżej niebieski przycisk „Pokaż propozycje”. Pod przyciskiem 4 skróty jako zwykłe przyciski z ikoną i tekstem, a nie siatka kart. Bez drobnych opisów pod polami: podpowiedzi, skrót Ctrl+Enter, wybrany dzień i informacja o prywatności lokalizacji są tylko dla czytnika ekranu (`aria-describedby`, `.visually-hidden`). Skrót od razu pokazuje wyniki. Jeśli nie ma punktu startu, najpierw pojawia się tylko pytanie „Skąd ruszasz?” z dzielnicami, lokalizacją i opcją „Pomiń”. Tekst wpisany w polu ma pierwszeństwo przed kontrolkami, a wynik widać w chipach.
   - Przy pierwszym uruchomieniu zamiast formularza wyszukiwania pokaż konfigurację profilu. Wiek użytkownik wpisuje lokalnie; zapisujemy wyłącznie kategorię: dzieci 0–12, młodzież 13–17, dorośli 18–59, seniorzy 60+. Liczba wieku nie trafia do profilu ani do agenta.
   - Tylko osoby pełnoletnie mogą uruchomić rozmowę ElevenLabs. Wiek trzeba zweryfikować przed połączeniem i nie wysyłać go do usługi. Młodsi kończą konfigurację ręcznie. Asystent zbiera imię/formę zwracania się i zainteresowania; kafelki można poprawiać podczas rozmowy. Po niej użytkownik wybiera dodatkowe zainteresowania lub dopisuje własne. Dzielnica, tryb uproszczony i język są kolejnym krokiem.
   - Zachowaj istniejące preferencje profilu podczas aktualizacji. Po zapisaniu i przy każdym kolejnym otwarciu „Mapy” od razu pokazujemy propozycje z profilu, bez ekranu powitalnego; formularz otwiera „Zmień pytanie” na wynikach. Kryteria wpisane ręcznie mają pierwszeństwo przed profilem.
2. **Mapa (wyniki).** Zakładka w menu nazywa się „Mapa” (wcześniej „Główna”; w kodzie sekcja nadal ma id `home`, a widok `results`). Mapa zajmuje całą stronę: na komputerze leży także pod bocznym menu i logo, które pływają nad nią (zwinięte menu nie dodaje paska u góry; pasek wyszukiwania stoi wtedy obok logo), na telefonie między nagłówkiem a dolnym paskiem. Strona się nie przewija, a stopki nie ma (podpisy OSM, Stadia Maps i OpenMapTiles są w rogu mapy). Kafelki: Stadia Maps „OSM Bright” (jasny motyw, w stylu Google Maps) i „Alidade Smooth Dark” (ciemny); na localhost bez klucza, po wdrożeniu trzeba dodać domenę w darmowym koncie Stadia. Mapy Google nie używamy, bo wymaga klucza API w przeglądarce. Aplikacja startuje na AI, a „Mapa” w menu zawsze prowadzi na mapę z ostatnim wyszukiwaniem (także z ekranu pytania); bez wyszukiwania albo gdy jego dzień minął, od razu pokazuje punkty na dziś: z profilem według profilu, bez profilu bez jego filtrów i bez startu (środek w Śródmieściu); krok „Skąd ruszasz?” jest wtedy pomijany. Nad mapą pływa pasek „Czego szukasz?” (otwiera pytanie) i chipy: dzień, godziny, start, odległość, budżet, „Szukaj bez profilu” (gdy profil zmienił wyniki), liczba propozycji (otwiera listę) i „N bez miejsca na mapie” (otwiera listę). Lista jest dodatkiem w wysuwanym panelu, domyślnie zamkniętym (`state.resultsView === 'list'` = otwarty): na komputerze z lewej (ok. 400 px) po kliknięciu zakładki ze strzałką przy lewej krawędzi mapy („Pokaż listę” / „Zwiń panel boczny”), na telefonie z dołu po stuknięciu „Lista (N)”, zamykany strzałką w dół albo przeciągnięciem. W panelu są te same wyniki co na mapie: najpierw z punktem (w kolejności wyników), na końcu bez miejsca na mapie, z dopiskiem. Bez wyników albo przy błędzie panel otwiera się sam. Kliknięcie znacznika otwiera kafelek (`ui/mapTile.js`) zamiast okienka Leaflet. Kafelek ma zawsze ten sam rozmiar (22,5 × 14rem; na telefonie na całą szerokość nad uchwytem listy) i tylko najważniejsze: ikonę kategorii, krótką nazwę (najwyżej 2 linie), kiedy, gdzie (sama nazwa miejsca, bez niej adres) i cenę z dojazdem („ok. X min pieszo”, tylko ze startem), każde w jednej linii z wielokropkiem; puste fakty jako „brak danych”. Zdjęć nie ma (w danych ich nie ma, a zdjęcia ze źródeł to cudze utwory). Działania: „Dodaj do kalendarza” (komunikat po zapisie mówi czytnik, a przycisk zmienia napis) i „Szczegóły”, które otwiera listę i rozwija wiersz tej pozycji (opis, adres, źródło, dostępność). Kilka pozycji w jednym miejscu: strzałki „‹ 1 z 3 ›” przy „gdzie”, bez dodatkowej linii. Fokus po otwarciu idzie na nagłówek kafelka; Esc i „×” zamykają go i oddają fokus znacznikowi, kliknięcie w pustą mapę też go zamyka. Rozwinięcie wiersza na komputerze otwiera kafelek punktu; na telefonie robi to „Pokaż na mapie” (zamyka dolny panel). Przybliżanie jest w prawym dolnym rogu, a „Zapytaj Śledzia” w lewym dolnym (na telefonie obok uchwytu listy; chowa się, gdy zasłoniłby go kafelek). Plan dnia przeniesiono do Kalendarza (`docs/HANDOFF.md`), więc na mapie nie ma przełącznika planu ani linii planu. Kalendarz to jeden widok bez przełącznika: jeden tydzień od poniedziałku do niedzieli ze strzałkami „Poprzedni / Następny tydzień”, w którego polach dni małymi literami stoją krótkie tytuły zapisanych wydarzeń (najwyżej 5, dalej „+N”; poniżej 36rem tylko granatowy licznik); pod nią plan dnia z dojazdami dla wybranego dnia, z przyciskiem „Usuń” przy każdym wydarzeniu (osobnej listy wydarzeń nie ma, zostaje tylko dla dni minionych), ułożony z zapisanych na ten dzień wydarzeń (`/api/plan/saved`; start, tempo i „bez schodów” z profilu, bez dzielnicy w profilu ze startu wyszukiwania). Wydarzenia, które się nie zmieściły, są wypisane z powodem. Dni minione i bez wydarzeń nie mają planu.
   - Chip to przycisk „etykieta: wartość”. Otwiera edytor w miejscu (popover lub panel pod chipem, nie modal). Enter zatwierdza, Esc zamyka i fokus wraca na chip. Niezrozumiane fragmenty: „Nie zrozumieliśmy: …”.
   - Nad osią planu: suma, np. „Razem: 40 zł + 1 pozycja bez podanej ceny”, przyciski zmian i „Drukuj plan”. Po zmianie pojawia się krótki opis, co się zmieniło (`aria-live="polite"`) i przycisk „Cofnij”.
   - Przystanek: godzina, tytuł, miejsce, cena, „Źródło ↗” i „Odpada? Zamień”. Szczegóły (opis, dostępność, telefon) w rozwijanym `<details>`.
   - Propozycja to wiersz jak w Profilu (`<details>`, klasy `choice-line`): zwinięty pokazuje ikonę kategorii, krótką nazwę (pierwszy człon prawdziwego tytułu do „ | ” albo „ – ”), jedną linię „kiedy • gdzie • cena” (za długa z wielokropkiem) i strzałkę. Rozwinięty pokazuje pełny tytuł i wszystkie pola z PROMPT §6 w `<dl>` (kiedy, gdzie, cena, odległość, cena w źródle, pod dachem, dostępność, dla kogo, telefon), link „Źródło ↗” oraz „Pokaż na mapie” i „Dodaj do kalendarza”. Długiego opisu wydarzenia nie pokazujemy, bo jest na stronie źródła. Na telefonie rozwinięcie wiersza tylko zaznacza znacznik, żeby nie przewijać strony; mapę rozwija „Pokaż na mapie”. „Brak danych” w `--ink-2`, bez kursywy i bez ukrywania.
   - Mapa: instrukcja obsługi klawiaturą tylko dla czytnika (`aria-describedby`). Podpis OpenStreetMap jest wymagany, więc zostaje jako mała ikonka „i” w rogu, która go rozwija; pełny podpis jest w stopce. Okienko znacznika ma „Pokaż na liście” i „Dodaj do kalendarza”.
   - „Zapytaj Śledzia” na mapie otwiera rozmowę w panelu, w miejscu listy (mapa zostaje obok, na telefonie nad dolnym panelem). Rozmowa zaczyna się dopiero po „Porozmawiaj” albo wysłaniu tekstu. Miejsca w panelu i na mapie pochodzą wyłącznie z wyników narzędzi asystenta (id rekordów z API), nie z jego wypowiedzi. Przy propozycji jest „Podoba Ci się? Tak / Nie”, a po „Tak” przycisk „Dodaj do kalendarza”; nic nie zapisuje się bez kliknięcia. „Zakończ” i wyjście z Głównej kończą rozmowę.
   - Lista i mapa są połączone: wybór przystanku centruje marker, a wybór markera przewija do wiersza, rozwija go i przenosi na niego fokus. Markery działają z klawiatury. Mapa nie jest jedynym źródłem informacji.
3. **Tryb prosty.** Cały interfejs powiększony o 25% (rozmiar bazowy na <html>, `--simple-root-size`), bez pozycji „Profil” w menu (zostają AI, Mapa, Terminy i Opcje). W wywiadzie z Inspektorem Śledziem osoba od 60 lat dostaje po wieku pytanie, czy włączyć ten tryb. Tekst min. 20 px, tekst czarny na białym, jedna kolumna bez mapy („Pokaż mapę” na żądanie), maks. 3 propozycje, przyciski „Blisko domu?”, „Za darmo?”, „Z ludźmi?” (przełączniki z `aria-pressed`), pełne etykiety, numer telefonu jako duży przycisk.
4. **Druk.** Tylko plan: tytuł z datą, godziny, miejsca, adresy, dojścia, koszty, telefony i adresy URL źródeł. Min. 16 pt, czarny na białym, pozycje się nie dzielą między strony.
5. **Stany.** Ładowanie: szkielety o wymiarach treści. Brak wyników: konkretne przyciski, np. „Zwiększ odległość” albo „Usuń limit 20 zł”, tylko te, które mogą coś zmienić. Błąd API: komunikat i „Spróbuj ponownie” z zachowaniem wpisanych danych. Źródło niedostępne: informacja z nazwą źródła i datą ostatnich danych. Mapa się nie ładuje: komunikat, a lista działa.
6. **Stopka.** Źródła z linkami i czasem aktualizacji, atrybucja OSM i „Data from MET Norway”, informacja „Projekt z hackathonu, to nie jest oficjalny serwis Miasta Gdańska”.

Teksty w trzech językach są w `i18n.js`, a test sprawdza, czy wszystkie języki mają te same klucze. Liczby i daty formatuje `Intl` (z `timeZone: 'Europe/Warsaw'`), liczbę mnogą `Intl.PluralRules`. Treści wydarzeń mają `lang="pl"`, chyba że źródło podaje inny język. Dane ze źródeł wstawiamy przez `textContent`, a link tworzymy tylko z adresu `http(s)`.

Stan zapytania jest w `sessionStorage`, a nie w adresie strony, żeby lokalizacja nie trafiła do URL-a ani historii. O geolokalizację prosimy tylko po kliknięciu.

## 6. Głos (faza 4)

Według PROMPT §7 i aktualnej dokumentacji ElevenLabs. Narzędzia klienta wywołują te same funkcje z `public/js` co przyciski, więc ekran i rozmowa mają ten sam stan. Wymagania dla frontendu: `app.js` udostępnia wewnętrzny moduł `actions.js` z funkcjami `search`, `buildPlan`, `modifyPlan`, `travel`, `weather`, `showOnMap` i `switchView`, które zmieniają UI i zwracają dane.

## 7. Definicja ukończenia

- `npm test` przechodzi, a `npm run dev` uruchamia aplikację, która działa na zapisanym snapshocie także bez dostępu do źródeł.
- Co najmniej 3 źródła z prawdziwymi rekordami. Losowe rekordy z każdego źródła zgadzają się z ich stronami.
- Scenariusze z PROMPT §8 są sprawdzone na prawdziwych danych. Wyniki, także negatywne (np. brak darmowych wydarzeń danego dnia), są opisane uczciwie.
- Zrzuty ekranu (390 px i 1440 px, tryb prosty, druk, język ukraiński) są sprawdzone przez orkiestratora.
