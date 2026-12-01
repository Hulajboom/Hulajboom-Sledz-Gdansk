/**
 * Wszystkie teksty interfejsu (PL, UK, EN) i formatowanie liczb. Moduł działa też w Node.
 *
 * - Parametry mają nazwy: `{name}`. Liczby formatuje `Intl`.
 * - Liczba mnoga to obiekt z formami `Intl.PluralRules`; formę wybiera parametr `count`.
 * - Brakujący klucz lub parametr widać jako `⟦nazwa⟧`.
 */

export const LANGUAGES = ['pl', 'uk', 'en'];
export const DEFAULT_LANGUAGE = 'pl';

/** Nazwy języków w tych językach, więc ich nie tłumaczymy. */
export const LANGUAGE_NAMES = {
  pl: { short: 'PL', full: 'polski' },
  uk: { short: 'УКР', full: 'українська' },
  en: { short: 'EN', full: 'English' },
};

const LOCALES = { pl: 'pl-PL', uk: 'uk-UA', en: 'en-GB' };

export const messages = {
  pl: {
    'app.name': 'Śledź Gdańsk',
    'app.skip': 'Przejdź do treści',
    'app.newTab': '(otwiera się w nowej karcie)',
    'lang.label': 'Język',
    'footer.disclaimer': 'Projekt z hackathonu, to nie jest oficjalny serwis Miasta Gdańska',
    'footer.map': 'Dane mapy:',
    'osm.attribution': '© OpenStreetMap contributors',

    'start.title': 'Masz wolny czas? Co dziś robimy?',
    'start.textLabel': 'Napisz, czego szukasz',
    'start.placeholder': 'Mieszkam na Zaspie, mam wolne od 12 do 20, chcę wydać maksymalnie 50 zł, lubię muzykę i chcę się trochę poruszyć.',
    'start.textHelp': 'Możesz podać dzielnicę, godziny, budżet i zainteresowania. Dzień i miejsce z opisu są ważniejsze niż wybrane niżej.',
    'start.keys': 'Ctrl+Enter wysyła pytanie (na Macu Cmd+Enter).',
    'start.charsLeft': {
      one: 'Został {count} znak.',
      few: 'Zostały {count} znaki.',
      many: 'Zostało {count} znaków.',
      other: 'Zostało {count} znaku.',
    },
    'start.submit': 'Pokaż propozycje',
    'start.busy': 'Szukamy…',

    'day.legend': 'Kiedy?',
    'day.today': 'Dziś',
    'day.tomorrow': 'Jutro',
    'day.weekend': 'Weekend',
    'day.date': 'Data',
    'day.customLabel': 'Wybierz datę',
    'day.error.empty': 'Podaj pełną datę.',
    'day.error.past': 'Ta data już minęła. Wybierz dzisiejszą albo późniejszą.',
    'day.rollover': 'Zmienił się dzień. „Dziś” to teraz {day}. Sprawdź wybrany dzień przed wyszukiwaniem.',
    'day.expired': 'Poprzednie wyszukiwanie dotyczyło terminu, który już minął ({days}). Wybierz nowy dzień. Reszta ustawień została zachowana.',

    'place.legend': 'Skąd ruszasz?',
    'place.district': 'Dzielnica',
    'place.choose': 'Wybierz dzielnicę',
    'place.loading': 'Wczytujemy listę dzielnic…',
    'place.loadError': 'Nie udało się wczytać listy dzielnic. Możesz użyć lokalizacji albo szukać bez punktu startu.',
    'place.locate': 'Użyj mojej lokalizacji',
    'place.locating': 'Ustalamy lokalizację…',
    'place.mine': 'Moja lokalizacja',
    'place.chosen': 'Wybrano: {place}',
    'place.clear': 'Usuń lokalizację',
    'place.privacy': 'Lokalizację wysyłamy tylko do tej aplikacji, żeby obliczyć odległości. Zapisujemy ją tylko w tej karcie przeglądarki.',
    'place.far': 'Ta lokalizacja jest daleko od Trójmiasta, więc wszystko może być daleko.',
    'place.error.denied': 'Przeglądarka nie ma zgody na użycie lokalizacji. Wybierz dzielnicę z listy albo włącz zgodę w ustawieniach przeglądarki.',
    'place.error.unavailable': 'Nie udało się ustalić lokalizacji. Wybierz dzielnicę z listy.',
    'place.error.timeout': 'Ustalanie lokalizacji trwało zbyt długo. Wybierz dzielnicę z listy albo spróbuj ponownie.',
    'place.error.unsupported': 'Ta przeglądarka nie obsługuje lokalizacji. Wybierz dzielnicę z listy.',
    'place.error.insecure': 'Lokalizacja działa tylko przez bezpieczne połączenie (https). Wybierz dzielnicę z listy.',

    'shortcuts.label': 'Albo wybierz gotowe pytanie',
    'shortcuts.near': 'Blisko domu, po południu',
    'shortcuts.free': 'Wieczór za 0 zł',
    'shortcuts.kids': 'Z dziećmi, gdy pada',
    'shortcuts.people': 'Poznać ludzi w tym tygodniu',

    'where.title': 'Skąd ruszasz?',
    'where.help': 'Dzięki temu podamy odległość i przybliżony czas dojścia.',
    'where.next': 'Dalej',
    'where.skip': 'Pomiń',
    'where.back': 'Wróć do pytania',
    'where.error': 'Najpierw wybierz dzielnicę. Możesz też użyć lokalizacji albo pominąć ten krok.',

    'results.title': 'Propozycje',
    'results.change': 'Zmień pytanie',
    'results.loading': 'Szukamy propozycji…',
    'results.count': {
      one: '{count} propozycja',
      few: '{count} propozycje',
      many: '{count} propozycji',
      other: '{count} propozycji',
    },
    'results.partial': 'Pokazujemy {shown} z {total}',
    'results.none': 'Brak propozycji.',
    'results.layout': 'Widok wyników',
    'results.list': 'Lista',
    'results.map': 'Mapa',

    'summary.label': 'Twoje pytanie',
    'summary.days': 'Kiedy:',
    'summary.time': 'Godziny:',
    'summary.timeFrom': 'od {from}',
    'summary.timeTo': 'do {to}',
    'summary.start': 'Start:',
    'summary.noStart': 'nie podano',
    'summary.distance': 'Odległość:',
    'summary.maxKm': 'do {distance} od startu',
    'summary.budget': 'Budżet:',
    'summary.maxPrice': 'do {amount}',
    'summary.freeOnly': 'tylko bezpłatne',
    'summary.interests': 'Zainteresowania:',
    'summary.needs': 'Potrzeby:',
    'summary.indoorOnly': 'pod dachem',
    'summary.stepFree': 'bez schodów',
    'summary.slow': 'wolniejsze tempo',

    'notice.notUnderstood': 'Nie zrozumieliśmy:',
    'notice.unclear': 'Sprawdź, czy wyniki uwzględniają:',
    'notice.noDetails': 'W opisie nie było szczegółów, np. dnia, godzin ani zainteresowań. Szukamy według wybranego dnia i miejsca.',
    'notice.noStart': 'Nie znamy punktu startu, więc nie zastosowaliśmy warunku „blisko domu” (do {distance}). Wyniki mogą być daleko.',
    'notice.walkLimit': {
      one: 'Ta lista nie uwzględnia limitu dojścia pieszo (do {count} minuty). Sprawdź czas dojścia przy każdej propozycji.',
      few: 'Ta lista nie uwzględnia limitu dojścia pieszo (do {count} minut). Sprawdź czas dojścia przy każdej propozycji.',
      many: 'Ta lista nie uwzględnia limitu dojścia pieszo (do {count} minut). Sprawdź czas dojścia przy każdej propozycji.',
      other: 'Ta lista nie uwzględnia limitu dojścia pieszo (do {count} minuty). Sprawdź czas dojścia przy każdej propozycji.',
    },

    'empty.title': 'Nie ma propozycji dla tych ustawień',
    'empty.hint': 'Możesz zmienić jedną rzecz i wyszukać ponownie. Nie wiemy z góry, czy to coś da.',
    'empty.hintDay': 'Możesz sprawdzić inny dzień.',
    'empty.endedTitle': 'Wybrane godziny już minęły',
    'empty.ended': 'Dziś szukaliśmy w godzinach {from}–{to}, a ten czas już się skończył.',
    'empty.endedHint': 'Możesz sprawdzić resztę dnia albo inny dzień.',
    'empty.noDataTitle': 'Dane o wydarzeniach nie zostały jeszcze wczytane',
    'empty.noData': 'To nie wynika z Twojego pytania. Spróbuj ponownie za jakiś czas.',
    'empty.budget': 'Usuń limit {amount}',
    'empty.distance': 'Zwiększ odległość do {distance}',
    'empty.anyDistance': 'Usuń limit odległości',
    'empty.allDay': 'Szukaj przez cały dzień',
    'empty.interests': 'Usuń zainteresowania',
    'empty.indoor': 'Szukaj nie tylko pod dachem',
    'empty.nextDay': 'Sprawdź: {day}',

    'error.retry': 'Spróbuj ponownie',
    'error.title': 'Nie udało się wyszukać propozycji',
    'error.parseTitle': 'Nie udało się odczytać pytania',
    'error.kept': 'Twoje pytanie i ustawienia są zachowane.',
    'error.offline': 'Nie ma połączenia z internetem. Sprawdź połączenie i spróbuj ponownie.',
    'error.network': 'Nie udało się połączyć z aplikacją. Sprawdź połączenie i spróbuj ponownie.',
    'error.client': 'Aplikacja nie przyjęła tego pytania. Zmień je, na przykład wybierz inny dzień, albo spróbuj ponownie.',
    'error.server': 'Coś nie działa po naszej stronie. Spróbuj ponownie za chwilę.',

    'fact.when': 'Kiedy',
    'fact.where': 'Gdzie',
    'fact.price': 'Cena',
    'fact.distance': 'Odległość',
    'fact.indoor': 'Pod dachem',
    'fact.access': 'Dostępność',
    'fact.audience': 'Dla kogo',
    'fact.phone': 'Telefon',
    'fact.yes': 'tak',
    'fact.no': 'nie',
    'fact.noData': 'brak danych',

    'when.startsAt': '{day}, początek {time}',
    'when.fromTo': 'od: {from}, do: {to}',
    'when.until': 'do: {day}',
    'when.noTime': '{days} (godzina: brak danych)',
    'when.noTimes': '{days} (godziny: brak danych)',
    'hours.label': 'Godziny otwarcia: {hours}',
    'hours.nextDay': '{hours} następnego dnia',

    'price.free': 'bezpłatne',
    'price.from': 'od {amount}',
    'price.upTo': 'do {amount}',
    'price.paidUnknown': 'płatne, kwota: brak danych',
    'price.raw': 'W źródle:',

    'distance.walk': 'ok. {minutes} min pieszo',
    'distance.noStart': 'wybierz punkt startu',
    'distance.short': 'mniej niż {distance}',

    'access.stepFree': 'Bez schodów',
    'access.elevator': 'Winda',
    'access.accessibleToilet': 'Dostępna toaleta',
    'access.inductionLoop': 'Pętla indukcyjna',
    'access.not': '{feature}: nie',
    'access.rest': 'pozostałe: brak danych',
    'access.source': 'Źródło danych o dostępności',

    'audience.children': 'dzieci',
    'audience.youth': 'młodzież',
    'audience.adults': 'dorośli',
    'audience.seniors': 'seniorzy',
    'audience.parents': 'rodzice',
    'audience.families': 'rodziny',

    'card.details': 'Opis',
    'card.source': 'Źródło',
    'card.alsoIn': 'Także w:',
    'card.showOnMap': 'Pokaż na mapie',
    'card.noPoint': 'Brak położenia na mapie',
    'card.selected': 'Wybrane na mapie',
    'card.backToMarker': 'Wróć do znacznika (Esc)',

    'map.label': 'Mapa propozycji',
    'map.canvas': 'Mapa. Strzałki przesuwają widok, a plus i minus zmieniają powiększenie.',
    'map.help': 'Enter lub spacja wybiera znacznik. Esc zamyka okienko, a z karty wraca do znacznika.',
    'map.skip': 'Pomiń mapę',
    'map.jump': 'Przejdź do mapy',
    'map.loading': 'Wczytujemy mapę…',
    'map.loadError': 'Nie udało się wczytać mapy. Wszystkie informacje są na liście.',
    'map.tileError': 'Nie udało się wczytać obrazu mapy. Znaczniki i lista nadal działają.',
    'map.noCentre': 'Nie mamy danych, żeby ustawić mapę. Wszystkie informacje są na liście.',
    'map.zoomIn': 'Przybliż',
    'map.zoomOut': 'Oddal',
    'map.startAt': 'Start: {place}',
    'map.eventsHere': {
      one: '{count} wydarzenie tutaj',
      few: '{count} wydarzenia tutaj',
      many: '{count} wydarzeń tutaj',
      other: '{count} wydarzenia tutaj',
    },
    'map.itemsHere': {
      one: '{count} propozycja tutaj',
      few: '{count} propozycje tutaj',
      many: '{count} propozycji tutaj',
      other: '{count} propozycji tutaj',
    },
    'map.showInList': 'Pokaż na liście',
    'map.close': 'Zamknij',

// Menu główne: ui/menu.js. Krótkie nazwy są na ekrany węższe niż 380 px.
    'menu.label': 'Menu główne',
    'menu.ai': 'AI',
    'menu.home': 'Główna',
    'menu.profile': 'Profil',
    'menu.calendar': 'Kalendarz',
    'menu.calendarShort': 'Terminy',
    'menu.settings': 'Ustawienia',
    'menu.settingsShort': 'Opcje',

    // Wspólne dla stron w przygotowaniu: ui/pages/pageShell.js.
    'page.notice': 'Ta strona jest jeszcze w przygotowaniu.',
    'page.back': 'Wróć do głównej',

    // Strona AI: ui/pages/aiPage.js. Tu dodawaj klucze „ai.…”.
    'ai.disabled': 'Asystent głosowy nie jest jeszcze włączony na tym serwerze. Reszta aplikacji działa bez niego.',
    'ai.start': 'Porozmawiaj',
    'ai.stop': 'Zakończ',
    'ai.status.idle': 'Rozmowa nie trwa.',
    'ai.status.connecting': 'Łączę z asystentem…',
    'ai.status.listening': 'Słucham.',
    'ai.status.speaking': 'Asystent mówi.',
    'ai.error.microphone': 'Brak dostępu do mikrofonu. Zezwól na mikrofon w przeglądarce i spróbuj ponownie.',
    'ai.error.sdk': 'Nie udało się wczytać asystenta. Odśwież stronę i spróbuj ponownie.',
    'ai.error.connection': 'Nie udało się połączyć z asystentem. Spróbuj ponownie za chwilę.',
    'ai.error.dictation': 'Ta przeglądarka nie obsługuje dyktowania głosem. Wpisz wiadomość w polu tekstowym.',
    'ai.transcript': 'Napisy',
    'ai.you': 'Ty',
    'ai.agent': 'Asystent',
    'ai.textLabel': 'Napisz zamiast mówić',
    'ai.placeholder': 'Napisz coś…',
    'ai.send': 'Wyślij',
    'ai.showConversation': 'Pokaż rozmowę',
    'ai.barLabel': 'Rozmowa z asystentem',
    'ai.interacting': 'Jesteś w trakcie interakcji z asystentem',
    'ai.tagline': 'Inspektor Śledź – ze mną się nie zanudzisz',
    'ai.prompt1': 'Ile masz lat?',
    'ai.prompt2': 'Co byś chciał dziś porobić?',
    'ai.prompt3': 'W których godzinach jesteś dostępny oraz jak długo chcesz na to poświęcić?',
    'ai.talkLead': 'A może lepiej opowiedz?',
    'ai.scrollHistory': 'Przewiń w górę, aby zobaczyć wcześniejsze wiadomości',
    'ai.proposal.map': 'Chcesz przełączyć się na mapę, żebym pokazał Ci, jak tam dojechać?',
    'ai.proposal.mapItem': 'Chcesz przełączyć się na mapę dla „{title}”, żebym pokazał Ci, jak tam dojechać?',
    'ai.proposal.list': 'Mam propozycje. Chcesz przełączyć się na listę wyników?',
    'ai.proposal.plan': 'Plan dnia jest gotowy. Chcesz przełączyć się na widok planu?',
    'ai.proposal.openMap': 'Przejdź na mapę',
    'ai.proposal.openList': 'Otwórz listę',
    'ai.proposal.openPlan': 'Otwórz plan',
    'ai.proposal.stay': 'Zostań w rozmowie',

    // Strona profilu: ui/pages/profilePage.js. Tu dodawaj klucze „profile.…”.
    'profile.title': 'Twój profil',
    'profile.text': 'Tutaj będą preferencje, które pomogą filtrować propozycje na stronie głównej.',

    // Strona kalendarza: ui/pages/calendarPage.js. Tu dodawaj klucze „calendar.…”.
    'calendar.title': 'Kalendarz',
    'calendar.text': 'Tutaj będą zapisane wydarzenia.',

    // Strona ustawień: ui/pages/settingsPage.js. Tu dodawaj klucze „settings.…”.
    'settings.title': 'Ustawienia',
    'settings.text': 'Tutaj będą ustawienia aplikacji.',

    // Przyciski na ekranie wyników: ui/resultsView.js i ui/calendarButton.js.
    'results.askAi': 'Zapytaj AI',
    'saving.add': 'Dodaj do kalendarza',
    'saving.notReady': 'Kalendarz jest jeszcze w przygotowaniu. Nic nie zostało zapisane.',
    'saving.selectFirst': 'W gotowym kalendarzu trzeba będzie najpierw wybrać wydarzenie.',
    'saving.open': 'Otwórz kalendarz',
    'saving.close': 'Zamknij',

    'plan.tab': 'Plan dnia', 'plan.title': 'Plan dnia', 'plan.date': 'Data planu', 'plan.mapNote': 'Schemat, nie dokładna trasa', 'plan.mapStop': 'Przystanek', 'plan.mainPlan': 'Wróć do planu dnia', 'plan.build': 'Ułóż plan', 'plan.empty': 'Plan nie został jeszcze ułożony.',
    'plan.changes': 'Opis zmian', 'plan.warnings': 'Ostrzeżenia planu', 'plan.weatherSummary': 'Prognoza obejmuje {count} godzin.',
    'plan.totalWithUnknown': 'Razem: {amount} + {count} pozycji bez podanej ceny', 'plan.emptyHint': 'Zmień kryteria i spróbuj ponownie.',
    'plan.noCoordinates': 'W pokazanych propozycjach brakuje współrzędnych. Bez nich planer nie może ułożyć trasy.',
    'plan.stopNumber': 'Przystanek {number}', 'plan.flexibleTime': 'Proponowany czas wizyty w godzinach otwarcia.', 'plan.mealBreak': 'Przerwa na posiłek',
    'plan.segment': '{mode} · ok. {minutes} min', 'plan.forecastLabel': 'Prognoza pogody dla godzin planu', 'plan.forecastHour': '{time}: {temperature}; prawdopodobieństwo opadów: {probability}',
    'plan.temperature': '{value}°C', 'plan.probability': '{value}%',
    'plan.warning.generic': 'Plan zawiera ostrzeżenie.', 'plan.warning.noStart': 'Brak punktu startu; limit odległości nie działa.', 'plan.warning.noStartDistance': 'Brak punktu startu; ustawiony limit odległości nie działa.', 'plan.warning.dayChosen': 'Plan ułożono na {date} z wybranego zakresu.',
    'plan.warning.interests': 'Brak dopasowania dla zainteresowań: {interests}.', 'plan.warning.otherInterests': 'Dodano pozycje spoza wybranych zainteresowań: {count}.', 'plan.warning.price': 'Nie podano ceny dla {count} pozycji.',
    'plan.warning.access': 'Brak potwierdzenia dostępności bez schodów dla {count} pozycji.', 'plan.warning.weather': 'Brak danych o pogodzie; planu B nie można przygotować.', 'plan.warning.indoor': 'Wszystkie wybrane miejsca są pod dachem.',
    'plan.warning.noIndoor': 'Nie ma alternatywy pod dachem.', 'plan.warning.outdoorTravel': 'Odcinki na zewnątrz: {count}.', 'plan.warning.empty': 'Plan jest pusty.', 'plan.warning.emptySuggestions': 'Możesz spróbować: {suggestions}.',
    'plan.change.generic': 'Plan został zmieniony.', 'plan.change.unknown': 'Nie rozpoznaliśmy polecenia.', 'plan.change.negated': 'Pominięto zaprzeczone polecenie.', 'plan.change.conflict': 'Polecenia były sprzeczne.', 'plan.change.skipped': 'Niektórych poleceń nie dało się zastosować.',
    'plan.change.parameter': 'Zmieniono ustawienie {field}: {before} → {after}.', 'plan.change.alreadySet': 'To ustawienie już obowiązuje: {field} ({value}).', 'plan.change.limit': 'Nie można zmienić dalej: {field} ({value}).', 'plan.change.needsStart': 'Do tej zmiany potrzebny jest punkt startu.', 'plan.change.evening': 'Nie można skrócić tego wieczornego okna zaczynającego się o {from}.', 'plan.change.alreadyFree': 'Plan zawiera już tylko bezpłatne pozycje.', 'plan.change.cannotCheaper': 'Nie znaleźliśmy tańszego planu (znana suma: {cost}).',
    'plan.change.itemRequired': 'Wskaż pozycję do zmiany.', 'plan.change.notFound': 'Nie znaleziono tej pozycji.', 'plan.change.unavailable': 'Ta pozycja nie jest już dostępna: {title}.', 'plan.change.replaced': 'Zamieniono „{removed}” na „{added}”.', 'plan.change.noReplacement': 'Nie znaleziono zamiennika dla „{title}”.', 'plan.change.removed': 'Usunięto pozycję: {title}.', 'plan.change.added': 'Dodano pozycję: {title}.', 'plan.change.time': 'Zmieniono godzinę „{title}”: {before} → {after}.', 'plan.change.unchanged': 'Plan pozostał bez zmian.',
    'plan.liveChange': 'Zmieniono plan: {message}',
    'plan.loading': 'Układamy plan…', 'plan.error': 'Nie udało się wczytać planu.', 'plan.retry': 'Spróbuj ponownie',
    'plan.source': 'Źródło', 'plan.replace': 'Odpada? Zamień', 'plan.walk': 'Pieszo', 'plan.transit': 'Komunikacją', 'plan.break': 'Przerwa', 'plan.route': 'Pokaż trasę',
    'plan.print': 'Drukuj plan', 'plan.undo': 'Cofnij', 'plan.undone': 'Przywrócono poprzedni plan.', 'plan.changed': 'Plan został zmieniony.', 'plan.estimated': 'szacunek',
    'plan.weatherUnknown': 'Brak danych o pogodzie. Plan B nie jest dostępny.', 'plan.rain': 'Od {time} może padać — mamy plan B', 'plan.rainNoBackup': 'Od {time} może padać, ale API nie zwróciło planu B.', 'plan.toggleB': 'Pokaż plan B', 'plan.planB': 'Wyświetlany jest wariant planu B.',
    'plan.action.closer': 'Coś bliżej', 'plan.action.noEvening': 'Bez wieczoru', 'plan.action.cheaper': 'Taniej', 'plan.action.indoors': 'Tylko pod dachem',
    'plan.value.noLimit': 'bez limitu', 'plan.value.singleDay': 'jeden dzień', 'plan.value.none': 'brak', 'plan.value.yes': 'tak', 'plan.value.no': 'nie', 'plan.value.distance': '{value} km', 'plan.value.minutes': '{value} min', 'plan.value.speed': '{value} km/h',
    'plan.field.generic': 'ustawienie planu', 'plan.field.date': 'data', 'plan.field.dateTo': 'koniec zakresu dat', 'plan.field.from': 'początek godzin', 'plan.field.to': 'koniec godzin', 'plan.field.budget': 'budżet', 'plan.field.interests': 'zainteresowania', 'plan.field.maxKm': 'odległość', 'plan.field.indoor': 'tylko pod dachem', 'plan.field.start': 'punkt startu', 'plan.field.speed': 'tempo', 'plan.field.walk': 'czas dojścia', 'plan.field.access': 'dostępność bez schodów',
    'plan.command.closer': 'bliżej', 'plan.command.noEvening': 'bez wieczoru', 'plan.command.cheaper': 'taniej', 'plan.command.indoor': 'pod dachem', 'plan.command.longer': 'dłużej', 'plan.command.shorter': 'krócej', 'plan.command.swap': 'zamień',
    'plan.suggestion.INCREASE_MAX_KM': 'zwiększ odległość', 'plan.suggestion.REMOVE_BUDGET': 'usuń limit budżetu', 'plan.suggestion.ALLOW_OUTDOOR': 'uwzględnij miejsca na zewnątrz', 'plan.suggestion.LONGER_WINDOW': 'wydłuż dostępne godziny', 'plan.suggestion.OTHER_DAY': 'wybierz inny dzień', 'plan.suggestion.RESTORE_EXCLUDED': 'uwzględnij pominięte pozycje',
    'category.muzyka': 'Muzyka',
    'category.teatr': 'Teatr',
    'category.film': 'Film',
    'category.wystawa': 'Wystawa',
    'category.warsztaty': 'Warsztaty',
    'category.rekodzielo': 'Rękodzieło',
    'category.sport_ruch': 'Sport i ruch',
    'category.spotkania': 'Spotkania',
    'category.rodzina_dzieci': 'Dla dzieci i rodzin',
    'category.wyklad_nauka': 'Wykłady i nauka',
    'category.impreza': 'Impreza',
    'category.miasto_spacer': 'Miasto i spacery',
    'category.inne': 'Inne',
  },

  uk: {
    'app.name': 'Śledź Gdańsk',
    'app.skip': 'Перейти до вмісту',
    'app.newTab': '(відкриється в новій вкладці)',
    'lang.label': 'Мова',
    'footer.disclaimer': 'Проєкт, створений на гакатоні. Це не офіційний сервіс міста Гданськ',
    'footer.map': 'Дані мапи:',
    'osm.attribution': '© OpenStreetMap contributors',

    'start.title': 'Маєте вільний час? Чим займемося сьогодні?',
    'start.textLabel': 'Напишіть, що ви шукаєте',
    'start.placeholder': 'Живу на Заспі, маю вільний час з 12 до 20, хочу витратити максимум 50 злотих, люблю музику і хочу порухатися.',
    'start.textHelp': 'Можна вказати район, години, бюджет та інтереси. День і місце з опису важливіші за вибрані нижче.',
    'start.keys': 'Ctrl+Enter надсилає запит (на Mac — Cmd+Enter).',
    'start.charsLeft': {
      one: 'Залишився {count} символ.',
      few: 'Залишилося {count} символи.',
      many: 'Залишилося {count} символів.',
      other: 'Залишилося {count} символу.',
    },
    'start.submit': 'Показати пропозиції',
    'start.busy': 'Шукаємо…',

    'day.legend': 'Коли?',
    'day.today': 'Сьогодні',
    'day.tomorrow': 'Завтра',
    'day.weekend': 'Вихідні',
    'day.date': 'Дата',
    'day.customLabel': 'Виберіть дату',
    'day.error.empty': 'Вкажіть повну дату.',
    'day.error.past': 'Ця дата вже минула. Виберіть сьогоднішню або пізнішу.',
    'day.rollover': 'Настав новий день. «Сьогодні» — це тепер {day}. Перевірте вибраний день перед пошуком.',
    'day.expired': 'Попередній пошук стосувався часу, який уже минув ({days}). Виберіть новий день. Інші налаштування збережено.',

    'place.legend': 'Звідки вирушаєте?',
    'place.district': 'Район',
    'place.choose': 'Виберіть район',
    'place.loading': 'Завантажуємо список районів…',
    'place.loadError': 'Не вдалося завантажити список районів. Можна скористатися геолокацією або шукати без початкової точки.',
    'place.locate': 'Використати моє місцезнаходження',
    'place.locating': 'Визначаємо місцезнаходження…',
    'place.mine': 'Моє місцезнаходження',
    'place.chosen': 'Вибрано: {place}',
    'place.clear': 'Видалити місцезнаходження',
    'place.privacy': 'Місцезнаходження надсилаємо лише цьому застосунку, щоб обчислити відстані. Зберігаємо його лише в цій вкладці браузера.',
    'place.far': 'Це місце далеко від Гданська, Сопота й Гдині, тож усе може бути далеко.',
    'place.error.denied': 'Браузер не має дозволу на визначення місцезнаходження. Виберіть район зі списку або надайте дозвіл у налаштуваннях браузера.',
    'place.error.unavailable': 'Не вдалося визначити місцезнаходження. Виберіть район зі списку.',
    'place.error.timeout': 'Визначення місцезнаходження тривало надто довго. Виберіть район зі списку або спробуйте ще раз.',
    'place.error.unsupported': 'Цей браузер не підтримує визначення місцезнаходження. Виберіть район зі списку.',
    'place.error.insecure': 'Визначення місцезнаходження працює лише через безпечне з’єднання (https). Виберіть район зі списку.',

    'shortcuts.label': 'Або виберіть готовий запит',
    'shortcuts.near': 'Біля дому, після обіду',
    'shortcuts.free': 'Вечір за 0 злотих',
    'shortcuts.kids': 'З дітьми, коли дощить',
    'shortcuts.people': 'Познайомитися з людьми цього тижня',

    'where.title': 'Звідки вирушаєте?',
    'where.help': 'Так ми зможемо показати відстань і приблизний час пішки.',
    'where.next': 'Далі',
    'where.skip': 'Пропустити',
    'where.back': 'Повернутися до запиту',
    'where.error': 'Спочатку виберіть район. Також можна скористатися геолокацією або пропустити цей крок.',

    'results.title': 'Пропозиції',
    'results.change': 'Змінити запит',
    'results.loading': 'Шукаємо пропозиції…',
    'results.count': {
      one: '{count} пропозиція',
      few: '{count} пропозиції',
      many: '{count} пропозицій',
      other: '{count} пропозиції',
    },
    'results.partial': 'Показуємо {shown} із {total}',
    'results.none': 'Пропозицій немає.',
    'results.layout': 'Вигляд результатів',
    'results.list': 'Список',
    'results.map': 'Мапа',

    'summary.label': 'Ваш запит',
    'summary.days': 'Коли:',
    'summary.time': 'Години:',
    'summary.timeFrom': 'з {from}',
    'summary.timeTo': 'до {to}',
    'summary.start': 'Початкова точка:',
    'summary.noStart': 'не вказано',
    'summary.distance': 'Відстань:',
    'summary.maxKm': 'до {distance} від початкової точки',
    'summary.budget': 'Бюджет:',
    'summary.maxPrice': 'до {amount}',
    'summary.freeOnly': 'лише безкоштовні',
    'summary.interests': 'Інтереси:',
    'summary.needs': 'Потреби:',
    'summary.indoorOnly': 'у приміщенні',
    'summary.stepFree': 'без сходів',
    'summary.slow': 'повільніший темп',

    'notice.notUnderstood': 'Ми не зрозуміли:',
    'notice.unclear': 'Перевірте, чи враховано в результатах:',
    'notice.noDetails': 'В описі не було подробиць, наприклад дня, годин чи інтересів. Шукаємо за вибраним днем і місцем.',
    'notice.noStart': 'Ми не знаємо, звідки ви вирушаєте, тому не застосували умову «біля дому» (до {distance}). Результати можуть бути далеко.',
    'notice.walkLimit': {
      one: 'У цьому списку не враховано обмеження часу пішки (до {count} хвилини). Перевіряйте час для кожної пропозиції.',
      few: 'У цьому списку не враховано обмеження часу пішки (до {count} хвилин). Перевіряйте час для кожної пропозиції.',
      many: 'У цьому списку не враховано обмеження часу пішки (до {count} хвилин). Перевіряйте час для кожної пропозиції.',
      other: 'У цьому списку не враховано обмеження часу пішки (до {count} хвилини). Перевіряйте час для кожної пропозиції.',
    },

    'empty.title': 'За цими налаштуваннями пропозицій немає',
    'empty.hint': 'Можна змінити щось одне й пошукати знову. Ми не знаємо заздалегідь, чи це допоможе.',
    'empty.hintDay': 'Можна перевірити інший день.',
    'empty.endedTitle': 'Вибраний час уже минув',
    'empty.ended': 'Ми шукали на сьогодні, {from}–{to}, але цей час уже минув.',
    'empty.endedHint': 'Можна перевірити решту дня або інший день.',
    'empty.noDataTitle': 'Дані про події ще не завантажено',
    'empty.noData': 'Річ не у вашому запиті. Спробуйте ще раз трохи пізніше.',
    'empty.budget': 'Прибрати обмеження {amount}',
    'empty.distance': 'Збільшити відстань до {distance}',
    'empty.anyDistance': 'Прибрати обмеження відстані',
    'empty.allDay': 'Шукати на весь день',
    'empty.interests': 'Прибрати інтереси',
    'empty.indoor': 'Шукати не лише в приміщенні',
    'empty.nextDay': 'Перевірити: {day}',

    'error.retry': 'Спробувати ще раз',
    'error.title': 'Не вдалося знайти пропозиції',
    'error.parseTitle': 'Не вдалося опрацювати запит',
    'error.kept': 'Ваш запит і налаштування збережено.',
    'error.offline': 'Немає з’єднання з інтернетом. Перевірте з’єднання та спробуйте ще раз.',
    'error.network': 'Не вдалося з’єднатися із застосунком. Перевірте з’єднання та спробуйте ще раз.',
    'error.client': 'Застосунок не прийняв цей запит. Змініть його, наприклад виберіть інший день, або спробуйте ще раз.',
    'error.server': 'Щось не працює з нашого боку. Спробуйте ще раз за хвилину.',

    'fact.when': 'Коли',
    'fact.where': 'Де',
    'fact.price': 'Ціна',
    'fact.distance': 'Відстань',
    'fact.indoor': 'У приміщенні',
    'fact.access': 'Доступність',
    'fact.audience': 'Для кого',
    'fact.phone': 'Телефон',
    'fact.yes': 'так',
    'fact.no': 'ні',
    'fact.noData': 'немає даних',

    'when.startsAt': '{day}, початок о {time}',
    'when.fromTo': 'від: {from}, до: {to}',
    'when.until': 'до: {day}',
    'when.noTime': '{days} (час: немає даних)',
    'when.noTimes': '{days} (години: немає даних)',
    'hours.label': 'Години роботи: {hours}',
    'hours.nextDay': '{hours} наступного дня',

    'price.free': 'безкоштовно',
    'price.from': 'від {amount}',
    'price.upTo': 'до {amount}',
    'price.paidUnknown': 'платно, сума: немає даних',
    'price.raw': 'У джерелі:',

    'distance.walk': 'прибл. {minutes} хв пішки',
    'distance.noStart': 'виберіть початкову точку',
    'distance.short': 'менше ніж {distance}',

    'access.stepFree': 'Без сходів',
    'access.elevator': 'Ліфт',
    'access.accessibleToilet': 'Доступний туалет',
    'access.inductionLoop': 'Індукційна петля',
    'access.not': '{feature}: ні',
    'access.rest': 'інше: немає даних',
    'access.source': 'Джерело даних про доступність',

    'audience.children': 'діти',
    'audience.youth': 'молодь',
    'audience.adults': 'дорослі',
    'audience.seniors': 'літні люди',
    'audience.parents': 'батьки',
    'audience.families': 'родини',

    'card.details': 'Опис',
    'card.source': 'Джерело',
    'card.alsoIn': 'Також у:',
    'card.showOnMap': 'Показати на мапі',
    'card.noPoint': 'Немає розташування на мапі',
    'card.selected': 'Вибрано на мапі',
    'card.backToMarker': 'Повернутися до позначки (Esc)',

    'map.label': 'Мапа пропозицій',
    'map.canvas': 'Мапа. Стрілки пересувають її, а плюс і мінус змінюють масштаб.',
    'map.help': 'Enter або пробіл вибирає позначку. Esc закриває віконце, а з картки повертає до позначки.',
    'map.skip': 'Пропустити мапу',
    'map.jump': 'Перейти до мапи',
    'map.loading': 'Завантажуємо мапу…',
    'map.loadError': 'Не вдалося завантажити мапу. Уся інформація є у списку.',
    'map.tileError': 'Не вдалося завантажити зображення мапи. Позначки та список працюють.',
    'map.noCentre': 'Немає даних, щоб показати мапу. Уся інформація є у списку.',
    'map.zoomIn': 'Наблизити',
    'map.zoomOut': 'Віддалити',
    'map.startAt': 'Початкова точка: {place}',
    'map.eventsHere': {
      one: '{count} подія тут',
      few: '{count} події тут',
      many: '{count} подій тут',
      other: '{count} події тут',
    },
    'map.itemsHere': {
      one: '{count} пропозиція тут',
      few: '{count} пропозиції тут',
      many: '{count} пропозицій тут',
      other: '{count} пропозиції тут',
    },
    'map.showInList': 'Показати у списку',
    'map.close': 'Закрити',

// Menu główne: ui/menu.js. Krótkie nazwy są na ekrany węższe niż 380 px.
    'menu.label': 'Головне меню',
    'menu.ai': 'ШІ',
    'menu.home': 'Головна',
    'menu.profile': 'Профіль',
    'menu.calendar': 'Календар',
    'menu.calendarShort': 'Події',
    'menu.settings': 'Опції',
    'menu.settingsShort': 'Опції',

    // Wspólne dla stron w przygotowaniu: ui/pages/pageShell.js.
    'page.notice': 'Ця сторінка ще готується.',
    'page.back': 'Повернутися на головну',

    // Strona AI: ui/pages/aiPage.js. Tu dodawaj klucze „ai.…”.
    'ai.disabled': 'Голосовий асистент ще не ввімкнений на цьому сервері. Решта застосунку працює без нього.',
    'ai.start': 'Поговорити',
    'ai.stop': 'Завершити',
    'ai.status.idle': 'Розмова не триває.',
    'ai.status.connecting': 'Підключаюся до асистента…',
    'ai.status.listening': 'Слухаю.',
    'ai.status.speaking': 'Асистент говорить.',
    'ai.error.microphone': 'Немає доступу до мікрофона. Дозвольте мікрофон у браузері та спробуйте ще раз.',
    'ai.error.sdk': 'Не вдалося завантажити асистента. Оновіть сторінку та спробуйте ще раз.',
    'ai.error.connection': 'Не вдалося підключитися до асистента. Спробуйте ще раз за мить.',
    'ai.error.dictation': 'Цей браузер не підтримує голосове диктування. Напишіть повідомлення в текстовому полі.',
    'ai.transcript': 'Субтитри',
    'ai.you': 'Ви',
    'ai.agent': 'Асистент',
    'ai.textLabel': 'Напишіть замість того, щоб говорити',
    'ai.placeholder': 'Напишіть щось…',
    'ai.send': 'Надіслати',
    'ai.showConversation': 'Показати розмову',
    'ai.barLabel': 'Розмова з асистентом',
    'ai.interacting': 'Ви в процесі взаємодії з асистентом',
    'ai.tagline': 'Інспектор Оселедець – зі мною не занудьгуєш',
    'ai.prompt1': 'Скільки тобі років?',
    'ai.prompt2': 'Що б ти хотів сьогодні поробити?',
    'ai.prompt3': 'У які години ти вільний і скільки часу хочеш на це приділити?',
    'ai.talkLead': 'А може краще розкажи?',
    'ai.scrollHistory': 'Прокрутіть угору, щоб побачити попередні повідомлення',
    'ai.proposal.map': 'Хочеш перейти на мапу, щоб я показав, як туди дістатися?',
    'ai.proposal.mapItem': 'Хочеш перейти на мапу для «{title}», щоб я показав, як туди дістатися?',
    'ai.proposal.list': 'Маю пропозиції. Хочеш перейти до списку результатів?',
    'ai.proposal.plan': 'План дня готовий. Хочеш перейти до вигляду плану?',
    'ai.proposal.openMap': 'Перейти на мапу',
    'ai.proposal.openList': 'Відкрити список',
    'ai.proposal.openPlan': 'Відкрити план',
    'ai.proposal.stay': 'Залишитися в розмові',

    // Strona profilu: ui/pages/profilePage.js. Tu dodawaj klucze „profile.…”.
    'profile.title': 'Ваш профіль',
    'profile.text': 'Тут будуть уподобання, які допоможуть фільтрувати пропозиції на головній сторінці.',

    // Strona kalendarza: ui/pages/calendarPage.js. Tu dodawaj klucze „calendar.…”.
    'calendar.title': 'Календар',
    'calendar.text': 'Тут будуть збережені події.',

    // Strona ustawień: ui/pages/settingsPage.js. Tu dodawaj klucze „settings.…”.
    'settings.title': 'Налаштування',
    'settings.text': 'Тут будуть налаштування застосунку.',

    // Przyciski na ekranie wyników: ui/resultsView.js i ui/calendarButton.js.
    'results.askAi': 'Запитати ШІ',
    'saving.add': 'Додати до календаря',
    'saving.notReady': 'Календар ще готується. Нічого не збережено.',
    'saving.selectFirst': 'У готовому календарі спочатку треба буде вибрати подію.',
    'saving.open': 'Відкрити календар',
    'saving.close': 'Закрити',

    'plan.tab': 'План дня', 'plan.title': 'План дня', 'plan.date': 'Дата плану', 'plan.mapNote': 'Схема, не точний маршрут', 'plan.mapStop': 'Зупинка', 'plan.mainPlan': 'Повернутися до плану дня', 'plan.build': 'Скласти план', 'plan.empty': 'План ще не складено.',
    'plan.changes': 'Опис змін', 'plan.warnings': 'Застереження плану', 'plan.weatherSummary': 'Прогноз охоплює {count} годин.',
    'plan.totalWithUnknown': 'Разом: {amount} + позицій без зазначеної ціни: {count}', 'plan.emptyHint': 'Змініть умови та спробуйте ще раз.',
    'plan.noCoordinates': 'У показаних пропозиціях немає координат. Без них планувальник не може скласти маршрут.',
    'plan.stopNumber': 'Зупинка {number}', 'plan.flexibleTime': 'Запропонований час відвідування в години роботи.', 'plan.mealBreak': 'Перерва на їжу',
    'plan.segment': '{mode} · близько {minutes} хв', 'plan.forecastLabel': 'Прогноз погоди на години плану', 'plan.forecastHour': '{time}: {temperature}; імовірність опадів: {probability}',
    'plan.temperature': '{value} градусів Цельсія', 'plan.probability': '{value} відсотків',
    'plan.warning.generic': 'У плані є застереження.', 'plan.warning.noStart': 'Немає початкової точки; обмеження відстані не діє.', 'plan.warning.noStartDistance': 'Немає початкової точки; задане обмеження відстані не діє.', 'plan.warning.dayChosen': 'План складено на {date} з вибраного періоду.',
    'plan.warning.interests': 'Немає збігів за інтересами: {interests}.', 'plan.warning.otherInterests': 'Додано позиції поза вибраними інтересами: {count}.', 'plan.warning.price': 'Ціну не вказано для позицій: {count}.',
    'plan.warning.access': 'Безбар’єрність не підтверджена для позицій: {count}.', 'plan.warning.weather': 'Немає даних про погоду; план Б недоступний.', 'plan.warning.indoor': 'Усі вибрані місця в приміщенні.',
    'plan.warning.noIndoor': 'Немає альтернативи в приміщенні.', 'plan.warning.outdoorTravel': 'Ділянки надворі: {count}.', 'plan.warning.empty': 'План порожній.', 'plan.warning.emptySuggestions': 'Можна спробувати: {suggestions}.',
    'plan.change.generic': 'План змінено.', 'plan.change.unknown': 'Не вдалося розпізнати команду.', 'plan.change.negated': 'Заперечену команду пропущено.', 'plan.change.conflict': 'Команди суперечили одна одній.', 'plan.change.skipped': 'Деякі команди не вдалося застосувати.',
    'plan.change.parameter': 'Змінено налаштування {field}: {before} → {after}.', 'plan.change.alreadySet': 'Це налаштування вже діє: {field} ({value}).', 'plan.change.limit': 'Більше не можна змінювати: {field} ({value}).', 'plan.change.needsStart': 'Для цієї зміни потрібна початкова точка.', 'plan.change.evening': 'Не можна скоротити вечірнє вікно, яке починається о {from}.', 'plan.change.alreadyFree': 'У плані вже лише безкоштовні позиції.', 'plan.change.cannotCheaper': 'Не знайшли дешевшого плану (відома сума: {cost}).',
    'plan.change.itemRequired': 'Виберіть позицію для зміни.', 'plan.change.notFound': 'Позицію не знайдено.', 'plan.change.unavailable': 'Ця позиція більше недоступна: {title}.', 'plan.change.replaced': '«{removed}» замінено на «{added}».', 'plan.change.noReplacement': 'Не знайдено заміну для «{title}».', 'plan.change.removed': 'Позицію видалено: {title}.', 'plan.change.added': 'Додано позицію: {title}.', 'plan.change.time': 'Змінено час «{title}»: {before} → {after}.', 'plan.change.unchanged': 'План не змінився.',
    'plan.liveChange': 'План змінено: {message}',
    'plan.loading': 'Складаємо план…', 'plan.error': 'Не вдалося завантажити план.', 'plan.retry': 'Спробувати ще раз',
    'plan.source': 'Джерело', 'plan.replace': 'Не підходить? Замінити', 'plan.walk': 'Пішки', 'plan.transit': 'Транспортом', 'plan.break': 'Перерва', 'plan.route': 'Показати маршрут',
    'plan.print': 'Друкувати план', 'plan.undo': 'Скасувати', 'plan.undone': 'Попередній план відновлено.', 'plan.changed': 'План змінено.', 'plan.estimated': 'оцінка',
    'plan.weatherUnknown': 'Немає даних про погоду. Запасний план недоступний.', 'plan.rain': 'З {time} може дощити — є план Б', 'plan.rainNoBackup': 'З {time} може дощити, але API не надало план Б.', 'plan.toggleB': 'Показати план Б', 'plan.planB': 'Показано запасний план.',
    'plan.action.closer': 'Щось ближче', 'plan.action.noEvening': 'Без вечора', 'plan.action.cheaper': 'Дешевше', 'plan.action.indoors': 'Лише в приміщенні',
    'plan.value.noLimit': 'без обмеження', 'plan.value.singleDay': 'один день', 'plan.value.none': 'немає', 'plan.value.yes': 'так', 'plan.value.no': 'ні', 'plan.value.distance': '{value} км', 'plan.value.minutes': '{value} хв', 'plan.value.speed': '{value} км/год',
    'plan.field.generic': 'налаштування плану', 'plan.field.date': 'дата', 'plan.field.dateTo': 'кінець періоду', 'plan.field.from': 'початок часу', 'plan.field.to': 'кінець часу', 'plan.field.budget': 'бюджет', 'plan.field.interests': 'інтереси', 'plan.field.maxKm': 'відстань', 'plan.field.indoor': 'лише в приміщенні', 'plan.field.start': 'початкова точка', 'plan.field.speed': 'темп ходьби', 'plan.field.walk': 'час пішки', 'plan.field.access': 'доступ без сходів',
    'plan.command.closer': 'ближче', 'plan.command.noEvening': 'без вечора', 'plan.command.cheaper': 'дешевше', 'plan.command.indoor': 'у приміщенні', 'plan.command.longer': 'довше', 'plan.command.shorter': 'коротше', 'plan.command.swap': 'заміни',
    'plan.suggestion.INCREASE_MAX_KM': 'збільшити відстань', 'plan.suggestion.REMOVE_BUDGET': 'зняти обмеження бюджету', 'plan.suggestion.ALLOW_OUTDOOR': 'додати місця надворі', 'plan.suggestion.LONGER_WINDOW': 'збільшити доступний час', 'plan.suggestion.OTHER_DAY': 'вибрати інший день', 'plan.suggestion.RESTORE_EXCLUDED': 'повернути пропущені позиції',
    'category.muzyka': 'Музика',
    'category.teatr': 'Театр',
    'category.film': 'Кіно',
    'category.wystawa': 'Виставка',
    'category.warsztaty': 'Майстер-класи',
    'category.rekodzielo': 'Рукоділля',
    'category.sport_ruch': 'Спорт і рух',
    'category.spotkania': 'Зустрічі',
    'category.rodzina_dzieci': 'Для дітей і родин',
    'category.wyklad_nauka': 'Лекції та наука',
    'category.impreza': 'Свята й вечірки',
    'category.miasto_spacer': 'Місто і прогулянки',
    'category.inne': 'Інше',
  },

  en: {
    'app.name': 'Śledź Gdańsk',
    'app.skip': 'Skip to content',
    'app.newTab': '(opens in a new tab)',
    'lang.label': 'Language',
    'footer.disclaimer': 'A hackathon project. This is not an official City of Gdańsk service',
    'footer.map': 'Map data:',
    'osm.attribution': '© OpenStreetMap contributors',

    'start.title': 'Got some free time? What shall we do today?',
    'start.textLabel': 'Tell us what you’re looking for',
    'start.placeholder': 'I live in Zaspa, I’m free from 12 to 20, I want to spend up to 50 zł, I like music and I’d like some exercise.',
    'start.textHelp': 'You can mention a district, times, a budget and interests. A day or place in your text takes priority over the ones chosen below.',
    'start.keys': 'Press Ctrl+Enter to search (Cmd+Enter on a Mac).',
    'start.charsLeft': {
      one: '{count} character left.',
      other: '{count} characters left.',
    },
    'start.submit': 'Show suggestions',
    'start.busy': 'Searching…',

    'day.legend': 'When?',
    'day.today': 'Today',
    'day.tomorrow': 'Tomorrow',
    'day.weekend': 'Weekend',
    'day.date': 'Date',
    'day.customLabel': 'Choose a date',
    'day.error.empty': 'Enter a full date.',
    'day.error.past': 'This date has passed. Choose today or a later date.',
    'day.rollover': 'It’s a new day. “Today” is now {day}. Check the chosen day before you search.',
    'day.expired': 'Your last search was for a time that has passed ({days}). Choose a new day. Your other settings have been kept.',

    'place.legend': 'Where are you starting from?',
    'place.district': 'District',
    'place.choose': 'Choose a district',
    'place.loading': 'Loading the list of districts…',
    'place.loadError': 'We couldn’t load the list of districts. You can use your location or search without a starting point.',
    'place.locate': 'Use my location',
    'place.locating': 'Finding your location…',
    'place.mine': 'My location',
    'place.chosen': 'Chosen: {place}',
    'place.clear': 'Remove location',
    'place.privacy': 'Your location is sent only to this app, to calculate distances. It’s kept only in this browser tab.',
    'place.far': 'This location is far from the Tricity area, so everything may be far away.',
    'place.error.denied': 'Your browser doesn’t have permission to use your location. Choose a district from the list or allow access in your browser settings.',
    'place.error.unavailable': 'We couldn’t find your location. Choose a district from the list.',
    'place.error.timeout': 'Finding your location took too long. Choose a district from the list or try again.',
    'place.error.unsupported': 'This browser doesn’t support location. Choose a district from the list.',
    'place.error.insecure': 'Location works only over a secure connection (https). Choose a district from the list.',

    'shortcuts.label': 'Or choose a ready-made question',
    'shortcuts.near': 'Close to home, in the afternoon',
    'shortcuts.free': 'An evening for 0 zł',
    'shortcuts.kids': 'With children when it rains',
    'shortcuts.people': 'Meet people this week',

    'where.title': 'Where are you starting from?',
    'where.help': 'This lets us show distances and approximate walking times.',
    'where.next': 'Continue',
    'where.skip': 'Skip',
    'where.back': 'Back to the question',
    'where.error': 'Choose a district first. You can also use your location or skip this step.',

    'results.title': 'Suggestions',
    'results.change': 'Change the question',
    'results.loading': 'Looking for suggestions…',
    'results.count': {
      one: '{count} suggestion',
      other: '{count} suggestions',
    },
    'results.partial': 'Showing {shown} of {total}',
    'results.none': 'No suggestions.',
    'results.layout': 'Results view',
    'results.list': 'List',
    'results.map': 'Map',

    'summary.label': 'Your question',
    'summary.days': 'When:',
    'summary.time': 'Time:',
    'summary.timeFrom': 'from {from}',
    'summary.timeTo': 'until {to}',
    'summary.start': 'Starting point:',
    'summary.noStart': 'not given',
    'summary.distance': 'Distance:',
    'summary.maxKm': 'up to {distance} from the start',
    'summary.budget': 'Budget:',
    'summary.maxPrice': 'up to {amount}',
    'summary.freeOnly': 'free only',
    'summary.interests': 'Interests:',
    'summary.needs': 'Needs:',
    'summary.indoorOnly': 'indoors',
    'summary.stepFree': 'step-free',
    'summary.slow': 'slower pace',

    'notice.notUnderstood': 'We didn’t understand:',
    'notice.unclear': 'Check whether the results take this into account:',
    'notice.noDetails': 'Your text had no details such as a day, times or interests. We’re using the day and place you chose.',
    'notice.noStart': 'We don’t know your starting point, so we couldn’t apply “close to home” (up to {distance}). Results may be far away.',
    'notice.walkLimit': {
      one: 'This list doesn’t apply your walking limit (up to {count} minute). Check the walking time for each suggestion.',
      other: 'This list doesn’t apply your walking limit (up to {count} minutes). Check the walking time for each suggestion.',
    },

    'empty.title': 'No suggestions for these settings',
    'empty.hint': 'You can change one thing and search again. We can’t tell in advance whether it will help.',
    'empty.hintDay': 'You can check another day.',
    'empty.endedTitle': 'The chosen time has passed',
    'empty.ended': 'We searched today from {from} to {to}, but that time has passed.',
    'empty.endedHint': 'You can check the rest of the day or another day.',
    'empty.noDataTitle': 'Event data hasn’t been loaded yet',
    'empty.noData': 'This isn’t because of your question. Please try again later.',
    'empty.budget': 'Remove the {amount} limit',
    'empty.distance': 'Increase the distance to {distance}',
    'empty.anyDistance': 'Remove the distance limit',
    'empty.allDay': 'Search the whole day',
    'empty.interests': 'Remove interests',
    'empty.indoor': 'Don’t limit to indoor places',
    'empty.nextDay': 'Check {day}',

    'error.retry': 'Try again',
    'error.title': 'We couldn’t search for suggestions',
    'error.parseTitle': 'We couldn’t read your question',
    'error.kept': 'Your question and settings have been kept.',
    'error.offline': 'You’re offline. Check your connection and try again.',
    'error.network': 'We couldn’t connect to the app. Check your connection and try again.',
    'error.client': 'The app couldn’t accept this question. Change it, for example by choosing another day, or try again.',
    'error.server': 'Something isn’t working on our side. Try again in a moment.',

    'fact.when': 'When',
    'fact.where': 'Where',
    'fact.price': 'Price',
    'fact.distance': 'Distance',
    'fact.indoor': 'Indoors',
    'fact.access': 'Accessibility',
    'fact.audience': 'For',
    'fact.phone': 'Phone',
    'fact.yes': 'yes',
    'fact.no': 'no',
    'fact.noData': 'no data',

    'when.startsAt': '{day}, starts at {time}',
    'when.fromTo': 'from: {from}, until: {to}',
    'when.until': 'until: {day}',
    'when.noTime': '{days} (time: no data)',
    'when.noTimes': '{days} (times: no data)',
    'hours.label': 'Opening hours: {hours}',
    'hours.nextDay': '{hours} the next day',

    'price.free': 'free',
    'price.from': 'from {amount}',
    'price.upTo': 'up to {amount}',
    'price.paidUnknown': 'paid, amount: no data',
    'price.raw': 'In the source:',

    'distance.walk': 'about {minutes} min on foot',
    'distance.noStart': 'choose a starting point',
    'distance.short': 'less than {distance}',

    'access.stepFree': 'Step-free',
    'access.elevator': 'Lift',
    'access.accessibleToilet': 'Accessible toilet',
    'access.inductionLoop': 'Induction loop',
    'access.not': '{feature}: no',
    'access.rest': 'others: no data',
    'access.source': 'Source of accessibility data',

    'audience.children': 'children',
    'audience.youth': 'young people',
    'audience.adults': 'adults',
    'audience.seniors': 'older people',
    'audience.parents': 'parents',
    'audience.families': 'families',

    'card.details': 'Description',
    'card.source': 'Source',
    'card.alsoIn': 'Also in:',
    'card.showOnMap': 'Show on map',
    'card.noPoint': 'No map location',
    'card.selected': 'Selected on the map',
    'card.backToMarker': 'Back to the marker (Esc)',

    'map.label': 'Map of suggestions',
    'map.canvas': 'Map. Use the arrow keys to move it, and plus and minus to zoom.',
    'map.help': 'Enter or Space selects a marker. Esc closes a pop-up, or returns from a card to its marker.',
    'map.skip': 'Skip the map',
    'map.jump': 'Go to the map',
    'map.loading': 'Loading the map…',
    'map.loadError': 'We couldn’t load the map. All the information is in the list.',
    'map.tileError': 'We couldn’t load the map images. The markers and the list still work.',
    'map.noCentre': 'We don’t have the data needed to position the map. All the information is in the list.',
    'map.zoomIn': 'Zoom in',
    'map.zoomOut': 'Zoom out',
    'map.startAt': 'Start: {place}',
    'map.eventsHere': {
      one: '{count} event here',
      other: '{count} events here',
    },
    'map.itemsHere': {
      one: '{count} suggestion here',
      other: '{count} suggestions here',
    },
    'map.showInList': 'Show in list',
    'map.close': 'Close',

// Menu główne: ui/menu.js. Krótkie nazwy są na ekrany węższe niż 380 px.
    'menu.label': 'Main menu',
    'menu.ai': 'AI',
    'menu.home': 'Home',
    'menu.profile': 'Profile',
    'menu.calendar': 'Calendar',
    'menu.calendarShort': 'Dates',
    'menu.settings': 'Settings',
    'menu.settingsShort': 'Settings',

    // Wspólne dla stron w przygotowaniu: ui/pages/pageShell.js.
    'page.notice': 'This page is still being built.',
    'page.back': 'Back to home',

    // Strona AI: ui/pages/aiPage.js. Tu dodawaj klucze „ai.…”.
    'ai.disabled': 'The voice assistant is not enabled on this server yet. The rest of the app works without it.',
    'ai.start': 'Talk',
    'ai.stop': 'End',
    'ai.status.idle': 'No conversation in progress.',
    'ai.status.connecting': 'Connecting to the assistant…',
    'ai.status.listening': 'Listening.',
    'ai.status.speaking': 'The assistant is speaking.',
    'ai.error.microphone': 'No microphone access. Allow the microphone in your browser and try again.',
    'ai.error.sdk': 'Could not load the assistant. Refresh the page and try again.',
    'ai.error.connection': 'Could not connect to the assistant. Try again in a moment.',
    'ai.error.dictation': 'This browser does not support voice dictation. Type your message in the text field.',
    'ai.transcript': 'Captions',
    'ai.you': 'You',
    'ai.agent': 'Assistant',
    'ai.textLabel': 'Type instead of speaking',
    'ai.placeholder': 'Write something…',
    'ai.send': 'Send',
    'ai.showConversation': 'Show conversation',
    'ai.barLabel': 'Conversation with the assistant',
    'ai.interacting': 'You are interacting with the assistant',
    'ai.tagline': 'Inspector Herring – you won’t get bored with me',
    'ai.prompt1': 'How old are you?',
    'ai.prompt2': 'What would you like to do today?',
    'ai.prompt3': 'What hours are you available and how long do you want to spend?',
    'ai.talkLead': 'Or maybe just tell me?',
    'ai.scrollHistory': 'Scroll up to see earlier messages',
    'ai.proposal.map': 'Would you like to switch to the map so I can show you how to get there?',
    'ai.proposal.mapItem': 'Would you like to switch to the map for “{title}” so I can show you how to get there?',
    'ai.proposal.list': 'I have suggestions. Would you like to switch to the results list?',
    'ai.proposal.plan': 'The day plan is ready. Would you like to switch to the plan view?',
    'ai.proposal.openMap': 'Switch to map',
    'ai.proposal.openList': 'Open list',
    'ai.proposal.openPlan': 'Open plan',
    'ai.proposal.stay': 'Stay in chat',

    // Strona profilu: ui/pages/profilePage.js. Tu dodawaj klucze „profile.…”.
    'profile.title': 'Your profile',
    'profile.text': 'This will be the place for preferences that help filter the suggestions on the home page.',

    // Strona kalendarza: ui/pages/calendarPage.js. Tu dodawaj klucze „calendar.…”.
    'calendar.title': 'Calendar',
    'calendar.text': 'This will be the place for your saved events.',

    // Strona ustawień: ui/pages/settingsPage.js. Tu dodawaj klucze „settings.…”.
    'settings.title': 'Settings',
    'settings.text': 'This will be the place for the app’s settings.',

    // Przyciski na ekranie wyników: ui/resultsView.js i ui/calendarButton.js.
    'results.askAi': 'Ask AI',
    'saving.add': 'Add to calendar',
    'saving.notReady': 'The calendar is still being built. Nothing was saved.',
    'saving.selectFirst': 'Once it’s ready, you’ll need to select an event first.',
    'saving.open': 'Open calendar',
    'saving.close': 'Close',

    'plan.tab': 'Day plan', 'plan.title': 'Day plan', 'plan.date': 'Plan date', 'plan.mapNote': 'Schematic, not an exact route', 'plan.mapStop': 'Stop', 'plan.mainPlan': 'Return to day plan', 'plan.build': 'Build a plan', 'plan.empty': 'A plan has not been built yet.',
    'plan.changes': 'Changes', 'plan.warnings': 'Plan warnings', 'plan.weatherSummary': 'The forecast covers {count} hours.',
    'plan.totalWithUnknown': 'Total: {amount} + {count} items without a listed price', 'plan.emptyHint': 'Change the criteria and try again.',
    'plan.noCoordinates': 'The shown suggestions have no coordinates. Without them, the planner cannot create a route.',
    'plan.stopNumber': 'Stop {number}', 'plan.flexibleTime': 'Suggested visit time within opening hours.', 'plan.mealBreak': 'Meal break',
    'plan.segment': '{mode} · about {minutes} min', 'plan.forecastLabel': 'Weather forecast for plan hours', 'plan.forecastHour': '{time}: {temperature}; precipitation probability: {probability}',
    'plan.temperature': '{value}°C', 'plan.probability': '{value}%',
    'plan.warning.generic': 'The plan has a warning.', 'plan.warning.noStart': 'No starting point; the distance limit is not applied.', 'plan.warning.noStartDistance': 'No starting point; the selected distance limit is not applied.', 'plan.warning.dayChosen': 'The plan uses {date} from the selected date range.',
    'plan.warning.interests': 'No matches for these interests: {interests}.', 'plan.warning.otherInterests': 'Stops outside the selected interests were added: {count}.', 'plan.warning.price': 'No price is listed for {count} stops.',
    'plan.warning.access': 'Step-free access is unconfirmed for {count} stops.', 'plan.warning.weather': 'Weather data is unavailable; no backup plan can be prepared.', 'plan.warning.indoor': 'All selected places are indoors.',
    'plan.warning.noIndoor': 'No indoor alternative is available.', 'plan.warning.outdoorTravel': 'Outdoor legs: {count}.', 'plan.warning.empty': 'The plan is empty.', 'plan.warning.emptySuggestions': 'You can try: {suggestions}.',
    'plan.change.generic': 'The plan was changed.', 'plan.change.unknown': 'The command was not understood.', 'plan.change.negated': 'A negated command was skipped.', 'plan.change.conflict': 'The commands conflicted.', 'plan.change.skipped': 'Some commands could not be applied.',
    'plan.change.parameter': 'Changed {field}: {before} → {after}.', 'plan.change.alreadySet': 'This setting is already active: {field} ({value}).', 'plan.change.limit': 'This setting cannot be changed further: {field} ({value}).', 'plan.change.needsStart': 'This change needs a starting point.', 'plan.change.evening': 'This evening window starting at {from} cannot be shortened.', 'plan.change.alreadyFree': 'The plan already includes only free stops.', 'plan.change.cannotCheaper': 'No cheaper plan was found (known total: {cost}).',
    'plan.change.itemRequired': 'Choose a stop to change.', 'plan.change.notFound': 'The stop was not found.', 'plan.change.unavailable': 'This stop is no longer available: {title}.', 'plan.change.replaced': 'Replaced “{removed}” with “{added}”.', 'plan.change.noReplacement': 'No replacement was found for “{title}”.', 'plan.change.removed': 'Removed stop: {title}.', 'plan.change.added': 'Added stop: {title}.', 'plan.change.time': 'Changed the time for “{title}”: {before} → {after}.', 'plan.change.unchanged': 'The plan did not change.',
    'plan.liveChange': 'Plan changed: {message}',
    'plan.loading': 'Building your plan…', 'plan.error': 'Could not load the plan.', 'plan.retry': 'Try again',
    'plan.source': 'Source', 'plan.replace': 'Not suitable? Replace', 'plan.walk': 'Walking', 'plan.transit': 'Transit', 'plan.break': 'Break', 'plan.route': 'Show route',
    'plan.print': 'Print plan', 'plan.undo': 'Undo', 'plan.undone': 'Previous plan restored.', 'plan.changed': 'Plan updated.', 'plan.estimated': 'estimate',
    'plan.weatherUnknown': 'Weather data is unavailable. No backup plan is available.', 'plan.rain': 'Rain possible from {time} — a backup plan is available', 'plan.rainNoBackup': 'Rain possible from {time}, but the API did not return a backup plan.', 'plan.toggleB': 'Show backup plan', 'plan.planB': 'Backup plan selected.',
    'plan.action.closer': 'Somewhere closer', 'plan.action.noEvening': 'No evening', 'plan.action.cheaper': 'Cheaper', 'plan.action.indoors': 'Indoors only',
    'plan.value.noLimit': 'no limit', 'plan.value.singleDay': 'one day', 'plan.value.none': 'none', 'plan.value.yes': 'yes', 'plan.value.no': 'no', 'plan.value.distance': '{value} km', 'plan.value.minutes': '{value} min', 'plan.value.speed': '{value} km/h',
    'plan.field.generic': 'plan setting', 'plan.field.date': 'date', 'plan.field.dateTo': 'end date', 'plan.field.from': 'start time', 'plan.field.to': 'end time', 'plan.field.budget': 'budget', 'plan.field.interests': 'interests', 'plan.field.maxKm': 'distance', 'plan.field.indoor': 'indoors only', 'plan.field.start': 'starting point', 'plan.field.speed': 'walking pace', 'plan.field.walk': 'walking time', 'plan.field.access': 'step-free access',
    'plan.command.closer': 'closer', 'plan.command.noEvening': 'no evening', 'plan.command.cheaper': 'cheaper', 'plan.command.indoor': 'indoors', 'plan.command.longer': 'longer', 'plan.command.shorter': 'shorter', 'plan.command.swap': 'replace',
    'plan.suggestion.INCREASE_MAX_KM': 'increase the distance', 'plan.suggestion.REMOVE_BUDGET': 'remove the budget limit', 'plan.suggestion.ALLOW_OUTDOOR': 'include outdoor places', 'plan.suggestion.LONGER_WINDOW': 'extend the available time', 'plan.suggestion.OTHER_DAY': 'choose another day', 'plan.suggestion.RESTORE_EXCLUDED': 'include skipped stops again',
    'category.muzyka': 'Music',
    'category.teatr': 'Theatre',
    'category.film': 'Film',
    'category.wystawa': 'Exhibition',
    'category.warsztaty': 'Workshops',
    'category.rekodzielo': 'Crafts',
    'category.sport_ruch': 'Sport and movement',
    'category.spotkania': 'Meetups',
    'category.rodzina_dzieci': 'Children and families',
    'category.wyklad_nauka': 'Talks and science',
    'category.impreza': 'Festivities',
    'category.miasto_spacer': 'City and walks',
    'category.inne': 'Other',
  },
};

/** @param {string} lang @returns {string} pełny kod dla `Intl` */
export function localeOf(lang) {
  return LOCALES[lang] ?? LOCALES[DEFAULT_LANGUAGE];
}

/** @param {number} value @param {string} lang @returns {string} */
export function formatNumber(value, lang) {
  return new Intl.NumberFormat(localeOf(lang)).format(value);
}

/**
 * Kwota w złotych: „20 zł” po polsku i ukraińsku, „PLN 20” po angielsku. Grosze pokazujemy
 * tylko wtedy, gdy są.
 * @param {number} amount @param {string} lang @returns {string}
 */
export function formatPrice(amount, lang) {
  return priceFormat(lang, [amount]).format(amount);
}

/** Przedział cen, np. „15–22 zł”. @param {number} from @param {number} to @param {string} lang */
export function formatPriceRange(from, to, lang) {
  return priceFormat(lang, [from, to]).formatRange(from, to);
}

function priceFormat(lang, amounts) {
  return new Intl.NumberFormat(localeOf(lang), {
    style: 'currency',
    currency: 'PLN',
    currencyDisplay: lang === 'en' ? 'symbol' : 'narrowSymbol',
    minimumFractionDigits: amounts.every(Number.isInteger) ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Odległość z dokładnością do 0,1 km. Mniejszej nie zaokrąglamy do mylącego „0 km”.
 * @param {number} km @param {string} lang @returns {string}
 */
export function formatKm(km, lang) {
  const format = new Intl.NumberFormat(localeOf(lang), {
    style: 'unit', unit: 'kilometer', maximumFractionDigits: 1,
  });
  return km < 0.1 ? translate(lang, 'distance.short', { distance: format.format(0.1) }) : format.format(km);
}

/**
 * Tłumaczy klucz w podanym języku.
 * @param {string} lang
 * @param {string} key
 * @param {Record<string, string | number>} [params]
 * @returns {string}
 */
export function translate(lang, key, params = {}) {
  const dictionary = messages[lang] ?? messages[DEFAULT_LANGUAGE];
  const entry = Object.hasOwn(dictionary, key) ? dictionary[key] : undefined;
  const text = typeof entry === 'object'
    ? entry[new Intl.PluralRules(localeOf(lang)).select(params.count)]
    : entry;
  if (text === undefined) return `⟦${key}⟧`;

  return text.replace(/\{(\w+)\}/g, (_, name) => {
    if (!Object.hasOwn(params, name)) return `⟦${name}⟧`;
    const value = params[name];
    return typeof value === 'number' ? formatNumber(value, lang) : value;
  });
}

let currentLanguage = DEFAULT_LANGUAGE;

/** @returns {string} bieżący język interfejsu */
export function getLanguage() {
  return currentLanguage;
}

/** Zmienia tylko język w pamięci. Stronę odświeża `switchLanguage` z `app.js`. @param {string} lang */
export function setLanguage(lang) {
  currentLanguage = LANGUAGES.includes(lang) ? lang : DEFAULT_LANGUAGE;
}

/** Tłumaczy klucz na bieżący język. @param {string} key @param {Record<string, string | number>} [params] */
export function t(key, params) {
  return translate(currentLanguage, key, params);
}
