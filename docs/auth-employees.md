# Logowanie i pracownicy

## Jak loguję użytkownika

Konto odczytuję z iam.users, a hash hasła z iam.credentials. Używam sesji Spring Security, BCrypt i CSRF. Przy błędnym loginie lub haśle zwracam ogólny komunikat, bez ujawniania, czy konto istnieje.

Pierwszego administratora tworzę tylko przy braku kont innych niż systemowe echo. Hasło pobieram z APP_ADMIN_PASSWORD. Nie resetuję go przy restarcie i nie umieszczam danych dostępu w dokumentacji.

Przy pierwszym logowaniu i po resecie wymaganym przez administratora wymuszam zmianę hasła. Przed jej zakończeniem blokuję pozostałe funkcje aplikacji.

## Jak rozdzielam prawa HR

| Prawo | Do czego go używam |
| --- | --- |
| hr.read | Odczyt cudzych kart pracowników |
| hr.create | Dodawanie nowych pracowników |
| hr.manage | Edycja danych, umów i przypisań |
| compensation.read | Odczyt cudzych wynagrodzeń |
| compensation.manage | Zmiana stawek wynagrodzenia |
| accounts.create | Tworzenie loginów |
| credentials.reset | Reset haseł innych osób |

Do działań na cudzej karcie wymagam jej podglądu. Prawo dodawania oddzielam od edycji. Zmianę stawki pozwalam wykonać bez prawa edycji pozostałych danych, jeżeli administrator ma compensation.manage i dostęp do profilu.

Te prawa konfiguruję jako właściciel w Administracji, w sekcji Uprawnienia kont. Nie nadaję ich przez pulę stanowisk. Szczegóły opisuję w [obsłudze kont](account-lifecycle.md).

## Jak tworzę i edytuję pracownika

Wymagam poprawnego imienia i nazwiska z literami. Odrzucam cyfry w tych polach. Normalizuję e-mail i chronię jego unikalność również w bazie. Kolejnej umowy nie traktuję jako powodu utworzenia drugiej osoby z tym samym e-mailem.

Dział i stanowisko wybieram ze słowników. Umowy, stawki i okresy zatrudnienia zapisuję z datami. Powrót do firmy dodaję jako nowy okres. Zmianę działu lub stanowiska utrwalam w historii.

Pracownika, umowę, początkową stawkę i opcjonalne konto tworzę w jednej transakcji. Konflikt loginu, e-maila lub numeru umowy wycofuje zapis. Nowe przypisanie stanowiska pozostawiam bez zatwierdzonych praw operacyjnych.

## Jak pokazuję dane

Własny profil udostępniam każdemu pracownikowi. Cudze profile chronię przez hr.read. Wynagrodzenia zwracam tylko osobie uprawnionej do ich podglądu albo właścicielowi własnego profilu.

Historię pól płacowych filtruję według prawa do odczytu wynagrodzeń. Hasła i hashe wykluczam z historii.

## Jak weryfikuję działanie

Testy logowania i HR utrzymuję w database/sqlserver/tests/auth-employees.mjs, employee-edits.mjs i administrator-permissions.mjs. Uruchamiam je na izolowanym backendzie localhost:18080 i bazie uiwms_schema_test po zastosowaniu wszystkich migracji.
