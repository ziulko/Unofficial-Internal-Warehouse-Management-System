# Czytelność i przegląd kodu

W przeglądzie z 2026-12-29 objąłem kontrolą 192 istniejące pliki Java, TypeScript, JavaScript, Python, PowerShell i Bash. Sprawdziłem składnię, nieużywane deklaracje i importy oraz sposób zapisu warunków i pętli. Osobno przejrzałem uproszczenia obsługi błędów API i wyszukiwania. Sam wynik formatowania traktuję jako kontrolę stylu, a zachowanie uproszczeń sprawdzam testami.

## Jak zapisuję instrukcje

Stosuję osobne wiersze dla instrukcji, wcięcia oraz jawne bloki if, else i pętli w Javie i kodzie webowym. Dłuższe wywołania, parametry, łańcuchy warunków i JSX rozkładam na kilka wierszy. Prostych wyrażeń nie rozbudowuję do dodatkowych klas lub warstw. Wcięcia i zakończenia wierszy zapisuję w [.editorconfig](../.editorconfig).

## Co uprościłem

- Usunąłem nieużywany typ AssetInput, import CurrentAccess w OrganizationController i import copy w laboratorium kopii.
- Połączyłem identyczne wyszukiwanie dokumentów przyjęcia i wydania w matchesSearch. Normalizuję przeszukiwany tekst raz na wywołanie, zamiast dla każdego słowa. Zachowuję dopasowanie wszystkich słów, polskie znaki i dopasowanie fragmentów tekstu.
- W ApiErrors zastąpiłem zagnieżdżony wybór komunikatów SQL przez switch. W obsłudze konfliktów odczytuję przyczynę raz i buduję odpowiedź HTTP w jednym miejscu. Zachowuję statusy, komunikaty i pierwszeństwo reguł.
- Dodałem testy regresji kodów SQL, nakładających się przyczyn konfliktu, braku komunikatu oraz wyszukiwania. W TypeScript włączyłem noUnusedLocals i noUnusedParameters.

Kontrole uprawnień, blokady transakcyjne, porównania wersji i requestId zachowałem, ponieważ zabezpieczają różne etapy operacji. Klasy i metody uruchamiane przez Spring lub harmonogram sprawdzam z uwzględnieniem adnotacji, a nie tylko bezpośrednich wywołań. Pozostawiłem jawnie opisane punkty przyszłej integracji poczty. Migracje Flyway zachowałem bez zmian.

## Jak uruchamiam formatowanie

Korzystam z Node.js 24 i osobnego pakietu narzędzi. Wersje zapisuję w tools/formatting/package-lock.json. Nie dodaję formatterów do zależności wykonawczych aplikacji.

```shell
npm --prefix tools/formatting ci --ignore-scripts
npm --prefix tools/formatting run format
npm --prefix tools/formatting run format:check
```

Skrypt wybiera pliki Java, TypeScript i JavaScript z listy Git, w tym nowe pliki nieobjęte gitignore. Pomija prywatne katalogi, wygenerowane zależności oraz migracje. Zasady Prettier i wtyczki Java utrzymuję w tools/formatting/prettier.json. Nowe warunki i pętle zapisuję z nawiasami bloków również wtedy, gdy ich treść mieści się w jednym wierszu.

W środowisku Python instaluję dodatkowe narzędzia deweloperskie:

```shell
python -m pip install -r tools/formatting/requirements.txt
python -m ruff format tools/backups .github/scripts
python -m ruff check tools/backups .github/scripts
```

W ruff.toml utrzymuję styl Python 3.11 oraz wykrywanie nieużywanych importów i przypisań. Skrypty PowerShell uporządkowałem przy użyciu PSScriptAnalyzer 1.25.0 i parsera PowerShell, bez ich wykonywania. Zmiany w skryptach administracyjnych sprawdzam dodatkowo w izolowanym laboratorium, gdy zmieniam ich działanie.

## Jak sprawdzam zgodność

Przy porządkowaniu porównałem strukturę wykonywanego kodu Java, TypeScript i JavaScript oraz AST Pythona ze stanem przed edycją. Uwzględniłem dodanie bloków, kolejność importów i normalizację układu JSX. Uproszczenia funkcjonalne oddzieliłem od tej kontroli i objąłem testami regresji. Sprawdziłem również składnię i tokeny PowerShell.

W CI dodaję zadanie Code style / unused Python code oraz testy wspólnego kodu frontendu. Testy JUnit, budowanie aplikacji, Gitleaks i analiza CodeQL pozostają osobnymi kontrolami. Zgłoszenie nieużywanego elementu sprawdzam przed usunięciem, zwłaszcza gdy może być uruchamiany przez framework lub integrację.
