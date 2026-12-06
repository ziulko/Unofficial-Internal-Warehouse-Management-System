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
    @ExceptionHandler(org.springframework.jdbc.UncategorizedSQLException.class)
    ResponseEntity<?> inventorySql(org.springframework.jdbc.UncategorizedSQLException ex) {
        int code=ex.getSQLException().getErrorCode();
        if(code>=51001&&code<=51004)return ResponseEntity.status(code==51001?HttpStatus.FORBIDDEN:HttpStatus.CONFLICT).body(Map.of("message",code==51003?"Brak wystarczającej ilości towaru.":code==51004?"Identyfikator operacji został już użyty dla innych danych.":"Nie można zaksięgować ruchu dla tego produktu lub lokalizacji."));
        return ResponseEntity.internalServerError().body(Map.of("message","Nie zapisano operacji. Sprawdź dane i spróbuj ponownie."));
    }
    @ExceptionHandler(org.springframework.web.multipart.MaxUploadSizeExceededException.class)
    ResponseEntity<?> uploadTooLarge(org.springframework.web.multipart.MaxUploadSizeExceededException ex) {
        return ResponseEntity.status(HttpStatus.PAYLOAD_TOO_LARGE).body(Map.of("message", "Plik może mieć najwyżej 10 MB; żądanie przekracza dozwolony rozmiar przesyłania."));
    }
    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<?> validation(MethodArgumentNotValidException ex) {
        var messages = ex.getBindingResult().getFieldErrors().stream()
            .filter(error -> "Pattern".equals(error.getCode()) && (error.getField().equals("firstName") || error.getField().equals("lastName")))
            .map(error -> error.getDefaultMessage()).distinct().toList();
        return ResponseEntity.badRequest().body(Map.of("message", messages.isEmpty() ? "Sprawdź wymagane pola, format adresu e-mail, daty i zakresy liczb." : String.join(" ", messages)));
    }
    @ExceptionHandler(org.springframework.dao.PessimisticLockingFailureException.class)
    ResponseEntity<?> concurrentChange(org.springframework.dao.PessimisticLockingFailureException ex){
        return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("message","Inna operacja równocześnie zmieniła lub zablokowała te dane. Odśwież widok i ponów operację; tej zmiany nie zapisano."));
    }
    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<?> conflict(DataIntegrityViolationException ex) {
        if(ex.getMostSpecificCause().getMessage()!=null&&(ex.getMostSpecificCause().getMessage().contains("inventory.warehouses")||ex.getMostSpecificCause().getMessage().contains("inventory.locations")))
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("message","Oznaczenie hali jest już używane lub taki sektor już istnieje w tej hali. Wybierz inny kod i spróbuj ponownie."));
        if(ex.getMostSpecificCause().getMessage()!=null&&(ex.getMostSpecificCause().getMessage().contains("inventory.products")||ex.getMostSpecificCause().getMessage().contains("inventory.assets")))
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("message","SKU lub numer ewidencyjny jest już używany albo wybrany produkt ma historię. Sprawdź dane i odśwież widok."));
        if (ex.getMostSpecificCause().getMessage() != null && ex.getMostSpecificCause().getMessage().contains("ux_department_position_name"))
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("message", "Stanowisko o tej nazwie już istnieje w tym dziale. Możesz przywrócić je z listy nieaktywnych."));
        if (ex.getMostSpecificCause().getMessage() != null && ex.getMostSpecificCause().getMessage().contains("ux_employee_email_normalized"))
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("message", "Pracownik z tym adresem e-mail już istnieje. Otwórz jego profil zamiast tworzyć kolejną kartę."));
        return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("message", "Nie zapisano danych. Sprawdź unikalność loginu, numeru umowy i poprawność wybranych wartości."));
    }
    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<?> status(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode()).body(Map.of("message", ex.getReason() == null ? "Brak dostępu do tej operacji." : ex.getReason()));
    }
    @ExceptionHandler({org.springframework.http.converter.HttpMessageNotReadableException.class,
        org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class,
        org.springframework.web.bind.MissingServletRequestParameterException.class,
        org.springframework.web.multipart.support.MissingServletRequestPartException.class})
    ResponseEntity<?> malformed(Exception error){return ResponseEntity.badRequest().body(Map.of("message","Nieprawidłowy format żądania."));}
    @ExceptionHandler(org.springframework.web.servlet.resource.NoResourceFoundException.class)
    ResponseEntity<?> absent(Exception error){return ResponseEntity.status(404).body(Map.of("message","Zasób jest niedostępny."));}
    @ExceptionHandler(org.springframework.web.HttpRequestMethodNotSupportedException.class)
    ResponseEntity<?> method(org.springframework.web.HttpRequestMethodNotSupportedException error){return ResponseEntity.status(405).headers(error.getHeaders()).body(Map.of("message","Ta metoda nie jest obsługiwana."));}
    @ExceptionHandler(org.springframework.web.HttpMediaTypeNotSupportedException.class)
    ResponseEntity<?> media(org.springframework.web.HttpMediaTypeNotSupportedException error){return ResponseEntity.status(415).headers(error.getHeaders()).body(Map.of("message","Nieobsługiwany format danych."));}
    @ExceptionHandler(org.springframework.security.access.AccessDeniedException.class)
    ResponseEntity<?> denied(Exception error){return ResponseEntity.status(403).body(Map.of("message","Brak dostępu."));}
    @ExceptionHandler(org.springframework.security.core.AuthenticationException.class)
    ResponseEntity<?> authentication(Exception error){return ResponseEntity.status(401).body(Map.of("message","Wymagane logowanie."));}
    @ExceptionHandler(jakarta.validation.ConstraintViolationException.class)
    ResponseEntity<?> constraints(Exception error){return ResponseEntity.badRequest().body(Map.of("message","Nieprawidłowe dane żądania."));}
    @ExceptionHandler(Exception.class)
    ResponseEntity<?> unexpected(Exception error){
        if(error instanceof org.springframework.web.ErrorResponse response)return ResponseEntity.status(response.getStatusCode()).headers(response.getHeaders()).body(Map.of("message","Nie udało się obsłużyć żądania."));
        org.slf4j.LoggerFactory.getLogger(getClass()).error("API failure: category={}, requestId={}",error.getClass().getSimpleName(),pl.uiwms.securityevents.SecurityEventContext.requestId());
        return ResponseEntity.internalServerError().body(Map.of("message","Nie udało się wykonać operacji. Skontaktuj się z administratorem i podaj identyfikator żądania."));
    }
}
