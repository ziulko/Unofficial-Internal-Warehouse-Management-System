# Komunikator - Update 17

Opisuję tutaj komunikator. Dostęp do rozmów i załączników sprawdzam według członkostwa.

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

## Rozmówca testowy

Widoczny jako **test (echo)** wyłącznie dla technicznych administratorów ADMIN i właściciela OWNER, również przy wyszukiwaniu i dostępie bezpośrednim po ID. Nie ma hasła, sesji ani możliwości logowania. Techniczny login zastrzeżony: __system_chat_echo. Każdy administrator ma osobną prywatną rozmowę z botem; inni administratorzy nie mogą jej podejrzeć.

Echo odsyła dokładnie tekst oraz te same bajty załączników. Odpowiedź i wiadomość są zapisywane atomowo; pliki mają wspólny obiekt dyskowy, osobne metadane wiadomości i identyczny SHA-256. Ponowienie wysyłania nie tworzy drugiej odpowiedzi. Bota nie można dodać do grupy. Odebranie roli administratora odbiera dostęp do bota i jego plików, mimo pozostawionej historii.

## Zakładki i retencja

Domyślnie niezapisana wiadomość wygasa po 30 dniach od wysłania, niezależnie od aktywności rozmowy. Pełny administrator/właściciel z dostępem do konfiguracji może ustawić 1-3650 dni (np. 90) w Administracja  do  Komunikator. Ustawienie ma kontrolę wersji, audyt starej/nowej wartości i dodatkowe potwierdzenie przy skracaniu okresu.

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

Migracje V19-V20 rozszerzają istniejący schemat messaging. Token CSRF pozostaje wymagany dla zapisów, w tym multipart. Nowe ustawienia środowiska: CHAT_UPLOAD_DIR, CHAT_CLEANUP_DELAY_MS, CHAT_CLEANUP_INITIAL_DELAY_MS. Krótszy interwał sprzątania w testach dotyczy wyłącznie osobnego kontenera i wolumenu.

Testy HTTP/SQL/plików: database/sqlserver/tests/messaging.mjs, zawsze backend 18080, baza uiwms_schema_test i wolumen uiwms-chat-test. Obejmują prywatność wobec zwykłego użytkownika i innego administratora, echo tekstu/bajtów pliku, limity, CSRF, wyścigi DM i ponowienia wiadomości, stronicowanie i odczyt, moderację, granicę historii dołączenia, zakładki, wersje ustawień i fizyczne usuwanie plików bez naruszenia zachowanych wiadomości.
