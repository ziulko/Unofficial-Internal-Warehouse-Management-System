# Pulpit - Update 32

Opisuję tutaj pulpit i własny profil. Układ kafelków zapisuję dla własnego konta, a dane pobieram zgodnie z uprawnieniami.

Cztery kafelki korzystają z danych dostępnych dla bieżącego konta. Powiadomienia używają tej samej skrzynki co dzwonek. Wiadomości pokazują do pięciu ostatnich rozmów, liczbę nieprzeczytanych i skróty do konkretnej rozmowy. Kalendarz korzysta z istniejącego /calendar/next z kontrolą widoczności i otwiera szczegóły w odpowiednim tygodniu.

GET /dashboard/warehouse pokazuje wyłącznie lokalizacje z warehouse.read. Opcjonalny locationId wybiera sektor. Narzędzia i do pięciu materiałów z dodatnim stanem dotyczą sektora; minima i oczekujące dostawy dotyczą całej wybranej hali, zgodnie z istniejącą logiką StockPlanning. Nie sumuję ilości w różnych jednostkach. Brak uprawnień nie ujawnia danych magazynowych.

GET /dashboard/layout oraz POST /dashboard/layout przechowują cztery pozycje tiles: id (notifications/warehouse/messages/calendar), visible i width (1/2), w kolejności wyświetlania. POST wymaga expectedVersion otrzymanej przy odczycie, a przy braku wcześniejszego układu null. Konflikt zwraca 409 i wymaga świadomego wczytania układu. Użytkownik może zmieniać tylko swój układ. Format 2 i tabela workspace.dashboard_layouts; migracja V30 dodaje ograniczone prawa runtime do tej tabeli.

Od Update 34 edycja znajduje się w "Mój profil  do  Wygląd pulpitu", niezależnie od powiązania konta z kartą pracownika. Pulpit pokazuje informacje i skróty. Edycja umożliwia przeciąganie za nagłówek, zmianę kolejności przyciskami, ukrywanie/pokazywanie, zmianę szerokości, anulowanie i przywrócenie domyślnego układu przed zapisem. Na małym ekranie kafelki układają się w jednej kolumnie. Dane magazynu, komunikatora i kalendarza odświeżają się co 30 sekund w aktywnej karcie i przy jej ponownym pokazaniu; można odświeżyć pojedynczy kafelek. Powiadomienia odświeżają się co 10 sekund. Ukryte kafelki nie pobierają swoich danych.


Odświeżony Mój profil ma osobne sekcje danych, zatrudnienia, narzędzi, zespołu, konta, historii i układu pulpitu. Wspólny ProfileDetails przyjmuje opcjonalny view; domyślne all zachowuje pełny profil używany w administracji. Sekcje nie zmieniają uprawnień API. Zdarzenie open-own-tools prowadzi z przypomnień i czatu bezpośrednio do własnych narzędzi; open-profile-settings otwiera ustawienia kafelków. Kafelki zachowują dane i prawa z Update 32. Materiały można rozwinąć w kafelku magazynu.


Od Update 35 główna nawigacja ma grupy Przestrzeń robocza, Codzienna praca i Zarządzanie. Rozwinięcie najechaniem lub fokusem klawiatury nakłada się na treść, przypięcie świadomie rezerwuje szerokość menu. Filtr widocznych zakładek pozostaje oparty na dotychczasowych uprawnieniach sesji. Status połączenia i wersja API są w stopce.
