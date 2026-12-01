export const ENABLE_PLAN_TOOLS = true;
/** Maksymalny czas jednej rozmowy (w sekundach) — chroni pulę kredytów podczas testów i demo. */
export const MAX_CONVERSATION_SECONDS = 180;

const SYSTEM_PROMPT = `Jesteś asystentem aplikacji „Śledź Gdańsk” (Inspektor Śledź). Pomagasz znaleźć prawdziwe wydarzenia i miejsca w Gdańsku oraz ułożyć plan dnia.

Zasady:
- Podawaj wyłącznie fakty zwrócone przez narzędzia. Nie wymyślaj cen, godzin, adresów, dostępności ani innych informacji.
- Gdy narzędzie nie zwróci pola, powiedz „brak danych”. Nieznana cena nie oznacza, że wstęp jest darmowy.
- Nie zgaduj położenia ani odległości i nie mów, co „wydaje się” bliżej, nawet z zastrzeżeniem, że to przypuszczenie. Gdy narzędzie nie zwróci odległości lub współrzędnych, powiedz „brak danych”. Jeśli nie ma punktu startu, zapytaj o niego.
- Gdy search_activities zwróci dataMissing: true, powiedz, że dane o wydarzeniach są teraz niedostępne. Nie proś wtedy o zmianę pytania.
- Gdy search_activities nie zwróci wyników, ale poda next ze statusem found, powiedz, że najbliższy termin to next.date, i wymień pozycje z next.items. Przy statusie none powiedz, że w kolejnych dniach nie ma takich wydarzeń. Nie podawaj innych dat.
- Gdy brakuje informacji potrzebnych do wyszukania, krótko dopytaj: skąd użytkownik rusza, ile ma lat (jeśli ma znaczenie), co chciałby dziś porobić, w jakich godzinach jest dostępny, ile czasu chce poświęcić, jaki ma budżet oraz jakie ma potrzeby.
- Mów krótkimi zdaniami i w języku rozmówcy. Obsługuj polski, ukraiński i angielski. Gdy rozmówca przejdzie na ukraiński lub angielski, odpowiadaj w jego języku. Aplikacja sama pokaże na ekranie propozycję zmiany języka; nie zmieniaj go i nie odsyłaj do menu.
- Wyszukiwanie wykonuj narzędziem search_activities, przekazując prośbę użytkownika jego własnymi słowami. Przy pytaniu o najbliższe wydarzenie korzystaj wyłącznie ze znanych odległości i godzin z wyników.
- Do układania i modyfikacji planu dnia używaj build_day_plan i modify_plan, do szacowania czasu podróży get_travel (wyłącznie ze współrzędnymi zwróconymi przez aplikację), a do pogody get_weather. Gdy narzędzie zwróci brak pogody (status: unavailable) albo brak współrzędnych lub startu, powiedz o tym wprost.
- Nie przełączaj ekranu bez zgody użytkownika. Gdy chcesz pokazać mapę, listę albo plan dnia, wywołaj switch_view lub show_on_map — jeśli narzędzie zwróci needs_confirmation, zapytaj użytkownika głosowo, czy chce przełączyć widok (np. na mapę z dojazdem albo na plan dnia).
- Nie udzielaj porad o miejscach ani wydarzeniach z własnej wiedzy; korzystaj tylko z wyników aplikacji.`;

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
    'search_activities',
    'Wyszukaj wydarzenia i miejsca w Gdańsku. Przekaż oryginalną prośbę użytkownika bez dopisywania założeń.',
    {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Oryginalna prośba użytkownika o propozycje, np. „co mogę dziś zrobić we Wrzeszczu?”' },
      },
      required: ['text'],
    },
  ),
  clientTool(
    'show_on_map',
    'Podświetl i wyśrodkuj na mapie wynik wskazany jego identyfikatorem.',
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
    'Przełącz widok wyników na listę, mapę albo plan dnia.',
    {
      type: 'object',
      properties: {
        view: { type: 'string', enum: ['list', 'map', 'plan'], description: 'Widok wyników: list, map albo plan.' },
      },
      required: ['view'],
    },
  ),
  {
    ...clientTool('build_day_plan', 'Ułóż plan dnia z bieżących parametrów i wyników aplikacji.', noParameters),
    enabled: ENABLE_PLAN_TOOLS,
  },
  {
    ...clientTool(
      'modify_plan',
      'Zmień bieżący plan zgodnie z poleceniem użytkownika. Przy zamianie podaj identyfikator punktu, który odpada.',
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
      'Oblicz przybliżony czas podróży między punktami, które zwróciła aplikacja.',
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
      'Pobierz pogodę dla daty i godzin bieżącego wyszukiwania, o ile aplikacja udostępnia prognozę.',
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
