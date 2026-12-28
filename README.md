# Unofficial Internal Warehouse Management System

[Polski](README.md) | [English](README.en.md)

**Magazyn, pracownicy i współpraca w jednej aplikacji.**

Rozwijam wewnętrzny system, który łączy przepływ materiałów i narzędzi z organizacją firmy. W jednym miejscu obsługuję dostawy, wydania, zwroty, zamówienia, pracowników, rozmowy i terminy. Projekt rozpocząłem jako nieoficjalne narzędzie używane w pracy. Mam zgodę na pokazanie go w CV.

[Możliwości](#możliwości) | [Przykład pracy](#przykład-pracy) | [Galeria](#galeria) | [Technologie](#technologie) | [Uruchomienie](#uruchomienie) | [Roadmapa](docs/roadmap.md) | [Dokumentacja](#dokumentacja)

## Możliwości

Buduję system dla kilku współpracujących działów, zamiast oddzielnych rejestrów i arkuszy. Dane magazynowe wiążę z konkretnym miejscem, pracownikiem i dokumentem. Dostęp do informacji kontroluję według roli i przyznanych praw.

| Obszar | Co w nim udostępniam |
| --- | --- |
| Magazyn | Materiały i narzędzia, warianty produktów, jednostki, przeliczniki, hale, sektory i stany minimalne |
| Przyjęcia i wydania | Wielopozycyjne dokumenty, częściowe dostawy, historię ruchów i ochronę przed podwójnym zapisem |
| Narzędzia | Konkretne urządzenia z numerami seryjnymi, wyposażenie zestawów, wydania pracownikom i rozliczenia zwrotów |
| Zamówienia | Zakupy działowe, limity, wskazane osoby zatwierdzające i rozliczanie dostaw we właściwym magazynie |
| Pracownicy | Profile, umowy, stawki, awanse, zmiany działów, przerwy w zatrudnieniu i historię zmian |
| Organizacja | Właściciela, zarząd, szefów działów, liderów oraz grupy projektowe i zespołowe |
| Uprawnienia | Oddzielne prawa kont administratorów, pule działowe, przywileje stanowisk i zatwierdzenia dostępu |
| Komunikacja | Prywatne rozmowy, czaty grupowe, załączniki z deduplikacją zawartości, zakładki i konfigurowalny czas przechowywania |
| Kalendarz | Tydzień z godzinami, szczegóły wydarzenia, uczestników i wykrywanie kolizji |
| Faktury PDF | Wgrywanie, sprawdzanie formatu, wyszukiwanie dokumentów i podgląd bez zewnętrznego czytnika |
| Pulpit | Kafelki wiadomości, powiadomień, magazynu i kalendarza, z układem zapisywanym dla konta |

### Co wyróżnia mój sposób obsługi magazynu

- Każdy wariant produktu opisuję osobnym SKU. Rozróżniam na przykład kolor płyty GK, przeznaczenie wkrętu, markę narzędzia i rodzaj zasilania.
- Ilości zapisuję z jednostką i przelicznikami opakowań. Nie sumuję kilogramów, sztuk i litrów jako jednej wartości.
- Każde urządzenie śledzę osobno. Przy wydaniu zapisuję faktycznie przekazane elementy zestawu, a przy zwrocie porównuję je z tą listą.
- Niekompletny zwrot mogę przyjąć fizycznie i oznaczyć do sprawdzenia. Uzupełnienia oraz wymiany zapisuję w historii urządzenia.
- Dostawę rozliczam z zamówieniami właściwego magazynu. Zwrot nadwyżki z budowy traktuję jako osobną operację.
- Z listy osób z niezwróconymi narzędziami wysyłam przypomnienia. Każdy odbiorca dostaje wyłącznie informacje o swoich wydaniach.

## Przykład pracy

Tak łączę poszczególne moduły w codziennym procesie:

1. Przygotowuję dział, stanowiska i pulę przywilejów. Jako właściciel oddzielnie ustalam techniczne prawa administratorów.
2. Dodaję pracownika, jego umowę i opcjonalne konto logowania. Szef działu dostaje powiadomienie o prawach oczekujących na zatwierdzenie.
3. Rejestruję produkt, wariant, jednostkę i miejsce składowania. Ustawiam minimum, jeśli chcę monitorować braki.
4. Składam zamówienie. Decyzję podejmuje osoba z księgowości wskazana w odpowiedniej regule.
5. Przyjmuję faktycznie dostarczony towar. Rozliczam częściowe ilości i kolejne zamówienia, zachowując dokument przyjęcia.
6. Wydaję materiały i konkretne narzędzia pracownikowi. Zapisuję elementy zestawu, datę, odbiorcę i cel wydania.
7. Przy zwrocie rozliczam urządzenie oraz wyposażenie. Braki i wymiany pozostawiam w historii, a w razie potrzeby wysyłam przypomnienie.
8. Na pulpicie sprawdzam aktualne wiadomości, powiadomienia, stany i najbliższe wydarzenie.

## Galeria

Zrzuty wykonałem w działającej aplikacji na osobnej bazie demonstracyjnej. Widoczne osoby, rozmowy, produkty i wydarzenia są fikcyjne. Po rozwinięciu sekcji pokazuję pełny widok.

<details>
<summary><strong>Pulpit i najważniejsze informacje</strong></summary>

Na pulpicie łączę powiadomienia, rozmowy, stan magazynu i kalendarz. Układ kafelków zmieniam w Moim profilu i zapisuję osobno dla każdego konta.

![Pulpit z powiadomieniem o oczekujących prawach, materiałami, wiadomościami i najbliższym wydarzeniem](docs/images/dashboard.jpg)

</details>

<details>
<summary><strong>Magazyn, lokalizacje i dostępne ilości</strong></summary>

Wybieram halę i sektor, filtruję produkty i sprawdzam dostępne ilości. Z tego widoku przechodzę do zbiorowego przyjęcia, wydania, dokumentów i historii.

![Magazyn z wyborem hali i sektora, filtrami oraz stanami demonstracyjnych płyt GK i wkrętów](docs/images/warehouse.jpg)

</details>

<details>
<summary><strong>Profil pracownika</strong></summary>

W karcie pracownika rozdzielam informacje, zatrudnienie, wydane narzędzia, zespół, konto i historię. Dane i przyciski edycji pokazuję zgodnie z uprawnieniami.

![Profil fikcyjnego pracownika z kartą użytkownika, statusem zatwierdzenia praw i nawigacją po sekcjach](docs/images/employee-profile.jpg)

</details>

<details>
<summary><strong>Mój dział, stanowiska i zespół</strong></summary>

W Moim dziale pokazuję zespół, stanowiska i pulę praw. Uprawnionej osobie pozwalam zmieniać ustawienia i zatwierdzać dostęp w przyznanym zakresie.

![Widok działu Magazyn z podsumowaniem zespołu, stanowiskami i informacją o prawach oczekujących na zatwierdzenie](docs/images/department.jpg)

</details>

<details>
<summary><strong>Komunikator</strong></summary>

Udostępniam listę własnych rozmów i grup. Ważną wiadomość zachowuję zakładką. Obsługuję załączniki do 10 MB oraz ograniczam długość wiadomości i czas przechowywania.

![Prywatna rozmowa o dostawie materiałów z zaznaczoną zapisaną wiadomością](docs/images/messenger.jpg)

</details>

<details>
<summary><strong>Kalendarz tygodniowy</strong></summary>

W tygodniu widzę wydarzenia na osi godzin. Po wybraniu spotkania pokazuję pełny opis, miejsce i uczestników. Przy tworzeniu sprawdzam zajętość osób.

![Kalendarz z przykładowymi dostawami i odprawą magazynu oraz panelem szczegółów wydarzenia](docs/images/calendar.jpg)

</details>

<details>
<summary><strong>Panel uprawnień właściciela</strong></summary>

Jako właściciel osobno decyduję, czy administrator może dodawać pracowników, edytować dane, zmieniać wynagrodzenia i resetować hasła. Dodatkowo ustawiam podgląd danych i tworzenie kont logowania.

![Panel właściciela z osobnymi przełącznikami technicznych uprawnień administratora](docs/images/account-permissions.jpg)

</details>

Identyczne załączniki czatu przechowuję w jednej kopii po sprawdzeniu SHA-256, rozmiaru i wszystkich bajtów. Zachowuję osobne nazwy oraz dostęp przez każdą wiadomość. Plik usuwam dopiero po usunięciu ostatniego przypisania. Szczegóły opisuję w [dokumentacji komunikatora](docs/messaging.md).

## Jak chronię dane i dostęp

Rozdzielam trzy pojęcia: funkcję w firmie, stanowisko w dziale i techniczną rolę konta. Sam tytuł stanowiska nie daje praw administratora.

- Właścicielowi pozostawiam decyzje o zarządzie i konfigurację praw administratorów.
- Szefowi działu pozwalam delegować wyłącznie przyznaną pulę praw.
- Nowe przypisanie stanowiska pozostawiam do zatwierdzenia. Zmiana działu lub stanowiska wymaga ponownej zgody.
- Wynagrodzenia, reset haseł, dodawanie osób i edycję danych kontroluję osobno.
- Hasła zapisuję jako hashe BCrypt. Przy resecie i zmianie uprawnień unieważniam wcześniejsze sesje.
- Sprawdzam dostęp w API, również do cudzych profili, rozmów, plików i lokalizacji.
- Przy istotnych zmianach zapisuję autora, czas i historię. Wersją rekordu chronię zapis przed nadpisaniem zmian z drugiego okna.
- Operacje magazynowe zapisuję w transakcjach. Ponowienia rozpoznaję po identyfikatorach żądań.

## Bezpieczeństwo i analiza zdarzeń

Rejestruję logowania, odmowy dostępu, odrzucone żądania, konflikty i błędy serwera. Łączę rekordy aplikacji i Nginx identyfikatorem żądania. Dane przechowuję w bezpiecznym formacie JSON i osobnym rejestrze SQL, z ograniczonym dostępem i retencją. Nie zapisuję haseł, tokenów ani treści formularzy w tych rekordach.

Model zagrożeń, procedury analizy incydentów, diagnostykę sieci i odtwarzalne testy opisuję w [dokumentacji bezpieczeństwa](docs/security/README.md). Przez jeden skrypt uruchamiam osobne laboratorium na fikcyjnych danych. Integracje SIEM, EDR, SOAR, AV i VPN pozostawiam jako dalsze prace; nie przedstawiam ich jako wdrożonych funkcji.

## Technologie

| Warstwa | Czego używam |
| --- | --- |
| Backend | Java 25, Spring Boot, Spring Security |
| Frontend | React, TypeScript, Vite, Tailwind CSS i współdzielone komponenty UI |
| Baza danych | Microsoft SQL Server 2019 |
| Dostęp do danych | JdbcTemplate, procedury SQL i zależności JPA/Hibernate |
| Migracje | Flyway |
| Dokumenty PDF | Apache PDFBox i PDF.js |
| Uruchomienie | Docker Compose i Nginx |
| Weryfikacja | JUnit, testy HTTP i SQL, kontrola interfejsu w przeglądarce |

Szczegóły zależności utrzymuję w [pom.xml](backend/pom.xml) i [package.json](frontend/package.json). Opis granic modułów zapisuję w [architekturze](docs/architecture.md).

## Uruchomienie

Do uruchomienia kontenerowego potrzebuję Dockera z Compose oraz dostępnego SQL Server 2019. Bazę i konta przygotowuję według [instrukcji bazy](docs/database.md). SQL Server uruchamiam osobno.

### 1. Przygotowuję ustawienia

Jeżeli korzystam z lokalnych skryptów opisanych w instrukcji bazy, używam wygenerowanego .env. Poniższe kopiowanie wykonuję wyłącznie przy ręcznie przygotowanej bazie i kontach:

```powershell
Copy-Item .env.example .env
```

W lokalnym .env uzupełniam:

| Zmienna | Co ustawiam |
| --- | --- |
| DATABASE_URL | Połączenie JDBC z właściwą instancją i bazą SQL Server |
| DATABASE_USER i DATABASE_PASSWORD | Konto wykonawcze aplikacji |
| MIGRATION_USER i MIGRATION_PASSWORD | Konto do migracji schematu |
| APP_ADMIN_PASSWORD | Hasło pierwszego administratora, tworzonego tylko przy braku kont innych niż systemowe echo |

Istniejącego .env nie nadpisuję. Hasła i lokalne dane dostępowe pozostawiam poza repozytorium.

### 2. Uruchamiam aplikację

Przed pierwszym startem agenta przygotowuję klucz kopii. Do tego jednorazowego kroku potrzebuję Pythona 3.11 lub nowszego. Istniejącego klucza nie zastępuję i przechowuję jego bezpieczną kopię poza komputerem:

```powershell
if (-not (Test-Path .local/operator.backup-key -PathType Leaf)) {
    python -m venv .local/backup-venv
    .local/backup-venv/Scripts/python -m pip install -r tools/backups/requirements.txt
    .local/backup-venv/Scripts/python tools/backups/backup.py keygen --key .local/operator.backup-key
}
```

Następnie uruchamiam aplikację i agenta. Domyślną kopię oraz przerwę 00:00-01:00 w strefie Europe/Warsaw zmieniam w [panelu kopii](docs/backup-panel.md).

```powershell
docker compose up --build -d
```

| Adres | Co pod nim sprawdzam |
| --- | --- |
| [localhost:8088](http://localhost:8088) | Interfejs aplikacji |
| [Informacje o API](http://localhost:8080/api/v1/system/info) | Wersję i dostępność API |
| [Stan serwera](http://localhost:8080/actuator/health) | Stan backendu |

Przy pierwszej inicjalizacji loguję się kontem admin i hasłem z APP_ADMIN_PASSWORD. Restart nie zmienia istniejącego hasła. Po inicjalizacji ustawiam APP_BOOTSTRAP_ENABLED=false i wykonuję docker compose up -d. Przy pracy z backendem w kontenerze używam adresu SQL Server osiągalnego z kontenera.

### 3. Zatrzymuję usługi aplikacji

```powershell
docker compose down
```

Zależności do lokalnej pracy nad kodem, konfigurację JDK i polecenia Maven oraz npm opisuję w [requirements.md](requirements.md).

## Jak organizuję kod

```text
backend/
  src/main/java/pl/uiwms/        Moduły logiki aplikacji i API
  src/main/resources/db/        Migracje i konfiguracja danych
  src/test/                     Testy Java

frontend/
  src/app/                      Szkielet aplikacji i nawigacja
  src/features/                 Widoki poszczególnych funkcji
  src/components/ui/            Wspólne komponenty
  src/lib/                      Klient API i narzędzia
  infra/                        Konfiguracja Nginx

database/sqlserver/             Skrypty bazy, konfiguracji i testów
docs/                          Dokumentacja modułów
docs/images/                   Zrzuty aplikacji do README
compose.yaml                   Uruchomienie frontendu i backendu
Update.md                      Historia zmian
requirements.md                Wymagania środowiska
```

## Jak sprawdzam działanie

Budowę Java, testy JUnit, TypeScript i paczkę Vite sprawdzam przez:

```powershell
docker compose build
```

Scenariusze integracyjne utrzymuję w database/sqlserver/tests. Uruchamiam je na oddzielnym backendzie localhost:18080 i bazie uiwms_schema_test. Sprawdzam między innymi niezależne prawa administratorów, historię profilu, rozliczenia magazynu, izolację rozmów, ponowienia i równoczesne zapisy.

Do ilustracji README używam tych samych działających modułów z fikcyjnymi danymi. Nie umieszczam w zrzutach haseł ani danych rzeczywistych pracowników.

Automatyczne sprawdzanie zmian konfiguruję w [GitHub Actions](.github/workflows/ci.yml): buduję backend i frontend oraz sprawdzam migracje i testy SQL na tymczasowym SQL Server. [Dependabot](.github/dependabot.yml) raz w tygodniu proponuje aktualizacje zależności. Zakres, lokalne uruchomienie i ograniczenia opisuję w [instrukcji CI](docs/ci.md).

Opis zasad czytelności, formatowania i sprawdzania nieużywanego kodu utrzymuję w [instrukcji pracy z kodem](docs/code-style.md).

## Jak oddzielam prywatne pliki

W osobnym workflow [Secret scanning](.github/workflows/secrets.yml) sprawdzam historię przez Gitleaks. Wynik pokazuję w podsumowaniu Actions i raporcie bez wartości sekretów. Zakres kontroli oraz uruchomienie lokalne opisuję w [instrukcji Gitleaks](docs/security/gitleaks.md). W [workflow CodeQL](.github/workflows/codeql.yml) konfiguruję SAST Javy, JavaScript/TypeScript i Pythona z wynikami w GitHub Code scanning. Zakres i pierwsze uruchomienie opisuję w [instrukcji CodeQL](docs/security/codeql.md). W R16 pozostawiam pierwszy skan i przegląd zgłoszeń; Trivy, OWASP ZAP i Dependency-Check planuję w R17-R19 [roadmapy](docs/roadmap.md).

Do repozytorium dodaję tylko przykład .env.example z wartościami zastępczymi. Rzeczywiste hasła i konfigurację utrzymuję lokalnie. Regułami [.gitignore](.gitignore) wykluczam pliki środowiska, dane w .local, surowe artefakty, kopie baz, eksporty, pliki przesłane przez użytkowników oraz prywatne klucze i certyfikaty.

W docs/images przechowuję wyłącznie sprawdzone zrzuty na fikcyjnych danych. W testach używam demonstracyjnych kont i przykładowych haseł ograniczonych do izolowanego środowiska. Zmiana .gitignore nie usuwa automatycznie pliku już dodanego do historii Git, dlatego przed publikacją sprawdzam również pliki śledzone i historię.

## Co rozwijam dalej

Niewykonane prace utrzymuję w [roadmapie z priorytetami, statusami, zależnościami i warunkami ukończenia](docs/roadmap.md). Wdrożone zmiany zapisuję osobno w [Update.md](Update.md).

Wdrożyłem [szyfrowane kopie bazy, załączników i konfiguracji z próbą odtworzenia](docs/backups.md). Zachowuję metadane autora i daty, stosuję kompresję bezstratną, weryfikuję integralność i odtwarzam dane w izolowanym SQL Server. W Administracji udostępniam [Kopie i odzyskiwanie](docs/backup-panel.md): listę archiwów, walidację, potwierdzane odtwarzanie i uprawnienia nadawane przez właściciela. Osobny agent domyślnie wykonuje kopię o 00:00 i utrzymuje przerwę do 01:00. Dodaję jednorazowe odroczenie o 24 godziny i odtwarzanie awaryjne z konsoli. Przed szerszym wdrożeniem przygotuję HTTPS i monitoring. Automatyczne budowanie i testy skonfigurowałem w GitHub Actions. W procesach magazynowych priorytetowo rozwinę inwentaryzację i przesunięcia między magazynami. Uporządkuję też zakończenie dostępu odchodzącego pracownika.

W kolejnych etapach domknę zaproszenia kalendarza, rozwinę serwis narzędzi, projekty i koszty, raporty oraz e-maile. Kody QR, obsługę mobilną, WebSocket/STOMP, ewidencję czasu i OCR pozostawiam jako dalsze rozszerzenia, zgodnie z zależnościami opisanymi w roadmapie.

Przygotowałem także [szkielet aktualizacji systemu](docs/system-updates.md) z metadanymi obrazów i porównywaniem commitów. Integrację prywatnego repozytorium pozostawiam wyłączoną, a instalację aktualizacji nieaktywną do kolejnego etapu.

Obecny moduł faktur obejmuje archiwum i podgląd PDF. Zakres KSeF i pełnych procesów księgowych uzgodnię oddzielnie. Miesięczne przeliczenie stawki godzinowej traktuję jako szacunek, a nie rzeczywistą listę płac.

## Dokumentacja

| Temat | Gdzie opisuję szczegóły |
| --- | --- |
| Przygotowanie i uruchomienie | [Wymagania](requirements.md), [baza danych](docs/database.md) |
| Ciągłość pracy | [Kopie zapasowe i walidacja](docs/backups.md), [panel, przerwy i plan B](docs/backup-panel.md) |
| Wersje i wdrożenia | [Szkielet aktualizacji i porównanie z repozytorium](docs/system-updates.md) |
| Budowa projektu | [Architektura](docs/architecture.md), [plan rozwoju](docs/roadmap.md) |
| Konta i pracownicy | [Logowanie](docs/auth-employees.md), [prawa kont](docs/account-lifecycle.md), [edycja pracowników](docs/employee-editing.md) |
| Organizacja i działy | [Hierarchia i grupy](docs/organization-and-groups.md), [stanowiska i prawa](docs/department-module.md), [przeniesienia zbiorowe](docs/bulk-position-transfers.md) |
| Operacje biznesowe | [Magazyn](docs/inventory.md), [zamówienia i reguły](docs/governance-and-orders.md), [faktury PDF](docs/invoices.md) |
| Współpraca i pulpit | [Komunikator](docs/messaging.md), [kalendarz](docs/calendar.md), [pulpit](docs/dashboard.md) |
| Zakończone zmiany | [Historia aktualizacji](Update.md) |

Wyniki próby z czystej kopii i zakres sprawdzenia prywatnych danych zapisuję w [kontroli przed publikacją](docs/publication-check.md).

## Licencja

Udostępniam własny kod projektu na licencji [MIT](LICENSE). Pozwalam na jego używanie, modyfikowanie i rozpowszechnianie, również komercyjnie, pod warunkiem zachowania informacji o prawach autorskich i treści licencji. Oprogramowanie udostępniam bez gwarancji, zgodnie z warunkami MIT.

Licencje zewnętrznych bibliotek i pozostałych zależności pozostawiam bez zmian.

Część zdjęć i elementów graficznych wykorzystanych w projekcie przygotowałem z pomocą AI.
