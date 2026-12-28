package pl.uiwms.purchasing;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.departments.DepartmentsService;
import pl.uiwms.identity.CurrentAccess;

@RestController
@RequestMapping("/api/v1/orders")
public class OrdersController {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;
    private final DepartmentsService departments;
    private final pl.uiwms.governance.ConfigurationHealth health;
    private final pl.uiwms.inventory.OrderCatalog catalog;

    /**
     * Przygotowuję obiekt OrdersController z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param departments działy objęte operacją ({@code DepartmentsService})
     * @param health serwis diagnostyki konfiguracji i brakujących uprawnień ({@code pl.uiwms.governance.ConfigurationHealth})
     * @param catalog serwis katalogu produktów i zamówień ({@code pl.uiwms.inventory.OrderCatalog})
     */
    public OrdersController(
        JdbcTemplate jdbc,
        CurrentAccess access,
        DepartmentsService departments,
        pl.uiwms.governance.ConfigurationHealth health,
        pl.uiwms.inventory.OrderCatalog catalog
    ) {
        this.jdbc = jdbc;
        this.access = access;
        this.departments = departments;
        this.health = health;
        this.catalog = catalog;
    }

    public record Line(
        @NotBlank @Size(max = 500) String description,
        @Positive long unitId,
        @NotNull @DecimalMin("0.000001") @Digits(integer = 12, fraction = 6) BigDecimal quantity,
        @NotNull @DecimalMin("0.0001") @Digits(integer = 12, fraction = 4) BigDecimal unitPrice,
        @Positive Long productId
    ) {}

    public record Request(
        @Positive long departmentId,
        @Positive long categoryId,
        @NotNull @Size(min = 1, max = 50) List<@Valid Line> lines,
        @Positive Long warehouseId
    ) {}

    public record Decision(
        @NotBlank String expectedVersion,
        @Pattern(regexp = "APPROVE|REJECT") @NotNull String decision,
        @Size(max = 1000) String comment
    ) {}

    /**
     * Sprawdzam w bazie, czy konto ma wskazane uprawnienie.
     * @param user bieżący użytkownik lub login ({@code long})
     * @param code kod elementu lub wynik operacji ({@code String})
     * @param dept identyfikator lub dane działu ({@code long})
     * @return true, jeśli iam.has_permission potwierdzi uprawnienie konta w dziale zamówienia
     */
    private boolean permitted(long user, String code, long dept) {
        return Boolean.TRUE.equals(
            jdbc.queryForObject("SELECT iam.has_permission(?,?,?)", Boolean.class, user, code, dept)
        );
    }

    /**
     * Przygotowuję odpowiedź błędu niepoprawnych danych wejściowych.
     * @param text tekst do przetworzenia ({@code String})
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private ResponseStatusException bad(String text) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, text);
    }

    /**
     * Przygotowuję słowniki, uprawnienia i dane początkowe widoku.
     * Zapytania obejmują tabele: purchasing.order_rules, purchasing.categories, inventory.units, inventory.products oraz powiązane dane.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji zamówień zakupowych przeznaczone do odpowiedzi API
     */
    @GetMapping("/context")
    public Map<String, Object> context(Authentication auth) {
        var user = access.user(auth);
        var choices = new ArrayList<Map<String, Object>>();
        for (var dept : departments.mine(auth)) {
            if (permitted(user.id(), "orders.create", dept.id())) {
                choices.add(
                    Map.of(
                        "id",
                        dept.id(),
                        "name",
                        dept.name(),
                        "rules",
                        jdbc.queryForList(
                            "SELECT r.id,r.category_id AS categoryId,c.name AS category,r.max_amount AS maxAmount FROM purchasing.order_rules r JOIN purchasing.categories c ON c.id=r.category_id WHERE r.department_id=? AND r.is_active=1 AND c.is_active=1 ORDER BY c.name",
                            dept.id()
                        )
                    )
                );
            }
        }
        return Map.of(
            "warnings",
            departments
                .mine(auth)
                .stream()
                .flatMap(d -> health.department(d.id()).stream())
                .toList(),
            "departments",
            choices,
            "units",
            jdbc.queryForList(
                "SELECT id,name FROM inventory.units WHERE is_active=1 ORDER BY name"
            ),
            "products",
            choices.isEmpty()
                ? List.of()
                : jdbc.queryForList(
                      "SELECT p.id,p.sku,p.name,p.base_unit_id AS baseUnitId,c.purchasing_category_id AS purchasingCategoryId FROM inventory.products p JOIN inventory.categories c ON c.id=p.category_id WHERE p.is_active=1 AND c.is_active=1 ORDER BY p.name,p.id"
                  ),
            "warehouses",
            choices.isEmpty()
                ? List.of()
                : jdbc.queryForList(
                      "SELECT id,name FROM inventory.warehouses WHERE is_active=1 ORDER BY name"
                  ),
            "productUnits",
            choices.isEmpty()
                ? List.of()
                : jdbc.queryForList(
                      "SELECT product_id AS productId,unit_id AS unitId,base_quantity AS factor FROM inventory.product_units"
                  )
        );
    }

    /**
     * Odczytuję wersje rekordów potrzebne do bezpiecznego zapisu.
     * @param rows wiersze odczytane z bazy ({@code List<Map<String, Object>>})
     * @return kolekcja wyników dotyczących zamówień zakupowych
     */
    private List<Map<String, Object>> versions(List<Map<String, Object>> rows) {
        for (var row : rows) {
            row.put("version", HexFormat.of().formatHex((byte[]) row.remove("versionBytes")));
        }
        return rows;
    }

    /**
     * Sprawdzam, czy konto jest wskazanym decydentem dla zamówienia.
     * Zapytania obejmują tabele: purchasing.rule_approvers, iam.user_permission_overrides.
     * @param user bieżący użytkownik lub login ({@code long})
     * @param rule identyfikator reguły zamówień ({@code long})
     * @param dept identyfikator lub dane działu ({@code long})
     * @return true, jeśli konto jest aktualną księgową przypisaną do reguły i nie ma globalnego lub działowego zakazu orders.approve
     */
    private boolean designated(long user, long rule, long dept) {
        return (
            Boolean.TRUE.equals(
                jdbc.queryForObject(
                    "SELECT purchasing.is_current_accountant(?)",
                    Boolean.class,
                    user
                )
            ) &&
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM purchasing.rule_approvers WHERE rule_id=? AND user_id=?",
                Integer.class,
                rule,
                user
            ) > 0 &&
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM iam.user_permission_overrides WHERE user_id=? AND permission_code='orders.approve' AND effect='DENY' AND(department_id IS NULL OR department_id=?)",
                Integer.class,
                user,
                dept
            ) == 0
        );
    }

    /**
     * Odczytuję listę zamówień zakupowych.
     * Zapytania obejmują tabele: inventory.warehouses, purchasing.rule_approvers, iam.user_permission_overrides, purchasing.orders oraz powiązane dane.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param warehouseId identyfikator hali magazynowej ({@code Long})
     * @return kolekcja wyników dotyczących zamówień zakupowych
     */
    @GetMapping
    public List<Map<String, Object>> list(
        Authentication auth,
        @RequestParam(required = false) Long warehouseId
    ) {
        var user = access.user(auth);
        return versions(
            jdbc.queryForList(
                """
                SELECT TOP(200) o.id,o.destination_warehouse_id AS warehouseId,(SELECT name FROM inventory.warehouses WHERE id=o.destination_warehouse_id) AS warehouse,o.order_number AS number,o.department_id AS departmentId,d.name AS department,c.name AS category,
                  u.display_name AS requestedBy,o.status,o.total_amount AS totalAmount,o.currency,o.created_at AS createdAt,o.version AS versionBytes,
                  CASE WHEN o.requested_by<>? AND o.status='SUBMITTED' AND r.is_active=1 AND purchasing.is_current_accountant(?)=1
                    AND EXISTS(SELECT 1 FROM purchasing.rule_approvers a WHERE a.rule_id=r.id AND a.user_id=?)
                    AND NOT EXISTS(SELECT 1 FROM iam.user_permission_overrides x WHERE x.user_id=? AND x.permission_code='orders.approve' AND x.effect='DENY' AND(x.department_id IS NULL OR x.department_id=o.department_id))
                    AND(r.max_amount IS NULL OR o.total_amount<=r.max_amount) THEN 1 ELSE 0 END AS canDecide
                FROM purchasing.orders o JOIN org.departments d ON d.id=o.department_id JOIN iam.users u ON u.id=o.requested_by
                LEFT JOIN purchasing.order_rules r ON r.id=o.rule_id LEFT JOIN purchasing.categories c ON c.id=r.category_id
                WHERE (o.requested_by=? OR (purchasing.is_current_accountant(?)=1 AND EXISTS(SELECT 1 FROM purchasing.rule_approvers a WHERE a.rule_id=r.id AND a.user_id=?))
                  OR (iam.has_permission(?,'orders.read',o.department_id)=1 AND(?=1 OR EXISTS(
                    SELECT 1 FROM iam.users reader JOIN hr.employee_departments ed ON ed.employee_id=reader.employee_id
                    WHERE reader.id=? AND ed.department_id=o.department_id AND d.is_active=1 AND iam.has_permission(reader.id,'department.read',o.department_id)=1
                    AND ed.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ed.valid_to IS NULL OR ed.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))
                    AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=reader.employee_id AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))))))
                ) AND (?=0 OR o.destination_warehouse_id=?)
                ORDER BY o.created_at DESC,o.id DESC
                """,
                user.id(),
                user.id(),
                user.id(),
                user.id(),
                user.id(),
                user.id(),
                user.id(),
                user.id(),
                user.role().equals("ADMIN") || user.role().equals("OWNER"),
                user.id(),
                warehouseId == null ? 0 : warehouseId,
                warehouseId == null ? 0 : warehouseId
            )
        );
    }

    /**
     * Sprawdzam widoczność zamówień zakupowych.
     * Zapytania obejmują tabele: purchasing.orders, purchasing.order_rules.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją zamówień zakupowych ({@code long})
     * @return dane operacji zamówień zakupowych przeznaczone do odpowiedzi API
     */
    private Map<String, Object> visible(Authentication auth, long id) {
        var user = access.user(auth);
        var rows = jdbc.queryForList(
            "SELECT o.*,r.is_active AS rule_active,r.max_amount FROM purchasing.orders o LEFT JOIN purchasing.order_rules r ON r.id=o.rule_id WHERE o.id=?",
            id
        );
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        var order = rows.getFirst();
        long dept = ((Number) order.get("department_id")).longValue();
        long requester = ((Number) order.get("requested_by")).longValue();
        Number rule = (Number) order.get("rule_id");
        if (
            requester != user.id() &&
            !(rule != null && designated(user.id(), rule.longValue(), dept)) &&
            !(
                permitted(user.id(), "orders.read", dept) &&
                departments
                    .mine(auth)
                    .stream()
                    .anyMatch(d -> d.id() == dept)
            )
        ) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        return order;
    }

    /**
     * Odczytuję szczegóły zamówień zakupowych.
     * Zapytania obejmują tabele: purchasing.orders, inventory.warehouses, purchasing.order_lines, inventory.units oraz powiązane dane.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją zamówień zakupowych ({@code long})
     * @return dane operacji zamówień zakupowych przeznaczone do odpowiedzi API
     */
    @GetMapping("/{id}")
    public Map<String, Object> detail(Authentication auth, @PathVariable long id) {
        visible(auth, id);
        return Map.of(
            "destinationWarehouse",
            jdbc.queryForList(
                "SELECT w.id,w.name FROM purchasing.orders o JOIN inventory.warehouses w ON w.id=o.destination_warehouse_id WHERE o.id=?",
                id
            ),
            "lines",
            jdbc.queryForList(
                "SELECT l.id,l.product_id AS productId,l.product_snapshot AS productSnapshot,l.description,u.name AS unit,l.quantity,l.received_quantity AS received,l.estimated_unit_price AS unitPrice FROM purchasing.order_lines l JOIN inventory.units u ON u.id=l.unit_id WHERE order_id=? ORDER BY line_number",
                id
            ),
            "decisions",
            jdbc.queryForList(
                "SELECT d.decision,d.comment,d.decided_at AS decidedAt,u.display_name AS decidedBy FROM purchasing.order_decisions d JOIN iam.users u ON u.id=d.decided_by WHERE d.order_id=? ORDER BY d.id",
                id
            )
        );
    }

    /**
     * Tworzę nowy wpis zamówień zakupowych.
     * Zapytania obejmują tabele: purchasing.order_rules, purchasing.categories, purchasing.rule_approvers, iam.user_permission_overrides oraz powiązane dane.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Request ({@code Request})
     * @return dane operacji zamówień zakupowych przeznaczone do odpowiedzi API
     */
    @PostMapping
    @Transactional
    public Map<String, Object> create(Authentication auth, @Valid @RequestBody Request input) {
        var user = access.user(auth);
        if (
            departments
                .mine(auth)
                .stream()
                .noneMatch(d -> d.id() == input.departmentId()) ||
            !permitted(user.id(), "orders.create", input.departmentId())
        ) {
            throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "Nie masz prawa składać zamówień w tym dziale."
            );
        }
        var rules = jdbc.queryForList(
            "SELECT r.id,r.max_amount FROM purchasing.order_rules r WITH(UPDLOCK,HOLDLOCK) JOIN purchasing.categories c ON c.id=r.category_id WHERE r.department_id=? AND r.category_id=? AND r.is_active=1 AND c.is_active=1",
            input.departmentId(),
            input.categoryId()
        );
        if (rules.isEmpty()) {
            throw bad("Ten dział nie może zamawiać w wybranej kategorii.");
        }
        var rule = rules.getFirst();
        long ruleId = ((Number) rule.get("id")).longValue();
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM purchasing.rule_approvers a WHERE a.rule_id=? AND purchasing.is_current_accountant(a.user_id)=1 AND a.user_id<>? AND NOT EXISTS(SELECT 1 FROM iam.user_permission_overrides x WHERE x.user_id=a.user_id AND x.permission_code='orders.approve' AND x.effect='DENY' AND(x.department_id IS NULL OR x.department_id=?))",
                Integer.class,
                ruleId,
                user.id(),
                input.departmentId()
            ) == 0
        ) {
            throw bad(
                "Brak dostępnej osoby zatwierdzającej innej niż wnioskodawca. Skontaktuj się z administratorem."
            );
        }
        BigDecimal total = BigDecimal.ZERO;
        for (var line : input.lines()) {
            if (
                jdbc.queryForObject(
                    "SELECT COUNT(*) FROM inventory.units WHERE id=?",
                    Integer.class,
                    line.unitId()
                ) != 1
            ) {
                throw bad("Nieprawidłowa jednostka.");
            }
            total = total.add(
                line.quantity().multiply(line.unitPrice()).setScale(4, RoundingMode.HALF_UP)
            );
        }
        if (total.signum() <= 0 || total.precision() - total.scale() > 15) {
            throw bad("Nieprawidłowa wartość zamówienia.");
        }
        if (
            rule.get("max_amount") != null &&
            total.compareTo((BigDecimal) rule.get("max_amount")) > 0
        ) {
            throw bad("Zamówienie przekracza limit kwoty dla tej kategorii i działu.");
        }
        Long destination = input.warehouseId();
        if (
            input
                .lines()
                .stream()
                .anyMatch(l -> l.productId() != null)
        ) {
            if (destination == null) {
                var candidates = jdbc.queryForList(
                    "SELECT id FROM inventory.warehouses WHERE is_active=1 AND department_id=? ORDER BY id",
                    Long.class,
                    input.departmentId()
                );
                if (candidates.size() != 1) {
                    throw bad(
                        "Wybierz konkretny magazyn docelowy. Nie można domyślnie rozliczać kilku magazynów działu."
                    );
                }
                destination = candidates.getFirst();
            }
            if (
                jdbc.queryForObject(
                    "SELECT COUNT(*) FROM inventory.warehouses WHERE id=? AND is_active=1",
                    Integer.class,
                    destination
                ) != 1
            ) {
                throw bad("Wybierz aktywny magazyn docelowy.");
            }
        }
        String number = "ZAM-" + UUID.randomUUID();
        long id = jdbc.queryForObject(
            "INSERT purchasing.orders(order_number,department_id,requested_by,status,currency,rule_id,total_amount,destination_warehouse_id) OUTPUT INSERTED.id VALUES (?,?,?,'SUBMITTED','PLN',?,?,?)",
            Long.class,
            number,
            input.departmentId(),
            user.id(),
            ruleId,
            total,
            destination
        );
        int index = 0;
        for (var line : input.lines()) {
            var quote =
                line.productId() == null
                    ? null
                    : catalog.quote(
                          line.productId(),
                          line.unitId(),
                          input.categoryId(),
                          line.quantity()
                      );
            jdbc.update(
                "INSERT purchasing.order_lines(order_id,line_number,description,unit_id,quantity,estimated_unit_price,product_id,base_quantity_per_unit,product_snapshot) VALUES (?,?,?,?,?,?,?,?,?)",
                id,
                ++index,
                quote == null ? line.description().strip() : quote.description(),
                line.unitId(),
                line.quantity(),
                line.unitPrice(),
                line.productId(),
                quote == null ? null : quote.factor(),
                quote == null ? null : quote.snapshot()
            );
        }
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id) VALUES (?,'order.submit','order',?)",
            user.id(),
            Long.toString(id)
        );
        return Map.of("id", id, "number", number);
    }

    /**
     * Zapisuję decyzję dotyczącą oczekującej operacji z kontrolą aktualnego stanu.
     * Zapytania obejmują tabele: purchasing.orders, purchasing.order_rules, purchasing.categories, org.departments.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją zamówień zakupowych ({@code long})
     * @param input dane operacji opisane przez typ Decision ({@code Decision})
     * Nie zwracam wartości.
     */
    @PostMapping("/{id}/decision")
    @Transactional
    public void decide(
        Authentication auth,
        @PathVariable long id,
        @Valid @RequestBody Decision input
    ) {
        var user = access.user(auth);
        var rows = jdbc.queryForList(
            "SELECT id,requested_by,department_id,rule_id,total_amount,status,version AS versionBytes FROM purchasing.orders WITH(UPDLOCK,HOLDLOCK) WHERE id=?",
            id
        );
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        var order = rows.getFirst();
        Number rule = (Number) order.get("rule_id");
        long dept = ((Number) order.get("department_id")).longValue();
        if (
            ((Number) order.get("requested_by")).longValue() == user.id() ||
            rule == null ||
            !designated(user.id(), rule.longValue(), dept)
        ) {
            throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "Decyzję może podjąć wyłącznie wskazana osoba z księgowości. Nie można zatwierdzać własnych zamówień."
            );
        }
        if (
            !HexFormat.of()
                .formatHex((byte[]) order.get("versionBytes"))
                .equalsIgnoreCase(input.expectedVersion()) ||
            !order.get("status").equals("SUBMITTED")
        ) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Zamówienie zostało już zmienione lub rozpatrzone."
            );
        }
        var rules = jdbc.queryForList(
            "SELECT r.is_active,r.max_amount FROM purchasing.order_rules r WITH(UPDLOCK,HOLDLOCK) JOIN purchasing.categories c ON c.id=r.category_id JOIN org.departments d ON d.id=r.department_id WHERE r.id=? AND c.is_active=1 AND d.is_active=1",
            rule.longValue()
        );
        if (rules.isEmpty()) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Dział lub kategoria są nieaktywne."
            );
        }
        var current = rules.getFirst();
        if (
            !Boolean.TRUE.equals(current.get("is_active")) ||
            (current.get("max_amount") != null &&
                ((BigDecimal) order.get("total_amount")).compareTo(
                    (BigDecimal) current.get("max_amount")
                ) > 0)
        ) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Zasada jest nieaktywna lub zmienił się limit. Wymagana aktualizacja konfiguracji."
            );
        }
        // SQL trigger independently verifies the current named approver and employment.
        jdbc.update(
            "INSERT purchasing.order_decisions(order_id,decided_by,decision,comment) VALUES (?,?,?,?)",
            id,
            user.id(),
            input.decision(),
            input.comment()
        );
        jdbc.update(
            "UPDATE purchasing.orders SET status=? WHERE id=?",
            input.decision().equals("APPROVE") ? "APPROVED" : "REJECTED",
            id
        );
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id) VALUES (?,'order.decision','order',?)",
            user.id(),
            Long.toString(id)
        );
    }
}
