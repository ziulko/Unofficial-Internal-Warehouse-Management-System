# Zdarzenia, odczyt i analiza

## Jak rozdzielam źródła

W audit.events zachowuję dotychczasowy audyt udanych zmian biznesowych. Nowe zdarzenia HTTP zapisuję w audit.security_events przez migrację V35 oraz emituję jako pojedyncze rekordy JSON ze schematem uiwms.security.v1. Nie dopisuję tekstu wyjątku ani treści użytkownika do rekordu bezpieczeństwa. Zbieram nowe zdarzenia od wdrożenia mechanizmu; nie odtwarzam nieistniejącej historii wcześniejszych błędnych logowań. Historyczne audit.events.correlation_id mogą być puste, więc nie deklaruję wspólnego requestId dla całej wcześniejszej historii biznesowej.

W Nginx emituję log dostępu uiwms.proxy.v1. Zapisuję kategorię trasy zamiast surowego URL, metody z zamkniętej listy, status, czas, rozmiar odpowiedzi i identyfikatory. Przez requestId z nagłówka odpowiedzi backendu łączę rekord proxy z rekordem aplikacji. W proxyRequestId zachowuję osobny identyfikator Nginx, przydatny także wtedy, gdy żądanie nie dotarło do aplikacji.

Nie zakładam, że wszystkie logi techniczne innych bibliotek są bezpieczne do publicznego udostępnienia. Przed eksportem sprawdzam również stderr, logi SQL, konfigurację i zrzuty.

## Co zapisuję

| Grupa | Jakie kody zapisuję |
| --- | --- |
| Uwierzytelnianie | AUTH_LOGIN_SUCCEEDED, AUTH_LOGIN_FAILED, AUTH_LOGOUT, AUTH_SERVICE_ERROR, AUTH_REQUIRED |
| Sesja | SESSION_INVALID, PASSWORD_CHANGE_REQUIRED |
| Kontrola dostępu | ACCESS_DENIED, CSRF_REJECTED, RESOURCE_UNAVAILABLE |
| Odrzucona operacja | INPUT_REJECTED, OPERATION_CONFLICT, UPLOAD_REJECTED, REQUEST_REJECTED, REQUEST_THROTTLED |
| Błąd | OPERATION_ERROR, FILE_INTEGRITY_FAILURE |
| Odczyt rejestru | SECURITY_EVENTS_VIEWED |

Do zdarzenia dodaję czas UTC, eventId, requestId, status HTTP, poziom INFO/WARN/ERROR, stałą przyczynę, szablon trasy, metodę, czas obsługi oraz adres bezpośredniego partnera TCP. Dla uwierzytelnionego konta zapisuję jego numer. Przy nieudanym logowaniu mogę zachować numer konta rozpoznanego w normalnym procesie ładowania użytkownika. Gdy konta nie rozpoznam, pozostawiam targetUserId pusty. Nie wykonuję dodatkowego wyszukiwania loginu dla logowania zdarzeń.

Nie zapisuję wpisanego loginu, hasła, hashy haseł, tokena CSRF, Cookie, Authorization, User-Agent, Referer, treści JSON, formularza, pliku, zapytania SQL ani parametrów URL. Numer żądania generuję na serwerze i zwracam w X-Request-ID. Nie przejmuję wartości tego nagłówka od klienta.

W peerIp zapisuję getRemoteAddr. Za Nginx może to być adres kontenera proxy. Nie ufam automatycznie X-Forwarded-For ani X-Real-IP. Nie wykorzystuję tego pola bez dodatkowej analizy jako dowodu źródłowego adresu urządzenia użytkownika.

Pojedynczy INFO lub WARN nie stanowi klasyfikacji incydentu. Zwykła walidacja może dać 400, konflikt edycji 409, a brak zasobu lub celowa ochrona jego istnienia 404. Rozróżniam awarię usługi uwierzytelniania od odrzucenia hasła. Przy zerwaniu odpowiedzi już zatwierdzonej mogę zapisać OPERATION_ERROR z zachowanym HTTP 200; sam status nie potwierdza pełnego dostarczenia danych.

## Jak odczytuję rejestr

Odczyt udostępniam wyłącznie właścicielowi lub pełnemu administratorowi z audit.read. Zwykłego pracownika i ograniczonego administratora odrzucam. Nie udostępniam w tej wersji osobnego widoku graficznego.

- Przez GET /api/v1/admin/security-events odczytuję domyślnie ostatnią dobę, maksymalnie 100 wpisów na stronę.
- Parametrem eventType wybieram kod, from podaję w ISO 8601, beforeId wykorzystuję jako kursor, a limit jako rozmiar strony.
- Przez GET /api/v1/admin/security-events/status odczytuję stan kolejki i liczniki procesu. Sam dozwolony odczyt również rejestruję.

W zalogowanej przeglądarce mogę otworzyć adres:

```text
http://localhost:8088/api/v1/admin/security-events?eventType=AUTH_LOGIN_FAILED&limit=50
```

W SQL mogę skorzystać z [przykładowych zapytań analitycznych](../../database/sqlserver/security/analysis.sql). Wymagam uprawnionego dostępu do danych. Nie publikuję rzeczywistych adresów IP ani identyfikatorów pracowników w raporcie portfolio.

Logi kontenerów odczytuję lokalnie:

```powershell
docker compose logs backend
docker compose logs frontend
```

Rekordy uiwms.security.v1 i uiwms.proxy.v1 są materiałem wejściowym do przyszłego kolektora. Nie mam jeszcze skonfigurowanego odbioru SIEM, automatycznych alertów, agentów EDR ani SOAR.

## Jak obsługuję awarie i retencję

Najpierw emituję JSON, a zapis SQL realizuję oddzielnie przez kolejkę w pamięci, domyślnie do 1000 rekordów. Zapisuję partie do 100 i stosuję osobną transakcję. Przy błędzie ponawiam zapis, zachowując eventId, aby nie powielać rekordów po niepewnym wyniku poprzedniej próby. Przepełnienie kolejki oznaczam jako dropped, a błędy jako persistenceFailures. Ostrzeżenie ograniczam do jednego na minutę. Nie wypisuję w nim przyczyny SQL ani danych użytkownika.

Nie gwarantuję dostarczenia każdego zdarzenia do SQL. Przerwanie procesu może utracić niezapisaną część kolejki; przy przepełnieniu nie mieszczę wszystkich zdarzeń. JSON może wtedy pozostać w logu kontenera, dopóki nie obejmie go rotacja lub usunięcie kontenera. Liczniki dotyczą jednego procesu i zerują się po restarcie. Ich odczyt przez API nadal wymaga działającego uwierzytelniania i bazy. Przy awarii SQL analizuję również lokalny strumień logów.

W SECURITY_EVENT_RETENTION_DAYS ustawiam domyślnie 90 dni, z zakresem 7-3650. Sprzątam przez ograniczoną procedurę audit.purge_security_events. Konto aplikacji nie ma bezpośrednich praw UPDATE ani DELETE tabeli. Administrator SQL nadal może ingerować w rejestr; nie deklaruję niezmienności kryptograficznej.

Sprzątanie usuwa do 1000 starych rekordów na godzinny przebieg, więc przy dużym zaległym wolumenie retencja może się opóźniać. Parametrami interwału mogę sterować w konfiguracji backendu. Nie traktuję tej retencji jako twardego limitu miejsca w SQL. Monitoruję przyrost i planuję osobny proces archiwizacji lub wydajniejsze usuwanie po uzgodnieniu potrzeb.

W Compose ograniczam logi JSON Dockera do trzech plików po 10 MB na usługę. Ten limit wielkości nie odpowiada określonej liczbie dni. Nie nadpisuję retencji audytu biznesowego ani plików czatu. Przed wdrożeniem poza laboratorium uzgadniam okresy i osoby uprawnione do dostępu.

Dobór danych i ochronę przed wstrzyknięciem logów opieram na [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html). Przed pełnym zastosowaniem operacyjnym potrzebuję trwałego kolektora, monitoringu utraty zdarzeń, zabezpieczonego transportu i uzgodnionej polityki logów.
