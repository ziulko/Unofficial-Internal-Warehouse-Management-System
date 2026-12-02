# Organizacja, zarząd i grupy - Update 38

Opisuję tutaj organizację firmy i grupy. Funkcje organizacyjne oddzielam od roli administratora i uprawnień HR.

## Trzy oddzielne pojęcia

1. Hierarchia organizacyjna: właściciel  do  członkowie zarządu  do  szefowie działów  do  pracownicy.
2. Stanowisko w słowniku działu: nazwa, obowiązki i kontrolowane przywileje operacyjne.
3. Rola techniczna konta: np. administrator systemu, z odrębnymi ograniczeniami dostępu do płac, haseł i administracji.

Migracja V17 dodaje osobny dział `ADMINISTRATION` (Administracja). Nie przenosi do niego automatycznie istniejących pracowników i nie mianuje rzeczywistych osób. Szef Administracji jest szefem działu tak jak szef Magazynu; techniczne konto ADMIN nie jest automatycznie członkiem zarządu. Właściciel nadal pochodzi z pojedynczego rekordu iam.company_owner i nie jest zmieniany formularzami tego modułu. Jeśli konto właściciela nie zostało powiązane, widok pokazuje brak wskazania.

## Zarządzanie strukturą

- Tylko właściciel powołuje i odwołuje zarząd oraz przypisuje nadzór nad działami. Administrator z `organization.manage` i aktywny członek zarządu mogą złożyć uzasadniony wniosek o odwołanie. Sam wniosek nie zmienia funkcji. Właściciel zatwierdza lub odrzuca go w Organizacji, a obie strony otrzymują powiadomienia. Zgłaszający widzi wyłącznie własne wnioski; właściciel wszystkie.
- Członek zarządu wymaga aktywnego konta, aktualnego zatrudnienia i roli BOARD_MEMBER. Właściciel może równocześnie należeć do zarządu także bez własnej karty zatrudnienia; odwołanie z zarządu nie odbiera własności. Może powoływać/odwoływać szefów tylko działów, nad którymi powierzono mu nadzór. Nie zmienia składu zarządu ani własnego zakresu nadzoru.
- Szef działu wymaga roli DEPARTMENT_HEAD w zakresie działu oraz bieżącego przypisania i zatrudnienia. Mianowanie nie jest skutkiem wpisania słowa Kierownik w nazwie stanowiska. Funkcja szefa pozwala nadal korzystać wyłącznie z przyznanej puli delegowania.
- Kierownicy zarządzają grupami swojego działu, z kontrolą `groups.manage`. Nie mianują zarządu ani innych szefów.
- Członek zarządu i lider grupy nie otrzymują przez funkcję praw HR, wynagrodzeń, kont, haseł ani zatwierdzania zamówień. Te ostatnie nadal wymagają wskazania konkretnej aktywnej księgowej w regule zamówień.

Struktura nie jest drzewem dowolnych przełożonych: ma zdefiniowane poziomy, zakresy działów i oddzielny nadzór zarządu. Zapobiega to cyklom i tworzeniu sobie nadrzędnych uprawnień. Osoba może pełnić więcej niż jedną funkcję; wyświetlany poziom jest najwyższym aktualnym poziomem. W dziale może być więcej niż jeden szef.

Odebranie funkcji lub zmiana działu/zatrudnienia jest sprawdzana na żywo przez backend. Pozostawiony historyczny wpis IAM nie daje uprawnień po odejściu z działu. Widok oznacza nieaktywne nominacje i pozwala uprawnionym osobom je usunąć. Odwołanie z zarządu usuwa przypisany tej osobie nadzór działów; szefowie tych działów pozostają.

Zmiany nominacji i nadzoru wymagają expectedRevision. Blokada wspólnego rekordu struktury i ponowne sprawdzenie uprawnień po jej uzyskaniu chronią przed równoczesną zmianą nadzoru i spóźnioną nominacją. Nie unieważniamy sesji tylko z powodu zmiany funkcji; uprawnienia backendowe są aktualne przy każdym żądaniu, a etykieta konta aktualizuje się po odświeżeniu/zapisie widoku organizacji.

## Potwierdzenie właściciela - V31

Nowe endpointy: POST `/board-removals` (targetUserId, reason, expectedRevision), POST `/board-removals/{id}/decision` (approved, expectedRevision), POST `/owner-board` (enabled, expectedRevision). Decyzja wymaga sesji właściciela, nie deklaracji w formularzu. Zapis zachowuje autora, czas i status. Wniosek jest związany z konkretnym powołaniem; nie może odwołać kolejnego powołania tej samej osoby. Bezpośrednie odwołanie zamyka oczekujące wnioski. Unikalny indeks dopuszcza jeden oczekujący wniosek na osobę, a wspólna wersja struktury odrzuca spóźnione i równoczesne decyzje (409).

Pełny administrator pozostaje administratorem technicznym, ale nie może ominąć potwierdzenia właściciela przez endpoint nominacji ani samodzielnie mianować szefa działu. Szefa powołuje właściciel lub zarząd nadzorujący dany dział. Grupami nadal zarządza się według dotychczasowych zakresów.

## Grupy

`org.work_groups` określa dział, nazwę, typ TEAM/PROJECT/DUTY, opis celu, lidera i aktywność. To przygotowanie do późniejszych projektów i obowiązków, nie pełny moduł zadań/projektów. Pierwsza wersja obejmuje grupy jednego działu; przyszłe zespoły międzydziałowe wymagają osobnych reguł zakresu.

Grupa może mieć do 200 osób. Jedna osoba może należeć do wielu grup i prowadzić kilka. Lider jest automatycznie członkiem. Nie musi mieć technicznego konta administratora; bez konta aplikacji pełni funkcję organizacyjną, ale nie zaloguje się do zarządzania składem.

Lider aktualnie zatrudniony w dziale może zmieniać wyłącznie skład własnej aktywnej grupy. Nie zmieni lidera, działu, nazwy ani statusu grupy. Szef/nadzorujący zarząd/pełny administrator mogą tworzyć, edytować, wyznaczać nowego lidera i archiwizować grupę w swoim zakresie. Archiwizacja zachowuje zapisany skład i historię; nie jest trwałym usunięciem. Przy ponownym uruchomieniu aktywny skład musi być aktualny. Osoby spoza działu trzeba usunąć, a nieaktualnego lidera zastąpić.

Przeniesienie do innego działu lub koniec zatrudnienia odbiera efektywny dostęp lidera. Grupa pokazuje ostrzeżenie zamiast usuwać historyczne członkostwo. Zmiana stanowiska w obrębie tego samego działu nie usuwa niezależnie powierzonej funkcji lidera.

Skład przechowuje historię przyjęć/wyjść w org.work_group_members. Okres członkostwa nie jest ewidencją czasu pracy ani okresu aktywności grupy. Wersja grupy chroni przed nadpisaniem równoległych zmian; aktualizacja członków odświeża również tę wersję. Powołanie lidera, zmiany składu i funkcji są zapisywane w historii pracownika. Audyt grup zawiera autora, czas i snapshot konfiguracji. Operacje są transakcyjne.

## Widoczność

Zakładka Organizacja udostępnia wewnętrzny spis właściciela, zarządu i szefów działów bez e-maili, umów i płac. Grupy są widoczne w zakresie aktualnego działu lub nadzoru; zarchiwizowane na liście widzą zarządzający. Profile pracowników zachowują dotychczasowe ograniczenia HR. Własny profil pokazuje funkcję, przełożonych/nadzór i aktualne grupy. Lista pracowników pokazuje poziom oraz prowadzone grupy; lista pozostaje chroniona przez HR.

## API i testy

- GET `/api/v1/organization`: struktura, uprawnienia w zakresie i dostępne grupy.
- GET `/api/v1/organization/people?departmentId=...`: minimalna lista osób z działu, tylko dla uprawnionych zarządzających/lidera. Bez parametru - lista do nominacji zarządu, tylko dla pełnego zarządzającego.
- POST `/appointments`, POST `/supervision`: względem powyższego prefiksu, z expectedRevision.
- POST `/groups`, GET/POST `/groups/{id}`, POST `/groups/{id}/members`: zapis/edycja z expectedVersion.
- GET `/employees/{id}` względem prefiksu organizacji: funkcje i grupy osoby, tylko sama osoba lub HR.

Test `database/sqlserver/tests/organization-groups.mjs` używa wyłącznie izolowanego backendu 18080 i uiwms_schema_test. Obejmuje zakres nadzoru, nominacje, brak niejawnego dostępu HR/płac/haseł, ograniczenia lidera, grupy projektowe/wiele grup, historię, równoczesne edycje, archiwizację i odebranie dostępu po zmianie działu/odwołaniu.
