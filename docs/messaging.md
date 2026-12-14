# Komunikator - Update 17

W komunikatorze udostępniam rozmowy prywatne i grupowe. Dostęp do wiadomości i załączników sprawdzam na podstawie członkostwa w rozmowie.

## Rozmowy i dostęp

Komunikacja zawiera własne rozmowy prywatne i grupy, do których należy zalogowana osoba. Nową rozmowę otwiera się przez wyszukiwanie imienia/nazwiska lub loginu. Katalog rozmówców nie pokazuje e-maili, umów ani płac. Konta nieaktywne nie są proponowane. Administrator ani właściciel nie ma wyjątku umożliwiającego czytanie cudzej rozmowy, wiadomości, zakładek lub plików bez członkostwa.

Rozmowa prywatna jest unikalna dla pary kont, także przy jednoczesnym rozpoczęciu jej przez obie strony. Pusta rozmowa widnieje początkowo tylko u twórcy; po pierwszej wiadomości pojawia się u odbiorcy. Wyłączenie konta rozmówcy blokuje nowe wiadomości prywatne. Zapisana historia pozostaje dostępna zgodnie z retencją i członkostwem.

Każdy zalogowany użytkownik może utworzyć grupę (2-100 aktywnych kont z twórcą). Członkostwo jest jawne, bez automatycznego dodawania całego działu i bez uprawnień chat.read/chat.send ze stanowiska. Twórca jest moderatorem, zmienia nazwę i skład. Pozostali mogą opuścić grupę. Twórca pozostaje moderatorem; przenoszenie własności będzie kolejnym rozszerzeniem. Zmiany składu są transakcyjne i wersjonowane niezależnie od nowych wiadomości. Nowy lub ponownie dodany członek widzi wiadomości dopiero od swojego dołączenia - granicą jest ID ostatniej wcześniejszej wiadomości, a nie zaokrąglony czas. Usunięcie/opuszczenie odbiera dostęp również do plików i zapisanych wiadomości tej grupy. Same zakładki nie nadają dostępu.

## Wysyłanie i pliki

- Maksymalnie 500 słów i 4000 jednostek UTF-16 (zgodnie z NVARCHAR(4000) i licznikiem przeglądarki). Licznik słów uwzględnia białe znaki Unicode. Można wysłać sam plik. Pustej wiadomości bez plików nie można wysłać.
- Do 5 niepustych załączników w wiadomości, każdy do 10 MiB (10 * 1024 * 1024 bajtów). Spring i Nginx przyjmują żądanie do 52 MiB łącznie z opakowaniem multipart.
- Tekst i identyfikator wysłania są osobną częścią JSON multipart, dzięki czemu transport formularza nie zamienia LF na CRLF. Pliki są przesyłane jako bajty. Nie wykonujemy HTML/JavaScript zawartego w tekście.
- Identyfikator wysłania UUID i hash zawartości zapewniają bezpieczne ponowienie tego samego żądania. Ten sam UUID dla innej treści/pliku lub rozmowy zwraca 409. Przy błędzie formularz zachowuje treść i pliki; nie czyści ich przed potwierdzeniem zapisu serwera. Szkice są pamiętane przy przełączaniu rozmów w bieżącym otwartym widoku, nie po przeładowaniu strony.
- Pliki mają losowe nazwy UUID na dysku; oryginalna nazwa służy wyłącznie do wyświetlenia i bezpiecznego nagłówka pobrania. Pliki pobiera się przez autoryzowane API z Content-Disposition: attachment, application/octet-stream, nosniff i no-store; nie przez publiczny katalog Nginx.
- SHA-256 i rozmiar są przechowywane w SQL i widoczne przy załączniku. Pliki przechowuje wolumen Docker chat-files pod /app/uploads/chat; poza Dockerem app.chat.upload-dir domyślnie wskazuje .local/uploads/chat. Kopia zapasowa wymaga bazy i odpowiadającego wolumenu. Samo odtworzenie bazy nie odtworzy bajtów plików.
- Zapis pliku, metadanych i wiadomości jest skoordynowany z transakcją. Wycofanie usuwa nowo zapisany plik. Awaryjne osierocone pliki starsze niż doba są zbierane osobno. Plików nie usuwam przy restarcie/rebuildzie kontenera.

## Deduplikacja załączników - Update 49

Zapisuję jedną fizyczną kopię identycznej zawartości i oddzielne przypisanie do każdej wiadomości. W przypisaniu zachowuję oryginalną nazwę załącznika. Zmiana nazwy lub deklarowanego typu MIME nie tworzy kolejnej kopii tych samych bajtów.

Tożsamość sprawdzam w kilku krokach:

1. Odbieram strumień do pliku tymczasowego z losowym UUID. Liczę rzeczywistą liczbę bajtów i SHA-256 po stronie serwera. Porównuję rozmiar z metadanymi multipart i stosuję dotychczasowy limit 10 MiB.
2. W SQL wyszukuję zawartość po SHA-256 i rozmiarze. Nie ufam skrótowi podanemu przez przeglądarkę.
3. Sprawdzam rozmiar fizycznego pliku i porównuję wszystkie jego bajty z odebranym plikiem przez Files.mismatch. Nie łączę różnych danych wyłącznie dlatego, że mają zgodną nazwę, długość lub metadane SQL.
4. Gdy zawartość jest identyczna, zapisuję nowe przypisanie do istniejącego obiektu. Gdy nie znajduję identycznej zawartości, rejestruję nowy obiekt.

Metadane zapisane wewnątrz pliku, na przykład EXIF zdjęcia, również porównuję jako bajty. Zdjęcia o tym samym wyglądzie, lecz różnym EXIF, traktuję jako różne pliki. Daty lokalnego pliku i nazwy nie wykorzystuję jako dowodu tożsamości. Nie normalizuję ani nie modyfikuję dokumentów użytkownika.

W migracji V34 dodaję messaging.file_contents z unikalną parą SHA-256 i rozmiaru oraz wskazaniem na messaging.file_blobs. Do istniejących plików podchodzę zachowawczo: przy nowym wysłaniu mogę wykorzystać starszy obiekt dopiero po porównaniu bajtów. W migracji nie przepinam historycznych przypisań i nie usuwam ich kopii na podstawie samych metadanych. Zastane duplikaty historyczne mogą więc pozostać do czasu wygaśnięcia ich przypisań.

Równoczesne operacje zabezpieczam blokadą sp_getapplock dla danej zawartości, utrzymywaną do końca transakcji. Przy wielu plikach pobieram blokady w stałej kolejności. Unikalnym kluczem w bazie dodatkowo chronię rejestr przed podwójnym wpisem. Przy przekroczeniu czasu oczekiwania odmawiam zapisu i pozwalam ponowić żądanie z tym samym identyfikatorem. Nie udostępniam oddzielnego API do sprawdzania, czy cudzy plik istnieje.

Uprawnienia nadal sprawdzam przez UUID konkretnego załącznika i jego wiadomość. Nie udostępniam pobierania po blob_id ani SHA-256. Nawet jeśli dwie rozmowy współdzielą zawartość, uczestnik jednej nie uzyskuje dostępu do przypisania w drugiej. Dotyczy to także administratora spoza rozmowy, granicy dołączenia do grupy, zakładek i retencji.

Sprzątanie synchronizuję tą samą blokadą zawartości co wysyłanie. Przed pierwszym wywołaniem blokady w zadaniu sprzątania inicjalizuję fizyczną transakcję SQL przez odczyt tabeli. Pod blokadą ponownie sprawdzam brak wszystkich przypisań. Najpierw zatwierdzam usunięcie metadanych nieużywanego obiektu, a dopiero po zatwierdzeniu usuwam jego plik. Przy wycofaniu wysłania usuwam wyłącznie nowe pliki tymczasowe, bez usuwania współdzielonego obiektu. Po awarii lub błędzie dysku zbieram osierocone pliki starsze niż doba, chroniąc aktywne pliki tymczasowe osobną blokadą UUID. Zakładka chroniąca wiadomość nadal utrzymuje jej przypisania.

Jeżeli zarejestrowany wspólny obiekt ma inną zawartość, brakujący plik lub niespójne metadane, przerywam kolejne wysłanie ze statusem 503. Nie nadpisuję istniejących danych ani nie podmieniam załączników w historii. Taki obiekt wymaga sprawdzenia i ewentualnego odtworzenia z poprawnej kopii.

Deduplikacją ograniczam docelowe miejsce na dysku i wielkość kopii zapasowych. Nie omijam przesłania pliku do serwera ani tymczasowego zapisu potrzebnego do sprawdzenia zawartości. Wszystkie instancje backendu korzystające z jednej bazy muszą korzystać z tego samego magazynu plików. Mechanizm obejmuje załączniki czatu; faktury zachowuję w dotychczasowym modelu.

## Rozmówca testowy

Widoczny jako **test (echo)** wyłącznie dla technicznych administratorów ADMIN i właściciela OWNER, również przy wyszukiwaniu i dostępie bezpośrednim po ID. Nie ma hasła, sesji ani możliwości logowania. Techniczny login zastrzeżony: __system_chat_echo. Każdy administrator ma osobną prywatną rozmowę z botem; inni administratorzy nie mogą jej podejrzeć.

Echo odsyła dokładnie tekst oraz te same bajty załączników. Odpowiedź i wiadomość są zapisywane atomowo; pliki mają wspólny obiekt dyskowy, osobne metadane wiadomości i identyczny SHA-256. Ponowienie wysyłania nie tworzy drugiej odpowiedzi. Bota nie można dodać do grupy. Odebranie roli administratora odbiera dostęp do bota i jego plików, mimo pozostawionej historii.

## Zakładki i retencja

Domyślnie niezapisana wiadomość wygasa po 30 dniach od wysłania, niezależnie od aktywności rozmowy. Pełny administrator/właściciel z dostępem do konfiguracji może ustawić 1-3650 dni (np. 90) w sekcji Komunikator w Administracji. Ustawienie ma kontrolę wersji, audyt starej/nowej wartości i dodatkowe potwierdzenie przy skracaniu okresu.

Zakładka jest osobistym zapisem użytkownika, lecz dopóki istnieje choć jedna zakładka, chroni daną wiadomość i jej załączniki przed fizycznym usunięciem. Nie chroni reszty rozmowy. Inni uczestnicy widzą oznaczenie zachowania bez listy właścicieli zakładek. Każdy usuwa tylko własną zakładkę. Jeśli po usunięciu ostatniej wiadomość przekroczyła retencję, przestaje być dostępna. Usunięcie osoby z grupy nie usuwa automatycznie jej zakładek; nie daje jej też dalszego dostępu do zachowanych danych.

Wygasłe niezapisane wiadomości są od razu wykluczane z API historii, zakładek, podglądów i pobierania plików. Fizyczne sprzątanie działa po minucie od uruchomienia, następnie co 10 minut: do 100 rozmów i po 500 starych wiadomości z każdej na przebieg. Zakładki i sprzątanie używają tej samej blokady rozmowy. Ponowne sprawdzenie retencji i zakładek chroni przed usunięciem wiadomości zachowanej w międzyczasie. Zbędne pliki usuwa osobny etap po zatwierdzeniu transakcji; błędy dysku są ponawiane.

Rozmowa znika z listy po upływie retencji od ostatniej aktywności, jeśli nie ma żadnych nadal dostępnych wiadomości. Zachowana wiadomość utrzymuje ją na liście uprawnionych osób. Metadane rozmowy i członkostwo pozostają, aby ponowne napisanie do tej samej osoby nie tworzyło duplikatu prywatnego czatu. Zwiększenie retencji nie przywraca fizycznie usuniętych danych.

## Aktualizacje i API

Widok pobiera nowe wiadomości co około 2,5 s, rozmowy i liczniki co 3 s, gdy karta jest widoczna. Wysłanie jest pokazywane od razu po odpowiedzi serwera. To implementacja HTTP z krótkim odpytywaniem; WebSocket/STOMP pozostaje przyszłym transportem powiadomień. Autoryzacja jest sprawdzana przy każdym żądaniu, w tym po usunięciu osoby z grupy lub odebraniu roli. Historia jest stronicowana po 50 wpisów; zakładki również. Nowe wiadomości nie przewijają historii, jeśli użytkownik ogląda starsze wpisy.

Prefiks /api/v1/chat:

- GET /context, /contacts?q=..., /channels, /channels/{id}.
- POST /direct {userId}, /groups {name,memberIds}.
- POST /channels/{id}/members {name,memberIds,expectedVersion}, /channels/{id}/leave.
- GET /channels/{id}/messages?before=... albo after=....
- POST /channels/{id}/messages multipart: payload (application/json: body, clientId UUID) i do 5 części files.
- POST /channels/{id}/read {throughId}; odczyt jest monotoniczny.
- GET /bookmarks?before=..., POST /messages/{id}/bookmark {saved}.
- GET /attachments/{UUID}; bez dostępu do rozmowy zwraca 404.
- GET/POST /settings; zapis: retentionDays, expectedVersion i ewentualnie acknowledgeShorterRetention.

Migracje V19-V20 rozszerzają istniejący schemat messaging. W V34 dodaję rejestr deduplikacji, bez zmieniania wcześniejszych migracji. Token CSRF pozostaje wymagany dla zapisów, w tym multipart. Nowe ustawienia środowiska: CHAT_UPLOAD_DIR, CHAT_CLEANUP_DELAY_MS, CHAT_CLEANUP_INITIAL_DELAY_MS. Krótszy interwał sprzątania w testach dotyczy wyłącznie osobnego kontenera i wolumenu.

Testy HTTP/SQL/plików: database/sqlserver/tests/messaging.mjs, zawsze backend 18080, baza uiwms_schema_test i wolumen uiwms-chat-test. Obejmują prywatność wobec zwykłego użytkownika i innego administratora, echo tekstu/bajtów pliku, limity, CSRF, wyścigi DM i ponowienia wiadomości, stronicowanie i odczyt, moderację, granicę historii dołączenia, zakładki, wersje ustawień i fizyczne usuwanie plików bez naruszenia zachowanych wiadomości.

## Jak sprawdzam deduplikację

W backend/src/test/java/pl/uiwms/messaging/ChatFilesTest.java sprawdzam różne nazwy i MIME, różną zawartość przy tej samej nazwie i rozmiarze, zmienione metadane wewnętrzne, niezgodny rozmiar multipart, uszkodzony plik i sprzątanie po wycofaniu.

W database/sqlserver/tests/chat-deduplication.mjs sprawdzam API, SQL i rzeczywiste pliki: oddzielne uprawnienia, ponowienia, powtarzające się części formularza, równoczesne wysłanie do różnych rozmów, odwróconą kolejność plików, wykorzystanie starych obiektów dopiero po weryfikacji, sfałszowane metadane, wycofanie transakcji oraz wyścig sprzątania z nowym wysłaniem. Zakładką sprawdzam zachowanie pliku do usunięcia ostatniego przypisania. Dodatkowo uruchamiam dotychczasowy messaging.mjs z kontem właściciela przygotowanym wyłącznie w bazie testowej, ponieważ scenariusz zmienia techniczne role kont.

Testy wykonuję wyłącznie na osobnym backendzie, bazie uiwms_schema_test i osobnym wolumenie. W helperze testowym mogę ustawić UIWMS_TEST_SQL_CONTAINER, UIWMS_TEST_BACKEND_CONTAINER, UIWMS_TEST_BACKEND_URL oraz UIWMS_TEST_ENV_FILE. Domyślne wartości starszych testów pozostawiam bez zmian. Blokuję użycie głównych portów 8080 i 8088 w helperze HTTP.

Przykład dla przygotowanego izolowanego środowiska z krótkim interwałem sprzątania i prywatnym plikiem konfiguracji:

```powershell
$env:UIWMS_TEST_SQL_CONTAINER = 'uiwms-ci-chat-dedup-sql'
$env:UIWMS_TEST_BACKEND_CONTAINER = 'uiwms-ci-chat-dedup-backend'
$env:UIWMS_TEST_BACKEND_URL = 'http://localhost:38080'
$env:UIWMS_TEST_ENV_FILE = (Resolve-Path '.local/chat-dedup/backend.env').Path
node database/sqlserver/tests/chat-deduplication.mjs
node database/sqlserver/tests/messaging.mjs
```

Nie kieruję testów do bazy uiwms. Nie dodaję pliku z rzeczywistymi hasłami do repozytorium. Testy HTTP nie są jeszcze częścią workflow CI; nowe testy JUnit i migrację uwzględniam przez istniejące zadania backendu i SQL.

Zasady blokad sprawdzam w [dokumentacji SQL Server sp_getapplock](https://learn.microsoft.com/en-us/sql/relational-databases/system-stored-procedures/sp-getapplock-transact-sql), a porównanie zawartości w [dokumentacji Java Files.mismatch](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/nio/file/Files.html#mismatch(java.nio.file.Path,java.nio.file.Path)).
