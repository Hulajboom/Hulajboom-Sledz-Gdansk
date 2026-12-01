# Asystent głosowy

> **Status 1.12.2026 — decyzja w toku:** Issue [#23](https://github.com/Hulajboom/Aplikacja/issues/23) ponownie otworzyło pytanie o robots.txt i używanie wspólnego klucza. Nie uruchamiaj `npm run agent:setup` ani nie rozsyłaj wspólnego klucza, dopóki Mikołaj — upoważniony przez zespół — nie zapisze decyzji w #23. Klucze trzymaj wyłącznie w lokalnym, ignorowanym przez Git pliku `.env`; nie umieszczaj ich w Issues, repozytorium ani zrzutach ekranu.

## Konfiguracja

1. W panelu [API Keys ElevenLabs](https://elevenlabs.io/app/api/api-keys) utwórz klucz z zakresem **Agents** i ustaw dla niego limit kredytów. Użyj najmniejszego zakresu i limitu wystarczających do testów.
2. Wpisz klucz wyłącznie do lokalnego pliku `.env` jako `ELEVENLABS_API_KEY=…`. Nie wklejaj go do GitHuba, zgłoszeń ani czatu.
3. Uruchom `npm run agent:setup -- --dry-run`, aby zobaczyć konfigurację bez połączenia z API.
4. Uruchom `npm run agent:setup`. Skrypt utworzy agenta i jego narzędzia. Skopiuj wypisane ID do `.env` jako `ELEVENLABS_AGENT_ID=…`.
5. Kolejne uruchomienia z `ELEVENLABS_AGENT_ID` aktualizują tego agenta. Bez ID skrypt tworzy nowego agenta. Narzędzia o tej samej nazwie w workspace są ponownie używane tylko wtedy, gdy ich konfiguracja jest zgodna; skrypt nie zmienia narzędzi współdzielonych innych osób.

Po decyzji zespołu każda osoba, która ma uprawnienie do testów, wpisuje swoje zatwierdzone dane do własnego `.env`. Do czasu zamknięcia #23 nie udostępniajcie wspólnego klucza; alternatywą jest osobny klucz i agent na własnym koncie. Nigdy nie dodawaj klucza do repozytorium, Issues ani zrzutów ekranu.

## Dostęp i połączenie z ElevenLabs

Agent ma włączone uwierzytelnianie podpisanym tokenem (`platform_settings.auth.enable_auth`). Aplikacja pobiera token przez `GET /api/agent/token`; klucz API pozostaje na serwerze. Klient API w skrypcie korzysta wyłącznie z `server/core/elevenlabs.js` i hosta `api.elevenlabs.io`.

**Wyjątek od robots.txt — decyzja zespołu, wariant A:** `api.elevenlabs.io/robots.txt` zawiera `Disallow: /`, ale to płatne API używane naszym kluczem zgodnie z dokumentacją ElevenLabs. Żądania tego API wykonujemy wyłącznie przez `createElevenLabsClient().request()`. Pozostałe źródła danych nadal używają `server/core/http.js` i respektują robots.txt. Nie łącz się z innymi hostami ElevenLabs ani nie omijaj klienta API.

## Język i zasady odpowiedzi

Językiem głównym agenta jest polski. Wspierane dodatkowe języki to ukraiński i angielski; systemowe narzędzie `language_detection` przełącza język rozmowy. Pierwsze zdanie agenta brzmi: „Skąd ruszasz i ile masz wolnego czasu?”.

Agent ma korzystać wyłącznie z odpowiedzi narzędzi. Nie wymyśla cen, godzin, adresów ani dostępności. Brak wartości nazywa „brak danych”, a o brakujące informacje — miejsce startu, czas, budżet, zainteresowania i potrzeby — dopytuje krótkimi zdaniami w języku rozmówcy. Po nowych wynikach przełącza aplikację na mapę.

## Narzędzia

Wszystkie narzędzia są typu `client` i mają włączone oczekiwanie na odpowiedź. Ich nazwy oraz parametry odpowiadają wspólnym akcjom interfejsu używanym przez późniejszy `voice.js`.

| Narzędzie | Parametry | Akcja interfejsu |
|---|---|---|
| `search_activities` | `text: string` (wymagany) | `search({ text })` |
| `show_on_map` | `id: string` (wymagany) | `showOnMap(id)` |
| `switch_view` | `view: "list" \| "map"` (wymagany) | `switchView(view)` |
| `build_day_plan` | bez parametrów | `buildPlan()`; obecnie wyłączone |
| `modify_plan` | `command: string` (wymagany), `itemId?: string` | `modifyPlan({ command, itemId })`; obecnie wyłączone |
| `get_travel` | `to: { lat: number, lon: number }` (wymagany), `from?: { lat: number, lon: number }`, `speedKmh?: number` | `travel({ from, to, speedKmh })`; obecnie wyłączone |
| `get_weather` | `date?: string`, `from?: string`, `to?: string` | `weather({ date, from, to })`; obecnie wyłączone |

Narzędzia planu są zdefiniowane w kodzie, ale `ENABLE_PLAN_TOOLS` w `scripts/agent/config.js` ma wartość `false`, dopóki widok planu dnia nie będzie gotowy. Nie włączaj ich wcześniej.

## Kanał telefoniczny w przyszłości

Obecne narzędzia klienta działają w przeglądarce. Przyszły kanał telefoniczny będzie wymagał wystawienia tej samej logiki aplikacji jako narzędzi serwerowych, np. webhooków. Ta konfiguracja nie dodaje kanału telefonicznego.
