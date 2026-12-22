# Skanowanie sekretów przez Gitleaks

Korzystam z Gitleaks 8.30.1 w [osobnym workflow](../../.github/workflows/secrets.yml). Skanuję pełną historię dostępną po pobraniu repozytorium, w tym gałęzie i tagi pobrane przez checkout. Pozostawiam domyślne reguły narzędzia, bez baseline i zbiorczego wykluczania testów.

## Jak uruchamiam skan

Workflow uruchamiam przy pushu do main, dla pull requestów, ręcznie przez workflow_dispatch oraz w poniedziałki o 05:30 UTC. Pobieram historię przez fetch-depth: 0. Nie zapisuję poświadczeń checkout w konfiguracji Git.

Przypinam wersję binarnego skanera i SHA-256 archiwum Linux x64. Przed rozpakowaniem sprawdzam sumę kontrolną. Akcje checkout i upload-artifact wskazuję przez pełne identyfikatory commitów. Skan nie wymaga hasła SQL, klucza kopii ani dodatkowego tokenu lub licencji akcji Gitleaks.

Znaleziony sekret powoduje niepowodzenie zadania. Błąd pobierania, uruchomienia lub raportu także kończy kontrolę błędem. Nie zamieniam awarii skanera na wynik bez zgłoszeń.

Lokalnie instaluję tę samą wersję z [oficjalnego wydania](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1), sprawdzam sumę kontrolną i uruchamiam z katalogu projektu:

```powershell
gitleaks version
gitleaks git . --log-opts=--all --redact=100 --no-banner
```

Jeżeli skanera nie dodałem do PATH, zamiast gitleaks podaję ścieżkę do pobranego pliku wykonywalnego. Dla porównywalnego wyniku sprawdzam, jakie gałęzie i tagi mam dostępne lokalnie.

## Gdzie sprawdzam wynik

W Actions otwieram Secret scanning i zadanie Gitleaks / full history. W podsumowaniu odczytuję wersję narzędzia, commit, zakres oraz liczbę zgłoszeń. Raport JSON pobieram z artefaktu gitleaks przypisanego do danego wykonania. Przechowuję go przez 7 dni.

Włączam redagowanie wartości przez --redact=100. Przed wysłaniem artefaktu dodatkowo tworzę raport zawierający tylko identyfikatory reguł, ścieżki, numery linii i commity. Pomijam wartości sekretów, dopasowane fragmenty kodu oraz nazwiska i adresy autorów. Do podsumowania wpisuję wyłącznie liczbę zgłoszeń i stałe metadane skanu. Surowego raportu nie publikuję jako artefaktu.

Gdy skan wykryje problem, najpierw sprawdzam zgłoszenie lokalnie. Rzeczywiste poświadczenie unieważniam lub zmieniam i usuwam z kodu. Dopiero potem oceniam potrzebę poprawienia historii. Ewentualny wyjątek ograniczę do potwierdzonego przypadku testowego i opiszę jego powód.

## Co obejmuje kontrola

Sprawdzam zawartość commitów osiągalnych z pobranych referencji Git. Nie skanuję tym workflow lokalnego .env, danych kontenerów, kopii zapasowych ani prywatnych plików pomijanych przez Git. Te zasoby przechowuję osobno.

Gitleaks wykrywa wzorce sekretów. Nie zastępuje przeglądu uprawnień, audytu aplikacji ani kontroli prywatnych adresów e-mail w historii i PR-ach. Wynik bez zgłoszeń dotyczy konkretnego zakresu i zestawu reguł.

Analizę statyczną konfiguruję w [CodeQL](codeql.md), a pierwszy skan i przegląd wyników pozostawiam w R16 [roadmapy](../roadmap.md). Kolejno planuję Trivy w R17, OWASP ZAP w R18 i Dependency-Check w R19.
