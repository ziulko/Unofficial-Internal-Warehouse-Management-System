# Mój dział - stanowiska i rozwój modułu

W tym dokumencie opisuję, jak utrzymuję stanowiska i prawa działowe. Oddzielam je od praw technicznych administratorów, które jako właściciel ustawiam w Administracji w sekcji Uprawnienia kont.

## Zakres bieżącej wersji

Zakładka **Mój dział** pokazuje dostępne działy, aktualny zespół i słownik stanowisk. Pracownik widzi działy, do których jest obecnie przypisany w aktywnym okresie zatrudnienia. Administrator i właściciel widzą działy zgodnie z uprawnieniem `department.read`. Nie pokazuję tutaj e-maili, umów ani wynagrodzeń; do danych HR służą chronione profile.

Stanowiska są rekordami w `org.positions`, przypisanymi do konkretnego działu. Nazwa musi być unikalna w obrębie działu, bez rozróżnienia wielkości liter i z usunięciem skrajnych spacji. Dwa działy mogą mieć stanowisko o tej samej nazwie. Słownik porządkuje dane i zapobiega przypadkowemu tworzeniu wielu wariantów tej samej pozycji.

Przy dodawaniu pracownika i przy awansie wybieram `positionId` z aktywnych stanowisk wybranego działu. API nie tworzy stanowiska automatycznie z przesłanego tekstu. Pozostawienie stanowiska nieokreślonego jest dozwolone. Zmiana działu zeruje poprzedni wybór stanowiska, aby nie przypisać pozycji z innego działu. SQL dodatkowo sprawdza zgodność działu i stanowiska przez złożony klucz obcy.

## Zarządzanie i uprawnienia

- Właściciel ma pełny dostęp.
- Pełny administrator wymaga `positions.manage`. Zwykłe konto ADMIN nie zarządza prawami działowymi; może to robić jako odrębnie powołany szef własnego działu, w przyznanej puli.
- Kierownik wymaga roli IAM `DEPARTMENT_HEAD` z przypisanym `department_id`, uprawnienia `positions.manage` w tym zakresie i aktualnego członkostwa w tym samym dziale.
- Zwykły pracownik może czytać dane własnego działu, ale nie zmienia słownika.

Sama nazwa stanowiska "Kierownik" nie nadaje roli IAM ani uprawnień. Przeniesienie kierownika do innego działu lub zakończenie członkostwa odbiera zarządzanie poprzednim działem, nawet jeśli dawny wpis roli pozostał w bazie. Zakres nie rozszerza się automatycznie na poddziały. Powołania szefów odbywają się w Organizacji przez właściciela lub zarząd nadzorujący dany dział.

Można dodawać i edytować nazwę/opis, dezaktywować, przywracać oraz usuwać stanowiska jeszcze nieużyte. Stanowisko użyte w aktualnym lub historycznym przypisaniu można tylko dezaktywować. Dezaktywowane nie jest dostępne w nowych przypisaniach, ale historia pozostaje czytelna. Zmiana nazwy słownika nie przepisuje dawnych etykiet zapisanych przy przypisaniach pracowników; nowe przypisania używają aktualnej nazwy.

Zapisy są transakcyjne, audytowane i chronione wersją rekordu. Unikalny indeks blokuje równoczesne utworzenie duplikatów. Administrator z indywidualnym DENY nie może zarządzać delegowaniem uprawnień ani tworzyć pełnego administratora jako obejścia własnych ograniczeń.

## Migracja V11

Tworzy słownik i indeksy, przepisuje dotychczasowe nazwy do słownika per dział i wiąże istniejące przypisania przez `position_id`. Zachowuje tekstowy snapshot `position_title` do historii. Dodaje podstawowe stanowisko "Pracownik", uprawnienia `department.read` i `positions.manage` oraz granty dla runtime. Nie zmienia samodzielnie ról pracowników, ich płac ani okresów zatrudnienia.

## Architektura i miejsce na przyszłe funkcje

- Backend: `pl.uiwms.departments`; dostęp do danych zawsze sprawdzany przez aktualną tożsamość, uprawnienie i zakres działu.
- Frontend: `features/departments/MyDepartmentPage.tsx`; widok działu jest osobnym modułem, z sekcją Narzędzia działu.
- Stanowiska: `org.positions`; dostęp systemowy: osobne tabele IAM. Te pojęcia pozostają rozdzielone.
- Nowe endpointy działowe dodaję pod `/api/v1/departments/{id}/...`, z autoryzacją zakresu na serwerze. Ukrycie przycisku nie zastępuje autoryzacji.

## Jak korzystam z powiązanych funkcji

Z informacji o dziale otwieram grupy i projekty, kalendarz oraz komunikator. Korzystam z działających modułów. Dostęp do rozmowy kontroluję przez jej członkostwo, a nie przez przywilej stanowiska.

Szefów działów powołuję w Organizacji jako właściciel albo uprawniony członek zarządu. Stanowiska i zatwierdzenia ich praw konfiguruję w Moim dziale. Techniczne uprawnienia administratorów ustalam osobno jako właściciel w Administracji.

Dalej planuję rozwijać obowiązki grup, raporty i kolejne funkcje działowe. Każdej operacji przypiszę własną kontrolę dostępu.

## API i weryfikacja

- `GET /api/v1/departments/mine`
- `GET /api/v1/departments/{id}`
- `POST /api/v1/departments/{id}/positions`
- `POST /api/v1/departments/{id}/positions/{positionId}`
- `POST /api/v1/departments/{id}/positions/{positionId}/delete`

Testy: `database/sqlserver/tests/departments.mjs`, wyłącznie izolowany backend localhost:18080 i baza `uiwms_schema_test`. Obejmują role kierownika/pracownika/admina, dostęp wyłącznie do własnego działu, DENY, odebranie dostępu po wyjściu z działu, CRUD i unikalność stanowisk, ochronę historii, odrzucanie nieaktywnego/cudzego stanowiska i minimalny zakres danych zespołu. Regresja HR sprawdza tworzenie, awanse, umowy, stawki i powroty po przerwie ze słownikiem stanowisk.

## Update 10 - obowiązki i kontrolowany dostęp stanowisk

Stanowisko ma opis obowiązków oraz reguły ALLOW/DENY. Pula org.delegable_permissions ma zamkniętą listę kodów operacyjnych; org.department_permission_pool dodatkowo ogranicza ją per dział. Nowe działy wymagają jawnego skonfigurowania puli przez migrację. HR, płace, hasła, role IAM i administracja nie są delegowalne. Zarządzający może nadać wyłącznie prawo, które aktualnie sam posiada w danym dziale; zdjęcie istniejącego zakazu wymaga tego samego prawa. Nazwa stanowiska nadal nie mianuje kierownikiem.

iam.has_permission uwzględnia aktualne zatrudnienie i przypisanie do działu. DENY stanowiska ma pierwszeństwo przed indywidualną zgodą i rolą IAM (właściciel zachowuje pełny dostęp). Nieaktywne stanowisko przestaje nadawać prawa; jego zakazy obowiązują do zmiany przypisania lub reguł. Bez dodatkowej zmiany nie odbiera praw z innych źródeł. Zmiana reguł dotyczy wszystkich aktualnych przypisań stanowiska. Postępowanie magazynowe sprawdza oddzielne prawa wydania i przyjęcia; korekta nadal wymaga niedelegowalnego warehouse.stock.post. Przyszłe REST/STOMP zawsze muszą przekazywać department_id do kontroli dostępu; samo zdefiniowanie uprawnień nie wdraża czatów ani formularza wydawania towaru.

Stanowiska: strony po 10, wyszukiwarka od 11 pozycji, filtrowanie nazwy/opisu/obowiązków. Pracownicy: zawsze widoczne pole wyszukiwania, strony po 10; GET /api/v1/employees?q=Anna%20magazyn&page=0 wyszukuje w całej bazie. Słowa łączone AND, każde dopasowywane do ID, numeru pracownika, imienia, nazwiska, e-maila lub aktualnego działu. Znaki SQL LIKE są traktowane dosłownie. Maksymalnie 300 znaków i 12 słów.

## Update 11

Stanowiska używają teraz checkboxów: domyślny brak zgody jest zapisywany jako DENY. Uprawnienia odczytu i wysyłania wiadomości z czatów zostały usunięte ze stanowisk i pul; o dostępie do czatu będzie decydować członkostwo. Katalog i pule są konfigurowane w Administracji. Szczegóły i aktualne zasady: [Katalog i zamówienia](governance-and-orders.md). Wcześniejszy opis trzech stanów wyboru w Update 10 jest historyczny.

## Update 12 - status stanowiska i dostępność czynności

Stanowisko aktywne ma osobną flagę accepts_new_assignments. Wycofanie ustawia ją na false, pozostawiając is_active=true; obecne i wcześniej zaplanowane przypisania nadal nadają prawa. Dezaktywacja ustawia obie flagi na false, odbierając ALLOW. DENY nadal ma pierwszeństwo. Pracownik zachowuje stanowisko i historię; nie jest automatycznie przenoszony.

GET /api/v1/departments/{id}/positions/{positionId}/impact zwraca wersję, aktualne/zaplanowane osoby i token potwierdzenia. Zmiana statusu przez dotychczasowy POST wymaga expectedVersion i impactToken. Token obejmuje listę osób, stan planowania i przywileje. Nowa osoba przypisana po podglądzie wymusza ponowny podgląd; blokada XLOCK/HOLDLOCK działa wspólnie z transakcyjnym resolverem przypisań. Trigger hr.tr_assignment_available_position zabezpiecza również nowe przypisania poza standardowym resolverem API. Usuwanie nadal chronią historia i złożony FK.

hr.employee_position_flags zwraca aktualne problemy tylko w trwającym okresie zatrudnienia, według daty Europe/Warsaw. Listy i profile zwracają kody positionWarnings. Lista pracowników zawiera podsumowanie całej firmy niezależne od strony i wyszukiwania oraz obsługuje attentionOnly=true. Jedna osoba może mieć więcej niż jeden rodzaj ostrzeżenia.

ConfigurationHealth to wspólny mechanizm dla przyszłych modułów. Sprawdza monitor_position_coverage w iam.permission_catalog, aktywny/zaimplementowany moduł i prawo oraz włączoną pulę działu. Nowe wpisy katalogu mają monitorowanie domyślnie włączone. Dla wcześniejszych praw włączono je dla orders.create; drugorzędne czynności można dołączyć migracją. Brak aktywnego stanowiska z ALLOW generuje NO_POSITION_COVERAGE. Stanowisko wycofane, ale aktywne nadal zapewnia pokrycie. Jest to diagnostyka konfiguracji stanowisk, nie dowód braku efektywnego prawa u każdego użytkownika. Przyszłe moduły powinny wykorzystywać te same ostrzeżenia i iam.has_permission.


## Mój dział - Update 37

Widok jest podzielony na informacje o dziale, stanowiska oraz uprawnienia. Wszystkie dane pochodzą z dotychczasowych /departments/mine i /departments/{id}; nie dodałem migracji ani nowych zależności. Liczba osób w nagłówku jest unikalna po employeeId, liczba przypisań odpowiada liczbie bieżących rekordów członkostwa. Uprawnienia i dane osobowe w DTO pozostają ograniczone przez backend.

Informacje pokazują zespół i skróty do istniejących grup wybranego działu, kalendarza i komunikatora. Stanowiska są kartami z opisem, obowiązkami, zapisanymi ALLOW/DENY i stanem aktywności. Przy ponad 10 stanowiskach działa wyszukiwanie i stronicowanie. Pula praw pokazuje aktywne stanowiska z nadaniem - obejmuje wycofane z nowych przypisań, wyklucza dezaktywowane. Nie jest to podgląd ostatecznych efektywnych uprawnień każdej osoby.

Edycja jest dostępna wyłącznie przy department.canManagePositions. Tworzenie/edycja listy zaznaczeń korzysta z istniejących permissionOptions.canGrant, wersji i walidacji serwera. Z poziomu puli można przejść do formularza wybranego stanowiska. Nie edytuje się tu samego katalogu ani puli działu - konfiguracja centralna pozostaje w dotychczasowym panelu administracji.

Wycofanie, dezaktywacja i przywrócenie korzystają z istniejącego /impact oraz potwierdzenia z tokenem. Usunięcie jest dostępne tylko dla nieużywanego stanowiska. Szkic formularza zachowuje wpisane wartości i zaznaczenia przy zmianie sekcji; zmiana działu lub odświeżenie zamyka go. Dane nie są przenoszone między działami.

ui-department-preview.mjs przygotowuje wyłącznie fikcyjne konta i stanowiska w uiwms_schema_test. Tryby worker/head/restricted sprawdzają zakres i zakaz edycji; head ma jawny zakaz warehouse.read i nie może go nadać ani sięgnąć po credentials.reset. Cleanup usuwa te stanowiska i konta.


## Zatwierdzanie dostępu stanowiska - Update 38 / V31

Nowe przypisania mają `access_approved=0`. Administrator może utworzyć konto i przypisać słownikowe stanowisko, lecz jego operacyjne ALLOW zaczyna działać dopiero po zatwierdzeniu przez szefa tego działu. Właściciel i pełny administrator mają możliwość korekty. Zwykły administrator nie może zatwierdzać ani obchodzić tego mechanizmu przez zarządzanie cudzym dostępem.

W zakładce Mój dział, w sekcji Uprawnienia, wyświetlam przypisania, ich status oraz autora i datę decyzji. POST `/api/v1/departments/{department}/members/{assignment}/access` przyjmuje `approved` i `expectedVersion` (ROWVERSION przypisania). Backend wymaga aktualnego członkostwa, aktywnego stanowiska oraz możliwości nadania każdego ALLOW w jego puli. Zmiana stanowiska, działu lub daty początku czyści zgodę przez trigger SQL, także przy zbiorowym przeniesieniu. Cofnięcie zgody wyłącza nadania stanowiska; inne role, nadzór szefa i indywidualne nadania są niezależnymi źródłami, a DENY nadal obowiązuje. Funkcje organizacyjne i prawa techniczne pozostają odrębne.

Migracja zachowuje istniejący dostęp jako `LEGACY`, bez uzupełniania nieznanego autora i daty zatwierdzenia. Dopiero nowe i zmienione przypisania wymagają decyzji. Oczekujący dostęp jest żółtym oznaczeniem na liście i w profilu pracownika. Decyzje trafiają do historii pracownika i audytu, a nieaktualna wersja daje 409. Pełny administrator oznacza dotychczasowe nieograniczone ADMIN: bez indywidualnych/stanowiskowych DENY i z prawami do zarządzania dostępem, hasłami oraz wynagrodzeniami. Pełny dostęp wynika z posiadanych praw, bez osobnej roli głównego administratora.


## Powiadomienia i katalog - Update 39 / V32

Aktywni szefowie działu z prawem positions.manage otrzymują systemowe powiadomienie o aktualnym przypisaniu ze stanowiskiem oczekującym na zgodę. Mechanizm sprawdza braki co 15 sekund, także po restarcie i powołaniu nowego szefa. Przyszłe przypisania pojawiają się po rozpoczęciu; nieaktywni lub obcy szefowie nie są odbiorcami. Jeżeli dział nie ma szefa, zgoda pozostaje na liście; po powołaniu szefa powiadomienie zostanie dostarczone.

Po kliknięciu powiadomienia otwieram sekcję Uprawnienia w Moim dziale z wybranym działem i wyróżnionym przypisaniem. Nadal obowiązuje aktualna autoryzacja: stary link nie otwiera obcego działu, a nieaktualne przypisanie pokazuje komunikat. Po zatwierdzeniu pracownik z aktywnym kontem dostaje osobne powiadomienie, zapisane w tej samej transakcji co decyzja. Nie zawiera wynagrodzeń ani danych umów. Widok skrzynki odświeża się co 10 sekund.

Każde oczekiwanie ma trwały access_request_id. Zmiana przypisania i cofnięcie zgody rozpoczynają nowy cykl. Unikalny indeks (source_event, target_kind) oraz unikalni odbiorcy zapobiegają dublowaniu. Ponowny zapis tej samej decyzji nie tworzy nowej wiadomości. Systemowy nadawca ma created_by=NULL i jest wyświetlany jako "System"; rzeczywista decyzja wskazuje jej autora.

Formularz stanowiska pokazuje cały bezpieczny katalog przywilejów z opisem niedostępności. Pusta pula (np. Administracja przed Update 40) nie skutkuje pustym formularzem ani automatycznym nadaniem praw. Konfigurację udostępniam uprawnionym osobom w Administracji, w sekcji Uprawnienia działów. Pola spoza puli pozostają zablokowane i nie są zapisywane jako zakazy stanowiska. Backend nadal odrzuca próbę nadania prawa spoza puli.


## Początkowa pula Administracji - Update 40

W lokalnej głównej aplikacji włączono z delegowaniem do szefów: orders.read, orders.create, calendar.manage, invoices.read i invoices.manage. Pracownik otrzymuje je przez wybrane stanowisko i osobne zatwierdzenie praw; sama pula nie jest nadaniem wszystkim członkom działu. Prawa techniczne HR/kont/haseł/konfiguracji pozostają niedelegowalne przez stanowiska. Zatwierdzanie zamówień nadal wynika z reguł i przypisania konkretnej księgowej.

Konfigurację można ponowić poleceniem `node database/sqlserver/configure-administration-pool.mjs --local-demo`. Używa zalogowanego API localhost:8088, expectedRevision i audytu, zachowuje pozostałe wpisy oraz inne działy. To jawne ustawienie lokalnej aplikacji, nie migracja nadpisująca późniejsze wybory biznesowe. Katalog uprawnień można dalej rozszerzać przez moduł Administracji.
