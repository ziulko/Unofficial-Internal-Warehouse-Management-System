# Przepływy i diagnostyka sieci

Opisuję architekturę projektu i sposób analizy. Nie przedstawiam tego dokumentu jako dowodu konfiguracji urządzenia firewall, IPS lub VPN.

## Jak rozpisuję połączenia

| Źródło | Cel | Co sprawdzam |
| --- | --- | --- |
| Przeglądarka lokalna | Port hosta 8088, Nginx 80 | Sprawdzam mapowanie Compose oraz odpowiedź HTTP. |
| Nginx | Usługa backend, port 8080 | Sprawdzam DNS sieci Docker, dostępność procesu i wynik proxy. |
| Lokalna diagnostyka | Port hosta 8080 | Sprawdzam backend bez pośrednictwa Nginx; nie mylę tej drogi z ruchem przez proxy. |
| Backend | SQL Server wskazany w DATABASE_URL | Sprawdzam adres osiągalny z kontenera, TCP 1433, TLS, konto i bazę. |
| Backend | Wolumen plików | Sprawdzam montowanie i uprawnienia; nie traktuję błędu dysku jako awarii sieci. |

Frontend i backend w Compose wiążę do 127.0.0.1. SQL Server uruchamiam osobno i niezależnie sprawdzam jego rzeczywiste mapowanie portów. Nie wnioskuję z samego Compose, że SQL jest ograniczony do localhost. Nie zapisuję w raporcie haseł ani pełnej prywatnej konfiguracji połączenia.

## Jak diagnozuję krok po kroku

Najpierw ustalam źródło testu. Localhost wewnątrz kontenera oznacza ten kontener, a nie host. Następnie sprawdzam nazwę DNS, adres docelowy, połączenie TCP, negocjację TLS, uwierzytelnianie SQL i odpowiedź aplikacji. Zapisuję wyniki i czas UTC, także dla testu negatywnego.

```powershell
docker compose ps
docker ps --format '{{.Names}} {{.Ports}}'
Test-NetConnection localhost -Port 8088
Test-NetConnection localhost -Port 8080
Test-NetConnection localhost -Port 1433
```

Test portu hosta nie potwierdza drogi z backendu do SQL. Do testu z kontenera dobieram narzędzie dostępne w izolowanym środowisku albo korzystam z rzeczywistego połączenia JDBC i health. Nie zakładam, że obraz JRE ma ping, curl lub klienta SQL.

| Objaw | Co weryfikuję przed wnioskiem |
| --- | --- |
| Odmowa TCP | Sprawdzam proces, port nasłuchu, mapowanie i politykę. Nie zakładam od razu dropa firewalla. |
| Timeout | Sprawdzam trasę, filtrowanie, stan usługi i przeciążenie; pojedynczy timeout nie dowodzi konkretnej przyczyny. |
| 502/504 w Nginx | Sprawdzam DNS i połączenie do backendu oraz stan aplikacji. |
| 401/403 w API | Sprawdzam uwierzytelnianie, sesję, prawa i CSRF. Nie opisuję tego jako blokady IPS. |
| Błąd certyfikatu SQL | Weryfikuję zaufanie i nazwę serwera. Nie wyłączam weryfikacji jako rozwiązania produkcyjnego. |
| Błąd logowania SQL | Sprawdzam konto, bazę i przydzielone prawa, zachowując hasło poza logami. |
| Brak pliku lub brak prawa zapisu | Sprawdzam wolumen i konto procesu. |

## Jak dokumentuję NAT, routing i politykę

Rozpisuję adres i port źródła oraz celu widziane w każdym punkcie. Mapowanie opublikowanego portu Docker opisuję jako element topologii. Żeby potwierdzić konkretną translację lub drop, potrzebuję obserwacji pakietów lub logu urządzenia, a nie tylko konfiguracji aplikacji. Adres peerIp backendu może należeć do Nginx, a adres widziany przez Nginx do hosta lub NAT.

Dla przyszłego laboratorium planuję osobno przypadki: blokadę połączenia do SQL, błędny DNS, niewłaściwy port, błąd zaufania TLS, zmianę trasy oraz awarię tunelu VPN. Dla każdego ustalę oczekiwany objaw, punkt pomiaru, ograniczenie skutków, cofnięcie zmiany i test odtworzenia. Nie zmieniam reguł na działającym środowisku pracowników w celu uzyskania zrzutu do portfolio.

W tym etapie nie konfiguruję firewalla, VPN, IPS, forward proxy ani przechwytywania pakietów. Ich rzeczywistą implementację i testy pozostawiam jako osobny etap laboratoryjny.
