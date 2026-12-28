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
import pl.uiwms.inventory.InventoryController.Asset;

@RestController
@RequestMapping("/api/v1/inventory/receipt-documents")
public class ReceiptDocumentsController {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;
    private final InventoryController inventory;

    /**
     * Przygotowuję obiekt ReceiptDocumentsController z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param inventory serwis operacji magazynowych i kontroli lokalizacji ({@code InventoryController})
     */
    public ReceiptDocumentsController(
        JdbcTemplate jdbc,
        CurrentAccess access,
        InventoryController inventory
    ) {
        this.jdbc = jdbc;
        this.access = access;
        this.inventory = inventory;
    }

    public record Line(
        @Positive long productId,
        @Positive Long orderLineId,
        @Pattern(regexp = "[0-9a-fA-F]{16}") String expectedOrderVersion,
        @NotNull @DecimalMin("0.000001") @Digits(integer = 12, fraction = 6) BigDecimal quantity,
        @NotNull @Size(max = 100) List<@Valid Asset> assets
    ) {}

    public record Request(
        @NotNull UUID requestId,
        @Positive long locationId,
        @NotBlank @Size(max = 80) String reference,
        @NotNull @Size(min = 1, max = 50) List<@Valid Line> lines,
        Boolean autoAllocate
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
     * Przygotowuję fragment danych dokumentów przyjęć.
     * @param builder bufor budowanej reprezentacji danych ({@code StringBuilder})
     * @param value wartość wejściowa do sprawdzenia lub przekształcenia ({@code Object})
     * Nie zwracam wartości.
     */
    private void part(StringBuilder builder, Object value) {
        String text = Objects.toString(value, "");
        builder.append(text.length()).append(':').append(text);
    }

    /**
     * Odczytuję listę dokumentów przyjęć.
     * Zapytania obejmują tabele: inventory.receipt_document_lines, inventory.receipt_documents, iam.users.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param locationId identyfikator sektora magazynu ({@code long})
     * @return kolekcja wyników dotyczących dokumentów przyjęć
     */
    @GetMapping
    public Object list(Authentication auth, @RequestParam long locationId) {
        inventory.authorizeLocation(auth, locationId, "warehouse.stock.receive");
        return jdbc.queryForList(
            "SELECT TOP(100) d.id,N'PZ-'+CONVERT(varchar(20),d.id) AS number,d.reference,d.created_at AS createdAt,u.display_name AS actor,(SELECT COUNT(*) FROM inventory.receipt_document_lines l WHERE l.document_id=d.id) AS lines FROM inventory.receipt_documents d JOIN iam.users u ON u.id=d.performed_by WHERE d.location_id=? ORDER BY d.id DESC",
            locationId
        );
    }

    /**
     * Odczytuję szczegóły dokumentów przyjęć.
     * Zapytania obejmują tabele: inventory.receipt_documents, inventory.receipt_document_lines, inventory.receipts, inventory.products oraz powiązane dane.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją dokumentów przyjęć ({@code long})
     * @return dane operacji dokumentów przyjęć przeznaczone do odpowiedzi API
     */
    @GetMapping("/{id}")
    public Object detail(Authentication auth, @PathVariable long id) {
        var rows = jdbc.queryForList(
            "SELECT location_id FROM inventory.receipt_documents WHERE id=?",
            Long.class,
            id
        );
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        inventory.authorizeLocation(auth, rows.getFirst(), "warehouse.stock.receive");
        return Map.of(
            "lines",
            jdbc.queryForList(
                "SELECT l.receipt_id AS receiptId,l.sku,l.name,l.unit,r.quantity,r.base_quantity AS baseQuantity,u.name AS baseUnit,o.order_number AS orderNumber,ol.quantity-ol.received_quantity AS remaining FROM inventory.receipt_document_lines l JOIN inventory.receipts r ON r.id=l.receipt_id JOIN inventory.products p ON p.id=r.product_id JOIN inventory.units u ON u.id=p.base_unit_id LEFT JOIN purchasing.order_lines ol ON ol.id=r.order_line_id LEFT JOIN purchasing.orders o ON o.id=ol.order_id WHERE l.document_id=? ORDER BY l.receipt_id",
                id
            ),
            "tools",
            jdbc.queryForList(
                "SELECT a.asset_tag AS tag,a.serial_number AS serialNumber,p.name,p.sku FROM inventory.receipt_document_lines l JOIN inventory.assets a ON a.receipt_id=l.receipt_id JOIN inventory.products p ON p.id=a.product_id WHERE l.document_id=? ORDER BY a.id",
                id
            )
        );
    }

    /**
     * Zapisuję przyjęcie do magazynu zgodnie z wybranym źródłem i kontrolą ilości.
     * Zapytania obejmują tabele: inventory.receipt_documents, purchasing.order_lines, purchasing.orders, inventory.products oraz powiązane dane.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Request ({@code Request})
     * @return dane operacji dokumentów przyjęć przeznaczone do odpowiedzi API
     */
    @PostMapping
    @Transactional
    public Object receive(Authentication auth, @Valid @RequestBody Request input) {
        inventory.authorizeLocation(auth, input.locationId(), "warehouse.stock.receive");
        var user = access.user(auth);
        var lines = new ArrayList<>(input.lines());
        lines.sort(
            Comparator.comparingLong(Line::productId).thenComparing(l ->
                l.orderLineId() == null ? 0 : l.orderLineId()
            )
        );
        var seen = new HashSet<String>();
        var tags = new HashSet<String>();
        var canonical = new StringBuilder();
        part(canonical, input.locationId());
        part(canonical, input.reference().strip());
        if (Boolean.TRUE.equals(input.autoAllocate())) {
            part(canonical, "FIFO");
        }
        for (var line : lines) {
            String key =
                line.orderLineId() == null ? "M:" + line.productId() : "O:" + line.orderLineId();
            if (!seen.add(key)) {
                throw bad("Ta pozycja przyjęcia została dodana więcej niż raz.");
            }
            if (line.orderLineId() != null && line.expectedOrderVersion() == null) {
                throw bad("Pozycja zamówienia wymaga aktualnej wersji.");
            }
            part(canonical, line.productId());
            part(canonical, line.orderLineId());
            part(
                canonical,
                line.expectedOrderVersion() == null
                    ? null
                    : line.expectedOrderVersion().toLowerCase(Locale.ROOT)
            );
            part(canonical, line.quantity().stripTrailingZeros().toPlainString());
            var assets = new ArrayList<>(line.assets());
            assets.sort(Comparator.comparing(InventoryController.Asset::tag));
            part(canonical, assets.size());
            for (var a : assets) {
                if (!tags.add(a.tag().toUpperCase(Locale.ROOT))) {
                    throw bad("Numery ewidencyjne narzędzi muszą być unikalne w całej dostawie.");
                }
                part(canonical, a.tag());
                part(canonical, a.serialNumber());
                part(canonical, a.accessoryNotes());
                if (a.kitChecks() != null) {
                    part(canonical, a.kitChecks());
                }
            }
        }
        if (tags.size() > 100) {
            throw bad("Jedno przyjęcie może zawierać najwyżej 100 egzemplarzy narzędzi.");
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
            "SELECT id,request_hash,performed_by FROM inventory.receipt_documents WITH(UPDLOCK,HOLDLOCK) WHERE request_id=?",
            input.requestId().toString()
        );
        if (!retry.isEmpty()) {
            var r = retry.getFirst();
            if (
                !Objects.equals(r.get("performed_by"), user.id()) ||
                !r.get("request_hash").equals(hash)
            ) {
                throw conflict("Identyfikator przyjęcia został użyty dla innych danych.");
            }
            return Map.of("id", r.get("id"), "number", "PZ-" + r.get("id"));
        }
        if (Boolean.TRUE.equals(input.autoAllocate())) {
            lines = allocate(auth, input, lines);
        }
        // Validate every original order version before the first receipt changes any of them.
        var orderForLine = new HashMap<Long, Long>();
        var orderIds = new TreeSet<Long>();
        for (var line : lines) {
            if (line.orderLineId() != null) {
                var ids = jdbc.queryForList(
                    "SELECT order_id FROM purchasing.order_lines WHERE id=?",
                    Long.class,
                    line.orderLineId()
                );
                if (ids.isEmpty()) {
                    throw bad("Nie znaleziono pozycji zamówienia.");
                }
                orderForLine.put(line.orderLineId(), ids.getFirst());
                orderIds.add(ids.getFirst());
            }
        }
        var originalVersions = new HashMap<Long, String>();
        for (long order : orderIds) {
            var row = jdbc
                .queryForList(
                    "SELECT version FROM purchasing.orders WITH(UPDLOCK,HOLDLOCK) WHERE id=?",
                    order
                )
                .getFirst();
            originalVersions.put(order, HexFormat.of().formatHex((byte[]) row.get("version")));
        }
        for (var line : lines) {
            if (
                line.orderLineId() != null &&
                !originalVersions
                    .get(orderForLine.get(line.orderLineId()))
                    .equalsIgnoreCase(line.expectedOrderVersion())
            ) {
                throw conflict(
                    "Zamówienie lub przyjęta ilość zmieniły się. Odśwież formularz przyjęcia."
                );
            }
        }
        for (long product : new TreeSet<>(lines.stream().map(Line::productId).toList())) {
            if (
                jdbc
                    .queryForList(
                        "SELECT id FROM inventory.products WITH(UPDLOCK,HOLDLOCK) WHERE id=?",
                        Long.class,
                        product
                    )
                    .isEmpty()
            ) {
                throw bad("Nie znaleziono produktu.");
            }
        }
        long id = jdbc.queryForObject(
            "INSERT inventory.receipt_documents(request_id,request_hash,location_id,reference,performed_by) OUTPUT INSERTED.id VALUES(?,?,?,?,?)",
            Long.class,
            input.requestId().toString(),
            hash,
            input.locationId(),
            input.reference().strip(),
            user.id()
        );
        String number = "PZ-" + id;
        int index = 0;
        for (var line : lines) {
            String version =
                line.orderLineId() == null
                    ? null
                    : HexFormat.of().formatHex(
                          jdbc.queryForObject(
                              "SELECT version FROM purchasing.orders WHERE id=?",
                              byte[].class,
                              orderForLine.get(line.orderLineId())
                          )
                      );
            UUID request = UUID.nameUUIDFromBytes(
                (input.requestId() + ":line:" + index++).getBytes(StandardCharsets.UTF_8)
            );
            var received = inventory.receiveAllocated(
                auth,
                new InventoryController.Receipt(
                    request,
                    line.productId(),
                    input.locationId(),
                    line.orderLineId(),
                    version,
                    line.quantity(),
                    number + " · " + input.reference().strip(),
                    line.assets()
                ),
                Boolean.TRUE.equals(input.autoAllocate())
            );
            jdbc.update(
                "INSERT inventory.receipt_document_lines(document_id,receipt_id,sku,name,unit) SELECT ?,r.id,p.sku,COALESCE(JSON_VALUE(ol.product_snapshot,'$.name'),p.name),u.name FROM inventory.receipts r JOIN inventory.products p ON p.id=r.product_id LEFT JOIN purchasing.order_lines ol ON ol.id=r.order_line_id JOIN inventory.units u ON u.id=COALESCE(ol.unit_id,p.base_unit_id) WHERE r.id=?",
                id,
                received.get("receiptId")
            );
        }
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) VALUES(?,'inventory.receipt.document','receipt_document',?,?)",
            user.id(),
            Long.toString(id),
            "{\"lines\":" + lines.size() + ",\"locationId\":" + input.locationId() + "}"
        );
        return Map.of("id", id, "number", number);
    }

    /**
     * Przydzielam przyjętą ilość do oczekujących pozycji zamówień właściwego magazynu.
     * Zapytania obejmują tabele: inventory.locations, inventory.warehouses, purchasing.orders, purchasing.order_lines.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Request ({@code Request})
     * @param supplied pozycje dokumentu przekazane przez klienta ({@code List<Line>})
     * @return kolekcja wyników dotyczących dokumentów przyjęć
     */
    private ArrayList<Line> allocate(Authentication auth, Request input, List<Line> supplied) {
        var place = jdbc.queryForMap(
            "SELECT w.id,w.department_id FROM inventory.locations l JOIN inventory.warehouses w ON w.id=l.warehouse_id WHERE l.id=?",
            input.locationId()
        );
        // Lock orders before products, in stable order, also for concurrent receipts.
        jdbc.queryForList(
            "SELECT o.id FROM purchasing.orders o WITH(UPDLOCK,HOLDLOCK) WHERE o.destination_warehouse_id=? AND o.status IN('APPROVED','ORDERED') ORDER BY o.id",
            Long.class,
            place.get("id")
        );
        var result = new ArrayList<Line>();
        var seen = new HashSet<Long>();
        for (var item : supplied) {
            if (item.orderLineId() != null || !seen.add(item.productId())) {
                throw bad(
                    "Automatyczne przyjęcie wymaga jednej pozycji produktu w jednostce podstawowej."
                );
            }
            BigDecimal left = item.quantity();
            int assetOffset = 0;
            var candidates = jdbc.queryForList(
                "SELECT l.id,l.quantity-l.received_quantity AS remaining,l.base_quantity_per_unit AS factor,o.version FROM purchasing.orders o JOIN purchasing.order_lines l ON l.order_id=o.id WHERE o.destination_warehouse_id=? AND o.status IN('APPROVED','ORDERED') AND l.product_id=? AND l.base_quantity_per_unit>0 AND l.received_quantity<l.quantity ORDER BY o.created_at,o.id,l.line_number",
                place.get("id"),
                item.productId()
            );
            for (var row : candidates) {
                if (left.signum() == 0) {
                    break;
                }
                BigDecimal factor = (BigDecimal) row.get("factor"),
                    base = left.min(((BigDecimal) row.get("remaining")).multiply(factor)),
                    purchase;
                try {
                    purchase = base.divide(factor, 6, java.math.RoundingMode.UNNECESSARY);
                } catch (ArithmeticException ex) {
                    throw bad(
                        "Ilość nie daje się dokładnie przeliczyć na jednostkę zamówienia. Przyjmij pełne opakowanie lub użyj ręcznego rozliczenia."
                    );
                }
                List<Asset> assets = List.of();
                if (!item.assets().isEmpty()) {
                    int count;
                    try {
                        count = base.intValueExact();
                    } catch (ArithmeticException ex) {
                        throw bad("Liczba narzędzi musi być całkowita.");
                    }
                    if (assetOffset + count > item.assets().size()) {
                        throw bad("Liczba numerów narzędzi nie odpowiada przyjęciu.");
                    }
                    assets = new ArrayList<>(
                        item.assets().subList(assetOffset, assetOffset + count)
                    );
                    assetOffset += count;
                }
                result.add(
                    new Line(
                        item.productId(),
                        ((Number) row.get("id")).longValue(),
                        HexFormat.of().formatHex((byte[]) row.get("version")),
                        purchase,
                        assets
                    )
                );
                left = left.subtract(base);
            }
            if (left.signum() > 0) {
                result.add(
                    new Line(
                        item.productId(),
                        null,
                        null,
                        left,
                        new ArrayList<>(item.assets().subList(assetOffset, item.assets().size()))
                    )
                );
            }
        }
        return result;
    }
}
