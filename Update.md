# Historia zmian

Prowadzę historię w kolejności rozwoju funkcji, od podstaw aplikacji do kolejnych rozszerzeń. Główne aktualizacje numeruję kolejno, a poprawki wiążę z ich aktualizacją, na przykład Hotfix 6.1 dotyczy Update 6.

## Update 1 - Początkowa struktura aplikacji

Data: 2026-06-08

- Utworzyłem backend Java 25 / Spring Boot z konfiguracją Spring Security, JPA i Flyway.
- Dodałem publiczny endpoint informacji o systemie i pierwszą migrację SQL dla użytkowników, ról i działów.
- Utworzyłem frontend React / TypeScript z Tailwind CSS i konfiguracją shadcn/ui.
- Dodałem nawigację oraz podgląd pulpitu z włączaniem i wyłączaniem kafelków w pamięci.
- Przygotowałem granice modułów magazynu, komunikacji, dashboardu, kalendarza, faktur, powiadomień i administracji.
- Dodałem Docker Compose, obrazy aplikacji, PostgreSQL i konfigurację Nginx.
- Opisałem architekturę, uruchomienie i kolejne etapy prac.

Weryfikacja: sprawdziłem JSON, XML Maven i strukturę modułów. Pełny build nie został wykonany z powodu braku wymaganych narzędzi w środowisku.

Ograniczenia: brak logowania z bazy, działającego czatu, operacji magazynowych oraz przesuwania i trwałego zapisu kafelków.

## Update 2 - Dokumentacja zmian i wymagania środowiska

Data: 2026-06-12

- Dodałem `Update.md` jako wspólną historię zmian projektu.
- Dodałem `requirements.md`: wymagane narzędzia, oficjalne linki do pobrania, konfigurację środowiska i polecenia uruchomienia.
- Dodałem odnośniki do obu plików w README.

Weryfikacja: sprawdziłem lokalne odnośniki dokumentacji i format zmian (`git diff --check`). Aktualizacja dotyczy dokumentacji; nie zmienia działania aplikacji.

## Update 3 - SQL Server 2019 i rozbudowany model danych

Data: 2026-06-15

- Zmieniłem aktywną konfigurację PostgreSQL na Microsoft SQL Server 2019: JDBC, Flyway, Testcontainers i zmienne środowiskowe.
- Dodałem migracje V1-V4 w `backend/src/main/resources/db/sqlserver`, skrypt tworzenia bazy oraz testy SQL.
- Dodałem działy, jednego właściciela firmy, role globalne/działowe i wyjątki ALLOW/DENY oraz funkcję sprawdzającą uprawnienia.
- Oddzieliłem konta od pracowników i poświadczeń; dodałem umowy, słowniki typów umów oraz historię stawek i działów.
- Dodałem katalog produktów, jednostki i przeliczniki, typowane cechy, egzemplarze narzędzi i historię wydań.
- Dodałem stany, historię ruchów i transakcyjną procedurę zmiany stanu z blokadą ujemnej ilości.
- Przygotowałem tabele zamówień i decyzji, faktur, czatów, kalendarza, powiadomień, układów pulpitu i audytu.
- Compose łączy aplikację z istniejącym SQL Server. Zaktualizowałem wymagania i opis architektury; szczegóły w `docs/database.md`.

Weryfikacja: kontrola statyczna odnośników SQL, XML i dokumentacji oraz `git diff --check`. Nie wykonałem migracji i testów na silniku SQL Server ani pełnego buildu - brak dostępu do instancji i wymaganych narzędzi.

Wymagane działania: utworzenie nowej bazy i kont SQL, ustawienie `DATABASE_URL`, `DATABASE_USER`, `DATABASE_PASSWORD`, `MIGRATION_USER`, `MIGRATION_PASSWORD`; wykonanie migracji i testów na osobnej bazie. Istniejących danych PostgreSQL nie przenosimy automatycznie. Autoryzacja aplikacji nadal wymaga podłączenia do nowego modelu.

## Update 4 - Uruchomienie bazy w lokalnym Dockerze

Data: 2026-06-19

- Połączyłem się z istniejącym kontenerem `sqlserver` na porcie 1433.
- Utworzyłem bazy `uiwms` oraz `uiwms_schema_test` i wykonałem migracje V1-V4 przez Flyway 13.12.0.
- Potwierdziłem 42 tabele aplikacji w `uiwms` oraz poprawną historię migracji.
- Uruchomiłem testy SQL uprawnień, zakresu działowego, singletonu właściciela, typowania cech i ruchów magazynowych; dane testowe wycofano.
- Poprawiłem opcje sesji testowej wymagane przez indeksy filtrowane.
- Utworzyłem osobne konta SQL aplikacji i migratora; wygenerowane hasła zapisałem wyłącznie w lokalnym, ignorowanym `.env`, bez zapisywania hasła SA.
- Dodałem skrypty PowerShell do lokalnych migracji, walidacji, testów i pierwszej inicjalizacji kont.

Weryfikacja: oba skrypty testowe SQL zakończyły się PASS; ponowne migrate zgłosiło brak zmian, a validate potwierdziło poprawność wszystkich 4 migracji. Nie wykonałem testów współbieżności ani pełnego uruchomienia backendu i frontendu.

Wymagane działania: w SSMS odświeżyć listę baz. Konta pracowników i właściciela aplikacji wymagają przyszłego mechanizmu inicjalizacji; loginy SQL nie są kontami w `iam.users`.

## Update 5 - Pierwsze uruchomienie aplikacji

Data: 2026-06-22

- Zbudowałem obrazy frontendu i backendu przez Docker Compose; kompilacja Java 25 oraz build React/TypeScript zakończyły się powodzeniem.
- Uruchomiłem `uiwms-backend-1` na porcie 8080 i `uiwms-frontend-1` na porcie 8088.
- Potwierdziłem połączenie backendu z bazą `uiwms` na SQL Server i poprawną walidację migracji V1-V4.
- Udostępniłem lokalny interfejs pod `http://localhost:8088`.

Weryfikacja: HTTP 200 dla frontendu, `/actuator/health` (UP) i `/api/v1/system/info` przez proxy Nginx. Aplikacja pozostaje szkieletem: dane magazynowe i konta pracowników nie są jeszcze obsługiwane przez interfejs.

Ponowne uruchomienie: `docker compose up -d`. Zatrzymanie aplikacji: `docker compose stop`. Kontener SQL Server działa osobno.

## Update 6 - Logowanie i zakładka Pracownicy

Data: 2026-06-26

- Zastąpiłem konto w pamięci logowaniem z SQL Server i bezpiecznym hashem BCrypt (koszt 12, losowa sól).
- Dodałem pierwszą inicjalizację administratora, sesję HttpOnly, ochronę CSRF, sprawdzanie konta i wylogowanie.
- Dodałem zakładkę Pracownicy dla administratora i właściciela: listę działów pracowników, profile, umowy i wynagrodzenia.
- Dodałem formularz tworzenia pracownika, przypisania działu, pierwszej umowy i opcjonalnej stawki w jednej transakcji oraz audyt zapisu.
- Backend sprawdza role i indywidualne zakazy przy każdym żądaniu HR; stawki są ukrywane w API przy braku uprawnienia.
- Dodałem migracje V5-V7: dostęp HR, poprawkę triggera pustej aktualizacji właściciela i rolę SQL runtime.
- Dodałem regresyjne testy HTTP/SQL na osobnej bazie i instrukcję `docs/auth-employees.md`.

Weryfikacja: pełny build backendu i TypeScript/frontendu; testy logowania, CSRF, sesji, wylogowania, tworzenia profilu, walidacji, wycofania zapisu przy konflikcie, właściciela, ograniczonego administratora, blokowania zwykłych/wyłączonych kont i hasha BCrypt zakończyły się PASS. Sprawdziłem wygląd logowania w przeglądarce.

Wymagane działania: zalogować się jako `admin` z hasłem `APP_ADMIN_PASSWORD` z lokalnego `.env`. Zmiana tej zmiennej po inicjalizacji nie resetuje hasła w bazie. Dodawanie pracownika nie tworzy konta logowania. Edycja umów i zarządzanie kontami będą kolejnym etapem.

## Hotfix 6.1 - Podgląd hasła i wklejanie loginu

Data: 2026-06-30

- Dodałem przycisk Pokaż hasło / Ukryj hasło w formularzu logowania, obsługiwany także klawiaturą. Przełączenie nie wysyła formularza ani nie zmienia wpisanej wartości.
- Usuwam spacje z początku i końca wklejonego loginu; hasło pozostaje niezmienione.
- Potwierdziłem poprawne logowanie konta admin przy użyciu hasła APP_ADMIN_PASSWORD z lokalnego .env; nie zmieniano hasła w bazie.

Weryfikacja: poprawne logowanie przez Nginx (HTTP 204) z konfiguracją lokalną i uruchomionego backendu; oba hasła są zgodne. Build TypeScript/Vite oraz przełączenie typu pola password/text/password w przeglądarce przeszły poprawnie. Użytkownik potwierdził przyczynę problemu: skopiowanie zbyt dużego fragmentu zamiast samego hasła.

## Update 7 - Konta pracowników, hasła, własny profil i nawigacja

Data: 2026-07-03

- Dodałem tworzenie konta razem z pracownikiem lub później w jego profilu, własne albo automatycznie generowane hasło początkowe i jednorazowy podgląd wygenerowanego hasła.
- Dodałem zmianę własnego hasła, reset administracyjny, wymuszoną zmianę hasła początkowego i unieważnianie dotychczasowych sesji.
- Hasła pozostają hashami BCrypt; istniejącego hasła nie można odczytać. Audyt nie zawiera haseł ani hashy.
- Dodałem historię zmian konta z autorem i czasem oraz panel ról i indywidualnych zakazów, bez możliwości usunięcia własnych ograniczeń.
- Dodałem własny profil pracownika i miesięczne kwoty wynagrodzeń; dla stawki godzinowej jest to opisany szacunek 52/12, nie rzeczywista lista płac.
- Dodałem menu użytkownika z ikoną, opcjami Mój profil / Zmień hasło / Wyloguj oraz zwijany pasek boczny z ikonami, najechaniem, obsługą klawiatury i pinezką.
- Dodałem migrację V8 oraz testy cyklu konta i dokumentację `docs/account-lifecycle.md`.

Weryfikacja: pełny build Java/TypeScript; wcześniejsze testy HTTP/SQL oraz nowe testy cyklu konta zakończone PASS. Sprawdziłem blokady ograniczonego administratora, brak cudzych stawek w API, własny profil, historię i unieważnianie sesji. UI sprawdziłem w osobnym podglądzie z syntetycznymi kontami; menu boczne rozwija się do 254 px i zwija do 76 px.

Wymagane działania: po aktualizacji zalogować się ponownie. Nowe i resetowane konta muszą zmienić hasło początkowe. Kwoty godzinowe miesięczne pozostają szacunkiem do czasu dodania ewidencji czasu pracy.

## Hotfix 7.1 - Równe odstępy menu bocznego

Data: 2026-07-07

- Usunąłem rozciąganie wierszy siatki na całą wolną wysokość nawigacji. Pozycje są układane od góry według wysokości zawartości, z dotychczasowymi odstępami i przewijaniem.
- Sprawdziłem w przeglądarce menu rozwinięte i zwinięte: wszystkie dziesięć pozycji ma jednakową wysokość 49 px. TypeScript i produkcyjny build frontendu przeszły; poprawka uruchomiona pod localhost:8088.

Weryfikacja: w źródłowym wpisie nie zapisałem osobnego wyniku sprawdzenia.

## Update 8 - Hierarchia firmy i grupy pracowników

Data: 2026-07-11

- Organizacja: właściciel, sekcja zarząd, sekcja szefowie działów, sekcja pracownicy, z przypisaniem działów do nadzorujących członków zarządu.
- Osobny dział Administracja, bez automatycznego przenoszenia pracowników. Funkcja w firmie i rola techniczna konta pozostają odrębne.
- Zarząd zarządza tylko przydzielonym nadzorem; szefowie - grupami własnego działu. Funkcja nie nadaje automatycznie praw HR, płac ani haseł.
- Grupy zespołowe, projektowe i obowiązków: lider, cel, członkowie, archiwizacja, wersjonowanie i audyt. Lider może zmieniać skład swojej grupy. Do 200 osób, jedna osoba może należeć do wielu grup.
- Pracownicy: poziom organizacyjny i oznaczenie liderów na liście; funkcje, przełożeni i grupy w profilu; historia nominacji i członkostwa.
- Migracja V17, testy organization-groups.mjs i dokumentacja docs/organization-and-groups.md.
Weryfikacja: testy hierarchii i grup oraz regresja edycji pracowników, działów, cyklu stanowisk, przeniesień zbiorowych, zamówień i kont przeszły na izolowanej bazie. Sprawdziłem widok na fikcyjnych danych i odczyt po wdrożeniu pod localhost:8088.

## Update 9 - Mój dział i słownik stanowisk

Data: 2026-07-14

- Dodałem zakładkę Mój dział z informacjami o aktualnym zespole i słownikiem stanowisk.
- Stanowiska wybiera się z listy danego działu przy dodawaniu pracownika i przy awansie; API nie tworzy ich samodzielnie z tekstu.
- Dodałem tworzenie, edycję, dezaktywację i przywracanie stanowisk oraz usuwanie nieużywanych pozycji. Użyta historia jest chroniona.
- Kierownicy zarządzają stanowiskami tylko we własnym aktualnym dziale; administratorzy i właściciel zgodnie z uprawnieniami. Stanowisko nie nadaje uprawnień IAM.
- Dodałem migrację V11, testy zakresu działowego i nieaktywne przyciski przyszłych czatów oraz ról działowych.
- Plan dalszej rozbudowy zapisałem w `docs/department-module.md`. Ograniczeni administratorzy nie mogą delegować pełnego dostępu jako obejścia zakazów.

Weryfikacja: pełny build; testy dostępu działowego, kierownika, DENY, CRUD, duplikatów stanowisk, ochrony historii i odebrania dostępu po wyjściu z działu zakończone PASS. Regresja logowania, kont oraz edycji pracowników, umów, stawek i okresów zatrudnienia zakończona PASS. W przeglądarce dodałem stanowisko na danych testowych i wybrałem je w formularzu pracownika. Główna aplikacja na porcie 8088 została zaktualizowana i sprawdzona.

## Hotfix 9.1 - Przejście do grup wybranego działu

Data: 2026-07-18

- W nagłówku informacji w zakładce Mój dział dodałem przycisk Grupy działu. Otwiera Organizację z wybranym działem i kieruje fokus do jego grup.
- Dodałem opis, kto tworzy grupy i jakie możliwości ma lider. Zwykły pracownik może przejść do listy, ale kontrola tworzenia i edycji nadal pozostaje po stronie backendu.
- Potwierdziłem aktywną funkcję DEPARTMENT_HEAD, aktualną przynależność do Magazynu i efektywne groups.manage dla test.szef.magazyn. Bez poszerzania jego uprawnień. Weryfikacja TypeScript i produkcyjny build frontendu przeszły.

Weryfikacja: w źródłowym wpisie nie zapisałem osobnego wyniku sprawdzenia.

## Update 10 - Obowiązki, uprawnienia stanowisk i wyszukiwanie

Data: 2026-07-21

- Mój dział: obowiązki i reguły Dozwolone/Zabronione z zamkniętej puli operacyjnej przypisanej do działu. Kontrola na backendzie i SQL; brak delegowania HR, płac, haseł lub administracji.
- Można nadać tylko posiadane uprawnienie. Zakaz ma pierwszeństwo, dotyczy bieżącego działu i działa również po dezaktywacji stanowiska. Aktywne nadania wymagają aktualnego zatrudnienia.
- Stanowiska: po 10 na stronę, wyszukiwanie od 11 pozycji.
- Pracownicy: wyszukiwanie po ID, numerze, e-mailu, imieniu, nazwisku i dziale; kryteria po spacji zawężają wynik; paginacja po 10.
- Migracja V12 zachowuje istniejące dane i dodaje polityki stanowisk oraz oddzielne prawa wydania/przyjęcia towaru.

Weryfikacja: w źródłowym wpisie nie zapisałem osobnego wyniku sprawdzenia.

## Update 11 - Katalog modułów, pule działowe i zamówienia

Data: 2026-07-25

- Administracja: katalog modułów i uprawnień, planowane rozszerzenia, pule dostępne dla działu oraz osobna zgoda na delegowanie przez kierownika.
- Mój dział: przywileje jako checkboxy, domyślnie odznaczone. Backend zapisuje brak zgody jako DENY. Usunąłem odczyt/wysyłanie czatów z uprawnień stanowisk; przyszłe czaty kontrolują członkostwo.
- Zasady zakupów: kategorie, działy, limity pojedynczego zamówienia PLN oraz wskazane aktywne osoby z księgowości.
- Zamówienia: pozycje, złożenie do zatwierdzenia, kolejka przypisana do konkretnych księgowych, decyzja i jej historia. Zakaz podejmowania decyzji o własnym zamówieniu; administrator nie omija wskazania w regule.
- Migracje V13-V15 i testy integracyjne. Dokumentacja: docs/governance-and-orders.md.

Weryfikacja: w źródłowym wpisie nie zapisałem osobnego wyniku sprawdzenia.

## Hotfix 11.1 - Czytelne przywileje i wyrównane formularze

Data: 2026-07-29

- Przywileje stanowiska jako zwarte kafelki z checkboxem i stanem Tak/Nie. Nowe stanowisko domyślnie ma Nie; zaznaczenie wyróżnia kafelek kolorem. Oddzieliłem sekcję przywilejów od obowiązków i ograniczono puste odstępy.
- Zwinięte menu: równe marginesy aktywnego przycisku (12 px) i wycentrowana ikona. Ukryty tekst nie rozszerza tła przycisku.
- Wspólne formularze: wyrównanie pól mimo tekstu pomocniczego, spójna wysokość 44 px, ostrzeżenia pod formularzem na pełnej szerokości. Przegląd awansu, umowy, stawki i dodawania pracownika.
- Poprawiłem podpisy otwartego menu przy wąskim ekranie, dopasowanie kafelków narzędzi działu oraz komunikat pustego wyszukiwania stanowisk.
- HTML wymaga ponownego sprawdzenia aktualności w przeglądarce, aby ograniczyć wyświetlanie starszej wersji po wdrożeniu.
Weryfikacja: kompilacja TypeScript/Vite, wizualny przegląd formularzy, pomiary geometrii menu i pól, brak poziomego przepełnienia formularza przy szerokości 390 px. Zmiany dotyczą frontendu; zasady dostępu pozostają w backendzie.

## Update 12 - Wycofanie i dezaktywacja stanowisk, ostrzeżenia obsady

Data: 2026-08-01

- Rozdzieliłem wycofanie stanowiska z nowych przypisań (uprawnienia obecnych i zaplanowanych przypisań pozostają) oraz dezaktywację (ALLOW przestaje działać, DENY i historia pozostają).
- Przed zmianą statusu pokazuję aktualnych i zaplanowanych pracowników oraz przywileje. Token potwierdzenia i wersja stanowiska chronią przed zatwierdzeniem nieaktualnej listy. Transakcja blokuje stanowisko na czas zmiany; baza odrzuca nowe przypisania wycofanych lub nieaktywnych stanowisk.
- Lista pracowników: żółta kropka z opisem tekstowym, żółte podsumowanie całej firmy oraz filtr osób wymagających uwagi. Rozróżniam brak stanowiska, stanowisko dezaktywowane, wycofane i nieaktywny dział. Byli pracownicy bez aktualnego zatrudnienia nie są oznaczani jako brak obsady. Ostrzeżenie widoczne również w profilu.
- Wspólne ostrzeżenia dostępności czynności w Moim dziale, Pracownikach, Administracji i Zamówieniach. Katalog praw steruje monitorowaniem: nowy przywilej domyślnie jest objęty sprawdzaniem po wdrożeniu i udostępnieniu w puli działu. Dla istniejących praw wymagam pokrycia stanowiskami przy tworzeniu zamówień.
- Brak pokrycia oznacza brak aktywnego stanowiska z ALLOW; wycofane, ale aktywne stanowisko nadal zapewnia pokrycie. Ostrzeżenie nie twierdzi, że administrator lub inne indywidualne nadanie nie może wykonać czynności. Nie jest to kontrola liczby pracowników aktualnie posiadających efektywne uprawnienie.
- Używanego kiedykolwiek stanowiska nadal nie można trwale usunąć. Migracja V16, testy position-lifecycle.mjs i regresja istniejących modułów.

Weryfikacja: w źródłowym wpisie nie zapisałem osobnego wyniku sprawdzenia.

## Update 13 - Zbiorowe przenoszenie pracowników

Data: 2026-08-05

- Przycisk w podsumowaniu osób wymagających uwagi otwiera wybór dezaktywowanego stanowiska, osób, aktywnego celu w tym samym dziale i daty obowiązywania.
- Wybór między stronami, wyszukiwanie i zaznaczanie widocznej strony; do 100 osób w jednym zapisie.
- Podsumowanie przed zatwierdzeniem, kontrola wersji i statusów oraz zapis całej grupy w jednej transakcji. Konflikt lub błąd oznacza brak częściowych zmian.
- Historia każdej osoby z autorem, czasem, datą obowiązywania, poprzednim i nowym stanowiskiem oraz wspólnym identyfikatorem operacji. Umowy, płace i późniejsze zaplanowane zmiany pozostają zachowane.
- Dokumentacja: docs/bulk-position-transfers.md. Testy: database/sqlserver/tests/bulk-position-transfers.mjs. Bez nowej migracji SQL.

Weryfikacja: w źródłowym wpisie nie zapisałem osobnego wyniku sprawdzenia.

## Update 14 - Konta do ręcznych testów

Data: 2026-08-08

- W lokalnej bazie utworzyłem 18 fikcyjnych kont: jednego właściciela, po członku zarządu, szefie, liderze i dwóch pracowników dla Magazynu, Księgowości i Administracji oraz pełnego i ograniczonego administratora.
- Trzy oznaczone grupy TEST, fikcyjne umowy i miesięczne wynagrodzenia. Dwie osobne kategorie i reguły zamówień TEST z wyznaczonymi dwiema testowymi księgowymi. Istniejące konto admin i dotychczasowe reguły zachowałem.
- Puste dotąd przypisanie jedynego właściciela powiązałem z test.wlasciciel, z audytem. Pozostałe nominacje, nadzór, grupy i konta utworzyłem przez API aplikacji.
- Unikalne losowe hasła początkowe z wymuszeniem zmiany przy pierwszym logowaniu; baza przechowuje BCrypt. Loginy, hasła, opisy oraz scenariusze zapisałem w ignorowanym przez Git folderze .local/Konta-testowe.md. Lokalny plik stanu pozwala wznowić przygotowanie bez dublowania kont.
- Generator database/sqlserver/seed-test-accounts.mjs uruchamia się wyłącznie jawnie z --local-demo, nigdy automatycznie ani jako migracja. Nie zastępuje już wskazanego właściciela ani nadzoru innej osoby. Po zmianie haseł przez testującego nie należy ponownie uruchamiać weryfikacji haseł początkowych.
- Sprawdziłem logowanie, poziomy organizacyjne, prawa pełnego i ograniczonego administratora, brak uprawnień HR/płac/haseł u pozostałych kont, wymuszenie zmiany hasła i format hashy wszystkich 18 kont. Bez nowej migracji lub przebudowy aplikacji.

Weryfikacja: w źródłowym wpisie nie zapisałem osobnego wyniku sprawdzenia.

## Update 15 - Edycja pracowników, awanse i powroty do firmy

Data: 2026-08-12

- Dodałem edycję danych osobowych, działu i stanowiska, umów oraz stawek z datą obowiązywania.
- Dodałem historię zmienionych pól: kto, kiedy, od kiedy, poprzednia i nowa wartość; historia wynagrodzeń jest filtrowana przez API według uprawnień.
- Dodałem osobne okresy zatrudnienia, zakończenie okresu i ponowne zatrudnienie po przerwie na tej samej karcie pracownika.
- Awans może zmienić samo stanowisko bez zmiany działu; wcześniejsze stanowisko pozostaje w historii przypisań.
- Dodałem transakcyjne zapisy, kontrolę wersji zapobiegającą nadpisywaniu zmian, migracje V9-V10 i testy `employee-edits.mjs`.

Weryfikacja: pełny build, testy HTTP/SQL edycji, uprawnień, e-mail, wyścigu zapisów, awansów i przerw w zatrudnieniu zakończone PASS. Regresja cyklu kont zakończona PASS. W przeglądarce zapisałem testową podwyżkę i awans, sprawdziłem blokadę `123`; główne API odrzuca takie imię kodem 400. W głównej bazie potwierdziłem V9 i V10 oraz brak zduplikowanych e-maili.

Wymagane działania: odświeżyć aplikację i zalogować się ponownie. Wcześniejsze, niepoprawne imiona można poprawić przez Edytuj dane; dane historyczne o przerwach należy uzupełnić w Okresach zatrudnienia.

## Hotfix 15.1 - Walidacja danych pracownika

Data: 2026-08-16

- Zablokowałem cyfry w imieniu i nazwisku po stronie formularza i API.
- Znormalizowałem e-mail i wymusiłem unikalność także przy równoczesnych zapisach.
- Zachowałem adres przy starszej karcie i usunąłem go z nowszych duplikatów po uzyskaniu zgody, bez usuwania kart, kont i umów.
- Poprawiłem wybór aktualnego działu i rodzaju umowy po wczytaniu słowników.

Weryfikacja: sprawdziłem odrzucanie niepoprawnego imienia, konflikt e-maila, równoczesne zapisy i zachowanie danych przy błędzie.

## Update 16 - Kalendarz tygodniowy

Data: 2026-08-19

- Zakładka Kalendarz: poniedziałek-niedziela, wiersze godzin, daty, bieżący czas, nawigacja tygodni, rozdzielanie wizualne nakładających się i wielodniowych wydarzeń. Panel pełnych szczegółów po kliknięciu, domyślnie bieżące/najbliższe wydarzenie.
- Tworzenie wydarzenia z opisem, miejscem, zakresem czasu i osobami od poziomu aktywnego lidera grupy, z kontrolą zakresu organizacyjnego na serwerze. Osoby podległe są potwierdzone, przełożeni i równi są zaproszeni. Przyjmowanie zaproszeń i powiadomienia pozostają do kolejnego etapu.
- Kolizje z potwierdzonymi spotkaniami pokazują osobę i zajęte godziny bez treści prywatnych wydarzeń. Obowiązkowy aktualny podgląd, jawne potwierdzenie zapisu mimo kolizji oraz blokowanie pracowników przy równoczesnym zapisie.
- Anulowanie z wersją i zachowaniem audytu. Widoczność własnych wydarzeń/zaproszeń; pełny administrator i właściciel mają pełny podgląd. Role organizacyjne nie nadają dostępu do cudzych spotkań bez uczestnictwa.
- Migracja V18, nowy niedelegowalny przywilej calendar.events.create, czasy UTC w SQL i Europe/Warsaw w UI. Szczegóły i ograniczenia: docs/calendar.md. Testy: database/sqlserver/tests/calendar.mjs.
Weryfikacja: testy kalendarza, hierarchii/grup, zamówień/uprawnień i kont przeszły na izolowanej bazie. W przeglądarce sprawdziłem nakładanie wydarzeń, panel szczegółów, statusy uczestników, podgląd kolizji, blokadę zapisu bez potwierdzenia i unieważnianie podglądu po zmianie daty. Po wdrożeniu potwierdziłem odczyt API głównej aplikacji; fikcyjnych wydarzeń nie dodawano do głównej bazy.

## Update 17 - Komunikator użytkowników

Data: 2026-08-23

- Rozmowy prywatne i grupy z listą ograniczoną do własnych rozmów/członkostwa. Wyszukiwanie rozmówcy, nieprzeczytane wiadomości, stronicowana historia, zarządzanie i opuszczanie grup. Administrator i właściciel nie mają podglądu cudzych rozmów bez członkostwa.
- Konto test (echo), bez możliwości logowania, widoczne wyłącznie administratorom i właścicielowi. Odsyła dokładnie tekst oraz bajty plików z identycznym SHA-256; każda rozmowa z echo jest prywatna dla jej uczestnika.
- Limit 500 słów / 4000 znaków UTF-16, do 5 plików po 10 MiB. Pliki w trwałym wolumenie, metadane w SQL, pobranie z kontrolą dostępu i sumą kontrolną. Bezpieczne ponawianie wysyłania chroni przed duplikatami i ponowną odpowiedzią echo.
- Zakładki zachowują daną wiadomość z załącznikami. Retencja domyślnie 30 dni, konfigurowalna przez pełną administrację, z wersją, audytem i potwierdzeniem skrócenia. Wygasłe dane są wyłączane z API od razu; zadanie cykliczne usuwa je fizycznie i zbiera osierocone pliki. Pusta wygasła rozmowa znika z listy.
- Migracje V19-V20, trwały wolumen chat-files, zwiększony limit przesyłania w Spring i Nginx. Poprawiona obsługa pustych odpowiedzi API po udanym zapisie.
- Dokumentacja: docs/messaging.md. Testy: database/sqlserver/tests/messaging.mjs - prywatność, echo, Unicode i końce linii, pliki i limity, CSRF, wyścigi DM/ponowień, historia dołączenia, zakładki, retencja i fizyczne usuwanie plików.
Weryfikacja: powyższe testy przeszły, w tym ponowienie pliku bez podwójnego echo i odebranie dostępu po zmianie roli administratora. Regresja kont, hierarchii/grup i kalendarza również przeszła. W przeglądarce potwierdziłem wysyłanie, odpowiedź echo, zakładki, konfigurację retencji i widoczność pola wysyłania. Po wdrożeniu potwierdziłem odczyt głównego API i prawa zapisu wolumenu. Fikcyjne rozmowy pozostały wyłącznie w bazie testowej i zostały posprzątane.

## Update 18 - Magazyn powiązany z zamówieniami

Data: 2026-08-26

- Katalog rodzin i wariantów SKU: płyty GK, wkręty, gwoździe, cement, farby, narzędzia i pozostałe kategorie. Cechy typowane, marka, wymiary, kolor, przeznaczenie i powłoka; wyszukiwanie po wielu słowach i stronicowanie.
- Narzędzia: zasilanie, model, system/napięcie/pojemność baterii, bateria i jej liczba, ładowarka, własne opakowanie/walizka oraz akcesoria. Egzemplarze z numerem ewidencyjnym, SN i kopią wyposażenia, wydaniem konkretnemu pracownikowi i zwrotem.
- Jednostki i opakowania per SKU, np. worek 25 kg lub pudełko 1000 sztuk. Zamówienia katalogowe zapisują kopię cech i przelicznika oraz magazyn docelowy. Zachowałem zamówienia ręczne bez automatycznych stanów.
- Przyjęcia częściowe i pełne zatwierdzonych zamówień, niezależne przyjęcie ze wskazaniem dokumentu, wydania materiałów i historia. Magazyn docelowy może obsługiwać zakupy innego działu; lista odbioru nie ujawnia cen ani całego zamówienia.
- Zatwierdzenie nie zwiększa stanu; robi to przyjęcie. Wersje, blokady, identyfikatory ponowień, kontrola ilości i transakcje chronią przed podwójnym przyjęciem, ujemnym saldem i podwójnym wydaniem narzędzia. Duplikat numeru narzędzia wycofuje całą dostawę.
- Konfiguracja kategorii zakupowych, cech, jednostek, magazynów i lokalizacji w UI. Uprawnienia serwerowe korzystają z istniejących pul i ograniczeń; katalog nie nadaje automatycznie nowych zasad zakupów.
- Migracja V21. Dokumentacja docs/inventory.md; test inventory.mjs i regresja governance-orders.mjs przeszły. W przeglądarce sprawdziłem warianty, cechy wyposażenia, częściową dostawę i formularz zamówienia z SKU oraz opakowaniem.
- Wdrożyłem pod localhost:8088 i potwierdziłem odczyt magazynu, zamówień, komunikatora, kalendarza i pracowników. Fikcyjne dane pozostawały wyłącznie w izolowanej bazie testowej; po weryfikacji usunąłem je wraz z pomocniczymi kontenerami.

Weryfikacja: w źródłowym wpisie nie zapisałem osobnego wyniku sprawdzenia.

## Update 19 - Hale, sektory i czytelna nawigacja magazynu

Data: 2026-08-30

- Wdrożyłem pod localhost:8088. Odczyt głównego API i nowego frontendu przeszedł bez zmiany rzeczywistych stanów. Fikcyjne dane i pomocnicze kontenery testowe posprzątałem.
- Osobna karta "Miejsce pracy" z wyborem hali i sektora oraz ścieżką wybranego miejsca. Nawigacja podzielona na Zasoby, Dokumenty i historia oraz Ustawienia.
- Widok "Hale i sektory": tworzenie hali wraz z sektorami, zestaw A/B/C, dodawanie sektorów do istniejącej hali oraz zmiana nazw i oznaczeń. Nowe sektory zaczynają z pustym stanem; zmiana nazwy zachowuje dotychczasowe dane i dokumenty.
- Zakres warehouse.catalog.manage sprawdzany po stronie serwera, unikalne kody, atomowe tworzenie, ochrona przed równoczesną edycją i audyt przed/po. Wykorzystałem istniejącą strukturę SQL, bez nowej migracji i zależności.
Weryfikacja: build Java/JUnit i TypeScript/Vite, pełny inventory.mjs z regresją przyjęć/wydań oraz nowymi testami struktury, konfliktów, zakresów i zachowania stanów przeszły. W przeglądarce potwierdziłem układ, utworzenie hali A/B/C i dodanie sektora D na izolowanych danych.

## Update 20 - Przykładowy magazyn do testów użytkownika

Data: 2026-09-03

- Na życzenie dodałem do głównej lokalnej bazy osiem produktów z oznaczeniem DEMO: trzy kolory płyt GK, wkręty do drewna i metalu, cement oraz wkrętarkę i młotowiertarkę akumulatorową. Dedykowane kategorie DEMO korzystają z istniejącej testowej zasady zakupów, bez zmieniania pozostałych kategorii i uprawnień.
- Przygotowałem stany początkowe do wydań oraz osobne zatwierdzone zamówienie z ośmioma nieprzyjętymi pozycjami, o wartości 4956 PLN. Narzędzia mają po dwie baterie, ładowarkę, walizkę i akcesoria; dwa dostępne egzemplarze można wydać pracownikowi.
- Skrypt database/sqlserver/seed-inventory-demo.mjs uruchamiany wyłącznie jawnie z --local-demo. Kopia lokalnego stanu wykonania i stałe identyfikatory przyjęć zabezpieczają ponawianie przed podwojeniem ilości. Bez migracji, resetowania testów i zmiany haseł kont.
- Przykładowa decyzja jest jawnie oznaczona jako wygenerowana przez administratora; zachowałem weryfikację wskazanego testowego zatwierdzającego przez trigger SQL oraz źródło w audycie. Instrukcja testowania i ilości: .local/Magazyn-demo.md.
- Weryfikacja odczytu API i ponownego wykonania skryptu przeszła: nadal osiem produktów, dwa początkowe egzemplarze narzędzi i jedno zamówienie z ośmioma pozycjami do przyjęcia, bez ponownego zwiększenia stanów.

Weryfikacja: w źródłowym wpisie nie zapisałem osobnego wyniku sprawdzenia.

## Update 21 - Filtry materiałów i narzędzi

Data: 2026-09-06

- Katalog, stany i egzemplarze narzędzi: filtry kategorii, jednostki/opakowania i zasilania, połączone z wyszukiwaniem. Katalog i stany mają wybór materiałów/narzędzi, a egzemplarze dodatkowo dostępność oraz wyszukiwanie po numerze narzędzia, SN i pracowniku. Przycisk czyszczenia filtrów i komunikaty braku wyników.
- Jednostka obejmuje opakowania z przeliczników SKU, np. worek cementu i pudełko wkrętów. Filtry korzystają ze słowników, więc nowe kategorie i sposoby zasilania nie wymagają dopisywania przycisków w kodzie.
- Filtrowanie odbywa się na serwerze przed stronicowaniem; zachowałem zakresy uprawnień, walidację i parametryzowane zapytania. Zasilanie egzemplarza jest sprawdzane według kopii wyposażenia z przyjęcia, również dla starszych zamówień.
Weryfikacja: produkcyjne buildy TypeScript/Vite i Java przeszły. Test inventory.mjs obejmuje kombinacje filtrów, opakowania, stronicowanie 21 wyników, dosłowne znaki LIKE, błędne parametry, status i historyczne zasilanie narzędzi; regresja operacji magazynowych przeszła. W przeglądarce potwierdziłem wybór zielonej płyty GK i dostępnego narzędzia akumulatorowego. Wdrożyłem pod localhost:8088; odczyt filtrów oraz zachowanie produktów DEMO i dostaw potwierdziłem bez zmiany stanów głównej bazy. Dane podglądu i pomocnicze kontenery posprzątałem.

## Update 22 - Przyjęcie i wydanie bezpośrednio przy produkcie

Data: 2026-09-10

- Przyciski "Przyjmij towar" i "Wydaj towar" w katalogu i na liście stanów, zgodnie z prawami wybranej lokalizacji. Przyjęcie jest dostępne również przed pierwszym zapisem stanu; wybrany produkt pozostaje wskazany w formularzu.
- Przyjęcie domyślnie korzysta z zatwierdzonej dostawy danego produktu. Przy wielu pozycjach użytkownik wybiera właściwą; przy braku zamówienia otwiera się przyjęcie niezależne. Ostrzeżenie informuje, że niezależne przyjęcie nie rozlicza istniejącego zamówienia.
- Wydanie sprawdza aktualny stan lokalizacji, uzupełnia formularz i pokazuje ilość dostępną. Zerowy stan blokuje wydanie; istniejąca kontrola serwerowa chroni przed zmianami równoczesnymi. "Wydaj narzędzie" prowadzi do listy wybranego produktu, gdzie trzeba wskazać konkretny egzemplarz i pracownika.
- Przyciski końcowe: "Potwierdź przyjęcie" i "Potwierdź wydanie". Stan zmienia dopiero potwierdzona operacja; istniejące transakcje, historia, ponowienia i audyt pozostają używane.
Weryfikacja: TypeScript i produkcyjny build przeszły. Na izolowanej bazie w przeglądarce potwierdziłem wybór dostawy cementu, wydanie płyty z aktualnym stanem i przyjęcie narzędzia z numerem egzemplarza. Wdrożyłem frontend pod localhost:8088 i potwierdziłem nową paczkę aplikacji; rzeczywistych stanów nie zmieniano, dane podglądu i kontenery posprzątałem.

## Update 23 - Osobne, zbiorowe wydanie materiałów i narzędzi

Data: 2026-09-14

- "Nowe wydanie" u góry magazynu zastępuje przyciski wydania przy pojedynczych produktach. Jeden formularz obejmuje wiele materiałów z ilościami oraz konkretne egzemplarze narzędzi, wspólny cel/projekt i odbiorcę. Narzędzia wymagają aktualnie zatrudnionego pracownika; same materiały mogą mieć odbiorcę opcjonalnego. Przyjęcie produktu pozostaje przy jego wierszu.
- Jeden dokument WYD zapisuje wszystkie pozycje atomowo. Błąd dowolnej pozycji wycofuje cały zestaw. Kontrola uprawnień, dostępności, precyzji jednostek i wersji narzędzi, blokady w stałej kolejności, UUID i hash ponowień zabezpieczają przed częściowym lub podwójnym wydaniem.
- Zakładka "Dokumenty wydań" zawiera odbiorcę, autora, datę, cel oraz zapisane nazwy/SKU/jednostki i listę egzemplarzy. Poszczególne ruchy historii mają numer dokumentu i klucze do jego pozycji. Zwroty narzędzi pozostają dostępne przy egzemplarzach.
- Migracja V23, nowe tabele dokumentów/pozycji, bez nadawania użytkownikom dodatkowych praw. Dokumentacja docs/inventory.md uzupełniona.
Weryfikacja: produkcyjne buildy i rozszerzony inventory.mjs przeszły. Potwierdziłem atomowy dokument mieszany, wycofanie całości po błędzie kolejnej pozycji, odrzucanie duplikatów, uprawnienia, wyścig o egzemplarz, dwa równoczesne ponowienia z jednym UUID i powiązania rejestru. W przeglądarce zapisałem na danych testowych 2 materiały i 1 narzędzie, sprawdziłem dokument oraz odbiorcę/autora/datę. Po wdrożeniu pod localhost:8088 odczyt dokumentów i dotychczasowych modułów przeszedł bez zmiany rzeczywistych stanów. Dane i kontenery testowe posprzątałem.

## Update 24 - Czytelny katalog, okno produktu i przyjęcie zbiorowe

Data: 2026-09-17

- Katalog: etykiety typu "Materiał | kilogram" i "Narzędzie | sztuka" oraz osobna dostępna ilość wybranej lokalizacji, np. 125 kg / 2 szt. Stany są pobierane wyłącznie przy prawie odczytu, z komunikatem braku dostępu; narzędzia liczone jako dostępne egzemplarze.
- Karta, edycja i tworzenie produktu w natywnym oknie modalnym nad listą, z własnym przewijaniem, zamknięciem/Escape, fokusem i widocznym błędem zapisu. Nie trzeba przewijać do końca katalogu.
- Osobne "Nowe przyjęcie" z wieloma pozycjami materiałów i narzędzi, z zamówień lub niezależnie. Przycisk przy produkcie otwiera ten sam formularz z wybraną pozycją. "Potwierdź całe przyjęcie" tworzy jeden PZ z autorem, datą i listą przyjętych pozycji/egzemplarzy.
- Atomowy zapis do 50 pozycji i 100 egzemplarzy, oryginalne wersje wszystkich zamówień, częściowe i pełne dostawy, unikalne numery narzędzi, UUID/hash ponowień i pełne wycofanie po błędzie. Wiele pozycji tego samego zamówienia obsługiwane w jednej transakcji, bez mylenia własnej zmiany wersji z konfliktem innego użytkownika.
- Migracja V24 i nowe tabele dokumentów PZ; istniejące uprawnienia przyjęć, przeliczniki, kopie wyposażenia, historia i audyt zachowane. Dokumentacja docs/inventory.md uzupełniona.
Weryfikacja: buildy Java/JUnit i TypeScript/Vite oraz rozszerzony inventory.mjs przeszły. Testy obejmują wielopozycyjne przyjęcie jednego zamówienia z pierwotną wersją, częściowe/pełne dostawy, ponowienia, uprawnienia i rollback po kolizji numeru narzędzia. W przeglądarce potwierdziłem typ/jednostkę z ilością, kartę i edycję w oknie oraz zapis PZ z cementem z zamówienia, płytą GK i narzędziem; ilości w katalogu odświeżyły się poprawnie. Wdrożyłem pod localhost:8088, odczyt głównego API i nowego frontendu przeszedł bez zmiany rzeczywistych stanów. Dane i kontenery testowe posprzątałem.

## Update 25 - Minima magazynowe, uzupełnienia i faktury PDF

Data: 2026-09-21

- Minimum i stan docelowy per produkt/magazyn, z wersją i audytem. Dostępny stan agreguje lokalizacje, narzędzia liczone są jako dostępne egzemplarze. Żółte ostrzeżenia obejmują również produkty bez wcześniejszych stanów i są niezależne od filtrów; przycisk "Pokaż braki". Minimum 0 wyłącza alert.
- Zamówienie uzupełniające z ostrzeżenia: ilość do celu po odjęciu nieprzyjętych otwartych zamówień, przelicznik opakowania i cena jednostkowa. Istniejące zasady kategorii/działu, limity i konkretne osoby zatwierdzające pozostają obowiązkowe. UUID, blokada i ponowne liczenie braku chronią przed podwójnym uzupełnieniem. Zapis minimum wymaga zarządzania katalogiem, a zamawianie własnych praw zakupowych.
- Pierwsza zakładka "Faktury": działy zgodnie z uprawnieniami, przesyłanie PDF, opis, wyszukiwanie i stronicowanie listy, autor/data, oryginalny plik do pobrania. Podgląd przed zapisem i po zapisaniu rysuje strony w PDF.js, z nawigacją i powiększeniem, bez zależności od wtyczki PDF. Zasoby renderera są lokalne.
- Serwer weryfikuje rozszerzenie, nagłówek, zakończenie i strukturę PDF przez PDFBox: do 10 MB / 100 stron, bez szyfrowania/hasła, skryptów i osadzonych plików. SQL przechowuje oryginalne bajty, rozmiar, strony i SHA-256. Transakcje, unikalność pliku w dziale, UUID ponowień, CSRF i audyt. Oddzielne prawa invoices.read i invoices.manage w pulach i stanowiskach, bez automatycznych przydziałów.
- Migracja V22; dokumentacja docs/inventory.md i docs/invoices.md, wymagania zaktualizowane. Backend uruchamia testy JUnit przy budowie; Maven korzysta z pamięci podręcznej zależności.
Weryfikacja: JUnit walidatora PDF, TypeScript/Vite, test inventory.mjs (minima, sumowanie lokalizacji, zero stanów, wyścig uzupełnień, oczekujące zamówienia i częściowe dostawy), invoices.mjs (format, rozmiar, CSRF, zakresy, duplikaty/ponowienia i cofnięcie praw) oraz regresja governance-orders.mjs przeszły. W przeglądarce potwierdziłem ostrzeżenia, przeliczenie 100 kg na 4 worki, zapis fikcyjnego PDF i widoczną treść dokumentu z powiększeniem.
- Wdrożyłem pod localhost:8088. Potwierdziłem odczyt progów, alertów, listy faktur, lokalnego renderera oraz istniejących modułów bez zmiany rzeczywistych stanów. Nie ustawiono arbitralnych progów w głównej bazie. Fikcyjne minima i PDF pozostały w izolowanej bazie; posprzątałem je oraz pomocnicze kontenery po weryfikacji.

## Hotfix 25.1 - Zgodność podglądu faktur PDF

Data: 2026-09-24

- Poprawiłem zgodność renderera PDF ze starszym silnikiem przeglądarki.
- Ustawiłem poprawny typ MIME dla modułów .mjs.
- Poprawiłem wyświetlanie dat z już zapisanym oznaczeniem strefy Z.

Weryfikacja: zbudowałem frontend i sprawdziłem podgląd testowego PDF oraz wyświetlanie dat w przeglądarce.

## Update 26 - Rozliczanie dostaw od najstarszych zamówień i zwroty

Data: 2026-09-28

- Wdrożyłem pod localhost:8088. Migracja i odczyt głównego API, dokumentów, historii oraz nowego frontendu przeszły. Rzeczywistych ilości nie zmieniano; fikcyjne dane i kontenery testowe posprzątałem.
- Przyjęcie automatyczne w jednostkach podstawowych: najstarsze zatwierdzone zamówienia danego produktu i magazynu, częściowe dostawy, przenoszenie nadwyżki na następne, reszta poza zamówieniem. PZ pokazuje powiązania i aktualne braki. Opcjonalny ręczny wybór zamówienia pozostaje dostępny.
- Sposób użytkowania Zużywalne / Do zwrotu w karcie produktu i filtrach. Narzędzia egzemplarzowe zawsze zwrotne; wydanie wyposażenia zwrotnego wymaga pracownika. Kliny i zużywalne klipsy można ewidencjonować oddzielnymi SKU.
- Zwroty ilościowe przy szczegółach WYD, również dla niewykorzystanych materiałów zużywalnych. Ilości wydane/zwrócone/pozostałe, historia autora, daty i uwag. Zwrot zwiększa stan, ale nie rozlicza dostaw. Kontrola maksymalnej ilości, transakcje, UUID i zabezpieczenie równoczesnych zwrotów.
- Zwrot narzędzia wymaga potwierdzenia kompletności zachowanego zestawu. Przy brakach pozostaje wydane. Migracja V25, audyt i dokumentacja w docs/inventory.md.
Weryfikacja: Java/JUnit, TypeScript/Vite i pełny inventory.mjs przeszły. Nowe przypadki obejmują FIFO, nadwyżkę, części worków, ponowienia, równoczesne dostawy i zwroty, zakresy, wyposażenie zwrotne i obowiązkową kompletność. W przeglądarce potwierdziłem dostawę cementu z brakującą ilością, częściowy zwrot wkrętów oraz kompletny zwrot wkrętarki.

## Update 27 - Niekompletne zwroty, historia urządzenia i rozdzielenie magazynów

Data: 2026-10-02

- Wdrożyłem pod localhost:8088. Migracja V26 oraz odczyt głównego API, karty urządzenia, zamówień według magazynu i nowego frontendu przeszły. Rzeczywistych ilości i wyposażenia nie zmieniano; dane i kontenery testowe posprzątałem.
- Urządzenie można fizycznie zwrócić mimo braków. Zamyka to przypisanie do pracownika; status "W magazynie - wymaga uwagi", żółta kropka i komunikat wskazują problem. Niekompletne urządzenie nie może zostać ponownie wydane.
- Karta "Zestaw i historia" dla konkretnego ID/numeru ewidencyjnego/SN: elementy i ich ilości, braki/uszkodzenia, późniejszy zwrot albo uzupełnienie nowym elementem. Historia zachowuje autora, czas, opis, SN wymiany i stan przed/po; elementy zużywalne nie blokują urządzenia.
- Nowe zestawy rozpisują wyposażenie z opisu przyjęcia; wcześniejsze można wczytać lub uzupełnić ręcznie. Migracja V26, wersje i UUID chronią edycję i powtórzenia. Zachowałem trwałe ID urządzenia, a SN jest jego oznaczeniem producenta.
- Zamówienia mają widoczny magazyn docelowy i filtr. Przy kilku magazynach trzeba wskazać cel. FIFO, przyjęcie ręczne i minima nie dopasowują już zamówień po samym dziale. Zamówienia bez celu nie są automatycznie rozliczane; wydania i zwroty dotyczą sektora źródłowego.
Weryfikacja: Java/JUnit, TypeScript/Vite i pełny inventory.mjs przeszły. Testy obejmują fizyczny niekompletny zwrot, zamknięcie przypisania, blokadę wydania, wymianę/SN/historię, nieaktualne wersje, zakresy i ponowienia oraz niezależne zamówienia, dostawy, wydania i zwroty tego samego SKU w dwóch halach. W przeglądarce potwierdziłem brak jednej baterii, zwrot z ostrzeżeniem, uzupełnienie nową i ponowną dostępność.

## Update 28 - Listy kontrolne przyjęć, zwrot przy urządzeniu i osobne zwroty z budowy

Data: 2026-10-05

- Wdrożyłem pod localhost:8088. Migracja V27, odczyt głównego API i szablonu kontroli oraz nowy frontend przeszły weryfikację. Rzeczywistych ilości i wyposażenia nie zmieniano; fikcyjne dane i kontenery testowe posprzątałem.
- Zwrot narzędzia rozwija formularz bezpośrednio przy jego wierszu. Domyślnie odznaczone elementy, osobne zaznaczenia sztuk baterii i pole komentarza. Kontrola wraz z fizycznym zwrotem zapisuje rzeczywiste ilości oraz historię; brakujące lub niesprawne elementy dają żółte ostrzeżenie.
- Przy dostawie każdy egzemplarz ma taki sam formularz kontroli i komentarz. Można zwinąć kontrolę do podsumowania po wypełnieniu. Materiały i narzędzia mają osobne sekcje oraz grupy w wyborze produktu.
- "Nowe przyjęcie" rozdziela Dostawę od dostawcy od Zwrotu z budowy / nadwyżki. Zwroty materiałów wskazują źródłowe WYD, a urządzenia konkretny egzemplarz. Zwrot zwiększa stan bez rozliczania zamówień dostawców.
- Migracja V27, trwałe listy i komentarze, historia przed/po, atomowy zapis, zakresy, wersje i UUID/hash. Brak lub błąd listy nie powoduje częściowego zapisu.
Weryfikacja: Java/JUnit, TypeScript/Vite i rozszerzony inventory.mjs; scenariusze kontroli przy dostawie/zwrocie, odznaczonych braków, komentarzy, rollbacku, uprawnień, ponowień i pełnego zwrotu. W przeglądarce potwierdziłem formularz pod urządzeniem, niekompletny zwrot, zwinięcie i zapis kontroli nowej dostawy oraz materiałowy zwrot z budowy z aktualizacją ilości.

## Update 29 - Zestaw przy wydaniu, porównanie zwrotu i kompaktowa tabela narzędzi

Data: 2026-10-09

- Wdrożyłem pod localhost:8088. Migracja V28, odczyt głównego API i nowego frontendu przeszły. Rzeczywistych ilości ani przypisań nie zmieniano; fikcyjne dane i kontenery testowe posprzątałem.
- Lista kontrolna wydawanych elementów dla każdego urządzenia, domyślnie odznaczona, z komentarzem. Można przekazać część wyposażenia, np. jedną baterię bez ładowarki. Zapisany zestaw jest niezmiennie związany z konkretnym wydaniem i pracownikiem.
- Przy zwrocie porównuję ilości z zapisanym wydaniem. Elementów niewydanych nie trzeba oddawać; nadmiar jest odrzucany, a późniejsze dodatki do karty urządzenia nie obciążają pracownika. Dokument WYD i karta urządzenia pokazują przekazane elementy oraz zapisane porównania zwrotów.
- Migracja V28, historia pozycji przypisania, wersje, zakresy, transakcje i hash ponowień obejmujący listę wydania. Starszych nieznanych zestawów nie rekonstruuję - zwrot informuje o braku historycznej listy.
Weryfikacja: Java/JUnit, TypeScript/Vite i pełny inventory.mjs przeszły. Nowe testy: częściowy zestaw, obowiązkowe samo urządzenie, brak obowiązku oddawania niewydanej ładowarki, niezmienne WYD, nadmiar zwrotu, późniejsze dodatki do zestawu, ponowienia i porównanie. W przeglądarce potwierdziłem kompaktowy układ, wydanie jednej baterii bez ładowarki, właściwą listę zwrotu i historyczne porównanie 1/1 oraz 0/0.

## Hotfix 29.1 - Kompaktowy widok urządzeń

Data: 2026-10-12

- Wyrównałem zawartość wierszy narzędzi do góry.
- Ujednoliciłem przyciski szczegółów i zwrotu.
- Przeniosłem długi opis zestawu do rozwijanych szczegółów i poprawiłem prezentację liczb.

Weryfikacja: sprawdziłem tabelę, szczegóły zestawu i przyciski zwrotu w przeglądarce.

## Update 30 - Narzędzia pracownika i rejestr wydań

Data: 2026-10-16

- Wdrożyłem pod localhost:8088. Odczyt głównego API i nowy frontend przeszły weryfikację, bez zmian rzeczywistych stanów i przypisań. Fikcyjne dane oraz kontenery podglądu posprzątałem.
- Profil pracownika i "Mój profil" pokazują bieżące oraz historyczne wydania narzędzi: datę, wydającego, numer urządzenia/SN, magazyn i zapisany zestaw. Szczegóły porównują ilości wydane, zwrócone i brakujące przy zwrocie; aktualny stan zestawu jest pokazany osobno.
- Magazyn, sekcja "Komu wydano": odbiorcy z wybranego sektora, wyszukiwanie, filtry statusu i stronicowanie po 20. Dostęp wymaga warehouse.read w danej lokalizacji. Własne wydania są dostępne pracownikowi, cudze profile zgodnie z prawem przeglądania pracowników.
- Przygotowałem puste klasy/metody kontaktu i nieaktywne przyciski powiadomienia, wiadomości i e-maila. Nie wysyłają żadnych danych.
- Bez migracji i nowych zależności. Starsze wydania bez historycznej listy pozostają oznaczone jako nieznane.
Weryfikacja: Java/JUnit, TypeScript/Vite, pełny inventory.mjs z kontrolą zakresów i dostępu; przegląd własnego profilu, różnic zwrotu i rejestru magazynu w przeglądarce.

## Update 31 - Powiadomienia i przypomnienia magazynowe

Data: 2026-10-20

- Wdrożyłem pod localhost:8088. Migracja V29, skrzynka powiadomień, komunikator i nowy frontend przeszły odczytową kontrolę głównej instancji. Nie wysyłano przypomnień do rzeczywistych kont. Fikcyjne dane i kontenery posprzątałem.
- Dzwonek w nagłówku: czerwona kropka dla nieprzeczytanych, rozwijana skrzynka, oznaczanie pojedynczo przy przejściu do profilu lub wszystkich jako przeczytane. Kafelek powiadomień na pulpicie korzysta z tej samej skrzynki. Odświeżanie co 10 sekund.
- Magazyn, sekcja Komu wydano, sekcja szczegóły otwartego wydania: wysłanie powiadomienia lub przypomnienia w prywatnym czacie jako zalogowany nadawca. Pracownik musi mieć aktywne konto; wymagany odczyt sektora źródłowego.
- Wiadomość zawiera niezmienny zapis listy niezwróconych urządzeń z danego sektora: numer ewidencyjny/SN, SKU, nazwę, datę wydania i przekazane elementy zestawu. Rozwijana karta pokazuje szczegóły, a profil aktualne rozliczenie. Treść prosi o kontakt z nadawcą lub magazynem.
- Migracja V29 rozszerza istniejące powiadomienia i wiadomości. Wysyłka atomowa, UUID chroni ponowienia, kontrola odbiorcy i zakresu po stronie serwera. Wiadomości podlegają dotychczasowej retencji i zakładkom. E-mail nadal nieaktywny.
Weryfikacja: kompilacja Java/JUnit, TypeScript/Vite, test tool-reminders.mjs (izolacja odbiorców, odczyt, uprawnienia, zapis zestawu, ponowienia i równoczesne żądania) oraz kontrola w przeglądarce.
- Pełny messaging.mjs przeszedł także testy retencji i usuwania plików przy wymaganym testowym interwale czyszczenia 1 s. Potwierdziłem poprawne daty powiadomień w przeglądarce.

## Update 32 - Zbiorowe przypomnienia i działający pulpit

Data: 2026-10-23

- Wdrożyłem pod localhost:8088. Migracja V30 i odczyt głównego pulpitu, magazynu, skrzynki, komunikatora oraz kalendarza przeszły. Nie wysyłano przypomnień ani nie zmieniano układów rzeczywistych kont. Fikcyjne dane i kontenery posprzątałem.
- "Komu wydano": zaznaczanie pracowników przy otwartych wydaniach, wybór osób z bieżącej strony, usuwanie z wyboru i zachowanie wyboru między stronami. Limit 100 osób; jedna osoba jest liczona raz niezależnie od liczby narzędzi.
- Zbiorowe powiadomienia albo prywatne wiadomości. Każdy dostaje wyłącznie swoje niezwrócone narzędzia z wybranego sektora. Serwer dobiera listy samodzielnie, sprawdza uprawnienia i aktywne konto. Wynik pokazuje powodzenia i błędy osobno; problem jednego odbiorcy nie wycofuje wysyłki do pozostałych. UUID chroni ponowienia i równoczesne żądania.
- Działające kafelki: powiadomienia, materiały i narzędzia magazynu oraz niskie stany, prywatne rozmowy i liczba nieprzeczytanych, bieżące/najbliższe wydarzenie z przejściem do szczegółów. Osobne stany ładowania, błędów, pustych danych i braku dostępu; odświeżanie co 30 s, powiadomienia co 10 s.
- Personalizacja: włączanie/ukrywanie, przeciąganie nagłówków, kolejność także strzałkami, szerokość jednej/dwóch kolumn, anulowanie, domyślny układ. Zapis na koncie w SQL, dostępny po kolejnym logowaniu i na innym urządzeniu; kontrola wersji zapobiega nadpisaniu zmian z drugiego okna.
- Migracja V30 nadaje aplikacji dostęp do istniejącej tabeli układów. Układ ma wersję formatu 2; starsze układy są bezpiecznie otwierane jako domyślne. Bez nowych zależności.
Weryfikacja: Java/JUnit, TypeScript/Vite, bulk-reminders-dashboard.mjs (izolacja list dwóch odbiorców, kilka narzędzi jednej osoby, częściowe błędy, ponowienia/równoczesność, dostęp, trwałość i izolacja układów, konflikt wersji, dane magazynu i kalendarza). Przegląd w przeglądarce: edycja, zapis i odtworzenie układu, skrót do wydarzenia i wysyłka do dwóch fikcyjnych kont.

## Update 33 - Uporządkowany panel administratora

Data: 2026-10-27

- Wdrożyłem frontend pod localhost:8088 i potwierdziłem nową paczkę aplikacji. Dane oraz kontenery podglądu posprzątałem.
- Pięć osobnych widoków: Przegląd, Uprawnienia działów, Zamówienia, Moduły i uprawnienia oraz Komunikator. Menu z opisami, zaznaczeniem aktywnej sekcji i liczbą ostrzeżeń; na mniejszych ekranach układa się nad treścią.
- Przegląd pokazuje liczby działów, aktywnych modułów i zasad zamówień, ostrzeżenia konfiguracji oraz skróty do ustawień. W pulach widoczne są ostrzeżenia wybranego działu.
- Formularze zachowują wpisane dane przy przełączaniu sekcji w panelu. Dotychczasowe operacje zapisu i kontrola uprawnień pozostają używane.
Weryfikacja: TypeScript, produkcyjny build Vite oraz przegląd wszystkich sekcji i zachowania niezapisanego formularza w przeglądarce na izolowanym koncie testowym.

## Update 34 - Nowy pulpit i uporządkowany Mój profil

Data: 2026-10-30

- Wdrożyłem frontend pod localhost:8088 i potwierdziłem nową paczkę aplikacji. Sprawdziłem przejście z przypomnienia bezpośrednio do narzędzi i odczyt powiadomienia. Fikcyjne dane oraz kontenery podglądu posprzątałem.
- Nowy wygląd pulpitu: powitanie zależne od pory dnia, data w Europe/Warsaw, zielony nagłówek z ilustracją CSS, szybki dostęp do magazynu, komunikacji i profilu. Kafelki mają odrębne akcenty, czytelniejsze nagłówki i bardziej zwarte dane. Materiały rozwijane, bez rozciągania całego widoku.
- Edycję pulpitu przeniosłem do "Mój profil, sekcja Wygląd pulpitu". Wybór kafelków, kolejność strzałkami lub przeciąganiem, szerokość, schemat układu, zapis, anulowanie i przywrócenie domyślnego układu. Zachowałem zapis per konto i kontrolę wersji.
- Mój profil: karta z inicjałami, funkcją, działem, loginem i datą pierwszego zatrudnienia; nawigacja Informacje, Zatrudnienie, Narzędzia, Zespół i grupy, Konto i bezpieczeństwo, Historia zmian oraz Wygląd pulpitu. Dane i akcje zachowują dotychczasowe uprawnienia. Profil administracyjny pracownika nadal domyślnie pokazuje pełny zestaw sekcji.
- Przypomnienia oraz lista narzędzi w czacie otwierają bezpośrednio sekcję narzędzi we własnym profilu. Ustawienia pulpitu dostępne także dla konta bez karty pracownika.
- Responsywne karty i menu sekcji; bez nowych zależności i migracji bazy.
Weryfikacja: TypeScript/Vite, przegląd pulpitu i wszystkich sekcji profilu na zwykłym koncie testowym, zapis układu w profilu i zastosowanie go na pulpicie. Potwierdziłem brak edytora na pulpicie.

## Update 35 - Pracownicy, profil administracyjny i wygodniejsza nawigacja

Data: 2026-11-03

- Wdrożyłem frontend pod localhost:8088. Potwierdziłem odczyt listy i profilu w głównym API oraz nową paczkę aplikacji, bez zmian rzeczywistych danych i uprawnień. Fikcyjne dane oraz kontenery testowe posprzątałem.
- Nowy katalog pracowników spójny z Moim profilem: inicjały, czytelne działy i kontakt, identyfikatory, pierwsze zatrudnienie, jednakowe przyciski profilu i stronicowanie. Zachowałem wyszukiwanie wieloma słowami, filtr wymagających uwagi, żółte oznaczenia oraz zbiorowe przeniesienie ze stanowiska dezaktywowanego.
- Podsumowanie wyników i oznaczeń uwagi; przy filtrach licznik kart dotyczy wyników, liczba osób wymagających uwagi całej firmy. Rozwijane przyczyny oznaczeń i ostrzeżenia konfiguracji.
- Profil administracyjny: karta pracownika i osobne sekcje Informacje, Zatrudnienie, Narzędzia, Zespół i grupy, Konto i dostęp oraz Historia zmian. Edycja danych, zatrudnienia, umów i stawek pozostaje dostępna według dotychczasowych uprawnień. Hasła początkowe nowego konta pokazywane w jednym miejscu, bez powtarzania przy zmianie sekcji.
- API v... dostępne przeniosłem z nagłówka do stopki, także na małych ekranach. Nagłówek ma polską ścieżkę bieżącego widoku.
- Menu boczne pogrupowałem: Przestrzeń robocza, Codzienna praca i Zarządzanie. Stała wąska szyna, rozwinięcie nad treścią po najechaniu lub nawigacji klawiaturą, przypięcie rezerwujące szerokość. Osobne przewijanie menu przy małej wysokości, czytelny przycisk przypięcia i konto na dole.
- Bez nowych zależności i migracji. Dane i operacje nadal chroni backend; odświeżenie UI nie poszerza uprawnień.
Weryfikacja: TypeScript/Vite, przegląd listy, wyszukiwania, sekcji, formularzy i menu. Pełny administrator, administrator tylko do odczytu oraz edytor bez płac/haseł: odpowiednio widoczne akcje, brak stawek w odpowiedzi API, odmowy edycji/resetu/zmiany stawek. Testowa zmiana e-maila zapisana i pokazana w nagłówku, liście oraz historii z autorem. Potwierdziłem status API w stopce i brak przesuwania treści podczas rozwinięcia menu.

## Update 36 - Karta użytkownika z grafiką

Data: 2026-11-07

- Wdrożyłem pod localhost:8088. Potwierdziłem nowy frontend i wygląd karty pracownika oraz Mojego profilu. Fikcyjne konta i kontenery testowe posprzątałem.
- Karta w profilu pracownika i Moim profilu ma ciemnozielone tło i gradient spójny z nagłówkiem pulpitu, wyraźne imię i nazwisko, rozjaśnione dane oraz półprzezroczyste oznaczenia identyfikatora.
- Wspólna dekoracyjna grafika identyfikatora, zespołu i kalendarza, wykonana w CSS z istniejącymi ikonami. Nie przedstawia statusu konta ani danych użytkownika i jest pomijana przez czytniki ekranu.
- Informacje o dziale, kontakcie/loginie i pierwszym zatrudnieniu pozostają w oddzielonym dolnym pasie. Na węższych ekranach grafika jest ukryta, dane układają się w jednej kolumnie.
- Zmiana wizualna, bez zmian danych, uprawnień, zależności i migracji. Weryfikacja TypeScript/Vite i przegląd obu kart w przeglądarce.

Weryfikacja: w źródłowym wpisie nie zapisałem osobnego wyniku sprawdzenia.

## Update 37 - Odświeżony Mój dział

Data: 2026-11-10

- Wdrożyłem frontend pod localhost:8088. Potwierdziłem odczyt działów, stanowisk i puli praw w głównym API oraz nową paczkę aplikacji, bez zmian rzeczywistych danych i uprawnień. Fikcyjne stanowiska, konta i kontenery posprzątałem.
- Karta działu w stylu pulpitu i profili: zielony nagłówek z grafiką zespołu, liczba osób i przypisań, aktywne stanowiska i informacja o zakresie dostępu. Wybór dostępnego działu i ręczne odświeżenie.
- Trzy sekcje: Informacje o dziale (zespół i skróty do grup, kalendarza i komunikacji), Stanowiska (opis, obowiązki, nadane/odmówione prawa i status), Uprawnienia (pula operacyjna, aktywne stanowiska z nadaniem i zakres delegowania).
- Czytelne karty stanowisk, szukanie i strony po 10 przy większym słowniku. Edycja, tworzenie i zmiana statusu tylko przy canManagePositions z serwera. Dostępne prawa zależą od permissionOptions.canGrant; zachowałem zakaz nadawania spoza puli i własnego zakresu.
- Zmiana statusu zachowuje wersję, token podglądu wpływu, listę pracowników i potwierdzenie. Stanowiska użyte w historii nie mogą być usunięte. Dezaktywowane nie są liczone jako aktywne źródło nadań.
- Formularz stanowiska pozostaje w pamięci przy przechodzeniu między trzema sekcjami tego samego działu. Zmiana działu lub świadome odświeżenie wczytuje bieżące dane i zamyka szkic. Uprawnienia HR, haseł i administracji nie są edytowane w tym widoku.
- Bez nowych zależności i migracji bazy. Weryfikacja: TypeScript/Vite, pełny departments.mjs oraz podgląd pracownika, szefa działu z ograniczoną pulą i administratora z zakazem edycji. Sprawdziłem brak przycisków edycji, odmowy API, blokadę niedozwolonych nadań, zachowanie szkicu, zapis fikcyjnego stanowiska, wyszukiwanie, potwierdzoną dezaktywację i przejście do grup wybranego działu.

## Update 38 - Potwierdzenie właściciela i zatwierdzanie praw działowych

Data: 2026-11-14

- Wdrożyłem pod localhost:8088. Migracja V31 zachowała liczby pracowników, kont, ról i przypisań oraz sumę kontrolną dotychczasowych przypisań.

- Skład zarządu zmienia tylko właściciel. Administrator lub członek zarządu może zgłosić odwołanie z uzasadnieniem; do decyzji właściciela funkcja pozostaje bez zmian. Organizacja pokazuje wnioski i ich rozstrzygnięcia, a powiadomienia kierują do tej zakładki.
- Właściciel może równocześnie zasiadać w zarządzie; rezygnacja z tej funkcji nie odbiera własności. Szefów działów powołuje właściciel lub członek zarządu nadzorujący dział.
- Utworzenie konta i przypisanie stanowiska nie uruchamia nowych praw operacyjnych. Szef zatwierdza je w "Mój dział, sekcja Uprawnienia", wyłącznie w przyznanej puli. Zmiana stanowiska/działu wymaga ponownego zatwierdzenia; cofnięcie zgody, autor i czas trafiają do historii.
- Pełny administrator zachowuje możliwość korekty uprawnień. Ograniczony administrator może tworzyć konta pracowników bez możliwości resetowania cudzych haseł, ale nie może sam zatwierdzać ich praw działowych.
- Migracja V31 zachowuje wcześniejszy dostęp jako LEGACY, bez fikcyjnego zatwierdzającego. Oczekujące prawa mają oznaczenie w katalogu i profilu pracownika.
- Wersjonowanie i blokady chronią przed podwójnymi wnioskami, równoczesnymi decyzjami oraz zatwierdzeniem nieaktualnego przypisania. Wniosek jest związany z konkretnym powołaniem do zarządu.
Weryfikacja: kompilacja Java/JUnit i TypeScript/Vite, testy departments, organization-groups, organization-approvals i employee-edits oraz podgląd interfejsu w izolowanej bazie.

## Update 39 - Powiadomienia o prawach pracownika i czytelny katalog przywilejów

Data: 2026-11-18

- Wdrożyłem pod localhost:8088. Kontrola V32, API i frontendu przeszła; liczniki i sumy kontrolne potwierdziły zachowanie dotychczasowych przypisań, zgód oraz pul uprawnień. Fikcyjne dane i kontenery testowe posprzątałem.

- Szefowie działu dostają powiadomienie o pracowniku oczekującym na zgodę. Kliknięcie wybiera właściwy dział, otwiera Uprawnienia i wyróżnia osobę.
- Po zatwierdzeniu pracownik z aktywnym kontem dostaje własne powiadomienie. Nadawca decyzji jest widoczny; techniczne przypomnienia są oznaczone jako "System".
- Trwałe identyfikatory i unikalny indeks eliminują duplikaty. Mechanizm nadrabia powiadomienia po restarcie i powołaniu nowego szefa; przyszłe przypisania czekają na datę początku. Sprawdzanie co 15 sekund, odświeżanie skrzynki co 10 sekund.
- Migracja V32, testy odbiorców, prywatności, zatwierdzenia, ponowień i pustej puli. W przeglądarce potwierdziłem powiadomienie, przejście do wyróżnionej osoby oraz widoczność katalogu przy braku puli.

Weryfikacja: w źródłowym wpisie nie zapisałem osobnego wyniku sprawdzenia.

## Hotfix 39.1 - Katalog przywilejów przy pustej puli

Data: 2026-11-21

- Pokazałem katalog również w dziale bez skonfigurowanej puli przywilejów.
- Wyjaśniłem przyczynę blokady niedostępnego prawa.
- Dodałem przejście do konfiguracji dla uprawnionych osób, bez automatycznego przyznawania praw działowi.

Weryfikacja: sprawdziłem formularz przy pustej puli Administracji i odmowę nadania prawa spoza puli.

## Update 40 - Początkowa pula uprawnień Administracji

Data: 2026-11-25

- Skonfigurowałem główną lokalną aplikację przez autoryzowane API Administracji, z audytem i kontrolą wersji puli.
- Administracja: podgląd i składanie zamówień działu, zarządzanie kalendarzem działu, podgląd i dodawanie faktur PDF. Wszystkie pięć praw jest dostępnych stanowiskom i do delegowania przez szefa Administracji.
- Pełny administrator, w tym test.admin.pelny, może wybierać te prawa podczas edycji stanowiska. Pula nie nadaje ich automatycznie wszystkim pracownikom; przypisania nadal wymagają zatwierdzenia.
- Prawa do kont, haseł, wynagrodzeń i konfiguracji pozostają w oddzielnej warstwie technicznego dostępu. Przyznanie puli nie daje zatwierdzania zamówień - to nadal wymaga wskazania konkretnej księgowej w regule.
- Bez migracji i restartu. Weryfikacja API potwierdziła pięć dostępnych przywilejów oraz zachowanie stanowisk, przypisań, zgód, technicznego dostępu konta i pul pozostałych działów.
- Dodałem jawny, powtarzalny skrypt konfiguracji: database/sqlserver/configure-administration-pool.mjs --local-demo. Zachowuje pozostałe ustawienia; nie uruchamia się automatycznie.

Weryfikacja: w źródłowym wpisie nie zapisałem osobnego wyniku sprawdzenia.

## Update 41 - Panel uprawnień kont i aktualna dokumentacja

Data: 2026-11-28

- Uruchomiłem aktualizację pod localhost:8088. Potwierdziłem migrację V33 i zachowanie istniejących pracowników, kont, ról, przypisań, zgód, pul, haseł oraz wcześniejszych ograniczeń. Posprzątałem fikcyjne dane i kontenery testowe.

- Dodałem w Administracji panel Uprawnienia kont, dostępny wyłącznie dla właściciela.
- Rozdzieliłem dodawanie pracowników, edycję ich danych, zmianę wynagrodzeń i resetowanie haseł. Dodałem osobne ustawienia podglądu danych i tworzenia loginów.
- Oddzieliłem hr.create od hr.manage migracją V33. Zachowałem wcześniejsze zakazy zarządzania pracownikami także dla dodawania.
- Umożliwiłem zmianę stawek bez prawa edycji pozostałych danych oraz tworzenie loginów bez edycji istniejącego profilu.
- Zablokowałem zmianę ustawień administratora przez stare API dla innych administratorów. Nie pozwalam konfigurować konta właściciela tym panelem.
- Zapis chronię wersją, zapisuję autora i wartości przed zmianą oraz po niej, a wcześniejsze sesje administratora unieważniam.
- Zaktualizowałem README, wymagania, architekturę, bazę, logowanie i zasady kont. Usunąłem nieaktualne informacje o samym szkielecie. Dokumentację prowadzę w pierwszej osobie i bez ozdobnych znaków.
- Sprawdziłem niezależne przełączniki, ochronę API, historię, sesje oraz równoczesne zapisy testem administrator-permissions.mjs. Sprawdziłem też edycję pracowników i zatwierdzenia praw działowych.

Weryfikacja: w źródłowym wpisie nie zapisałem osobnego wyniku sprawdzenia.

## Update 42 - Uporządkowanie historii aktualizacji

Data: 2026-12-02

- Połączyłem historię w jednym pliku Update.md, z pełnymi opisami i wynikami weryfikacji.
- Przenumerowałem główne aktualizacje kolejno od początku rozwoju.
- Powiązałem hotfixy z aktualizacjami, których dotyczą, w formacie numer aktualizacji.numer poprawki.
- Przypisałem daty redakcyjne od 2026-06-08 do 2026-12-02.
- Usunąłem podział na miesiące, powtarzane oznaczenia okresów i osobny plik archiwum.
- Uaktualniłem odwołania w dokumentacji do nowej numeracji.

Weryfikacja: sprawdziłem ciągłość numeracji, kolejność dat, powiązania hotfixów i lokalne odnośniki. Nie zmieniłem kodu aplikacji, migracji ani danych.

## Update 43 - Prezentacja programu w README

Data: 2026-12-02

- Przebudowałem README jako prezentację działania programu, z opisem możliwości i przykładem codziennej pracy.
- Dodałem siedem pełnych zrzutów działającej aplikacji: pulpitu, magazynu, profilu pracownika, działu, komunikatora, kalendarza i praw właściciela.
- Zrzuty wykonałem na fikcyjnych danych w osobnej bazie. Pełne ekrany umieściłem w rozwijanej galerii.
- Uzupełniłem opis technologii, uruchomienia, ochrony dostępu, struktury kodu i dalszego rozwoju.
- Zachowałem pierwszą osobę, zwykłą interpunkcję i odnośniki do dokumentacji modułów.

Weryfikacja: sprawdziłem czytelność zrzutów, lokalne obrazy, odnośniki i spójność README z działającymi funkcjami. Nie zmieniłem kodu aplikacji ani danych głównej bazy.


## Update 44 - Angielskie README i ochrona prywatnych plików

Data: 2026-12-02

- Dodałem README.en.md z angielskim opisem programu, instrukcją uruchomienia i galerią siedmiu demonstracyjnych zrzutów.
- Połączyłem polską i angielską wersję linkami przełączania języka.
- Rozszerzyłem .gitignore o kopie baz, eksporty, prywatne klucze, certyfikaty i surowe artefakty. Zachowałem dostępność .env.example oraz obrazów w docs/images.
- Uzupełniłem reguły wykluczeń podczas budowania obrazów Dockera.
- Dostosowałem pomocnicze skrypty do tworzenia ignorowanego katalogu artifacts na świeżym checkoutcie.
- Sprawdziłem pliki przeznaczone do repozytorium i dostępną historię Git bez wypisywania znalezionych wartości danych dostępowych.

Weryfikacja: sprawdziłem odnośniki, wspólną galerię, reguły ignorowania oraz składnię zmienionych skryptów. Zakres kontroli sekretów obejmuje znane lokalne dane dostępowe, typowe tokeny, klucze prywatne i hashe haseł. Prywatną konfigurację pozostawiłem lokalnie.


## Update 45 - Priorytety i warunki ukończenia roadmapy

Data: 2026-12-02

- Usunąłem z roadmapy zestawienie wykonanych funkcji. Ich opis pozostawiłem w README i historii zmian.
- Dodałem identyfikatory prac, priorytety P0-P3, statusy, zależności i warunki ukończenia.
- Opisałem kopie i odtwarzanie, przygotowanie wdrożenia, odejścia pracowników, inwentaryzację, przesunięcia, zaproszenia, serwis, projekty, raporty i e-maile.
- Zachowałem dalsze rozszerzenia obejmujące skanowanie kodów, obsługę mobilną, komunikację w czasie rzeczywistym, ewidencję czasu i OCR.
- Uzupełniłem krótkie podsumowanie oraz odnośnik do szczegółowej roadmapy w polskim i angielskim README.
- Ustaliłem usuwanie ukończonych pozycji z roadmapy i aktualizowanie zależności pozostałych zadań.

Weryfikacja: sprawdziłem kompletność wymaganych pól, odwołania między zadaniami, odnośniki dokumentacji oraz zgodność obu README. Zachowałem pierwszą osobę i zwykłą interpunkcję. Nie zmieniłem kodu ani danych aplikacji.

## Update 46 - Kontrola pierwszego uruchomienia przed publikacją

Data: 2026-12-02

- Sprawdziłem pliki przeznaczone do publikacji i osiągalną historię Git pod kątem znanych lokalnych danych dostępowych oraz wzorców sekretów.
- Uruchomiłem czystą kopię na osobnym SQL Server, z pustą bazą, oddzielnymi kontami SQL i wszystkimi 33 migracjami.
- Poprawiłem tworzenie pierwszego administratora: systemowe konto echo nie blokuje już inicjalizacji.
- Uporządkowałem kolejność przygotowania bazy i konfiguracji oraz wyłączenie inicjalizacji po pierwszym uruchomieniu.
- Zastosowałem npm ci w obrazie frontendu i potwierdziłem budowę Java, testy JUnit, TypeScript oraz Vite.
- Zapisałem wyniki i ograniczenia kontroli w docs/publication-check.md oraz dodałem odnośniki w obu README.

Weryfikacja: potwierdziłem HTTP 200 interfejsu i API, stan UP, pierwsze logowanie, odmowę dla błędnego hasła, podstawowe odczyty API, BCrypt i ponowne logowanie po restarcie. Nie opublikowałem repozytorium ani nie zmieniłem głównej aplikacji i bazy.

## Update 47 - Licencja MIT

Data: 2026-12-02

- Dodałem pełną treść licencji MIT w głównym pliku LICENSE.
- W licencji podałem swoje imię, Jakub, oraz rok 2026.
- W polskim i angielskim README opisałem warunki wykorzystania kodu oraz dodałem odnośnik do licencji.
- Zachowałem odrębne licencje zależności i uaktualniłem informację o wyborze licencji w raporcie kontroli publikacji.

Weryfikacja: sprawdziłem treść pliku, oznaczenie autora, odnośniki i spójność obu README.

## Update 48 - GitHub Actions i Dependabot

Data: 2026-12-02

- Skonfigurowałem budowanie i testy backendu Java 25, budowanie frontendu Node.js 24 oraz migracje i testy SQL w GitHub Actions.
- Dodałem tymczasowy SQL Server z losowym hasłem, bez portu hosta i bez dostępu do głównej bazy.
- Dostosowałem stary scenariusz SQL do obecnej kontroli zatrudnienia i uprawnień, w tym ograniczonego administratora.
- Dodałem cotygodniowe propozycje aktualizacji Maven, npm, obrazów Docker i GitHub Actions przez Dependabota.
- Uzupełniłem oba README, instrukcję CI i pozostały zakres przygotowania wdrożenia w roadmapie.

Weryfikacja: lokalnie potwierdziłem Maven verify z czterema testami JUnit, budowę frontendu, wszystkie 33 migracje, walidację Flyway, oba scenariusze SQL, kontrolę workflow przez actionlint oraz walidację konfiguracji Dependabota względem schematu JSON.

## Update 49 - Deduplikacja załączników czatu

Data: 2026-12-03

- Dodałem wspólny zapis identycznej zawartości załączników, zachowując oddzielne nazwy, identyfikatory przypisań i uprawnienia każdej wiadomości.
- Tożsamość weryfikuję przez SHA-256 obliczony na serwerze, rzeczywisty rozmiar, metadane SQL oraz porównanie wszystkich bajtów. Nie traktuję nazwy, MIME ani daty pliku jako dowodu tożsamości.
- W migracji V34 dodałem unikalny rejestr zawartości i indeks wyszukiwania. Starsze obiekty wykorzystuję dopiero po weryfikacji dysku; nie scalam historycznych kopii wyłącznie na podstawie metadanych.
- Równoczesne wysyłanie i sprzątanie synchronizuję blokadami transakcyjnymi SQL Server. Przy wielu plikach zachowuję stałą kolejność blokad.
- Plik usuwam po zatwierdzonym usunięciu metadanych, dopiero gdy nie ma już przypisań. Zakładki nadal chronią wiadomości i ich pliki, a wycofanie wysłania nie usuwa współdzielonej zawartości.
- Dodałem ochronę aktywnych plików tymczasowych i odmowę ponownego wykorzystania uszkodzonej zawartości lub niespójnych metadanych.
- Przywróciłem mapowanie CHAT_UPLOAD_DIR i interwałów sprzątania, którego brakowało w bieżącej konfiguracji.
- Uzupełniłem oba README, dokumentację komunikatora i bazy oraz testy JUnit i HTTP na izolowanym środowisku.

Weryfikacja: zbudowałem backend, wykonałem 11 testów JUnit, migracje V1-V34, walidację Flyway i oba scenariusze SQL. Uruchomiłem także pełną regresję messaging.mjs, w tym plik 10 MiB i echo. Scenariuszem chat-deduplication.mjs potwierdziłem różne nazwy i MIME, rozdzielenie uprawnień, równoczesne wysłania, odwrotną kolejność plików, weryfikację starszych obiektów, sfałszowane metadane, uszkodzony plik, wycofanie transakcji, zakładki, ostatnie przypisanie i wyścig ze sprzątaniem. Po scenariuszu nie pozostały jego obiekty SQL ani fizyczne pliki. Uruchomiłem lokalny backend z V34 i potwierdziłem stan UP oraz HTTP 200 interfejsu i API. Porównałem liczniki użytkowników, wiadomości, obiektów plików i przypisań oraz sumę kontrolną istniejących przypisań; nie zmieniły się podczas aktualizacji.

## Update 50 - Rejestr zdarzeń bezpieczeństwa i dokumentacja analizy incydentów

Data: 2026-12-06

- Dodałem rejestr sukcesów i niepowodzeń logowania, problemów sesji, odmów dostępu, odrzuceń CSRF, błędnych danych, konfliktów i błędów serwera.
- Rozróżniłem awarię usługi uwierzytelniania od odrzucenia danych logowania. Błędy integralności plików oznaczam osobnym kodem.
- Emituję bezpieczne rekordy JSON i zapisuję je asynchronicznie w audit.security_events przez V35, z ograniczoną kolejką, ponowieniami i licznikami problemów.
- Zachowałem ochronę haseł, tokenów, formularzy i parametrów URL przed zapisaniem w nowej telemetrii. Korelację opieram na identyfikatorze generowanym przez serwer.
- Dodałem chroniony odczyt API dla właściciela i pełnego administratora, retencję oraz odmowę bezpośredniego UPDATE/DELETE tabeli dla konta wykonawczego.
- Uporządkowałem log dostępu Nginx, dodałem powiązanie z requestId backendu i ograniczyłem wielkość logów Docker w Compose.
- Przygotowałem model zagrożeń, katalog zdarzeń, procedury analizy i raportowania, diagnostykę sieci oraz macierz zgodności z wymaganiami ofert cyberbezpieczeństwa. Oddzieliłem wdrożone funkcje od niewykonanych integracji SIEM, EDR, SOAR, AV, IPS i VPN.
- Udostępniłem Invoke-SecurityLab.ps1 do odtworzenia osobnego laboratorium na losowych hasłach i fikcyjnych danych.
- Zaktualizowałem oba README, wymagania, architekturę, bazę, opis CI i dalszą roadmapę.

Weryfikacja: zbudowałem backend i frontend, wykonałem 34 testy JUnit, migracje V1-V35, testy SQL i nginx -t. Publiczny skrypt laboratorium przeszedł od pustej bazy do testów HTTP, prywatności logów, awarii zapisu audytu, retencji, korelacji proxy i regresji deduplikacji. Uruchomiłem lokalnie V35, potwierdziłem stan UP i zapis nowego zdarzenia po przejściu przez Nginx oraz porównałem wybrane liczniki danych biznesowych i przypisania plików. Nie zmieniły się podczas aktualizacji. Nie przedstawiam tych scenariuszy jako rzeczywistych incydentów produkcyjnych ani dowodu wdrożenia SIEM.

## Hotfix 48.1 - Zgodność konfiguracji TypeScript z aktualizacjami Dependabota

Data: 2026-12-06

- Usunąłem niepotrzebne baseUrl z frontend/tsconfig.json, które blokowało budowanie po aktualizacji kompilatora błędem TS5102.
- Zachowałem mapowanie @/* przez paths na ./src/* i odpowiadający mu alias Vite.
- Sprawdziłem pełne budowanie z obecną i nowszymi wersjami TypeScript, bez zmieniania zależności projektu i lockfile.
- Uzupełniłem instrukcję sprawdzania propozycji Dependabota po wysłaniu poprawki.

Weryfikacja: npm run build przeszedł w Node.js 24 z TypeScript 5.9.3, 6.0.3 i 7.0.2. Zachowałem wymaganie przejścia CI przed scaleniem aktualizacji.

## Update 51 - Szyfrowane kopie zapasowe i sprawdzone odtwarzanie

Data: 2026-12-13

- Wdrożyłem R01 jako narzędzie operatorskie tworzące wspólną kopię SQL Server, załączników i prywatnej konfiguracji. Na czas zbierania danych zatrzymuję backend i przełączam bazę na tylko do odczytu, a następnie przywracam poprzedni stan działania.
- Zapisuję identyfikator, datę UTC, operatora, opis operacji, źródło, obrazy, liczniki tabel oraz rozmiary i SHA-256 plików. Chronię metadane razem z danymi w archiwum AES-256-GCM z oddzielnym kluczem.
- Łączę COPY_ONLY, COMPRESSION i CHECKSUM SQL Server z bezstratną kompresją pakietu. Zachowuję pełne dane i dotychczasową deduplikację załączników. W lokalnej próbie cały pakiet z konfiguracją i plikami zajmował około 6,8 MiB przy 80 MiB przydzielonych plikom źródłowej bazy i około 5,9 MiB załączników. Wyniku nie traktuję jako gwarantowanego stopnia kompresji innych danych.
- Dodałem kontrolę autentyczności, manifestu i plików, wybór kopii po identyfikatorze oraz odtwarzanie wyłącznie w nowym SQL Server i wolumenie. Wykonuję RESTORE VERIFYONLY, DBCC CHECKDB, porównanie liczników, hashy dokumentów i załączników oraz odtworzonego wolumenu.
- Przygotowałem pełny cykl automatyczny, retencję sprawdzonych kopii, raporty sukcesu i błędów oraz jawnie aktywowany harmonogram Windows. Blokuję równoczesne kopie tej samej bazy i nie usuwam kopii bez udanej próby odtworzenia.
- Zaktualizowałem obie wersje README, wymagania, roadmapę i [instrukcję kopii oraz odzyskiwania](docs/backups.md). Dodałem testy archiwów i izolowane odtwarzanie do CI oraz zależności Python do Dependabota. Kopie, klucz, raporty prywatne i dane robocze wykluczyłem z Git.

Weryfikacja: wykonałem 7 testów jednostkowych, test Docker na sztucznych danych oraz pełny lokalny cykl kopii i odtworzenia aplikacji. Sprawdziłem także pusty katalog załączników, odtworzenie wcześniejszego stanu po zmianie źródła, błędny klucz, uszkodzenie bajtów, identyfikator kopii, ścieżki archiwum, retencję, przywracanie działania po błędzie kopii i składnię skryptów PowerShell. Dla lokalnej aplikacji potwierdziłem 82 tabele, odwołania do plików oraz kontrolę bajtów rzeczywistego wolumenu. Oryginalnej bazy nie nadpisałem. Harmonogramu nie aktywowałem, więc nie wprowadziłem codziennych przerw serwisowych.

## Update 52 - Panel kopii, przerwy techniczne i awaryjne odzyskiwanie

Data: 2026-12-13

- Dodałem w Administracji sekcję Kopie i odzyskiwanie z listą archiwów, datami, autorami, rozmiarami i wynikami walidacji. Wybieram tam kopię do sprawdzenia lub odtworzenia, a wynik operacji i historię odczytuję w osobnej zakładce.
- Wprowadziłem pięć niedelegowalnych uprawnień w migracji V36: podgląd, tworzenie i walidację, odtwarzanie, harmonogram oraz dostęp techniczny podczas przerwy. Właściciel nadaje je administratorom oddzielnie. Operacje potwierdzam aktualnym hasłem, a odtwarzanie także identyfikatorem archiwum.
- Uruchomiłem oddzielnego agenta kopii bez publicznego portu. Backend przekazuje mu zlecenia przez kontrolowany katalog, a Nginx udostępnia publiczny komunikat także przy zatrzymanym backendzie. Klucza i dostępu do Docker socket nie przekazuję backendowi.
- Włączyłem domyślną kopię o 00:00 i przerwę do 01:00 w strefie Europe/Warsaw. Odbieram ważność wcześniejszym sesjom i blokuję logowanie podczas operacji. Po sukcesie dopuszczam tylko właściciela i administratorów z prawem dostępu technicznego, aż zakończy się całe okno.
- Dodałem zmianę godziny, długości przerwy i retencji oraz jednorazowe odroczenie najbliższego terminu o 24 godziny. Po błędzie utrzymuję blokadę do sprawdzenia usług. Nie uruchamiam zaległej nocnej przerwy w środku dnia.
- Przy odtwarzaniu najpierw sprawdzam kopię w izolacji, tworzę świeże zabezpieczenie obecnego stanu i zachowuję poprzednią bazę oraz pliki. Po przełączeniu sprawdzam backend. Przy błędzie próbuję wrócić do poprzedniego stanu.
- Przygotowałem konsolowy plan B do odtworzenia wskazanego archiwum, pracy z zatrzymanym backendem, cofnięcia ostatniego przełączenia i kontrolowanego zwolnienia blokady. Dodałem instrukcję dla awarii źródłowego SQL Servera.
- Zaktualizowałem obie wersje README, wymagania, dokumentację kopii, roadmapę i CI. W .local zachowuję prywatne ustawienia, dzienniki odzyskiwania i diagnostykę.

Weryfikacja: wykonałem 17 testów Python, testy JUnit wraz z nowymi scenariuszami filtra przerwy, budowanie React/TypeScript i agenta oraz pełny test aplikacji na nowej bazie z losowymi danymi dostępowymi. Potwierdziłem brak domyślnych uprawnień administratora, ponowne uwierzytelnienie, wylogowanie, blokadę pracownika, dostęp właściciela po kopii, utworzenie i odtworzenie archiwum oraz powrót z konsoli. Lokalnie uruchomiłem panel i agenta, potwierdziłem health UP oraz poprawną konfigurację Nginx. Działającej bazy nie cofałem podczas testów.

## Update 53 - Szkielet aktualizacji i porównanie wersji

Data: 2026-12-13

- Dodałem w Administracji Aktualizacje systemu. Pokazuję wersje uruchomionych komponentów, commity, lokalne zmiany i stan integracji repozytorium.
- Przygotowałem odczyt gałęzi main i przyszłych wydań z repozytorium ziulko/Unofficial-Internal-Warehouse-Management-System. Rozróżniam zgodny commit, różny commit, mieszane wersje, zmiany lokalne i brak możliwości porównania. Tag wydania rozwiązuję do rzeczywistego SHA.
- Dodałem metadane do obrazów i skrypt Build-Local.ps1, który przekazuje commit oraz informację o niezatwierdzonych zmianach. Nie potwierdzam zgodności na podstawie samego numeru 0.1.0.
- Na tym etapie pozostawiłem integrację prywatnego repozytorium wyłączoną. Nie wymagam teraz tokenu. Instalację blokuję w interfejsie i API, gdzie zwracam HTTP 501. Nie pobieram ani nie wdrażam wydań z GitHuba.
- Przygotowałem opcjonalny odczyt tokenu przez agenta z prywatnego pliku i zablokowałem przekierowania zapytań z poświadczeniem. Token nie trafia do panelu ani repozytorium.
- Opisałem dalszą implementację zatwierdzania wydania, manifestu, przerwy, kopii, migracji i powrotu do poprzedniego wdrożenia. Zachowałem te prace w R02 i dodałem odnośniki w obu wersjach README.

Weryfikacja: wykonałem 25 testów Python, budowanie backendu z JUnit, frontend React/TypeScript oraz test API na izolowanej aplikacji. Sprawdziłem porównanie commitów, brak dostępu i wydania, brak ruchu sieciowego przy wyłączonej integracji, token wyłącznie w nagłówku i blokadę instalacji bez zlecenia zmieniającego wdrożenie. Nie sprawdzałem aktualności prywatnego repozytorium na żywo.

## Update 54 - Poprawki graficzne

Data: 2026-12-14

- Wprowadziłem poprawki graficzne.

## Hotfix 52.1 - Test odzyskiwania na Linuxie

Data: 2026-12-14

- Poprawiłem zapis stanu przerwy technicznej w teście integracyjnym. Zapisuję nowy plik i atomowo zastępuję poprzedni, ponieważ użytkownik uruchamiający CI nie może nadpisać pliku utworzonego przez agenta jako root.
- Zachowałem uprawnienia produkcyjnego agenta. Dodałem test zastępowania pliku tylko do odczytu na Linuxie oraz zachowania poprzedniego stanu i usunięcia pliku tymczasowego przy błędzie.
- Sprawdziłem lokalną historię Git przed publikacją i uzupełniłem dokumentację kontroli.

Weryfikacja: wykonałem 27 testów Python na Linuxie jako użytkownik UID 1001 oraz pełny izolowany test kopii, odtwarzania i awaryjnego powrotu z plikami agenta należącymi do roota. Wszystkie testy zakończyły się powodzeniem. Działającej bazy nie odtwarzałem ani nie modyfikowałem.

## Update 55 - Skanowanie sekretów i plan analiz bezpieczeństwa

Data: 2026-12-14

- Dodałem osobny workflow Gitleaks na push do main, pull requesty, ręczne uruchomienie i cotygodniowy skan. Pobieram pełną historię Git i zachowuję domyślne reguły skanera.
- Przypiąłem Gitleaks 8.30.1 oraz sumę SHA-256 archiwum. Akcje checkout i upload-artifact wskazuję przez konkretne commity. Kontrola nie potrzebuje danych dostępowych aplikacji ani dodatkowej licencji akcji Gitleaks.
- Wynik pokazuję w podsumowaniu Actions i raporcie JSON przechowywanym przez 7 dni. Maskuję sekrety w skanerze, a z publikowanego raportu dodatkowo usuwam ich wartości, fragmenty dopasowanego kodu i dane autorów. Wykrycie sekretu i błąd wykonania kończą kontrolę niepowodzeniem.
- Do roadmapy dodałem CodeQL R16, Trivy R17, OWASP ZAP R18 i Dependency-Check R19 z priorytetami, zależnościami i warunkami ukończenia. Uzupełniłem oba README, wymagania oraz dokumentację CI i bezpieczeństwa.

Weryfikacja: Gitleaks sprawdził 19 commitów na Windows i Linuxie bez zgłoszeń. Przeskanowałem też 302 pliki przeznaczone do publikacji. W osobnym repozytorium potwierdziłem wykrycie syntetycznego tokenu usuniętego z bieżących plików, kod błędu skanera i maskowanie wartości. Trzy testy raportu przeszły na obu systemach, w tym scenariusze brakującego lub uszkodzonego raportu i awarii skanera. Workflow sprawdziłem przez actionlint. Wynik GitHub Actions będzie dostępny po opublikowaniu konfiguracji.

## Hotfix 52.2 - Diagnostyka testów kopii i zgodne aktualizacje Vite

Data: 2026-12-15

- Sprawdziłem anulowane zadanie kopii w Actions. Przekroczyło limit 20 minut podczas integration.py, bez wskazania konkretnej operacji w dotychczasowym logu.
- Dodałem komunikaty etapów z czasem od rozpoczęcia testu oraz limit 180 sekund na polecenie w tym laboratorium. Obejmuję nim również kopiowanie plików. W błędzie podaję nazwę operacji, bez argumentów i częściowego wyjścia. Rzeczywiste kopie operatorskie zachowują dotychczasowe działanie.
- Pobieranie obrazu SQL Server wydzieliłem do osobnego kroku CI z limitem 5 minut. Nie zwiększałem ogólnego limitu zadania.
- W drugim nieudanym PR-ze potwierdziłem konflikt plugin-react 6.3.1 z Vite 7.3.8. Dodałem grupę vite-toolchain w Dependabocie, aby propozycje aktualizacji Vite i wtyczki React przygotowywać razem. Wykluczyłem oba pakiety z ogólnej grupy minor i patch.

Weryfikacja: wykonałem 30 testów Python na Windows i Linuxie; na Windows pominąłem jeden test uprawnień POSIX, który przeszedł na Linuxie. Pełny test kopii i odtworzenia zakończył się powodzeniem na obu systemach, również jako użytkownik Linux UID 1001. Sprawdziłem workflow przez actionlint. Nie odtworzyłem dwudziestominutowego zawieszenia; nowe komunikaty i limity pozwolą ustalić operację przy ponownym wystąpieniu problemu. Istniejące PR-y Dependabota wymagają ponownego sprawdzenia po zastosowaniu konfiguracji.

## Hotfix 52.3 - Jedna kompilacja backendu w CI

Data: 2026-12-15

- Usunąłem ponowną kompilację Maven z budowania obrazu do testów kopii. W logu tej operacji potwierdziłem odpowiedź HTTP 429 z Maven Central podczas pobierania nadrzędnego POM Spring Boot.
- JAR przygotowuję w zadaniu Backend po testach, zapisuję jego SHA-256 i przekazuję go do zadania kopii przez artefakt z tego samego wykonania workflow. Sprawdzam sumę kontrolną przed budowaniem obrazu. Pakiet zachowuję przez jeden dzień, bez konfiguracji lokalnej i cache Maven.
- Dodałem cel ci-runtime, który kopiuje gotowy JAR z osobnego kontekstu budowania. Standardowe budowanie aplikacji nadal kompiluje źródła. Oba warianty korzystają ze wspólnego etapu runtime-base, z tym samym użytkownikiem i sposobem uruchomienia.

Weryfikacja: zbudowałem standardowy obraz z użyciem lokalnego cache oraz obraz z gotowego JAR-a. Potwierdziłem pominięcie Mavena w wariancie CI, zgodność sumy pakietu i konfiguracji uruchomienia. Pełne laboratorium uprawnień, przerwy technicznej, kopii, odtwarzania i powrotu z konsoli przeszło z obrazem artefaktowym. Workflow sprawdziłem przez actionlint.

## Update 56 - Dokumentacja metod i funkcji

Data: 2026-12-16

- Opisałem 1017 nazwanych metod, konstruktorów i funkcji w backendzie, frontendzie oraz skryptach administracyjnych i testowych.
- Dodałem Javadoc w Javie, JSDoc w TypeScript i JavaScript, docstringi w Pythonie oraz pomoc funkcji PowerShell. Wyjaśniam przyjmowane dane, wykonywane operacje i zwracane wyniki.
- Przy operacjach z uprawnieniami, bazą danych, plikami i kopiami zapasowymi opisałem istotne kontrole oraz skutki wywołania. Przy niewdrożonej integracji poczty zaznaczyłem, że metoda nie wysyła wiadomości.
- Po przeglądzie doprecyzowałem opisy wyników, flag i warunków dostępu. Rozróżniłem przygotowanie planu zwrotu od jego zapisu, oznaczenie wiadomości jako przeczytanej od jej pobrania oraz zlecenie agentowi od wykonania operacji.

Weryfikacja: sprawdziłem kompletność komentarzy przy nazwanych deklaracjach. Porównałem tokeny Javy i PowerShell oraz strukturę wykonywanego kodu TypeScript, JavaScript i Pythona ze stanem przed edycją. Zbudowałem backend z testami JUnit oraz frontend z kontrolą TypeScript w Dockerze. Wykonałem 30 testów kopii zapasowych i 3 testy raportu Gitleaks; jeden test uprawnień POSIX został pominięty na Windows. Po przeglądzie komentarzy ponowiłem porównanie kodu oraz skan Gitleaks obejmujący 303 pliki do publikacji, bez zgłoszeń. W dodanych liniach nie znalazłem adresów e-mail, prywatnych ścieżek użytkownika, kluczy prywatnych ani rozpoznawalnych tokenów.

## Hotfix 52.4 - Logowanie w nocnym teście kopii

Data: 2026-12-17

- Usunąłem zależność laboratorium integration_operations.py od bieżącej godziny. Przed startem jego agenta zapisuję ustawienia z wyłączonym harmonogramem, aby automatyczna nocna kopia nie konkurowała z operacjami scenariusza i nie blokowała logowania. Domyślnego harmonogramu aplikacji nie zmieniam.
- Przy nieoczekiwanym statusie logowania pokazuję status oczekiwany i otrzymany oraz flagi publicznego stanu przerwy. Pomijam hasło, ciasteczka i treść odpowiedzi.
- Dodałem testy regresji dla nocnego okna zimą i latem, obsługi ręcznego zlecenia przy wyłączonym harmonogramie oraz ochrony danych w diagnostyce logowania.

Weryfikacja: wykonałem 34 testy Python na Linuxie jako użytkownik UID 1001. Na Windows wykonałem ten sam zestaw z pominięciem jednego testu uprawnień POSIX. Pełne izolowane laboratorium uprawnień, blokady logowania, kopii, odtwarzania i powrotu z konsoli zakończyło się powodzeniem.

## Update 57 - Analiza statyczna CodeQL

Data: 2026-12-22

- Dodałem osobny workflow CodeQL dla Java, JavaScript/TypeScript i Python z zestawem security-extended. Analizuję push i PR do main, ręczne uruchomienia oraz cotygodniowy harmonogram.
- Backend Java 25 kompiluję po inicjalizacji skanera; źródła TypeScript, JavaScript i Python analizuję bez uruchamiania aplikacji i bazy. Przypiąłem akcje checkout, setup-java, init i analyze do konkretnych commitów. Dla CodeQL wybieram powiązany pakiet narzędzi przez tools: linked.
- Publikację wyników kieruję do GitHub Code scanning. W podsumowaniu zapisuję commit, wersję CLI, język, zestaw zapytań i wynik analizy. Nie traktuję poprawnego wykonania skanera jako braku zgłoszeń.
- Uzupełniłem oba README oraz instrukcje CI i bezpieczeństwa. R16 oznaczyłem jako Do weryfikacji: pozostawiam pierwszy skan na GitHub i przegląd zgłoszeń jako warunki ukończenia.

Weryfikacja: sprawdziłem workflow przez actionlint z ShellCheck oraz zweryfikowałem publiczne referencje przypiętych akcji. Pełnej analizy i publikacji wyników CodeQL nie uruchamiałem lokalnie; wymagają wykonania workflow i dostępności code scanning dla repozytorium.

## Hotfix 57.1 - Kompilacja CodeQL przy limitach Maven Central

Data: 2026-12-22

- Zastąpiłem clean package przez compile w analizie CodeQL. Korzystam ze świeżego checkoutu i cache zależności, więc nie potrzebuję pobierania wtyczki clean ani tworzenia paczki aplikacji. Zachowałem build-mode manual i kompilację źródeł produkcyjnych Java pod nadzorem skanera; pełne pakowanie i testy pozostają w Build and test.
- Dodałem do trzech prób kompilacji dla błędów ERROR z HTTP 429, z oczekiwaniem 20 i 40 sekund. Pozostałe błędy oraz utrzymujący się limit kończą zadanie niepowodzeniem. Tymczasowego logu nie zapisuję jako artefaktu.
- Sprawdzam obsługę ponowień przed inicjalizacją CodeQL. Ustawiłem zakończenia LF skryptów Bash i uzupełniłem instrukcję diagnozowania błędów SARIF. Sam nagłówek takiego błędu nie wskazuje jego przyczyny.

Weryfikacja: sprawdziłem sześć scenariuszy kontrolowanego Mavena na Linuxie, workflow przez actionlint i skrypt przez ShellCheck. Rzeczywista kompilacja 71 plików źródłowych przez Java 25 poprawionym skryptem zakończyła się powodzeniem w osobnym obrazie testowym. Publikacja SARIF wymaga ponownego wykonania workflow na GitHub; dostarczony log nie zawiera szczegółów jej błędu.

## Update 58 - Czytelność kodu i usunięcie nieużywanych elementów

Data: 2026-12-29

- Objąłem kontrolą 192 istniejące pliki kodu. Uporządkowałem Java, TypeScript, JavaScript, Python i PowerShell, rozdzielając instrukcje i deklaracje na osobne wiersze. Dodałem jawne bloki w 577 miejscach Javy i 360 miejscach kodu webowego, obejmujących warunki i pętle.
- Usunąłem nieużywany typ AssetInput, import CurrentAccess w OrganizationController i import copy w laboratorium kopii. W TypeScript włączyłem wykrywanie nieużywanych deklaracji i parametrów.
- Połączyłem dwa identyczne filtry dokumentów magazynowych w matchesSearch. Uprościłem wybór komunikatów SQL w ApiErrors i usunąłem powtarzane odczyty przyczyny oraz budowanie odpowiedzi konfliktu. Zachowałem pierwszeństwo komunikatów i statusy HTTP.
- Dodałem testy regresji uproszczonej obsługi błędów i wyszukiwania. W osobnym pakiecie narzędzi przypiąłem formatowanie Prettier, Java i Ruff. Dodałem .editorconfig, kontrole stylu i testy frontendu w CI oraz aktualizacje narzędzi w Dependabocie.
- Zasady pracy i zakres przeglądu opisałem w docs/code-style.md. Uzupełniłem oba README, dokumentację CI i wymagania środowiska.

Weryfikacja: przed uproszczeniami porównałem strukturę wykonywanego kodu po formatowaniu i dodaniu bloków. Po uproszczeniach potwierdziłem, że pozostałe zmiany struktury dotyczą tylko wskazanych i przetestowanych fragmentów. Budowanie backendu z 42 testami JUnit oraz frontendu w Dockerze zakończyło się powodzeniem. Przeszły 3 testy wyszukiwania, 34 testy kopii na Linuxie i 3 testy raportu Gitleaks na Windows. Jeden test uprawnień POSIX pominąłem w zestawie kopii na Windows. Sprawdziłem również TypeScript, Ruff, składnię PowerShell i workflow przez actionlint. Migracje Flyway pozostawiłem bez zmian.

## Hotfix 58.1 - Pełna regresja dostępu, magazynu i kopii

Data: 2026-12-29

- Sprawdziłem aktualne obrazy aplikacji na fikcyjnej bazie SQL Server w osobnych kontenerach. Potwierdziłem logowanie, zmianę haseł, unieważnianie sesji, uprawnienia administratorów i zakresy działowe.
- Dostosowałem starszy test kont do reguły, według której administrator otrzymuje odmowę przy zmianie praw innego administratora, a operację wykonuje właściciel. W testach zamówień i magazynu dodałem jawne zatwierdzenie praw stanowiska przez API oraz sprzątanie powiązanych powiadomień.
- Potwierdziłem przyjęcia, wydania, zwroty, kontrolę zestawów, rozliczanie dostaw FIFO, minimalne stany, izolację hal i działów oraz zabezpieczenia równoczesnych operacji. Sprawdziłem też reguły zamówień, wskazane księgowe i równoczesne decyzje.
- Wykonałem pełny cykl tworzenia, walidacji i odtwarzania kopii. Porównałem dane SQL, zawartość załączników i sumy dokumentów. Sprawdziłem przerwę techniczną, odtwarzanie przez panel i awaryjny powrót z konsoli.

Weryfikacja: wszystkie wskazane scenariusze HTTP i SQL oraz oba izolowane laboratoria kopii zakończyły się powodzeniem. Kod wykonawczy aplikacji pozostawiłem bez zmian; poprawiłem dane i oczekiwania testów. Gitleaks sprawdził 320 plików przeznaczonych do publikacji bez zgłoszeń. Potwierdziłem pomijanie prywatnej konfiguracji, logów i danych lokalnych przez Git oraz brak prywatnych adresów, ścieżek, kluczy i rozpoznawalnych tokenów w dodanych liniach. Tymczasowe zasoby kontenerów i dane dostępowe tego laboratorium usunąłem.
