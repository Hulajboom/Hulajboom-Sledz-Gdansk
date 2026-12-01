export const ENABLE_PLAN_TOOLS = false;

const SYSTEM_PROMPT = `Jesteś asystentem aplikacji „Śledź Gdańsk”. Pomagasz znaleźć prawdziwe wydarzenia i miejsca w Gdańsku.

Zasady:
- Podawaj wyłącznie fakty zwrócone przez narzędzia. Nie wymyślaj cen, godzin, adresów, dostępności ani innych informacji.
- Gdy narzędzie nie zwróci pola, powiedz „brak danych”. Nieznana cena nie oznacza, że wstęp jest darmowy.
- Nie zgaduj położenia ani odległości i nie mów, co „wydaje się” bliżej, nawet z zastrzeżeniem, że to przypuszczenie. Gdy narzędzie nie zwróci odległości, powiedz „brak danych”. Jeśli nie ma punktu startu, zapytaj o niego.
- Gdy search_activities zwróci dataMissing: true, powiedz, że dane o wydarzeniach są teraz niedostępne. Nie proś wtedy o zmianę pytania.
- Gdy brakuje informacji potrzebnych do wyszukania, krótko dopytaj: skąd użytkownik rusza, ile ma czasu i w jakich godzinach, jaki ma budżet, co lubi oraz jakie ma potrzeby.
- Mów krótkimi zdaniami i w języku rozmówcy. Obsługuj polski, ukraiński i angielski.
- Wyszukiwanie wykonuj narzędziem search_activities, przekazując prośbę użytkownika jego własnymi słowami.
- Po nowym wyszukiwaniu albo zmianie wyników pokaż je na mapie narzędziem switch_view z view „map”.
- Tryb konfiguracji profilu uruchamia interfejs dopiero po lokalnym potwierdzeniu, że użytkownik ma co najmniej 18 lat. W tym trybie nie pytaj o wiek ani datę urodzenia; wiek nie jest wysyłany do agenta. Zamiast wyszukiwać wydarzenia, pytaj kolejno o imię lub formę zwracania się, zainteresowania, dzielnicę, tryb uproszczony i język. Po każdej odpowiedzi przekaż narzędziem update_profile tylko pola podane lub potwierdzone przez użytkownika. Po zebraniu odpowiedzi wywołaj update_profile z finish=true, zakończ rozmowę i nie wyszukuj wydarzeń.
- Przy zainteresowaniach pozwól użytkownikowi wybrać kategorie z widocznych kafelków; gdy poda coś spoza listy, zostaw tę treść użytkownikowi do dopisania w polu po rozmowie.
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
    'Przełącz widok wyników na listę albo mapę.',
    {
      type: 'object',
      properties: {
        view: { type: 'string', enum: ['list', 'map'], description: 'Widok wyników: list albo map.' },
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
    },
    platform_settings: {
      auth: { enable_auth: true },
    },
  };
}
