# Analiza i obsługa zdarzenia

Opisuję tutaj procedurę dla mojego projektu i laboratorium. Nie deklaruję wdrożonego SOAR ani pełnienia roli operacyjnego zespołu SOC.

## Jak prowadzę sprawę

1. Zapisuję źródło zgłoszenia, czas UTC i requestId. Sprawdzam, czy mam zdarzenie aplikacji, log reverse proxy, audyt biznesowy czy tylko opis użytkownika.
2. Klasyfikuję wpływ na poufność, integralność i dostępność. Oddzielam obserwację od hipotezy.
3. Zabezpieczam minimalny potrzebny zakres dowodów w miejscu z ograniczonym dostępem. Zachowuję oryginalny eksport i jego SHA-256, czas pozyskania oraz autora. Publiczną wersję anonimizuję.
4. Porównuję status, konto, cel, trasę i sąsiednie zdarzenia. Weryfikuję stan kolejki, możliwość utraty logów oraz poprawność czasu.
5. Wybieram proporcjonalną reakcję z uprawnioną osobą. Nie blokuję automatycznie użytkownika wyłącznie po jednym 401 lub po wspólnym adresie proxy.
6. Usuwam przyczynę, odtwarzam usługę i wykonuję kontrolowany test poprawki.
7. Spisuję raport, pozostałe ryzyko, właściciela zaleceń i warunki zamknięcia.

## Jak ustalam priorytet

| Obserwacja | Jak ją oceniam początkowo |
| --- | --- |
| Pojedyncze 400, 401 lub 409 | Zaczynam od błędu wejścia, pomyłki lub zwykłego konfliktu. |
| Powtarzające się niepowodzenia i udane logowanie w zbliżonym czasie | Zbieram kontekst i sprawdzam możliwość przejęcia konta. Nie uznaję samej korelacji za dowód. |
| Próby odczytu wielu niedostępnych zasobów | Analizuję uprawnienia, klienta i sekwencję; uwzględniam błędy interfejsu. |
| Błąd integralności lub nieoczekiwane zmiany danych | Nadaję wyższy priorytet ochronie danych i zabezpieczeniu kopii. |
| Seria 5xx lub utrata telemetrii | Badam wpływ na dostępność i widoczność działań. |

Priorytet końcowy ustalam na podstawie skutku, zasięgu, wiarygodności i ciągłości zdarzenia. Kodu WARN z aplikacji nie utożsamiam automatycznie z wysokim priorytetem incydentu.

## Jak analizuję nieudane logowania

Sprawdzam AUTH_LOGIN_FAILED, rozpoznany targetUserId i ewentualne AUTH_LOGIN_SUCCEEDED. Porównuję czas oraz peerIp, pamiętając o NAT i proxy. Rozróżniam błąd hasła, wyłączenie konta, SESSION_INVALID i AUTH_SERVICE_ERROR. Gdy system nie rozpozna konta, nie mam w logu jego wpisanej nazwy; nie deklaruję więc pełnej analizy password spraying po dowolnych nazwach.

Przy uzasadnionym podejrzeniu uzgadniam reset hasła lub zmianę dostępu przez istniejące uprawnione API. Weryfikuję unieważnienie sesji. Zalecenia obejmują uzgodniony limit prób, MFA, kontrolę ekspozycji i reguły detekcji. Nie mam jeszcze automatycznej blokady brute force.

## Jak analizuję odmowę dostępu lub błędną operację

Dla ACCESS_DENIED, CSRF_REJECTED, INPUT_REJECTED i OPERATION_CONFLICT sprawdzam trasę, konto i kontekst zmiany. Dla RESOURCE_UNAVAILABLE uwzględniam, że 404 może chronić istnienie cudzej rozmowy. W osobnym środowisku sprawdzam uprawnienia prawidłowego i nieuprawnionego użytkownika. Nie wyłączam kontroli dostępu ani CSRF, aby usunąć komunikat błędu.

Dla OPERATION_ERROR sprawdzam dostępność SQL i plików oraz identyfikator żądania. Dane szczegółowe uzyskuję kontrolowanie z uprawnionych źródeł; nie włączam publicznego zwracania stack trace ani SQL.

## Jak reaguję na błąd integralności pliku

Dla FILE_INTEGRITY_FAILURE sprawdzam wolumen, metadane i dostępność kopii. Zabezpieczam dowody przed nadpisaniem. Porównuję rozmiar, hash i bajty w kontrolowanym środowisku. Nie zakładam automatycznie ataku malware: przyczyną może być błędne odtworzenie, awaria dysku lub ręczna zmiana.

Obecny kod odmawia ponownego użycia uszkodzonej wspólnej zawartości. Nie mam automatycznej kwarantanny ani pełnego skanowania każdego pobrania załącznika czatu. Ewentualne ograniczenie dostępu i odtworzenie pliku wykonuję operacyjnie po ocenie wpływu.

## Jak zapisuję raport po zdarzeniu

W raporcie uzupełniam: identyfikator sprawy, oznaczenie laboratorium lub środowiska, datę, zakres, źródła dowodów, poziom pewności i chronologię UTC. Dalej zapisuję wpływ, hipotezy, potwierdzoną przyczynę, reakcję, wynik odtworzenia i testu oraz pozostałe ryzyko. Każdemu zaleceniu przypisuję osobę odpowiedzialną, priorytet i sprawdzalny warunek ukończenia.

Nie wpisuję fikcyjnych incydentów produkcyjnych ani czasu reakcji, którego nie zmierzyłem. Odtwarzalne testy opisuję osobno w [walidacji laboratoryjnej](lab-validation.md).
