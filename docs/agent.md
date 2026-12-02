# Asystent głosowy

> **Status 1.12.2026 — decyzja zespołu zatwierdzona:** zespół potwierdził Mikołajowi, że sprawdził warunki i akceptuje użycie integracji ElevenLabs w projekcie, w tym opisane niżej serwerowe wywołania API. Jest to decyzja zespołu projektowego, nie pisemne potwierdzenie od ElevenLabs. Klucz trzymaj wyłącznie w lokalnym, ignorowanym przez Git pliku `.env`; nie umieszczaj go w Issues, repozytorium ani zrzutach ekranu. Nie udostępniaj klucza w czacie ani między osobami — każdy testujący używa danych, do których ma uprawnienie.

## Konfiguracja

1. W panelu [API Keys ElevenLabs](https://elevenlabs.io/app/api/api-keys) utwórz klucz z zakresem **Agents** i ustaw dla niego limit kredytów. Użyj najmniejszego zakresu i limitu wystarczających do testów.
2. Wpisz klucz wyłącznie do lokalnego pliku `.env` jako `ELEVENLABS_API_KEY=…`. Nie wklejaj go do GitHuba, zgłoszeń ani czatu.
3. Uruchom `npm run agent:setup -- --dry-run`, aby zobaczyć konfigurację bez połączenia z API.
4. Uruchom `npm run agent:setup`. Skrypt utworzy agenta i jego narzędzia. Skopiuj wypisane ID do `.env` jako `ELEVENLABS_AGENT_ID=…`.
5. Kolejne uruchomienia z `ELEVENLABS_AGENT_ID` aktualizują tego agenta. Bez ID skrypt tworzy nowego agenta. Narzędzia o tej samej nazwie w workspace są ponownie używane tylko wtedy, gdy ich konfiguracja jest zgodna; skrypt nie zmienia narzędzi współdzielonych innych osób.

Po decyzji zespołu każda osoba, która ma uprawnienie do testów, wpisuje swoje zatwierdzone dane do własnego `.env`. Nie kopiuj klucza innej osoby; używaj własnego klucza albo konta/konfiguracji, do których masz uprawnienie. Nigdy nie dodawaj klucza do repozytorium, Issues ani zrzutów ekranu.

## Dostęp i połączenie z ElevenLabs

Agent ma włączone uwierzytelnianie podpisanym tokenem (`platform_settings.auth.enable_auth`). Aplikacja pobiera token przez `GET /api/agent/token`; klucz API pozostaje na serwerze. Klient API w skrypcie korzysta wyłącznie z `server/core/elevenlabs.js` i hosta `api.elevenlabs.io`.

**Wyjątek od robots.txt — decyzja zespołu, wariant A:** `api.elevenlabs.io/robots.txt` zawiera `Disallow: /`, ale to płatne API używane naszym kluczem zgodnie z dokumentacją ElevenLabs. Żądania tego API wykonujemy wyłącznie przez `createElevenLabsClient().request()`. Pozostałe źródła danych nadal używają `server/core/http.js` i respektują robots.txt. Nie łącz się z innymi hostami ElevenLabs ani nie omijaj klienta API.

## Język, rola i zasady odpowiedzi

Językiem głównym agenta jest polski. Wspierane dodatkowe języki to ukraiński i angielski; systemowe narzędzie `language_detection` przełącza język rozmowy. Pierwsze zdanie agenta brzmi: „Jak się do ciebie zwracać?”.

### Zasady stylu i faktów
- **Zwięzłość i mowa naturalna:** maksymalnie 2–3 krótkie zdania w trybie głosowym, jedno pytanie naraz.
- **Zakaz surowego Markdowna:** brak gwiazdek (`**`), wypunktowań myślnikami, nagłówków (`#`) i surowych linków URL w wypowiedziach syntezowanych głosowo.
- **Wyłącznie fakty z narzędzi i bazy wiedzy:** agent nie wymyśla cen, godzin, adresów, dostępności ani tras. Brak wartości nazywa „brak danych”.
- **Parametry ElevenLabs (`scripts/agent/config.js`):** `temperature: 0.25`, `max_tokens: -1` (brak ucinania wypowiedzi w połowie zdania), `turn_timeout: -1` (brak ponaglania przy ciszy), `turn_eagerness: "eager"` i `speculative_turn: true` (szybka reakcja bez długich pauz), `disable_first_message_interruptions: false` (łatwe przerywanie / barge-in od pierwszej chwili), `max_duration_seconds: 180`.
- **Automatyczne wysyłanie dyktowania po 1 s ciszy:** `createDictation` w `public/js/voice.js` stosuje próg ciszy `DICTATION_SILENCE_MS = 1000` (resetowany każdym kolejnym słowem i aktywną mową, aby nie ucinać krótkich wdechów).
- **Pogoda przed propozycją i priorytet pod dachem:** `search_activities` (oraz lokalny fallback w `aiPage.js`) sprawdza prognozę pogody (`MET Norway`); gdy `rainRisk === true`, informuje użytkownika o deszczu i proponuje wyłącznie miejsca pod dachem (`indoor: true`).
- **Ton dopasowany do wieku i uporządkowane listy:** kontekst sesji przekazuje wskazówkę `user_tone` (`young` ≤ 30 lat — swobodny, luźny ton; `senior` 60+ — pełen szacunku, spokojny, wyważony ton i pełne brzmienie), a czat renderuje numerowane propozycje jako czytelną listę wypunktowaną (`<ul class="transcript__list">`) bez surowego Markdowna w mowie.

### Twarda zasada przełączania widoków, mapy i pauzy (Client Tools)
- Agent ma **bezwzględny zakaz** automatycznego wywoływania narzędzia zmieniającego sekcję/ekran aplikacji (`show_on_map`, `switch_view`) bez wcześniejszej wyraźnej zgody użytkownika.
- Gdy użytkownik pyta o dojazd lub wybiera konkretne miejsce, agent najpierw przedstawia propozycję i pyta wprost: *„Czy przełączyć Cię teraz na mapę, żebym mógł pokazać Ci dokładną trasę dojazdu?”*.
- Dopiero po wyraźnym potwierdzeniu użytkownika („tak”, „przełącz”, „pokaż”) agent wywołuje `show_on_map(id)` lub `switch_view(view)`. Dodatkowo ekran AI (`public/js/ui/pages/aiPage.js` w trybie `confirmView`) nie zmienia sekcji w tle bez kliknięcia — zwraca `needs_confirmation` i pokazuje przycisk potwierdzenia pod czatem.
- **Automatyczna pauza na widoku mapy:** po przejściu z ekranu AI na mapę (lub inny widok) `aiPage.js` automatycznie wywołuje `assistant.setPaused(true)` (wycisza mikrofon i audio agenta oraz wysyła `user_browsing_map`), dzięki czemu agent nie przerywa przeglądania pytaniami o ciszę. Po powrocie na ekran AI `assistant.setPaused(false)` wznawia sesję i wysyła `user_returned_to_chat`.

### Przepływ nowego użytkownika (wywiad → „Co chcesz dzisiaj robić?” → propozycje)
- Przy świeżym wejściu nowego użytkownika (w środowisku lokalnym `localhost` / `127.0.0.1` stan resetuje się przy każdym odświeżeniu, chyba że podano `?keepProfile=1`) aplikacja pokazuje modal **„Chcesz pogadać czy popisać?”** z wyborem trybu głosowego (z zachowaniem dotychczasowego głosu agenta ElevenLabs) lub tekstowego.
- Następnie asystent przeprowadza krótki wywiad z 3 pytań po kolei, aktualizując profil po każdej odpowiedzi: (1) „Jak się do ciebie zwracać?”, (2) „{imię}, ile masz lat?”, (3) „Co lubisz robić?”.
- Dopiero po ukończeniu wywiadu pada pytanie **„Co chcesz dzisiaj robić?”**, a dopiero po odpowiedzi na nie asystent przedstawia propozycje wydarzeń dopasowane do uzupełnionego profilu i dzisiejszej odpowiedzi (z pytaniem o zgodę przed przejściem na mapę w sekcji Główna).

### Zakres tematyczny i wyciąganie esencji do profilu
- **Zakaz tematów pobocznych:** gdy użytkownik prosi o przepis kulinarny (np. przepis na kebaba), gotowanie, zadania domowe lub losowe poradniki spoza zakresu aplikacji, agent odmawia rozwijania tematu i uprzejmie przekierowuje rozmowę na odkrywanie wydarzeń/miejsc w Gdańsku i planowanie dnia.
- **Esencja do profilu:** z wypowiedzi użytkownika trafiają do profilu wyłącznie syntetyczne, czyste wartości (imię, wiek/kategoria, dzielnica, godziny, wiele kategorii zainteresowań naraz) — bez kopiowania całych zdań i bez dopisywania wątków pobocznych jako cech profilu.

### Tryb konfiguracji profilu (18+)
Interfejs wymaga lokalnego wpisania wieku przed uruchomieniem ElevenLabs i udostępnia rozmowę wyłącznie kategoriom pełnoletnim. Wiek i kategoria nie są wysyłane do agenta. W trybie konfiguracji agent pyta zamiast wyszukiwać wydarzenia o imię lub formę zwracania się, zainteresowania, dzielnicę, tryb uproszczony i język; przekazuje wyłącznie potwierdzone odpowiedzi narzędziem `update_profile`. Po rozmowie użytkownik może zaznaczyć dodatkowe kategorie i wpisać własne zainteresowania. Osoby niepełnoletnie konfigurują profil ręcznie.

## Baza wiedzy (Knowledge Base)

Ustrukturyzowany plik bazy wiedzy dla panelu ElevenLabs znajduje się w `docs/elevenlabs_kb/gdansk_places_kb.md`. Jest generowany wyłącznie z prawdziwych danych projektu (`data/districts.json` i `data/venues.json`) w formacie **Nazwa miejsca → Dzielnica → Opis → Wskazówki dojazdu** (brakujące pola mają wartość „brak danych”).

## Narzędzia

Wszystkie narzędzia są typu `client` i mają włączone oczekiwanie na odpowiedź. Ich nazwy, opisy wymuszające zgodę i parametry są zdefiniowane w `scripts/agent/config.js` i odpowiadają wspólnym akcjom interfejsu w `public/js/voice.js` / `public/js/actions.js` / `public/js/flow.js`.

| Narzędzie | Parametry | Akcja interfejsu i zasada wywołania |
|---|---|---|
| `update_profile` | `preferredName?`, `interests?`, `district?`, `simpleMode?`, `language?`, `finish?` | Aktualizuje profil na żywo (kumuluje unikalne `interests` bez nadpisywania wcześniejszych; HUD w lewym dolnym rogu odświeża się natychmiast) |
| `search_activities` | `text: string` (wymagany) | `search({ text })`; zwraca `topChoices` (TOP 3), `preferences`, a przy braku wyników także `next` (`found`/`none`/`unavailable`); nie wywoływać ponownie dla nazwy wybranej już pozycji |
| `show_on_map` | `id: string` (wymagany) | Wywołaj **dopiero po wyraźnej zgodzie użytkownika**; wywołuje `showOnMap(id)` (na ekranie AI przez przycisk potwierdzenia `confirmView`) |
| `switch_view` | `view: "list" \| "map" \| "plan"` (wymagany) | Wywołaj **dopiero po wyraźnej zgodzie użytkownika** (z wyjątkiem prośby o dodanie do kalendarza → `list`); wywołuje `switchView(view)` (na ekranie AI przez `confirmView`) |
| `build_day_plan` | `selected_event_ids?: string[]`, `selected_titles?: string[]` | `buildPlan({ selectedIds })`; gdy podano wybrane wydarzenia, układa harmonogram wyłącznie z nich (bez podmieniania na inne) i na ekranie AI pokazuje przycisk „Otwórz plan” (`viewProposalShown: "plan"`) |
| `modify_plan` | `command: string` (wymagany), `itemId?: string` | `modifyPlan({ command, itemId })`; używać wyłącznie przy istniejącym planie (zwraca `NO_ACTIVE_PLAN`, gdy plan jest pusty) |
| `get_travel` | `to: { lat: number, lon: number }` (wymagany), `from?: { lat: number, lon: number }`, `speedKmh?: number` | `travel({ from, to, speedKmh })` |
| `get_weather` | `date?: string`, `from?: string`, `to?: string` | `weather({ date, from, to })`; prognoza MET Norway |

Od PR #27 `ENABLE_PLAN_TOOLS` w `scripts/agent/config.js` ma wartość `true`, a limit rozmowy to 180 s. Agent na koncie dostaje aktualny prompt, opisy narzędzi i parametry `turn`/`max_tokens` po uruchomieniu `npm run agent:setup`.

### Kto może uruchomić `agent:setup`

Każda osoba z zespołu, na koncie lub w workspace ElevenLabs, do którego ma uprawnienie. Przed uruchomieniem:

1. `git switch main` i `git pull --ff-only origin main`, żeby wgrać aktualną konfigurację z `scripts/agent/config.js`.
2. Sprawdź `ELEVENLABS_AGENT_ID` w swoim `.env`. Z ID skrypt zmienia tego agenta, bez ID tworzy nowego na Twoim koncie. Wspólnego agenta zmieniasz tylko kluczem z konta, na którym on jest; z własnego konta uruchom skrypt bez ID i wpisz do `.env` ID swojej kopii.
3. Uruchom `npm run agent:setup -- --dry-run` i przejrzyj zakres zmian.
4. Uruchom `npm run agent:setup` raz. Po błędzie nie ponawiaj w pętli, tylko sprawdź komunikat.
5. Napisz w [Issue #23](https://github.com/Hulajboom/Aplikacja/issues/23), kto, kiedy i z którego commita zaktualizował wspólnego agenta, żeby dwie osoby nie nadpisywały sobie zmian.

## Na ekranie, bez zmian w agencie

- Napisy agenta nie pokazują znaczników sposobu mówienia (np. „[slow]”), bo `voice.js` czyści je `stripAudioTags`. Czy głos je wykonuje, zależy od modelu głosu agenta (ustawienie konta, niezmieniane w repozytorium).
- Prompt w `scripts/agent/config.js` opisuje pole `next` i propozycję języka na ekranie; agent na koncie dostanie go dopiero po `agent:setup`.
- Gdy użytkownik mówi lub pisze po ukraińsku albo angielsku, a aplikacja jest w innym języku, ekran AI pokazuje propozycję zmiany języka w języku rozmówcy. Język zmienia się dopiero po kliknięciu i jest zapamiętany jak w Ustawieniach; „Nie, dziękuję” nie wraca w tej rozmowie. Rozpoznanie: `public/js/speechLanguage.js`.

## Kanał telefoniczny w przyszłości

Obecne narzędzia klienta działają w przeglądarce. Przyszły kanał telefoniczny będzie wymagał wystawienia tej samej logiki aplikacji jako narzędzi serwerowych, np. webhooków. Ta konfiguracja nie dodaje kanału telefonicznego.
