# Edycja pracowników i historia zatrudnienia

Opisuję tutaj edycję pracowników. Nowe karty dodaję na podstawie hr.create, istniejące dane zmieniam na podstawie hr.manage, a stawki zmieniam na podstawie compensation.manage bez wymogu hr.manage. Do cudzej karty nadal wymagam hr.read.

## Dostępne operacje w profilu

- **Edytuj dane:** imię, nazwisko i e-mail.
- **Awans / zmień stanowisko lub dział:** nowe stanowisko, nowy dział lub obie zmiany z datą obowiązywania. Pozostawienie tego samego działu pozwala zapisać sam awans.
- **Edytuj umowę:** korekta rodzaju, numeru, dat i godzin tygodniowych; poprzednie wartości pozostają w audycie.
- **Dodaj kolejną umowę:** osobny rekord umowy, opcjonalnie z zakończeniem poprzedniej dzień wcześniej. Nie usuwam wcześniejszej umowy.
- **Zmień stawkę:** nowa kwota i data obowiązywania. Późniejsza data tworzy kolejny okres stawki i zamyka poprzedni; data początku ostatniej stawki oznacza korektę, z zachowaniem poprzednich wartości w historii.
- **Okresy zatrudnienia:** osobne wpisy dla pierwszego zatrudnienia i każdego powrotu do firmy, z możliwością zamknięcia okresu.

Do edycji danych, umów i przypisań wymagam globalnej roli administratora lub właściciela oraz `hr.read` i `hr.manage`. Przy samej zmianie stawki wymagam `hr.read` i `compensation.manage`, bez `hr.manage`. Jeżeli skrócenie umowy lub zatrudnienia musi zamknąć okresy stawek, również wymaga tego uprawnienia. Zwykły pracownik może odczytać własny profil i historię, ale nie zmienia swojej umowy ani wynagrodzenia.

## Okresy zatrudnienia i powroty

Przykład: 2018-01-01-2020-12-31 i 2024-03-01-bez daty zakończenia to dwa okresy, z przerwą pomiędzy nimi. Powrót nie tworzy nowej karty osoby ani kolejnego konta z tym samym e-mailem.

1. W profilu wybierz **Edytuj okres / zakończ zatrudnienie** i podaj ostatni dzień danego okresu.
2. Zapis zamknie wykraczające poza ten dzień umowy, stawki i przypisania działów/stanowisk. Początki istniejących rekordów muszą nadal mieścić się w okresie; nie usuwam przyszłych ani historycznych rekordów, aby wymusić pasowanie.
3. Przy powrocie wybierz **Dodaj powrót do firmy** z nową datą początku.
4. Dodaj odpowiednią umowę oraz przypisanie działu i stanowiska na datę powrotu.

Okresy są domknięte datami dziennymi i nie mogą się nakładać. Umowy oraz zmiany działu muszą mieścić się w okresach zatrudnienia. Przerwy pozostają bez przypisania do działu. Daty w `hr.employees` są jedynie podsumowaniem pierwszego zatrudnienia i końca najnowszego okresu; źródłem historii jest `hr.employment_periods`. Zakończenie zatrudnienia zmienia dane HR, a nie stan konta logowania - blokowanie kont jest osobną operacją administracyjną.

## Historia zmian

Sekcja **Historia zmian profilu** pokazuje ostatnie 300 zmienionych pól: autora, czas zapisu, datę obowiązywania, pole oraz poprzednią i nową wartość. Zmiany są zapisane w `hr.employee_changes` w tej samej transakcji co dane. Nieudany zapis, konflikt e-mail lub brak uprawnień nie pozostawiają częściowych zmian ani fałszywego wpisu w historii.

Zmiany kwot, waluty, rodzaju i dat stawek są oznaczone jako finansowe. Bez `compensation.read` nie są zwracane przez API przy cudzych profilach. Własne wynagrodzenie i jego historia pozostają dostępne pracownikowi. Nie zapisuję wartości wynagrodzeń do ogólnego dziennika kont; tam trafia tylko rodzaj operacji i identyfikator pracownika.

Każda edycja przekazuje `expectedVersion` z profilu. Serwer blokuje rekord pracownika na czas transakcji i odrzuca zapis przestarzałej wersji kodem HTTP 409. Wtedy należy wrócić do listy i otworzyć profil ponownie.

## E-mail i nazwy osób

- Podany e-mail jest przycinany i zamieniany na małe litery. `anna@example.invalid` oraz ` anna@example.invalid ` oznaczają ten sam adres.
- Unikalny indeks SQL `ux_employee_email_normalized` blokuje duplikat również przy równoczesnych zapisach i próbie bezpośredniego INSERT/UPDATE w SQL. Inny numer umowy nie pozwala obejść blokady.
- E-mail pozostaje opcjonalny; wiele osób bez podanego e-maila jest dozwolonych. Imię i nazwisko nie są unikalnym identyfikatorem osoby.
- Imię i nazwisko muszą zawierać litery. Akceptujemy Unicode, m.in. polskie znaki, spacje, łączniki i apostrofy; odrzucamy cyfry i wpisy takie jak `123`, `Anna123`, `---`.
- Walidacja działa w przeglądarce oraz niezależnie w API, przy dodawaniu i edycji. Nie poprawia automatycznie starych błędnych imion - można je teraz skorygować w profilu.

Przed utworzeniem indeksu użytkownik zatwierdził zachowanie adresu na starszej karcie i wyczyszczenie go z nowszych duplikatów. Migracja V9 zachowuje wszystkie karty, konta i umowy, a usunięty adres zapisuje w chronionej historii jako operację systemową. V10 przepisuje dotychczasowe daty zatrudnienia do pierwszego okresu każdej osoby; wcześniejszych przerw nie odgadujemy - trzeba je uzupełnić na podstawie rzeczywistych danych.

## API

Wszystkie POST wymagają sesji i tokenu CSRF:

- `POST /api/v1/employees/{id}/personal`
- `POST /api/v1/employees/{id}/department`
- `POST /api/v1/employees/{id}/contracts`
- `POST /api/v1/employees/{id}/contracts/{contractId}`
- `POST /api/v1/employees/{id}/contracts/{contractId}/rates`
- `POST /api/v1/employees/{id}/employment-periods`
- `POST /api/v1/employees/{id}/employment-periods/{periodId}`
- `GET /api/v1/employees/{id}/changes`

## Weryfikacja

Skrypt `database/sqlserver/tests/employee-edits.mjs` działa na izolowanym backendzie localhost:18080 i bazie `uiwms_schema_test`. Sprawdza nazwy Unicode, duplikaty e-mail przy dodawaniu/edycji i bezpośrednim SQL, wyścig dwóch zapisów, korekty profilu, awanse, zmiany działu, kolejne umowy, podwyżki, historię przed/po, autorów, konflikty wersji, ograniczonego administratora oraz zakończenie zatrudnienia i powrót po przerwie z nową umową.

Potwierdziłem też HTTP 400 dla imienia `123` na wdrożonym API głównej aplikacji. W przeglądarce na syntetycznych danych sprawdzono `patternMismatch` dla `123`, zapis podwyżki i awansu oraz zachowanie wybranego działu po asynchronicznym załadowaniu słownika. Interfejs podglądu i głównej aplikacji korzysta z tego samego obrazu frontendu.


## Widoki pracowników - Update 35

Lista pracowników używa dotychczasowego GET /employees (10 wyników na stronę, wyszukiwanie wieloma słowami, attentionOnly). Licznik kart dotyczy aktywnego wyszukiwania, statystyki uwagi pozostają firmowe. Szczegóły przyczyn są rozwijane przy osobie; zbiorowe przeniesienie pozostaje dostępne dla osób z prawem zarządzania pracownikami. Dział i e-mail pochodzą z istniejącej odpowiedzi API, bez dodatkowego pobierania danych poufnych.

EmployeeProfile otwiera sekcje personal/employment/tools/organization/account/history wspólnego ProfileDetails. W nagłówku nie ma kwot wynagrodzeń ani haseł. Zapis aktualizuje kartę i listę; kontrola wersji i uprawnienia API pozostają używane. Dane jednorazowe utworzonego konta są centralnym komunikatem, nie powracają po ukryciu i zmianie sekcji.

Widoczność edycji wymaga canViewEmployees i canManageEmployees. Stawki są renderowane wyłącznie przy profile.compensationVisible, edycja stawek dodatkowo wymaga canManageCompensation. Konto używa osobnych canResetPassword, canManagePermissions i historyVisible z backendu; historia zmian profilu zachowuje filtrowanie wynagrodzeń. W profilu administracyjnym nie można zmieniać cudzego układu pulpitu.

Test ui-employees-access.mjs w trybach readonly/editor/full dotyczy wyłącznie fikcyjnego __ui_preview_admin w uiwms_schema_test. Sprawdza flagi dostępu, odfiltrowanie kwot w API, odmowę niedozwolonej edycji i resetu oraz brak dostępu zwykłego pracownika do listy i cudzego profilu. Po zakończeniu przywrócić full lub usunąć fikcyjne dane standardowym cleanup.
