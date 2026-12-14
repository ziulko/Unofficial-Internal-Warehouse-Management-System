# Kontrola przed pierwszą publikacją

Data kontroli: 2026-12-02

## Jak oceniam gotowość

Potwierdziłem techniczną możliwość opublikowania kodu po opisanych poprawkach. Podczas kontroli nie zmieniałem działającej aplikacji ani jej bazy. Wybrałem dla projektu licencję MIT. Przed publicznym udostępnieniem sprawdzam zakres swoich praw do publikacji kodu. Zgody na pokazanie projektu w CV nie traktuję automatycznie jako zgody na udostępnienie całego kodu.

## Jak sprawdziłem prywatne dane

- Sprawdziłem pliki śledzone oraz nieśledzone, których nie wyklucza .gitignore. Z tych plików przygotowałem kopię do testu uruchomienia.
- Sprawdziłem także wszystkie bloby osiągalne z lokalnych referencji Git. Kontrola objęła również wcześniejsze wersje plików.
- Porównałem zawartość ze znanymi 21 lokalnymi wartościami danych dostępowych, bez wypisywania ich w terminalu.
- Szukałem wzorców kluczy prywatnych, tokenów GitHub, kluczy AWS i OpenAI, kluczy Azure Storage oraz hashy BCrypt. W badanym zakresie nie znalazłem dopasowań wymagających usunięcia.
- Potwierdziłem, że Git nie śledzi plików objętych aktualnymi regułami ignorowania. Prywatne .env, .local, konta testowe, pliki użytkowników i artefakty pozostawiłem poza kopią.
- Zachowałem galerię przygotowaną wcześniej na fikcyjnych danych i sprawdziłem brak metadanych EXIF we wszystkich siedmiu zdjęciach.

Kontrolę traktuję jako sprawdzenie określonego stanu repozytorium i określonych wzorców. Nie deklaruję wykrycia każdego możliwego sekretu ani pełnego audytu bezpieczeństwa aplikacji. Przed późniejszym wysłaniem kolejnych zmian ponawiam sprawdzenie dokładnej zawartości przygotowanego commita.

## Jak sprawdziłem czystą kopię

Skopiowałem wyłącznie pliki kandydujące do publikacji. Nie przeniosłem .git, lokalnych konfiguracji, node_modules, target ani dist. Nie korzystałem z głównej bazy. Wykorzystałem istniejący lokalny cache obrazów i pakietów, więc nie traktuję próby jako testu pobierania wszystkich zależności na nowym komputerze bez cache.

Uruchomiłem oddzielny SQL Server 2019 z losowym hasłem, pustą bazą uiwms i portem 11433. Z czystej kopii wykonałem kolejno:

1. Utworzyłem bazę przez 00_create_database.sql.
2. Wykonałem Invoke-LocalDatabase.ps1 -Database uiwms -Action migrate z nazwą kontenera testowego.
3. Wykonałem Initialize-LocalAccounts.ps1 z tą samą nazwą kontenera. Skrypt wygenerował lokalny .env i oddzielne konta SQL.
4. W wygenerowanej konfiguracji wskazałem port izolowanego SQL Server.
5. Uruchomiłem docker compose up --build -d z osobną nazwą projektu i nadpisaniem portów na 28080 oraz 28088. Nadpisanie zastosowałem wyłącznie, aby uniknąć kolizji z działającą aplikacją.
6. Powtórzyłem sprawdzenie HTTP i logowania po restarcie backendu.

Potwierdziłem następujące wyniki:

| Co sprawdziłem | Jaki wynik otrzymałem |
| --- | --- |
| Flyway | Zastosowałem wszystkie 33 migracje na pustej bazie. |
| Backend | Zbudowałem paczkę Java wraz z testami JUnit. |
| Frontend | Zainstalowałem zależności przez npm ci, sprawdziłem TypeScript i zbudowałem Vite. |
| Interfejs i API | Otrzymałem HTTP 200 dla strony i informacji o API oraz stan UP backendu. |
| Pierwsze konto | Zalogowałem się jako admin, mimo obecności systemowego konta echo. |
| Ochrona dostępu | Otrzymałem odmowę dla błędnego hasła i anonimowego odczytu konta. |
| Podstawowe dane | Otrzymałem HTTP 200 dla listy pracowników, słowników pracowników, powiadomień i kontekstu magazynu. |
| Hasło i audyt | Potwierdziłem BCrypt, jedno rzeczywiste konto i jeden wpis inicjalizacji administratora. |
| Konto SQL | Potwierdziłem brak członkostwa uiwms_app w db_owner. |
| Restart | Ponownie zalogowałem się tym samym hasłem. |

Nie wykonałem ponownie pełnego zestawu scenariuszy biznesowych ani wszystkich ręcznych testów interfejsu. Podczas budowania otrzymałem ostrzeżenie o dużej paczce JavaScript. Podział paczki zostawiłem do dalszej optymalizacji. Nie przedstawiam tej kontroli jako pełnego audytu podatności zależności Java i JavaScript.

## Co poprawiłem podczas kontroli

- W inicjalizacji administratora pominąłem systemowe konto echo przy sprawdzaniu obecności kont użytkowników. Wcześniejszy warunek blokował utworzenie pierwszego administratora po migracjach.
- W instrukcji bazy ustaliłem kolejność: utworzenie bazy, migracje, utworzenie kont SQL, uruchomienie aplikacji. Opisałem przygotowanie kont wykonawczych na pustej bazie.
- W obu README i wymaganiach rozróżniłem wygenerowany .env od ręcznego kopiowania szablonu. Opisałem wyłączenie inicjalizacji po pierwszym uruchomieniu.
- W kontenerze frontendu zastąpiłem npm install poleceniem npm ci, aby instalować zależności według lockfile.

Po próbie usunąłem izolowane kontenery i wolumen aplikacji. Prywatne wyniki robocze pozostawiłem w ignorowanym .local. Dalsze prace utrzymuję w [roadmapie](roadmap.md), a uruchomienie opisuję w [polskim README](../README.md) i [angielskim README](../README.en.md).

## Ponowna kontrola historii i testu odzyskiwania

Data: 2026-12-14

Przeskanowałem historię osiągalną ze wszystkich lokalnie dostępnych referencji i tagów: 18 commitów oraz 412 obiektów zawartości plików. Sprawdziłem wzorce tokenów, kluczy prywatnych, poświadczeń w adresach URL i skrótów haseł. Porównałem zawartość również ze znanymi lokalnymi poświadczeniami projektu i kluczem kopii, bez zapisywania ich wartości w raporcie.

Nie wykryłem dopasowań sekretów ani prywatnych plików konfiguracji i kopii w tej historii. Sprawdziłem też przypisania wyglądające jak hasła. Znalazłem w nich przykłady z dokumentacji, dane testowe i odwołania do zmiennych, bez rzeczywistych poświadczeń. Wynik skanowania traktuję jako kontrolę o określonym zakresie, bez gwarancji wykrycia każdego możliwego sekretu.

Znalazłem swój prywatny adres e-mail w metadanych commitów. Zastąpiłem go swoim adresem GitHub noreply w lokalnej historii i konfiguracji tego repozytorium. Zmieniłem 17 commitów, uwzględniając dane autora i osoby zatwierdzającej oraz zależności między commitami. Potwierdziłem brak prywatnego adresu w tych polach w historii osiągalnej z lokalnych referencji. Zachowałem niezapisane zmiany plików. Prywatną kopię wcześniejszej historii przechowuję w ignorowanym katalogu .local. Nie usuwam jej ani starych obiektów z refloga. Podpisy przepisanych commitów tracą ważność i usuwam je przy zmianie ich treści.

Nie pobierałem dodatkowych referencji z GitHuba. Kontrola nie obejmuje obiektów nieosiągalnych z lokalnych referencji ani niezależnych artefaktów i logów przechowywanych przez GitHub. Prywatny raport roboczy zachowuję w ignorowanym katalogu .local/history-review.

Poprawiłem również błąd PermissionError w teście odzyskiwania na Linuxie. Stan przerwy publikuję atomowo zamiast otwierać do zapisu plik należący do agenta. Nie poszerzam uprawnień produkcyjnego agenta. Wykonałem 27 testów Python i pełny izolowany test kopii, odtwarzania oraz awaryjnego powrotu jako użytkownik Linux UID 1001, z agentem zapisującym pliki jako root. Wszystkie testy przeszły.
