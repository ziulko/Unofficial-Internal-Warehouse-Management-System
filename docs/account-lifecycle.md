# Konta, hasła i uprawnienia

## Jak rozdzielam dostęp

Oddzielam rolę techniczną konta od stanowiska i funkcji w organizacji. Administrator nie zostaje automatycznie członkiem zarządu ani szefem działu. Puli stanowisk nie używam do nadawania dostępu do haseł, wynagrodzeń i konfiguracji całej aplikacji.

## Jak ustawiam prawa administratorów

Jako właściciel otwieram Administrację i wybieram Uprawnienia kont. Wyszukuję administratora po nazwie lub loginie. Dla każdej osoby osobno zaznaczam:

- Dodawanie pracowników.
- Edycję danych pracowników.
- Zmianę wynagrodzeń.
- Resetowanie haseł.

W dodatkowej sekcji określam podgląd pracowników, podgląd wynagrodzeń i tworzenie kont logowania. Nie mylę nowej karty pracownika z nowym loginem. Mogę pozwolić administratorowi dodawać osoby bez edycji istniejących danych. Mogę też pozwolić mu zmieniać stawki bez prawa do zmiany pozostałych danych.

Do obsługi cudzej karty wymagam podglądu pracowników. Podgląd i zapis wynagrodzeń kontroluję oddzielnie. Przy resecie nadal chronię konto właściciela, a reset innego administratora uzależniam od pełnego dostępu technicznego.

Zaznaczenie traktuję jako zgodę wynikającą z roli ADMIN. Odznaczenie zapisuję jako indywidualny DENY. Nie zmieniam tutaj funkcji zarządu ani praw stanowiska. Każde ograniczenie odbiera status pełnego administratora technicznego.

Panel i jego API udostępniam tylko właścicielowi. Nie pozwalam innemu administratorowi omijać tej reguły przez dawny formularz zmiany dostępu administratora. Właściciela wykluczam z listy edytowanych kont.

## Jak zapisuję decyzję

Przy zapisie sprawdzam expectedVersion z iam.credentials.security_version. Odrzucam nieaktualną wersję kodem 409. Nie nadpisuję równoczesnej decyzji z drugiego okna.

Po zmianie zwiększam security_version. Przy kolejnym żądaniu unieważniam wcześniejsze sesje administratora. W historii konta zapisuję właściciela, datę i rodzaj zmiany. W audycie utrwalam wartości przed zmianą i po niej, bez haseł.

W API używam GET /api/v1/administration/account-permissions i POST /api/v1/administration/account-permissions/{id}. Nowe prawo hr.create oddzielam od hr.manage migracją V33. Zachowuję wcześniejsze zakazy zarządzania pracownikami również dla dodawania pracowników.

## Jak tworzę konto

W formularzu pracownika mogę utworzyć login i podać hasło początkowe albo pozostawić je do wygenerowania. Wymagam accounts.create i dostępu do danych pracownika. Nie wymagam prawa resetowania cudzych haseł ani edycji istniejącej karty do samego utworzenia loginu.

Losowe hasło generuję przez SecureRandom i pokazuję jednorazowo po zapisie. Przekazuję je pracownikowi bezpiecznym kanałem. Nie zapisuję go w localStorage, audycie ani logach. Konto, pracownika i powiązane dane tworzę w transakcji.

## Jak przechowuję hasła

W bazie utrzymuję hashe BCrypt z kosztem 12 i losową solą. Nie mogę odczytać istniejącego hasła. Przy pierwszym logowaniu i po resecie wymagam ustawienia własnego hasła.

Przy zmianie własnego hasła sprawdzam obecne hasło. Nowe musi być inne, mieć co najmniej 12 znaków i nie więcej niż 72 bajty UTF-8. Nie przycinam automatycznie wpisanego hasła. Zmiana własnego hasła i reset unieważniają poprzednie sesje.

APP_ADMIN_PASSWORD wykorzystuję wyłącznie do pierwszej inicjalizacji pustej tabeli kont. Aktualizacja aplikacji nie resetuje istniejących haseł.

## Jak chronię profile

Każdemu pracownikowi pozwalam otworzyć własny profil, umowy, wynagrodzenie, narzędzia i historię. Cudze dane udostępniam według uprawnień HR. Przy braku podglądu wynagrodzeń nie zwracam cudzych stawek w API.

Przy stawce godzinowej mogę pokazać szacunek miesięczny: stawka * godziny tygodniowe * 52 / 12. Nie traktuję go jako faktycznej wypłaty ani rozliczenia obecności.

## Jak sprawdzam panel

Testem database/sqlserver/tests/administrator-permissions.mjs sprawdzam właściciela, niezależne przełączniki, blokady API, historię, wygaszanie sesji oraz nieaktualne i równoczesne zapisy. Używam wyłącznie izolowanej bazy uiwms_schema_test i backendu na porcie 18080.
