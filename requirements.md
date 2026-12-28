# Wymagania i przygotowanie środowiska

Do uruchomienia projektu korzystam z poniższych narzędzi. Biblioteki Java pobieram przez Maven, a zależności frontendu przez npm. Nie instaluję oddzielnie Spring Boot, React ani Hibernate.

## Jak wybieram środowisko

Do uruchomienia kontenerowego potrzebuję Dockera z Compose oraz dostępnego SQL Server 2019. Przy lokalnej pracy nad kodem używam JDK 25, Maven 3.9 lub nowszego z linii 3.x oraz Node.js 24 z npm. Minimalna wersja Node określona w projekcie to 22.12.

Do operatorskich kopii zapasowych instaluję dodatkowo Python 3.11 lub nowszy i zależności z tools/backups/requirements.txt w osobnym środowisku .local/backup-venv. Przygotowanie klucza, walidację, odtwarzanie i opcjonalny harmonogram opisuję w [instrukcji kopii](docs/backups.md). Pythona nie wymagam do samego uruchomienia interfejsu i backendu w Docker Compose.

| Narzędzie | Gdzie pobieram |
| --- | --- |
| Docker | [Docker Desktop](https://www.docker.com/get-started/) lub [Docker Engine](https://docs.docker.com/engine/install/) |
| JDK 25 | [Eclipse Temurin](https://adoptium.net/temurin/releases/?version=25) |
| Maven | [Apache Maven](https://maven.apache.org/download.cgi) |
| Node.js i npm | [Node.js](https://nodejs.org/en/download) |
| SQL Server | [Microsoft](https://learn.microsoft.com/en-us/sql/linux/sql-server-linux-setup) |
| Git | [Git](https://git-scm.com/downloads) |
| Python 3.11 lub nowszy | [Python](https://www.python.org/downloads/), do przygotowania klucza i narzędzi operatorskich |

Na Windows ustawiam JAVA_HOME i PATH. Po instalacji otwieram nowy terminal i sprawdzam wersje:

```powershell
java -version
javac -version
mvn -version
node --version
npm --version
docker --version
docker compose version
docker info
```

## Jak przygotowuję bazę i ustawienia

SQL Server uruchamiam osobno. Bazę i konta przygotowuję według [instrukcji bazy](docs/database.md). Przy lokalnych skryptach bazy używam wygenerowanego .env. Poniższy przykład kopiuję tylko przy ręcznym przygotowaniu bazy i kont:

```powershell
Copy-Item .env.example .env
```

W .env ustawiam DATABASE_URL, DATABASE_USER, DATABASE_PASSWORD, MIGRATION_USER, MIGRATION_PASSWORD i APP_ADMIN_PASSWORD. Istniejącego pliku nie nadpisuję. Nie zapisuję haseł w repozytorium.

Przy połączeniu z kontenera używam adresu SQL Server dostępnego z kontenera. Localhost wskazuje wtedy sam kontener aplikacji. W lokalnym Docker Desktop mogę użyć host.docker.internal. Weryfikację certyfikatu dostosowuję do rzeczywistej konfiguracji serwera.

## Jak uruchamiam kontenery aplikacji

```powershell
docker compose up --build -d
```

Otwieram [interfejs](http://localhost:8088). Pierwsza budowa pobiera obrazy i zależności. Migracje Flyway wykonuję przy starcie backendu.

Usługi aplikacji zatrzymuję poleceniem:

```powershell
docker compose down
```

## Jak pracuję lokalnie nad kodem

W terminalu backendu ustawiam zmienne połączenia, ponieważ Maven sam nie wczytuje .env:

```powershell
cd backend
$env:DATABASE_URL = 'jdbc:sqlserver://adres-serwera:1433;databaseName=uiwms;encrypt=true;trustServerCertificate=false'
$env:DATABASE_USER = 'uiwms_app'
$env:DATABASE_PASSWORD = 'haslo-konta-aplikacji'
$env:MIGRATION_USER = 'uiwms_migrator'
$env:MIGRATION_PASSWORD = 'haslo-konta-migracji'
$env:APP_ADMIN_PASSWORD = 'wlasne-haslo-poczatkowe'
mvn spring-boot:run
```

W osobnym terminalu uruchamiam frontend:

```powershell
cd frontend
npm ci
npm run dev
```

Otwieram adres pokazany przez Vite. Gdy świadomie zmieniam zależności, używam npm install i zapisuję zmiany lockfile. Do powtarzalnej instalacji używam npm ci.

## Jak utrzymuję zależności

W backend/pom.xml zapisuję zależności Java, a w frontend/package.json i frontend/package-lock.json zależności JavaScript. Podgląd PDF obsługuję przez PDFBox po stronie serwera i pdfjs-dist we frontendzie. Zasoby renderera przygotowuję skryptem frontend/scripts/prepare-pdf.mjs.

Kontenery opisuję w compose.yaml i plikach Dockerfile. Zmiany programu zapisuję w [Update.md](Update.md). Szczegóły działania utrzymuję w [README](README.md) i katalogu docs.

## Jak uruchamiam laboratorium bezpieczeństwa

Do odtwarzalnych testów potrzebuję PowerShell 7, Node.js 24 i Dockera z kontenerami Linux x64. Wykonuję ./database/sqlserver/Invoke-SecurityLab.ps1. Tworzę osobną sieć, bazę i losowe hasła, bez używania głównego .env. Szczegóły i wymagania opisuję w [walidacji bezpieczeństwa](docs/security/lab-validation.md).

## Jak sprawdzam sekrety lokalnie

Do ręcznego skanu historii korzystam z Gitleaks 8.30.1 z [oficjalnego wydania](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1). Sprawdzam sumę kontrolną pliku odpowiedniego dla mojego systemu. Skaner nie jest potrzebny do uruchomienia aplikacji; CI pobiera go samodzielnie. Polecenia i opis raportu podaję w [instrukcji Gitleaks](docs/security/gitleaks.md).

Do formatowania i kontroli nieużywanego kodu korzystam z osobnego pakietu tools/formatting oraz przypiętej wersji Ruff. Polecenia instalacji i kontroli opisuję w [instrukcji pracy z kodem](docs/code-style.md). Narzędzia te są wymagane przy sprawdzaniu stylu w CI; nie są potrzebne do uruchomienia gotowej aplikacji.
