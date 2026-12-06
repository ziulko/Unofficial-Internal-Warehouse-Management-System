# Walidacja laboratoryjna

Data raportu: 2026-12-06 w strefie Europe/Warsaw. Czasy zdarzeń zachowuję w UTC. Opisuję wykonane testy aplikacji, a nie rzeczywisty incydent u pracodawcy.

## Jak odtwarzam laboratorium

Wymagam PowerShell 7, Node.js 24 i działającego Dockera z kontenerami Linux x64. Potrzebuję dostępu do obrazów i pakietów oraz pamięci wystarczającej do SQL Server, JVM i Nginx. Przy uruchomieniu obrazu SQL Server akceptuję jego warunki przez ACCEPT_EULA=Y.

Z katalogu repozytorium wykonuję:

```powershell
./database/sqlserver/Invoke-SecurityLab.ps1
```

W [skrypcie](../../database/sqlserver/Invoke-SecurityLab.ps1) buduję aplikację, uruchamiam nowy SQL Server z bazą uiwms_schema_test, wykonuję migracje i testy SQL oraz tworzę ograniczone konto wykonawcze. Nie korzystam z głównego .env ani bazy uiwms. Generuję losowe hasła i zapisuję je wyłącznie w ignorowanym podkatalogu .local/security-lab.

Każdemu uruchomieniu nadaję losowe nazwy zasobów. Publikuję jedynie testowy backend 38080 i frontend 38088 na 127.0.0.1. SQL nie otrzymuje opublikowanego portu hosta. Gdy port jest zajęty, przerywam pracę; nie zamykam cudzej usługi. Mogę wybrać inne porty parametrami -BackendPort i -FrontendPort, z wykluczeniem głównych portów aplikacji.

Na końcu usuwam utworzone kontenery, wolumen i sieć. Zachowuję lokalne obrazy oraz ignorowaną konfigurację roboczą. Przy przerwaniu procesu lub awarii Dockera sprawdzam zasoby z prefiksem uiwms-ci-security i usuwam tylko te należące do mojego uruchomienia. Nie wykonuję globalnego docker system prune.

W laboratorium skracam retencję zdarzeń do 7 dni i interwały zadań do testów. W zwykłym Compose zachowuję domyślne 90 dni. Nie przenoszę testowych ustawień ani danych dostępowych do środowiska pracowników.

## Co sprawdziłem

| Scenariusz | Co potwierdziłem |
| --- | --- |
| Logowanie prawidłowe i błędne | Rozróżniłem sukces i odrzucenie danych; znane konto identyfikuję numerem, a nie wpisaną nazwą. |
| Nieznany login i znaki sterujące | Nie zapisałem surowej nazwy ani wstrzykniętego wiersza w nowym rejestrze. |
| Brak sesji i CSRF | Zachowałem 401/403 i odpowiednie kody zdarzeń. |
| Dane niezgodne z walidacją i uszkodzony JSON | Zachowałem 400, bez kopiowania formularza lub treści wyjątku do rekordu. |
| Zwykły i ograniczony administrator | Odmówiłem odczytu rejestru; pełnemu administratorowi pozwoliłem na stronicowany odczyt. |
| Stara sesja i hasło początkowe | Zarejestrowałem unieważnienie sesji i wymóg zmiany hasła. |
| Konflikt biznesowy | Zarejestrowałem 409 jako konflikt, bez automatycznej klasyfikacji ataku. |
| Wycofanie transakcji biznesowej | Zachowałem zdarzenie 500 mimo braku zapisu odrzuconych danych. |
| Błąd INSERT rejestru | Zachowałem wynik HTTP, wykazałem błąd zapisu i późniejsze odtworzenie kolejki. |
| Brak prawa odczytu IAM dla konta SQL | Rozróżniłem AUTH_SERVICE_ERROR i 503 od nieprawidłowego hasła. |
| Uprawnienia i retencja SQL | Potwierdziłem odmowę bezpośredniego UPDATE/DELETE dla runtime oraz usunięcie starych danych przez procedurę. |
| Nginx i backend | Połączyłem rekordy po requestId i zignorowałem podstawiony identyfikator oraz adres X-Forwarded-For. |
| Prywatność logów | Sprawdziłem brak znaczników kontrolnych z hasła, loginu, nagłówków, URL i treści w rekordach JSON oraz SQL. |
| Deduplikacja i integralność | Przeprowadziłem dotychczasowe scenariusze plików i potwierdziłem zapis FILE_INTEGRITY_FAILURE. |

Testy HTTP utrzymuję w [security-events.mjs](../../database/sqlserver/tests/security-events.mjs) i [chat-deduplication.mjs](../../database/sqlserver/tests/chat-deduplication.mjs). Testy jednostkowe logów i filtrów utrzymuję w backend/src/test/java/pl/uiwms/securityevents. Weryfikuję także budowanie TypeScript/Vite i konfigurację nginx -t.

## Jak zapisuję wnioski

W kontroli wykorzystałem sztuczne konta, znaczniki kontrolne i celowo wywołane błędy. Wyniku testu nie nazywam wykryciem prawdziwego ataku. Zdarzenie z poziomem ERROR może wynikać z błędu infrastruktury, a odrzucenie CSRF z nieprawidłowego klienta.

Za zalecenia uznaję: niezależny odbiór logów, monitoring utraty zdarzeń, uzgodniony limit prób logowania, panel analityczny oraz testowanie reguł detekcji na scenariuszach pozytywnych i negatywnych. W [roadmapie](../roadmap.md) utrzymuję wyłącznie pozostałe prace.

Nie wykonałem w tym etapie integracji SIEM/EDR/SOAR, testów tunelu VPN, walidacji dropów firewall ani analizy pakietów na urządzeniu IPS. Te doświadczenia opiszę dopiero po odrębnych eksperymentach.
