package pl.uiwms.shared.api;

import java.util.Map;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;

@RestControllerAdvice
public class ApiErrors {

    /**
     * Zamieniam rozpoznany błąd SQL magazynu na odpowiedź API.
     * @param ex wyjątek wymagający obsługi ({@code org.springframework.jdbc.UncategorizedSQLException})
     * @return odpowiedź HTTP z zawartością i nagłówkami zasobu
     */
    @ExceptionHandler(org.springframework.jdbc.UncategorizedSQLException.class)
    ResponseEntity<?> inventorySql(org.springframework.jdbc.UncategorizedSQLException ex) {
        int code = ex.getSQLException().getErrorCode();
        if (code < 51001 || code > 51004) {
            return ResponseEntity.internalServerError().body(
                Map.of("message", "Nie zapisano operacji. Sprawdź dane i spróbuj ponownie.")
            );
        }
        String message = switch (code) {
            case 51003 -> "Brak wystarczającej ilości towaru.";
            case 51004 -> "Identyfikator operacji został już użyty dla innych danych.";
            default -> "Nie można zaksięgować ruchu dla tego produktu lub lokalizacji.";
        };
        HttpStatus status = code == 51001 ? HttpStatus.FORBIDDEN : HttpStatus.CONFLICT;
        return ResponseEntity.status(status).body(Map.of("message", message));
    }

    /**
     * Obsługuję przekroczenie limitu rozmiaru przesyłanego pliku.
     * @param ex wyjątek wymagający obsługi ({@code org.springframework.web.multipart.MaxUploadSizeExceededException})
     * @return odpowiedź HTTP z zawartością i nagłówkami zasobu
     */
    @ExceptionHandler(org.springframework.web.multipart.MaxUploadSizeExceededException.class)
    ResponseEntity<?> uploadTooLarge(
        org.springframework.web.multipart.MaxUploadSizeExceededException ex
    ) {
        return ResponseEntity.status(HttpStatus.PAYLOAD_TOO_LARGE).body(
            Map.of(
                "message",
                "Plik może mieć najwyżej 10 MB; żądanie przekracza dozwolony rozmiar przesyłania."
            )
        );
    }

    /**
     * Przygotowuję odpowiedź dla błędów walidacji danych.
     * @param ex wyjątek wymagający obsługi ({@code MethodArgumentNotValidException})
     * @return odpowiedź HTTP z zawartością i nagłówkami zasobu
     */
    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<?> validation(MethodArgumentNotValidException ex) {
        var messages = ex
            .getBindingResult()
            .getFieldErrors()
            .stream()
            .filter(
                error ->
                    "Pattern".equals(error.getCode()) &&
                    (error.getField().equals("firstName") || error.getField().equals("lastName"))
            )
            .map(error -> error.getDefaultMessage())
            .distinct()
            .toList();
        return ResponseEntity.badRequest().body(
            Map.of(
                "message",
                messages.isEmpty()
                    ? "Sprawdź wymagane pola, format adresu e-mail, daty i zakresy liczb."
                    : String.join(" ", messages)
            )
        );
    }

    /**
     * Obsługuję konflikt wywołany równoczesną zmianą danych.
     * @param ex wyjątek wymagający obsługi ({@code org.springframework.dao.PessimisticLockingFailureException})
     * @return odpowiedź HTTP z zawartością i nagłówkami zasobu
     */
    @ExceptionHandler(org.springframework.dao.PessimisticLockingFailureException.class)
    ResponseEntity<?> concurrentChange(
        org.springframework.dao.PessimisticLockingFailureException ex
    ) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(
            Map.of(
                "message",
                "Inna operacja równocześnie zmieniła lub zablokowała te dane. Odśwież widok i ponów operację; tej zmiany nie zapisano."
            )
        );
    }

    /**
     * Przygotowuję błąd konfliktu stanu lub wersji rekordu.
     * @param ex wyjątek wymagający obsługi ({@code DataIntegrityViolationException})
     * @return odpowiedź HTTP z zawartością i nagłówkami zasobu
     */
    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<?> conflict(DataIntegrityViolationException ex) {
        String detail = java.util.Objects.toString(ex.getMostSpecificCause().getMessage(), "");
        String message;
        if (detail.contains("inventory.warehouses") || detail.contains("inventory.locations")) {
            message =
                "Oznaczenie hali jest już używane lub taki sektor już istnieje w tej hali. Wybierz inny kod i spróbuj ponownie.";
        } else if (detail.contains("inventory.products") || detail.contains("inventory.assets")) {
            message =
                "SKU lub numer ewidencyjny jest już używany albo wybrany produkt ma historię. Sprawdź dane i odśwież widok.";
        } else if (detail.contains("ux_department_position_name")) {
            message =
                "Stanowisko o tej nazwie już istnieje w tym dziale. Możesz przywrócić je z listy nieaktywnych.";
        } else if (detail.contains("ux_employee_email_normalized")) {
            message =
                "Pracownik z tym adresem e-mail już istnieje. Otwórz jego profil zamiast tworzyć kolejną kartę.";
        } else {
            message =
                "Nie zapisano danych. Sprawdź unikalność loginu, numeru umowy i poprawność wybranych wartości.";
        }
        return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("message", message));
    }

    /**
     * Zamieniam ResponseStatusException na odpowiedź z jego statusem i powodem albo domyślnym komunikatem.
     * @param ex wyjątek wymagający obsługi ({@code ResponseStatusException})
     * @return odpowiedź HTTP z zawartością i nagłówkami zasobu
     */
    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<?> status(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode()).body(
            Map.of(
                "message",
                ex.getReason() == null ? "Brak dostępu do tej operacji." : ex.getReason()
            )
        );
    }

    /**
     * Obsługuję żądanie o niepoprawnej strukturze.
     * @param error błąd wymagający obsługi ({@code Exception})
     * @return odpowiedź HTTP z zawartością i nagłówkami zasobu
     */
    @ExceptionHandler({
        org.springframework.http.converter.HttpMessageNotReadableException.class,
        org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class,
        org.springframework.web.bind.MissingServletRequestParameterException.class,
        org.springframework.web.multipart.support.MissingServletRequestPartException.class,
    })
    ResponseEntity<?> malformed(Exception error) {
        return ResponseEntity.badRequest().body(Map.of("message", "Nieprawidłowy format żądania."));
    }

    /**
     * Przygotowuję odpowiedź o niedostępnym zasobie.
     * @param error błąd wymagający obsługi ({@code Exception})
     * @return odpowiedź HTTP z zawartością i nagłówkami zasobu
     */
    @ExceptionHandler(org.springframework.web.servlet.resource.NoResourceFoundException.class)
    ResponseEntity<?> absent(Exception error) {
        return ResponseEntity.status(404).body(Map.of("message", "Zasób jest niedostępny."));
    }

    /**
     * Zamieniam nieobsługiwaną metodę HTTP na odpowiedź 405 z nagłówkami wyjątku i stałym komunikatem.
     * @param error błąd wymagający obsługi ({@code org.springframework.web.HttpRequestMethodNotSupportedException})
     * @return odpowiedź HTTP z zawartością i nagłówkami zasobu
     */
    @ExceptionHandler(org.springframework.web.HttpRequestMethodNotSupportedException.class)
    ResponseEntity<?> method(org.springframework.web.HttpRequestMethodNotSupportedException error) {
        return ResponseEntity.status(405)
            .headers(error.getHeaders())
            .body(Map.of("message", "Ta metoda nie jest obsługiwana."));
    }

    /**
     * Zamieniam nieobsługiwany typ danych żądania na odpowiedź 415 z nagłówkami wyjątku i stałym komunikatem.
     * @param error błąd wymagający obsługi ({@code org.springframework.web.HttpMediaTypeNotSupportedException})
     * @return odpowiedź HTTP z zawartością i nagłówkami zasobu
     */
    @ExceptionHandler(org.springframework.web.HttpMediaTypeNotSupportedException.class)
    ResponseEntity<?> media(org.springframework.web.HttpMediaTypeNotSupportedException error) {
        return ResponseEntity.status(415)
            .headers(error.getHeaders())
            .body(Map.of("message", "Nieobsługiwany format danych."));
    }

    /**
     * Obsługuję odmowę wykonania operacji z powodu uprawnień.
     * @param error błąd wymagający obsługi ({@code Exception})
     * @return odpowiedź HTTP z zawartością i nagłówkami zasobu
     */
    @ExceptionHandler(org.springframework.security.access.AccessDeniedException.class)
    ResponseEntity<?> denied(Exception error) {
        return ResponseEntity.status(403).body(Map.of("message", "Brak dostępu."));
    }

    /**
     * Przygotowuję odpowiedź błędu uwierzytelnienia.
     * @param error błąd wymagający obsługi ({@code Exception})
     * @return odpowiedź HTTP z zawartością i nagłówkami zasobu
     */
    @ExceptionHandler(org.springframework.security.core.AuthenticationException.class)
    ResponseEntity<?> authentication(Exception error) {
        return ResponseEntity.status(401).body(Map.of("message", "Wymagane logowanie."));
    }

    /**
     * Zamieniam naruszenie ograniczeń Bean Validation na odpowiedź HTTP 400 bez szczegółów wewnętrznych.
     * @param error błąd wymagający obsługi ({@code Exception})
     * @return odpowiedź HTTP z zawartością i nagłówkami zasobu
     */
    @ExceptionHandler(jakarta.validation.ConstraintViolationException.class)
    ResponseEntity<?> constraints(Exception error) {
        return ResponseEntity.badRequest().body(Map.of("message", "Nieprawidłowe dane żądania."));
    }

    /**
     * Obsługuję nieoczekiwany błąd, ograniczając dane udostępniane wywołującemu.
     * @param error błąd wymagający obsługi ({@code Exception})
     * @return odpowiedź HTTP z zawartością i nagłówkami zasobu
     */
    @ExceptionHandler(Exception.class)
    ResponseEntity<?> unexpected(Exception error) {
        if (error instanceof org.springframework.web.ErrorResponse response) {
            return ResponseEntity.status(response.getStatusCode())
                .headers(response.getHeaders())
                .body(Map.of("message", "Nie udało się obsłużyć żądania."));
        }
        org.slf4j.LoggerFactory.getLogger(getClass()).error(
            "API failure: category={}, requestId={}",
            error.getClass().getSimpleName(),
            pl.uiwms.securityevents.SecurityEventContext.requestId()
        );
        return ResponseEntity.internalServerError().body(
            Map.of(
                "message",
                "Nie udało się wykonać operacji. Skontaktuj się z administratorem i podaj identyfikator żądania."
            )
        );
    }
}
