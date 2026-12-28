package pl.uiwms.dashboard;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.identity.CurrentAccess;
import pl.uiwms.inventory.InventoryController;
import pl.uiwms.inventory.StockPlanning;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api/v1/dashboard")
public class DashboardController {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;
    private final InventoryController inventory;
    private final StockPlanning planning;
    private final ObjectMapper json = new ObjectMapper();
    private static final Set<String> IDS = Set.of(
        "notifications",
        "warehouse",
        "messages",
        "calendar"
    );

    /**
     * Przygotowuję obiekt DashboardController z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param inventory serwis operacji magazynowych i kontroli lokalizacji ({@code InventoryController})
     * @param planning serwis wyliczający braki i uzupełnienie zapasu ({@code StockPlanning})
     */
    public DashboardController(
        JdbcTemplate jdbc,
        CurrentAccess access,
        InventoryController inventory,
        StockPlanning planning
    ) {
        this.jdbc = jdbc;
        this.access = access;
        this.inventory = inventory;
        this.planning = planning;
    }

    public record Tile(@NotNull String id, @Min(1) @Max(2) int width, boolean visible) {}

    public record Layout(
        @NotNull @Size(min = 4, max = 4) List<@NotNull @Valid Tile> tiles,
        @Pattern(regexp = "[0-9a-fA-F]{16}") String expectedVersion
    ) {}

    /**
     * Odczytuję własny układ kafelków; brak zapisu lub starszy schemat zastępuję układem domyślnym.
     * Zapytania obejmują tabele: workspace.dashboard_layouts.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji kafelków pulpitu przeznaczone do odpowiedzi API
     */
    @GetMapping("/layout")
    public Object layout(Authentication auth) {
        var rows = jdbc.queryForList(
            "SELECT layout_json,version,schema_version FROM workspace.dashboard_layouts WHERE user_id=?",
            access.user(auth).id()
        );
        if (rows.isEmpty()) {
            return Map.of("tiles", defaults());
        }
        var row = rows.getFirst();
        return Map.of(
            "tiles",
            ((Number) row.get("schema_version")).intValue() == 2
                ? json.readTree((String) row.get("layout_json"))
                : defaults(),
            "version",
            HexFormat.of().formatHex((byte[]) row.get("version"))
        );
    }

    /**
     * Przygotowuję wartości domyślne kafelków pulpitu.
     * @return kolekcja wyników dotyczących kafelków pulpitu
     */
    private List<Tile> defaults() {
        return List.of(
            new Tile("notifications", 1, true),
            new Tile("warehouse", 1, true),
            new Tile("messages", 1, true),
            new Tile("calendar", 1, true)
        );
    }

    /**
     * Zapisuję zmiany kafelków pulpitu.
     * Zapytania obejmują tabele: workspace.dashboard_layouts.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Layout ({@code Layout})
     * @return dane operacji kafelków pulpitu przeznaczone do odpowiedzi API
     */
    @PostMapping("/layout")
    @Transactional
    public Object save(Authentication auth, @Valid @RequestBody Layout input) {
        if (!new HashSet<>(input.tiles().stream().map(Tile::id).toList()).equals(IDS)) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Wybierz każdy kafelek dokładnie raz."
            );
        }
        long user = access.user(auth).id();
        var rows = jdbc.queryForList(
            "SELECT version FROM workspace.dashboard_layouts WITH(UPDLOCK,HOLDLOCK) WHERE user_id=?",
            user
        );
        if (rows.isEmpty()) {
            if (input.expectedVersion() != null) {
                throw conflict();
            }
            jdbc.update(
                "INSERT workspace.dashboard_layouts(user_id,schema_version,layout_json) VALUES(?,2,?)",
                user,
                json.writeValueAsString(input.tiles())
            );
        } else {
            String current = HexFormat.of().formatHex((byte[]) rows.getFirst().get("version"));
            if (
                !current.equalsIgnoreCase(
                    input.expectedVersion() == null ? "" : input.expectedVersion()
                )
            ) {
                throw conflict();
            }
            jdbc.update(
                "UPDATE workspace.dashboard_layouts SET schema_version=2,layout_json=?,updated_at=SYSUTCDATETIME() WHERE user_id=?",
                json.writeValueAsString(input.tiles()),
                user
            );
        }
        return layout(auth);
    }

    /**
     * Przygotowuję błąd konfliktu stanu lub wersji rekordu.
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private ResponseStatusException conflict() {
        return new ResponseStatusException(
            HttpStatus.CONFLICT,
            "Układ zmieniono w innym oknie. Wczytaj zapisany układ przed kolejną edycją."
        );
    }

    /**
     * Odczytuję podsumowanie magazynowe kafelka dla dostępnego sektora: materiały, stany narzędzi i braki całej hali.
     * Zapytania obejmują tabele: inventory.assets, inventory.stock_balances, inventory.products, inventory.units.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param locationId identyfikator sektora magazynu ({@code Long})
     * @return dane operacji kafelków pulpitu przeznaczone do odpowiedzi API
     */
    @GetMapping("/warehouse")
    public Object warehouse(Authentication auth, @RequestParam(required = false) Long locationId) {
        var places = inventory.readableLocations(auth);
        if (places.isEmpty()) {
            return Map.of("locations", List.of());
        }
        var place =
            locationId == null
                ? places.getFirst()
                : places
                      .stream()
                      .filter(l -> ((Number) l.get("id")).longValue() == locationId)
                      .findFirst()
                      .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN));
        long location = ((Number) place.get("id")).longValue(),
            warehouse = ((Number) place.get("warehouseId")).longValue();
        var low = planning
            .metrics(warehouse)
            .stream()
            .filter(m -> Boolean.TRUE.equals(m.get("lowStock")))
            .toList();
        var counts = jdbc.queryForMap(
            "SELECT COUNT_BIG(*) AS total,COALESCE(SUM(CASE WHEN status='AVAILABLE' THEN 1 ELSE 0 END),0) AS available,COALESCE(SUM(CASE WHEN status='ISSUED' THEN 1 ELSE 0 END),0) AS issued,COALESCE(SUM(CASE WHEN status='SERVICE' THEN 1 ELSE 0 END),0) AS attention FROM inventory.assets WHERE location_id=?",
            location
        );
        var materials = jdbc.queryForList(
            "SELECT TOP(5) p.id,p.name,p.sku,b.quantity,u.name AS unit FROM inventory.stock_balances b JOIN inventory.products p ON p.id=b.product_id JOIN inventory.units u ON u.id=p.base_unit_id WHERE b.location_id=? AND b.quantity>0 AND p.tracking_mode<>'SERIAL' ORDER BY p.name,p.id",
            location
        );
        long materialCount = jdbc.queryForObject(
            "SELECT COUNT_BIG(*) FROM inventory.stock_balances b JOIN inventory.products p ON p.id=b.product_id WHERE b.location_id=? AND b.quantity>0 AND p.tracking_mode<>'SERIAL'",
            Long.class,
            location
        );
        return Map.of(
            "materials",
            materials,
            "materialCount",
            materialCount,
            "locations",
            places,
            "locationId",
            location,
            "tools",
            counts,
            "lowCount",
            low.size(),
            "lowStock",
            low
                .stream()
                .limit(5)
                .map(m -> {
                    var r = new LinkedHashMap<String, Object>();
                    for (String k : List.of(
                        "id",
                        "name",
                        "sku",
                        "unit",
                        "warehouseQuantity",
                        "minimum",
                        "incoming"
                    )) {
                        r.put(k, m.get(k));
                    }
                    return r;
                })
                .toList()
        );
    }
}
