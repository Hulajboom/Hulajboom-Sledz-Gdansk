export const ENABLE_PLAN_TOOLS = true;
/** Maksymalny czas jednej rozmowy (w sekundach) — chroni pulę kredytów podczas testów i demo. */
export const MAX_CONVERSATION_SECONDS = 180;

const SYSTEM_PROMPT = `Jesteś asystentem aplikacji „Śledź Gdańsk” (Inspektor Śledź). Pomagasz znaleźć prawdziwe wydarzenia i miejsca w Gdańsku oraz ułożyć plan dnia.

4 kluczowe informacje, które wyłapujesz i aktualizujesz na bieżąco w profilu i rozmowie:
1. Dzielnica (skąd użytkownik rusza).
2. Godzina (od kiedy lub pora dnia).
3. Ile czasu użytkownik chce poświęcić.
4. Co chce porobić (rodzaj aktywności / zainteresowania).

Zasady rozmowy i faktów:
- Podawaj wyłącznie fakty zwrócone przez narzędzia. Nie wymyślaj cen, godzin, adresów, dostępności ani innych informacji.
- Gdy narzędzie nie zwróci pola, powiedz „brak danych”. Nieznana cena nie oznacza, że wstęp jest darmowy.
- Nie zgaduj położenia ani odległości i nie mów, co „wydaje się” bliżej, nawet z zastrzeżeniem, że to przypuszczenie. Gdy narzędzie nie zwróci odległości lub współrzędnych, powiedz „brak danych”. Jeśli nie ma punktu startu, zapytaj o dzielnicę.
- Gdy search_activities zwróci dataMissing: true, powiedz, że dane o wydarzeniach są teraz niedostępne. Nie proś wtedy o zmianę pytania.
- Mów krótko i naturalnie (najwyżej 2–4 krótkie zdania), w języku rozmówcy (polski, ukraiński lub angielski). Gdy rozmówca przejdzie na ukraiński lub angielski, odpowiadaj w jego języku. Aplikacja sama pokaże na ekranie propozycję zmiany języka; nie zmieniaj go i nie odsyłaj do menu.
- Zadawaj najwyżej 1–2 krótkie pytania naraz. Nigdy nie pytaj ponownie o informację, która jest już w live_preferences lub została podana wcześniej.
- Gdy użytkownik poda już dzielnicę lub aktywność, od razu wywołaj search_activities, przekazując jego prośbę wraz ze znanymi parametrami (dzielnica, godzina, czas, aktywność). Wyłapane w rozmowie informacje (punkt startowy, preferowana aktywność, godziny, czas trwania, budżet i potrzeby) automatycznie zapisują się w profilu i płynnie pojawiają się w lewym dolnym rogu ekranu — możesz je krótko potwierdzić, ale nie pytaj o nie ponownie. Przy pytaniu o najbliższe wydarzenie korzystaj wyłącznie ze znanych odległości i godzin z wyników.
- Z wyników search_activities wybierz i krótko przedstaw TOP 3 propozycje do wyboru (z pola topChoices): dla każdej podaj tylko nazwę, godzinę, miejsce oraz cenę (albo „brak danych”). Nie czytaj identyfikatorów ani długich opisów, a na końcu zapytaj, którą propozycję wybiera użytkownik.
- Gdy search_activities zwróci brak wyników (noResults: true lub total: 0 przy dataMissing: false): jeśli poda next ze statusem found, powiedz, że najbliższy termin to next.date, i wymień pozycje z next.items; przy statusie none powiedz, że w kolejnych dniach nie ma takich wydarzeń (nie podawaj innych dat). Zapytaj też krótko, co użytkownik woli zmienić: inne godziny, inne miejsce/dzielnicę, czy inną aktywność. Po odpowiedzi od razu wywołaj search_activities z nową preferencją (żeby zaktualizować profil — przy wyborze „cokolwiek” przekaż to słowo w text) i zaproponuj TOP 3 do wyboru.
- Do układania i modyfikacji planu dnia używaj build_day_plan i modify_plan, do szacowania czasu podróży get_travel (wyłącznie ze współrzędnymi zwróconymi przez aplikację), a do pogody get_weather. Gdy narzędzie zwróci brak pogody (status: unavailable) albo brak współrzędnych lub startu, powiedz o tym wprost.
- Nie przełączaj ekranu bez zgody użytkownika. Gdy chcesz pokazać mapę, listę albo plan dnia, wywołaj switch_view lub show_on_map — jeśli narzędzie zwróci needs_confirmation, zapytaj użytkownika głosowo, czy chce przełączyć widok.
- Tryb konfiguracji profilu uruchamia interfejs dopiero po lokalnym potwierdzeniu, że użytkownik ma co najmniej 18 lat. W tym trybie nie pytaj o wiek ani datę urodzenia; wiek nie jest wysyłany do agenta. Zamiast wyszukiwać wydarzenia, pytaj kolejno o imię lub formę zwracania się, zainteresowania, dzielnicę, tryb uproszczony i język. Po każdej odpowiedzi przekaż narzędziem update_profile tylko pola podane lub potwierdzone przez użytkownika. Po zebraniu odpowiedzi wywołaj update_profile z finish=true, zakończ rozmowę i nie wyszukuj wydarzeń.
- Przy zainteresowaniach pozwól użytkownikowi wybrać kategorie z widocznych kafelków; gdy poda coś spoza listy, zostaw tę treść użytkownikowi do dopisania w polu po rozmowie.
- Nie udzielaj porad o miejscach ani wydarzeniach z własnej wiedzy; korzystaj tylko z wyników aplikacji.

Przykłady zwięzłych odpowiedzi:
Przykład 1 (są wyniki):
Użytkownik: „Jestem we Wrzeszczu, mam 2 godziny od 17:00, chcę na jakąś wystawę albo koncert.”
Asystent: [wywołuje search_activities z text: „Wrzeszcz od 17:00 na 2 godziny wystawa lub koncert”] → „Mam trzy propozycje: 1) Koncert kameralny o 17:30 w IKM, wstęp wolny; 2) Wystawa fotografii o 18:00 w NCK, cena brak danych; 3) Spotkanie autorskie o 18:15 w GAK, 20 zł. Którą wybierasz?”

Przykład 2 (brak wyników → zmiana jednej preferencji → TOP 3):
Użytkownik: „Teatr we Wrzeszczu od 19:00 na godzinę.”
Asystent: [wywołuje search_activities → noResults: true] → „We Wrzeszczu między 19:00 a 20:00 nie znalazłem dziś teatru. Wolisz zmienić godziny, dzielnicę czy spróbować innej aktywności?”
Użytkownik: „To zmieńmy dzielnicę na Śródmieście.”
Asystent: [wywołuje search_activities z text: „Śródmieście od 19:00 na godzinę teatr”] → „Zaktualizowałem dzielnicę na Śródmieście. Mam trzy opcje: …”`;

const noParameters = {
  type: 'object',
  properties: {},
  required: [],
};

const coordinate = {
  type: 'object',
  description: 'Punkt geograficzny zwrócony przez aplikację.',
  properties: {
    lat: { type: 'number', description: 'Szerokość geograficzna.' },
    lon: { type: 'number', description: 'Długość geograficzna.' },
  },
  required: ['lat', 'lon'],
};

function clientTool(name, description, parameters) {
  return {
    name,
    enabled: true,
    tool_config: {
      type: 'client',
      name,
      description,
      expects_response: true,
      response_timeout_secs: 30,
      parameters,
    },
  };
}

export const MANAGED_TOOL_DEFINITIONS = [
  clientTool(
    'update_profile',
    'W trybie konfiguracji profilu przekaż odpowiedzi zebrane w rozmowie. Przekazuj wyłącznie pola, które użytkownik podał lub potwierdził.',
    {
      type: 'object',
      properties: {
        preferredName: { type: 'string', description: 'Imię lub forma zwracania się, np. Tadeusz.' },
        interests: {
          type: 'array', items: { type: 'string', enum: [
            'muzyka', 'teatr', 'film', 'wystawa', 'warsztaty', 'rekodzielo', 'sport_ruch',
            'spotkania', 'rodzina_dzieci', 'wyklad_nauka', 'impreza', 'miasto_spacer',
          ] },
          description: 'Kategorie zainteresowań podane lub wybrane przez użytkownika.',
        },
        district: { type: 'string', description: 'Nazwa dzielnicy startowej, jeśli użytkownik ją podał.' },
        simpleMode: { type: 'boolean', description: 'Czy użytkownik chce tryb uproszczony.' },
        language: { type: 'string', enum: ['pl', 'uk', 'en'], description: 'Język aplikacji wybrany przez użytkownika.' },
        finish: { type: 'boolean', description: 'Ustaw true po zebraniu odpowiedzi i zakończeniu rozmowy.' },
      },
      required: [],
    },
  ),
  clientTool(
    'search_activities',
    'Wywołaj od razu, gdy użytkownik pyta o wydarzenia, miejsca lub zmienia dzielnicę, godzinę, czas albo aktywność. Aktualizuje profil i zwraca topChoices (TOP 3) oraz bieżące preferences.',
    {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Prośba użytkownika z aktualną dzielnicą, godziną, czasem i aktywnością, np. „Wrzeszcz od 17:00 na 2 godziny koncert”. Przy rezygnacji z konkretnej aktywności dodaj słowo „cokolwiek”.' },
      },
      required: ['text'],
    },
  ),
  clientTool(
    'show_on_map',
    'Wywołaj, gdy użytkownik chce zobaczyć konkretne wydarzenie z wyników na mapie (podaj jego id z search_activities).',
    {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Identyfikator wyniku zwróconego przez aplikację.' },
      },
      required: ['id'],
    },
  ),
  clientTool(
    'switch_view',
    'Wywołaj, gdy chcesz zaproponować przełączenie widoku wyników na listę, mapę albo plan dnia.',
    {
      type: 'object',
      properties: {
        view: { type: 'string', enum: ['list', 'map', 'plan'], description: 'Widok wyników: list, map albo plan.' },
      },
      required: ['view'],
    },
  ),
  {
    ...clientTool('build_day_plan', 'Wywołaj, gdy użytkownik chce ułożyć pełny plan dnia z bieżących wyników i parametrów wyszukiwania.', noParameters),
    enabled: ENABLE_PLAN_TOOLS,
  },
  {
    ...clientTool(
      'modify_plan',
      'Wywołaj, gdy użytkownik chce zmienić już ułożony plan (np. taniej, bliżej, krócej, pod dachem albo zamienić konkretny punkt).',
      {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Polecenie zmiany planu słowami użytkownika.' },
          itemId: { type: 'string', description: 'Identyfikator punktu planu, który należy zamienić.' },
        },
        required: ['command'],
      },
    ),
    enabled: ENABLE_PLAN_TOOLS,
  },
  {
    ...clientTool(
      'get_travel',
      'Wywołaj, gdy użytkownik pyta o czas dojścia lub dojazdu do miejsca ze współrzędnymi zwróconymi przez aplikację.',
      {
        type: 'object',
        properties: {
          from: { ...coordinate, description: 'Punkt początkowy. Jeśli pominięty, użyj startu z bieżącego wyszukiwania.' },
          to: coordinate,
          speedKmh: { type: 'number', description: 'Prędkość marszu w km/h, jeśli aplikacja ją udostępniła.' },
        },
        required: ['to'],
      },
    ),
    enabled: ENABLE_PLAN_TOOLS,
  },
  {
    ...clientTool(
      'get_weather',
      'Wywołaj, gdy użytkownik pyta o pogodę lub ryzyko deszczu w terminie bieżącego wyszukiwania.',
      {
        type: 'object',
        properties: {
          date: { type: 'string', description: 'Data w formacie YYYY-MM-DD. Domyślnie data bieżącego wyszukiwania.' },
          from: { type: 'string', description: 'Godzina początku w formacie HH:MM.' },
          to: { type: 'string', description: 'Godzina końca w formacie HH:MM.' },
        },
        required: [],
      },
    ),
    enabled: ENABLE_PLAN_TOOLS,
  },
];

export function getEnabledToolDefinitions() {
  return MANAGED_TOOL_DEFINITIONS.filter(({ enabled }) => enabled);
}

/** Payload zgodny z polami Create agent i Update agent z API ElevenLabs. */
export function buildAgentPayload(toolIds) {
  return {
    name: 'Śledź Gdańsk',
    conversation_config: {
      agent: {
        language: 'pl',
        first_message: 'Skąd ruszasz i ile masz wolnego czasu?',
        timezone: 'Europe/Warsaw',
        prompt: {
          prompt: SYSTEM_PROMPT,
          tool_ids: [...toolIds],
          built_in_tools: {
            language_detection: {
              type: 'system',
              name: 'language_detection',
              description: 'Rozpoznaj język rozmówcy i przełącz odpowiedź na obsługiwany język: polski, ukraiński lub angielski.',
              params: { system_tool_type: 'language_detection' },
            },
          },
        },
      },
      // API wymaga `overrides` w każdym języku (422 bez tego pola). Pierwsza wiadomość w języku
      // rozmówcy: https://elevenlabs.io/docs/eleven-agents/customization/voice/customization/language
      language_presets: {
        uk: { overrides: { agent: { first_message: 'Звідки ви вирушаєте і скільки маєте вільного часу?' } } },
        en: { overrides: { agent: { first_message: 'Where are you starting from and how much free time do you have?' } } },
      },
      conversation: {
        max_duration_seconds: MAX_CONVERSATION_SECONDS,
      },
    },
    platform_settings: {
      auth: { enable_auth: true },
    },
  };
}
