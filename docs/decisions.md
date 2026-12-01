# Decyzje

- **Źródło wymagań.** `docs/PROMPT_v1.md` powstał automatycznie z `Prompt_v1.docx`, który był w `main`. Plik Word zostaje bez zmian.
- **Bez osobnego zatwierdzania specyfikacji.** PROMPT każe działać samodzielnie, więc SPEC i PLAN nie czekały na akceptację. Można je zmieniać w kolejnych iteracjach.
- **Praca lokalna na gałęzi.** Aplikację trzeba uruchamiać i testować, dlatego pracujemy w lokalnym klonie na gałęzi `michu/gdansk-na-dzis-v1`. Zgodnie z PROMPT §9 bez pusha.
- **Istniejące pliki.** Demo `index.html`, `testowo` i `testowa2` zostają, bo są pracą zespołu. Aplikacja jest w `public/`.
- **Data bez godziny.** Dodaliśmy `dateStart` i `dateEnd`, żeby nie wpisywać zmyślonej godziny 00:00. Takie wydarzenia są w propozycjach, ale nie w planie.
- **Brak godziny zakończenia.** Planer przyjmuje 90 minut i oznacza to jako szacunek; w danych `end` zostaje `null`.
- **Przedział cen.** Do budżetu liczymy najwyższą znaną cenę, żeby plan nie okazał się droższy niż obiecany.
- **„Bez schodów” to preferencja.** Wykluczamy tylko miejsca, o których źródło mówi, że mają bariery. Brak danych nie oznacza dostępności i jest wyraźnie opisany.
- **Plan jako linia tramwajowa.** Lista i mapa mają te same numery i rodzaje linii. Nie używamy herbu ani logo miasta, żeby nie udawać oficjalnego serwisu.
- **User-Agent.** `HackathonCityGuide/0.1`, bez danych osobowych i kontaktowych.
- **Lokalizacja.** Stan zapytania jest w `sessionStorage`, a nie w adresie strony. O lokalizację prosimy dopiero po kliknięciu.
- **Snapshot w repo.** Commitujemy go, żeby pierwsze uruchomienie pokazało prawdziwe dane. Zakończone wydarzenia są ukrywane, a UI podaje czas pobrania.
- **Font Noto Sans.** Pakiet Fontsource z Atkinson Hyperlegible Next (5.3.0) ma tylko latin i latin-ext, bez cyrylicy. Noto Sans ma wszystkie cztery potrzebne podzbiory.
- **`npm run dev` śledzi tylko importowane moduły.** Dlatego zapis w `data/` nie restartuje serwera, o ile pliki JSON czytamy przez `fs`, a nie przez `import`. Po dodaniu nowego pliku trasy serwer trzeba uruchomić ponownie.
