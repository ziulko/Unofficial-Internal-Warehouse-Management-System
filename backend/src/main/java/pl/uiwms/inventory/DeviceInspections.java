package pl.uiwms.inventory;

import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

public final class DeviceInspections {

    /**
     * Przygotowuję obiekt DeviceInspections z przekazanych danych i zależności.
     */
    private DeviceInspections() {}

    public record Check(
        @NotBlank @Size(max = 160) String name,
        @Min(0) @Max(1000) int goodQuantity,
        @Positive Long itemId
    ) {}

    public record Entry(String name, int quantity) {}

    /**
     * Przygotowuję wzorzec kontroli zestawów narzędzi.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param snapshot zapisany stan odniesienia wyposażenia ({@code String})
     * @return kolekcja wyników dotyczących kontroli zestawów narzędzi
     */
    public static List<Entry> template(JdbcTemplate jdbc, String snapshot) {
        var values = new HashMap<String, String>();
        for (var row : jdbc.queryForList(
            "SELECT code,name,value FROM OPENJSON(?,'$.attributes') WITH(code nvarchar(80) '$.code',name nvarchar(160) '$.name',value nvarchar(1000) '$.value')",
            snapshot
        )) {
            values.put(
                Objects.toString(row.get("code"), Objects.toString(row.get("name"), "")),
                Objects.toString(row.get("value"), "")
            );
        }
        var result = new ArrayList<Entry>();
        result.add(new Entry("Urządzenie — obecne i sprawne", 1));
        if (
            values
                .getOrDefault("BATTERY_INCLUDED", values.getOrDefault("Bateria w zestawie", ""))
                .equals("Tak")
        ) {
            int count = 1;
            try {
                count = new java.math.BigDecimal(
                    values.getOrDefault("BATTERY_COUNT", values.getOrDefault("Liczba baterii", "1"))
                ).intValueExact();
            } catch (Exception ignored) {}
            result.add(new Entry("Bateria / akumulator", Math.max(1, Math.min(1000, count))));
        }
        if (
            values
                .getOrDefault("CHARGER_INCLUDED", values.getOrDefault("Ładowarka w zestawie", ""))
                .equals("Tak")
        ) {
            result.add(new Entry("Ładowarka", 1));
        }
        if (
            values
                .getOrDefault("OWN_PACKAGING", values.getOrDefault("Własne opakowanie", ""))
                .equals("Tak")
        ) {
            result.add(new Entry("Opakowanie / walizka", 1));
        }
        String other = values.getOrDefault(
            "ACCESSORIES",
            values.getOrDefault("Pozostałe akcesoria / zawartość zestawu", "")
        );
        if (!other.isBlank()) {
            String name = "Akcesoria: " + other;
            result.add(new Entry(name.substring(0, Math.min(160, name.length())), 1));
        }
        return result;
    }

    /**
     * Obliczam sumę kontrolną lub skrót używany przez operację.
     * @param value wartość wejściowa do sprawdzenia lub przekształcenia ({@code String})
     * @return suma kontrolna lub skrót używany przez operację
     */
    public static String hash(String value) {
        try {
            return HexFormat.of().formatHex(
                MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))
            );
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * Stosuję zmianę kontroli zestawów narzędzi.
     * Zapytania obejmują tabele: inventory.asset_kit_items.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param asset egzemplarz narzędzia ({@code long})
     * @param checks lista kontrolna wyposażenia ({@code List<Check>})
     * @param comment uwagi do wykonywanej operacji ({@code String})
     * @param actor autor operacji ({@code long})
     * Nie zwracam wartości.
     */
    public static void apply(
        JdbcTemplate jdbc,
        long asset,
        List<Check> checks,
        String comment,
        long actor
    ) {
        var items = jdbc.queryForList(
            "SELECT id,name,expected_quantity,good_quantity,is_consumable FROM inventory.asset_kit_items WHERE asset_id=? ORDER BY id",
            asset
        );
        var selections = new HashMap<String, Integer>();
        for (var check : checks) {
            String key = check.itemId() == null ? "name:" + check.name() : "id:" + check.itemId();
            if (selections.putIfAbsent(key, check.goodQuantity()) != null) {
                throw bad("Element kontroli został powtórzony.");
            }
        }
        if (items.size() != checks.size()) {
            throw bad("Lista elementów zestawu zmieniła się. Wczytaj formularz ponownie.");
        }
        for (var item : items) {
            Integer quantity = selections.remove("id:" + item.get("id"));
            if (quantity == null) {
                quantity = selections.remove("name:" + item.get("name"));
            }
            if (
                quantity == null ||
                quantity < 0 ||
                quantity > ((Number) item.get("expected_quantity")).intValue()
            ) {
                throw bad(
                    "Kontrola nie odpowiada wyposażeniu urządzenia. Wczytaj ponownie lub przyjmij osobno z właściwego zamówienia."
                );
            }
            long id = ((Number) item.get("id")).longValue();
            String before = snapshot(jdbc, id);
            jdbc.update(
                "UPDATE inventory.asset_kit_items SET good_quantity=? WHERE id=?",
                quantity,
                id
            );
            String after = snapshot(jdbc, id);
            jdbc.update(
                "INSERT inventory.asset_kit_events(request_id,asset_id,item_id,action,performed_by,note,before_json,after_json,request_hash) VALUES(?,?,?,'INSPECT',?,?,?,?,?)",
                UUID.randomUUID().toString(),
                asset,
                id,
                actor,
                comment == null || comment.isBlank()
                    ? "Kontrola przy przyjęciu / zwrocie"
                    : comment,
                before,
                after,
                hash(before + after)
            );
        }
    }

    /**
     * Utrwalam lub odczytuję stan odniesienia potrzebny do porównania zmian.
     * Zapytania obejmują tabele: inventory.asset_kit_items.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param item przetwarzany element ({@code long})
     * @return tekst ustalony przez metodę dla kontroli zestawów narzędzi
     */
    private static String snapshot(JdbcTemplate jdbc, long item) {
        return jdbc.queryForObject(
            "SELECT(SELECT name,expected_quantity AS expectedQuantity,good_quantity AS goodQuantity,is_consumable AS consumable,serial_number AS serialNumber FROM inventory.asset_kit_items WHERE id=? FOR JSON PATH,WITHOUT_ARRAY_WRAPPER)",
            String.class,
            item
        );
    }

    /**
     * Zapisuję wpis kontroli zestawów narzędzi.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param request dane operacji opisane przez typ UUID ({@code UUID})
     * @param asset egzemplarz narzędzia ({@code long})
     * @param purpose cel wykonania operacji ({@code String})
     * @param actor autor operacji ({@code long})
     * @param comment uwagi do wykonywanej operacji ({@code String})
     * @param hash suma kontrolna danych ({@code String})
     * Nie zwracam wartości.
     */
    public static void record(
        JdbcTemplate jdbc,
        UUID request,
        long asset,
        String purpose,
        long actor,
        String comment,
        String hash
    ) {
        record(jdbc, request, asset, purpose, actor, comment, hash, null, null);
    }

    /**
     * Zapisuję wpis kontroli zestawów narzędzi.
     * Zapytania obejmują tabele: inventory.asset_kit_items.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param request dane operacji opisane przez typ UUID ({@code UUID})
     * @param asset egzemplarz narzędzia ({@code long})
     * @param purpose cel wykonania operacji ({@code String})
     * @param actor autor operacji ({@code long})
     * @param comment uwagi do wykonywanej operacji ({@code String})
     * @param hash suma kontrolna danych ({@code String})
     * @param assignment przypisanie pracownika lub narzędzia ({@code Long})
     * @param comparison porównanie wyposażenia wydanego i zwróconego ({@code String})
     * Nie zwracam wartości.
     */
    public static void record(
        JdbcTemplate jdbc,
        UUID request,
        long asset,
        String purpose,
        long actor,
        String comment,
        String hash,
        Long assignment,
        String comparison
    ) {
        jdbc.update(
            "INSERT inventory.asset_inspections(request_id,asset_id,purpose,performed_by,comment,checklist_json,request_hash,assignment_id,comparison_json) VALUES(?,?,?,?,?,(SELECT name,expected_quantity AS expectedQuantity,good_quantity AS goodQuantity FROM inventory.asset_kit_items WHERE asset_id=? ORDER BY id FOR JSON PATH),?,?,?)",
            request.toString(),
            asset,
            purpose,
            actor,
            comment,
            asset,
            hash,
            assignment,
            comparison
        );
    }

    /**
     * Przygotowuję odpowiedź błędu niepoprawnych danych wejściowych.
     * @param text tekst do przetworzenia ({@code String})
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private static ResponseStatusException bad(String text) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, text);
    }
}
