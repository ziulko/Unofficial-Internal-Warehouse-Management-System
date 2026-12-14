# Panel kopii i odzyskiwania

Data aktualizacji: 2026-12-13.

## Jak uruchamiam obsługę panelu

W Administracji wybieram sekcję Kopie i odzyskiwanie. Udostępniam trzy obszary: Archiwa, Harmonogram oraz Operacje i plan awaryjny. W archiwach widzę datę, autora, identyfikator, rozmiar, wynik walidacji i datę pełnej próby odtworzenia. Zaznaczam jedną kopię i wybieram walidację albo odtwarzanie.

Przed pierwszym uruchomieniem przygotowuję prywatny plik .env według [instrukcji bazy](database.md), a klucz według [instrukcji kopii](backups.md). Istniejącego klucza nie generuję ponownie. Dla nowego stanowiska wykonuję:

```powershell
python -m venv .local/backup-venv
.local/backup-venv/Scripts/python -m pip install -r tools/backups/requirements.txt
.local/backup-venv/Scripts/python tools/backups/backup.py keygen --key .local/operator.backup-key
docker compose up -d --build
```

W Compose uruchamiam osobny serwis backup-agent. Dostęp do Docker socket, klucza i zaszyfrowanych plików przekazuję wyłącznie temu agentowi. Backendowi udostępniam katalog zleceń i statusów. Agent nie wystawia portu HTTP. Do Nginx udostępniam wyłącznie publiczny komunikat przerwy. W kontenerze agenta korzystam z Pythona i Docker CLI, więc backend nie potrzebuje tych narzędzi.

Sprawdzam dostępność agenta w panelu. Brak lub nieprawidłowy klucz uniemożliwia start agenta przed rozpoczęciem przerwy. Wtedy sprawdzam konfigurację i docker compose logs backup-agent. Klucz oraz archiwa zachowuję także poza komputerem. Ustawień prywatnych i raportów nie publikuję.

## Jak nadaję uprawnienia

Jako właściciel w Administracji, w Uprawnieniach kont, zaznaczam osobno:

| Uprawnienie | Co udostępniam |
| --- | --- |
| Podgląd kopii | Listę archiwów, wyniki i historię operacji. |
| Tworzenie i walidacja kopii | Ręczną kopię oraz pełne sprawdzenie wybranego archiwum. |
| Odtwarzanie danych | Kontrolowaną wymianę bazy i załączników. |
| Harmonogram kopii | Godzinę, retencję i jednorazowe odroczenie. |
| Dostęp podczas przerwy | Ponowne logowanie po zakończeniu operacji, w pozostałej części przerwy. |

Administratorowi nie nadaję tych nowych praw automatycznie. Właściciel ma dostęp z racji swojej funkcji. Dla obsługi panelu nadaję również podgląd kopii. Uprawnień nie deleguję szefom działów ani stanowiskom. Po zmianie praw wymagam ponownego logowania administratora.

Każdą operację potwierdzam bieżącym hasłem i zaznaczeniem zgody. Przy odtwarzaniu dodatkowo przepisuję ODTWORZ i pełny identyfikator wybranej kopii. Hasła nie umieszczam w zleceniu dla agenta ani historii. Kontrolę praw wykonuję po stronie serwera, niezależnie od widoczności przycisku. Zlecenia i zmiany konfiguracji zapisuję w audycie. Historię ostatnich 100 operacji przechowuję także poza bazą, aby zachować wynik i autora po jej odtworzeniu.

## Jak planuję przerwę techniczną

Domyślnie włączam kopię codziennie o 00:00 w strefie Europe/Warsaw i utrzymuję przerwę przez co najmniej 60 minut. W panelu wybieram inną godzinę, przerwę 60-240 minut i retencję 2-365 sprawdzonych kopii. Włączając agenta, aktywuję ten harmonogram. Nie rejestruję dodatkowo starego zadania Windows z R01. Jeżeli wcześniej je uruchomiłem samodzielnie, wyłączam je przed korzystaniem z harmonogramu agenta.

Przy rozpoczęciu operacji zmieniam identyfikator okresu sesji. Odbieram ważność wszystkim wcześniejszym sesjom, również tym z nieaktywnych kart przeglądarki. Interfejs sprawdza sesję co 15 sekund, a każdą chronioną operację sprawdzam na serwerze. W czasie zbierania danych zatrzymuję backend i blokuję logowanie wszystkich kont. Nginx nadal udostępnia ekran logowania i komunikat przerwy.

Po pomyślnym wykonaniu kopii i jej pełnej walidacji ponownie dopuszczam logowanie właściciela oraz administratorów z prawem dostępu podczas przerwy. Pozostałe konta pozostają zablokowane do końca godziny. Nawet przy kopii zakończonej o 00:05 utrzymuję przerwę do 01:00. Jeżeli operacja trwa dłużej, czekam na jej zakończenie. Po błędzie lub przerwaniu agenta nie zwalniam blokady automatycznie; najpierw sprawdzam stan danych i usług z konsoli.

Przy ręcznej kopii poza planowanym oknem utrzymuję blokadę na czas operacji. Samą walidację wykonuję w izolacji bez wyłączania bieżącej aplikacji. Bieżące ustawienia i pełny stan operacji odczytuję z plików w .local/backup-control. Awaria bazy nie usuwa tych plików.

Wybierając odroczenie, pomijam najbliższy termin i wykonuję kopię kolejnej nocy. Ten sam termin odraczam tylko raz. Przy ustawieniu 00:00 zachowuję tym samym przesunięcie o 24 godziny. Kolejne terminy pozostawiam bez zmian. Godzinę interpretuję lokalnie według Europe/Warsaw, również po zmianie czasu letniego i zimowego. Po uruchomieniu komputera w ciągu dnia nie wykonuję zaległej nocnej przerwy. Jeżeli agent uruchomi się jeszcze w planowanym oknie, może wykonać kopię w pozostałej części tego okna.

## Jak odtwarzam dane z panelu

1. Wybieram archiwum i sprawdzam datę, autora, bazę oraz walidację.
2. Potwierdzam operację hasłem oraz identyfikatorem kopii.
3. Agent ponownie sprawdza wybraną kopię i wykonuje odtworzenie w osobnym SQL Server oraz wolumenie.
4. Tworzę świeżą kopię obecnych danych. Zatrzymuję backend, zachowuję jego obecny wolumen w osobnym wolumenie i zapisuję dziennik odzyskiwania.
5. Zmieniam nazwę dotychczasowej bazy na nazwę z przyrostkiem previous. Odtwarzam wybraną kopię pod dotychczasową nazwą bazy, do nowych plików danych i logu. Zachowuję źródłowy SQL Server i istniejące loginy.
6. Mapuję aktualne loginy runtime i migratora do odtworzonej bazy. Konto runtime pozostawiam w roli uiwms_runtime. Aktualnych haseł SQL nie zastępuję starymi wartościami z archiwum.
7. Przywracam pliki, uruchamiam ten sam backend i sprawdzam health. Przy starszej bazie backend wykonuje dostępne migracje. Po sukcesie zapisuję wynik w panelu.

Jeżeli przełączenie nie powiedzie się, próbuję automatycznie wrócić do zachowanej bazy i wolumenu. W razie niepowodzenia tego powrotu utrzymuję blokadę i korzystam z dziennika. Nie naprawiam danych przez REPAIR_ALLOW_DATA_LOSS i nie usuwam poprzedniej bazy. Bazę sprzed przełączenia, wolumen awaryjny i świeżą kopię bezpieczeństwa zachowuję do sprawdzenia przez operatora. Nie obejmuję ich automatycznym usuwaniem zasobów Docker. Ich późniejsze usunięcie wykonuję świadomie po potwierdzeniu poprawności odzyskiwania.

Nie uruchamiam równoczesnych operacji na tej samej bazie. Zlecenia publikuję atomowo, blokuję drugie zlecenie podczas pracy i korzystam z blokady źródła także przy poleceniach konsolowych.

## Plan B: działam z konsoli

Potrzebuję działającego Dockera, obrazu uiwms-backup-agent, pliku .env i klucza. Panel i logowanie do aplikacji nie są wymagane. W katalogu repozytorium zatrzymuję agenta przed ręczną operacją, aby nie konkurować z harmonogramem:

```powershell
docker compose stop backup-agent
docker compose run --rm --no-deps backup-agent python tools/backups/backup.py verify /app/backups/NAZWA.uiwms-backup --key /app/.local/operator.backup-key
```

Z wyniku odczytuję identyfikator, datę i autora. Wskazuję konkretny plik oraz przepisuję identyfikator:

```powershell
docker compose run --rm --no-deps backup-agent python tools/backups/recovery.py restore --archive /app/backups/NAZWA.uiwms-backup --expected-id IDENTYFIKATOR --confirm "ODTWORZ IDENTYFIKATOR"
```

Poleceniem odtwarzam bazę i pliki, sprawdzam uruchomienie backendu oraz zachowuję poprzedni stan. Jeżeli chcę najpierw sprawdzić dane bez uruchamiania aplikacji, dodaję --offline. Po tej operacji backend pozostaje zatrzymany, a komunikat przerwy aktywny. Następnie uruchamiam backend i po kontroli zwalniam dostęp.

Aby cofnąć ostatnie odtwarzanie, odczytuję nazwę dziennika z .local/backup-control/last-recovery.json i wykonuję:

```powershell
docker compose run --rm --no-deps backup-agent python tools/backups/recovery.py rollback --journal /control/recovery-IDENTYFIKATOR.json --confirm "COFNIJ ODTWARZANIE"
```

Tym poleceniem wracam do bazy i plików sprzed przełączenia. Odtworzoną wcześniej bazę również zachowuję pod inną nazwą. Dziennik weryfikuję przez identyfikator poprzedniej bazy, więc nie podmieniam niepowiązanej bazy pod podobną nazwą. Po twardym przerwaniu operacji sprawdzam także dziennik konkretnej operacji, jeśli ostatni sukces nie zdążył trafić do last-recovery.json.

Po sprawdzeniu spójności i uruchomieniu usług przywracam dostęp:

```powershell
docker compose run --rm --no-deps backup-agent python tools/backups/recovery.py release --confirm "PRZYWROC DOSTEP"
docker compose up -d backup-agent
```

Przed zwolnieniem blokady sprawdzam dostępność backendu i zapis do właściwej bazy. Osieroconą blokadę źródła lub kolejki usuwam dopiero po potwierdzeniu, że nie działa żadna operacja. Instrukcję rozpoznania blokady opisuję również w [podstawowej dokumentacji kopii](backups.md).

Gdy sam źródłowy SQL Server jest niedostępny albo jego bazy nie mogę już odczytać, korzystam z niezależnego od źródła odtwarzania:

```powershell
docker compose run --rm --no-deps backup-agent python tools/backups/backup.py restore /app/backups/NAZWA.uiwms-backup --key /app/.local/operator.backup-key --expected-id IDENTYFIKATOR --keep
```

Otrzymuję nowy izolowany serwer i wolumen. Przygotowanie loginów i podłączenie wdrożenia do tego serwera wykonuję według instrukcji podstawowego odzyskiwania. Odtwarzam dane oraz ich przypisania. Wersję obrazu aplikacji sprawdzam osobno na podstawie metadanych i zgodności migracji.

## Jak sprawdzam rozwiązanie

Wykonuję testy Python, testy JUnit filtra przerwy oraz pełny test aplikacji na odrębnych zasobach:

```powershell
.local/backup-venv/Scripts/python -m unittest discover -s tools/backups -v
docker compose build backend frontend backup-agent
.local/backup-venv/Scripts/python tools/backups/integration_operations.py
```

W laboratorium korzystam wyłącznie z losowych danych dostępowych i nowej bazy. Sprawdzam brak domyślnych praw administratora, błędne hasło potwierdzenia, kolejkę, wylogowanie, blokadę zwykłego pracownika, dostęp właściciela po kopii, utworzenie archiwum, odtworzenie oraz powrót z konsoli. Głównej bazy nie cofam podczas testów.
