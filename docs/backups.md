# Kopie zapasowe i odtwarzanie

Data aktualizacji: 2026-12-13.

Panel administracyjny, aktywny harmonogram 00:00-01:00, kontrolowane przełączenie działającej bazy i plan B opisuję w [instrukcji panelu kopii](backup-panel.md). Poniżej zachowuję opis narzędzi podstawowych oraz niezależnego od źródła odtwarzania.

## Co obejmuję kopią

Tworzę jeden zaszyfrowany plik .uiwms-backup. Zapisuję pełną kopię bazy SQL Server, cały wolumen /app/uploads, prywatny plik konfiguracji oraz efektywne zmienne środowiskowe backendu. W bazie zachowuję między innymi pracowników, uprawnienia, umowy, wynagrodzenia, stany, dokumenty magazynowe, wydania narzędzi, zamówienia, faktury PDF, wiadomości i audyt. Załączniki czatu zachowuję razem z ich przypisaniami w bazie.

W manifeście zapisuję identyfikator kopii, datę UTC, użytkownika systemowego wykonującego operację, opcjonalny opis operatora, nazwę komputera, bazę źródłową, obraz SQL Server, identyfikator obrazu backendu, liczniki tabel oraz rozmiary i SHA-256 plików. Opis operatora traktuję jako deklarację, a nie potwierdzoną tożsamość z aplikacji. Datą kopii oznaczam zakończenie zbierania danych w okresie tylko do odczytu. Nazwą pliku oznaczam początek operacji.

Korzystam z narzędzia operatorskiego [backup.py](../tools/backups/backup.py). Dostęp do Dockera i kontenera SQL traktuję jako dostęp administracyjny do serwera. Zarządzania kopiami nie udostępniam przez zwykłe konto aplikacji.

## Jak przygotowuję narzędzia i klucz

Potrzebuję Pythona 3.11 lub nowszego, Docker CLI, działającego SQL Server 2019 z sqlcmd w /opt/mssql-tools18/bin oraz miejsca na pliki robocze i odizolowaną bazę. Korzystam z bieżącego obrazu SQL Server 2019 lub zgodnego, zatwierdzonego obrazu wskazanego przez --sql-image. Obraz pobieram przez docker pull przed pierwszą próbą. Na Windows przygotowuję środowisko z katalogu repozytorium:

```powershell
python -m venv .local/backup-venv
.local/backup-venv/Scripts/python -m pip install -r tools/backups/requirements.txt
docker pull mcr.microsoft.com/mssql/server:2019-latest
.local/backup-venv/Scripts/python tools/backups/backup.py keygen --key .local/operator.backup-key
```

Klucz generuję tylko raz. Istniejącego pliku nie nadpisuję. Jeżeli klucz już mam, pomijam keygen. Zachowuję osobną, bezpieczną kopię klucza poza tym komputerem i poza katalogiem archiwów. Bez klucza nie odtworzę danych. Przy zmianie klucza zachowuję poprzedni tak długo, jak potrzebuję starych kopii.

Szyfruję cały pakiet AES-256-GCM z losowym nonce i kontrolą autentyczności. Nie zapisuję haseł w nazwie kopii, jawnych raportach ani argumentach procesów. Hasło lokalnego sa odczytuję wyłącznie wewnątrz kontenera przez SQLCMDPASSWORD. Konto runtime aplikacji zachowuję z dotychczasowymi ograniczeniami.

Na Windows ograniczam ACL klucza, katalogu kopii, raportów i katalogów roboczych do operatora oraz SYSTEM. Na Linux ustawiam odpowiednio 0600 i 0700. Katalogi .local i backups oraz rozszerzenia .uiwms-backup i .backup-key wykluczam przez .gitignore. Kopię poza komputerem przechowuję na chronionym nośniku lub w chronionym magazynie plików. Lokalnego pliku na tym samym dysku nie traktuję jako ochrony przed utratą komputera.

## Jak wykonuję kopię i pełne sprawdzenie

Do codziennej pracy wybieram pełny cykl:

```powershell
tools/backups/Invoke-Backup.ps1 -AllowMaintenance
```

Domyślnie korzystam z kontenerów sqlserver i uiwms-backend-1, bazy uiwms, konfiguracji .env i klucza .local/operator.backup-key. Kopie zapisuję do backups. Inne nazwy przekazuję przez -SqlContainer, -Backend, -Database, -Config, -Key i -Output. Parametrem -KeepCount wybieram liczbę zachowywanych, sprawdzonych kopii, domyślnie 14 i co najmniej 2.

Pełny cykl uruchamiam także bez wrappera Windows:

```powershell
.local/backup-venv/Scripts/python tools/backups/backup.py cycle --key .local/operator.backup-key --allow-maintenance --keep-count 14
```

Przebieg organizuję następująco:

1. Rezerwuję blokadę w Dockerze dla pary kontener SQL i baza. Drugiej równoczesnej operacji nie dopuszczam.
2. Sprawdzam bazę z konfiguracji backendu, mapowanie serwera SQL i nazwany wolumen /app/uploads. Odrzucam dodatkowy działający kontener zapisujący ten wolumen.
3. Zatrzymuję backend, jeśli działał. Wymagam jawnego --allow-maintenance albo -AllowMaintenance, ponieważ użytkownicy odczują krótką niedostępność API.
4. Przełączam bazę na READ_ONLY WITH NO_WAIT. Jeżeli istniejące połączenia to uniemożliwiają, przerywam operację. Nie wymuszam wycofania cudzych transakcji.
5. Wykonuję BACKUP DATABASE WITH COPY_ONLY, COMPRESSION, CHECKSUM i RESTORE VERIFYONLY WITH CHECKSUM. Kopiuję pliki, konfigurację i metadane w tym samym okresie tylko do odczytu.
6. Przywracam READ_WRITE i poprzedni stan uruchomienia backendu. Szyfrowanie i test odtwarzania wykonuję już poza tym oknem niedostępności.
7. Kompresuję bezstratnie i szyfruję pakiet. Gotową nazwę nadaję dopiero po zakończeniu zapisu.
8. Odtwarzam bazę i pliki w nowych zasobach bez sieci. Po pełnej kontroli zapisuję raport i usuwam środowisko próby.
9. Dopiero po sukcesie oznaczam archiwum jako sprawdzone i wykonuję retencję.

Samą kopię, bez pełnej próby odtworzenia, przygotowuję komendą create z tymi samymi parametrami. Wynik created nie oznacza jeszcze potwierdzonej odtwarzalności.

## Jak sprawdzam wskazaną kopię

Najpierw odczytuję metadane i sprawdzam integralność. W poniższych poleceniach zastępuję backups/NAZWA.uiwms-backup rzeczywistą ścieżką:

```powershell
.local/backup-venv/Scripts/python tools/backups/backup.py verify backups/NAZWA.uiwms-backup --key .local/operator.backup-key
.local/backup-venv/Scripts/python tools/backups/backup.py restore backups/NAZWA.uiwms-backup --key .local/operator.backup-key --expected-id IDENTYFIKATOR_Z_VERIFY
```

Komendą verify potwierdzam tag GCM, format, kompletność manifestu, rozmiary i SHA-256 wszystkich plików. Nie wypakowuję danych przed potwierdzeniem autentyczności zaszyfrowanego pakietu. Odrzucam ścieżki wychodzące poza katalog, duplikaty, dowiązania i nieobsługiwane typy wpisów. Zwracam datę, autora, opis operatora, nazwę bazy i identyfikator, aby przed odtworzeniem wybrać właściwy punkt w czasie.

Komendą restore wykonuję dodatkowo prawdziwe odtworzenie i DBCC CHECKDB, porównuję liczniki wszystkich tabel, rozmiary i hashe faktur PDF, wszystkie odwołania do plików czatu oraz zawartość rzeczywiście odtworzonego wolumenu. Parametrem --expected-id zabezpieczam wybór konkretnej kopii. Samego RESTORE VERIFYONLY nie traktuję jako pełnej kontroli struktury danych, zgodnie z [dokumentacją Microsoft](https://learn.microsoft.com/en-us/sql/t-sql/statements/restore-statements-verifyonly-transact-sql).

Nie naprawiam bazy automatycznie i nie używam REPAIR_ALLOW_DATA_LOSS. Błąd oznacza nieudaną walidację, a nie zgodę na pominięcie uszkodzenia. Przejściowy komunikat 7929 podczas kończenia odzyskiwania sprawdzam ponownie przez ograniczony czas; trwały błąd nadal przerywa próbę.

## Jak zachowuję odtworzoną bazę po awarii

```powershell
.local/backup-venv/Scripts/python tools/backups/backup.py restore backups/NAZWA.uiwms-backup --key .local/operator.backup-key --expected-id IDENTYFIKATOR_Z_VERIFY --keep
```

Otrzymuję nowy kontener uiwms-restore z losowym identyfikatorem, bazę recovered i oddzielny wolumen załączników. Kontener tworzę bez sieci i portów hosta. Istniejącej bazy nie nadpisuję i nie stosuję WITH REPLACE. Nazwy plików danych i logu przenoszę przez MOVE na nowe ścieżki. Przy błędzie usuwam wyłącznie utworzone zasoby testowe.

W prywatnym katalogu .local/recovery zapisuję raport verification.json. Przy --keep zapisuję także recovery.json z nazwami zasobów i nowym hasłem sa, oryginalną konfigurację oraz efektywne środowisko backendu. Pliki te czytam lokalnie i nie publikuję ich. Do bazy mogę wejść przez docker exec i sqlcmd, korzystając z SQLCMDPASSWORD wewnątrz nowego kontenera.

Przed ponownym udostępnieniem aplikacji przygotowuję nowy login runtime i migratora według [instrukcji bazy](database.md), ponieważ kopia bazy użytkownika nie obejmuje loginów serwera z master. Mapuję je do istniejących użytkowników bazy i zachowuję rolę uiwms_runtime. Dostosowuję przygotowanie kont do bazy recovered; standardowego skryptu dla uiwms nie uruchamiam bez zmiany celu. Nie podłączam backendu jako sa.

Następnie przygotowuję odrębny projekt Compose z odtworzonym wolumenem, nowymi danymi połączenia i APP_BOOTSTRAP_ENABLED=false. Podłączam SQL do prywatnej sieci tego projektu, uzgadniam nazwy i porty, sprawdzam health, logowanie, uprawnienia oraz odczyt dokumentów i plików. Dopiero po sprawdzeniu przełączam ruch użytkowników. Haseł pracowników i przydziałów uprawnień nie zmieniam podczas samego restore. Sesje pamięciowe wymagają ponownego logowania.

Automatyzuję odzyskanie danych do izolowanego środowiska. W panelu i recovery.py automatyzuję także kontrolowane przywrócenie działającej bazy oraz plików z zabezpieczeniem poprzedniego stanu. Podłączenie całkowicie nowego serwera SQL, DNS i HTTPS pozostawiam kontrolowaną operacją operatorską, powiązaną z R02. Nie odtwarzam SQL Agent, loginów z master, kluczy TDE ani zewnętrznych usług. Bazę z TDE odrzucam podczas tworzenia, dopóki nie przygotuję osobnej obsługi certyfikatów.

## Jak ustawiam harmonogram i retencję

W obecnym Compose korzystam z harmonogramu agenta i ustawiam go w panelu. Poniższe zadanie Windows zachowuję jako alternatywę dla wdrożenia bez agenta. Nie uruchamiam obu harmonogramów jednocześnie. Na Windows mogę jawnie zarejestrować zadanie dzienne, przykładowo na 02:00 czasu lokalnego:

```powershell
tools/backups/Register-BackupTask.ps1 -At '02:00' -KeepCount 14 -AllowMaintenance
```

Rejestruję zadanie na bieżącego użytkownika, bez zapisywania jego hasła. Potrzebuję zalogowanego operatora i działającego Docker Desktop. Pominiętej operacji nocnej nie uruchamiam automatycznie w godzinach pracy. Równoległe uruchomienia tego zadania ignoruję. Istniejącego zadania o tej nazwie nie nadpisuję. Dla stale działającego serwera mogę wywoływać cycle z jego harmonogramu, w uzgodnionym oknie serwisowym i z chronionym kluczem.

Zadania Windows nie rejestruję automatycznie. W serwisie backup-agent domyślnie włączam kopię o 00:00 i przerwę do 01:00 w strefie Europe/Warsaw. Ten harmonogram działa po uruchomieniu agenta i prawidłowym przygotowaniu klucza.

Retencję wykonuję po pomyślnym teście nowej kopii. Zachowuję co najmniej dwie, domyślnie czternaście, najnowszych sprawdzonych kopii według daty z uwierzytelnionego manifestu. Przed usunięciem starszej kopii ponownie weryfikuję jej autentyczność i pliki oraz zgodność raportu z hashem archiwum. Kopii bez raportu udanego restore, zmodyfikowanych, wykonanych innym kluczem ani dowiązań nie usuwam automatycznie. Osobne katalogi kopii stosuję dla różnych wdrożeń. Liczbę zachowanych kopii odróżniam od liczby dni, jeśli wykonuję więcej operacji dziennie.

## Jak rozpoznaję awarię operacji

We wrapperze zapisuję .local/backup-status/latest.json i last-success.json. Ostatniego sukcesu nie nadpisuję porażką. Zwracam niezerowy kod wyjścia, więc błąd widzę również w wyniku zadania Harmonogramu zadań. Przerwanie procesu pozostawia status running, który traktuję jako nieukończoną operację. Zewnętrzny monitoring statusu i zbyt starej daty sukcesu powiążę z R02. Na tym etapie nie wysyłam automatycznych e-maili o awarii.

Przy zwykłym wyjątku próbuję przywrócić zapis i backend. Jeżeli przywrócenie zapisu się nie powiedzie, nie uruchamiam backendu na bazie tylko do odczytu. Po twardym przerwaniu procesu lub awarii hosta sprawdzam stan źródłowej bazy, backendu i kontener blokady uiwms-backup-lock. Najpierw potwierdzam, że żaden operator nie tworzy kopii. Dopiero potem przywracam READ_WRITE, uruchamiam wcześniej zatrzymany backend i usuwam konkretny osierocony kontener blokady. Nie obchodzę blokady podczas trwającej operacji. Po takiej awarii wykonuję nowy pełny cykl.

## Jak ograniczam rozmiar bez utraty danych

Korzystam z natywnej kompresji SQL Server i kompresji gzip poziomu 9 przed szyfrowaniem. Kopię wykonuję jako COPY_ONLY, więc nie zmieniam podstawy istniejących kopii różnicowych. Pliki czatu zawierają już deduplikację aplikacyjną, dlatego ten sam współdzielony blob zapisuję w kopii raz, zachowując wszystkie przypisania w SQL. Nazwy i bajty plików oraz ich czas modyfikacji zachowuję. Przy odtwarzaniu przywracam bezpieczne prawa i właściciela UID/GID 10001 wymaganego przez backend.

Nie stosuję stratnej kompresji, konwersji PDF ani usuwania metadanych dokumentów. Każde archiwum pozostaje pełne i samodzielne, aby nie wymagać łańcucha wcześniejszych kopii. Pliki już skompresowane mogą zmniejszyć się nieznacznie. Format szyfrowania ograniczam do pakietu skompresowanego poniżej 64 GiB na pojedynczy nonce; większy pakiet odrzucam zamiast przekraczać limit GCM. Miejsce robocze planuję także na kopię natywną, rozpakowane pliki i odtworzoną bazę. Katalog roboczy chronię uprawnieniami i usuwam po zakończeniu, ale nie deklaruję bezpiecznego wymazania sektorów SSD.

## Jak sprawdzam implementację

```powershell
.local/backup-venv/Scripts/python -m unittest discover -s tools/backups -v
.local/backup-venv/Scripts/python tools/backups/integration.py
```

W testach jednostkowych sprawdzam szyfrowanie, błędny klucz, naruszenie bajtów, manifest, niebezpieczne ścieżki, duplikaty, blokadę i retencję. W teście Docker tworzę wyłącznie sztuczną bazę, stany, wydanie, dokument i plik. Po kopii zmieniam źródło, a następnie potwierdzam odtworzenie wcześniejszych danych i bajtów. Zasoby testu usuwam po zakończeniu. Te sprawdzenia dołączam do CI, a zależność szyfrującą obejmuję Dependabotem.

W lokalnej próbie z 2026-12-13 wykonałem także pełny cykl rzeczywistej bazy aplikacji. Potwierdziłem odtworzenie 82 tabel, zgodność liczników, kontrolę dokumentów, odwołań do załączników i bajtów wolumenu. Oryginalnej bazy nie nadpisałem. Szczegółowe raporty, archiwa i klucz pozostawiłem wyłącznie lokalnie. Wynik zdalnego CI potwierdzę po samodzielnym wysłaniu zmian przez właściciela repozytorium.
