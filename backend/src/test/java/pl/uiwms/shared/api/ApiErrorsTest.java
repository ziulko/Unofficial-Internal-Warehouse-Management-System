package pl.uiwms.shared.api;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.sql.SQLException;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.UncategorizedSQLException;

class ApiErrorsTest {

    private final ApiErrors errors = new ApiErrors();

    /** Sprawdzam statusy i komunikaty rozpoznanych kodów SQL oraz bezpieczny wynik dla nieznanych kodów. */
    @Test
    void preservesInventoryStatusesAndMessages() {
        int[] codes = { 51000, 51001, 51002, 51003, 51004, 51005 };
        int[] statuses = { 500, 403, 409, 409, 409, 500 };
        String[] messages = {
            "Nie zapisano operacji. Sprawdź dane i spróbuj ponownie.",
            "Nie można zaksięgować ruchu dla tego produktu lub lokalizacji.",
            "Nie można zaksięgować ruchu dla tego produktu lub lokalizacji.",
            "Brak wystarczającej ilości towaru.",
            "Identyfikator operacji został już użyty dla innych danych.",
            "Nie zapisano operacji. Sprawdź dane i spróbuj ponownie.",
        };
        for (int i = 0; i < codes.length; i++) {
            var response = errors.inventorySql(
                new UncategorizedSQLException(
                    "fixture",
                    "fixture",
                    new SQLException("internal detail", "fixture", codes[i])
                )
            );
            assertEquals(statuses[i], response.getStatusCode().value());
            assertEquals(Map.of("message", messages[i]), response.getBody());
        }
    }

    /** Sprawdzam pierwszeństwo komunikatu hali i brak surowych szczegółów SQL w odpowiedzi. */
    @Test
    void warehouseConflictKeepsPriorityWhenCauseMatchesMultipleConstraints() {
        var response = errors.conflict(
            new DataIntegrityViolationException(
                "fixture",
                new IllegalStateException("inventory.assets inventory.warehouses internal detail")
            )
        );
        assertEquals(409, response.getStatusCode().value());
        assertEquals(
            Map.of(
                "message",
                "Oznaczenie hali jest już używane lub taki sektor już istnieje w tej hali. Wybierz inny kod i spróbuj ponownie."
            ),
            response.getBody()
        );
    }

    /** Sprawdzam duplikaty stanowiska i e-maila oraz brak lub nieznaną treść przyczyny. */
    @Test
    void handlesNullUnknownAndSpecificConstraintMessages() {
        String fallback =
            "Nie zapisano danych. Sprawdź unikalność loginu, numeru umowy i poprawność wybranych wartości.";
        String[] details = {
            null,
            "unknown internal detail",
            "ux_department_position_name",
            "ux_employee_email_normalized",
            "inventory.products",
        };
        String[] messages = {
            fallback,
            fallback,
            "Stanowisko o tej nazwie już istnieje w tym dziale. Możesz przywrócić je z listy nieaktywnych.",
            "Pracownik z tym adresem e-mail już istnieje. Otwórz jego profil zamiast tworzyć kolejną kartę.",
            "SKU lub numer ewidencyjny jest już używany albo wybrany produkt ma historię. Sprawdź dane i odśwież widok.",
        };
        for (int i = 0; i < details.length; i++) {
            var response = errors.conflict(
                new DataIntegrityViolationException(
                    "fixture",
                    new IllegalStateException(details[i])
                )
            );
            assertEquals(409, response.getStatusCode().value());
            assertEquals(Map.of("message", messages[i]), response.getBody());
        }
    }
}
