package pl.uiwms.inventory;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Each recipient is committed independently by the transactional contact service. */
@RestController
@RequestMapping("/api/v1/inventory/assignments")
public class BulkAssignmentContacts {

    private final JdbcTemplate jdbc;
    private final InventoryController inventory;
    private final AssignmentContactService contacts;

    /**
     * Przygotowuję obiekt BulkAssignmentContacts z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param inventory serwis operacji magazynowych i kontroli lokalizacji ({@code InventoryController})
     * @param contacts serwis wysyłania przypomnień o wydanych narzędziach ({@code AssignmentContactService})
     */
    public BulkAssignmentContacts(
        JdbcTemplate jdbc,
        InventoryController inventory,
        AssignmentContactService contacts
    ) {
        this.jdbc = jdbc;
        this.inventory = inventory;
        this.contacts = contacts;
    }

    public record Input(
        @Positive long locationId,
        @NotNull UUID requestId,
        @Pattern(regexp = "NOTIFICATION|MESSAGE") @NotNull String kind,
        @NotNull @Size(min = 1, max = 100) List<@NotNull @Positive Long> employeeIds
    ) {}

    /**
     * Wysyłam dane zbiorowych przypomnień o narzędziach.
     * Zapytania obejmują tabele: inventory.asset_assignments, inventory.assets, inventory.issue_document_assets, inventory.issue_documents.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Input ({@code Input})
     * @return dane operacji zbiorowych przypomnień o narzędziach przeznaczone do odpowiedzi API
     */
    @PostMapping("/reminders")
    public Object send(Authentication auth, @Valid @RequestBody Input input) {
        inventory.authorizeLocation(auth, input.locationId(), "warehouse.read");
        var results = new ArrayList<Map<String, Object>>();
        for (long employee : new TreeSet<>(input.employeeIds())) {
            var rows = jdbc.queryForList(
                "SELECT aa.id FROM inventory.asset_assignments aa JOIN inventory.assets a ON a.id=aa.asset_id LEFT JOIN inventory.issue_document_assets da ON da.assignment_id=aa.id LEFT JOIN inventory.issue_documents d ON d.id=da.document_id WHERE aa.employee_id=? AND aa.returned_at IS NULL AND COALESCE(d.location_id,a.location_id)=? ORDER BY aa.issued_at,aa.id",
                Long.class,
                employee,
                input.locationId()
            );
            if (rows.isEmpty()) {
                results.add(
                    Map.of(
                        "employeeId",
                        employee,
                        "sent",
                        false,
                        "message",
                        "Brak otwartych wydań w wybranym sektorze. Odśwież wykaz."
                    )
                );
                continue;
            }
            UUID nonce = UUID.nameUUIDFromBytes(
                (
                    input.requestId() +
                    ":" +
                    input.locationId() +
                    ":" +
                    employee +
                    ":" +
                    input.kind()
                ).getBytes(StandardCharsets.UTF_8)
            );
            try {
                contacts.send(auth, rows.getFirst(), nonce, input.kind().equals("MESSAGE"));
                results.add(Map.of("employeeId", employee, "sent", true, "message", "Wysłano"));
            } catch (ResponseStatusException ex) {
                results.add(
                    Map.of(
                        "employeeId",
                        employee,
                        "sent",
                        false,
                        "message",
                        ex.getReason() == null
                            ? "Brak możliwości wysyłki do tej osoby."
                            : ex.getReason()
                    )
                );
            }
        }
        return Map.of("results", results);
    }
}
