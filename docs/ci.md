# Automatyczne sprawdzanie zmian i aktualizacje zależności

## Jak uruchamiam CI

W pliku [.github/workflows/ci.yml](../.github/workflows/ci.yml) utrzymuję trzy niezależne zadania. Uruchamiam je po wysłaniu zmian na main, dla pull requestów oraz ręcznie przez workflow_dispatch. Przed wysłaniem plików sprawdzam konfigurację lokalnie. Wynik pierwszego wykonania na GitHub potwierdzę dopiero po publikacji tego commita.

| Zadanie | Co sprawdzam |
| --- | --- |
| Backend | W Javie 25 Temurin wykonuję mvn --batch-mode --no-transfer-progress verify. Kompiluję kod, uruchamiam obecne testy JUnit i tworzę paczkę aplikacji. |
| Frontend | W Node.js 24 wykonuję npm ci oraz npm run build. Sprawdzam TypeScript i budowę Vite. |
| Baza | Na oddzielnym SQL Server 2019 wykonuję wszystkie migracje, walidację Flyway oraz invariants.sql i insufficient_stock.sql. |

Nie konfiguruję wdrożenia, publikacji obrazów ani tworzenia release. Nadaję tokenowi workflow wyłącznie contents: read i wyłączam zachowanie danych uwierzytelniających po checkout. Nie korzystam z sekretów repozytorium ani głównej bazy. Przerywam starsze wykonanie tego samego PR lub gałęzi, aby ograniczyć powielanie pracy.

W Maven i npm korzystam z cache zależności. Nie zapisuję .env, haseł ani danych użytkowników w artefaktach. W CI nie uruchamiam jeszcze pełnego zestawu scenariuszy HTTP ani testów interfejsu w przeglądarce. Nie deklaruję testów jednostkowych frontendu, ponieważ nie mam jeszcze takiego zestawu.

## Jak izoluję test bazy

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
- W /frontend sprawdzam npm wraz z lockfile. Łączę aktualizacje minor i patch w grupę, a major pozostawiam do osobnego przeglądu.
- W obu katalogach aplikacji sprawdzam obrazy bazowe Dockerfile.
- W głównym katalogu sprawdzam wersje GitHub Actions i grupuję ich aktualizacje.

Nie konfiguruję automatycznego scalania. Przeglądam propozycję, wynik CI i zgodność wersji, zanim zatwierdzę aktualizację. Nie traktuję tej konfiguracji jako pełnego audytu podatności. Wersję obrazu Flyway wpisaną w skrypcie PowerShell aktualizuję osobno, ponieważ konfiguracja Docker Dependabota obejmuje Dockerfile.

Po wysłaniu plików do domyślnej gałęzi sprawdzam zakładki Actions i Pull requests. Jeżeli repozytorium ma wyłączone Actions, włączam je w ustawieniach. Bez opublikowania konfiguracji nie oczekuję jeszcze zdalnych wykonań ani propozycji Dependabota.

## Jak zweryfikowałem konfigurację lokalnie

W dniu 2026-12-02 potwierdziłem Maven verify z czterema testami JUnit, budowę frontendu i poprawną składnię workflow przez actionlint oraz zgodność konfiguracji Dependabota ze schematem JSON. Na pustym SQL Server wykonałem 33 migracje, walidację i oba skrypty SQL. Poprawiłem dane starego scenariusza invariants.sql do obecnej kontroli zatrudnienia, zakresu działu i ograniczonego administratora, zachowując sprawdzanie odmów dostępu.

Pozostałe przygotowanie wdrożenia utrzymuję w [roadmapie](roadmap.md). Dokumentację opcji utrzymują [GitHub Actions](https://docs.github.com/en/actions/writing-workflows/workflow-syntax-for-github-actions) i [Dependabot](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference).

Rejestr zdarzeń bezpieczeństwa i odtwarzalne laboratorium opisuję w [dokumentacji bezpieczeństwa](security/README.md). Nowe testy JUnit i V35 obejmuję istniejącymi zadaniami CI. Pełne laboratorium HTTP i Nginx uruchamiam lokalnie przez Invoke-SecurityLab.ps1; nie deklaruję jeszcze jego wykonania w GitHub Actions.

## Jak utrzymuję zgodność konfiguracji TypeScript

Alias @/* kieruję przez paths na ./src/*, a w Vite zachowuję odpowiadający mu alias @. Nie potrzebuję do tego baseUrl, ponieważ ścieżkę podaję względem tsconfig.json. Zasady rozwiązywania opisuje [dokumentacja TypeScript](https://www.typescriptlang.org/docs/handbook/modules/reference#paths).

W dniu 2026-12-06 usunąłem baseUrl po błędzie TS5102 w sprawdzeniach aktualizacji Dependabota. Sprawdziłem pełne npm run build w Node.js 24 z TypeScript 5.9.3, 6.0.3 i 7.0.2. Dodatkowe wersje instalowałem wyłącznie w osobnych etapach Dockera, bez zapisywania ich do package.json ani package-lock.json projektu. Nie traktuję tego jako sprawdzenia wszystkich pozostałych zmian konkretnego PR.

Po wysłaniu poprawki na main aktualizuję gałąź propozycji Dependabota, aby objęła poprawiony tsconfig.json. Dopiero wtedy ponownie oceniam wynik Actions i zgodność całego PR. Nie scalam propozycji z nieudanym sprawdzeniem budowania.
