# Zbiorowe przenoszenie z dezaktywowanych stanowisk - Update 13

Pracowników z nieaktywnego stanowiska przenoszę zbiorowo na inne stanowisko. Zachowuję datę obowiązywania i historię, a nowe prawa stanowiska pozostawiam do zatwierdzenia.

W zakładce Pracownicy, w żółtym podsumowaniu, wybieram **Przenieś z dezaktywowanego stanowiska**. Operacja wymaga jednocześnie `hr.read` i `hr.manage`, tak jak indywidualna edycja przypisania. Sam podgląd HR ani zarządzanie słownikiem stanowisk nie wystarcza.

## Zakres

- Jedno dezaktywowane stanowisko źródłowe, jedno aktywne stanowisko docelowe w tym samym aktywnym dziale i wspólna data obowiązywania.
- Od 1 do 100 aktualnie zatrudnionych osób. Nie obejmujemy historycznych ani dopiero przyszłych przypisań. Stanowisko tylko wycofane z nowych przypisań nie jest źródłem tej operacji.
- Wyszukiwanie po ID, numerze, imieniu, nazwisku i e-mailu; tokeny po spacji zawężają wynik. Strony po 10, wybór pozostaje między stronami. Zaznaczenie strony obejmuje wyłącznie widoczne, jednoznaczne pozycje.
- Jeżeli osoba ma kilka równoczesnych przypisań do tego samego stanowiska, musi zostać sprawdzona w indywidualnym profilu. Backend również odrzuca taki wybór.
- Dział, charakter przypisania główne/dodatkowe, umowy, wynagrodzenia i inne przypisania pozostają zachowane. Przenosimy konkretne przypisanie źródłowe, nie automatycznie główny dział pracownika.

## Daty i historia

Data musi mieścić się w obecnym przypisaniu oraz w tym samym okresie zatrudnienia, który trwa obecnie. Nie można przenieść osoby przez przerwę w zatrudnieniu ani nadpisać zaplanowanego późniejszego awansu. Istniejący koniec przypisania oraz koniec okresu zatrudnienia ograniczają koniec nowego przypisania.

Przy późniejszej dacie stare przypisanie kończy się dzień wcześniej, a nowe rozpoczyna się w wybranym dniu. Przy dacie równej początkowi źródłowego przypisania aktualizuję jego stanowisko jako korektę, zachowując poprzednie wartości w historii pól. Przy dacie w przyszłości ostrzeżenie o obecnym nieaktywnym stanowisku pozostaje aż do dnia przeniesienia.

Każda osoba ma wpisy `position.bulk-transfer` w `hr.employee_changes`: poprzednie i nowe ID/nazwa stanowiska, data początku, autor, czas zapisu oraz data obowiązywania. Wspólny `event_id` jest identyfikatorem operacji zbiorowej; odpowiedź zwraca go jako `batchId`. W audycie każdej osoby zapisuję również źródło, cel i datę.

## Spójność i współbieżność

Najpierw przygotowujemy podsumowanie. Token SHA-256 wiąże je z operatorem, źródłem/celem i ich wersjami, wybranymi osobami i wersjami ich kart, konkretnymi przypisaniami, okresami zatrudnienia i datą przeniesienia. Zapis ponownie sprawdza wszystkie dane. Zmiana stanowiska docelowego, statusu źródła/celu, danych pracownika lub terminu wymaga ponownego podsumowania.

Jedna transakcja obejmuje całą grupę. Błąd walidacji, konflikt lub błąd zapisu choćby ostatniej osoby powoduje wycofanie wszystkich przypisań, historii i audytu z tej próby. Blokady źródła/celu i działu są utrzymywane do zakończenia, pracownicy blokowani są w kolejności ID. Powtórne/równoczesne zatwierdzenie tego samego podsumowania po pierwszym zapisie zwraca konflikt i nie tworzy duplikatów. Konflikt blokad jest komunikowany jako HTTP 409, bez częściowego zapisu. Nie modyfikujemy zasad zatwierdzania zamówień.

## API

Wspólny prefiks: `/api/v1/employees/bulk-position-transfers`.

- GET `/options`: stanowiska źródłowe z liczbą aktualnych pracowników i dostępne cele.
- GET `/candidates?sourcePositionId=...&page=0&q=...`: stronicowana lista, identyfikator przypisania, wersja pracownika, daty i jednoznaczność wyboru. Bez płac i umów.
- POST `/preview`: `sourcePositionId`, `targetPositionId`, `effectiveFrom`, `employees: [{employeeId, assignmentId, expectedVersion}]`.
- POST pod prefiks: te same dane i `previewToken`; zwraca `batchId`, `transferred`, `effectiveFrom`.

Nie jest potrzebna nowa migracja: wykorzystujemy istniejące przypisania, wersje, historię i ograniczenia SQL z V16.

Testy: `database/sqlserver/tests/bulk-position-transfers.mjs`, wyłącznie `uiwms_schema_test` i localhost:18080. Obejmują wiele stron, wyszukiwanie, uprawnienia, niejednoznaczne przypisania, stare wersje, zmiany źródła/celu, granice zatrudnienia, przyszłe awanse, korektę tego samego dnia, zachowanie głównego/dodatkowego przypisania i płac, wymuszony błąd w środku zapisu oraz równoczesne zatwierdzenie.

Stanowisko źródłowe pozostaje chronione przed usunięciem również wtedy, gdy wszystkie przypisania zostały skorygowane w dniu ich początku: kontrola użycia uwzględnia identyfikatory stanowisk zapisane w historii zmian.
