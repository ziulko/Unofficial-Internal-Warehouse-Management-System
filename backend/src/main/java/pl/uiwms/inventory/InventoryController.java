package pl.uiwms.inventory;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.identity.CurrentAccess;

@RestController
@RequestMapping("/api/v1/inventory")
public class InventoryController {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;
    private final StockPlanning planning;
    private final pl.uiwms.purchasing.OrdersController orders;

    /**
     * Przygotowuję obiekt InventoryController z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param planning serwis wyliczający braki i uzupełnienie zapasu ({@code StockPlanning})
     * @param orders kontroler obsługujący dostęp i reguły zamówień ({@code pl.uiwms.purchasing.OrdersController})
     */
    public InventoryController(
        JdbcTemplate jdbc,
        CurrentAccess access,
        StockPlanning planning,
        pl.uiwms.purchasing.OrdersController orders
    ) {
        this.jdbc = jdbc;
        this.access = access;
        this.planning = planning;
        this.orders = orders;
    }

    public record Attribute(
        @Positive long attributeId,
        @Size(max = 1000) String textValue,
        @DecimalMin("0") @Digits(integer = 12, fraction = 6) BigDecimal numberValue,
        Boolean booleanValue,
        Long optionId
    ) {}

    public record Conversion(
        @Positive long unitId,
        @NotNull @DecimalMin("0.000001") @Digits(integer = 12, fraction = 6) BigDecimal baseQuantity
    ) {}

    public record Product(
        @NotBlank @Pattern(regexp = "[A-Za-z0-9._/-]{1,80}") String sku,
        @NotBlank @Size(max = 250) String name,
        @NotBlank @Size(max = 160) String family,
        @Size(max = 120) String brand,
        @Positive long categoryId,
        @Positive long baseUnitId,
        @NotNull @Pattern(regexp = "MATERIAL|TOOL") String kind,
        @Size(max = 2000) String description,
        @NotNull Boolean active,
        @NotNull @Size(max = 100) List<@Valid Attribute> attributes,
        @NotNull @Size(max = 10) List<@Valid Conversion> conversions,
        @Pattern(regexp = "[0-9a-fA-F]{16}") String expectedVersion,
        Boolean returnable
    ) {}

    public record Mapping(@Positive long purchasingCategoryId, Long expectedPurchasingCategoryId) {}

    public record Unit(
        @NotBlank @Pattern(regexp = "[A-Z][A-Z0-9_]{0,19}") String code,
        @NotBlank @Size(max = 80) String name,
        @Min(0) @Max(6) int decimalPlaces
    ) {}

    public record Category(
        @NotBlank @Pattern(regexp = "[A-Z][A-Z0-9_]{0,59}") String code,
        @NotBlank @Size(max = 120) String name,
        @Positive long purchasingCategoryId,
        @NotNull @Size(max = 100) List<@Positive Long> attributeIds
    ) {}

    public record Definition(
        @NotBlank @Pattern(regexp = "[A-Z][A-Z0-9_]{0,59}") String code,
        @NotBlank @Size(max = 120) String name,
        @NotNull @Pattern(regexp = "TEXT|NUMBER|BOOLEAN") String valueType
    ) {}

    public record Sector(
        @NotBlank @Pattern(regexp = "[A-Z0-9_-]{1,60}") String code,
        @NotBlank @Size(max = 160) String name
    ) {}

    public record Warehouse(
        @Positive long departmentId,
        @NotBlank @Pattern(regexp = "[A-Z0-9_-]{1,40}") String code,
        @NotBlank @Size(max = 160) String name,
        @Size(min = 1, max = 50) List<@Valid Sector> sectors
    ) {}

    public record PlaceEdit(
        @NotBlank @Pattern(regexp = "[A-Z0-9_-]{1,60}") String code,
        @NotBlank @Size(max = 160) String name,
        @NotBlank @Size(max = 60) String expectedCode,
        @NotBlank @Size(max = 160) String expectedName
    ) {}

    public record Storage(
        @Positive long warehouseId,
        @NotBlank @Pattern(regexp = "[A-Z0-9_-]{1,60}") String code,
        @NotBlank @Size(max = 160) String name
    ) {}

    public record Asset(
        @NotBlank @Pattern(regexp = "[A-Za-z0-9._/-]{1,80}") String tag,
        @Size(max = 160) String serialNumber,
        @Size(max = 1000) String accessoryNotes,
        @Size(max = 100) List<DeviceInspections.@Valid Check> kitChecks
    ) {
        /**
         * Przygotowuję obiekt Asset z przekazanych danych i zależności.
         * @param tag wewnętrzne oznaczenie egzemplarza narzędzia ({@code String})
         * @param serialNumber numer seryjny konkretnego egzemplarza ({@code String})
         * @param accessoryNotes uwagi o wyposażeniu przy przyjęciu egzemplarza ({@code String})
         */
        public Asset(String tag, String serialNumber, String accessoryNotes) {
            this(tag, serialNumber, accessoryNotes, null);
        }
    }

    public record Receipt(
        @NotNull UUID requestId,
        @Positive long productId,
        @Positive long locationId,
        @Positive Long orderLineId,
        @Pattern(regexp = "[0-9a-fA-F]{16}") String expectedOrderVersion,
        @NotNull @DecimalMin("0.000001") @Digits(integer = 12, fraction = 6) BigDecimal quantity,
        @NotBlank @Size(max = 120) String reference,
        @NotNull @Size(max = 100) List<@Valid Asset> assets
    ) {}

    public record Issue(
        @NotNull UUID requestId,
        @Positive long productId,
        @Positive long locationId,
        @NotNull @DecimalMin("0.000001") @Digits(integer = 12, fraction = 6) BigDecimal quantity,
        @NotBlank @Size(max = 120) String reference
    ) {}

    public record ToolAction(
        @NotNull UUID requestId,
        @NotBlank @Pattern(regexp = "[0-9a-fA-F]{16}") String expectedVersion,
        @Positive Long employeeId,
        @NotBlank @Size(max = 120) String reference,
        Boolean kitComplete,
        @Size(min = 1, max = 100) List<DeviceInspections.@Valid Check> issueChecks,
        @Size(max = 1000) String issueComment
    ) {
        /**
         * Przygotowuję obiekt ToolAction z przekazanych danych i zależności.
         * @param requestId identyfikator żądania używany przy kontroli ponowień ({@code UUID})
         * @param expectedVersion wersja rekordu otrzymana przy odczycie, służąca do wykrywania konfliktów ({@code String})
         * @param employeeId identyfikator pracownika ({@code Long})
         * @param reference oznaczenie dokumentu lub cel operacji ({@code String})
         * @param kitComplete informacja o kompletności zwracanego wyposażenia ({@code Boolean})
         */
        public ToolAction(
            UUID requestId,
            String expectedVersion,
            Long employeeId,
            String reference,
            Boolean kitComplete
        ) {
            this(requestId, expectedVersion, employeeId, reference, kitComplete, null, null);
        }

        /**
         * Przygotowuję obiekt ToolAction z przekazanych danych i zależności.
         * @param requestId identyfikator żądania używany przy kontroli ponowień ({@code UUID})
         * @param expectedVersion wersja rekordu otrzymana przy odczycie, służąca do wykrywania konfliktów ({@code String})
         * @param employeeId identyfikator pracownika ({@code Long})
         * @param reference oznaczenie dokumentu lub cel operacji ({@code String})
         */
        public ToolAction(
            UUID requestId,
            String expectedVersion,
            Long employeeId,
            String reference
        ) {
            this(requestId, expectedVersion, employeeId, reference, null, null, null);
        }
    }

    /**
     * Przygotowuję odpowiedź błędu niepoprawnych danych wejściowych.
     * @param s przetwarzany tekst lub stan ({@code String})
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private ResponseStatusException bad(String s) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, s);
    }

    /**
     * Przygotowuję błąd konfliktu stanu lub wersji rekordu.
     * @param s przetwarzany tekst lub stan ({@code String})
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private ResponseStatusException conflict(String s) {
        return new ResponseStatusException(HttpStatus.CONFLICT, s);
    }

    /**
     * Wymagam dostępu do katalogu i stanów magazynu.
     * @param b warunek dostępu; false powoduje odmowę HTTP 403 ({@code boolean})
     * Nie zwracam wartości.
     */
    private void require(boolean b) {
        if (!b) {
            throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "Brak uprawnień do tej operacji magazynowej."
            );
        }
    }

    /**
     * Sprawdzam wymagane uprawnienie w dziale przypisanym do lokalizacji magazynowej.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code long})
     * @param permission kod sprawdzanego uprawnienia ({@code String})
     * Nie zwracam wartości.
     */
    void authorizeLocation(Authentication auth, long id, String permission) {
        location(access.user(auth), id, permission);
    }

    /**
     * Odczytuję lokalizacje dostępne do przeglądania w zakresie katalogu i stanów magazynu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return kolekcja wyników dotyczących katalogu i stanów magazynu
     */
    public List<Map<String, Object>> readableLocations(Authentication auth) {
        return locations(access.user(auth))
            .stream()
            .filter(l -> Boolean.TRUE.equals(l.get("canRead")))
            .toList();
    }

    /**
     * Sprawdzam dodatkowe prawa wymagane przez uprzywilejowaną operację.
     * @param u profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @return true dla roli konta OWNER lub ADMIN; uprawnienia magazynowe sprawdzam osobno
     */
    private boolean privileged(CurrentAccess.SessionUser u) {
        return u.role().equals("OWNER") || u.role().equals("ADMIN");
    }

    /**
     * Sprawdzam lub przygotowuję wskazane uprawnienie w jego zakresie.
     * @param user bieżący użytkownik lub login ({@code long})
     * @param p dane przetwarzanego wpisu ({@code String})
     * @param dept identyfikator lub dane działu ({@code Long})
     * @return true, jeśli iam.has_permission potwierdzi wskazane prawo w podanym zakresie działu
     */
    private boolean permission(long user, String p, Long dept) {
        return Boolean.TRUE.equals(
            jdbc.queryForObject("SELECT iam.has_permission(?,?,?)", Boolean.class, user, p, dept)
        );
    }

    /**
     * Sprawdzam członkostwo w zakresie katalogu i stanów magazynu.
     * @param u profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @param dept identyfikator lub dane działu ({@code long})
     * @return true dla właściciela, administratora lub pracownika aktualnie należącego do działu
     */
    private boolean member(CurrentAccess.SessionUser u, long dept) {
        return (
            privileged(u) ||
            (u.employeeId() != null &&
                Boolean.TRUE.equals(
                    jdbc.queryForObject(
                        "SELECT org.is_current_member(?,?)",
                        Boolean.class,
                        u.employeeId(),
                        dept
                    )
                ))
        );
    }

    /**
     * Sprawdzam w bazie, czy konto ma wskazane uprawnienie.
     * @param u profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @param p dane przetwarzanego wpisu ({@code String})
     * @param dept identyfikator lub dane działu ({@code long})
     * @return true, jeśli wykonawca spełnia warunek członkostwa i ma wskazane uprawnienie działowe
     */
    private boolean permitted(CurrentAccess.SessionUser u, String p, long dept) {
        return member(u, dept) && permission(u.id(), p, dept);
    }

    /**
     * Sprawdzam wymagany zakres zarządzania przed wykonaniem operacji.
     * Zapytania obejmują tabele: org.departments.
     * @param u profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @return true, jeśli administrator lub właściciel ma globalne warehouse.catalog.manage albo pracownik ma to prawo w jednym z aktywnych działów
     */
    private boolean manage(CurrentAccess.SessionUser u) {
        if (privileged(u)) {
            return permission(u.id(), "warehouse.catalog.manage", null);
        }
        return jdbc
            .queryForList("SELECT id FROM org.departments WHERE is_active=1", Long.class)
            .stream()
            .anyMatch(d -> permitted(u, "warehouse.catalog.manage", d));
    }

    /**
     * Odczytuję dostępne sektory magazynowe.
     * Zapytania obejmują tabele: inventory.locations, inventory.warehouses.
     * @param u profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @return kolekcja wyników dotyczących katalogu i stanów magazynu
     */
    private List<Map<String, Object>> locations(CurrentAccess.SessionUser u) {
        return jdbc
            .queryForList(
                "SELECT l.id,l.name,l.code,w.name AS warehouse,w.id AS warehouseId,w.department_id AS departmentId FROM inventory.locations l JOIN inventory.warehouses w ON w.id=l.warehouse_id WHERE l.is_active=1 AND w.is_active=1 ORDER BY w.name,l.name"
            )
            .stream()
            .filter(l -> {
                long d = ((Number) l.get("departmentId")).longValue();
                return (
                    permitted(u, "warehouse.read", d) ||
                    permitted(u, "warehouse.stock.receive", d) ||
                    permitted(u, "warehouse.stock.issue", d)
                );
            })
            .map(l -> {
                long d = ((Number) l.get("departmentId")).longValue();
                l.put("canConfigureStock", permitted(u, "warehouse.catalog.manage", d));
                l.put("canOrder", permitted(u, "orders.create", d));
                l.put("canRead", permitted(u, "warehouse.read", d));
                l.put("canReceive", permitted(u, "warehouse.stock.receive", d));
                l.put("canIssue", permitted(u, "warehouse.stock.issue", d));
                return l;
            })
            .toList();
    }

    /**
     * Odczytuję katalog katalogu i stanów magazynu.
     * Zapytania obejmują tabele: org.departments.
     * @param u profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * Nie zwracam wartości.
     */
    private void catalog(CurrentAccess.SessionUser u) {
        require(
            manage(u) ||
                !locations(u).isEmpty() ||
                jdbc
                    .queryForList("SELECT id FROM org.departments WHERE is_active=1", Long.class)
                    .stream()
                    .anyMatch(d -> permitted(u, "orders.create", d))
        );
    }

    /**
     * Wymagam aktywnego sektora i hali oraz wskazanego prawa w dziale hali, a następnie zwracam rekord lokalizacji.
     * Zapytania obejmują tabele: inventory.locations, inventory.warehouses.
     * @param u profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code long})
     * @param action rodzaj akcji do wykonania ({@code String})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    private Map<String, Object> location(CurrentAccess.SessionUser u, long id, String action) {
        var list = jdbc.queryForList(
            "SELECT l.*,w.department_id FROM inventory.locations l JOIN inventory.warehouses w ON w.id=l.warehouse_id WHERE l.id=? AND l.is_active=1 AND w.is_active=1",
            id
        );
        if (list.isEmpty()) {
            throw bad("Wybierz aktywną lokalizację magazynową.");
        }
        require(permitted(u, action, ((Number) list.getFirst().get("department_id")).longValue()));
        return list.getFirst();
    }

    /**
     * Przygotowuję słowniki, uprawnienia i dane początkowe widoku.
     * Zapytania obejmują tabele: inventory.locations, inventory.warehouses, org.departments, inventory.units oraz powiązane dane.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @GetMapping("/context")
    public Map<String, Object> context(Authentication auth) {
        var u = access.user(auth);
        catalog(u);
        var result = new LinkedHashMap<String, Object>();
        result.put("canManage", manage(u));
        result.put(
            "warehouses",
            jdbc
                .queryForList(
                    "SELECT w.id,w.code,w.name,w.department_id AS departmentId,d.name AS department,(SELECT COUNT(*) FROM inventory.locations l WHERE l.warehouse_id=w.id AND l.is_active=1) AS sectorCount FROM inventory.warehouses w JOIN org.departments d ON d.id=w.department_id WHERE w.is_active=1 AND d.is_active=1 ORDER BY w.name,w.id"
                )
                .stream()
                .filter(w -> member(u, ((Number) w.get("departmentId")).longValue()))
                .map(w -> {
                    w.put(
                        "canManage",
                        permitted(
                            u,
                            "warehouse.catalog.manage",
                            ((Number) w.get("departmentId")).longValue()
                        )
                    );
                    return w;
                })
                .toList()
        );
        result.put(
            "structureLocations",
            jdbc
                .queryForList(
                    "SELECT l.id,l.code,l.name,l.warehouse_id AS warehouseId,w.department_id AS departmentId FROM inventory.locations l JOIN inventory.warehouses w ON w.id=l.warehouse_id WHERE l.is_active=1 AND w.is_active=1 ORDER BY l.code,l.name"
                )
                .stream()
                .filter(l ->
                    permitted(
                        u,
                        "warehouse.catalog.manage",
                        ((Number) l.get("departmentId")).longValue()
                    )
                )
                .toList()
        );
        result.put(
            "departments",
            manage(u)
                ? jdbc
                      .queryForList(
                          "SELECT id,name FROM org.departments WHERE is_active=1 ORDER BY name"
                      )
                      .stream()
                      .filter(d ->
                          permitted(
                              u,
                              "warehouse.catalog.manage",
                              ((Number) d.get("id")).longValue()
                          )
                      )
                      .toList()
                : List.of()
        );
        result.put("locations", locations(u));
        result.put(
            "units",
            jdbc.queryForList(
                "SELECT id,code,name,decimal_places AS decimalPlaces FROM inventory.units WHERE is_active=1 ORDER BY name"
            )
        );
        result.put(
            "categories",
            jdbc.queryForList(
                "SELECT c.id,c.code,c.name,c.purchasing_category_id AS purchasingCategoryId,p.name AS purchasingCategory FROM inventory.categories c LEFT JOIN purchasing.categories p ON p.id=c.purchasing_category_id WHERE c.is_active=1 ORDER BY c.name"
            )
        );
        result.put(
            "definitions",
            jdbc.queryForList(
                "SELECT a.id,a.code,a.name+CASE WHEN un.code IS NULL THEN N'' ELSE N' ('+un.code+N')' END AS name,a.value_type AS valueType FROM inventory.attribute_definitions a LEFT JOIN inventory.units un ON un.id=a.unit_id WHERE a.is_active=1 ORDER BY a.name"
            )
        );
        result.put(
            "categoryAttributes",
            jdbc.queryForList(
                "SELECT category_id AS categoryId,attribute_id AS attributeId,is_required AS required FROM inventory.category_attributes"
            )
        );
        result.put(
            "options",
            jdbc.queryForList(
                "SELECT id,attribute_id AS attributeId,code,label FROM inventory.attribute_options ORDER BY label"
            )
        );
        result.put(
            "purchasingCategories",
            manage(u)
                ? jdbc.queryForList(
                      "SELECT id,name FROM purchasing.categories WHERE is_active=1 ORDER BY name"
                  )
                : List.of()
        );
        return result;
    }

    /**
     * Dodaję jednostkę miary z kodem, nazwą i dozwoloną precyzją po sprawdzeniu prawa zarządzania katalogiem.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Unit ({@code Unit})
     * Nie zwracam wartości.
     */
    @PostMapping("/units")
    @Transactional
    public void unit(Authentication auth, @Valid @RequestBody Unit input) {
        require(manage(access.user(auth)));
        jdbc.update(
            "INSERT inventory.units(code,name,decimal_places) VALUES(?,?,?)",
            input.code(),
            input.name().strip(),
            input.decimalPlaces()
        );
    }

    /**
     * Dodaję definicję atrybutu produktu z kodem, nazwą i typem wartości po sprawdzeniu prawa zarządzania katalogiem.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Definition ({@code Definition})
     * Nie zwracam wartości.
     */
    @PostMapping("/definitions")
    @Transactional
    public void definition(Authentication auth, @Valid @RequestBody Definition input) {
        require(manage(access.user(auth)));
        jdbc.update(
            "INSERT inventory.attribute_definitions(code,name,value_type) VALUES(?,?,?)",
            input.code(),
            input.name().strip(),
            input.valueType()
        );
    }

    /**
     * Tworzę kategorię magazynową powiązaną z aktywną kategorią zakupów i przypisuję wybrane aktywne definicje atrybutów.
     * Zapytania obejmują tabele: purchasing.categories, inventory.attribute_definitions.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Category ({@code Category})
     * Nie zwracam wartości.
     */
    @PostMapping("/categories")
    @Transactional
    public void category(Authentication auth, @Valid @RequestBody Category input) {
        require(manage(access.user(auth)));
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM purchasing.categories WHERE id=? AND is_active=1",
                Integer.class,
                input.purchasingCategoryId()
            ) != 1
        ) {
            throw bad("Wybierz aktywną kategorię zakupów.");
        }
        long id = jdbc.queryForObject(
            "INSERT inventory.categories(code,name,purchasing_category_id) OUTPUT INSERTED.id VALUES(?,?,?)",
            Long.class,
            input.code(),
            input.name().strip(),
            input.purchasingCategoryId()
        );
        for (long a : new TreeSet<>(input.attributeIds())) {
            jdbc.update(
                "INSERT inventory.category_attributes(category_id,attribute_id) SELECT ?,id FROM inventory.attribute_definitions WHERE id=? AND is_active=1",
                id,
                a
            );
        }
    }

    /**
     * Zmieniam powiązanie kategorii magazynowej z zakupową, porównując oczekiwane wcześniejsze powiązanie i zapisując audyt.
     * Zapytania obejmują tabele: inventory.categories, purchasing.categories.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code long})
     * @param input dane wejściowe żądania ({@code Mapping})
     * Nie zwracam wartości.
     */
    @PostMapping("/categories/{id}/purchasing-category")
    @Transactional
    public void mapping(
        Authentication auth,
        @PathVariable long id,
        @Valid @RequestBody Mapping input
    ) {
        var u = access.user(auth);
        require(manage(u));
        var rows = jdbc.queryForList(
            "SELECT purchasing_category_id FROM inventory.categories WITH(UPDLOCK,HOLDLOCK) WHERE id=? AND is_active=1",
            id
        );
        if (rows.isEmpty()) {
            throw bad("Wybierz aktywną kategorię.");
        }
        if (
            !Objects.equals(
                rows.getFirst().get("purchasing_category_id"),
                input.expectedPurchasingCategoryId()
            )
        ) {
            throw conflict("Powiązanie kategorii zmieniło się. Odśwież konfigurację.");
        }
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM purchasing.categories WHERE id=? AND is_active=1",
                Integer.class,
                input.purchasingCategoryId()
            ) != 1
        ) {
            throw bad("Wybierz aktywną kategorię zakupów.");
        }
        jdbc.update(
            "UPDATE inventory.categories SET purchasing_category_id=? WHERE id=?",
            input.purchasingCategoryId(),
            id
        );
        audit(u.id(), "inventory.category.mapping", id);
    }

    /**
     * Odczytuję stan lokalizacji przed zmianą jej oznaczeń.
     * @param table nazwa tabeli SQL ({@code String})
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code long})
     * @return tekst ustalony przez metodę dla katalogu i stanów magazynu
     */
    private String placeSnapshot(String table, long id) {
        return jdbc.queryForObject(
            "SELECT(SELECT * FROM " + table + " WHERE id=? FOR JSON PATH,WITHOUT_ARRAY_WRAPPER)",
            String.class,
            id
        );
    }

    /**
     * Zapisuję zmianę hali lub sektora wraz ze stanem przed operacją.
     * @param actor autor operacji ({@code long})
     * @param action rodzaj akcji do wykonania ({@code String})
     * @param entity typ zasobu objętego zmianą ({@code String})
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code long})
     * @param before stan przed zmianą ({@code String})
     * @param table nazwa tabeli SQL ({@code String})
     * Nie zwracam wartości.
     */
    private void placeAudit(
        long actor,
        String action,
        String entity,
        long id,
        String before,
        String table
    ) {
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) SELECT ?,?,?,?,(SELECT JSON_QUERY(CAST(? AS nvarchar(max))) AS [before],JSON_QUERY(CAST(? AS nvarchar(max))) AS [after] FOR JSON PATH,WITHOUT_ARRAY_WRAPPER)",
            actor,
            action,
            entity,
            Long.toString(id),
            before,
            placeSnapshot(table, id)
        );
    }

    /**
     * Tworzę sektor w aktywnej hali po sprawdzeniu prawa zarządzania katalogiem i dostępu do działu hali.
     * Zapytania obejmują tabele: inventory.warehouses, org.departments.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Storage ({@code Storage})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @PostMapping("/locations")
    @Transactional
    public Object storage(Authentication auth, @Valid @RequestBody Storage input) {
        var u = access.user(auth);
        require(manage(u));
        var wh = jdbc.queryForList(
            "SELECT w.department_id FROM inventory.warehouses w WITH(UPDLOCK,HOLDLOCK) JOIN org.departments d ON d.id=w.department_id WHERE w.id=? AND w.is_active=1 AND d.is_active=1",
            Long.class,
            input.warehouseId()
        );
        require(!wh.isEmpty() && permitted(u, "warehouse.catalog.manage", wh.getFirst()));
        long id = jdbc.queryForObject(
            "INSERT inventory.locations(warehouse_id,code,name) OUTPUT INSERTED.id VALUES(?,?,?)",
            Long.class,
            input.warehouseId(),
            input.code(),
            input.name().strip()
        );
        placeAudit(u.id(), "inventory.sector.create", "location", id, null, "inventory.locations");
        return Map.of("id", id);
    }

    /**
     * Tworzę halę odpowiedzialnego działu wraz z sektorami o różnych kodach, po sprawdzeniu aktywności działu i uprawnień.
     * Zapytania obejmują tabele: org.departments.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Warehouse ({@code Warehouse})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @PostMapping("/warehouses")
    @Transactional
    public Object warehouse(Authentication auth, @Valid @RequestBody Warehouse input) {
        var u = access.user(auth);
        require(manage(u) && permitted(u, "warehouse.catalog.manage", input.departmentId()));
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM org.departments WHERE id=? AND is_active=1",
                Integer.class,
                input.departmentId()
            ) != 1
        ) {
            throw bad("Wybierz aktywny dział odpowiedzialny za halę.");
        }
        var seen = new HashSet<String>();
        for (var sector : input.sectors() == null ? List.<Sector>of() : input.sectors()) {
            if (!seen.add(sector.code())) {
                throw bad("Oznaczenia sektorów w jednej hali muszą być różne.");
            }
        }
        long id = jdbc.queryForObject(
            "INSERT inventory.warehouses(department_id,code,name) OUTPUT INSERTED.id VALUES(?,?,?)",
            Long.class,
            input.departmentId(),
            input.code(),
            input.name().strip()
        );
        var locations = new ArrayList<Long>();
        for (var sector : input.sectors() == null ? List.<Sector>of() : input.sectors()) {
            long location = jdbc.queryForObject(
                "INSERT inventory.locations(warehouse_id,code,name) OUTPUT INSERTED.id VALUES(?,?,?)",
                Long.class,
                id,
                sector.code(),
                sector.name().strip()
            );
            locations.add(location);
            placeAudit(
                u.id(),
                "inventory.sector.create",
                "location",
                location,
                null,
                "inventory.locations"
            );
        }
        placeAudit(
            u.id(),
            "inventory.warehouse.create",
            "warehouse",
            id,
            null,
            "inventory.warehouses"
        );
        return Map.of("id", id, "locationIds", locations);
    }

    /**
     * Zmieniam oznaczenie hali magazynowej z kontrolą wersji i unikalności.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code long})
     * @param input dane operacji opisane przez typ PlaceEdit ({@code PlaceEdit})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @PostMapping("/warehouses/{id}")
    @Transactional
    public Object renameWarehouse(
        Authentication auth,
        @PathVariable long id,
        @Valid @RequestBody PlaceEdit input
    ) {
        return renamePlace(auth, id, input, true);
    }

    /**
     * Zmieniam oznaczenie sektora magazynowego z kontrolą wersji i unikalności.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code long})
     * @param input dane operacji opisane przez typ PlaceEdit ({@code PlaceEdit})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @PostMapping("/locations/{id}")
    @Transactional
    public Object renameLocation(
        Authentication auth,
        @PathVariable long id,
        @Valid @RequestBody PlaceEdit input
    ) {
        return renamePlace(auth, id, input, false);
    }

    /**
     * Zapisuję nowe oznaczenie miejsca magazynowego.
     * Zapytania obejmują tabele: inventory.warehouses, org.departments, inventory.locations.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code long})
     * @param input dane operacji opisane przez typ PlaceEdit ({@code PlaceEdit})
     * @param warehouse true wybiera halę, false sektor magazynowy ({@code boolean})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    private Object renamePlace(Authentication auth, long id, PlaceEdit input, boolean warehouse) {
        var u = access.user(auth);
        require(manage(u));
        String table = warehouse ? "inventory.warehouses" : "inventory.locations";
        var rows = jdbc.queryForList(
            warehouse
                ? "SELECT w.code,w.name,w.department_id FROM inventory.warehouses w WITH(UPDLOCK,HOLDLOCK) JOIN org.departments d ON d.id=w.department_id WHERE w.id=? AND w.is_active=1 AND d.is_active=1"
                : "SELECT l.code,l.name,w.department_id FROM inventory.locations l WITH(UPDLOCK,HOLDLOCK) JOIN inventory.warehouses w ON w.id=l.warehouse_id JOIN org.departments d ON d.id=w.department_id WHERE l.id=? AND l.is_active=1 AND w.is_active=1 AND d.is_active=1",
            id
        );
        if (rows.isEmpty()) {
            throw bad("Nie znaleziono aktywnej hali lub sektora.");
        }
        var row = rows.getFirst();
        require(
            permitted(
                u,
                "warehouse.catalog.manage",
                ((Number) row.get("department_id")).longValue()
            )
        );
        if (
            !row.get("code").equals(input.expectedCode()) ||
            !row.get("name").equals(input.expectedName())
        ) {
            throw conflict("Oznaczenie zostało już zmienione. Odśwież strukturę magazynu.");
        }
        if (warehouse && input.code().length() > 40) {
            throw bad("Oznaczenie hali może mieć najwyżej 40 znaków.");
        }
        String before = placeSnapshot(table, id);
        jdbc.update(
            "UPDATE " + table + " SET code=?,name=? WHERE id=?",
            input.code(),
            input.name().strip(),
            id
        );
        placeAudit(
            u.id(),
            warehouse ? "inventory.warehouse.rename" : "inventory.sector.rename",
            warehouse ? "warehouse" : "location",
            id,
            before,
            table
        );
        return Map.of("id", id);
    }

    /**
     * Odczytuję wzorzec wyposażenia zestawu dla produktu i wybranego źródła przyjęcia.
     * Zapytania obejmują tabele: purchasing.order_lines, purchasing.orders.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param productId identyfikator produktu ({@code long})
     * @param locationId identyfikator sektora magazynu ({@code long})
     * @param orderLineId identyfikator order Line ({@code Long})
     * @param autoAllocate flaga automatycznego rozliczenia oczekujących zamówień ({@code boolean})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @GetMapping("/kit-template")
    public Object kitTemplate(
        Authentication auth,
        @RequestParam long productId,
        @RequestParam long locationId,
        @RequestParam(required = false) Long orderLineId,
        @RequestParam(defaultValue = "false") boolean autoAllocate
    ) {
        var u = access.user(auth);
        var loc = location(u, locationId, "warehouse.stock.receive");
        String snapshot = null;
        if (orderLineId != null) {
            var rows = jdbc.queryForList(
                "SELECT l.product_snapshot FROM purchasing.order_lines l JOIN purchasing.orders o ON o.id=l.order_id WHERE l.id=? AND l.product_id=? AND o.destination_warehouse_id=? AND o.status IN('APPROVED','ORDERED')",
                String.class,
                orderLineId,
                productId,
                loc.get("warehouse_id")
            );
            if (rows.isEmpty()) {
                throw bad("Nie znaleziono zatwierdzonej dostawy dla tej lokalizacji.");
            }
            snapshot = rows.getFirst();
        } else if (autoAllocate) {
            var rows = jdbc.queryForList(
                "SELECT TOP(1) l.product_snapshot FROM purchasing.order_lines l JOIN purchasing.orders o ON o.id=l.order_id WHERE l.product_id=? AND o.destination_warehouse_id=? AND o.status IN('APPROVED','ORDERED') AND l.received_quantity<l.quantity ORDER BY o.created_at,o.id,l.line_number",
                String.class,
                productId,
                loc.get("warehouse_id")
            );
            if (!rows.isEmpty()) {
                snapshot = rows.getFirst();
            }
        }
        if (snapshot == null) {
            snapshot = snapshot(productId);
        }
        return DeviceInspections.template(jdbc, snapshot);
    }

    /**
     * Wyszukuję wskazany wpis katalogu i stanów magazynu.
     * Zapytania obejmują tabele: inventory.products, inventory.units.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param q tekst wyszukiwania ({@code String})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @GetMapping("/lookup")
    public Object lookup(Authentication auth, @RequestParam(defaultValue = "") String q) {
        var u = access.user(auth);
        catalog(u);
        if (q.length() > 100) {
            throw bad("Wyszukiwanie może mieć najwyżej 100 znaków.");
        }
        String term =
            "%" +
            q.replace("~", "~~").replace("%", "~%").replace("_", "~_").replace("[", "~[") +
            "%";
        return jdbc.queryForList(
            "SELECT TOP(50) p.id,p.sku,p.name,p.base_unit_id AS baseUnitId,p.tracking_mode AS tracking,u.name AS unit FROM inventory.products p JOIN inventory.units u ON u.id=p.base_unit_id WHERE p.is_active=1 AND(p.name LIKE ? ESCAPE '~' OR p.sku LIKE ? ESCAPE '~' OR p.family_name LIKE ? ESCAPE '~') ORDER BY p.name,p.id",
            term,
            term,
            term
        );
    }

    /**
     * Odczytuję lub zapisuję kartę produktu i jej atrybuty.
     * Zapytania obejmują tabele: inventory.products, inventory.units.
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code long})
     * @param lock true włącza blokadę rekordu podczas odczytu w transakcji ({@code boolean})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    private Map<String, Object> product(long id, boolean lock) {
        var list = jdbc.queryForList(
            "SELECT p.*,u.code AS unitCode,u.name AS unit,u.decimal_places FROM inventory.products p " +
                (lock ? "WITH(UPDLOCK,HOLDLOCK) " : "") +
                "JOIN inventory.units u ON u.id=p.base_unit_id WHERE p.id=?",
            id
        );
        if (list.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Nie znaleziono produktu.");
        }
        return list.getFirst();
    }

    /**
     * Odczytuję wersje rekordów potrzebne do bezpiecznego zapisu.
     * @param rows wiersze odczytane z bazy ({@code List<Map<String, Object>>})
     * @return kolekcja wyników dotyczących katalogu i stanów magazynu
     */
    private List<Map<String, Object>> versions(List<Map<String, Object>> rows) {
        for (var row : rows) {
            row.put("version", HexFormat.of().formatHex((byte[]) row.remove("versionBytes")));
        }
        return rows;
    }

    /**
     * Sprawdzam lub przekształcam wersję rekordu używaną do kontroli równoczesnych zmian.
     * @param row wiersz lub jego indeks ({@code Map<String, Object>})
     * @return tekst ustalony przez metodę dla katalogu i stanów magazynu
     */
    private String version(Map<String, Object> row) {
        return HexFormat.of().formatHex((byte[]) row.get("version"));
    }

    /**
     * Utrwalam lub odczytuję stan odniesienia potrzebny do porównania zmian.
     * Zapytania obejmują tabele: inventory.product_attributes, inventory.attribute_definitions, inventory.attribute_options, inventory.products oraz powiązane dane.
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code long})
     * @return tekst ustalony przez metodę dla katalogu i stanów magazynu
     */
    public String snapshot(long id) {
        return jdbc.queryForObject(
            "SELECT(SELECT p.sku,p.name,p.family_name AS family,p.brand,p.tracking_mode AS tracking,u.code AS unit,JSON_QUERY((SELECT a.code,a.name,COALESCE(pa.text_value,CONVERT(nvarchar(50),pa.number_value),CASE WHEN pa.boolean_value=1 THEN N'Tak' WHEN pa.boolean_value=0 THEN N'Nie' END,o.label) AS value FROM inventory.product_attributes pa JOIN inventory.attribute_definitions a ON a.id=pa.attribute_id LEFT JOIN inventory.attribute_options o ON o.id=pa.option_id WHERE pa.product_id=p.id ORDER BY a.name FOR JSON PATH)) AS attributes FROM inventory.products p JOIN inventory.units u ON u.id=p.base_unit_id WHERE p.id=? FOR JSON PATH,WITHOUT_ARRAY_WRAPPER)",
            String.class,
            id
        );
    }

    public record StockPolicy(
        @NotNull @DecimalMin("0") @Digits(integer = 12, fraction = 6) BigDecimal minimum,
        @NotNull @DecimalMin("0") @Digits(integer = 12, fraction = 6) BigDecimal target,
        @Pattern(regexp = "[0-9a-fA-F]{16}") String expectedVersion
    ) {}

    public record Replenishment(
        @NotNull UUID requestId,
        @Positive long productId,
        @Positive long locationId,
        @Positive long unitId,
        @NotNull @DecimalMin("0.000001") @Digits(integer = 12, fraction = 6) BigDecimal quantity,
        @NotNull @DecimalMin("0.0001") @Digits(integer = 12, fraction = 4) BigDecimal unitPrice
    ) {}

    /**
     * Odczytuję produkty wymagające uwagi z powodu niskiego stanu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param locationId identyfikator sektora magazynu ({@code long})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @GetMapping("/stock-alerts")
    public Object alerts(Authentication auth, @RequestParam long locationId) {
        var u = access.user(auth);
        var l = location(u, locationId, "warehouse.read");
        return planning
            .metrics(((Number) l.get("warehouse_id")).longValue())
            .stream()
            .filter(m -> Boolean.TRUE.equals(m.get("lowStock")))
            .toList();
    }

    /**
     * Odczytuję lub zapisuję reguły katalogu i stanów magazynu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code long})
     * @param locationId identyfikator sektora magazynu ({@code long})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @GetMapping("/products/{id}/stock-policy")
    public Object policy(
        Authentication auth,
        @PathVariable long id,
        @RequestParam long locationId
    ) {
        var u = access.user(auth);
        var l = location(u, locationId, "warehouse.read");
        product(id, false);
        return planning.metric(((Number) l.get("warehouse_id")).longValue(), id);
    }

    /**
     * Odczytuję lub zapisuję reguły katalogu i stanów magazynu.
     * Zapytania obejmują tabele: inventory.stock_policies.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code long})
     * @param locationId identyfikator sektora magazynu ({@code long})
     * @param input dane operacji opisane przez typ StockPolicy ({@code StockPolicy})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @PostMapping("/products/{id}/stock-policy")
    @Transactional
    public Object policy(
        Authentication auth,
        @PathVariable long id,
        @RequestParam long locationId,
        @Valid @RequestBody StockPolicy input
    ) {
        var u = access.user(auth);
        var l = location(u, locationId, "warehouse.catalog.manage");
        require(permitted(u, "warehouse.read", ((Number) l.get("department_id")).longValue()));
        var p = product(id, true);
        int dp = ((Number) p.get("decimal_places")).intValue();
        if (
            input.minimum().stripTrailingZeros().scale() > dp ||
            input.target().stripTrailingZeros().scale() > dp ||
            input.target().compareTo(input.minimum()) < 0 ||
            (input.minimum().signum() > 0 && input.target().compareTo(input.minimum()) <= 0)
        ) {
            throw bad(
                "Stan docelowy musi być większy od minimum. Ilości muszą odpowiadać jednostce produktu."
            );
        }
        long w = ((Number) l.get("warehouse_id")).longValue();
        var old = jdbc.queryForList(
            "SELECT version FROM inventory.stock_policies WITH(UPDLOCK,HOLDLOCK) WHERE product_id=? AND warehouse_id=?",
            id,
            w
        );
        if (old.isEmpty()) {
            if (input.expectedVersion() != null) {
                throw conflict("Próg został zmieniony. Odśwież dane.");
            }
            jdbc.update(
                "INSERT inventory.stock_policies(product_id,warehouse_id,minimum_quantity,target_quantity,updated_by) VALUES(?,?,?,?,?)",
                id,
                w,
                input.minimum(),
                input.target(),
                u.id()
            );
        } else {
            if (
                input.expectedVersion() == null ||
                !version(old.getFirst()).equalsIgnoreCase(input.expectedVersion())
            ) {
                throw conflict("Próg został zmieniony. Odśwież dane.");
            }
            jdbc.update(
                "UPDATE inventory.stock_policies SET minimum_quantity=?,target_quantity=?,updated_by=?,updated_at=SYSUTCDATETIME() WHERE product_id=? AND warehouse_id=?",
                input.minimum(),
                input.target(),
                u.id(),
                id,
                w
            );
        }
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) VALUES(?,'inventory.threshold.save','product',?,?)",
            u.id(),
            Long.toString(id),
            "{\"warehouseId\":" +
                w +
                ",\"minimum\":" +
                input.minimum() +
                ",\"target\":" +
                input.target() +
                "}"
        );
        return planning.metric(w, id);
    }

    /**
     * Wyliczam propozycję uzupełnienia zapasu przed utworzeniem zamówienia.
     * Zapytania obejmują tabele: inventory.categories, inventory.units, inventory.product_units, purchasing.order_rules.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param productId identyfikator produktu ({@code long})
     * @param locationId identyfikator sektora magazynu ({@code long})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @GetMapping("/replenishment")
    public Object replenishPreview(
        Authentication auth,
        @RequestParam long productId,
        @RequestParam long locationId
    ) {
        var u = access.user(auth);
        var l = location(u, locationId, "warehouse.read");
        long dept = ((Number) l.get("department_id")).longValue();
        require(permitted(u, "orders.create", dept));
        var p = product(productId, false);
        var c = jdbc.queryForList(
            "SELECT purchasing_category_id FROM inventory.categories WHERE id=? AND is_active=1",
            p.get("category_id")
        );
        var result = new LinkedHashMap<String, Object>(
            planning.metric(((Number) l.get("warehouse_id")).longValue(), productId)
        );
        result.put(
            "units",
            jdbc.queryForList(
                "SELECT un.id,un.name,un.decimal_places AS decimalPlaces,CASE WHEN un.id=? THEN 1 ELSE pu.base_quantity END AS factor FROM inventory.units un LEFT JOIN inventory.product_units pu ON pu.unit_id=un.id AND pu.product_id=? WHERE un.is_active=1 AND(un.id=? OR pu.product_id IS NOT NULL) ORDER BY un.name",
                p.get("base_unit_id"),
                productId,
                p.get("base_unit_id")
            )
        );
        boolean hasRule =
            !c.isEmpty() &&
            c.getFirst().get("purchasing_category_id") != null &&
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM purchasing.order_rules WHERE department_id=? AND category_id=? AND is_active=1",
                Integer.class,
                dept,
                c.getFirst().get("purchasing_category_id")
            ) > 0;
        result.put("hasRule", hasRule);
        return result;
    }

    /**
     * Tworzę zamówienie uzupełniające wybrane braki magazynowe.
     * Zapytania obejmują tabele: inventory.replenishment_requests, inventory.stock_policies, inventory.product_units, inventory.categories.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Replenishment ({@code Replenishment})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @PostMapping("/replenishment")
    @Transactional
    public Object replenish(Authentication auth, @Valid @RequestBody Replenishment input) {
        var u = access.user(auth);
        var l = location(u, input.locationId(), "warehouse.read");
        long dept = ((Number) l.get("department_id")).longValue(),
            warehouse = ((Number) l.get("warehouse_id")).longValue();
        require(permitted(u, "orders.create", dept));
        String hash = hash(
            input.productId() +
                "|" +
                input.locationId() +
                "|" +
                input.unitId() +
                "|" +
                input.quantity() +
                "|" +
                input.unitPrice()
        );
        var retry = jdbc.queryForList(
            "SELECT * FROM inventory.replenishment_requests WITH(UPDLOCK,HOLDLOCK) WHERE request_id=?",
            input.requestId().toString()
        );
        if (!retry.isEmpty()) {
            var r = retry.getFirst();
            if (
                !Objects.equals(r.get("created_by"), u.id()) || !r.get("request_hash").equals(hash)
            ) {
                throw conflict("Identyfikator zamówienia został użyty dla innych danych.");
            }
            return Map.of("id", r.get("order_id"));
        }
        if (
            jdbc
                .queryForList(
                    "SELECT product_id FROM inventory.stock_policies WITH(UPDLOCK,HOLDLOCK) WHERE product_id=? AND warehouse_id=?",
                    Long.class,
                    input.productId(),
                    warehouse
                )
                .isEmpty()
        ) {
            throw bad("Najpierw ustaw minimum i stan docelowy produktu.");
        }
        var metric = planning.metric(warehouse, input.productId());
        if (!Boolean.TRUE.equals(metric.get("lowStock"))) {
            throw conflict("Stan nie wymaga już uzupełnienia. Odśwież magazyn.");
        }
        var p = product(input.productId(), true);
        BigDecimal factor = Objects.equals(p.get("base_unit_id"), input.unitId())
            ? BigDecimal.ONE
            : jdbc
                  .queryForList(
                      "SELECT base_quantity FROM inventory.product_units WHERE product_id=? AND unit_id=?",
                      BigDecimal.class,
                      input.productId(),
                      input.unitId()
                  )
                  .stream()
                  .findFirst()
                  .orElseThrow(() -> bad("Nieprawidłowe opakowanie."));
        BigDecimal shortage = (BigDecimal) metric.get("suggested");
        if (shortage.signum() <= 0 || input.quantity().multiply(factor).compareTo(shortage) > 0) {
            throw conflict(
                "Otwarte zamówienia lub stan zmieniły się. Zamawiana ilość przekracza bieżący brak do stanu docelowego."
            );
        }
        var category = jdbc.queryForObject(
            "SELECT purchasing_category_id FROM inventory.categories WHERE id=?",
            Long.class,
            p.get("category_id")
        );
        if (category == null) {
            throw bad("Kategoria produktu nie ma powiązania z zakupami.");
        }
        var order = orders.create(
            auth,
            new pl.uiwms.purchasing.OrdersController.Request(
                dept,
                category,
                List.of(
                    new pl.uiwms.purchasing.OrdersController.Line(
                        (String) p.get("name"),
                        input.unitId(),
                        input.quantity(),
                        input.unitPrice(),
                        input.productId()
                    )
                ),
                warehouse
            )
        );
        jdbc.update(
            "INSERT inventory.replenishment_requests(request_id,request_hash,created_by,order_id) VALUES(?,?,?,?)",
            input.requestId().toString(),
            hash,
            u.id(),
            order.get("id")
        );
        return order;
    }

    /**
     * Normalizuję identyfikator filtra dla katalogu i stanów magazynu.
     * @param filters kryteria filtrowania wyników ({@code Map<String, String>})
     * @param key klucz lub identyfikator wskazanego elementu ({@code String})
     * @return liczba lub identyfikator ustalony przez metodę
     */
    private Long filterId(Map<String, String> filters, String key) {
        String value = filters.getOrDefault(key, "");
        if (value.isEmpty()) {
            return null;
        }
        try {
            long id = Long.parseLong(value);
            if (id > 0) {
                return id;
            }
        } catch (NumberFormatException ignored) {}
        throw bad("Nieprawidłowa wartość filtra.");
    }

    /**
     * Przygotowuję filtry katalogu i stanów magazynu.
     * Zapytania obejmują tabele: inventory.product_units, inventory.attribute_options, inventory.attribute_definitions, inventory.product_attributes.
     * @param filters kryteria filtrowania wyników ({@code Map<String, String>})
     * @param args argumenty wywołania ({@code List<Object>})
     * @param assets true filtruje egzemplarze według migawki wyposażenia, false produkty według atrybutów katalogu ({@code boolean})
     * @return tekst ustalony przez metodę dla katalogu i stanów magazynu
     */
    private String filters(Map<String, String> filters, List<Object> args, boolean assets) {
        String q = filters.getOrDefault("q", "").strip(),
            kind = filters.getOrDefault("kind", "");
        if (q.length() > 200 || !Set.of("", "MATERIAL", "TOOL").contains(kind)) {
            throw bad("Nieprawidłowe filtry magazynu.");
        }
        var where = new StringBuilder();
        String returnable = filters.getOrDefault("returnable", "");
        if (!Set.of("", "true", "false").contains(returnable)) {
            throw bad("Nieprawidłowy sposób użytkowania.");
        }
        if (!returnable.isEmpty()) {
            where.append(" AND p.is_returnable=?");
            args.add(Boolean.parseBoolean(returnable));
        }
        if (!kind.isEmpty()) {
            where.append(" AND p.tracking_mode=?");
            args.add(kind.equals("TOOL") ? "SERIAL" : "BULK");
        }
        Long category = filterId(filters, "categoryId"),
            unit = filterId(filters, "unitId"),
            power = filterId(filters, "powerSourceId");
        if (category != null) {
            where.append(" AND p.category_id=?");
            args.add(category);
        }
        if (unit != null) {
            where.append(
                " AND(p.base_unit_id=? OR EXISTS(SELECT 1 FROM inventory.product_units pu WHERE pu.product_id=p.id AND pu.unit_id=?))"
            );
            args.add(unit);
            args.add(unit);
        }
        if (power != null) {
            // An individual tool is filtered by its received kit, even if its catalogue was edited later.
            if (assets) {
                where.append(
                    " AND((a.kit_snapshot IS NOT NULL AND EXISTS(SELECT 1 FROM OPENJSON(a.kit_snapshot,'$.attributes') WITH(code nvarchar(80) '$.code',name nvarchar(120) '$.name',value nvarchar(1000) '$.value') kit JOIN inventory.attribute_options ao ON ao.label=kit.value JOIN inventory.attribute_definitions ad ON ad.id=ao.attribute_id WHERE(kit.code='POWER_SOURCE' OR(kit.code IS NULL AND kit.name=ad.name)) AND ad.code='POWER_SOURCE' AND ao.id=?)) OR(a.kit_snapshot IS NULL AND EXISTS(SELECT 1 FROM inventory.product_attributes pa JOIN inventory.attribute_definitions ad ON ad.id=pa.attribute_id WHERE pa.product_id=p.id AND ad.code='POWER_SOURCE' AND pa.option_id=?)))"
                );
                args.add(power);
                args.add(power);
            } else {
                where.append(
                    " AND EXISTS(SELECT 1 FROM inventory.product_attributes pa JOIN inventory.attribute_definitions ad ON ad.id=pa.attribute_id WHERE pa.product_id=p.id AND ad.code='POWER_SOURCE' AND pa.option_id=?)"
                );
                args.add(power);
            }
        }
        for (String token : q.isEmpty() ? new String[0] : q.split("\\s+")) {
            String pattern =
                "%" +
                token.replace("~", "~~").replace("%", "~%").replace("_", "~_").replace("[", "~[") +
                "%";
            where.append(
                " AND(p.sku LIKE ? ESCAPE '~' OR p.name LIKE ? ESCAPE '~' OR p.family_name LIKE ? ESCAPE '~' OR p.brand LIKE ? ESCAPE '~' OR EXISTS(SELECT 1 FROM inventory.product_attributes pa LEFT JOIN inventory.attribute_options ao ON ao.id=pa.option_id WHERE pa.product_id=p.id AND(COALESCE(pa.text_value,CONVERT(nvarchar(50),pa.number_value),ao.label) LIKE ? ESCAPE '~'))"
            );
            for (int i = 0; i < 5; i++) {
                args.add(pattern);
            }
            if (assets) {
                where.append(
                    " OR a.asset_tag LIKE ? ESCAPE '~' OR a.serial_number LIKE ? ESCAPE '~' OR(e.first_name+N' '+e.last_name) LIKE ? ESCAPE '~'"
                );
                for (int i = 0; i < 3; i++) {
                    args.add(pattern);
                }
            }
            where.append(")");
        }
        return where.toString();
    }

    /**
     * Odczytuję produkty pasujące do filtrów katalogu.
     * Zapytania obejmują tabele: inventory.products, inventory.categories, inventory.units.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param filter filtr żądań HTTP ({@code Map<String, String>})
     * @param page numer strony wyników ({@code int})
     * @return kolekcja wyników dotyczących katalogu i stanów magazynu
     */
    @GetMapping("/products")
    public Map<String, Object> products(
        Authentication auth,
        @RequestParam Map<String, String> filter,
        @RequestParam(defaultValue = "0") int page
    ) {
        var u = access.user(auth);
        catalog(u);
        if (page < 0 || page > 1000000) {
            throw bad("Nieprawidłowy numer strony.");
        }
        var args = new ArrayList<Object>();
        String where = " WHERE 1=1" + filters(filter, args, false);
        long total = jdbc.queryForObject(
            "SELECT COUNT_BIG(*) FROM inventory.products p" + where,
            Long.class,
            args.toArray()
        );
        args.add(page * 20);
        return Map.of(
            "total",
            total,
            "items",
            jdbc.queryForList(
                "SELECT p.id,p.sku,p.name,p.family_name AS family,p.brand,p.base_unit_id AS baseUnitId,p.category_id AS categoryId,p.tracking_mode AS tracking,p.is_returnable AS returnable,p.is_active AS active,c.name AS category,u.name AS unit,u.code AS unitCode FROM inventory.products p JOIN inventory.categories c ON c.id=p.category_id JOIN inventory.units u ON u.id=p.base_unit_id" +
                    where +
                    " ORDER BY p.family_name,p.name,p.id OFFSET ? ROWS FETCH NEXT 20 ROWS ONLY",
                args.toArray()
            )
        );
    }

    /**
     * Odczytuję szczegóły katalogu i stanów magazynu.
     * Zapytania obejmują tabele: inventory.product_attributes, inventory.product_units, inventory.units.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code long})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @GetMapping("/products/{id}")
    public Map<String, Object> detail(Authentication auth, @PathVariable long id) {
        var u = access.user(auth);
        catalog(u);
        var p = product(id, false);
        var result = new LinkedHashMap<String, Object>();
        result.put("id", id);
        result.put("sku", p.get("sku"));
        result.put("name", p.get("name"));
        result.put("family", p.get("family_name"));
        result.put("brand", p.get("brand"));
        result.put("categoryId", p.get("category_id"));
        result.put("baseUnitId", p.get("base_unit_id"));
        result.put("kind", p.get("tracking_mode").equals("SERIAL") ? "TOOL" : "MATERIAL");
        result.put("description", p.get("description"));
        result.put("active", p.get("is_active"));
        result.put("returnable", p.get("is_returnable"));
        result.put("version", version(p));
        result.put(
            "attributes",
            jdbc.queryForList(
                "SELECT attribute_id AS attributeId,text_value AS textValue,number_value AS numberValue,boolean_value AS booleanValue,option_id AS optionId FROM inventory.product_attributes WHERE product_id=?",
                id
            )
        );
        result.put(
            "conversions",
            jdbc.queryForList(
                "SELECT pu.unit_id AS unitId,pu.base_quantity AS baseQuantity,u.name AS unit FROM inventory.product_units pu JOIN inventory.units u ON u.id=pu.unit_id WHERE pu.product_id=?",
                id
            )
        );
        return result;
    }

    /**
     * Tworzę nowy wpis katalogu i stanów magazynu.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Product ({@code Product})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @PostMapping("/products")
    @Transactional
    public Map<String, Object> create(Authentication auth, @Valid @RequestBody Product input) {
        return save(auth, null, input);
    }

    /**
     * Aktualizuję dane katalogu i stanów magazynu.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code long})
     * @param input dane operacji opisane przez typ Product ({@code Product})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @PostMapping("/products/{id}")
    @Transactional
    public Map<String, Object> edit(
        Authentication auth,
        @PathVariable long id,
        @Valid @RequestBody Product input
    ) {
        return save(auth, id, input);
    }

    /**
     * Zapisuję zmiany katalogu i stanów magazynu.
     * Zapytania obejmują tabele: inventory.categories, inventory.units, purchasing.order_lines, inventory.stock_movements oraz powiązane dane.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code Long})
     * @param input dane operacji opisane przez typ Product ({@code Product})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    private Map<String, Object> save(Authentication auth, Long id, Product input) {
        var u = access.user(auth);
        require(manage(u));
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM inventory.categories WHERE id=? AND is_active=1",
                Integer.class,
                input.categoryId()
            ) != 1 ||
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM inventory.units WHERE id=? AND is_active=1",
                Integer.class,
                input.baseUnitId()
            ) != 1
        ) {
            throw bad("Wybierz aktywną kategorię i jednostkę.");
        }
        boolean tool = input.kind().equals("TOOL");
        if (
            tool &&
            !"PCS".equals(
                jdbc.queryForObject(
                    "SELECT code FROM inventory.units WHERE id=?",
                    String.class,
                    input.baseUnitId()
                )
            )
        ) {
            throw bad("Narzędzia ewidencjonowane pojedynczo muszą mieć jednostkę Sztuka.");
        }
        if (id != null) {
            var old = product(id, true);
            if (!version(old).equalsIgnoreCase(input.expectedVersion())) {
                throw conflict("Produkt został zmieniony. Otwórz go ponownie.");
            }
            boolean used =
                jdbc.queryForObject(
                    "SELECT (SELECT COUNT(*) FROM purchasing.order_lines WHERE product_id=?)+(SELECT COUNT(*) FROM inventory.stock_movements WHERE product_id=?)+(SELECT COUNT(*) FROM inventory.assets WHERE product_id=?)",
                    Integer.class,
                    id,
                    id,
                    id
                ) > 0;
            if (
                used &&
                (((Number) old.get("base_unit_id")).longValue() != input.baseUnitId() ||
                    !old.get("tracking_mode").equals(tool ? "SERIAL" : "BULK"))
            ) {
                throw bad(
                    "Nie można zmienić jednostki podstawowej lub sposobu ewidencji używanego produktu. Dodaj nowy wariant SKU."
                );
            }
        }
        var defs = new HashMap<Long, Map<String, Object>>();
        for (var def : jdbc.queryForList(
            "SELECT a.*,ca.is_required FROM inventory.category_attributes ca JOIN inventory.attribute_definitions a ON a.id=ca.attribute_id WHERE ca.category_id=? AND a.is_active=1",
            input.categoryId()
        )) {
            defs.put(((Number) def.get("id")).longValue(), def);
        }
        var seen = new HashSet<Long>();
        for (var a : input.attributes()) {
            var def = defs.get(a.attributeId());
            if (def == null || !seen.add(a.attributeId())) {
                throw bad("Cecha nie należy do kategorii albo jest powtórzona.");
            }
            String type = (String) def.get("value_type");
            int values =
                (a.textValue() != null ? 1 : 0) +
                (a.numberValue() != null ? 1 : 0) +
                (a.booleanValue() != null ? 1 : 0) +
                (a.optionId() != null ? 1 : 0);
            if (
                values != 1 ||
                switch (type) {
                    case "TEXT" -> a.textValue() == null || a.textValue().isBlank();
                    case "NUMBER" -> a.numberValue() == null;
                    case "BOOLEAN" -> a.booleanValue() == null;
                    default -> a.optionId() == null ||
                        jdbc.queryForObject(
                            "SELECT COUNT(*) FROM inventory.attribute_options WHERE id=? AND attribute_id=?",
                            Integer.class,
                            a.optionId(),
                            a.attributeId()
                        ) != 1;
                }
            ) {
                throw bad("Sprawdź typ i wartość cechy: " + def.get("name"));
            }
        }
        for (var def : defs.values()) {
            if (
                Boolean.TRUE.equals(def.get("is_required")) &&
                !seen.contains(((Number) def.get("id")).longValue())
            ) {
                throw bad("Uzupełnij wymaganą cechę: " + def.get("name"));
            }
        }
        if (
            tool &&
            !input
                .attributes()
                .stream()
                .anyMatch(a -> "POWER_SOURCE".equals(defs.get(a.attributeId()).get("code")))
        ) {
            throw bad(
                "Wybierz zasilanie narzędzia. Kategoria musi zawierać cechę Źródło zasilania."
            );
        }
        var byCode = new HashMap<String, Attribute>();
        for (var a : input.attributes()) {
            byCode.put((String) defs.get(a.attributeId()).get("code"), a);
        }
        var batteries = byCode.get("BATTERY_COUNT");
        var included = byCode.get("BATTERY_INCLUDED");
        if (
            batteries != null &&
            (batteries.numberValue().stripTrailingZeros().scale() > 0 ||
                (included != null &&
                    Boolean.FALSE.equals(included.booleanValue()) &&
                    batteries.numberValue().signum() > 0) ||
                (included != null &&
                    Boolean.TRUE.equals(included.booleanValue()) &&
                    batteries.numberValue().signum() == 0))
        ) {
            throw bad("Sprawdź liczbę baterii i oznaczenie zestawu.");
        }
        var conversions = new TreeMap<Long, BigDecimal>();
        conversions.put(input.baseUnitId(), BigDecimal.ONE);
        for (var c : input.conversions()) {
            if (c.unitId() == input.baseUnitId()) {
                if (c.baseQuantity().compareTo(BigDecimal.ONE) != 0) {
                    throw bad("Jednostka podstawowa ma przelicznik 1.");
                }
                continue;
            }
            quantity(
                c.baseQuantity(),
                jdbc.queryForObject(
                    "SELECT decimal_places FROM inventory.units WHERE id=?",
                    Integer.class,
                    input.baseUnitId()
                )
            );
            if (
                tool ||
                conversions.putIfAbsent(c.unitId(), c.baseQuantity()) != null ||
                jdbc.queryForObject(
                    "SELECT COUNT(*) FROM inventory.units WHERE id=? AND is_active=1",
                    Integer.class,
                    c.unitId()
                ) != 1
            ) {
                throw bad("Nieprawidłowa lub powtórzona jednostka opakowania.");
            }
        }
        if (id == null) {
            id = jdbc.queryForObject(
                "INSERT inventory.products(sku,name,family_name,brand,category_id,base_unit_id,tracking_mode,description,is_active) OUTPUT INSERTED.id VALUES(?,?,?,?,?,?,?,?,?)",
                Long.class,
                input.sku(),
                input.name().strip(),
                input.family().strip(),
                input.brand(),
                input.categoryId(),
                input.baseUnitId(),
                tool ? "SERIAL" : "BULK",
                input.description(),
                input.active()
            );
        } else {
            jdbc.update(
                "UPDATE inventory.products SET sku=?,name=?,family_name=?,brand=?,category_id=?,base_unit_id=?,tracking_mode=?,description=?,is_active=? WHERE id=?",
                input.sku(),
                input.name().strip(),
                input.family().strip(),
                input.brand(),
                input.categoryId(),
                input.baseUnitId(),
                tool ? "SERIAL" : "BULK",
                input.description(),
                input.active(),
                id
            );
        }
        jdbc.update("DELETE inventory.product_attributes WHERE product_id=?", id);
        for (var a : input.attributes()) {
            jdbc.update(
                "INSERT inventory.product_attributes(product_id,attribute_id,value_type,text_value,number_value,boolean_value,option_id) VALUES(?,?,?,?,?,?,?)",
                id,
                a.attributeId(),
                defs.get(a.attributeId()).get("value_type"),
                a.textValue(),
                a.numberValue(),
                a.booleanValue(),
                a.optionId()
            );
        }
        jdbc.update("DELETE inventory.product_units WHERE product_id=?", id);
        for (var c : conversions.entrySet()) {
            jdbc.update(
                "INSERT inventory.product_units(product_id,unit_id,base_quantity) VALUES(?,?,?)",
                id,
                c.getKey(),
                c.getValue()
            );
        }
        jdbc.update(
            "UPDATE inventory.products SET is_returnable=? WHERE id=?",
            tool || Boolean.TRUE.equals(input.returnable()),
            id
        );
        audit(u.id(), "inventory.product.save", id);
        return detail(auth, id);
    }

    /**
     * Sprawdzam lub formatuję ilość z uwzględnieniem precyzji produktu.
     * @param q tekst wyszukiwania ({@code BigDecimal})
     * @param decimals dozwolona liczba miejsc dziesiętnych ({@code int})
     * Nie zwracam wartości.
     */
    private void quantity(BigDecimal q, int decimals) {
        if (
            q.signum() <= 0 ||
            q.stripTrailingZeros().scale() > decimals ||
            q.precision() - q.scale() > 13
        ) {
            throw bad("Ilość nie odpowiada dokładności jednostki lub przekracza zakres.");
        }
    }

    /**
     * Odczytuję stan produktów w dostępnym zakresie magazynu.
     * Zapytania obejmują tabele: inventory.assets, inventory.products, inventory.units, inventory.stock_balances oraz powiązane dane.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param locationId identyfikator sektora magazynu ({@code long})
     * @param filter filtr żądań HTTP ({@code Map<String, String>})
     * @return kolekcja wyników dotyczących katalogu i stanów magazynu
     */
    @GetMapping("/stock")
    public List<Map<String, Object>> stock(
        Authentication auth,
        @RequestParam long locationId,
        @RequestParam Map<String, String> filter
    ) {
        var u = access.user(auth);
        var storage = location(u, locationId, "warehouse.read");
        long warehouse = ((Number) storage.get("warehouse_id")).longValue();
        var args = new ArrayList<Object>(List.of(locationId, locationId, locationId, warehouse));
        String extra = filters(filter, args, false);
        var rows = jdbc.queryForList(
            "SELECT p.id,p.sku,p.name,p.tracking_mode AS tracking,p.is_returnable AS returnable,u.name AS unit,CASE WHEN p.tracking_mode='SERIAL' THEN(SELECT COUNT(*) FROM inventory.assets a WHERE a.product_id=p.id AND a.location_id=? AND a.status='AVAILABLE') ELSE COALESCE(b.quantity,0) END AS quantity FROM inventory.products p JOIN inventory.units u ON u.id=p.base_unit_id LEFT JOIN inventory.stock_balances b ON b.product_id=p.id AND b.location_id=? WHERE(b.product_id IS NOT NULL OR EXISTS(SELECT 1 FROM inventory.assets a WHERE a.product_id=p.id AND a.location_id=?) OR EXISTS(SELECT 1 FROM inventory.stock_policies sp WHERE sp.product_id=p.id AND sp.warehouse_id=?))" +
                extra +
                " ORDER BY p.name,p.id",
            args.toArray()
        );
        var metrics = new HashMap<Long, Map<String, Object>>();
        for (var m : planning.metrics(warehouse)) {
            metrics.put(((Number) m.get("id")).longValue(), m);
        }
        for (var row : rows) {
            row.putAll(metrics.get(((Number) row.get("id")).longValue()));
        }
        return rows;
    }

    /**
     * Odczytuję pozycje zamówień, które można rozliczyć przy przyjęciu.
     * Zapytania obejmują tabele: purchasing.orders, purchasing.order_lines, inventory.products, inventory.units.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param locationId identyfikator sektora magazynu ({@code long})
     * @return kolekcja wyników dotyczących katalogu i stanów magazynu
     */
    @GetMapping("/receivable-orders")
    public List<Map<String, Object>> receivable(
        Authentication auth,
        @RequestParam long locationId
    ) {
        var u = access.user(auth);
        var l = location(u, locationId, "warehouse.stock.receive");
        return versions(
            jdbc.queryForList(
                "SELECT o.id AS orderId,o.order_number AS number,o.version AS versionBytes,l.id AS lineId,l.product_id AS productId,l.description,l.quantity,l.received_quantity AS received,l.quantity-l.received_quantity AS remaining,un.name AS unit,p.tracking_mode AS tracking,p.sku FROM purchasing.orders o JOIN purchasing.order_lines l ON l.order_id=o.id JOIN inventory.products p ON p.id=l.product_id JOIN inventory.units un ON un.id=l.unit_id WHERE o.destination_warehouse_id=? AND o.status IN('APPROVED','ORDERED') AND l.received_quantity<l.quantity AND l.base_quantity_per_unit IS NOT NULL ORDER BY o.id,l.line_number",
                l.get("warehouse_id")
            )
        );
    }

    /**
     * Zapisuję przyjęcie do magazynu zgodnie z wybranym źródłem i kontrolą ilości.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Receipt ({@code Receipt})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @PostMapping("/receipts")
    @Transactional
    public Map<String, Object> receive(Authentication auth, @Valid @RequestBody Receipt input) {
        return receiveAllocated(auth, input, false);
    }

    /**
     * Przyjmuję dostawę i rozliczam ilości z właściwymi zamówieniami magazynu.
     * Zapytania obejmują tabele: inventory.receipts, purchasing.order_lines, purchasing.orders, inventory.units oraz powiązane dane.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Receipt ({@code Receipt})
     * @param allocated informacja o rozliczeniu przyjęcia z zamówieniem ({@code boolean})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @Transactional
    public Map<String, Object> receiveAllocated(
        Authentication auth,
        Receipt input,
        boolean allocated
    ) {
        var u = access.user(auth);
        var loc = location(u, input.locationId(), "warehouse.stock.receive");
        String hash = hash(
            input.productId() +
                "|" +
                input.locationId() +
                "|" +
                input.orderLineId() +
                "|" +
                input.quantity() +
                "|" +
                input.reference() +
                "|" +
                input.assets()
        );
        var previous = jdbc.queryForList(
            "SELECT * FROM inventory.receipts WITH(UPDLOCK,HOLDLOCK) WHERE request_id=?",
            input.requestId().toString()
        );
        if (!previous.isEmpty()) {
            var old = previous.getFirst();
            if (
                !hash.equals(old.get("request_hash")) ||
                ((Number) old.get("performed_by")).longValue() != u.id()
            ) {
                throw conflict("Identyfikator przyjęcia został użyty dla innych danych.");
            }
            return Map.of("receiptId", old.get("id"));
        }
        Long orderId = null;
        Map<String, Object> line = null;
        if (input.orderLineId() != null) {
            var ids = jdbc.queryForList(
                "SELECT order_id FROM purchasing.order_lines WHERE id=?",
                Long.class,
                input.orderLineId()
            );
            if (ids.isEmpty()) {
                throw bad("Nie znaleziono pozycji zamówienia.");
            }
            orderId = ids.getFirst();
            var order = jdbc
                .queryForList(
                    "SELECT * FROM purchasing.orders WITH(UPDLOCK,HOLDLOCK) WHERE id=?",
                    orderId
                )
                .getFirst();
            if (!version(order).equalsIgnoreCase(input.expectedOrderVersion())) {
                throw conflict("Zamówienie lub przyjęta ilość zmieniły się. Odśwież dostawę.");
            }
            if (
                !Set.of("APPROVED", "ORDERED").contains(order.get("status")) ||
                !Objects.equals(order.get("destination_warehouse_id"), loc.get("warehouse_id"))
            ) {
                throw bad(
                    "Przyjęcie wymaga zatwierdzonego zamówienia skierowanego do tego magazynu."
                );
            }
            line = jdbc
                .queryForList(
                    "SELECT l.*,un.decimal_places FROM purchasing.order_lines l JOIN inventory.units un ON un.id=l.unit_id WHERE l.id=?",
                    input.orderLineId()
                )
                .getFirst();
            if (
                !Objects.equals(line.get("product_id"), input.productId()) ||
                line.get("base_quantity_per_unit") == null
            ) {
                throw bad("Pozycja nie jest powiązana z tym produktem.");
            }
            quantity(
                input.quantity(),
                allocated ? 6 : ((Number) line.get("decimal_places")).intValue()
            );
            if (
                ((BigDecimal) line.get("received_quantity"))
                    .add(input.quantity())
                    .compareTo((BigDecimal) line.get("quantity")) > 0
            ) {
                throw conflict("Nie można przyjąć więcej niż zamówiono.");
            }
        }
        var p = product(input.productId(), true);
        if (line == null && !Boolean.TRUE.equals(p.get("is_active"))) {
            throw bad("Produkt jest nieaktywny.");
        }
        BigDecimal base = input
            .quantity()
            .multiply(
                line == null ? BigDecimal.ONE : (BigDecimal) line.get("base_quantity_per_unit")
            );
        quantity(base, ((Number) p.get("decimal_places")).intValue());
        boolean tool = p.get("tracking_mode").equals("SERIAL");
        if (
            tool &&
            (base.compareTo(BigDecimal.valueOf(input.assets().size())) != 0 ||
                input.assets().isEmpty())
        ) {
            throw bad(
                "Każde narzędzie wymaga osobnego numeru ewidencyjnego. Liczba egzemplarzy musi odpowiadać ilości."
            );
        }
        if (!tool && !input.assets().isEmpty()) {
            throw bad("Materiały nie mają listy egzemplarzy.");
        }
        long rid = jdbc.queryForObject(
            "INSERT inventory.receipts(request_id,request_hash,product_id,location_id,order_line_id,quantity,base_quantity,reference,performed_by) OUTPUT INSERTED.id VALUES(?,?,?,?,?,?,?,?,?)",
            Long.class,
            input.requestId().toString(),
            hash,
            input.productId(),
            input.locationId(),
            input.orderLineId(),
            input.quantity(),
            base,
            input.reference(),
            u.id()
        );
        if (tool) {
            String snapshot =
                line == null ? snapshot(input.productId()) : (String) line.get("product_snapshot");
            for (var a : input.assets()) {
                long aid = jdbc.queryForObject(
                    "INSERT inventory.assets(product_id,asset_tag,serial_number,acquired_on,location_id,receipt_id,kit_snapshot,accessory_notes) OUTPUT INSERTED.id VALUES(?,?,?,CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'),?,?,?,?)",
                    Long.class,
                    input.productId(),
                    a.tag(),
                    a.serialNumber(),
                    input.locationId(),
                    rid,
                    snapshot,
                    a.accessoryNotes()
                );
                AssetKitController.initialize(jdbc, aid);
                if (a.kitChecks() != null) {
                    DeviceInspections.apply(jdbc, aid, a.kitChecks(), a.accessoryNotes(), u.id());
                    if (AssetKitController.problem(jdbc, aid)) {
                        jdbc.update("UPDATE inventory.assets SET status='SERVICE' WHERE id=?", aid);
                    }
                    DeviceInspections.record(
                        jdbc,
                        UUID.nameUUIDFromBytes(
                            (input.requestId() + ":asset:" + a.tag()).getBytes(
                                StandardCharsets.UTF_8
                            )
                        ),
                        aid,
                        "RECEIPT",
                        u.id(),
                        a.accessoryNotes(),
                        DeviceInspections.hash(a.toString())
                    );
                }
                jdbc.update(
                    "INSERT inventory.tool_movements(request_id,asset_id,movement_type,performed_by,reference) VALUES(?,?,'RECEIPT',?,?)",
                    UUID.randomUUID().toString(),
                    aid,
                    u.id(),
                    input.reference()
                );
            }
        } else {
            jdbc.update(
                "EXEC inventory.post_stock_movement @request_id=?,@product_id=?,@location_id=?,@quantity_delta=?,@movement_type='RECEIPT',@reference=?,@performed_by=?,@receipt_id=?",
                input.requestId().toString(),
                input.productId(),
                input.locationId(),
                base,
                input.reference(),
                u.id(),
                rid
            );
        }
        if (line != null) {
            jdbc.update(
                "UPDATE purchasing.order_lines SET received_quantity=received_quantity+? WHERE id=?",
                input.quantity(),
                input.orderLineId()
            );
            jdbc.update(
                "UPDATE purchasing.orders SET status=CASE WHEN NOT EXISTS(SELECT 1 FROM purchasing.order_lines WHERE order_id=? AND received_quantity<quantity) THEN 'RECEIVED' ELSE status END WHERE id=?",
                orderId,
                orderId
            );
        }
        audit(u.id(), "inventory.receipt", rid);
        return Map.of("receiptId", rid);
    }

    /**
     * Zapisuję wydanie materiałów lub narzędzi z kontrolą dostępności i odbiorcy.
     * Zapytania obejmują tabele: inventory.stock_balances, inventory.stock_movements.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Issue ({@code Issue})
     * Nie zwracam wartości.
     */
    @PostMapping("/issues")
    @Transactional
    public void issue(Authentication auth, @Valid @RequestBody Issue input) {
        var u = access.user(auth);
        location(u, input.locationId(), "warehouse.stock.issue");
        var p = product(input.productId(), true);
        if (!p.get("tracking_mode").equals("BULK")) {
            throw bad("Narzędzie wydaj jako konkretny egzemplarz.");
        }
        quantity(input.quantity(), ((Number) p.get("decimal_places")).intValue());
        BigDecimal balance = jdbc.queryForObject(
            "SELECT COALESCE((SELECT quantity FROM inventory.stock_balances WITH(UPDLOCK,HOLDLOCK) WHERE product_id=? AND location_id=?),0)",
            BigDecimal.class,
            input.productId(),
            input.locationId()
        );
        boolean retry =
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM inventory.stock_movements WHERE request_id=?",
                Integer.class,
                input.requestId().toString()
            ) > 0;
        if (!retry && balance.compareTo(input.quantity()) < 0) {
            throw conflict("Brak wystarczającej ilości towaru.");
        }
        jdbc.update(
            "EXEC inventory.post_stock_movement @request_id=?,@product_id=?,@location_id=?,@quantity_delta=?,@movement_type='ISSUE',@reference=?,@performed_by=?",
            input.requestId().toString(),
            input.productId(),
            input.locationId(),
            input.quantity().negate(),
            input.reference(),
            u.id()
        );
    }

    /**
     * Odczytuję egzemplarze narzędzi z ich aktualnym stanem.
     * Zapytania obejmują tabele: inventory.asset_kit_items, inventory.assets, inventory.products, inventory.asset_assignments oraz powiązane dane.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param locationId identyfikator sektora magazynu ({@code long})
     * @param filter filtr żądań HTTP ({@code Map<String, String>})
     * @return kolekcja wyników dotyczących katalogu i stanów magazynu
     */
    @GetMapping("/assets")
    public List<Map<String, Object>> assets(
        Authentication auth,
        @RequestParam long locationId,
        @RequestParam Map<String, String> filter
    ) {
        var u = access.user(auth);
        location(u, locationId, "warehouse.read");
        var args = new ArrayList<Object>(List.of(locationId));
        String extra = filters(filter, args, true);
        String status = filter.getOrDefault("status", "");
        if (!Set.of("", "AVAILABLE", "ISSUED", "SERVICE").contains(status)) {
            throw bad("Nieprawidłowy status narzędzia.");
        }
        if (!status.isEmpty()) {
            extra += " AND a.status=?";
            args.add(status);
        }
        return versions(
            jdbc.queryForList(
                "SELECT a.id,a.asset_tag AS tag,a.serial_number AS serialNumber,a.status,CASE WHEN a.status='SERVICE' OR EXISTS(SELECT 1 FROM inventory.asset_kit_items ki WHERE ki.asset_id=a.id AND ki.is_consumable=0 AND ki.good_quantity<ki.expected_quantity) THEN 1 ELSE 0 END AS needsAttention,a.kit_snapshot AS kitSnapshot,a.accessory_notes AS accessoryNotes,p.name,p.sku,a.version AS versionBytes,e.first_name+N' '+e.last_name AS assignedTo FROM inventory.assets a JOIN inventory.products p ON p.id=a.product_id LEFT JOIN inventory.asset_assignments aa ON aa.asset_id=a.id AND aa.returned_at IS NULL LEFT JOIN hr.employees e ON e.id=aa.employee_id WHERE a.location_id=?" +
                    extra +
                    " ORDER BY a.asset_tag",
                args.toArray()
            )
        );
    }

    /**
     * Odczytuję listę osób dla katalogu i stanów magazynu.
     * Zapytania obejmują tabele: hr.employees, hr.employment_periods.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param locationId identyfikator sektora magazynu ({@code long})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @GetMapping("/people")
    public Object people(Authentication auth, @RequestParam long locationId) {
        var u = access.user(auth);
        location(u, locationId, "warehouse.stock.issue");
        return jdbc.queryForList(
            "SELECT e.id,e.first_name+N' '+e.last_name AS name FROM hr.employees e WHERE EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=e.id AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))) ORDER BY e.last_name,e.first_name,e.id"
        );
    }

    /**
     * Wydaję lub przyjmuję zwrot konkretnego egzemplarza z kontrolą lokalizacji, requestId, stanu i wyposażenia zestawu.
     * Zapytania obejmują tabele: inventory.assets, inventory.tool_movements, hr.employees, hr.employment_periods oraz powiązane dane.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code long})
     * @param action rodzaj akcji do wykonania ({@code String})
     * @param input dane operacji opisane przez typ ToolAction ({@code ToolAction})
     * Nie zwracam wartości.
     */
    @PostMapping("/assets/{id}/{action}")
    @Transactional
    public void tool(
        Authentication auth,
        @PathVariable long id,
        @PathVariable String action,
        @Valid @RequestBody ToolAction input
    ) {
        if (!Set.of("issue", "return").contains(action)) {
            throw bad("Nieprawidłowa operacja.");
        }
        var u = access.user(auth);
        var rows = jdbc.queryForList(
            "SELECT * FROM inventory.assets WITH(UPDLOCK,HOLDLOCK) WHERE id=?",
            id
        );
        if (rows.isEmpty()) {
            throw bad("Nie znaleziono narzędzia.");
        }
        var a = rows.getFirst();
        if (a.get("location_id") == null) {
            throw bad("Egzemplarz nie ma lokalizacji magazynowej.");
        }
        location(
            u,
            ((Number) a.get("location_id")).longValue(),
            action.equals("issue") ? "warehouse.stock.issue" : "warehouse.stock.receive"
        );
        var previous = jdbc.queryForList(
            "SELECT * FROM inventory.tool_movements WHERE request_id=?",
            input.requestId().toString()
        );
        if (!previous.isEmpty()) {
            var old = previous.getFirst();
            if (
                ((Number) old.get("asset_id")).longValue() != id ||
                !old.get("movement_type").equals(action.equals("issue") ? "ISSUE" : "RETURN") ||
                (old.get("request_hash") != null &&
                    !old.get("request_hash").equals(DeviceInspections.hash(input.toString()))) ||
                ((Number) old.get("performed_by")).longValue() != u.id() ||
                !Objects.equals(old.get("employee_id"), input.employeeId()) ||
                !old.get("reference").equals(input.reference()) ||
                (action.equals("return") &&
                    !Objects.equals(old.get("kit_complete"), input.kitComplete()))
            ) {
                throw conflict("Identyfikator został użyty dla innych danych.");
            }
            return;
        }
        if (!version(a).equalsIgnoreCase(input.expectedVersion())) {
            throw conflict("Stan narzędzia zmienił się. Odśwież listę.");
        }
        if (action.equals("issue")) {
            if (!a.get("status").equals("AVAILABLE") || input.employeeId() == null) {
                throw bad("Wybierz dostępne narzędzie i pracownika.");
            }
            jdbc.queryForList(
                "SELECT id FROM hr.employees WITH(UPDLOCK,HOLDLOCK) WHERE id=?",
                input.employeeId()
            );
            if (
                jdbc.queryForObject(
                    "SELECT COUNT(*) FROM hr.employment_periods WHERE employee_id=? AND valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(valid_to IS NULL OR valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))",
                    Integer.class,
                    input.employeeId()
                ) == 0
            ) {
                throw bad("Pracownik nie jest obecnie zatrudniony.");
            }
            AssetKitController.initialize(jdbc, id);
            long assignment = jdbc.queryForObject(
                "INSERT inventory.asset_assignments(asset_id,employee_id,issued_by) OUTPUT INSERTED.id VALUES(?,?,?)",
                Long.class,
                id,
                input.employeeId(),
                u.id()
            );
            AssignmentKits.capture(jdbc, assignment, id, input.issueChecks(), input.issueComment());
            jdbc.update("UPDATE inventory.assets SET status='ISSUED' WHERE id=?", id);
        } else {
            if (!a.get("status").equals("ISSUED")) {
                throw bad("Narzędzie nie jest wydane.");
            }
            if (input.employeeId() != null) {
                throw bad("Przy zwrocie nie zmieniaj pracownika.");
            }
            if (input.kitComplete() == null) {
                throw bad("Wskaż, czy zestaw jest kompletny.");
            }
            AssetKitController.initialize(jdbc, id);
            if (!input.kitComplete() && !AssetKitController.problem(jdbc, id)) {
                jdbc.update(
                    "INSERT inventory.asset_kit_items(asset_id,name,expected_quantity,good_quantity) VALUES(?,N'Zestaw — braki lub uszkodzenia do wyjaśnienia',1,0)",
                    id
                );
            }
            boolean complete = input.kitComplete() && !AssetKitController.problem(jdbc, id);
            jdbc.update(
                "UPDATE inventory.asset_assignments SET returned_at=SYSUTCDATETIME(),kit_complete=? WHERE asset_id=? AND returned_at IS NULL",
                complete,
                id
            );
            jdbc.update(
                "UPDATE inventory.assets SET status=? WHERE id=?",
                complete ? "AVAILABLE" : "SERVICE",
                id
            );
        }
        jdbc.update(
            "INSERT inventory.tool_movements(request_id,asset_id,movement_type,employee_id,performed_by,reference,kit_complete,request_hash) VALUES(?,?,?,?,?,?,?,?)",
            input.requestId().toString(),
            id,
            action.equals("issue") ? "ISSUE" : "RETURN",
            input.employeeId(),
            u.id(),
            input.reference(),
            input.kitComplete(),
            DeviceInspections.hash(input.toString())
        );
        audit(u.id(), "inventory.tool." + action, id);
    }

    /**
     * Odczytuję historię katalogu i stanów magazynu.
     * Zapytania obejmują tabele: inventory.stock_movements, inventory.products, iam.users, inventory.tool_movements oraz powiązane dane.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param locationId identyfikator sektora magazynu ({@code long})
     * @return dane operacji katalogu i stanów magazynu przeznaczone do odpowiedzi API
     */
    @GetMapping("/history")
    public Object history(Authentication auth, @RequestParam long locationId) {
        var u = access.user(auth);
        location(u, locationId, "warehouse.read");
        return Map.of(
            "materials",
            jdbc.queryForList(
                "SELECT TOP(100) m.id,p.name,p.sku,m.quantity_delta AS delta,m.movement_type AS type,m.reference,m.created_at AS createdAt,u.display_name AS actor FROM inventory.stock_movements m JOIN inventory.products p ON p.id=m.product_id JOIN iam.users u ON u.id=m.performed_by WHERE m.location_id=? ORDER BY m.id DESC",
                locationId
            ),
            "tools",
            jdbc.queryForList(
                "SELECT TOP(100) m.id,a.asset_tag AS tag,p.name,m.movement_type AS type,m.reference,m.created_at AS createdAt,u.display_name AS actor FROM inventory.tool_movements m JOIN inventory.assets a ON a.id=m.asset_id JOIN inventory.products p ON p.id=a.product_id JOIN iam.users u ON u.id=m.performed_by WHERE a.location_id=? ORDER BY m.id DESC",
                locationId
            )
        );
    }

    /**
     * Obliczam sumę kontrolną lub skrót używany przez operację.
     * @param value wartość wejściowa do sprawdzenia lub przekształcenia ({@code String})
     * @return suma kontrolna lub skrót używany przez operację
     */
    private String hash(String value) {
        try {
            return HexFormat.of().formatHex(
                MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))
            );
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * Zapisuję autora i szczegóły zmiany w historii operacji.
     * @param user bieżący użytkownik lub login ({@code long})
     * @param action rodzaj akcji do wykonania ({@code String})
     * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu ({@code long})
     * Nie zwracam wartości.
     */
    private void audit(long user, String action, long id) {
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id) VALUES(?,?,'inventory',?)",
            user,
            action,
            Long.toString(id)
        );
    }
}
