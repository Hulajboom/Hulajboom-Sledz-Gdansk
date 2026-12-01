# Przekazanie pracy

Stan sprawdzony: 1 grudnia 2026. Źródłem prawdy jest gałąź main.

## W skrócie

- Ostatni scalony PR: [#24](https://github.com/Hulajboom/Aplikacja/pull/24), commit b93cbc7769d429c5f7645c4a52877fca357d58b3.
- Podczas przeglądu nie było otwartych PR-ów.
- Otwarte Issues: [#4](https://github.com/Hulajboom/Aplikacja/issues/4) (WBPG/współrzędne), [#23](https://github.com/Hulajboom/Aplikacja/issues/23) (asystent), [#25](https://github.com/Hulajboom/Aplikacja/issues/25) (plan, mapa i przegląd gałęzi Michała). [#12](https://github.com/Hulajboom/Aplikacja/issues/12) jest zamknięte jako archiwalny notatnik; jego aktywne tematy są przeniesione do tych zgłoszeń.
- Kod planu dnia jest w main, ale dane miejsc na main nie mają współrzędnych: data/venues.json jest puste. Z tego powodu planu z prawdziwymi danymi nie da się obecnie zweryfikować w UI.
- Michał zgłosił w #25 gałąź michu/dokonczenie: porównanie GitHuba pokazuje 2 własne commity i 30 zmienionych plików. Gałąź rozeszła się z main po późniejszych zmianach dokumentacji; przed PR-em trzeba odświeżyć porównanie i zsynchronizować ją z aktualnym main. W gałęzi jest 12/12 miejsc z punktami i źródłami oraz 63/76 rekordów wydarzeń ze współrzędnymi; 13 rekordów nadal ich nie ma. Gałąź zawiera też szkice Profilu, Kalendarza i Ustawień. Michał raportuje 555/555 testów i czysty lint; w tej sesji nie było niezależnego statusu CI. To nie jest część main i nie ma dla tego otwartego PR-u; wymaga przeglądu oraz decyzji Michała o scaleniu.

## Co działa na main

- Wyszukiwanie i mapa dla danych IKM, NCK i GAK; snapshot z 1.12.2026 zawiera 76 rekordów źródłowych.
- Parser PL/EN/UK, API planowania i interfejs planu dnia.
- Podstawowa integracja asystenta głosowego. Narzędzia planu i pogody są w kodzie, ale ENABLE_PLAN_TOOLS = false.
- Nazwa „Śledź Gdańsk”, motyw i logo po PR #24.

PR #24 podaje 541/541 testów i czysty lint. To raport z tego PR-u, nie wynik ponownego uruchomienia w tej sesji.

## Braki i blokery

| Temat | Stan | Następny krok |
|---|---|---|
| Współrzędne i plan dnia | Brak współrzędnych w danych na main; kandydat w michu/dokonczenie | Przejrzeć źródła i adresy, potwierdzić działanie danych i poprosić Michała o decyzję przed PR-em/scaleniem |
| Błędy planu i mapy | 7 uwag z prawdziwych danych w #25: zamiennik, limit odległości, plan dla dzieci, etykiety, pogoda, suma kosztów i widok telefonu | Mikołaj po ukończeniu mikolaj/podstrony; plan zmian i testy pokazać do decyzji przed zmianą logiki dla dzieci |
| Profil, Kalendarz, Ustawienia | Szkice są tylko w michu/dokonczenie, nie na main; niezweryfikowane w przeglądarce | Przegląd Michała i osobny PR |
| Asystent ElevenLabs | Rozmowa próbna działała; są poprawki promptu. Narzędzia planu pozostają wyłączone | Jędrek: wyjaśnić kwestie regulaminu i klucza z #23; potem zdecydować o dalszym teście i konfiguracji |
| Biblioteka wbpg | Adapter istnieje, ale pobrania nie udało się potwierdzić; źródło jest odłożone | Zostawić wyłączone; wrócić po bezpiecznej, pojedynczej próbie zgodnej z #4 |
| Pogoda i plan B | Brak potwierdzonego dozwolonego źródła prognozy | Nie obiecywać prognozy; wrócić po wskazaniu źródła i sprawdzeniu jego zasad |
| Bezpieczeństwo serwera | Ograniczenie do localhost jest jeszcze zadaniem z #25 | Maks przed udostępnieniem aplikacji poza własnym komputerem |
| Dokumentacja | README, handoff i tabela w docs/PLAN.md zostały odświeżone | Po każdym scaleniu aktualizować status, nie kopiować starych list zadań |

## Podział kolejnych prac z #25

- Mikołaj: gałąź mikolaj/podstrony nie istnieje obecnie na GitHubie. Po jej przygotowaniu i wysłaniu naprawić punkty 1–7 z #25. Nie zmieniać reguły odległości ani logiki planera dla dzieci bez pokazania planu i uzyskania decyzji.
- Maks: gałąź maks/localhost nie istnieje obecnie na GitHubie; ograniczyć serwer do localhost. Po podstronach i poprawkach planu dokończyć narzędzia głosowe.
- Jędrek: uzyskać odpowiedź ElevenLabs w sprawie klucza i zasad oraz przekazać ją Mikołajowi; dalsze testy dopiero po decyzji Mikołaja jako osoby upoważnionej przez zespół.
- Michał: sprawdzić michu/dokonczenie, współrzędne i widoki; dopiero po przeglądzie zdecydować o PR/scaleniu.
- Bez właściciela: dozwolone źródło pogody, wbpg, „najbliższe wydarzenie”, propozycja zmiany języka, testy na prawdziwym telefonie i finalny scenariusz demo.

## Zasady pracy, żeby status się nie rozjeżdżał

1. Każde zadanie ma Issue z właścicielem, zakresem, kryterium ukończenia i blockerem.
2. Praca idzie na osobnej gałęzi; PR do main opisuje zmiany, wyniki sprawdzeń i to, czego nie sprawdzono.
3. Nie zamykać Issue tylko dlatego, że kod jest na gałęzi. Zamknąć po scaleniu i odnotować commit/PR oraz pozostałe punkty.
4. Nie uruchamiać npm run agent:setup, skryptów pobierania ani działań na usługach zewnętrznych bez spełnienia warunków z odpowiedniego Issue i dokumentacji.
5. Po zmianie main aktualizować ten plik i tabelę statusu w docs/PLAN.md.

## Jak przygotować lokalne środowisko

1. Zainstalować Node.js 22+.
2. npm ci.
3. Skopiować .env.example do .env tylko wtedy, gdy plik jeszcze nie istnieje; ustawić AUTO_REFRESH=off.
4. npm run dev.

Do startu bez głosu klucze ElevenLabs mogą pozostać puste. Szczegóły głosu i aktualny blocker są w #23 oraz [docs/agent.md](agent.md).
