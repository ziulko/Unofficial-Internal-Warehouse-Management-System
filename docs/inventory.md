# Magazyn i zamówienia - Update 18

W magazynie prowadzę katalog produktów, lokalizacje, stany i ewidencję urządzeń. Przy każdej operacji zachowuję zakres magazynu, historię oraz kontrolę uprawnień.

W katalogu i na liście stanów przy produkcie jest "Przyjmij towar", zgodnie z uprawnieniami lokalizacji. Przyjęcie wybiera produkt i domyślnie jego zatwierdzone zamówienie, jeśli takie istnieje; przy wielu dostawach wybierz właściwą pozycję. Przyjęcie niezależne nie rozlicza zamówienia, o czym informuje ostrzeżenie. Wydanie wielu materiałów i narzędzi rozpoczyna się osobnym przyciskiem "Nowe wydanie" u góry Magazynu.

## Katalog i warianty

Każda pozycja katalogowa to osobny wariant SKU. Rodzina łączy np. płyty GK, ale płyta zielona, czerwona i biała mają różne SKU i oddzielne stany. Nazwa, marka, jednostka podstawowa i cechy opisują dokładny wariant. Katalog można przeszukiwać wieloma słowami po SKU, rodzinie, nazwie, marce oraz wartościach cech. Lista jest stronicowana po 20 wpisów.

Wykorzystano istniejący schemat kategorii i typowanych cech: TEXT, NUMBER, BOOLEAN oraz istniejące CHOICE. Dodałem definicje wymiarów, zastosowania/powłoki, modelu, baterii w zestawie, liczby baterii, ładowarki, własnego opakowania, rodzaju opakowania i dodatkowych akcesoriów. Kategorie początkowe obejmują płyty GK, wkręty, gwoździe, cement, farby, narzędzia, materiały pozostałe oraz artykuły biurowe. Kolor jest tekstem, aby obsługiwać zarówno kolory płyt, wykończenie wkrętów, jak i kody farb.

Przykład wkrętu: rodzina Wkręty, SKU WK-DREWNO-45-CZ, zastosowanie drewno, kolor czarny, powłoka fosfatowana, średnica 3,5 mm, długość 45 mm. Inna długość lub zastosowanie to nowy SKU, a nie zmiana stanu tego samego wariantu.

Narzędzia mają ewidencję SERIAL i jednostkę Sztuka. Źródło zasilania jest wymagane, liczba baterii musi być całkowita i zgodna z oznaczeniem baterii w zestawie. Marka, model, platforma baterii, napięcie i pojemność pozwalają opisać zestaw. Cechy Tak/Nie domyślnie mają wartość Nie. Brak podanej opcjonalnej wartości tekstowej/liczbowej nie oznacza zera. Nowe kategorie, cechy tekstowe/liczbowe/Tak-Nie, jednostki, magazyny i lokalizacje dodaje uprawniony zarządzający katalogiem.

SKU nie można zdublować. Produktów z historią nie usuwam; można wyłączyć je z nowych zakupów. Używany produkt nie może zmienić jednostki podstawowej ani ewidencji BULK/SERIAL. Zmiany cech i nazwy są możliwe, ale dokumenty i istniejące zestawy zachowują swoje kopie danych. Zapis edycji wymaga aktualnej wersji.

## Jednostki i opakowania

Stan materiałów jest prowadzony wyłącznie w jednostce podstawowej. Produkt może mieć do 10 dodatkowych jednostek z przelicznikiem: 1 worek tego cementu = 25 kg, 1 pudełko tych wkrętów = 1000 sztuk. Przeliczniki dotyczą konkretnego SKU. Jednostka podstawowa zawsze ma przelicznik 1. Narzędzia przyjmujemy i zamawiamy w sztukach.

Dokładność ilości jest kontrolowana według jednostki, np. Sztuka i Worek mają 0 miejsc dziesiętnych, Kilogram ma 3. Nie zaokrąglamy po cichu niepoprawnych ilości. Ilość po przeliczeniu musi także odpowiadać jednostce podstawowej i zakresowi DECIMAL(19,6).

## Zamówienie i dostawa

Kategorie magazynowe są powiązane z kategoriami zakupów. Administrator może zmienić to powiązanie w Słowniki i lokalizacje. Np. materiały budowlane nie zostaną zamówione jako artykuły biurowe, chyba że uprawniony zarządzający świadomie zmieni klasyfikację. Dział musi mieć aktywną zasadę i wskazane księgowe dla wybranej kategorii zakupów; utworzenie katalogu nie nadaje automatycznie nowych zasad ani uprawnień. Dla wcześniej utworzonych kont i zasad TEST można ustawić powiązanie odpowiedniej kategorii z TEST - materiały budowlane zamiast dodawać rzeczywiste uprawnienia zakupowe.

Formularz zamówienia pozwala wskazać SKU oraz jedną z jego jednostek. Serwer ustala opis z katalogu i kopiuje wariant, cechy, markę oraz przelicznik do order_lines. Kopia zachowuje dane również po zmianie produktu lub przelicznika. Opis ręczny nadal działa dla zakupów bez ewidencji, ale taka pozycja nie może automatycznie zasilić stanu.

Pozycje katalogowe mają magazyn docelowy. Gdy nie wskazano go jawnie, serwer wybiera aktywny magazyn działu, następnie MAIN, następnie pierwszy aktywny. Magazynier może przyjąć zatwierdzoną dostawę zamówioną przez inny dział, jeśli skierowano ją do jego magazynu. Lista przyjęć pokazuje minimum danych logistycznych bez cen; to prawo nie nadaje dostępu do całego cudzego zamówienia.

Złożenie ani zatwierdzenie zamówienia nie zmienia stanu. Przyjęcie wymaga statusu APPROVED lub ORDERED i właściwego magazynu docelowego. Odbiorca wskazuje lokalizację, ilość w jednostce zamówienia i referencję dokumentu (np. WZ dostawcy/PZ). Wpisana ilość jest przeliczana według kopii z zamówienia, a nie dzisiejszej oferty. Możliwe są przyjęcia częściowe. Nie można przekroczyć ilości zamówionej; pełny odbiór wszystkich pozycji zmienia zamówienie na RECEIVED. Zamówienie mieszane z niepowiązanymi pozycjami ręcznymi nie stanie się automatycznie w pełni odebrane, ponieważ tych pozycji nie odbieramy przez magazyn.

Istniejące zamówienia bez pozycji katalogowych pozostają obsługiwane jak wcześniej. Dotychczasowym pozycjom z nieustalonym przelicznikiem nie dopisuję go na podstawie obecnego katalogu. Przyjęcie niezależne, np. stan początkowy lub dostawa bez obsługiwanego zamówienia, wymaga referencji i prawa warehouse.stock.receive; nie tworzy ani nie zatwierdza zakupu.

## Stany i egzemplarze

Materiały korzystają z księgi stock_movements i procedury post_stock_movement. Przyjęcie zwiększa saldo, wydanie zmniejsza. Procedura blokuje saldo, kontroluje uprawnienie przyjęcia/wydania i nie dopuszcza stanu ujemnego. Nie ma bezpośredniego formularza nadpisującego ilość.

Każde narzędzie wymaga osobnego unikalnego numeru ewidencyjnego, może mieć numer seryjny producenta i uwagi do rzeczywistego wyposażenia. W dostawie można przyjąć do 100 egzemplarzy jednocześnie, każdy musi mieć numer; liczba musi odpowiadać przyjmowanym sztukom. Przy zakupie kopia wyposażenia pochodzi z zamówienia, przy przyjęciu niezależnym z bieżącego katalogu. Egzemplarz zachowuje ją po późniejszej zmianie oferty, np. usunięciu ładowarki z nowego zestawu. Uwagi pozwalają odnotować dodatkowy uchwyt, brak lub uszkodzenie akcesorium; nie są pełną kontrolą kompletności przy zwrocie.

Wydanie narzędzia wymaga wskazania konkretnego dostępnego egzemplarza i aktualnie zatrudnionej osoby. Zapisuję autora, datę, pracownika i referencję. Zwrot zamyka przypisanie i przywraca AVAILABLE. Statusy SERVICE i RETIRED istnieją w schemacie, ale ich pełna obsługa będzie dalszym rozszerzeniem. Nieaktywny wariant można nadal wydać ze stanu, przyjąć na wcześniej zatwierdzone zamówienie lub zwrócić; nie można tworzyć dla niego nowych zakupów ani niezależnych przyjęć.

Stan narzędzi to liczba egzemplarzy AVAILABLE w lokalizacji, nie drugie niezależne saldo BULK. Historia zawiera osobną księgę operacji narzędzi. Lista pokazuje także egzemplarze wydane i ich odbiorców. Istniejącym starym egzemplarzom bez lokalizacji nie przypisujemy fikcyjnego położenia; wymagają świadomego uzupełnienia przed obsługą tym widokiem.

## Bezpieczeństwo i równoczesne operacje

Uprawnienia warehouse.read, warehouse.stock.receive i warehouse.stock.issue są sprawdzane na serwerze dla działu magazynu oraz aktualnej przynależności użytkownika (poza technicznym ADMIN/OWNER). Indywidualne i stanowiskowe DENY nadal działają. Katalog może przeglądać także osoba uprawniona do zamawiania, bez podglądu cudzych ilości. Zarządzanie katalogiem wymaga warehouse.catalog.manage. Lista osób do wydania narzędzia zawiera tylko ID i imię/nazwisko, bez HR, płac lub kont.

Przyjęcie jest jedną transakcją: blokada zamówienia, sprawdzenie wersji i ilości, blokada SKU, zapis przyjęcia, ruchu/egzemplarzy, ilości odebranej i audytu. Identyfikator UUID z hashem treści chroni przed naliczeniem tej samej dostawy drugi raz; ten sam UUID dla innych danych jest konfliktem. Stara wersja lub równoczesne nadmierne przyjęcie wymaga odświeżenia. Duplikat numeru narzędzia wycofuje całą dostawę, łącznie z pozostałymi egzemplarzami i ilością odebraną. Wydania materiałów są serializowane na SKU/saldzie. Narzędzia mają wersję i unikalne aktywne przypisanie; nie można wydać tego samego egzemplarza dwóm osobom równocześnie. Wersje są kodowane z bajtów do HEX w Javie, bez niejednoznacznego rzutowania ROWVERSION na tekst SQL.

## Minimum i zamówienie uzupełniające

W "Stany i wydania" przy produkcie wybierz "Ustaw minimum"; dla produktu bez stanu przycisk jest również w karcie katalogowej. Minimum i cel są osobne dla każdego magazynu, w jednostce podstawowej SKU. Minimum 0 wyłącza ostrzeżenia; aktywne minimum wymaga większego celu. Przy dostępnej ilości mniejszej lub równej minimum pojawia się żółte ostrzeżenie, również dla zera bez wcześniejszych dostaw. Liczymy dostępny towar ze wszystkich lokalizacji magazynu, a dla narzędzi wyłącznie dostępne egzemplarze. Ostrzeżenie jest niezależne od filtrów. "Pokaż braki" przełącza na listę wymagającą uwagi.

Ilość do uzupełnienia = max(0, cel - dostępne - nieprzyjęte otwarte zamówienia). Uwzględniane są SUBMITTED, APPROVED i ORDERED skierowane do magazynu, według przelicznika zapisanego w zamówieniu. Decyzja negatywna zwalnia tę ilość, a częściowe przyjęcie przenosi ją z oczekiwanej do dostępnej. Ostrzeżenie o stanie fizycznym pozostaje do przyjęcia, ale przy pokryciu celu zamówieniami nie proponujemy kolejnego zakupu.

"Zamów uzupełnienie" otwiera formularz ilości, jednostki/opakowania i ceny. Cena jest za wybraną jednostkę; po wybraniu worka aplikacja przelicza proponowaną ilość. Jeżeli pełne opakowanie przekracza brak, wybierz jednostkę podstawową lub mniejszą ilość. Zamówienie trafia do normalnego procesu zatwierdzenia, bez automatycznej decyzji czy wysłania do dostawcy. Obowiązują zasady kategorii, limit kwoty i wskazane aktywne księgowe. Nie ma obejścia braku reguły lub praw.

Konfiguracja minimum wymaga warehouse.catalog.manage i warehouse.read w dziale magazynu, odczyt ostrzeżeń warehouse.read, a uzupełnianie dodatkowo orders.create. Wersja chroni edycję progów; zapis zawiera autora, datę, magazyn i wartości w audycie. Uzupełnienia mają UUID i hash, a blokada reguły minimum chroni przed dwoma równoczesnymi uzupełnieniami tego samego braku. Ilości są ponownie weryfikowane na serwerze. API: GET /stock-alerts?locationId, GET/POST /products/{id}/stock-policy?locationId, GET /replenishment?locationId&productId, POST /replenishment.

## API i weryfikacja (pozostałe)

Katalog, stany i egzemplarze mają wspólne filtry kategorii oraz jednostki/opakowania, łączone z wyszukiwaniem wielowyrazowym. Katalog i stany dodatkowo rozróżniają materiały i narzędzia. Filtr zasilania korzysta ze słownika POWER_SOURCE (np. akumulatorowe, przewodowe, ręczne); lista egzemplarzy ma też filtr dostępności i wyszukiwanie po numerze ewidencyjnym, SN oraz pracowniku. Jednostka/opakowanie obejmuje jednostkę podstawową i przeliczniki SKU: cement w kg z przelicznikiem worka pojawi się po wybraniu worków. Stan nadal jest prezentowany w jednostce podstawowej.

GET /products, /stock i /assets przyjmują q, kind=MATERIAL|TOOL, categoryId, unitId i powerSourceId; /assets dodatkowo status=AVAILABLE|ISSUED. Puste parametry nie ograniczają wyników, warunki łączą się przez AND. Filtrowanie katalogu następuje w SQL przed liczeniem wyników i podziałem po 20 pozycji. Parametry są walidowane i wiązane, a znaki LIKE w wyszukiwaniu traktowane dosłownie. Uprawnienia i zakres lokalizacji są sprawdzane przed odczytem. Zasilanie egzemplarza pochodzi z kopii wyposażenia, z obsługą starszych kopii zawierających nazwę cechy zamiast kodu; przy braku kopii używany jest katalog. Kopie nowych zamówień zawierają również kody cech.

Prefiks /api/v1/inventory:

- GET /context, /products?q=...&page=..., /products/{id}, /lookup?q=....
- POST /products, /products/{id}: wariant, cechy, jednostki i expectedVersion przy edycji.
- POST /units, /definitions, /categories, /categories/{id}/purchasing-category, /warehouses, /locations.
- GET /stock?locationId=..., /assets?locationId=..., /history?locationId=....
- GET /receivable-orders?locationId=...; POST /receipts: requestId, produkt, lokalizacja, ilość, referencja, ewentualnie pozycja/wersja zamówienia i egzemplarze.
- POST /issues; GET /people?locationId=...; POST /assets/{id}/issue lub /return.

Migracja V21 rozszerza istniejący schemat. Tworzy podstawowy magazyn MAIN i lokalizację GENERAL, jeśli ich nie ma, oraz słowniki; nie tworzy rzeczywistych produktów, dostaw ani stanów. Test inventory.mjs używa wyłącznie backendu 18080 i uiwms_schema_test. Obejmuje warianty i cechy, przeliczniki i kopie danych, częściowe/pełne/ponawiane dostawy, blokadę niezatwierdzonych i nadmiernych przyjęć, różne działy/magazyn docelowy, zakresy, nieujemny stan, atomowe egzemplarze i ich wydania/zwroty, audyt oraz zgodność starych zamówień ręcznych.

## Wydanie zbiorowe - dokument WYD

"Nowe wydanie" otwiera wspólny formularz dla maksymalnie 50 różnych materiałów oraz 50 konkretnych egzemplarzy narzędzi z wybranej lokalizacji. Materiały mają ilości w jednostkach podstawowych SKU i aktualną dostępną ilość. Narzędzia wybiera się checkboxami po numerze ewidencyjnym/SN; można je wyszukiwać. Wskazany pracownik jest odbiorcą całego dokumentu i otrzymuje przypisanie wszystkich narzędzi. Odbiorca jest obowiązkowy dla narzędzi, a przy samych materiałach opcjonalny. Cel/projekt lub numer dokumentu jest wspólny, do 80 znaków.

"Potwierdź całe wydanie" zapisuje jedną transakcję: nagłówek WYD, wszystkie ruchy materiałów, wydania/przypisania narzędzi, kopie nazw/SKU/jednostek oraz audyt. Jeżeli jedna pozycja jest niedostępna, ilość niepoprawna, wersja narzędzia nieaktualna lub pracownik nie jest zatrudniony, wycofywane jest całe wydanie. Powtarzające się materiały/egzemplarze są odrzucane. Materiały nie mogą tworzyć ujemnego stanu, a narzędzie nie może trafić równocześnie do dwóch osób. Produkty i egzemplarze blokowane są w stabilnej kolejności.

UUID dokumentu i hash jego treści chronią przed podwójnym zapisem także przy równoczesnym ponowieniu. Ten sam UUID dla zmienionej treści jest konfliktem. Uprawnienia i zakres lokalizacji są sprawdzane przed obsługą ponowień. Zapis wymaga warehouse.read i warehouse.stock.issue w dziale lokalizacji, odczyt dokumentu warehouse.read. Nie rozszerzamy pul ani praw użytkowników. Ruchy używają dotychczasowych serwerowych operacji i historii; w ich opisie widnieje numer WYD. Pozycje dokumentu mają bezpośrednie klucze do ruchów magazynowych, bez przyznawania runtime prawa modyfikacji istniejącego rejestru.

Zakładka "Dokumenty wydań" pokazuje do 100 najnowszych dokumentów z odbiorcą, wydającym i datą Europe/Warsaw oraz szczegółami całego zestawu. Wcześniejsze pojedyncze operacje pozostają w "Historii ruchów". Zwrot narzędzia jest nadal osobną operacją przy egzemplarzu. Wydania zbiorowe są nieedytowalne; nie ma w tym etapie ich anulowania ani zbiorowego zwrotu materiałów.

Migracja V23. GET /api/v1/inventory/issue-documents?locationId, GET /issue-documents/{id}, POST /issue-documents: requestId, locationId, employeeId (opcjonalny dla materiałów), reference, materials [{productId, quantity}], assets [{assetId, expectedVersion}]. Test inventory.mjs obejmuje mieszane dokumenty, zakresy, duplikaty, wycofanie pierwszego poprawnego ruchu po błędzie kolejnego, ponowienia i wyścig o narzędzie.

## Katalog i karta produktu - Update 24

Kolumna typu i jednostki ma postać "Materiał | kilogram" albo "Narzędzie | sztuka". Obok znajduje się osobna ilość dostępna w wybranej lokalizacji, np. 125 kg lub 2 szt. Dla narzędzi liczymy dostępne egzemplarze, bez już wydanych. Podczas pobierania widać wielokropek, produkt bez przyjęć ma 0, a bez warehouse.read ilość jest ukryta. Filtry obejmują katalog i odpowiadające mu stany, również po przejściu między stronami listy.

"Karta produktu", "Edytuj" i "Nowy produkt" otwierają okno modalne nad aktualnym widokiem, zamiast sekcji na końcu listy. Okno ma własne przewijanie, widoczny przycisk zamknięcia, obsługę Escape i natywne ograniczenie fokusu. Błędy zapisu są widoczne w oknie. Zmiana minimum zamyka kartę i otwiera formularz progów w magazynie.

## Przyjęcie zbiorowe - dokument PZ

Osobny przycisk "Nowe przyjęcie" otwiera formularz podobny do wydania. Można połączyć do 50 pozycji dostawy: pozycje zatwierdzonych zamówień oraz produkty przyjmowane niezależnie. Pozycja z zamówienia zachowuje jego jednostkę i przelicznik; np. 2 worki po 25 kg zwiększają stan o 50 kg. Niezależne przyjęcie używa jednostki podstawowej i nie rozlicza zamówienia. Interfejs ostrzega, jeśli dla takiego produktu istnieje zamówienie do odbioru.

Każde narzędzie wymaga numeru ewidencyjnego, opcjonalnie SN i uwag do wyposażenia. Limit wynosi 100 egzemplarzy w całym dokumencie. Numery muszą być unikalne w dostawie i bazie. Wyposażenie pochodzi z zachowanej kopii zamówienia lub karty produktu dla przyjęcia niezależnego. Wspólny numer dostawy/odniesienie mieści do 80 znaków.

"Potwierdź całe przyjęcie" zapisuje nagłówek PZ, powiązania wszystkich przyjęć i kopie nazw/SKU/jednostek, ruchy stanów, egzemplarze, odebrane ilości zamówień oraz audyt w jednej transakcji. Błąd dowolnej pozycji wycofuje wszystko. Obsługiwane są częściowe i pełne dostawy oraz wiele pozycji tego samego zamówienia: najpierw sprawdzane są pierwotne wersje wszystkich zamówień, a następnie własne zmiany wersji w trakcie tej samej transakcji. Nie akceptujemy nieaktualnych wersji po zmianach innego użytkownika.

UUID i hash chronią ponowienia całego dokumentu, również równoczesne. Nie można ponownie dodać tej samej pozycji zamówienia ani tej samej niezależnej pozycji produktu. Dokumenty przyjęć wymagają warehouse.stock.receive i aktualnego zakresu lokalizacji; kontrola następuje również przed obsługą ponowień. Ruchy mają w opisie numer PZ. Lista "Dokumenty przyjęć" pokazuje do 100 ostatnich dokumentów z datą, autorem i szczegółami ilości oraz zamówień. Wcześniejsze pojedyncze przyjęcia pozostają w historii ruchów.

Migracja V24. GET /api/v1/inventory/receipt-documents?locationId, GET /receipt-documents/{id}, POST /receipt-documents: requestId, locationId, reference, lines [{productId, orderLineId, expectedOrderVersion, quantity, assets [{tag, serialNumber, accessoryNotes}]}]. Dla przyjęcia niezależnego orderLineId i expectedOrderVersion są null. Endpoint korzysta z istniejącego mechanizmu przyjęć. Test inventory.mjs obejmuje wiele pozycji jednego zamówienia, częściowe i pełne dostawy, oryginalne wersje, zakresy, ponowienia i pełny rollback po kolizji numeru narzędzia.
## Hale i sektory - Update 19

"Miejsce pracy" rozdziela wybór hali/magazynu i sektora/strefy. Nawigacja jest pogrupowana na Zasoby, Dokumenty i historia oraz Ustawienia. W "Hale i sektory" można utworzyć nową halę wraz z 1-50 sektorami (także gotowym zestawem A, B, C), dodać sektor do istniejącej hali oraz zmienić oznaczenie i nazwę hali lub sektora. Dział odpowiedzialny wybierany jest przy tworzeniu hali.

Przy podziale istniejącej hali można przemianować dotychczasową strefę i dodać pozostałe sektory. Nowy sektor ma pusty stan: dodanie nie rozdziela automatycznie towaru. Zmiana oznaczenia zachowuje identyfikatory, stany, egzemplarze i dokumenty. Katalog SKU pozostaje wspólny, ilości są prowadzone per sektor, a minima magazynowe nadal agregują sektory hali.

Zarządzanie wymaga warehouse.catalog.manage w dziale hali; lista działów i akcje serwera respektują zakres nadanych praw. Metadane struktury dla zarządzającego nie udostępniają automatycznie ilości ani dokumentów. Kody hal są unikalne globalnie, sektorów w obrębie hali. Równoczesna zmiana oznaczenia jest odrzucana konfliktem 409, a tworzenie hali z sektorami jest atomowe. Audyt zapisuje autora, czas oraz wartości przed i po zmianie. Korzystam z istniejącego powiązania warehouses z locations, bez nowej migracji.

## Automatyczne rozliczanie dostaw i zwroty - Update 26

"Nowe przyjęcie" domyślnie rozlicza najstarsze zatwierdzone zamówienia tego samego SKU, przeznaczone dla wybranego magazynu (lub działu, jeśli zamówienie nie wskazuje magazynu). Ilość podaje się w jednostce podstawowej. Kolejność to data utworzenia zamówienia, ID i numer pozycji. Serwer uzupełnia braki po wcześniejszych dostawach, przenosi nadwyżkę na kolejne zamówienia, a pozostałość przyjmuje poza zamówieniem. PZ pokazuje podział, przelicznik i aktualną ilość pozostałą na każdej powiązanej pozycji. Przykład: brak 50 kg w starszym i 75 kg w nowszym zamówieniu; dostawa 60 kg rozlicza 50 + 10 kg, pozostawiając 65 kg. Kolejna dostawa 80 kg rozliczy 65 kg i 15 kg poza zamówieniem.

Można wyłączyć automat i wskazać konkretne pozycje zamówień. Ten ręczny tryb zachowuje dotychczasowe zasady. Automat używa zapisanych przeliczników zakupowych, dopuszcza części opakowania (np. 10 kg = 0,4 worka po 25 kg) i nie zaokrągla dostawy po cichu: wynik niemożliwy do dokładnego zapisania z sześcioma miejscami dziesiętnymi jest odrzucany z komunikatem. Podział PZ jest atomowy, z blokadami zamówień, kontrolą wersji i UUID ponowień. Zwroty nie są dostawami i nigdy nie rozliczają zamówień.

Karta produktu ma "Sposób użytkowania": Zużywalne lub Do zwrotu. Narzędzia ewidencjonowane egzemplarzami zawsze są do zwrotu. Kliny można prowadzić ilościowo jako do zwrotu, a klipsy oddzielnym SKU jako zużywalne; mieszany zestaw należy rozdzielić na te pozycje przy ewidencji. Filtr pozwala wybrać produkty do zwrotu. Wydanie wyposażenia zwrotnego wymaga wskazania pracownika.

W zakładce Wydania otwieram Szczegóły wydania, a następnie Zwroty z tego wydania. W tym miejscu przyjmuję zwrot wyposażenia ilościowego i niewykorzystanych materiałów zużywalnych. Widoczne są ilości wydane, zwrócone i pozostałe poza magazynem oraz historia z autorem, datą i uwagami. Serwer ogranicza sumę zwrotów do oryginalnego wydania, chroni operacje równoczesne i ponowienia. Ruch RETURN zwiększa stan w pierwotnym sektorze. Obecny etap obejmuje wydania zbiorowe WYD; starsze wydania pojedyncze nie mają formularza zwrotu ilościowego.

W sekcji Narzędzia wybieram Przyjmij zwrot i sprawdzam zapisany opis wyposażenia egzemplarza. Trzeba potwierdzić oddanie wszystkich elementów zwrotnych, akcesoriów i opakowania; zużytych elementów jednorazowych nie trzeba oddawać. To wspólne potwierdzenie kompletności, bez osobnego licznika każdego akcesorium. Regułę Update 26, według której niekompletny zestaw pozostawał wydany, zastępuje Update 27: fizyczny zwrot jest zapisywany, a braki oznacza status wymagający uwagi. Nowe potwierdzenia są zapisane przy przypisaniu egzemplarza; historyczne zwroty zachowują brak tej informacji.

Migracja V25: oznaczenie produktu, potwierdzenie zestawu, rejestr zwrotów ilościowych i typ RETURN. Zwrot wymaga warehouse.read i warehouse.stock.receive, a zwrot egzemplarza warehouse.stock.receive w jego lokalizacji. Nie nadano nowych uprawnień użytkownikom. API: POST /inventory/receipt-documents z autoAllocate:true i pozycjami bez orderLineId; POST /inventory/issue-documents/{id}/returns z requestId, productId, quantity i reference; POST /inventory/assets/{id}/return z kitComplete:true.

## Urządzenia, niekompletne zwroty i oddzielne magazyny - Update 27

Każda wiertarka, mieszadło czy wkrętarka ma osobny rekord egzemplarza: trwałe wewnętrzne ID, unikalny numer ewidencyjny oraz SN producenta. SN pozostaje osobnym oznaczeniem, nie zastępuje klucza bazy, ponieważ oznaczenia producentów mogą się powtarzać między modelami. W sekcji Narzędzia otwieram Zestaw i historia. Sprawdzam tam identyfikację urządzenia, elementy zestawu, ilości sprawne i oczekiwane oraz historię wydań, zwrotów i zmian wyposażenia.

Fizyczny zwrot zamyka przypisanie do pracownika także przy brakach. Odznaczone potwierdzenie kompletności lub nierozwiązane braki dają status SERVICE, w interfejsie "W magazynie - wymaga uwagi", z żółtą kropką i komunikatem. Takie urządzenie nie jest dostępne w stanach do wydania ani w formularzu kolejnego wydania. Niekompletność nie oznacza już, że całe urządzenie pozostaje u pracownika. Jeśli nie określono konkretnego braku, dodawana jest pozycja "Zestaw - braki lub uszkodzenia do wyjaśnienia". Można ją rozliczyć po sprawdzeniu.

Elementy nowych egzemplarzy są tworzone z zachowanego opisu przyjęcia: liczby baterii, ładowarki, opakowania i opisu pozostałych akcesoriów. Dla wcześniejszych egzemplarzy można użyć "Wczytaj elementy z opisu zestawu". Ręcznie można dopisać element, jego pełną ilość, ilość sprawną, SN i oznaczenie zużywalności. Tekstowy opis akcesoriów jest początkowo jedną pozycją grupową; do dokładniejszej ewidencji należy opisać skład przy dodawaniu osobnych pozycji. Braki elementów zużywalnych nie blokują urządzenia.

"Zmień stan elementu" rozróżnia kontrolę/braki/uszkodzenia, zwrot brakującego elementu oraz uzupełnienie nowym. Liczba sprawnych to aktualny łączny stan tej pozycji, a nie dodawana różnica. Uzupełnienie zapisuje SN nowego elementu, opis przyczyny, autora, datę i kopie wartości przed/po. Po usunięciu wszystkich braków zwrotnych urządzenie wraca do AVAILABLE. Inny istniejący status serwisowy bez powiązanego problemu zestawu nie jest automatycznie kasowany. Ewidencja wymiany opisuje wyposażenie urządzenia; nie pobiera automatycznie części z ilościowego magazynu.

Przyjęcia FIFO, ręczne przyjęcia z zamówienia i wyliczenia oczekujących dostaw korzystają wyłącznie z konkretnego destination_warehouse_id. Usunięto dopasowanie zamówienia bez magazynu po samym dziale. Takie starsze zamówienie nie zostanie rozliczone w żadnej hali przez pomyłkę. Przy kilku magazynach działu API odrzuca brak celu zamówienia katalogowego; formularz wymaga wybrania magazynu. Lista zamówień pokazuje cel dostawy i umożliwia filtrowanie po magazynie. PZ, WYD i zwroty zachowują powiązanie ze swoim sektorem; zwrot ilościowy trafia do sektora źródłowego dokumentu. Nie wprowadzono automatycznych transferów między magazynami.

Migracja V26 dodaje pozycje i historię zestawów oraz zapis deklaracji kompletności przy ruchu zwrotu. Operacje zestawu sprawdzają zakres lokalizacji, warehouse.read/warehouse.stock.receive, aktualną wersję urządzenia i UUID z hashem ponowienia. Edycja i fizyczny zwrot blokują ten sam egzemplarz. Historia jest dopisywana; wcześniejszych zdarzeń nie nadpisujemy. API GET/POST /inventory/assets/{id}/kit, POST /kit/initialize i GET /orders?warehouseId.

## Formularze kontroli przyjęć i zwrotów - Update 28

"Przyjmij zwrot" w narzędziach otwiera formularz bezpośrednio pod wybranym wierszem. Każdy element zestawu jest początkowo odznaczony, niezależnie od poprzedniego stanu w bazie. Zaznacza się to, co jest obecne i sprawne, np. jedną z dwóch baterii, ładowarkę i walizkę. Odznaczone pola zapisują ilości brakujące lub uszkodzone. Komentarz pozwala rozróżnić przyczynę, np. uszkodzone opakowanie wymagające wymiany. Fizyczny zwrot, cała lista kontrolna i komentarz zapisują się w jednej transakcji. Poprzednie oznaczenie braku może zostać zamknięte, jeśli element rzeczywiście wrócił i został zaznaczony. Elementy zużywalne nadal nie blokują urządzenia.

Kontrola obejmuje także samo urządzenie ("obecne i sprawne"). Jego odznaczenie oznacza niesprawność wymagającą uwagi; potwierdzenie fizycznego zwrotu nadal zamyka przypisanie do pracownika. Niekompletne lub niesprawne urządzenie ma SERVICE i nie można go wydać ponownie. Kontrola nie jest operacją uzupełnienia nowym elementem - wymiany pozostają w "Zestaw i historia" z osobną historią REPLACE.

W nowej dostawie wybrane pozycje są podzielone na "Materiały w dostawie" i "Narzędzia w dostawie", a wyszukiwarka grupuje oba typy. Każdy egzemplarz narzędzia ma osobną kontrolę zestawu z domyślnym zerem zaznaczeń i komentarzem. "Gotowe - zwiń kontrolę" zostawia podsumowanie zaznaczonych ilości bez utraty danych. Brak zaznaczenia nie blokuje przyjęcia fizycznego, ale daje status wymagający uwagi. Zapis dostawy jest zablokowany, dopóki nie wczytano listy kontrolnej każdego egzemplarza.

Szablon pochodzi z zachowanego opisu konkretnego zamówienia; w automacie z najstarszej pasującej dostawy, a bez zamówienia z karty produktu. Serwer sprawdza listę wobec rzeczywistego wyposażenia przyjmowanego egzemplarza. Jeśli zamówienia w jednym automatycznym podziale mają różne zestawy, należy przyjąć je oddzielnie w trybie ręcznym według właściwego zamówienia; niezgodność jest odrzucana zamiast cichej podmiany wyposażenia. Starszy format API bez kitChecks zachowuje zgodność dla dotychczasowych klientów, a nowy interfejs zawsze przesyła pełną kontrolę.

"Nowe przyjęcie" ma dwa rozłączne tryby: "Dostawa od dostawcy" i "Zwrot z budowy / nadwyżka". W drugim jest osobna lista materiałów z wyborem WYD z bieżącego sektora oraz lista wydanych urządzeń z tym samym formularzem kontroli. Zwrot materiału korzysta z istniejącego rejestru zwrotów: nie przekroczy wydanej ilości, wraca do sektora źródłowego i nie zwiększa received_quantity żadnego zamówienia. Dla starszych wydań pojedynczych bez WYD nadal nie ma zwrotu ilościowego; nie zastępujemy go niepowiązaną dostawą.

Migracja V27 dodaje trwałe kontrole z kompletną listą, komentarzem, autorem i UUID/hash. Historia elementów zachowuje stan przed/po. POST /inventory/assets/{id}/kit/check-in otrzymuje requestId, expectedVersion, checks [{itemId, name, goodQuantity}] i comment; ID rozróżnia elementy o tej samej nazwie. GET /inventory/kit-template korzysta z productId, locationId, opcjonalnych orderLineId i autoAllocate. Przyjęty egzemplarz w PZ może zawierać kitChecks [{name, goodQuantity}]. Wersja urządzenia, zakres lokalizacji, uprawnienia, transakcja i ponowienia obejmują całą kontrolę.

## Kontrola zestawu wydawanego pracownikowi - Update 29

"Nowe wydanie" pokazuje listę kontrolną osobno dla każdego wybranego urządzenia. Wszystko jest początkowo odznaczone. Zaznacza się faktycznie przekazane elementy, np. samo urządzenie, jedną z dwóch baterii i walizkę, bez ładowarki. Trzeba zaznaczyć przekazanie samego urządzenia; pozostałe elementy można pominąć. Komentarz opisuje uzgodniony zestaw. Całość zapisuje się atomowo z WYD i przypisaniem do pracownika.

Migracja V28 dodaje niezmienne pozycje zestawu przy konkretnym asset_assignment: ID i nazwę elementu, pełną ilość, stan sprawny przed wydaniem, faktycznie wydaną ilość, zużywalność oraz SN. WYD wiąże egzemplarz z tym przypisaniem. W dokumencie i karcie urządzenia można odczytać przekazany zestaw także po późniejszej zmianie wyposażenia lub kolejnym wydaniu innej osobie. Aplikacja nie ma prawa nadpisywania ani usuwania zapisanych pozycji wydania.

Formularz zwrotu używa zapisu aktywnego wydania. Pokazuje "Wydano" oraz "Zwracasz", a przy zerowej ilości informację "Nie wydano - zwrot niewymagany". Nie żąda zwrotu drugiej baterii lub ładowarki pozostawionej w magazynie. Liczba oddana nie może przekroczyć przekazanej; uzupełnienie nowym elementem pozostaje oddzielną operacją. Stan zestawu po zwrocie to ilość sprawna przed wydaniem minus ilość przekazana plus ilość oddana. Element dopisany już po wydaniu nie jest przypisywany pracownikowi. Porównanie ilości wydanych i zwróconych zostaje trwale zapisane z kontrolą, autorem, czasem i komentarzem.

Dawne przypisania bez zapisu wydawanego zestawu pozostają oznaczone jako starsze. Przy ich zwrocie interfejs ostrzega, że korzysta z aktualnego zestawu; nie rekonstruuję nieznanych historycznych ilości. Starszy format API wydania bez listy zachowuje zgodność i zapisuje pełne bieżące wyposażenie jako przekazane. Nowy interfejs zawsze wysyła wybrane pozycje.

Przygotowanie formularza wydania wymaga warehouse.read i warehouse.stock.issue, bez wymagania prawa przyjmowania zwrotów. Wersja urządzenia i blokady chronią przed równoczesną edycją. Hash ponowień obejmuje przekazane elementy i komentarz. API POST /inventory/assets/{id}/kit/prepare-issue przygotowuje listę i wersję; pozycja assets w POST /inventory/issue-documents ma dodatkowo kitChecks [{itemId, name, goodQuantity}] i comment.

Widok narzędzi ma krótkie wiersze wyrównane do góry oraz przyciski jednakowej szerokości i wysokości. "Opis przyjęcia" rozwija szczegóły w osobnym wierszu na całą szerokość tabeli. Dane są zwartą listą etykieta/wartość, z liczbami bez zbędnych zer dziesiętnych. Rozwinięcie opisu nie rozciąga już samej kolumny zestawu.

## Narzędzia pracownika i rejestr wydań - Update 30

Profil pracownika zawiera listę bieżących i historycznych przypisań urządzeń ze wszystkich magazynów. Pracownik ma dostęp do własnej listy; inne osoby wymagają istniejącego prawa przeglądania pracowników. W Magazynie, w sekcji Komu wydano, pokazuję przypisania z wybranego sektora. Wymagam warehouse.read dla tej lokalizacji. Dostęp do szczegółów sprawdza te same zakresy po stronie serwera.

Widoki mają podsumowanie, wyszukiwanie wieloma słowami, statusy i strony po 20 wyników. Szczegóły korzystają z niezmiennej listy przekazanych elementów i zapisanego porównania zwrotu. Otwarte wydanie pokazuje ilości u pracownika, bez przedwczesnego oznaczania ich jako brakujące. Późniejsze uzupełnienie urządzenia nie zmienia historycznego rozliczenia: aktualne sprawne ilości są osobną kolumną. Dawna deklaracja kompletności jest wyraźnie opisana; nieznanej historycznej listy nie rekonstruuję.

API: GET /employees/{employeeId}/tools, GET /inventory/assignments?locationId oraz GET /inventory/assignments/{id}. Listy przyjmują q, status ALL/OPEN/RETURNED/DIFFERENCES i page od zera. Operacje są tylko do odczytu. Nie wymagają migracji ani nowych zależności.

AssignmentContactService i frontendowy AssignmentContactActions mają puste metody sendNotification, openConversation i sendEmail, przygotowane do przyszłej integracji. Przyciski kontaktu są nieaktywne; nie ma endpointów wysyłki ani połączeń z pocztą.


## Przypomnienia - Update 31

POST /inventory/assignments/{id}/notification i /message przyjmują requestId UUID. Wymagają warehouse.read dla źródłowego sektora oraz otwartego wskazanego wydania; przypomnienie obejmuje otwarte wydania tej osoby z tego sektora. Konto odbiorcy musi być aktywne i jednoznaczne. Ponowienie tego samego UUID nie wysyła ponownie. Zwrócone wydanie nie pozwala wysłać nowego przypomnienia.

Wiadomość korzysta z ChatService i prywatnej rozmowy nadawca-odbiorca. Lista jest zapisem z chwili wysłania, niezależnym od późniejszych zwrotów i modyfikacji kart. Retencja i zakładki obejmują całą wiadomość wraz z listą. Profil pozostaje źródłem aktualnych danych. E-mail nie jest implementowany.

GET /notifications zwraca ostatnie 50 wpisów oraz liczbę nieprzeczytanych wyłącznie bieżącego użytkownika. POST /notifications/{id}/read i /notifications/read-all aktualizują tylko jego odbiór. Dzwonek i kafelek odświeżają dane co 10 sekund; samo otwarcie dzwonka nie oznacza odczytu. Kliknięcie przejścia do profilu oznacza wybrany wpis jako przeczytany. Migracja V29 wykorzystuje workspace.notifications i notification_recipients, bez nowych zależności.

## Zbiorowe przypomnienia - Update 32

POST /inventory/assignments/reminders: locationId, requestId UUID, kind NOTIFICATION/MESSAGE, employeeIds (1-100). Zduplikowane ID są usuwane po stronie serwera. Dostęp wymaga warehouse.read w wybranym sektorze. Dla każdej osoby serwer odnajduje otwarte wydanie źródłowe i korzysta z istniejącej transakcyjnej wysyłki; listy nie są dostarczane przez klienta. Każdy odbiorca widzi wyłącznie własne otwarte wydania z tego sektora.

Każdy odbiorca ma oddzielną transakcję i deterministyczny UUID zależny od żądania, sektora, osoby i kanału. Wyniki results zawierają employeeId, sent i message. Oczekiwany błąd jednej osoby, np. brak aktywnego konta lub zwrot wszystkich narzędzi, nie przerywa pozostałych. Przy nieznanym wyniku po utracie połączenia należy ponowić ten sam requestId. Zakończenie lub zmiana źródłowego wydania może wymagać odświeżenia i nowego wyboru; serwer nie podmienia historycznego przypomnienia.

Interfejs zaznacza osoby przy otwartych wydaniach, zachowuje wybór między stronami i filtrami w tym samym sektorze, pozwala usunąć osoby z wyboru i pokazuje wyniki indywidualnie. Zmiana sektora czyści wybór. Wysłanie zbiorowej wiadomości nie otwiera kolejno wielu rozmów.
