# Faktury PDF - pierwszy etap

W module faktur przesyłam i przeglądam dokumenty PDF. Pełną obsługę księgową planuję w dalszym rozwoju projektu.

Zakładka "Faktury" przechowuje oryginalne dokumenty PDF z opisem/numerem, nazwą pliku, działem, autorem i datą dodania. Po wybraniu pliku widać podgląd przed zapisem, a zapisany dokument można wybrać z przeszukiwanej listy i pobrać. Podgląd PDF.js rysuje strony dokumentu bez wtyczki przeglądarkowej: poprzednia/następna strona, dopasowanie i powiększenie. Plik przed zapisem pozostaje lokalny; trafia na serwer po kliknięciu "Zapisz fakturę". Zasoby renderera, czcionki, CMap i WASM są serwowane lokalnie, bez zewnętrznego CDN i wysyłania faktur do zewnętrznych usług. Obsługiwany jest również starszy silnik przeglądarki aplikacji.

Nie jest to jeszcze wystawianie faktur ani odczyt/OCR danych, kontrola poprawności podatkowej, obsługa płatności czy integracja KSeF. Dokumenty są osobną tabelą billing.invoice_documents, przygotowaną do późniejszego powiązania z istniejącymi billing.invoices i zakupami. Samo dodanie PDF nie zmienia stanów ani statusów zamówień.

## Weryfikacja i przechowywanie

- Limit jednego dokumentu: 10 MiB i 1-100 stron.
- Wymagane rozszerzenie .pdf, sygnatura %PDF-, prawidłowe zakończenie oraz struktura odczytana przez Apache PDFBox w trybie ścisłym. Nazwa i zadeklarowany MIME same w sobie nie wystarczają.
- Odrzucane są zaszyfrowane/chronione hasłem dokumenty, skrypty JavaScript, zewnętrzne akcje uruchamiania/przesyłania formularzy, osadzone pliki i XFA. Sprawdzany jest graf obiektów PDF z limitami złożoności; podgląd jedynie rysuje treść stron i nie uruchamia akcji dokumentu.
- Oryginalne bajty są zapisywane transakcyjnie w SQL Server jako VARBINARY(MAX), wraz z rozmiarem, SHA-256 i liczbą stron. Brak plików osieroconych przy wycofaniu transakcji; kopia bazy obejmuje dokumenty. Przy większym wolumenie danych można później wydzielić magazyn plików.
- SHA-256 jest sprawdzane przy odczycie. Pobranie wymaga aktywnej sesji i aktualnych praw; odpowiedzi mają application/pdf, nosniff, no-store, Content-Disposition i zachowaną ochronę X-Frame-Options: DENY. Podgląd pobiera dokument do renderowania w canvas, a nie do iframe.
- Ten sam plik w tym samym dziale nie zostanie dodany drugi raz. UUID wysyłania zapewnia bezpieczne ponowienie; zmiana treści/opisu przy tym samym UUID jest konfliktem. Zapis jest odnotowany w audycie.

Walidacja potwierdza obsługiwany format PDF; nie potwierdza autentyczności faktury ani poprawności jej treści.

## Uprawnienia i API

invoices.read daje listę, pobranie i podgląd; dodanie wymaga jednocześnie invoices.read i invoices.manage. Pracownik ma dostęp w zakresie aktualnego działu i zatrudnienia; ADMIN/OWNER mogą mieć dostęp ponad działami, przy zachowaniu indywidualnych ograniczeń administratora. Uprawnienia są ponownie sprawdzane przy każdym pobraniu. Nieaktywne działy nie przyjmują nowych dokumentów.

Prawa są dostępne w katalogu modułów i pulach działów. Migracja nie przyznaje ich automatycznie pracownikom ani stanowiskom. Dla zwykłych użytkowników administrator musi najpierw włączyć je w puli działu, a następnie przypisać do stanowiska lub indywidualnie. Szef może delegować je wyłącznie z przyznanej mu puli; samo stanowisko księgowej nie zastępuje konfiguracji dostępu.

- GET /api/v1/invoices/context - dostępne działy i możliwość dodania.
- GET /api/v1/invoices?departmentId=...&q=...&page=... - lista po 20 dokumentów.
- POST /api/v1/invoices - multipart: departmentId, requestId (UUID), title, file; CSRF jest obowiązkowy.
- GET /api/v1/invoices/{id}/pdf - oryginalny PDF; download=true ustawia pobranie.

Migracja V22. Testy: JUnit InvoicePdfTest (prawdziwy PDF, fałszywy/uszkodzony, hasło, skrypt, rozmiar); database/sqlserver/tests/invoices.mjs (izolowana baza: upload, CSRF, zakresy, odczyt bez zapisu, oryginalne bajty/hash, nagłówki, duplikaty, wyścigi, ponowienia i cofnięcie praw).

Biblioteki: [Apache PDFBox](https://pdfbox.apache.org/3.0/getting-started.html), [Mozilla PDF.js](https://github.com/mozilla/pdf.js).
