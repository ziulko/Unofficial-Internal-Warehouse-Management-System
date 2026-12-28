# Automatyczne sprawdzanie zmian i aktualizacje zależności

## Jak sprawdzam sekrety

W [Secret scanning](../.github/workflows/secrets.yml) uruchamiam Gitleaks 8.30.1 na pełnej pobranej historii Git. Skan działa przy pushu do main, dla PR-ów, ręcznie i raz w tygodniu. Weryfikuję sumę kontrolną pobieranego skanera. Zgłoszenie lub błąd narzędzia kończy zadanie niepowodzeniem.

W podsumowaniu Actions pokazuję wersję, commit, zakres i liczbę zgłoszeń. Do artefaktu trafia raport bez wartości sekretów, fragmentów dopasowanego kodu i danych autorów. Przechowuję go przez 7 dni. Przed skanem uruchamiam testy ochrony raportu i obsługi błędów. Szczegóły oraz polecenie lokalne opisuję w [instrukcji Gitleaks](security/gitleaks.md). Konfigurację analizy Java, JavaScript/TypeScript i Python utrzymuję w [workflow CodeQL](../.github/workflows/codeql.yml), a zakres, publikację wyników i pierwszy skan opisuję w [instrukcji SAST](security/codeql.md). W roadmapie pozostawiam weryfikację R16 oraz planowane Trivy R17, ZAP R18 i Dependency-Check R19.

## Jak uruchamiam CI

W pliku [.github/workflows/ci.yml](../.github/workflows/ci.yml) utrzymuję zadania backendu, frontendu, bazy i kopii zapasowych. Uruchamiam je po wysłaniu zmian na main, dla pull requestów oraz ręcznie przez workflow_dispatch. Przed wysłaniem plików sprawdzam konfigurację lokalnie.

| Zadanie | Co sprawdzam |
| --- | --- |
| Backend | W Javie 25 Temurin wykonuję mvn --batch-mode --no-transfer-progress verify. Kompiluję kod, uruchamiam obecne testy JUnit i tworzę paczkę aplikacji. |
| Frontend | W Node.js 24 wykonuję npm ci oraz npm run build. Sprawdzam TypeScript i budowę Vite. |
| Baza | Na oddzielnym SQL Server 2019 wykonuję wszystkie migracje, walidację Flyway oraz invariants.sql i insufficient_stock.sql. |

Plik JAR buduję raz w zadaniu Backend, po testach JUnit. Zapisuję jego SHA-256 i przekazuję pakiet do zadania kopii przez artefakt z nazwą zawierającą commit. Pobieram go z tego samego wykonania workflow i sprawdzam sumę kontrolną przed zbudowaniem obrazu. Przesyłam wyłącznie JAR i plik sumy, bez konfiguracji lokalnej i cache zależności. Artefakt zachowuję przez jeden dzień; po jego wygaśnięciu ponawiam także zadanie Backend.

Do laboratorium kopii buduję cel ci-runtime z backend/Dockerfile, używając katalogu z pobranym JAR-em jako kontekstu budowania. Nie uruchamiam w nim ponownej kompilacji Maven ani pobierania zależności z Maven Central. Standardowe docker compose build nadal kompiluje backend ze źródeł. Przez wspólny etap runtime-base zachowuję ten sam użytkownik, katalogi, etykiety i sposób uruchomienia obu obrazów.

Nie konfiguruję wdrożenia, publikacji obrazów ani tworzenia release. Nadaję tokenowi workflow wyłącznie contents: read i wyłączam zachowanie danych uwierzytelniających po checkout. Nie korzystam z sekretów repozytorium ani głównej bazy. Przerywam starsze wykonanie tego samego PR lub gałęzi, aby ograniczyć powielanie pracy.

W Maven i npm korzystam z cache zależności. Nie zapisuję .env, haseł ani danych użytkowników w artefaktach. W CI nie uruchamiam jeszcze pełnego zestawu scenariuszy HTTP ani testów interfejsu w przeglądarce. W npm test sprawdzam wspólne wyszukiwanie frontendu. Testy komponentów React pozostawiam do rozbudowy. W zadaniu Code style / unused Python code sprawdzam formatowanie Java, TypeScript, JavaScript i Python oraz nieużywane importy i przypisania Python. Polecenia lokalne opisuję w [instrukcji pracy z kodem](code-style.md).

## Jak izoluję test bazy

W integration_operations.py zapisuję ustawienia z wyłączonym harmonogramem przed uruchomieniem agenta laboratorium. Dzięki temu test uruchomiony między 00:00 a 01:00 w Europe/Warsaw nie rozpoczyna dodatkowej nocnej kopii, która mogłaby zablokować logowanie albo ręczne zlecenie. Przerwę techniczną, kopię, odtworzenie i powrót z konsoli uruchamiam w kolejności kontrolowanej przez scenariusz. Działanie harmonogramu zimą i latem sprawdzam w testach jednostkowych.

Przy nieoczekiwanym wyniku logowania wypisuję oczekiwany i otrzymany status HTTP oraz logiczne flagi active i adminAllowed publicznego stanu przerwy. Nie wypisuję hasła, ciasteczek ani treści odpowiedzi. Niedostępny lub niepoprawny stan opisuję jako unknown.

W zadaniu kopii pobieram obraz SQL Server w osobnym kroku z limitem 5 minut. Test integration.py pokazuje etapy tworzenia i odtwarzania kopii oraz sprzątania zasobów. W tym laboratorium ograniczam pojedyncze polecenie do 180 sekund, także przy kopiowaniu plików. Przekroczenie limitu kończy test z nazwą operacji, bez wypisywania jej argumentów i częściowego wyjścia, które mogą zawierać dane dostępowe. Nie zmieniam w ten sposób limitów rzeczywistych kopii operatorskich.

Przy komunikacie The operation was canceled sprawdzam adnotacje i czas wykonania zadania. Odróżniam przekroczenie limitu od anulowania starszego uruchomienia przez cancel-in-progress. Sam komunikat nie wskazuje błędu odtwarzania bazy.

W [.github/scripts/test-database.ps1](../.github/scripts/test-database.ps1) tworzę nowy kontener bez publikowania portu SQL. Generuję losowe hasło, a w GitHub Actions maskuję je w logach. Tworzę wyłącznie uiwms_schema_test wewnątrz tego kontenera. Do inicjalizacji jednorazowego środowiska używam sa; nie traktuję tego jako konfiguracji konta wykonawczego aplikacji.

Odmawiam uruchomienia przy istniejącym kontenerze o tej samej nazwie. W bloku finally usuwam tylko kontener utworzony przez ten skrypt. Po przerwaniu całego runnera polegam również na jego izolacji i usunięciu środowiska przez GitHub.

Lokalnie potrzebuję PowerShell 7, Dockera działającego z kontenerami Linux x64 oraz dostępu do obrazów SQL Server i Flyway:

```powershell
./.github/scripts/test-database.ps1
```

Domyślnie tworzę uiwms-ci-sql. Jeśli potrzebuję innej nazwy, podaję -Container z nazwą rozpoczynającą się od uiwms-ci-. Nie kieruję tego skryptu do istniejącej bazy ani kontenera sqlserver. Przy uruchomieniu obrazu SQL Server akceptuję jego warunki przez ACCEPT_EULA=Y.

## Jak aktualizuję zależności

W [.github/dependabot.yml](../.github/dependabot.yml) konfiguruję sprawdzanie w poniedziałki o 08:00 w strefie Europe/Warsaw. Traktuję tę godzinę jako harmonogram sprawdzania, a nie gwarantowaną chwilę utworzenia PR.

- W /backend sprawdzam Maven.
- W /frontend sprawdzam npm wraz z lockfile. Vite i @vitejs/plugin-react aktualizuję w grupie vite-toolchain, ponieważ ich główne wersje muszą być zgodne. Wykluczam je z ogólnej grupy minor i patch. Pozostałe aktualizacje major przeglądam oddzielnie.
- W obu katalogach aplikacji sprawdzam obrazy bazowe Dockerfile.
- W głównym katalogu sprawdzam wersje GitHub Actions i grupuję ich aktualizacje.

Nie konfiguruję automatycznego scalania. Przeglądam propozycję, wynik CI i zgodność wersji, zanim zatwierdzę aktualizację. Nie traktuję tej konfiguracji jako pełnego audytu podatności. Wersję obrazu Flyway wpisaną w skrypcie PowerShell aktualizuję osobno, ponieważ konfiguracja Docker Dependabota obejmuje Dockerfile.

Wyniki sprawdzam w zakładkach Actions i Pull requests. Workflow i konfigurację Dependabota utrzymuję w domyślnej gałęzi repozytorium.

## Jak zweryfikowałem konfigurację lokalnie

W dniu 2026-12-02 potwierdziłem Maven verify z czterema testami JUnit, budowę frontendu i poprawną składnię workflow przez actionlint oraz zgodność konfiguracji Dependabota ze schematem JSON. Na pustym SQL Server wykonałem 33 migracje, walidację i oba skrypty SQL. Poprawiłem dane starego scenariusza invariants.sql do obecnej kontroli zatrudnienia, zakresu działu i ograniczonego administratora, zachowując sprawdzanie odmów dostępu.

Pozostałe przygotowanie wdrożenia utrzymuję w [roadmapie](roadmap.md). Opis opcji znajduję w dokumentacji [GitHub Actions](https://docs.github.com/en/actions/writing-workflows/workflow-syntax-for-github-actions) i [Dependabot](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference).

Rejestr zdarzeń bezpieczeństwa i odtwarzalne laboratorium opisuję w [dokumentacji bezpieczeństwa](security/README.md). Nowe testy JUnit i V35 obejmuję istniejącymi zadaniami CI. Pełne laboratorium HTTP i Nginx uruchamiam lokalnie przez Invoke-SecurityLab.ps1; nie uruchamiam go jeszcze w GitHub Actions.

## Jak utrzymuję zgodność konfiguracji TypeScript

Alias @/* kieruję przez paths na ./src/*, a w Vite zachowuję odpowiadający mu alias @. Nie potrzebuję do tego baseUrl, ponieważ ścieżkę podaję względem tsconfig.json. Zasady rozwiązywania opisuje [dokumentacja TypeScript](https://www.typescriptlang.org/docs/handbook/modules/reference#paths).

W dniu 2026-12-06 usunąłem baseUrl po błędzie TS5102 w sprawdzeniach aktualizacji Dependabota. Sprawdziłem pełne npm run build w Node.js 24 z TypeScript 5.9.3, 6.0.3 i 7.0.2. Dodatkowe wersje instalowałem wyłącznie w osobnych etapach Dockera, bez zapisywania ich do package.json ani package-lock.json projektu. Nie traktuję tego jako sprawdzenia wszystkich pozostałych zmian konkretnego PR.

Po wysłaniu poprawki na main aktualizuję gałąź propozycji Dependabota, aby objęła poprawiony tsconfig.json. Dopiero wtedy ponownie oceniam wynik Actions i zgodność całego PR. Nie scalam propozycji z nieudanym sprawdzeniem budowania.
