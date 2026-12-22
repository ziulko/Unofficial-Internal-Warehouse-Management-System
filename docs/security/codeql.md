# Analiza kodu przez CodeQL

W [workflow CodeQL](../../.github/workflows/codeql.yml) konfiguruję analizę statyczną backendu Java, frontendu JavaScript/TypeScript oraz skryptów Python, w tym mechanizmu kopii. Korzystam z zestawu security-extended. Nie uruchamiam aplikacji, SQL Server ani odtwarzania danych.

## Jak uruchamiam analizę

Skan konfiguruję dla push do main, pull requestów do main, ręcznego workflow_dispatch oraz wtorków o 05:45 UTC. Harmonogram GitHub może wystartować z opóźnieniem i działa z konfiguracji domyślnej gałęzi. Każdy język uruchamiam w osobnym zadaniu; błąd jednego nie przerywa pozostałych.

Javę 25 kompiluję poleceniem mvn --batch-mode --no-transfer-progress -DskipTests clean package po inicjalizacji CodeQL. Dzięki clean nie korzystam z wcześniej skompilowanych klas, których skaner nie zaobserwował. Testy JUnit wykonuję nadal w osobnym workflow Build and test. Dla JavaScript/TypeScript i Pythona korzystam z build-mode none. Nie instaluję zależności npm ani pip do samej ekstrakcji źródeł.

W [konfiguracji](../../.github/codeql/config.yml) pomijam zależności, wynik budowania, pokrycie testów, lokalne pliki i archiwa kopii. Nie wykluczam kodu testowego ani skryptów administracyjnych. Filtry ścieżek dotyczą języków interpretowanych; dla Javy zakres wyznacza kompilacja Maven.

## Jak odczytuję wynik

Po wysłaniu konfiguracji sprawdzam Actions / CodeQL oraz Security / Code scanning. W podsumowaniu zadania zapisuję analizowany commit, wersję CLI, język, tryb budowania, zestaw zapytań i wynik kroku analizy. Przypinam init i analyze do tego samego commita akcji v4 i używam powiązanego z nim pakietu narzędzi przez tools: linked. Aktualizacje akcji proponuje istniejąca konfiguracja Dependabota.

Poprawne zakończenie zadania oznacza wykonanie i przyjęcie analizy, a nie brak podatności. Zgłoszenia przeglądam osobno: sprawdzam przepływ danych, warunki wywołania i wpływ, poprawiam potwierdzone problemy oraz ponawiam analizę. Przy odrzuceniu zgłoszenia zapisuję przyczynę, uzasadnienie i termin ponownego przeglądu. Błędu kompilacji, ekstrakcji lub publikacji nie traktuję jako czystego wyniku. Nie maskuję niepowodzeń przez continue-on-error.

## Jak przygotowuję repozytorium na GitHub

Korzystam z advanced setup zarządzanego plikiem workflow. Jeśli repozytorium ma włączony default setup CodeQL, przełączam je na advanced setup przed uruchomieniem własnego workflow. Wynik skanu jest dostępny dopiero po wykonaniu zadania na GitHub; lokalna walidacja YAML nie zastępuje analizy CodeQL.

Sprawdzam dostępność code scanning dla repozytorium. GitHub udostępnia tę funkcję w repozytoriach publicznych oraz określonych repozytoriach organizacji z GitHub Code Security. Nie dodaję prywatnego tokenu w celu obejścia braku tej funkcji. Warunki opisuje [dokumentacja GitHub](https://docs.github.com/en/code-security/concepts/code-scanning/codeql/codeql-code-scanning).

Nadaję zadaniu contents: read, actions: read i security-events: write. Nie używam pull_request_target, sekretów wdrożenia ani danych głównej bazy. Wyłączam zachowanie poświadczeń checkout. Raport przesyłam do code scanning; nie publikuję dodatkowo bazy CodeQL, plików debugowania ani surowego SARIF jako artefaktu. Automatyczny GITHUB_TOKEN obsługuje publikację. Przy PR-ach z forków GitHub może wymagać zatwierdzenia uruchomienia.

## Co pozostaje do sprawdzenia

Pierwsze wykonanie i przegląd zgłoszeń pozostawiam jako warunek ukończenia R16 w [roadmapie](../roadmap.md). Po uzyskaniu wyników mogę dodać regułę code scanning blokującą scalanie dla wybranych poziomów ważności. Sam wymóg zielonego zadania CodeQL nie zastępuje tej reguły.

CodeQL nie zastępuje kontroli uprawnień, testów procesów, Gitleaks, analizy zależności ani testów dynamicznych. Obsługę języków sprawdzam w [dokumentacji CodeQL](https://codeql.github.com/docs/codeql-overview/supported-languages-and-frameworks/), a ustawienia akcji w [repozytorium narzędzia](https://github.com/github/codeql-action).
