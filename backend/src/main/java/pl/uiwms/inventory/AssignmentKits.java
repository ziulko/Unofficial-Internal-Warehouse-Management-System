package pl.uiwms.inventory;

import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

public final class AssignmentKits {

    /**
     * Przygotowuję obiekt AssignmentKits z przekazanych danych i zależności.
     */
    private AssignmentKits() {}

    /**
     * Przygotowuję odpowiedź błędu niepoprawnych danych wejściowych.
     * @param text tekst do przetworzenia ({@code String})
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private static ResponseStatusException bad(String text) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, text);
    }

    /**
     * Sprawdzam ilości przekazywanego wyposażenia i zapisuję migawkę zestawu oraz komentarz w konkretnym wydaniu.
     * Zapytania obejmują tabele: inventory.asset_kit_items, inventory.asset_assignments.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param assignment przypisanie pracownika lub narzędzia ({@code long})
     * @param asset egzemplarz narzędzia ({@code long})
     * @param checks lista kontrolna wyposażenia ({@code List<DeviceInspections.Check>})
     * @param comment uwagi do wykonywanej operacji ({@code String})
     * Nie zwracam wartości.
     */
    public static void capture(
        JdbcTemplate jdbc,
        long assignment,
        long asset,
        List<DeviceInspections.Check> checks,
        String comment
    ) {
        var items = jdbc.queryForList(
            "SELECT * FROM inventory.asset_kit_items WHERE asset_id=? ORDER BY id",
            asset
        );
        var selected = selections(checks);
        if (checks != null && checks.size() != items.size()) {
            throw bad("Wczytaj pełną listę elementów do wydania.");
        }
        for (var item : items) {
            long id = ((Number) item.get("id")).longValue();
            int baseline = ((Number) item.get("good_quantity")).intValue();
            Integer quantity = checks == null ? baseline : take(selected, id, item.get("name"));
            if (quantity == null || quantity < 0 || quantity > baseline) {
                throw bad("Wydawana ilość nie odpowiada sprawnemu wyposażeniu.");
            }
            if (item.get("name").equals("Urządzenie — obecne i sprawne") && quantity != 1) {
                throw bad("Zaznacz przekazanie samego urządzenia.");
            }
            jdbc.update(
                "INSERT inventory.assignment_kit_items(assignment_id,item_id,name,expected_quantity,baseline_quantity,issued_quantity,is_consumable,serial_number) VALUES(?,?,?,?,?,?,?,?)",
                assignment,
                id,
                item.get("name"),
                item.get("expected_quantity"),
                baseline,
                quantity,
                item.get("is_consumable"),
                item.get("serial_number")
            );
        }
        jdbc.update(
            "UPDATE inventory.asset_assignments SET kit_comment=? WHERE id=?",
            comment,
            assignment
        );
    }

    /**
     * Zamieniam kontrolki zestawu na mapę ilości z kluczami id: lub name: i odrzucam powtórzenie tego samego klucza.
     * @param checks lista kontrolna wyposażenia ({@code List<DeviceInspections.Check>})
     * @return mapa kluczy elementów na ich zaznaczone ilości; dla null zwracam pustą mapę
     */
    public static Map<String, Integer> selections(List<DeviceInspections.Check> checks) {
        var result = new HashMap<String, Integer>();
        if (checks != null) {
            for (var c : checks) {
                String key = c.itemId() == null ? "name:" + c.name() : "id:" + c.itemId();
                if (result.putIfAbsent(key, c.goodQuantity()) != null) {
                    throw bad("Element został zaznaczony więcej niż raz.");
                }
            }
        }
        return result;
    }

    /**
     * Odczytuję i usuwam zaznaczoną ilość z mapy, najpierw po id elementu, a przy braku po jego nazwie.
     * @param values liczby zaznaczonych elementów zestawu indeksowane kluczem elementu ({@code Map<String, Integer>})
     * @param id identyfikator zasobu objętego operacją zestawu wydanego pracownikowi ({@code long})
     * @param name nazwa elementu ({@code Object})
     * @return usunięta z mapy ilość elementu albo null, jeśli nie znaleziono ani id, ani nazwy
     */
    private static Integer take(Map<String, Integer> values, long id, Object name) {
        Integer value = values.remove("id:" + id);
        return value == null ? values.remove("name:" + name) : value;
    }

    public record ReturnPlan(
        List<DeviceInspections.Check> totalChecks,
        Long assignmentId,
        String comparison
    ) {}

    /**
     * Porównuję kontrolę zwrotu z migawką wydania i wyliczam plan stanu zestawu; ta metoda nie zapisuje jeszcze zwrotu w bazie.
     * Zapytania obejmują tabele: inventory.asset_assignments, inventory.assignment_kit_items, inventory.asset_kit_items.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param asset egzemplarz narzędzia ({@code long})
     * @param checks lista kontrolna wyposażenia ({@code List<DeviceInspections.Check>})
     * @return ReturnPlan z całkowitymi ilościami sprawnymi, identyfikatorem wydania i porównaniem JSON; dla starego wydania bez migawki comparison jest null
     */
    public static ReturnPlan returning(
        JdbcTemplate jdbc,
        long asset,
        List<DeviceInspections.Check> checks
    ) {
        var assignments = jdbc.queryForList(
            "SELECT id FROM inventory.asset_assignments WHERE asset_id=? AND returned_at IS NULL",
            Long.class,
            asset
        );
        if (assignments.isEmpty()) {
            throw bad("Urządzenie nie ma otwartego wydania.");
        }
        long assignment = assignments.getFirst();
        var issued = jdbc.queryForList(
            "SELECT * FROM inventory.assignment_kit_items WHERE assignment_id=? ORDER BY item_id",
            assignment
        );
        if (issued.isEmpty()) {
            return new ReturnPlan(checks, assignment, null);
        } // Older assignments have no trustworthy snapshot.
        if (checks.size() != issued.size()) {
            throw bad("Lista zwrotu musi odpowiadać zestawowi z tego wydania.");
        }
        var selected = selections(checks);
        var totals = new HashMap<Long, Integer>();
        var json = new StringBuilder("[");
        for (var row : issued) {
            long item = ((Number) row.get("item_id")).longValue();
            Integer returned = take(selected, item, row.get("name"));
            int quantity = ((Number) row.get("issued_quantity")).intValue();
            if (returned == null || returned < 0 || returned > quantity) {
                throw bad(
                    "Nie można przypisać pracownikowi zwrotu większego niż faktycznie wydano. Dodatkowe elementy zapisz jako uzupełnienie."
                );
            }
            totals.put(
                item,
                ((Number) row.get("baseline_quantity")).intValue() - quantity + returned
            );
            if (json.length() > 1) {
                json.append(',');
            }
            json.append("{\"itemId\":")
                .append(item)
                .append(",\"returned\":")
                .append(returned)
                .append('}');
        }
        json.append(']');
        var totalChecks = new ArrayList<DeviceInspections.Check>();
        for (var row : jdbc.queryForList(
            "SELECT id,name,good_quantity FROM inventory.asset_kit_items WHERE asset_id=? ORDER BY id",
            asset
        )) {
            long id = ((Number) row.get("id")).longValue();
            totalChecks.add(
                new DeviceInspections.Check(
                    (String) row.get("name"),
                    totals.getOrDefault(id, ((Number) row.get("good_quantity")).intValue()),
                    id
                )
            );
        }
        String comparison = jdbc.queryForObject(
            "SELECT k.item_id AS itemId,k.name,k.issued_quantity AS issued,COALESCE(c.returned,0) AS returned,k.is_consumable AS consumable FROM inventory.assignment_kit_items k LEFT JOIN OPENJSON(?) WITH(itemId bigint '$.itemId',returned int '$.returned') c ON c.itemId=k.item_id WHERE k.assignment_id=? ORDER BY k.item_id FOR JSON PATH",
            String.class,
            json.toString(),
            assignment
        );
        return new ReturnPlan(totalChecks, assignment, comparison);
    }
}
