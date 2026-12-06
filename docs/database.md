# Baza danych SQL Server

Używam Microsoft SQL Server 2019. Aplikację łączę z istniejącą instancją, w lokalnym środowisku działającą w kontenerze sqlserver. Kontenerów frontendu i backendu nie traktuję jako instancji bazy.

## Jak utrzymuję schemat

Migracje zapisuję w backend/src/main/resources/db/sqlserver. Przy uruchomieniu backendu wykonuję je przez Flyway w kolejności wersji. Nie zmieniam plików już zastosowanych w bazie.

W V31 dodałem zgody na prawa stanowisk oraz wnioski o odwołanie członka zarządu. W V32 dodałem powiadomienia powiązane z przypisaniami. W V33 oddzielam hr.create od hr.manage i zachowuję wcześniejsze zakazy zarządzania pracownikami.

W V34 dodaję rejestr identycznej zawartości załączników czatu, unikalny klucz SHA-256 i rozmiaru oraz indeks wyszukiwania. Starsze obiekty zachowuję i weryfikuję fizycznie przed ponownym wykorzystaniem. Szczegóły zapisuję w [dokumentacji komunikatora](messaging.md).

W V35 dodaję audit.security_events i ograniczoną procedurę retencji. Kontu wykonawczemu pozwalam na odczyt i dopisywanie, ale odmawiam bezpośredniego UPDATE i DELETE tego rejestru. Szczegóły opisuję w [monitorowaniu bezpieczeństwa](security/monitoring.md).

Nie używam archiwalnego schematu PostgreSQL jako aktywnej bazy aplikacji.

## Jak dzielę dane

| Obszar | Co w nim przechowuję |
| --- | --- |
| org | Działy, stanowiska, przywileje, grupy, nadzór i wnioski |
| iam | Konta, hashe, role, katalog praw i indywidualne ograniczenia |
| hr | Pracowników, okresy zatrudnienia, umowy, stawki i historię zmian |
| inventory | Katalog produktów, lokalizacje, stany, dokumenty i urządzenia |
| purchasing | Zamówienia, reguły i decyzje |
| billing | Dane dokumentów faktur |
| workspace | Kalendarz, powiadomienia i ustawienia pulpitu |
| audit | Autorów, czas i szczegóły zdarzeń |

Dokładne nazwy i zależności odczytuję z migracji. Opis funkcji utrzymuję w dokumentacji poszczególnych modułów.

## Jak przygotowuję bazę

1. W master wykonuję database/sqlserver/00_create_database.sql. Nie usuwam istniejącej bazy.
2. W lokalnym środowisku wykonuję migracje przy użyciu konta administracyjnego istniejącego kontenera SQL Server:

```powershell
./database/sqlserver/Invoke-LocalDatabase.ps1 -Database uiwms -Action migrate
```

3. Dopiero po migracjach tworzę oddzielne konta SQL. Nie kopiuję wcześniej .env.example, ponieważ poniższy skrypt sam tworzy .env i odmawia nadpisania istniejącego pliku:

```powershell
./database/sqlserver/Initialize-LocalAccounts.ps1
```

Skrypty domyślnie korzystają z lokalnego kontenera sqlserver. Przy innej nazwie podaję parametr -Container. Wymagam PowerShell 7 i narzędzia sqlcmd w /opt/mssql-tools18/bin/sqlcmd wewnątrz kontenera. Hasła generuję lokalnie i nie wypisuję ich w terminalu. Użycie konta sa ograniczam do przygotowania lokalnego środowiska. W innym środowisku powierzam utworzenie bazy, migracje początkowe i przydzielenie praw administratorowi SQL.

4. Sprawdzam wygenerowany .env i adres SQL Server dostępny z backendu. Następnie uruchamiam docker compose up --build -d. Przy pustej bazie aplikacja tworzy konto admin z hasłem APP_ADMIN_PASSWORD. Wbudowanego konta testowego echo nie traktuję jako konta pracownika blokującego inicjalizację.
5. Po pierwszym uruchomieniu ustawiam APP_BOOTSTRAP_ENABLED=false w .env i odtwarzam kontener backendu przez docker compose up -d. Restart nie zmienia istniejącego hasła.
6. Oddzielnie przygotowuję właściciela organizacji. Nie mylę właściciela firmy z administratorem technicznym ani loginem SQL.

Jeżeli bazę i konta przygotowuję ręcznie, kopiuję .env.example do .env i wpisuję własne dane. Istniejącego .env nie nadpisuję. Konto wykonawcze przypisuję do uiwms_runtime, a konto migratora uprawniam do zmian schematu zgodnie z polityką mojego środowiska.

Loginy pracowników utrzymuję w tabelach IAM. Pracownikom nie nadaję loginów SQL. Hasła zapisuję jako hashe BCrypt.

## Jak konfiguruję połączenie

W kontenerze localhost wskazuje kontener aplikacji. Używam nazwy lub adresu SQL Server osiągalnego z backendu. Przy Docker Desktop mogę użyć host.docker.internal.

W JDBC ustawiam szyfrowanie. Przy rzeczywistym wdrożeniu weryfikuję certyfikat serwera. trustServerCertificate=true stosuję świadomie dla izolowanego lokalnego środowiska z własnym certyfikatem.

Konto migratora wykorzystuję do zmian schematu. Runtime ograniczam do potrzebnych obiektów i procedur. Nie nadaję mu ogólnego db_owner.

## Jak chronię spójność

Unikalność e-maili i loginów wymuszam także w bazie. Sprawdzam typy danych produktów, powiązania stanowisk z działem i zakresy dat.

Operacje magazynowe zapisuję w transakcjach i chronię przed ujemnym stanem. Ponowienia rozpoznaję po identyfikatorach żądań. Przy edycji profili, struktury i ustawień używam wersji oraz blokad.

Nie odtwarzam historii przez nadpisywanie dawnych ruchów. Korektę zapisuję jako kolejną operację. Powiadomienia i audyt powiązuję z odpowiednią decyzją.

## Jak sprawdzam bazę

Do testów używam uiwms_schema_test i izolowanego backendu localhost:18080. Nie kieruję testów integracyjnych do głównej bazy.

```powershell
./database/sqlserver/Invoke-LocalDatabase.ps1 -Database uiwms -Action info
./database/sqlserver/Invoke-LocalDatabase.ps1 -Database uiwms -Action validate
./database/sqlserver/Invoke-LocalDatabase.ps1 -Database uiwms_schema_test -Action test
```

Dodatkowe scenariusze HTTP i SQL utrzymuję w database/sqlserver/tests. Przy aktualizacji porównuję liczniki i sumy kontrolne danych, których nie zamierzam zmieniać.

## Jak traktuję dane demonstracyjne

Konta i produkty demonstracyjne dodaję wyłącznie jawnymi skryptami z parametrem --local-demo. Nie uruchamiam seedowania rzeczywistych danych jako automatycznej migracji.

Początkową pulę Administracji konfiguruję przez database/sqlserver/configure-administration-pool.mjs --local-demo. Zapis przechodzi przez API, kontrolę wersji i audyt.
