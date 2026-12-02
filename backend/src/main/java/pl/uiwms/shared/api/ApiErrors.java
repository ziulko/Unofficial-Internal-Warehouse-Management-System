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
}
