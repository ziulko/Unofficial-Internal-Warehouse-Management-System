# Bezpieczeństwo aplikacji i portfolio techniczne

Stan opisu: 2026-12-22. Opieram opis na kodzie, konfiguracji i testach tego repozytorium. Rozróżniam wdrożone mechanizmy, dokumentację projektową i pomysły do laboratorium. Scenariusze testowe wykonuję na fikcyjnych danych, poza główną bazą.

## Jak odnoszę projekt do pracy w cyberbezpieczeństwie

| Wymaganie | Co przygotowałem | Ograniczenia |
| --- | --- | --- |
| Analiza SIEM | Przygotowuję zdarzenia JSON, korelację żądań, zapytania analityczne i katalog zdarzeń. | Nie mam podłączonego SIEM, dashboardów ani działających reguł alarmowych w takim narzędziu. |
| EDR i AV | Kontroluję dostęp do plików, rozmiar i integralność przy deduplikacji; waliduję PDF. | Nie mam agenta EDR, skanera antywirusowego, sandboxa ani automatycznej kwarantanny. Walidacji PDF nie traktuję jako AV. |
| SOAR | Opisuję procedury reakcji i dostępne operacje administracyjne. | Nie mam automatycznych playbooków SOAR ani konektorów do narzędzi SOC. |
| Web Proxy | Konfiguruję reverse proxy Nginx i bezpieczny format jego logu dostępu. | Reverse proxy nie utożsamiam z firmowym forward proxy filtrującym ruch internetowy. |
| Klasyfikacja i analiza incydentu | Rejestruję zdarzenia logowania, odmowy, błędy wejścia i serwera. Opisuję triage oraz zbieranie dowodów. | Pojedynczego błędu nie uznaję automatycznie za incydent. Analizę prowadzę w laboratorium, poza produkcyjnym SOC. |
| Rekomendacje po incydencie | Przygotowuję szablon raportu, zalecenia i test skuteczności poprawki. | Testu laboratoryjnego nie przedstawiam jako rzeczywistego naruszenia u pracodawcy. |
| Firewall, VPN, IPS | Dokumentuję przepływy i procedurę odróżniania problemu DNS, TCP, TLS, logowania SQL oraz polityki aplikacji. | Testy urządzeń firewall/IPS i tunelu VPN mam jeszcze do przygotowania. |
| NAT, routing i wpływ polityk | Opisuję mapowanie portów Docker i punkty pomiaru. | Analizę reguł NAT, tras i odrzuconych pakietów na urządzeniu sieciowym planuję w osobnym laboratorium. |
| Prowadzenie sprawy od początku do końca | Mogę wykonać kontrolowany scenariusz, zebrać dowody, zapisać hipotezy i potwierdzić poprawkę. | Zakres odpowiedzialności ograniczam do mojego laboratorium i aplikacji. |

## Gdzie opisuję szczegóły

- W [skanowaniu sekretów](gitleaks.md) opisuję Gitleaks, zakres historii Git i bezpieczne raporty CI. W [analizie CodeQL](codeql.md) opisuję skonfigurowany SAST Java, JavaScript/TypeScript i Python oraz pierwszy skan do weryfikacji w R16. Trivy, ZAP i Dependency-Check mam zaplanowane w R17-R19 [roadmapy](../roadmap.md).
- W [modelu zagrożeń](threat-model.md) opisuję aktywa, granice zaufania i zabezpieczenia.
- W [monitorowaniu](monitoring.md) opisuję format logów, uprawnienia, retencję, odczyt i przykładowe zapytania.
- W [obsłudze incydentów](incident-response.md) opisuję triage, procedury i raport po zdarzeniu.
- W [diagnostyce sieci](network-diagnostics.md) opisuję punkty pomiaru oraz granice wnioskowania.
- W [scenariuszach laboratoryjnych](lab-validation.md) wskazuję odtwarzalne testy i oddzielam je od przyszłych eksperymentów.

Wdrożenie źródła telemetrii opisuję jako etap przygotowania do analizy bezpieczeństwa. Samo posiadanie logów nie oznacza działającego monitoringu, SIEM ani całodobowej obsługi incydentów. Nie zastępuję nimi audytu bezpieczeństwa, testu penetracyjnego ani certyfikacji.

W projekcie wdrożyłem rejestrowanie zdarzeń bezpieczeństwa, korelację żądań backendu i Nginx oraz testy dostępu, prywatności logów i odporności na błędy zapisu audytu. Przygotowałem model zagrożeń i procedury analizy incydentów laboratoryjnych. Integracje z SIEM i narzędziami sieciowymi planuję jako dalsze prace.

Dalsze prace utrzymuję w [roadmapie](../roadmap.md). Przed szerszym wdrożeniem nadal potrzebuję HTTPS, sprawdzonych kopii, monitorowania dostarczania logów i uzgodnionych zasad dostępu.
