package pl.uiwms.inventory;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.identity.CurrentAccess;

@RestController
@RequestMapping("/api/v1/inventory/assets/{assetId}/kit")
public class AssetKitController {

    private final JdbcTemplate jdbc;
    private final InventoryController inventory;
    private final CurrentAccess access;

    /**
     * Przygotowuję obiekt AssetKitController z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param inventory serwis operacji magazynowych i kontroli lokalizacji ({@code InventoryController})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     */
    public AssetKitController(
        JdbcTemplate jdbc,
        InventoryController inventory,
        CurrentAccess access
    ) {
        this.jdbc = jdbc;
        this.inventory = inventory;
        this.access = access;
    }

    public record Change(
        @NotNull UUID requestId,
        @NotBlank @Pattern(regexp = "[0-9a-fA-F]{16}") String expectedVersion,
        @Positive Long itemId,
        @NotBlank @Pattern(regexp = "ADD|INSPECT|RETURN|REPLACE") String action,
        @Size(max = 160) String name,
        @Min(1) @Max(1000) Integer expectedQuantity,
        @Min(0) @Max(1000) Integer goodQuantity,
        Boolean consumable,
        @Size(max = 160) String serialNumber,
        @NotBlank @Size(max = 1000) String note
    ) {}

    /**
     * Przygotowuję odpowiedź błędu niepoprawnych danych wejściowych.
     * @param text tekst do przetworzenia ({@code String})
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private ResponseStatusException bad(String text) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, text);
    }

    /**
     * Odczytuję egzemplarz narzędzia i sprawdzam jego dostępność dla operacji.
     * Zapytania obejmują tabele: inventory.assets, inventory.products.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją wyposażenia egzemplarza narzędzia ({@code long})
     * @param permission kod sprawdzanego uprawnienia ({@code String})
     * @param lock true włącza blokadę rekordu podczas odczytu w transakcji ({@code boolean})
     * @return dane operacji wyposażenia egzemplarza narzędzia przeznaczone do odpowiedzi API
     */
    private Map<String, Object> asset(
        Authentication auth,
        long id,
        String permission,
        boolean lock
    ) {
        var rows = jdbc.queryForList(
            "SELECT a.*,p.name,p.sku FROM inventory.assets a " +
                (lock ? "WITH(UPDLOCK,HOLDLOCK) " : "") +
                "JOIN inventory.products p ON p.id=a.product_id WHERE a.id=?",
            id
        );
        if (rows.isEmpty()) {
            throw bad("Nie znaleziono urządzenia.");
        }
        var row = rows.getFirst();
        if (row.get("location_id") == null) {
            throw bad("Urządzenie nie ma lokalizacji.");
        }
        inventory.authorizeLocation(
            auth,
            ((Number) row.get("location_id")).longValue(),
            permission
        );
        return row;
    }

    /**
     * Odczytuję szczegóły wyposażenia egzemplarza narzędzia.
     * Zapytania obejmują tabele: inventory.asset_assignments, inventory.assignment_kit_items, hr.employees, iam.users oraz powiązane dane.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param assetId identyfikator egzemplarza narzędzia ({@code long})
     * @return dane operacji wyposażenia egzemplarza narzędzia przeznaczone do odpowiedzi API
     */
    @GetMapping
    public Object detail(Authentication auth, @PathVariable long assetId) {
        var a = asset(auth, assetId, "warehouse.read", false);
        a.put("version", HexFormat.of().formatHex((byte[]) a.remove("version")));
        a.remove("kit_snapshot");
        return Map.of(
            "returnItems",
            jdbc.queryForList(
                "SELECT k.item_id AS id,k.name,k.issued_quantity AS expectedQuantity,k.is_consumable AS consumable FROM inventory.asset_assignments aa JOIN inventory.assignment_kit_items k ON k.assignment_id=aa.id WHERE aa.asset_id=? AND aa.returned_at IS NULL ORDER BY k.item_id",
                assetId
            ),
            "issueHistory",
            jdbc.queryForList(
                "SELECT TOP(100) aa.id,aa.issued_at AS createdAt,aa.returned_at AS returnedAt,e.first_name+N' '+e.last_name AS recipient,u.display_name AS actor,aa.kit_comment AS comment,(SELECT k.item_id AS itemId,k.name,k.issued_quantity AS quantity FROM inventory.assignment_kit_items k WHERE k.assignment_id=aa.id ORDER BY k.item_id FOR JSON PATH) AS kitJson FROM inventory.asset_assignments aa JOIN hr.employees e ON e.id=aa.employee_id JOIN iam.users u ON u.id=aa.issued_by WHERE aa.asset_id=? ORDER BY aa.id DESC",
                assetId
            ),
            "comparisons",
            jdbc.queryForList(
                "SELECT TOP(100) i.comparison_json AS comparisonJson,i.comment,i.created_at AS createdAt,u.display_name AS actor FROM inventory.asset_inspections i JOIN iam.users u ON u.id=i.performed_by WHERE i.asset_id=? AND i.comparison_json IS NOT NULL ORDER BY i.id DESC",
                assetId
            ),
            "asset",
            a,
            "items",
            jdbc.queryForList(
                "SELECT id,name,expected_quantity AS expectedQuantity,good_quantity AS goodQuantity,is_consumable AS consumable,serial_number AS serialNumber FROM inventory.asset_kit_items WHERE asset_id=? ORDER BY id",
                assetId
            ),
            "events",
            jdbc.queryForList(
                "SELECT TOP(100) e.action,e.note,e.before_json AS beforeJson,e.after_json AS afterJson,e.created_at AS createdAt,u.display_name AS actor FROM inventory.asset_kit_events e JOIN iam.users u ON u.id=e.performed_by WHERE e.asset_id=? ORDER BY e.id DESC",
                assetId
            ),
            "movements",
            jdbc.queryForList(
                "SELECT TOP(100) m.movement_type AS action,m.reference AS note,m.created_at AS createdAt,u.display_name AS actor FROM inventory.tool_movements m JOIN iam.users u ON u.id=m.performed_by WHERE m.asset_id=? ORDER BY m.id DESC",
                assetId
            )
        );
    }

    /**
     * Przygotowuję stan początkowy wyposażenia egzemplarza narzędzia.
     * Zapytania obejmują tabele: inventory.asset_kit_items, inventory.assets.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param assetId identyfikator egzemplarza narzędzia ({@code long})
     * Nie zwracam wartości.
     */
    public static void initialize(JdbcTemplate jdbc, long assetId) {
        int count = jdbc.queryForObject(
            "SELECT COUNT(*) FROM inventory.asset_kit_items WHERE asset_id=?",
            Integer.class,
            assetId
        );
        if (count > 0) {
            if (
                jdbc.queryForObject(
                    "SELECT COUNT(*) FROM inventory.asset_kit_items WHERE asset_id=? AND name=N'Urządzenie — obecne i sprawne'",
                    Integer.class,
                    assetId
                ) == 0
            ) {
                add(jdbc, assetId, "Urządzenie — obecne i sprawne", 1);
            }
            return;
        }
        String snapshot = jdbc.queryForObject(
            "SELECT kit_snapshot FROM inventory.assets WHERE id=?",
            String.class,
            assetId
        );
        for (var item : DeviceInspections.template(jdbc, snapshot)) {
            add(jdbc, assetId, item.name(), item.quantity());
        }
    }

    /**
     * Dodaję wpis wyposażenia egzemplarza narzędzia.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param id identyfikator zasobu objętego operacją wyposażenia egzemplarza narzędzia ({@code long})
     * @param name nazwa elementu ({@code String})
     * @param quantity ilość produktu lub elementu zestawu ({@code int})
     * Nie zwracam wartości.
     */
    private static void add(JdbcTemplate jdbc, long id, String name, int quantity) {
        jdbc.update(
            "INSERT inventory.asset_kit_items(asset_id,name,expected_quantity,good_quantity) VALUES(?,?,?,?)",
            id,
            name,
            quantity,
            quantity
        );
    }

    /**
     * Odczytuję migawkę JSON jednego elementu wyposażenia wraz z ilościami, zużywalnością i numerem seryjnym.
     * Zapytania obejmują tabele: inventory.asset_kit_items.
     * @param item przetwarzany element ({@code long})
     * @return tekst ustalony przez metodę dla wyposażenia egzemplarza narzędzia
     */
    private String snapshot(long item) {
        return jdbc.queryForObject(
            "SELECT(SELECT name,expected_quantity AS expectedQuantity,good_quantity AS goodQuantity,is_consumable AS consumable,serial_number AS serialNumber FROM inventory.asset_kit_items WHERE id=? FOR JSON PATH,WITHOUT_ARRAY_WRAPPER)",
            String.class,
            item
        );
    }

    /**
     * Sprawdzam, czy zestaw ma brakujące lub niesprawne elementy niezużywalne.
     * Zapytania obejmują tabele: inventory.asset_kit_items.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param id identyfikator zasobu objętego operacją wyposażenia egzemplarza narzędzia ({@code long})
     * @return true, jeśli choć jeden oznaczony jako niezużywalny element zestawu ma mniej sprawnych sztuk niż oczekiwano
     */
    public static boolean problem(JdbcTemplate jdbc, long id) {
        return (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM inventory.asset_kit_items WHERE asset_id=? AND is_consumable=0 AND good_quantity<expected_quantity",
                Integer.class,
                id
            ) > 0
        );
    }

    /**
     * Przygotowuję stan początkowy wyposażenia egzemplarza narzędzia.
     * Zapytania obejmują tabele: inventory.assets.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param assetId identyfikator egzemplarza narzędzia ({@code long})
     * @return dane operacji wyposażenia egzemplarza narzędzia przeznaczone do odpowiedzi API
     */
    @PostMapping("/initialize")
    @Transactional
    public Object initialize(Authentication auth, @PathVariable long assetId) {
        asset(auth, assetId, "warehouse.stock.receive", true);
        initialize(jdbc, assetId);
        jdbc.update("UPDATE inventory.assets SET status=status WHERE id=?", assetId);
        return detail(auth, assetId);
    }

    /**
     * Zapisuję zmianę wyposażenia egzemplarza narzędzia.
     * Zapytania obejmują tabele: inventory.asset_kit_events, inventory.asset_kit_items, inventory.assets.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param assetId identyfikator egzemplarza narzędzia ({@code long})
     * @param input dane operacji opisane przez typ Change ({@code Change})
     * @return dane operacji wyposażenia egzemplarza narzędzia przeznaczone do odpowiedzi API
     */
    @PostMapping
    @Transactional
    public Object change(
        Authentication auth,
        @PathVariable long assetId,
        @Valid @RequestBody Change input
    ) {
        var a = asset(auth, assetId, "warehouse.stock.receive", true);
        boolean wasProblem = problem(jdbc, assetId);
        var u = access.user(auth);
        String hash;
        try {
            hash = HexFormat.of().formatHex(
                MessageDigest.getInstance("SHA-256").digest(
                    input.toString().getBytes(StandardCharsets.UTF_8)
                )
            );
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
        var retries = jdbc.queryForList(
            "SELECT asset_id,request_hash,performed_by FROM inventory.asset_kit_events WHERE request_id=?",
            input.requestId().toString()
        );
        if (!retries.isEmpty()) {
            var r = retries.getFirst();
            if (
                !Objects.equals(r.get("asset_id"), assetId) ||
                !Objects.equals(r.get("performed_by"), u.id()) ||
                !r.get("request_hash").equals(hash)
            ) {
                throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Identyfikator operacji został użyty dla innych danych."
                );
            }
            return detail(auth, assetId);
        }
        if (
            !HexFormat.of()
                .formatHex((byte[]) a.get("version"))
                .equalsIgnoreCase(input.expectedVersion())
        ) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Zestaw lub urządzenie zmieniły się. Odśwież jego kartę."
            );
        }
        Long item = input.itemId();
        String before = null;
        if (input.action().equals("ADD")) {
            if (
                item != null ||
                input.name() == null ||
                input.name().isBlank() ||
                input.expectedQuantity() == null ||
                input.goodQuantity() == null ||
                input.goodQuantity() > input.expectedQuantity()
            ) {
                throw bad("Podaj nazwę, ilość oczekiwaną i sprawną.");
            }
            item = jdbc.queryForObject(
                "INSERT inventory.asset_kit_items(asset_id,name,expected_quantity,good_quantity,is_consumable,serial_number) OUTPUT INSERTED.id VALUES(?,?,?,?,?,?)",
                Long.class,
                assetId,
                input.name().strip(),
                input.expectedQuantity(),
                input.goodQuantity(),
                Boolean.TRUE.equals(input.consumable()),
                input.serialNumber()
            );
        } else {
            if (
                item == null ||
                jdbc.queryForObject(
                    "SELECT COUNT(*) FROM inventory.asset_kit_items WHERE id=? AND asset_id=?",
                    Integer.class,
                    item,
                    assetId
                ) != 1
            ) {
                throw bad("Wybierz element tego urządzenia.");
            }
            int expected = jdbc.queryForObject(
                "SELECT expected_quantity FROM inventory.asset_kit_items WHERE id=?",
                Integer.class,
                item
            );
            if (input.goodQuantity() == null || input.goodQuantity() > expected) {
                throw bad("Ilość sprawna przekracza zestaw.");
            }
            before = snapshot(item);
            jdbc.update(
                "UPDATE inventory.asset_kit_items SET good_quantity=?,serial_number=CASE WHEN ?='REPLACE' THEN ? ELSE serial_number END WHERE id=?",
                input.goodQuantity(),
                input.action(),
                input.serialNumber(),
                item
            );
        }
        // SERVICE excludes a physically returned but incomplete device from available stock and new issues.
        if (
            !a.get("status").equals("ISSUED") &&
            !a.get("status").equals("RETIRED") &&
            (!a.get("status").equals("SERVICE") || wasProblem)
        ) {
            jdbc.update(
                "UPDATE inventory.assets SET status=? WHERE id=?",
                problem(jdbc, assetId) ? "SERVICE" : "AVAILABLE",
                assetId
            );
        } else {
            jdbc.update("UPDATE inventory.assets SET status=status WHERE id=?", assetId);
        }
        jdbc.update(
            "INSERT inventory.asset_kit_events(request_id,asset_id,item_id,action,performed_by,note,before_json,after_json,request_hash) VALUES(?,?,?,?,?,?,?,?,?)",
            input.requestId().toString(),
            assetId,
            item,
            input.action(),
            u.id(),
            input.note(),
            before,
            snapshot(item),
            hash
        );
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id) VALUES(?,'inventory.kit.change','asset',?)",
            u.id(),
            Long.toString(assetId)
        );
        return detail(auth, assetId);
    }

    /**
     * Sprawdzam dostępne urządzenie i prawo wydania, inicjalizuję jego listę wyposażenia, odświeżam wersję i zwracam szczegóły do formularza.
     * Zapytania obejmują tabele: inventory.assets.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param assetId identyfikator egzemplarza narzędzia ({@code long})
     * @return dane operacji wyposażenia egzemplarza narzędzia przeznaczone do odpowiedzi API
     */
    @PostMapping("/prepare-issue")
    @Transactional
    public Object prepareIssue(Authentication auth, @PathVariable long assetId) {
        var a = asset(auth, assetId, "warehouse.stock.issue", true);
        if (!a.get("status").equals("AVAILABLE")) {
            throw bad("Wybierz dostępne urządzenie.");
        }
        initialize(jdbc, assetId);
        jdbc.update("UPDATE inventory.assets SET status=status WHERE id=?", assetId);
        return detail(auth, assetId);
    }

    public record CheckIn(
        @NotNull UUID requestId,
        @NotBlank @Pattern(regexp = "[0-9a-fA-F]{16}") String expectedVersion,
        @NotNull @Size(min = 1, max = 100) List<DeviceInspections.@Valid Check> checks,
        @Size(max = 1000) String comment
    ) {}

    /**
     * Zapisuję kontrolę zwracanego wyposażenia i ustalam braki lub uszkodzenia.
     * Zapytania obejmują tabele: inventory.asset_inspections.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param assetId identyfikator egzemplarza narzędzia ({@code long})
     * @param input dane operacji opisane przez typ CheckIn ({@code CheckIn})
     * @return dane operacji wyposażenia egzemplarza narzędzia przeznaczone do odpowiedzi API
     */
    @PostMapping("/check-in")
    @Transactional
    public Object checkIn(
        Authentication auth,
        @PathVariable long assetId,
        @Valid @RequestBody CheckIn input
    ) {
        var a = asset(auth, assetId, "warehouse.stock.receive", true);
        var u = access.user(auth);
        var sorted = input
            .checks()
            .stream()
            .sorted(Comparator.comparing(DeviceInspections.Check::name))
            .toList();
        String hash = DeviceInspections.hash(
            assetId + "|" + input.expectedVersion() + "|" + sorted + "|" + input.comment()
        );
        var retries = jdbc.queryForList(
            "SELECT asset_id,performed_by,request_hash FROM inventory.asset_inspections WHERE request_id=?",
            input.requestId().toString()
        );
        if (!retries.isEmpty()) {
            var old = retries.getFirst();
            if (
                !Objects.equals(old.get("asset_id"), assetId) ||
                !Objects.equals(old.get("performed_by"), u.id()) ||
                !old.get("request_hash").equals(hash)
            ) {
                throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Identyfikator kontroli został użyty dla innych danych."
                );
            }
            return detail(auth, assetId);
        }
        if (!a.get("status").equals("ISSUED")) {
            throw bad("Urządzenie nie jest wydane.");
        }
        if (
            !HexFormat.of()
                .formatHex((byte[]) a.get("version"))
                .equalsIgnoreCase(input.expectedVersion())
        ) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Stan zestawu zmienił się. Wczytaj formularz ponownie."
            );
        }
        initialize(jdbc, assetId);
        var plan = AssignmentKits.returning(jdbc, assetId, sorted);
        DeviceInspections.apply(jdbc, assetId, plan.totalChecks(), input.comment(), u.id());
        boolean complete = !problem(jdbc, assetId);
        inventory.tool(
            auth,
            assetId,
            "return",
            new InventoryController.ToolAction(
                input.requestId(),
                input.expectedVersion(),
                null,
                "Kontrola zwrotu urządzenia",
                complete
            )
        );
        DeviceInspections.record(
            jdbc,
            input.requestId(),
            assetId,
            "RETURN",
            u.id(),
            input.comment(),
            hash,
            plan.assignmentId(),
            plan.comparison()
        );
        return detail(auth, assetId);
    }
}
