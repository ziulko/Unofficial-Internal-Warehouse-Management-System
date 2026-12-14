# Kalendarz tygodniowy - Update 16

W kalendarzu planuję wydarzenia w widoku tygodnia, wybieram uczestników i sprawdzam kolizje terminów. Widoczność wydarzeń sprawdzam na serwerze.

## Widok i czas

Zakładka Kalendarz pokazuje poniedziałek-niedzielę, siatkę 24 godzin i nawigację między tygodniami. Godziny dotyczą Europe/Warsaw niezależnie od strefy komputera. Pasek wskazuje bieżący czas. Wydarzenia przechodzące przez północ są dzielone wizualnie na dni, a nakładające się wpisy mają osobne kolumny w dniu. Panel po prawej pokazuje pełne dane po kliknięciu; domyślnie wybiera trwające lub najbliższe wydarzenie, także spoza oglądanego tygodnia. Na wąskim ekranie panel przechodzi pod kalendarz. Pusty tydzień nie oznacza braku przyszłych wydarzeń.

API przyjmuje lokalny czas Europe/Warsaw bez offsetu i zapisuje instants UTC w DATETIME2. Odpowiedzi zwracają ISO z Z. Zmiana czasu jest uwzględniana osobno dla obu końców przedziału. Nieistniejąca i niejednoznaczna godzina podczas zmiany czasu jest odrzucana z komunikatem - ta wersja nie ma wyboru pierwszego/drugiego wystąpienia powtórzonej godziny. Koniec musi być późniejszy od początku; maksymalny czas trwania wynosi 31 dni. Nie ma cykliczności ani pełnodniowych wydarzeń jako osobnego typu.

## Tworzenie i uczestnicy

- Właściciel i pełny administrator mogą organizować wydarzenia we wszystkich aktywnych działach. Administrator ograniczony nie dostaje tego prawa wyłącznie dzięki technicznej roli ADMIN; może je mieć z aktywnej funkcji lidera/szefa/nadzorującego zarządu.
- Zarząd może organizować w powierzonych mu działach, szef we własnym, lider w dziale swojej aktywnej grupy. Tworzenie wymaga aktywnego modułu kalendarza. Indywidualny DENY calendar.events.create globalny lub działowy blokuje tworzenie. Nowy przywilej nie jest delegowany przez słownik stanowisk; stare calendar.manage pozostaje niezależnym prawem operacyjnym.
- Lider wybiera aktualnych członków swoich aktywnych grup w danym dziale. Szef i nadzorujący zarząd - osoby tego działu. Mogą także wskazać jego szefów, nadzorującego członka zarządu i właściciela jako zaproszonych. Pełny administrator/właściciel ma ogólnofirmowy wybór osób.
- Uczestnicy muszą być obecnie zatrudnieni; wyłączone konta nie są proponowane. Można wskazać pracownika bez konta, ale nie odbierze on zaproszenia w aplikacji. Maksymalnie 200 osób, wraz z organizatorem. Organizator z aktualnym zatrudnieniem jest automatycznie uczestnikiem.
- Poziomy przy porównaniu: właściciel > zarząd > szef działu > aktywny lider grupy > pracownik. Podległość musi mieścić się w zakresie odpowiedzialności organizatora; sam wyższy poziom nie pozwala potwierdzić osoby z dowolnego działu. Osoba podległa ma CONFIRMED, wyższa lub równa INVITED. Techniczny administrator bez funkcji organizacyjnej nie wymusza potwierdzenia innych osób.
- INVITED to wyłącznie zapisane zaproszenie, nie akceptacja. Przyjmowanie/odrzucanie zaproszeń i powiadomienia będą osobnym etapem. Zaproszenie jest widoczne w kalendarzu zaproszonej osoby, ale nie jest traktowane jak zajęty potwierdzony termin.

Przynależność i funkcje są sprawdzane przy każdym podglądzie i zapisie. Archiwizacja grupy lub odejście z działu odbiera wynikające z funkcji prawo tworzenia. Zapisane wydarzenia i uczestnictwo należą do osoby, więc nie znikają po późniejszej zmianie stanowiska lub działu.

## Prywatność i konflikty

Zwykły użytkownik widzi wydarzenia, których jest organizatorem albo uczestnikiem (również zaproszonym). Funkcja szefa lub członka zarządu nie daje podglądu cudzych spotkań bez uczestnictwa. Właściciel i pełny administrator mają pełny podgląd. Szczegóły zawierają nazwiska uczestników, miejsce, opis, organizatora i dział, bez e-maili, umów lub płac.

Podgląd tworzenia sprawdza potwierdzone uczestnictwo w aktywnych spotkaniach według przecięcia półotwartych przedziałów [początek, koniec). Spotkanie zaczynające się dokładnie po zakończeniu innego nie jest kolizją. Komunikat ujawnia wyłącznie wybraną osobę i zajęte godziny; nie ujawnia tytułu, opisu, miejsca, ID ani pozostałych uczestników jej prywatnego wydarzenia.

Zapis mimo kolizji wymaga zaznaczenia potwierdzenia po sprawdzeniu terminu. Serwer wymaga tokenu aktualnego podglądu. Zmiana terminu, danych, uczestników, hierarchii wpływającej na status albo kolidujących spotkań unieważnia token. Zapis blokuje rekordy pracowników w rosnącej kolejności, ponownie wylicza zakres/statusy/konflikty i zapisuje wydarzenie, uczestników oraz audyt w jednej transakcji. Dwa równoczesne zapisy wspólnego uczestnika są serializowane; po pierwszym drugim zwracamy 409 i wymagam nowego podglądu. To ostrzeżenie, nie bezwzględny zakaz nakładających się spotkań.

Organizator oraz właściciel/pełny administrator może anulować wydarzenie z kontrolą wersji. Anulowanie zachowuje rekord, uczestników i audyt, usuwa wpis z aktywnego widoku oraz ze sprawdzania kolizji. Edycja, przywracanie i pełna historia zmian w UI będą dalszym rozszerzeniem.

## API i weryfikacja

Prefiks /api/v1/calendar:

- GET /context - strefa i działy, w których można tworzyć.
- GET /people?departmentId=... - minimalne dane do wyboru uczestników i proponowane statusy.
- GET /events?from=YYYY-MM-DD&to=YYYY-MM-DD - aktywne widoczne wydarzenia, zakres 1-42 dni, koniec wyłączny.
- GET /next - event: szczegóły bieżącego/najbliższego lub null.
- GET /events/{id} - pełne dane; niewidoczne wydarzenie zwraca 404.
- POST /preview - dane formularza, statusy uczestników, konflikty i token.
- POST /events - dane z previewToken i acknowledgeConflicts; 409 wymaga nowego podglądu.
- POST /events/{id}/cancel - expectedVersion.

Migracja V18 rozszerza istniejące workspace.calendar_events i dodaje calendar_participants oraz uprawnienie funkcji. Test calendar.mjs używa wyłącznie uiwms_schema_test i backendu 18080. Obejmuje zakresy, zaproszenia, prywatność, lato/zimę, oba przejścia DST, konflikty i potwierdzenie, wyścig zapisów, anulowanie, audyt oraz odebranie funkcji. Testowe konta głównej bazy nie są zmieniane przez te testy.
