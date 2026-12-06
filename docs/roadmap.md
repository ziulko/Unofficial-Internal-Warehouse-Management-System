# Plan rozwoju

Ostatnia aktualizacja: 2026-12-06.

W tej roadmapie utrzymuję wyłącznie prace, których jeszcze nie ukończyłem. Wdrożone funkcje opisuję w [polskim README](../README.md), [angielskim README](../README.en.md) i [historii zmian](../Update.md).

## Jak ustalam priorytety i statusy

| Priorytet | Jak go rozumiem |
| --- | --- |
| P0 | Traktuję jako warunek szerszego wdrożenia i ochrony ciągłości pracy. |
| P1 | Nadaję wysoki priorytet podstawowym procesom operacyjnym. |
| P2 | Rozwijam po ustabilizowaniu podstaw albo jako mniejsze, niezależne rozszerzenie. |
| P3 | Zostawiam na później, po zebraniu potrzeb i zakończeniu zależności. |

| Status | Co deklaruję |
| --- | --- |
| Zaplanowane | Przyjąłem cel, ale nie rozpocząłem implementacji tego rozszerzenia. |
| Do zaprojektowania | Najpierw doprecyzuję model danych, uprawnienia i przebieg procesu. |
| Odłożone | Zachowuję kierunek rozwoju, ale nie włączam go do najbliższego etapu. |

Nie oznaczam żadnej z poniższych pozycji jako będącej w realizacji. Zależności od istniejących modułów traktuję jako wykorzystanie ich obecnej funkcji, a odwołania do R01, R02 i kolejnych identyfikatorów jako zależności od planowanych prac.

## Przegląd prac

| ID | Co planuję | Priorytet | Status | Najważniejsze zależności |
| --- | --- | --- | --- | --- |
| R01 | Przygotuję kopie zapasowe i odtwarzanie | P0 | Do zaprojektowania | Korzystam z SQL Server, wolumenu załączników i prywatnej konfiguracji. |
| R02 | Przygotuję HTTPS, monitoring i bezpieczne aktualizacje | P0 | Do zaprojektowania | Wykorzystam skonfigurowane CI i Docker Compose; szersze wdrożenie uzależnię od R01. |
| R03 | Dodam kontrolowane zakończenie dostępu pracownika | P1 | Do zaprojektowania | Wykorzystam konta, zatrudnienie, wydania, zamówienia i kalendarz. |
| R04 | Dodam inwentaryzację i zatwierdzane korekty | P1 | Do zaprojektowania | Oprę się na stanach, lokalizacjach, jednostkach i historii ruchów. |
| R05 | Dodam przesunięcia między magazynami | P1 | Do zaprojektowania | Wykorzystam lokalizacje, dokumenty, ruchy i identyfikatory urządzeń. |
| R06 | Domknę zaproszenia i przypomnienia kalendarza | P2 | Zaplanowane | Wykorzystam wydarzenia, uczestników, kolizje i obecną skrzynkę powiadomień. |
| R07 | Rozwinę serwis i przeglądy narzędzi | P2 | Do zaprojektowania | Wykorzystam urządzenia, zestawy, statusy dostępności i historię. |
| R08 | Powiążę projekty z wydaniami i kosztami | P2 | Do zaprojektowania | Wykorzystam grupy, zamówienia, wydania i zwroty. |
| R09 | Dodam raporty i eksport danych | P2 | Zaplanowane | Wykorzystam dane operacyjne; raporty nowych procesów rozszerzę po R04, R07 i R08. |
| R10 | Uruchomię e-maile i preferencje przypomnień | P2 | Do zaprojektowania | Wykorzystam odbiorców, zdarzenia i szablony; dostępy do poczty pozostawię poza Git. |
| R11 | Dodam kody QR, kreskowe i obsługę mobilną | P3 | Do zaprojektowania | Wykorzystam stabilne SKU, identyfikatory urządzeń oraz procesy przyjęcia i wydania. |
| R12 | Rozwinę komunikację w czasie rzeczywistym | P3 | Odłożone | Oprę transport na istniejącej kontroli dostępu do rozmów i powiadomień. |
| R13 | Dodam ewidencję czasu pracy | P3 | Odłożone | Wykorzystam pracowników, okresy zatrudnienia, umowy i uprawnienia do danych. |
| R14 | Rozwinę metadane faktur i OCR | P3 | Odłożone | Oprę się na archiwum PDF i powiązaniach z zakupami; koszty projektowe powiążę z R08. |
| R15 | Rozwinę odbiór logów i reguły detekcji bezpieczeństwa | P2 | Do zaprojektowania | Wykorzystam istniejącą telemetrię; bezpieczny transport powiążę z R02. |

## Jak planuję najbliższą kolejność

1. Najpierw zaprojektuję R01 i R02 jako podstawę szerszego wdrożenia.
2. Jako niewielkie rozszerzenie istniejącego modułu mogę domknąć R06, bez przesuwania prac P0.
3. Następnie zaprojektuję i wdrożę R04 oraz R05. Oba procesy sprawdzę również przy równoczesnych ruchach magazynowych.
4. W ramach wysokiego priorytetu przygotuję R03, aby uporządkować odejścia i przekazanie otwartych spraw.
5. Kolejno rozwinę R07, R08, R09 i R10. Pozostałe rozszerzenia podejmę po zebraniu potrzeb z codziennej pracy.

Nie przypisuję terminów bez oszacowania zakresu i zależności. R04 i R05 mogę projektować niezależnie; nie uzależniam przesunięć od wdrożenia inwentaryzacji.

## Zakres i warunki ukończenia

### R01. Kopie zapasowe i odtwarzanie

- **Priorytet:** P0.
- **Status:** Do zaprojektowania.
- **Zależności:** Korzystam z istniejącej bazy SQL Server i wolumenu załączników. Ustalam wspólny punkt odtworzenia danych.
- **Zakres:** Przygotuję harmonogram, retencję, kontrolę dostępu do kopii oraz sygnalizowanie błędów.
- **Warunki ukończenia:** Automatycznie tworzę kopię bazy i potrzebnych plików. Odtwarzam je w oddzielnym środowisku i potwierdzam zgodność dokumentów, stanów, wydań i załączników. Zapisuję instrukcję odtworzenia oraz wynik próby. Kopii i haseł nie umieszczam w repozytorium.

### R02. HTTPS, monitoring i bezpieczne aktualizacje

- **Priorytet:** P0.
- **Status:** Do zaprojektowania.
- **Zależności:** Wykorzystam obecne testy, obrazy aplikacji i Nginx. Szersze wdrożenie uzależnię od sprawdzonego odtworzenia R01.
- **Zakres:** Przygotuję sposób aktualizacji, HTTPS, kontrolę dostępności i raportowanie błędów. Budowanie i podstawowe testy CI skonfigurowałem już w [.github/workflows/ci.yml](../.github/workflows/ci.yml); wynik zdalny potwierdzę po wysłaniu konfiguracji.
- **Warunki ukończenia:** Potwierdzam wynik CI na GitHub i rozszerzam sprawdzanie o uzgodnione scenariusze HTTP na izolowanej bazie. Sprawdzam brak sekretów w plikach przeznaczonych do publikacji. Dokumentuję aktualizację i powrót do poprzedniego obrazu, uwzględniając zgodność migracji. Sprawdzam HTTPS, bezpieczne ustawienia sesji i reakcję monitoringu na niedostępność aplikacji, bazy oraz błąd kopii.

### R03. Kontrolowane zakończenie dostępu pracownika

- **Priorytet:** P1.
- **Status:** Do zaprojektowania.
- **Zależności:** Wykorzystam konta, okresy zatrudnienia, wydania narzędzi, zamówienia, funkcje organizacyjne i wydarzenia. Obsługę powiadomień o zmianach spotkań rozszerzę w R06.
- **Zakres:** Przygotuję listę spraw do rozliczenia i przekazania przy odejściu, z datą zakończenia dostępu.
- **Warunki ukończenia:** Uprawnionej osobie pozwalam wskazać datę blokady konta i unieważniam sesje zgodnie z tą decyzją. Pokazuję niezwrócone narzędzia, otwarte zamówienia, przyszłe spotkania i odpowiedzialności wymagające przekazania. Nie uzależniam blokady konta od zwrotu narzędzia. Zachowuję historię i sprawdzam uprawnienia przy przekazywaniu obowiązków, bez automatycznego mianowania zarządu lub szefa.

### R04. Inwentaryzacja i zatwierdzane korekty

- **Priorytet:** P1.
- **Status:** Do zaprojektowania.
- **Zależności:** Korzystam z istniejących lokalizacji, jednostek, stanów, urządzeń i historii ruchów.
- **Zakres:** Dodam arkusz spisu dla magazynu lub sektora, zapis ilości fizycznych, różnice i zatwierdzanie korekt.
- **Warunki ukończenia:** Zapisuję stan odniesienia i wynik liczenia. Przy materiałach respektuję jednostki i przeliczniki, a urządzenia rozliczam po identyfikatorze. Wymagam przyczyny korekty i osobnego prawa jej zatwierdzenia. Rozpoznaję ruchy wykonane podczas spisu, zamiast nadpisywać nowe przyjęcia lub wydania. Po zatwierdzeniu tworzę dokument korekty z autorem i historią. Sprawdzam ponowienie zapisu oraz konflikt dwóch decyzji.

### R05. Przesunięcia między magazynami

- **Priorytet:** P1.
- **Status:** Do zaprojektowania.
- **Zależności:** Wykorzystam istniejące hale, sektory, ruchy magazynowe, dokumenty i identyfikatory urządzeń. Nie wymagam wcześniejszego zakończenia R04.
- **Zakres:** Dodam jeden dokument przesunięcia materiałów lub konkretnych urządzeń pomiędzy wskazanymi miejscami.
- **Warunki ukończenia:** Sprawdzam dostęp do miejsca źródłowego i docelowego. Zapisuję rozchód i przychód w jednej transakcji oraz łączę je wspólnym dokumentem. Nie dopuszczam stanu ujemnego ani podwojenia urządzenia. Zachowuję jego identyfikator i historię zestawu. Ponowienie żądania nie wykonuje transferu drugi raz, a błąd wycofuje obie strony operacji.

### R06. Akceptacja zaproszeń i przypomnienia kalendarza

- **Priorytet:** P2.
- **Status:** Zaplanowane.
- **Zależności:** Wykorzystam istniejące wydarzenia, zaproszenia, kontrolę hierarchii, kolizje i powiadomienia w aplikacji.
- **Zakres:** Dodam przyjęcie lub odrzucenie zaproszenia, powiadomienia o zmianie i anulowaniu spotkania oraz przypomnienia przed terminem.
- **Warunki ukończenia:** Pozwalam uczestnikowi odpowiedzieć na własne zaproszenie. Przy akceptacji ponownie sprawdzam kolizje i aktualną wersję wydarzenia. Pokazuję organizatorowi odpowiedź, a uczestnikom istotne zmiany. Przypomnienia wysyłam bez powielania zleceń i z uwzględnieniem strefy czasu. Sprawdzam odpowiedzi równoczesne, anulowanie oraz zmianę czasu. Podstawowe powiadomienia uruchomię bez R10. Opcjonalną wysyłkę e-mailową dołączę po R10.

### R07. Serwis i przeglądy narzędzi

- **Priorytet:** P2.
- **Status:** Do zaprojektowania.
- **Zależności:** Wykorzystam obecne urządzenia, wyposażenie zestawów, historię uszkodzeń i kontrolę dostępności przy wydaniu.
- **Zakres:** Dodam zgłoszenia usterek, przeglądy, naprawy, koszty serwisu i osobę odpowiedzialną.
- **Warunki ukończenia:** Rejestruję usterkę i przebieg naprawy przy konkretnym urządzeniu. Blokuję wydanie sprzętu niesprawnego lub skierowanego do serwisu. Powrót do dostępności wiążę z potwierdzoną kontrolą. Zachowuję historię części, terminów i kosztów oraz przypominam o zbliżającym się przeglądzie. Nie gubię istniejącego przypisania pracownikowi, jeżeli usterkę zgłoszę podczas wypożyczenia.

### R08. Projekty, budowy i koszty

- **Priorytet:** P2.
- **Status:** Do zaprojektowania.
- **Zależności:** Wykorzystam grupy pracowników, zamówienia, dokumenty wydań i zwroty. Koszty serwisu dołączę po R07.
- **Zakres:** Dodam rejestr projektów lub budów, odpowiedzialnych, powiązane zakupy i zużycie materiałów.
- **Warunki ukończenia:** Przypisuję zakup i wydanie do konkretnego projektu. Pokazuję koszty materiałów według zapisanych wartości, a zwrot uwzględniam jako odpowiednie rozliczenie. Zmiana bieżącej ceny produktu nie przelicza dawnych operacji. Kontroluję dostęp do projektów i kosztów. Danych płacowych nie ujawniam przez samo członkostwo w projekcie. Zachowuję historię zmian i uzgadniam sposób wyceny przed wdrożeniem.

### R09. Raporty i eksport danych

- **Priorytet:** P2.
- **Status:** Zaplanowane.
- **Zależności:** Podstawowe raporty oprę na obecnych stanach, wydaniach i zamówieniach. Raporty inwentaryzacji, serwisu i projektów rozszerzę odpowiednio po R04, R07 i R08.
- **Zakres:** Dodam zestawienia zużycia materiałów, zaległych zwrotów, braków i zakupów oraz eksport CSV.
- **Warunki ukończenia:** Filtruję wyniki według okresu, magazynu i uprawnionego zakresu danych. Wyliczam podsumowania zgodnie z jednostkami i potwierdzonymi dokumentami. Eksportuję cały wynik filtrów, nie tylko widoczną stronę. W eksporcie egzekwuję te same prawa co w interfejsie, w tym ograniczenia płacowe. Sprawdzam zgodność zestawienia z historią operacji.

### R10. E-maile i preferencje przypomnień

- **Priorytet:** P2.
- **Status:** Do zaprojektowania.
- **Zależności:** Wykorzystam obecnych odbiorców, zdarzenia i powiadomienia. Podstawową wysyłkę uruchomię niezależnie od R06. Szablony zaproszeń kalendarza rozszerzę po R06.
- **Zakres:** Podłączę wysyłkę poczty, szablony oraz ustawienia rodzaju i częstotliwości przypomnień.
- **Warunki ukończenia:** Konfigurację poczty przechowuję poza repozytorium. Zapisuję zlecenie, status wysyłki i próby ponowienia. Ponowienie żądania użytkownika wiążę z tym samym zleceniem. Każdemu odbiorcy wysyłam tylko jego dane i respektuję uzgodnione preferencje. Sprawdzam błędny adres, niedostępność serwera poczty i brak ujawnienia listy innych odbiorców.

### R11. Kody QR, kreskowe i obsługa mobilna

- **Priorytet:** P3.
- **Status:** Do zaprojektowania.
- **Zależności:** Wykorzystam stabilne SKU, numery urządzeń i działające procesy przyjęć, wydań oraz zwrotów. Przesunięcia dołączę po R05.
- **Zakres:** Dodam etykiety, rozpoznawanie skanu i widok najważniejszych operacji dostosowany do telefonu.
- **Warunki ukończenia:** Po skanie otwieram właściwy produkt albo konkretny egzemplarz, bez ujawniania danych ponad uprawnienia. Obsługuję nieznany i niejednoznaczny kod. Sprawdzam czytnik klawiaturowy oraz uzgodnione urządzenia mobilne. Operację zmieniającą stan wykonuję dopiero po potwierdzeniu.

### R12. Komunikacja w czasie rzeczywistym

- **Priorytet:** P3.
- **Status:** Odłożone.
- **Zależności:** Wykorzystam obecne wiadomości, członkostwo rozmów, sesje i powiadomienia. Przygotuję monitoring połączeń w ramach R02.
- **Zakres:** Dodam transport WebSocket/STOMP dla wiadomości i zdarzeń, z obsługą ponownego połączenia.
- **Warunki ukończenia:** Sprawdzam uprawnienia przy subskrypcji i wysyłaniu. Po utracie połączenia uzupełniam brakujące dane bez powielania wiadomości. Reaguję na wylogowanie i odebranie członkostwa. Porównuję obciążenie i opóźnienie z obecnym odpytywaniem HTTP. Obecnego komunikatora nie wpisuję ponownie jako funkcji do stworzenia.

### R13. Ewidencja czasu pracy

- **Priorytet:** P3.
- **Status:** Odłożone.
- **Zależności:** Wykorzystam pracowników, okresy zatrudnienia, umowy i zakresy uprawnień HR.
- **Zakres:** Przygotuję rejestr czasu, korekty, akceptację okresu i dane do późniejszych rozliczeń.
- **Warunki ukończenia:** Zapisuję autora i historię wpisów oraz korekt. Weryfikuję zakres zatrudnienia i uprawnienia do zatwierdzania. Zamknięty okres chronię przed zwykłą edycją. Eksport przygotowuję według uzgodnionych zasad. Rzeczywiste naliczanie wypłat zaprojektuję oddzielnie z osobą odpowiedzialną za kadry i płace.

### R14. Metadane faktur, powiązania i OCR

- **Priorytet:** P3.
- **Status:** Odłożone.
- **Zależności:** Wykorzystam obecne dokumenty PDF, zakupy i przyjęcia. Powiązanie kosztów z projektem oprę na R08.
- **Zakres:** Dodam uporządkowane dane faktury, powiązanie z zakupem lub dostawą i propozycje odczytu przez OCR.
- **Warunki ukończenia:** Pokazuję oryginalny PDF obok odczytanych danych i wymagam potwierdzenia propozycji przed zapisem. Rozpoznaję duplikaty oraz rozbieżności względem zakupu. Zachowuję autora korekty i dostęp działowy. Nie traktuję wyniku OCR jako potwierdzenia poprawności księgowej. Zakres KSeF i pełniejszych procesów księgowych uzgodnię osobno przed rozpoczęciem ich implementacji.

### R15. Odbiór logów i reguły detekcji bezpieczeństwa

- **Priorytet:** P2.
- **Status:** Do zaprojektowania.
- **Zależności:** Wykorzystam istniejące JSON, rejestr SQL i laboratorium. Bezpieczny transport i monitoring infrastruktury powiążę z R02.
- **Zakres:** Podłączę trwały kolektor lub SIEM, uzgodnię alerty, monitoring utraty zdarzeń, limity prób logowania i czytelny widok analityczny. Integracje z EDR, SOAR i urządzeniami sieciowymi zaprojektuję osobno.
- **Warunki ukończenia:** Potwierdzę odbiór zdarzeń po restartach i awarii odbiorcy, uprawnienia, retencję i brak sekretów. Reguły sprawdzę na scenariuszach alarmowych i zwykłych błędach użytkownika. Zmierzę opóźnienie i utratę zdarzeń oraz udokumentuję analizę, reakcję i zamknięcie sprawy w laboratorium. Nie uznam samej konfiguracji konektora za zakończenie testów.

## Jak zamykam pozycję roadmapy

Dla każdej pozycji sprawdzę warunki ukończenia, uprawnienia, historię i przypadki równoczesnego zapisu odpowiednie dla danej operacji. Dopiero po weryfikacji wpiszę wykonane prace do [Update.md](../Update.md) i zaktualizuję oba README oraz dokumentację modułu.

Ukończoną pozycję usunę z tej listy. Zależności pozostałych prac przepiszę wtedy jako dostępne funkcje, zamiast pozostawiać odwołanie do usuniętego identyfikatora. Identyfikatorów R01 i kolejnych nie wykorzystam ponownie dla innych zadań.

Przy zmianie sposobu uruchomienia zaktualizuję także [wymagania](../requirements.md). Szczegóły planowania pozostawiam w roadmapie, a w README utrzymuję krótkie podsumowanie i odnośnik.
