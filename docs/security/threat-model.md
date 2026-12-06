# Model zagrożeń

Stan modelu: 2026-12-06. Przyjmuję środowisko lokalne Docker Compose, osobny SQL Server i wolumen załączników. Model aktualizuję po zmianie sposobu wdrożenia lub integracji.

## Co chronię

| Aktywo | Dlaczego je chronię |
| --- | --- |
| Konta i sesje | Ograniczam przejęcie tożsamości i nieuprawnione wykonywanie operacji. |
| Umowy i wynagrodzenia | Kontroluję dostęp do danych pracowniczych i finansowych. |
| Stany, narzędzia i zamówienia | Chronię spójność ilości, przypisań i decyzji. |
| Rozmowy, załączniki i faktury | Chronię poufność oraz poprawność przechowywanych danych. |
| Audyt i telemetria | Zachowuję możliwość odtworzenia działań, jednocześnie ograniczając dane w logach. |
| Konfiguracja i konta SQL | Oddzielam hasła, migracje i konto wykonawcze aplikacji. |

## Gdzie stawiam granice zaufania

| Połączenie lub granica | Jak ją traktuję |
| --- | --- |
| Przeglądarka i API | Dane, nazwy plików, nagłówki i identyfikatory od klienta uznaję za niezaufane. |
| Nginx i backend | Przekazuję ruch do aplikacji; nie uznaję przesłanego X-Forwarded-For za dowód adresu użytkownika. |
| Backend i SQL | Wiążę parametry zapytań i stosuję transakcje; rozdzielam konto wykonawcze od migratora. |
| Backend i pliki | Używam losowych identyfikatorów oraz autoryzowanego pobierania. Nie serwuję katalogu załączników publicznie. |
| Różne konta, działy i rozmowy | Każdy odczyt i zapis sprawdzam po stronie serwera. Sam wspólny obiekt pliku nie rozszerza dostępu. |
| Repozytorium i środowisko | W repozytorium zachowuję szablon konfiguracji; rzeczywiste dane dostępowe pozostawiam w ignorowanych plikach. |

## Jak rozpatruję scenariusze zagrożeń

| Scenariusz | Co już stosuję | Co pozostaje do rozwinięcia |
| --- | --- | --- |
| Próby odgadnięcia hasła | Stosuję BCrypt, jednolity komunikat odrzucenia danych i rejestr sukcesów oraz niepowodzeń. | Dodam uzgodnione ograniczanie prób i detekcję; nie deklaruję obecnie MFA ani blokady brute force. |
| Dostęp do cudzej rozmowy lub pliku | Sprawdzam członkostwo, moment dołączenia, retencję i zakładki. Rejestruję także maskujące 404. | Rozwinę analizę sekwencji prób i obsługę zgłoszeń. |
| Eskalacja praw | Sprawdzam prawa serwerowo, rozdzielam płace i hasła oraz ograniczam delegowanie. | Przeprowadzę niezależny przegląd macierzy praw i testy penetracyjne. |
| Użycie starej sesji | Porównuję wersję bezpieczeństwa konta i unieważniam sesję po jej zmianie. | Rozwinę monitoring sesji oraz proces odejścia pracownika. |
| CSRF i błędne żądanie | Wymagam tokena CSRF dla zapisów, waliduję wejście i stosuję bezpieczne odpowiedzi błędów. | Przeglądnę dodatkowo polityki przeglądarki i docelową konfigurację HTTPS. |
| Zmiana danych lub pliku | Stosuję wersje rekordów, transakcje, unikalność i sprawdzanie bajtów przy deduplikacji. | Dodam szersze kontrole integralności i proces odtwarzania plików. |
| Niebezpieczny załącznik | Ograniczam rozmiar, wymuszam autoryzację pobrania, attachment, octet-stream i nosniff. | Nie mam AV, EDR, sandboxa ani ogólnej analizy złośliwej zawartości. |
| Wycieki lub wstrzyknięcie logów | Zapisuję szablon trasy, stałe kody i identyfikatory serwerowe; pomijam formularze, hasła, tokeny i surowy URL. | Podłączę zabezpieczony odbiór logów i niezależną kontrolę ich kompletności. |
| Zalanie zdarzeniami | Ograniczam kolejkę, wielkość rekordów, zapis partiami i logi Docker. Pokazuję liczniki utraty i błędów. | Nie traktuję tego jako pełnej ochrony DDoS ani limitu wielkości bazy. Uzgodnię limity ruchu i monitorowanie wzrostu SQL. |
| Usunięcie śladów | Odbieram kontu wykonawczemu bezpośrednie UPDATE i DELETE rejestru bezpieczeństwa. | Właściciel SQL, migrator lub administrator hosta nadal może zmieniać dane. Nie mam magazynu WORM ani podpisanego łańcucha zdarzeń. |

Zabezpieczenia opisuję w ich rzeczywistym zakresie. Sprawdzenie PDF nie potwierdza bezpieczeństwa całej jego zawartości. Deduplikacja nie jest skanerem malware. Odmowa ponownego użycia uszkodzonej kopii nie stanowi automatycznej kwarantanny wszystkich dotychczasowych pobrań.

Założenie wspólnej bazy i wspólnego wolumenu załączników zachowuję dla wszystkich instancji backendu. Odzyskiwanie danych wymaga zgodnej kopii obu zasobów. Docelowe HTTPS i odtwarzanie pozostają w roadmapie.
