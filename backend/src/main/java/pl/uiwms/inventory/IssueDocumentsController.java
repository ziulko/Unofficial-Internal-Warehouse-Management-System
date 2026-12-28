package pl.uiwms.inventory;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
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
@RequestMapping("/api/v1/inventory/issue-documents")
public class IssueDocumentsController {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;
    private final InventoryController inventory;

    /**
     * Przygotowuję obiekt IssueDocumentsController z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param inventory serwis operacji magazynowych i kontroli lokalizacji ({@code InventoryController})
     */
    public IssueDocumentsController(
        JdbcTemplate jdbc,
        CurrentAccess access,
        InventoryController inventory
    ) {
        this.jdbc = jdbc;
        this.access = access;
        this.inventory = inventory;
    }

    public record Material(
        @Positive long productId,
        @NotNull @DecimalMin("0.000001") @Digits(integer = 12, fraction = 6) BigDecimal quantity
    ) {}

    public record Asset(
        @Positive long assetId,
        @NotNull @Pattern(regexp = "[0-9a-fA-F]{16}") String expectedVersion,
        @Size(min = 1, max = 100) List<DeviceInspections.@Valid Check> kitChecks,
        @Size(max = 1000) String comment
    ) {}

    public record Request(
        @NotNull UUID requestId,
        @Positive long locationId,
        @Positive Long employeeId,
        @NotBlank @Size(max = 80) String reference,
        @NotNull @Size(max = 50) List<@Valid Material> materials,
        @NotNull @Size(max = 50) List<@Valid Asset> assets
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
     * Przygotowuję błąd konfliktu stanu lub wersji rekordu.
     * @param text tekst do przetworzenia ({@code String})
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private ResponseStatusException conflict(String text) {
        return new ResponseStatusException(HttpStatus.CONFLICT, text);
    }

    /**
     * Odczytuję listę dokumentów wydań.
     * Zapytania obejmują tabele: inventory.issue_document_materials, inventory.issue_document_assets, inventory.issue_documents, iam.users oraz powiązane dane.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param locationId identyfikator sektora magazynu ({@code long})
     * @return kolekcja wyników dotyczących dokumentów wydań
     */
    @GetMapping
    public Object list(Authentication auth, @RequestParam long locationId) {
        inventory.authorizeLocation(auth, locationId, "warehouse.read");
        return jdbc.queryForList(
            """
            SELECT TOP(100) d.id,N'WYD-'+CONVERT(varchar(20),d.id) AS number,d.reference,d.created_at AS createdAt,u.display_name AS actor,
             e.first_name+N' '+e.last_name AS recipient,(SELECT COUNT(*) FROM inventory.issue_document_materials m WHERE m.document_id=d.id) AS materials,
             (SELECT COUNT(*) FROM inventory.issue_document_assets a WHERE a.document_id=d.id) AS tools
            FROM inventory.issue_documents d JOIN iam.users u ON u.id=d.performed_by LEFT JOIN hr.employees e ON e.id=d.employee_id
            WHERE d.location_id=? ORDER BY d.id DESC
            """,
            locationId
        );
    }

    /**
     * Odczytuję szczegóły dokumentów wydań.
     * Zapytania obejmują tabele: inventory.issue_documents, inventory.locations, inventory.warehouses, inventory.material_returns oraz powiązane dane.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją dokumentów wydań ({@code long})
     * @return dane operacji dokumentów wydań przeznaczone do odpowiedzi API
     */
    @GetMapping("/{id}")
    public Object detail(Authentication auth, @PathVariable long id) {
        var rows = jdbc.queryForList(
            "SELECT location_id FROM inventory.issue_documents WHERE id=?",
            Long.class,
            id
        );
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        inventory.authorizeLocation(auth, rows.getFirst(), "warehouse.read");
        return Map.of(
            "canReceive",
            Boolean.TRUE.equals(
                jdbc.queryForObject(
                    "SELECT iam.has_permission(?,'warehouse.stock.receive',w.department_id) FROM inventory.locations l JOIN inventory.warehouses w ON w.id=l.warehouse_id WHERE l.id=?",
                    Boolean.class,
                    access.user(auth).id(),
                    rows.getFirst()
                )
            ),
            "returns",
            jdbc.queryForList(
                "SELECT r.product_id AS productId,r.quantity,r.reference,r.created_at AS createdAt,u.display_name AS actor FROM inventory.material_returns r JOIN iam.users u ON u.id=r.performed_by WHERE r.document_id=? ORDER BY r.id DESC",
                id
            ),
            "materials",
            jdbc.queryForList(
                "SELECT m.product_id AS productId,m.sku,m.name,m.quantity,m.unit,p.is_returnable AS returnable,u.decimal_places AS decimals,COALESCE((SELECT SUM(r.quantity) FROM inventory.material_returns r WHERE r.document_id=m.document_id AND r.product_id=m.product_id),0) AS returned FROM inventory.issue_document_materials m JOIN inventory.products p ON p.id=m.product_id JOIN inventory.units u ON u.id=p.base_unit_id WHERE m.document_id=? ORDER BY m.product_id",
                id
            ),
            "tools",
            jdbc.queryForList(
                "SELECT a.asset_id AS assetId,a.asset_tag AS tag,a.sku,a.name,(SELECT k.item_id AS itemId,k.name,k.issued_quantity AS quantity FROM inventory.assignment_kit_items k WHERE k.assignment_id=a.assignment_id ORDER BY k.item_id FOR JSON PATH) AS kitJson,aa.kit_comment AS kitComment FROM inventory.issue_document_assets a LEFT JOIN inventory.asset_assignments aa ON aa.id=a.assignment_id WHERE a.document_id=? ORDER BY a.asset_id",
                id
            )
        );
    }

    /**
     * Zapisuję wydanie materiałów lub narzędzi z kontrolą dostępności i odbiorcy.
     * Zapytania obejmują tabele: inventory.products, inventory.issue_documents, inventory.assets, hr.employees oraz powiązane dane.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Request ({@code Request})
     * @return dane operacji dokumentów wydań przeznaczone do odpowiedzi API
     */
    @PostMapping
    @Transactional
    public Object issue(Authentication auth, @Valid @RequestBody Request input) {
        inventory.authorizeLocation(auth, input.locationId(), "warehouse.read");
        inventory.authorizeLocation(auth, input.locationId(), "warehouse.stock.issue");
        var user = access.user(auth);
        if (input.materials().isEmpty() && input.assets().isEmpty()) {
            throw bad("Dodaj przynajmniej jeden materiał lub narzędzie.");
        }
        if (
            input.employeeId() == null &&
            (!input.assets().isEmpty() ||
                input
                    .materials()
                    .stream()
                    .anyMatch(m ->
                        Boolean.TRUE.equals(
                            jdbc.queryForObject(
                                "SELECT is_returnable FROM inventory.products WHERE id=?",
                                Boolean.class,
                                m.productId()
                            )
                        )
                    ))
        ) {
            throw bad("Wydanie narzędzi lub wyposażenia do zwrotu wymaga wskazania pracownika.");
        }
        var materials = new TreeMap<Long, Material>();
        for (var m : input.materials()) {
            if (materials.putIfAbsent(m.productId(), m) != null) {
                throw bad("Materiał dodano więcej niż raz. Zmień jego ilość w jednej pozycji.");
            }
        }
        var assets = new TreeMap<Long, Asset>();
        for (var a : input.assets()) {
            if (assets.putIfAbsent(a.assetId(), a) != null) {
                throw bad("Ten sam egzemplarz narzędzia dodano więcej niż raz.");
            }
        }
        String reference = input.reference().strip();
        StringBuilder canonical = new StringBuilder(
            input.locationId() + "|" + input.employeeId() + "|" + reference
        );
        for (var m : materials.values()) {
            canonical
                .append("|M:")
                .append(m.productId())
                .append(':')
                .append(m.quantity().stripTrailingZeros().toPlainString());
        }
        for (var a : assets.values()) {
            canonical
                .append("|A:")
                .append(a.assetId())
                .append(':')
                .append(a.expectedVersion().toLowerCase(Locale.ROOT));
        }
        for (var a : assets.values()) {
            if (a.kitChecks() != null || a.comment() != null) {
                canonical
                    .append("|KIT:")
                    .append(a.assetId())
                    .append(':')
                    .append(a.kitChecks())
                    .append(':')
                    .append(a.comment());
            }
        }
        String hash;
        try {
            hash = HexFormat.of().formatHex(
                MessageDigest.getInstance("SHA-256").digest(
                    canonical.toString().getBytes(StandardCharsets.UTF_8)
                )
            );
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
        var retry = jdbc.queryForList(
            "SELECT id,request_hash,performed_by FROM inventory.issue_documents WITH(UPDLOCK,HOLDLOCK) WHERE request_id=?",
            input.requestId().toString()
        );
        if (!retry.isEmpty()) {
            var r = retry.getFirst();
            if (
                !Objects.equals(r.get("performed_by"), user.id()) ||
                !r.get("request_hash").equals(hash)
            ) {
                throw conflict("Identyfikator wydania został użyty dla innych danych.");
            }
            return Map.of("id", r.get("id"), "number", "WYD-" + r.get("id"));
        }
        // All batches lock products and individual assets in a stable order. Every delegated write joins this transaction.
        var productIds = new TreeSet<Long>(materials.keySet());
        for (long id : assets.keySet()) {
            var rows = jdbc.queryForList(
                "SELECT product_id FROM inventory.assets WHERE id=?",
                Long.class,
                id
            );
            if (rows.isEmpty()) {
                throw bad("Nie znaleziono egzemplarza narzędzia.");
            }
            productIds.add(rows.getFirst());
        }
        for (long id : productIds) {
            if (
                jdbc
                    .queryForList(
                        "SELECT id FROM inventory.products WITH(UPDLOCK,HOLDLOCK) WHERE id=?",
                        Long.class,
                        id
                    )
                    .isEmpty()
            ) {
                throw bad("Nie znaleziono produktu.");
            }
        }
        for (var item : assets.values()) {
            var a = jdbc
                .queryForList(
                    "SELECT location_id,status,version FROM inventory.assets WITH(UPDLOCK,HOLDLOCK) WHERE id=?",
                    item.assetId()
                )
                .getFirst();
            if (
                !Objects.equals(a.get("location_id"), input.locationId()) ||
                !a.get("status").equals("AVAILABLE") ||
                !HexFormat.of()
                    .formatHex((byte[]) a.get("version"))
                    .equalsIgnoreCase(item.expectedVersion())
            ) {
                throw conflict(
                    "Narzędzie jest już wydane, zmieniło się lub znajduje się w innej lokalizacji. Odśwież formularz."
                );
            }
        }
        if (input.employeeId() != null) {
            if (
                jdbc
                    .queryForList(
                        "SELECT id FROM hr.employees WITH(UPDLOCK,HOLDLOCK) WHERE id=?",
                        Long.class,
                        input.employeeId()
                    )
                    .isEmpty() ||
                jdbc.queryForObject(
                    "SELECT COUNT(*) FROM hr.employment_periods WHERE employee_id=? AND valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(valid_to IS NULL OR valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))",
                    Integer.class,
                    input.employeeId()
                ) == 0
            ) {
                throw bad("Odbiorca nie jest obecnie zatrudniony.");
            }
        }
        long id = jdbc.queryForObject(
            "INSERT inventory.issue_documents(request_id,request_hash,location_id,employee_id,reference,performed_by) OUTPUT INSERTED.id VALUES(?,?,?,?,?,?)",
            Long.class,
            input.requestId().toString(),
            hash,
            input.locationId(),
            input.employeeId(),
            reference,
            user.id()
        );
        String number = "WYD-" + id,
            ledgerReference = number + " · " + reference;
        for (var m : materials.values()) {
            UUID request = UUID.nameUUIDFromBytes(
                (input.requestId() + ":material:" + m.productId()).getBytes(StandardCharsets.UTF_8)
            );
            inventory.issue(
                auth,
                new InventoryController.Issue(
                    request,
                    m.productId(),
                    input.locationId(),
                    m.quantity(),
                    ledgerReference
                )
            );
            jdbc.update(
                "INSERT inventory.issue_document_materials(document_id,product_id,quantity,sku,name,unit,movement_id) SELECT ?,p.id,?,p.sku,p.name,u.name,(SELECT id FROM inventory.stock_movements WHERE request_id=?) FROM inventory.products p JOIN inventory.units u ON u.id=p.base_unit_id WHERE p.id=?",
                id,
                m.quantity(),
                request.toString(),
                m.productId()
            );
        }
        for (var a : assets.values()) {
            UUID request = UUID.nameUUIDFromBytes(
                (input.requestId() + ":asset:" + a.assetId()).getBytes(StandardCharsets.UTF_8)
            );
            inventory.tool(
                auth,
                a.assetId(),
                "issue",
                new InventoryController.ToolAction(
                    request,
                    a.expectedVersion(),
                    input.employeeId(),
                    ledgerReference,
                    null,
                    a.kitChecks(),
                    a.comment()
                )
            );
            jdbc.update(
                "INSERT inventory.issue_document_assets(document_id,asset_id,asset_tag,sku,name,movement_id,assignment_id) SELECT ?,a.id,a.asset_tag,p.sku,p.name,(SELECT id FROM inventory.tool_movements WHERE request_id=?),(SELECT id FROM inventory.asset_assignments WHERE asset_id=a.id AND returned_at IS NULL) FROM inventory.assets a JOIN inventory.products p ON p.id=a.product_id WHERE a.id=?",
                id,
                request.toString(),
                a.assetId()
            );
        }
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) VALUES(?,'inventory.issue.document','issue_document',?,?)",
            user.id(),
            Long.toString(id),
            "{\"materials\":" +
                materials.size() +
                ",\"tools\":" +
                assets.size() +
                ",\"locationId\":" +
                input.locationId() +
                "}"
        );
        return Map.of("id", id, "number", number);
    }

    public record ReturnRequest(
        @NotNull UUID requestId,
        @Positive long productId,
        @NotNull @DecimalMin("0.000001") @Digits(integer = 12, fraction = 6) BigDecimal quantity,
        @NotBlank @Size(max = 120) String reference
    ) {}

    /**
     * Przyjmuję zwrot ilości z wcześniejszego wydania i ograniczam go do ilości pozostającej poza magazynem.
     * Zapytania obejmują tabele: inventory.issue_documents, inventory.products, inventory.issue_document_materials, inventory.units oraz powiązane dane.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją dokumentów wydań ({@code long})
     * @param input dane operacji opisane przez typ ReturnRequest ({@code ReturnRequest})
     * @return dane operacji dokumentów wydań przeznaczone do odpowiedzi API
     */
    @PostMapping("/{id}/returns")
    @Transactional
    public Object returnMaterial(
        Authentication auth,
        @PathVariable long id,
        @Valid @RequestBody ReturnRequest input
    ) {
        var places = jdbc.queryForList(
            "SELECT location_id FROM inventory.issue_documents WHERE id=?",
            Long.class,
            id
        );
        if (places.isEmpty()) {
            throw bad("Nie znaleziono wydania.");
        }
        long location = places.getFirst();
        inventory.authorizeLocation(auth, location, "warehouse.stock.receive");
        inventory.authorizeLocation(auth, location, "warehouse.read");
        var user = access.user(auth);
        if (
            jdbc
                .queryForList(
                    "SELECT id FROM inventory.products WITH(UPDLOCK,HOLDLOCK) WHERE id=?",
                    Long.class,
                    input.productId()
                )
                .isEmpty()
        ) {
            throw bad("Nie znaleziono produktu.");
        }
        var rows = jdbc.queryForList(
            "SELECT m.quantity,u.decimal_places FROM inventory.issue_document_materials m WITH(UPDLOCK,HOLDLOCK) JOIN inventory.products p ON p.id=m.product_id JOIN inventory.units u ON u.id=p.base_unit_id WHERE m.document_id=? AND m.product_id=?",
            id,
            input.productId()
        );
        if (rows.isEmpty()) {
            throw bad("Produktu nie ma na tym wydaniu.");
        }
        var previous = jdbc.queryForList(
            "SELECT * FROM inventory.material_returns WITH(UPDLOCK,HOLDLOCK) WHERE request_id=?",
            input.requestId().toString()
        );
        if (!previous.isEmpty()) {
            var old = previous.getFirst();
            if (
                !Objects.equals(old.get("document_id"), id) ||
                !Objects.equals(old.get("product_id"), input.productId()) ||
                !Objects.equals(old.get("performed_by"), user.id()) ||
                ((BigDecimal) old.get("quantity")).compareTo(input.quantity()) != 0 ||
                !old.get("reference").equals(input.reference())
            ) {
                throw conflict("Identyfikator zwrotu został użyty dla innych danych.");
            }
            return Map.of("id", old.get("id"));
        }
        var row = rows.getFirst();
        if (
            input.quantity().stripTrailingZeros().scale() >
            ((Number) row.get("decimal_places")).intValue()
        ) {
            throw bad("Ilość nie odpowiada jednostce produktu.");
        }
        BigDecimal returned = jdbc.queryForObject(
            "SELECT COALESCE(SUM(quantity),0) FROM inventory.material_returns WHERE document_id=? AND product_id=?",
            BigDecimal.class,
            id,
            input.productId()
        );
        if (returned.add(input.quantity()).compareTo((BigDecimal) row.get("quantity")) > 0) {
            throw conflict("Zwrot przekracza ilość pozostałą z tego wydania. Odśwież dokument.");
        }
        long result = jdbc.queryForObject(
            "INSERT inventory.material_returns(request_id,document_id,product_id,quantity,reference,performed_by) OUTPUT INSERTED.id VALUES(?,?,?,?,?,?)",
            Long.class,
            input.requestId().toString(),
            id,
            input.productId(),
            input.quantity(),
            input.reference(),
            user.id()
        );
        jdbc.update(
            "EXEC inventory.post_stock_movement @request_id=?,@product_id=?,@location_id=?,@quantity_delta=?,@movement_type='RETURN',@reference=?,@performed_by=?",
            input.requestId().toString(),
            input.productId(),
            location,
            input.quantity(),
            "ZW-" + result + " · WYD-" + id,
            user.id()
        );
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) VALUES(?,'inventory.material.return','material_return',?,?)",
            user.id(),
            Long.toString(result),
            "{\"documentId\":" +
                id +
                ",\"productId\":" +
                input.productId() +
                ",\"quantity\":" +
                input.quantity() +
                "}"
        );
        return Map.of("id", result);
    }
}
