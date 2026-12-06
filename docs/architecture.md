# Architektura

Buduję modularny monolit. Główną logikę utrzymuję w Spring Boot na Java 25, interfejs w React i TypeScript, a dane w Microsoft SQL Server 2019. Udostępniam REST API pod /api/v1. Przez Nginx serwuję frontend i kieruję żądania API do backendu.

## Jak dzielę odpowiedzialność

| Moduł backendu | Co w nim utrzymuję |
| --- | --- |
| securityevents | Bezpieczny rejestr HTTP, JSON, asynchroniczny zapis SQL i chroniony odczyt |
| identity | Logowanie, konta, hasła i aktualny dostęp |
| administration | Karty pracowników, umowy, stawki i panel właściciela |
| departments | Stanowiska, przywileje i zatwierdzenia praw |
| organization | Zarząd, szefów działów, nadzór i grupy |
| governance | Katalog modułów, pule działowe i reguły zamówień |
| inventory | Produkty, stany, lokalizacje, urządzenia, zestawy i wydania |
| purchasing | Zamówienia i decyzje uprawnionych osób |
| messaging | Rozmowy, załączniki i retencję wiadomości |
| calendar | Wydarzenia, uczestników i kolizje |
| billing | Obsługę dokumentów faktur PDF |
| dashboard | Dane kafelków i ustawienia pulpitu |
| notifications | Skrzynkę powiadomień |

W repozytorium zachowuję także wcześniejsze katalogi przygotowane podczas budowy szkieletu. Nie uznaję samej obecności katalogu lub zależności za ukończoną funkcję.

We frontendzie składam aplikację w app, rozwijam funkcje w features, a wspólne komponenty w components/ui. Wywołania API utrzymuję w lib.

## Jak egzekwuję dostęp

Dostęp sprawdzam na serwerze przy każdym żądaniu. Odróżniam właściciela, globalną rolę konta, funkcję organizacyjną, członkostwo w dziale, prawa stanowiska i indywidualne zakazy. Nie zastępuję autoryzacji ukrywaniem przycisków.

Prawa administratorów rozdzielam na odczyt, dodawanie, edycję, wynagrodzenia, reset haseł i tworzenie loginów. Nowy panel konfiguracji kont udostępniam tylko właścicielowi. Zmiany kont powiązuję z wersją sesji i audytem.

Uprawnienia operacyjne stanowiska uruchamiam po zatwierdzeniu przypisania. Pozwalam szefowi nadawać tylko prawa z jego puli. Decyzję o odwołaniu członka zarządu pozostawiam właścicielowi.

## Jak zapisuję dane

Schemat zmieniam kolejnymi migracjami Flyway w backend/src/main/resources/db/sqlserver. Nie edytuję migracji już użytych w bazie. Operacje biznesowe realizuję głównie przez JdbcTemplate, transakcje, wersje rekordów i kontrolowane procedury magazynowe.

Oddzielam konto migratora od konta wykonawczego aplikacji. Dane logowania przechowuję w lokalnej konfiguracji. Hasła pracowników zapisuję wyłącznie jako hashe BCrypt.

## Jak obsługuję pulpit i komunikację

Układ pulpitu zapisuję osobno dla każdego konta. Dane kafelków pobieram z modułów, zgodnie z uprawnieniami. Powiadomienia odświeżam co 10 sekund, a dane głównych kafelków co 30 sekund w aktywnej karcie.

Członkostwo w rozmowie sprawdzam przy dostępie do wiadomości i załączników. Nie opisuję planowanego transportu STOMP jako wdrożonej funkcji tylko dlatego, że mam jego zależność w projekcie.

## Jak uruchamiam i sprawdzam projekt

Przez Docker Compose uruchamiam backend i frontend. SQL Server utrzymuję jako osobną instancję. Porty lokalnego środowiska przypisuję do localhost. Przed szerszym wdrożeniem planuję HTTPS, kopie zapasowe, odtwarzanie i monitoring.

Weryfikuję kompilację Java, testy JUnit, TypeScript i budowę Vite. Testy integracyjne HTTP i SQL wykonuję na osobnej bazie uiwms_schema_test. Szczegóły opisuję w [wymaganiach](../requirements.md).

Model zagrożeń, monitorowanie i procedury laboratoryjne opisuję w [dokumentacji bezpieczeństwa](security/README.md).
