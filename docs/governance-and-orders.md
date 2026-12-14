# Katalog uprawnień i zamówienia - Update 11

Prawa do operacji definiuję w katalogu, przydzielam działom i wykorzystuję przy obsłudze zamówień. Prawa administratorów konfiguruję osobno jako właściciel w sekcji Uprawnienia kont.

## Podział odpowiedzialności

- `iam.modules`: katalog modułów. Moduły dodane formularzem mają prefiks `custom.` i są planowane.
- `iam.permission_catalog`: opis praw, moduł, możliwość delegowania i flaga zaimplementowanej kontroli. Nowe prawa z UI nie dają dostępu, również właścicielowi, dopóki moduł nie wdroży ich sprawdzania.
- `org.delegable_permissions`: prawa operacyjne udostępnione przez implementację modułu. Migracja V13 usuwa dawną zamkniętą listę CHECK; dodawanie kolejnych modułów nie wymaga zmiany kodu formularza stanowiska.
- `org.department_permission_pool`: dostępność prawa dla stanowisk danego działu i osobna zgoda na wykonywanie/delegowanie przez jego kierowników. Pulę zmienia właściciel lub pełny administrator z `system.manage` i `canManageAccess`. Kierownik nie zmienia puli ani zasad zatwierdzania. Własny DENY nadal ma pierwszeństwo.
- `org.position_permissions`: checkbox zaznaczony = ALLOW, odznaczony = DENY. Backend wylicza zakazy z dopełnienia zaznaczonych praw; pominięcie pola nie pozwala obejść domyślnego braku zgody. V15 wymaga jawnej zgody operacyjnej: zwykła rola IAM nie wystarcza. Aktywna pula i aktualne zatrudnienie są obowiązkowe. Właściciel ma pełny dostęp do zaimplementowanych praw.

Nie można delegować płac, HR, haseł, administracji ani ogólnego zatwierdzania zamówień przez stanowisko. Stanowiska nie zawierają odczytu/wysyłania wiadomości z czatów. V13 usuwa te dwie reguły z dotychczasowych stanowisk i pul. Istniejący katalog IAM zachowuje kody czatu dla zgodności; w komunikatorze sprawdzam członkostwo w konkretnej rozmowie przy dostępie do wiadomości i załączników. Nie nadaję dostępu do czatu przez stanowisko.

Nowa pula nie jest automatycznie przyznawana nowemu działowi. Dział pojawi się w konfiguracji, administrator zaznaczy potrzebne przywileje. Wyłączenie puli odbiera ALLOW wynikające ze stanowisk, zachowując zapisane DENY. Uprawnienie niedostępne kierownikowi nie może zostać przez niego nadane ani odblokowane. Samo zachowanie wcześniejszego, nieaktywnego nadania podczas edycji opisu nie aktywuje go ponownie.

## Konfiguracja zamówień

1. Dodaj pracowników z kontami i aktualnym przypisaniem do działu o kodzie `ACCOUNTING` (Księgowość).
2. W Administracji wybierz pulę praw działu, w tym prawo składania zamówień i zgodę na delegowanie przez kierownika.
3. W Moim dziale nadaj właściwym stanowiskom prawo tworzenia zamówień. Checkboxy nowego stanowiska są odznaczone.
4. W Administracji utwórz regułę dla pary dział/kategoria: lista konkretnych osób z księgowości, opcjonalny limit kwoty pojedynczego zamówienia w PLN, aktywność. Przykład: Magazyn / Materiały budowlane i Księgowość / Artykuły biurowe, każda z własnymi zatwierdzającymi.
5. Pracownik w Zamówieniach wybiera przyznaną kategorię, opisuje pozycje, ilości, jednostki i szacowane ceny, następnie składa wniosek. Suma liczona jest na serwerze, z zaokrągleniem każdej pozycji do 4 miejsc. Ten etap nie wysyła zakupu do dostawcy i nie realizuje płatności.
6. Jedna z wyznaczonych osób podejmuje decyzję. Konto administratora lub właściciela samo w sobie nie daje prawa decyzji; konieczne jest wskazanie w regule i aktualne zatrudnienie w księgowości. Własnych zamówień nie można zatwierdzać ani odrzucać.

Brak reguły, niedozwolona kategoria, przekroczenie limitu lub brak innej dostępnej osoby zatwierdzającej blokują złożenie. Przed decyzją ponownie sprawdzam aktualne zatrudnienie, aktywność konta, aktualną listę zatwierdzających, indywidualny DENY `orders.approve`, aktywność reguły/działu/kategorii i limit. Zmiana reguły dotyczy też oczekujących wniosków. Wersja rekordu oraz blokada transakcyjna chronią przed dwiema decyzjami naraz. Trigger SQL niezależnie odrzuca decyzję niewskazanej osoby, po odejściu z księgowości lub dla własnego zamówienia. Klucze i CHECK z V14 wiążą zamówienie z regułą tego samego działu i wymagają kwoty PLN.

Historia decyzji zawiera autora, czas, decyzję i uzasadnienie; jest dostępna w szczegółach. Audyt konfiguracji przechowuje autora, czas oraz zapis aktualnych wartości puli/reguły. Poprzednie zdarzenia pozostają zachowane. Historyczne zamówienia bez reguły nie stają się automatycznie dostępne do decyzji.

Zakres obecnej wersji: własne wnioski, podgląd działu z prawem orders.read, kolejka wskazanych księgowych, podgląd administracyjny; do 200 najnowszych dostępnych wniosków. Kategorie pozycji są deklarowane przy składaniu i weryfikowane przez osobę zatwierdzającą. Automatyczne powiązanie pozycji z katalogiem produktów, dostawcami, budżetem okresowym, kolejne etapy zatwierdzania i dostawy są przyszłymi rozszerzeniami.

## Dodawanie nowej funkcji, np. maszyn

1. Administrator może wcześniej opisać planowany moduł oraz przywilej w UI. Nie nada to dostępu.
2. Implementacja modułu sprawdza na backendzie `iam.has_permission(userId, code, departmentId)` i własne ograniczenia zasobu (np. konkretnej maszyny). Nie wolno polegać na widoczności przycisku.
3. Migracja modułu aktywuje rekordy `is_implemented`, udostępnia bezpieczne prawa w `org.delegable_permissions` i nadaje potrzebne granty runtime. Nie aktywujemy modułów przez zwykły checkbox administratora bez implementacji.
4. Administrator przyznaje prawo właściwym działom i kierownikom w istniejącym formularzu. Kierownik nadaje je wybranym stanowiskom.

## API i testy

Konfiguracja: GET `/api/v1/governance`; POST `/modules`, `/permissions`, `/pools/{departmentId}`, `/categories`, `/rules` względem tego prefiksu. Pula wymaga `expectedRevision`, edycja reguły `expectedVersion`.

Zamówienia: GET `/api/v1/orders/context`, GET/POST `/api/v1/orders`, GET `/{id}`, POST `/{id}/decision` z `expectedVersion` i `APPROVE`/`REJECT`.

Testy integracyjne `database/sqlserver/tests/governance-orders.mjs` uruchamiamy wyłącznie na `uiwms_schema_test` i porcie 18080. Obejmują blokadę praw planowanych i HR, delegowanie, domyślny DENY, brak praw czatu, kategorie i limity, konkretne księgowe, SQL trigger, blokadę własnej decyzji, konkurencyjne decyzje, odejście pracownika oraz wyłączenie reguły. Scenariusze tworzą i usuwają wyłącznie fikcyjne dane.

V15: brak stanowiska/nadania nie daje pracownikowi praw operacyjnych. Wyłączenie puli blokuje je także przy dawnym globalnym wpisie roli. Właściciel i globalny administrator zachowują administracyjny dostęp; indywidualny DENY i DENY stanowiska nadal ograniczają administratora.
