package pl.uiwms.inventory;

import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.identity.CurrentAccess;

@RestController
@RequestMapping("/api/v1")
public class ToolAssignmentsController {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;
    private final InventoryController inventory;

    /**
     * Przygotowuję obiekt ToolAssignmentsController z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param inventory serwis operacji magazynowych i kontroli lokalizacji ({@code InventoryController})
     */
    public ToolAssignmentsController(
        JdbcTemplate jdbc,
        CurrentAccess access,
        InventoryController inventory
    ) {
        this.jdbc = jdbc;
        this.access = access;
        this.inventory = inventory;
    }

    private static final String BASE = """
    WITH assigned AS(
     SELECT aa.id,aa.asset_id AS assetId,aa.employee_id AS employeeId,e.employee_number AS employeeNumber,
      e.first_name+N' '+e.last_name AS employee,a.asset_tag AS tag,a.serial_number AS serialNumber,p.name,p.sku,
      aa.issued_at AS issuedAt,aa.returned_at AS returnedAt,u.display_name AS issuedBy,aa.kit_comment AS comment,
      COALESCE(d.location_id,a.location_id) AS locationId,l.name AS sector,w.name AS warehouse,
      d.id AS documentId,CASE WHEN d.id IS NOT NULL THEN N'WYD-'+CONVERT(varchar(20),d.id) END AS documentNumber,
      a.status AS currentDeviceStatus,aa.kit_complete AS kitComplete,ci.comparison_json AS comparison,
      CASE WHEN EXISTS(SELECT 1 FROM inventory.assignment_kit_items k WHERE k.assignment_id=aa.id) THEN 1 ELSE 0 END AS hasSnapshot,
      CASE WHEN aa.returned_at IS NOT NULL AND(aa.kit_complete=0 OR EXISTS(
       SELECT 1 FROM OPENJSON(ci.comparison_json) WITH(issued int '$.issued',returned int '$.returned',consumable bit '$.consumable') c
       WHERE c.issued>c.returned AND COALESCE(c.consumable,0)=0)) THEN 1 ELSE 0 END AS hasDifferences
     FROM inventory.asset_assignments aa JOIN inventory.assets a ON a.id=aa.asset_id
     JOIN inventory.products p ON p.id=a.product_id JOIN hr.employees e ON e.id=aa.employee_id
     JOIN iam.users u ON u.id=aa.issued_by LEFT JOIN inventory.issue_document_assets da ON da.assignment_id=aa.id
     LEFT JOIN inventory.issue_documents d ON d.id=da.document_id
     LEFT JOIN inventory.locations l ON l.id=COALESCE(d.location_id,a.location_id)
     LEFT JOIN inventory.warehouses w ON w.id=l.warehouse_id
     OUTER APPLY(SELECT TOP(1) i.comparison_json FROM inventory.asset_inspections i
      WHERE i.assignment_id=aa.id AND i.purpose='RETURN' ORDER BY i.id DESC) ci
    )
    """;

    /**
     * Odczytuję lub przygotowuję dane wskazanego pracownika.
     * Zapytania obejmują tabele: hr.employees.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param employeeId identyfikator pracownika ({@code long})
     * @param q tekst wyszukiwania ({@code String})
     * @param status stan operacji lub zasobu ({@code String})
     * @param page numer strony wyników ({@code int})
     * @return dane operacji narzędzi wydanych pracownikom przeznaczone do odpowiedzi API
     */
    @GetMapping("/employees/{employeeId}/tools")
    public Object employee(
        Authentication auth,
        @PathVariable long employeeId,
        @RequestParam(defaultValue = "") String q,
        @RequestParam(defaultValue = "ALL") String status,
        @RequestParam(defaultValue = "0") int page
    ) {
        var u = access.user(auth);
        if (!Objects.equals(u.employeeId(), employeeId) && !u.canViewEmployees()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM hr.employees WHERE id=?",
                Integer.class,
                employeeId
            ) != 1
        ) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return list("employeeId", employeeId, q, status, page);
    }

    /**
     * Odczytuję lub zapisuję dane wskazanej hali magazynowej.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param locationId identyfikator sektora magazynu ({@code long})
     * @param q tekst wyszukiwania ({@code String})
     * @param status stan operacji lub zasobu ({@code String})
     * @param page numer strony wyników ({@code int})
     * @return dane operacji narzędzi wydanych pracownikom przeznaczone do odpowiedzi API
     */
    @GetMapping("/inventory/assignments")
    public Object warehouse(
        Authentication auth,
        @RequestParam long locationId,
        @RequestParam(defaultValue = "") String q,
        @RequestParam(defaultValue = "OPEN") String status,
        @RequestParam(defaultValue = "0") int page
    ) {
        inventory.authorizeLocation(auth, locationId, "warehouse.read");
        return list("locationId", locationId, q, status, page);
    }

    /**
     * Odczytuję listę narzędzi wydanych pracownikom.
     * @param scope zakres danych dostępnych dla konta ({@code String})
     * @param id identyfikator zasobu objętego operacją narzędzi wydanych pracownikom ({@code long})
     * @param q tekst wyszukiwania ({@code String})
     * @param status stan operacji lub zasobu ({@code String})
     * @param page numer strony wyników ({@code int})
     * @return kolekcja wyników dotyczących narzędzi wydanych pracownikom
     */
    private Object list(String scope, long id, String q, String status, int page) {
        if (
            q.length() > 200 ||
            page < 0 ||
            page > 1000000 ||
            !Set.of("ALL", "OPEN", "RETURNED", "DIFFERENCES").contains(status)
        ) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Nieprawidłowy filtr listy wydań."
            );
        }
        var args = new ArrayList<Object>(List.of(id));
        String where = " WHERE " + scope + "=?";
        where += switch (status) {
            case "OPEN" -> " AND returnedAt IS NULL";
            case "RETURNED" -> " AND returnedAt IS NOT NULL";
            case "DIFFERENCES" -> " AND hasDifferences=1";
            default -> "";
        };
        for (String token : q.strip().isEmpty() ? new String[0] : q.strip().split("\\s+")) {
            String term =
                "%" +
                token.replace("~", "~~").replace("%", "~%").replace("_", "~_").replace("[", "~[") +
                "%";
            where +=
                " AND CONCAT(employee,N' ',employeeNumber,N' ',tag,N' ',serialNumber,N' ',name,N' ',sku,N' ',warehouse,N' ',sector,N' ',documentNumber) LIKE ? ESCAPE '~'";
            args.add(term);
        }
        long total = jdbc.queryForObject(
            BASE + " SELECT COUNT_BIG(*) FROM assigned" + where,
            Long.class,
            args.toArray()
        );
        var summary = jdbc.queryForMap(
            BASE +
                " SELECT COUNT_BIG(*) AS total,COALESCE(SUM(CASE WHEN returnedAt IS NULL THEN 1 ELSE 0 END),0) AS active,COALESCE(SUM(CASE WHEN returnedAt IS NOT NULL THEN 1 ELSE 0 END),0) AS returned,COALESCE(SUM(hasDifferences),0) AS withDifferences FROM assigned WHERE " +
                scope +
                "=?",
            id
        );
        args.add(page * 20);
        return Map.of(
            "items",
            jdbc.queryForList(
                BASE +
                    " SELECT id,assetId,employeeId,employeeNumber,employee,tag,serialNumber,name,sku,issuedAt,returnedAt,issuedBy,locationId,sector,warehouse,documentNumber,currentDeviceStatus,hasSnapshot,hasDifferences FROM assigned" +
                    where +
                    " ORDER BY issuedAt DESC,id DESC OFFSET ? ROWS FETCH NEXT 20 ROWS ONLY",
                args.toArray()
            ),
            "total",
            total,
            "page",
            page,
            "pageSize",
            20,
            "summary",
            summary
        );
    }

    /**
     * Odczytuję szczegóły narzędzi wydanych pracownikom.
     * Zapytania obejmują tabele: inventory.assignment_kit_items, inventory.asset_assignments, inventory.asset_kit_items, inventory.asset_inspections.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją narzędzi wydanych pracownikom ({@code long})
     * @return dane operacji narzędzi wydanych pracownikom przeznaczone do odpowiedzi API
     */
    @GetMapping("/inventory/assignments/{id}")
    public Object detail(Authentication auth, @PathVariable long id) {
        var rows = jdbc.queryForList(BASE + " SELECT * FROM assigned WHERE id=?", id);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        var row = rows.getFirst();
        var u = access.user(auth);
        if (!Objects.equals(u.employeeId(), row.get("employeeId")) && !u.canViewEmployees()) {
            if (row.get("locationId") == null) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            inventory.authorizeLocation(
                auth,
                ((Number) row.get("locationId")).longValue(),
                "warehouse.read"
            );
        }
        return Map.of(
            "assignment",
            row,
            "items",
            jdbc.queryForList(
                """
                SELECT k.item_id AS itemId,k.name,k.issued_quantity AS issued,k.is_consumable AS consumable,k.serial_number AS serialNumber,
                 CASE WHEN aa.returned_at IS NULL THEN NULL WHEN c.returned IS NOT NULL THEN c.returned
                   WHEN aa.kit_complete=1 THEN k.issued_quantity ELSE NULL END AS returned,
                 CASE WHEN aa.returned_at IS NULL THEN NULL WHEN c.returned IS NOT NULL THEN k.issued_quantity-c.returned
                   WHEN aa.kit_complete=1 THEN 0 ELSE NULL END AS missingAtReturn,
                 i.good_quantity AS currentGood,i.expected_quantity AS currentExpected,
                 CASE WHEN ci.comparison_json IS NOT NULL THEN 'CHECKLIST' WHEN aa.returned_at IS NOT NULL AND aa.kit_complete=1 THEN 'DECLARED' ELSE 'UNKNOWN' END AS source
                FROM inventory.assignment_kit_items k JOIN inventory.asset_assignments aa ON aa.id=k.assignment_id
                LEFT JOIN inventory.asset_kit_items i ON i.id=k.item_id
                OUTER APPLY(SELECT TOP(1) comparison_json FROM inventory.asset_inspections WHERE assignment_id=aa.id AND purpose='RETURN' ORDER BY id DESC) ci
                OUTER APPLY(SELECT returned FROM OPENJSON(ci.comparison_json) WITH(itemId bigint '$.itemId',returned int '$.returned') WHERE itemId=k.item_id) c
                WHERE k.assignment_id=? ORDER BY k.item_id
                """,
                id
            )
        );
    }
}
