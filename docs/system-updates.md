# Szkielet aktualizacji systemu

Data aktualizacji: 2026-12-13.

## Co przygotowałem

W Administracji dodaję Aktualizacje systemu. Pokazuję wersję backendu i frontendu, commit źródłowy, obecność lokalnych zmian oraz stan porównania z repozytorium i wydaniem. Dostęp do szkieletu przyznaję obecnie właścicielowi i administratorom z prawem podglądu kopii. Patryk Testowy może korzystać z niego przez wcześniej nadane uprawnienie.

Repozytorium ustawiam na ziulko/Unofficial-Internal-Warehouse-Management-System, gałąź main. Ponieważ repozytorium jest obecnie prywatne, domyślnie wyłączam połączenie z GitHub. Nie potrzebuję teraz tokenu i nie tworzę żadnego wydania. Przycisk sprawdzenia przekazuje żądanie do agenta, który przy wyłączonej integracji zwraca jednoznaczny status konfiguracji bez ruchu sieciowego.

Instalację pozostawiam nieaktywną zarówno w interfejsie, jak i API. Dla próby instalacji przez API po sprawdzeniu uprawnień zwracam HTTP 501. Nie pobieram obrazów, nie zmieniam kontenerów, nie uruchamiam migracji i nie włączam przerwy technicznej przez moduł aktualizacji. Działające kopie i odzyskiwanie pozostawiam obsługiwane przez dotychczasowe mechanizmy.

## Jak ustalam wersję lokalną

W obrazach zapisuję etykiety org.opencontainers.image.version, org.opencontainers.image.revision i pl.uiwms.source-dirty. Odczytuję je z obrazów faktycznie przypisanych do kontenerów. Dane z bieżącego katalogu Git nie zastępują automatycznie tożsamości już uruchomionego obrazu.

Budowanie z metadanymi wykonuję z katalogu projektu:

```powershell
tools/backups/Build-Local.ps1 -Start
```

Skrypt odczytuje HEAD i stan zmian, przekazuje je jako argumenty budowania oraz opcjonalnie uruchamia kontenery. Jeśli buduję bez tych argumentów, pokazuję nieznany commit. Jeśli buduję z niezatwierdzonymi zmianami, zaznaczam ten fakt. Samego numeru 0.1.0 nie używam do stwierdzenia zgodności kodu. Metadane budowania traktuję jako informację o pochodzeniu, a nie kryptograficzne poświadczenie zawartości obrazu.

Po utworzeniu commita przebudowuję obrazy tym skryptem. Samo wysłanie kodu na GitHub nie zmienia metadanych wcześniej uruchomionego obrazu.

## Jak przygotowałem porównanie z GitHub

Po włączeniu integracji odczytuję commit gałęzi main, najnowsze opublikowane wydanie oraz rzeczywisty commit wskazany przez tag wydania. Rozróżniam gałąź rozwojową i wydanie przeznaczone do przyszłej instalacji. Pole target_commitish wydania może zawierać nazwę gałęzi, dlatego nie traktuję go jako potwierdzonego SHA.

| Stan | Jak go interpretuję |
| --- | --- |
| same | Oba komponenty pochodzą z tego samego, czystego commita co porównywany cel. |
| different | Potwierdziłem inne commity. Sam kierunek zmiany pozostawiam nieustalony. |
| local_changes | Przynajmniej jeden obraz zbudowałem z lokalnymi zmianami spoza commita. |
| mixed_versions | Frontend i backend wskazują różne commity. |
| unknown | Brakuje wiarygodnych metadanych lub nie potwierdziłem wersji zdalnej. |

Braku dostępu, odpowiedzi 404, błędu sieci i limitu API nie przedstawiam jako potwierdzenia aktualności. Gdy gałąź jest dostępna, ale nie ma wydania, pokazuję osobno wynik porównania z gałęzią i brak potwierdzonego wydania.

Konfigurację zapisuję lokalnie w .local/backup-control/updates-settings.json. Zachowuję domyślnie:

```json
{
  "enabled": false,
  "repository": "ziulko/Unofficial-Internal-Warehouse-Management-System",
  "branch": "main"
}
```

Po upublicznieniu repozytorium mogę zmienić enabled na true i nacisnąć Sprawdź wersje. Na tym etapie uruchamiam sprawdzenie ręcznie. Nie wprowadzam cyklicznego pobierania ani automatycznego wdrażania.

Na przyszłość przygotowuję także opcjonalne uwierzytelnienie prywatnego repozytorium. Token z prawem odczytu Contents przechowuję wyłącznie w .local/update-secrets/github-token. Agent odczytuje go przez montowanie tylko do odczytu. Nie przekazuję go backendowi, frontendowi, argumentom poleceń ani plikom śledzonym przez Git. Token wysyłam w nagłówku do stałego adresu HTTPS GitHub API i blokuję automatyczne przekierowania. Nie kopiuję tokenu z GitHub Desktop i nie proszę o przesłanie go w czacie. Do bieżącego szkieletu token nie jest wymagany.

## Co dokończę przed uruchomieniem instalacji

1. Wydzielę uprawnienia updates.read i updates.manage oraz potwierdzanie wdrożenia aktualnym hasłem. Obecny dostęp do szkieletu oprę do tego czasu na podglądzie kopii.
2. Przygotuję publikację zatwierdzonych wydań i obrazów w GitHub Actions. Dla repozytorium prywatnego skonfiguruję osobno dostęp do pakietów, jeśli będzie potrzebny.
3. Zdefiniuję manifest wydania z wersją, SHA źródła, obrazami wskazanymi przez digest oraz wymaganiami dotyczącymi schematu bazy.
4. Dodam zatwierdzenie konkretnego wydania i włączenie go do najbliższego okna technicznego. Nie będę instalować każdego commita z main.
5. Połączę instalację z blokadą wspólną dla kopii i odzyskiwania. Przed zmianami wykonam pełną kopię oraz potwierdzę możliwość odtworzenia.
6. Wdrożę przełączenie obrazów, kontrolę migracji i dostępności oraz dziennik operacji przechowywany poza bazą.
7. Przygotuję rzeczywisty powrót obrazów i danych z konsoli. Obecną konsolę odzyskiwania danych opisuję w docs/backup-panel.md; nie traktuję jej jeszcze jako rollbacku wersji aplikacji.
8. Sprawdzę cały proces na odrębnym wdrożeniu. Aktualizację samego agenta przygotuję jako osobną operację.

Przy opracowaniu integracji korzystam z [API wydań GitHub](https://docs.github.com/en/rest/releases/releases) i [wymagań tokenów o ograniczonym zakresie](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens).

## Jak sprawdzam szkielet

Wykonuję testy Python modułu updates, budowanie React/TypeScript i JUnit oraz test API na izolowanej aplikacji. Sprawdzam zgodny i różny commit, lokalne zmiany, mieszane wersje, brak wydania, prywatne repozytorium, token wyłącznie w nagłówku oraz blokadę przekierowań. W teście HTTP potwierdzam dostęp uprawnionej osoby, odmowę dla pracownika i HTTP 501 dla instalacji, bez utworzenia zlecenia zmieniającego wdrożenie. Bieżące testy nie wymagają połączenia z prywatnym repozytorium.
