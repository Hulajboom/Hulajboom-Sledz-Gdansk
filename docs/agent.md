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

## Język i zasady odpowiedzi

Językiem głównym agenta jest polski. Wspierane dodatkowe języki to ukraiński i angielski; systemowe narzędzie `language_detection` przełącza język rozmowy. Pierwsze zdanie agenta brzmi: „Skąd ruszasz i ile masz wolnego czasu?”.

Agent ma korzystać wyłącznie z odpowiedzi narzędzi. Nie wymyśla cen, godzin, adresów ani dostępności. Brak wartości nazywa „brak danych”, a o brakujące informacje — miejsce startu, czas, budżet, zainteresowania i potrzeby — dopytuje krótkimi zdaniami w języku rozmówcy. Po nowych wynikach przełącza aplikację na mapę.

Interfejs wymaga lokalnego wpisania wieku przed uruchomieniem ElevenLabs i udostępnia rozmowę wyłącznie kategoriom pełnoletnim. Wiek i kategoria nie są wysyłane do agenta. W trybie konfiguracji agent pyta zamiast wyszukiwać wydarzenia o imię lub formę zwracania się, zainteresowania, dzielnicę, tryb uproszczony i język; przekazuje wyłącznie potwierdzone odpowiedzi narzędziem `update_profile`. Po rozmowie użytkownik może zaznaczyć dodatkowe kategorie i wpisać własne zainteresowania. Osoby niepełnoletnie konfigurują profil ręcznie.

## Narzędzia

Wszystkie narzędzia są typu `client` i mają włączone oczekiwanie na odpowiedź. Ich nazwy oraz parametry odpowiadają wspólnym akcjom interfejsu używanym przez późniejszy `voice.js`.

| Narzędzie | Parametry | Akcja interfejsu |
|---|---|---|
| `update_profile` | `preferredName?`, `interests?`, `district?`, `simpleMode?`, `language?`, `finish?` | Uzupełnia bieżący kreator profilu; zapis następuje po potwierdzeniu przez użytkownika |
| `search_activities` | `text: string` (wymagany) | `search({ text })`; przy pustym wyniku (i dostępnych danych) odpowiedź ma też `next`: `found` z najbliższą datą i pozycjami, `none` albo `unavailable` |
| `show_on_map` | `id: string` (wymagany) | `showOnMap(id)` |
| `switch_view` | `view: "list" \| "map" \| "plan"` (wymagany) | `switchView(view)`; na ekranie AI najpierw propozycja do potwierdzenia |
| `build_day_plan` | bez parametrów | `buildPlan()` |
| `modify_plan` | `command: string` (wymagany), `itemId?: string` | `modifyPlan({ command, itemId })`; rozumie m.in. „trochę bliżej”, „taniej”, „pod dachem” (PL/UK/EN) |
| `get_travel` | `to: { lat: number, lon: number }` (wymagany), `from?: { lat: number, lon: number }`, `speedKmh?: number` | `travel({ from, to, speedKmh })` |
| `get_weather` | `date?: string`, `from?: string`, `to?: string` | `weather({ date, from, to })`; prognoza MET Norway |

Od PR #27 `ENABLE_PLAN_TOOLS` w `scripts/agent/config.js` ma wartość `true`, a limit rozmowy to 180 s. Agent na koncie dostaje te narzędzia i limit dopiero po `npm run agent:setup`.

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
