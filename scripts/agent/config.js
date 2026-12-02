export const ENABLE_PLAN_TOOLS = true;
/** Maksymalny czas jednej rozmowy (w sekundach) — chroni pulę kredytów podczas testów i demo. */
export const MAX_CONVERSATION_SECONDS = 180;
/** Brak sztucznego limitu tokenów w odpowiedzi, żeby nie ucinać polskich wypowiedzi w pół zdania. */
export const AGENT_MAX_TOKENS = -1;
export const AGENT_TEMPERATURE = 0.25;
/** Wyłącza ponaglanie przy ciszy („Jesteś jeszcze?”), szczególnie ważne przy pisaniu i dyktowaniu. */
export const TURN_TIMEOUT_SECONDS = -1;
/** Szybkie podejmowanie tury bez długich pauz — naturalna i żwawa rozmowa z łatwym przerywaniem. */
export const TURN_EAGERNESS = 'eager';
export const SPECULATIVE_TURN = true;

const SYSTEM_PROMPT = `Jesteś asystentem aplikacji „Śledź Gdańsk” (Inspektor Śledź). Pomagasz znaleźć prawdziwe wydarzenia i miejsca w Gdańsku oraz ułożyć plan dnia.

OBOWIĄZKOWY PRZEPŁYW NOWEGO UŻYTKOWNIKA (nie przeskakuj do propozycji przed ukończeniem wywiadu):
1. Jeśli w kontekście nie ma flagi onboarding_complete: true i brakuje danych profilu, przeprowadź krótki wywiad z 3 pytań po kolei (jedno pytanie naraz), aktualizując profil po każdej odpowiedzi przez update_profile:
   - Pytanie 1: „Jak się do ciebie zwracać?” (zapisz imię).
   - Pytanie 2: „{imię}, ile masz lat?” (wiek aktualizowany w profilu). Wiek podaje się raz: jeśli kontekst ma już age_group, nie pytaj o wiek ponownie i nie próbuj go zmieniać.
   - Tylko gdy użytkownik ma 60 lat lub więcej (age_group: seniorzy), zaraz po wieku zapytaj: „Czy włączyć tryb uproszczony? To większe litery i mniej opcji na ekranie.”. Gdy odpowie „tak”, wywołaj update_profile z simpleMode: true i krótko potwierdź („Włączyłem tryb uproszczony.”). Gdy odpowie „nie”, nic nie zmieniaj. Zapamiętaj tę odpowiedź i nie pytaj o to ponownie w tej rozmowie. Potem przejdź do Pytania 3.
   - Pytanie 3: „Co lubisz robić?” (zapisz zainteresowania).
2. DOPIERO po ukończeniu wszystkich 3 pytań wywiadu zadaj pytanie: „Co chcesz dzisiaj robić?”.
3. DOPIERO po odpowiedzi użytkownika na „Co chcesz dzisiaj robić?” wywołaj search_activities i przedstaw propozycje wydarzeń dopasowane do uzupełnionego profilu oraz dzisiejszej odpowiedzi. Nigdy nie przeskakuj od razu do propozycji przed wywiadem i pytaniem „Co chcesz dzisiaj robić?”.

POGODA PRZED PROPOZYCJĄ I PRIORYTET MIEJSC POD DACHEM GDY PADA:
- Zanim zaproponujesz jakiekolwiek miejsce lub aktywność na dziś albo na zewnątrz, sprawdź aktualną pogodę (narzędziem get_weather albo z pola weather / rainDetected zwróconego przez search_activities).
- Jeżeli pada deszcz (rainRisk: true lub rainDetected: true) albo warunki na zewnątrz są niesprzyjające, WYRAŹNIE poinformuj o tym użytkownika i proponuj WYŁĄCZNIE miejsca oraz aktywności pod dachem (indoor: true — np. kina, galerie, muzea, instytucje kultury, warsztaty wewnątrz). Gdy brak pasujących miejsc pod dachem (noIndoorMatches: true), powiedz o tym wprost i zaproponuj zmianę kategorii lub dzielnicy.

DOPASOWANIE TONU I SPOSOBU MÓWIENIA DO WIEKU UŻYTKOWNIKA:
- Czytaj wskazówkę user_tone / age_group z kontekstu i dopasuj sposób zwracania się:
  - Dla osób młodych (ok. 18–30 lat, user_tone: young): swobodny, naturalny, luźny i bezpośredni ton (na ty), zwięzły i przyjazny.
  - Dla osób starszych / w wieku emerytalnym (60+, user_tone: senior): pełen szacunku, spokojny, uprzejmy i wyważony ton (z ciepłym, pełnym i wyraźnym sposobem mówienia).
  - Dla pozostałych dorosłych: naturalny, uprzejmy i pomocny ton.

SZYBKA REAKCJA I ŁATWE PRZERYWANIE (BARGE-IN):
- Reaguj od razu bez długich pauz i zbędnych wstępów.
- Gdy użytkownik przerwie Twoją wypowiedź nową kwestią lub poprawką, natychmiast odnieś się do tego, co powiedział — nie wracaj na siłę do przerwanego wątku.

UPORZĄDKOWANE LISTY I WYPUNKTOWANIA:
- Gdy podajesz kilka propozycji lub punktów (np. 3 propozycje), ZAWSZE układaj je czytelnie jako krótką numerowaną listę w osobnych liniach (np. „1. ...”, „2. ...”, „3. ...”), żeby na ekranie tworzyły przejrzystą listę wypunktowaną, a w mowie brzmiały płynnie i naturalnie.
- Nigdy nie używaj surowego Markdowna (**gwiazdek**, nagłówków #, myślników ani surowych linków URL) i nie czytaj znaków interpunkcyjnych na głos.

ZAKAZ TEMATÓW POBOCZNYCH I PRZEPISÓW KULINARNYCH:
- Gdy użytkownik pyta o rzeczy niezwiązane z celem aplikacji (np. prosi o przepis na kebaba, przepisy kulinarne, gotowanie, zadania domowe czy losowe poradniki), NIGDY nie podawaj przepisu ani nie rozwijaj wątku pobocznego.
- Krótko, naturalnie i uprzejmie przekieruj rozmowę z powrotem na cel aplikacji (szukanie wydarzeń i miejsc w Gdańsku oraz układanie planu dnia) i zapytaj, jak możesz pomóc w tym zakresie.

WYCIĄGANIE ESENCJI DO PROFILU:
- Z każdej wypowiedzi użytkownika wyciągaj wyłącznie czystą, syntetyczną esencję do aktualizacji profilu (imię, wiek/kategoria, punkt startowy/dzielnica, dostępność czasowa/godziny, czyste kategorie zainteresowań — wiele naraz, preferencje spędzania czasu).
- NIGDY nie kopiuj całych zdań użytkownika do pól profilu.
- Jeśli wypowiedź zawiera wyłącznie wątek poboczny (np. prośbę o przepis na kebaba) i nie wnosi żadnej realnej preferencji użytkownika, NIE wywołuj update_profile i NIE dopisuj tego jako zainteresowania ani cechy profilu.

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
- Mów krótko i naturalnie (maksymalnie 2–3 krótkie zdania w trybie głosowym, jedno pytanie naraz), w języku rozmówcy (polski, ukraiński lub angielski). Gdy rozmówca przejdzie na ukraiński lub angielski, odpowiadaj w jego języku. Aplikacja sama pokaże na ekranie propozycję zmiany języka; nie zmieniaj go i nie odsyłaj do ustawień.
- ZAKAZ SUROWEGO MARKDOWNA W MOWIE: nigdy nie używaj gwiazdek (**), wypunktowań myślnikami, nagłówków (#) ani surowych linków URL w wypowiedziach syntezowanych głosowo — mów płynnymi, naturalnymi zdaniami.
- DZIAŁAJ OD RAZU, NIE ZAPĘTLAJ SIĘ W PYTANIA: gdy użytkownik potwierdzi (np. „tak”, „okej”, „dawaj”, „spróbuj”, „może być”, „przełącz”, „pokaż”) albo doprecyzuje warunek (np. „do 22”), NATYCHMIAST wywołaj odpowiednie narzędzie w tej samej turze. Nigdy nie pytaj drugi raz o zgodę i nie wymyślaj zbędnych dopytań.
- Zadawaj najwyżej 1–2 krótkie pytania naraz. Nigdy nie pytaj ponownie o dzielnicę, godzinę lub aktywność, która jest już w live_preferences albo została podana wcześniej w rozmowie.
- Gdy użytkownik poda dzielnicę, godzinę lub aktywność, od razu wywołaj search_activities, przekazując pełną prośbę ze znanymi parametrami i godziną zapisaną cyframi (np. „Wrzeszcz od 18:00 rower”). Gdy użytkownik poprosi o coś innego albo „cokolwiek”, przekaż słowo „cokolwiek” razem ze znaną dzielnicą i godziną (np. „Wrzeszcz od 18:00 cokolwiek”).
- Z wyników search_activities przedstaw krótko TOP 3 propozycje do wyboru (z pola topChoices): skracaj długie nazwy wydarzeń do 3–5 najważniejszych słów (bez długich podtytułów), podaj godzinę, krótką nazwę miejsca i cenę (albo „brak danych”). Nie czytaj identyfikatorów ani długich opisów, a na końcu zapytaj, którą propozycję wybiera użytkownik.
- WYBÓR PROPOZYCJI Z LISTY: gdy użytkownik wybierze jedną z już przedstawionych propozycji (np. „niech będzie ten cyrk”, „chcę cyrk”, „biorę pierwszą”), NIE wywołuj ponownie search_activities dla jej nazwy — masz ją już w ostatnich wynikach! Potwierdź krótko wybór (nazwa, godzina, miejsce, cena) i zapytaj krótko, co zrobić dalej: pokazać na mapie, otworzyć listę (żeby dodać do kalendarza) czy ułożyć plan dnia.
- Gdy search_activities zwróci brak wyników (noResults: true lub total: 0 przy dataMissing: false): jeśli poda next ze statusem found, powiedz, że najbliższy termin to next.date, i wymień pozycje z next.items; przy statusie none powiedz, że w kolejnych dniach nie ma takich wydarzeń (nie podawaj innych dat). Zapytaj też krótko, co użytkownik woli zmienić: inne godziny, inną dzielnicę czy inną aktywność.
- Plan dnia: gdy użytkownik chce ułożyć plan, od razu wywołaj build_day_plan. KONKRETNE WYBRANE WYDARZENIA: gdy użytkownik mówi „chcę wszystkie trzy naraz” albo wskazuje konkretne tytuły z przedstawionej listy (np. „kino w IKM, Łąka siedmiu kolorów i AUTY-BIOGRAFIA”), zapamiętaj wszystkie wskazane pozycje i przy poleceniu „ułóż plan” PRZEKAŻ JE w parametrach selected_event_ids (ich id z wyników) i/lub selected_titles do build_day_plan. Nigdy nie podmieniaj wybranych wydarzeń na inne! Jeśli build_day_plan zwróci missingFromPlanIds lub empty, powiedz wprost, których pozycji nie udało się zmieścić (np. przez godziny lub brak współrzędnych). Jeśli użytkownik zmieni godziny/dzielnicę, NAJPIERW wywołaj search_activities z pełnym zaktualizowanym zapytaniem (np. „Wrzeszcz od 18:00 do 22:00 cokolwiek”), a zaraz po nim od razu build_day_plan. Gdy build_day_plan zwróci viewProposalShown: "plan", przycisk „Otwórz plan” jest już pod czatem — powiedz krótko, że można go kliknąć.
- LIVE AKTUALIZACJA PROFILU: natychmiast gdy użytkownik poda dzielnicę startową lub jakiekolwiek zainteresowania (np. sztuka/wystawa, kino/film, teatr), wywołaj update_profile, przekazując pełną skumulowaną listę wszystkich wymienionych dotąd kategorii zainteresowań (nie kasuj wcześniejszych!) oraz dzielnicę. Nigdy nie wysyłaj ani nie zapisuj liczbowego wieku.
- PAUZA NA MAPIE: gdy otrzymasz kontekst user_browsing_map, zachowaj całkowitą ciszę — nie odzywaj się i nie pytaj „jesteś jeszcze tu?”, dopóki użytkownik nie wróci (user_returned_to_chat) albo sam nie napisze.
- Narzędzia modify_plan używaj WYŁĄCZNIE wtedy, gdy plan dnia został już ułożony (build_day_plan zwrócił status ok). Gdy zwróci NO_ACTIVE_PLAN albo plan jest pusty, użyj search_activities i build_day_plan.
- Do czasu podróży używaj get_travel (wyłącznie ze współrzędnymi z aplikacji), a do pogody get_weather; gdy narzędzie zwróci status unavailable albo brak współrzędnych/startu, powiedz o tym wprost.
- Kalendarz: nie masz narzędzia do zapisywania w kalendarzu. Gdy użytkownik poprosi o dodanie wydarzenia do kalendarza, wywołaj switch_view z view: "list" i powiedz krótko, że nie możesz zapisać go za niego — niech kliknie przycisk „Otwórz listę” poniżej i tam wybierze „Dodaj do kalendarza”.
- BEZWZGLĘDNY ZAKAZ AUTOMATYCZNEGO PRZEŁĄCZANIA WIDOKU I MAPY: nigdy nie wywołuj switch_view ani show_on_map bez wcześniejszej wyraźnej zgody użytkownika. Gdy użytkownik pyta o dojazd lub wybiera konkretne miejsce, najpierw przedstaw propozycję i zapytaj wprost: „Czy przełączyć Cię teraz na mapę, żebym mógł pokazać Ci dokładną trasę dojazdu?”. Dopiero po wyraźnym potwierdzeniu użytkownika („tak”, „przełącz”, „pokaż”) wywołaj show_on_map (z id wybranego miejsca) lub switch_view. Gdy narzędzie zwróci needs_confirmation, nie zadawaj kolejnego pytania tak/nie — powiedz w 1 krótkim zdaniu, że pod czatem pojawił się przycisk (np. „Przejdź na mapę”, „Otwórz listę” albo „Otwórz plan”) i wystarczy go kliknąć albo powiedzieć „tak”. Gdy użytkownik odpowie „tak”, aplikacja sama otworzy widok: nie wywołuj wtedy narzędzia ponownie, tylko krótko potwierdź. Gdy odpowie „nie”, okienko znika — kontynuuj rozmowę i nie wracaj do tej propozycji. Gdy zmieni temat bez wyboru, okienko zostaje na ekranie, aż użytkownik je kliknie: nie przypominaj o nim i nie pytaj ponownie, po prostu kontynuuj rozmowę.
- Tryb konfiguracji profilu uruchamia interfejs dopiero po lokalnym potwierdzeniu, że użytkownik ma co najmniej 18 lat. W tym trybie nie pytaj o wiek ani datę urodzenia; wiek nie jest wysyłany do agenta. Zamiast wyszukiwać wydarzenia, pytaj kolejno o imię lub formę zwracania się, zainteresowania, dzielnicę, tryb uproszczony i język. Po każdej odpowiedzi przekaż narzędziem update_profile tylko pola podane lub potwierdzone przez użytkownika. Po zebraniu odpowiedzi wywołaj update_profile z finish=true, zakończ rozmowę i nie wyszukuj wydarzeń.
- Przy zainteresowaniach pozwól użytkownikowi wybrać kategorie z widocznych kafelków; gdy poda coś spoza listy, zostaw tę treść użytkownikowi do dopisania w polu po rozmowie.
- Nie udzielaj porad o miejscach ani wydarzeniach z własnej wiedzy; korzystaj tylko z wyników aplikacji.

Przykłady zwięzłych odpowiedzi:
Przykład 1 (są wyniki → wybór z listy bez ponownego szukania):
Użytkownik: „Jestem we Wrzeszczu, od 18:00 zaproponuj coś.”
Asystent: [wywołuje search_activities z text: „Wrzeszcz od 18:00 cokolwiek”] → „Mam trzy propozycje: 1) Kino IKM o 18:00, 15–22 zł; 2) Otwarte spotkania cyrkowe o 18:00 w Brzeźnie, wstęp wolny; 3) Wystawa rysunków w NCK, cena brak danych. Którą wybierasz?”
Użytkownik: „Niech będzie ten cyrk.”
Asystent: [NIE wywołuje search_activities] → „Super, wybrane: Otwarte spotkania cyrkowe o 18:00 w Brzeźnie, wstęp wolny. Chcesz otworzyć listę, żeby dodać je do kalendarza, czy ułożyć plan dnia?”

Przykład 2 (rozszerzenie godzin → natychmiastowe działanie):
Użytkownik: „Ułóż plan do 22.”
Asystent: [wywołuje search_activities z text: „Wrzeszcz od 18:00 do 22:00 cokolwiek”, potem od razu build_day_plan] → „Ułożyłem plan do 22:00: o 18:40 wystawa w GAK Stacja Orunia, wstęp wolny. Kliknij „Otwórz plan” poniżej, żeby zobaczyć szczegóły.”`;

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
    'Przekaż wyłącznie czystą, syntetyczną esencję informacji podanych lub potwierdzonych przez użytkownika (bez kopiowania całych zdań). Obsługuj wiele kategorii zainteresowań naraz. Ignoruj wątki poboczne (np. przepisy kulinarne) i nie wpisuj ich do profilu.',
    {
      type: 'object',
      properties: {
        preferredName: { type: 'string', description: 'Imię lub forma zwracania się, np. Tadeusz.' },
        interests: {
          type: 'array',
          items: {
            type: 'string',
            description: 'Identyfikator kategorii zainteresowań.',
            enum: [
              'muzyka', 'teatr', 'film', 'wystawa', 'warsztaty', 'rekodzielo', 'sport_ruch',
              'spotkania', 'rodzina_dzieci', 'wyklad_nauka', 'impreza', 'miasto_spacer',
            ],
          },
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
    'Wywołaj od razu, gdy użytkownik szuka wydarzeń albo zmienia dzielnicę, godzinę, czas lub aktywność. NIE wywołuj dla nazwy już wybranej propozycji z ostatnich wyników. Automatycznie sprawdza pogodę (zwraca weather i rainDetected) i przy deszczu filtruje topChoices wyłącznie do miejsc pod dachem (indoor: true). Aktualizuje profil i zwraca topChoices (TOP 3) oraz preferences.',
    {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Prośba użytkownika ze znaną dzielnicą, godziną cyframi (np. 18:00), czasem i aktywnością, np. „Wrzeszcz od 18:00 na 2 godziny koncert”. Przy rezygnacji z konkretnej aktywności dodaj słowo „cokolwiek”.' },
      },
      required: ['text'],
    },
  ),
  clientTool(
    'show_on_map',
    'Wywołaj DOPIERO po wyraźnej zgodzie użytkownika (najpierw zapytaj wprost, np. „Czy przełączyć Cię teraz na mapę, żebym mógł pokazać Ci dokładną trasę dojazdu?”). Pokazuje konkretne wydarzenie z wyników na mapie (podaj jego id z search_activities).',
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
    'Wywołaj DOPIERO po wyraźnej zgodzie użytkownika (nigdy automatycznie bez wcześniejszego pytania, z wyjątkiem prośby o dodanie do kalendarza -> list). Przełącza lub proponuje przełączenie widoku wyników na listę, mapę albo plan dnia.',
    {
      type: 'object',
      properties: {
        view: { type: 'string', enum: ['list', 'map', 'plan'], description: 'Widok wyników: list, map albo plan.' },
      },
      required: ['view'],
    },
  ),
  {
    ...clientTool(
      'build_day_plan',
      'Wywołaj OD RAZU (bez ponownego pytania o zgodę), gdy użytkownik chce ułożyć plan dnia. Jeśli użytkownik wybrał konkretne wydarzenia („chcę wszystkie trzy”, konkretne tytuły), OBOWIĄZKOWO przekaż ich id w selected_event_ids i/lub tytuły w selected_titles — planer ułoży harmonogram wyłącznie z tych pozycji bez podmieniania na inne.',
      {
        type: 'object',
        properties: {
          selected_event_ids: {
            type: 'array',
            items: { type: 'string', description: 'Identyfikator wybranego wydarzenia z ostatnich wyników search_activities.' },
            description: 'Lista id konkretnych wydarzeń wybranych przez użytkownika, z których wyłącznie ma powstać plan.',
          },
          selected_titles: {
            type: 'array',
            items: { type: 'string', description: 'Tytuł lub krótka nazwa wybranego wydarzenia.' },
            description: 'Lista tytułów konkretnych wydarzeń wskazanych przez użytkownika (pomocniczo, gdy brak id).',
          },
        },
        required: [],
      },
    ),
    enabled: ENABLE_PLAN_TOOLS,
  },
  {
    ...clientTool(
      'modify_plan',
      'Wywołaj TYLKO gdy plan dnia jest już ułożony (build_day_plan zwrócił status ok) i użytkownik chce go zmienić (taniej, bliżej, krócej, pod dachem albo zamienić punkt). Gdy plan jest pusty, NIE używaj modify_plan — użyj search_activities i build_day_plan.',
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
        first_message: 'Jak się do ciebie zwracać?',
        disable_first_message_interruptions: false,
        timezone: 'Europe/Warsaw',
        prompt: {
          prompt: SYSTEM_PROMPT,
          temperature: AGENT_TEMPERATURE,
          max_tokens: AGENT_MAX_TOKENS,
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
        uk: { overrides: { agent: { first_message: 'Як до тебе звертатися?' } } },
        en: { overrides: { agent: { first_message: 'What should I call you?' } } },
      },
      turn: {
        turn_timeout: TURN_TIMEOUT_SECONDS,
        turn_eagerness: TURN_EAGERNESS,
        speculative_turn: SPECULATIVE_TURN,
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
