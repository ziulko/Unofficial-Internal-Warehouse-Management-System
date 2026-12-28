package pl.uiwms.inventory;

import java.math.BigDecimal;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class OrderCatalog {

    private final JdbcTemplate jdbc;

    /**
     * Przygotowuję obiekt OrderCatalog z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     */
    public OrderCatalog(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Quote(String description, BigDecimal factor, String snapshot) {}

    /**
     * Sprawdzam produkt, kategorię zakupów, jednostkę i precyzję ilości oraz przygotowuję przelicznik i migawkę wariantu do zamówienia.
     * Zapytania obejmują tabele: inventory.products, inventory.categories, inventory.product_units, inventory.units oraz powiązane dane.
     * @param id identyfikator zasobu objętego operacją katalogu zamówień ({@code long})
     * @param unit jednostka miary ({@code long})
     * @param category identyfikator kategorii ({@code long})
     * @param quantity ilość produktu lub elementu zestawu ({@code BigDecimal})
     * @return Quote zawierający etykietę produktu, mnożnik jednostki zakupowej na bazową oraz migawkę JSON wariantu
     */
    public Quote quote(long id, long unit, long category, BigDecimal quantity) {
        var rows = jdbc.queryForList(
            "SELECT p.*,c.purchasing_category_id FROM inventory.products p WITH(UPDLOCK,HOLDLOCK) JOIN inventory.categories c ON c.id=p.category_id WHERE p.id=? AND p.is_active=1 AND c.is_active=1",
            id
        );
        if (rows.isEmpty()) {
            throw bad("Wybierz aktywny produkt z katalogu.");
        }
        var p = rows.getFirst();
        if (
            p.get("purchasing_category_id") == null ||
            ((Number) p.get("purchasing_category_id")).longValue() != category
        ) {
            throw bad("Produkt nie należy do wybranej kategorii zakupów.");
        }
        var units = jdbc.queryForList(
            "SELECT pu.base_quantity,u.decimal_places FROM inventory.product_units pu JOIN inventory.units u ON u.id=pu.unit_id WHERE pu.product_id=? AND pu.unit_id=? AND u.is_active=1",
            id,
            unit
        );
        BigDecimal factor;
        int decimals;
        if (units.isEmpty()) {
            if (((Number) p.get("base_unit_id")).longValue() != unit) {
                throw bad("Jednostka nie ma przelicznika dla wybranego produktu.");
            }
            factor = BigDecimal.ONE;
            decimals = jdbc.queryForObject(
                "SELECT decimal_places FROM inventory.units WHERE id=? AND is_active=1",
                Integer.class,
                unit
            );
        } else {
            factor = (BigDecimal) units.getFirst().get("base_quantity");
            decimals = ((Number) units.getFirst().get("decimal_places")).intValue();
        }
        if (quantity.stripTrailingZeros().scale() > decimals) {
            throw bad("Ilość nie odpowiada dokładności jednostki zakupowej.");
        }
        BigDecimal base = quantity.multiply(factor);
        int baseDecimals = jdbc.queryForObject(
            "SELECT decimal_places FROM inventory.units WHERE id=?",
            Integer.class,
            p.get("base_unit_id")
        );
        if (
            base.stripTrailingZeros().scale() > baseDecimals || base.precision() - base.scale() > 13
        ) {
            throw bad(
                "Ilość po przeliczeniu nie odpowiada jednostce magazynowej lub przekracza zakres."
            );
        }
        String snapshot = jdbc.queryForObject(
            "SELECT(SELECT p.sku,p.name,p.family_name AS family,p.brand,u.name AS purchaseUnit,(SELECT name FROM inventory.units WHERE id=p.base_unit_id) AS baseUnit,? AS baseQuantityPerUnit,JSON_QUERY((SELECT a.code,a.name,COALESCE(pa.text_value,CONVERT(nvarchar(50),pa.number_value),CASE WHEN pa.boolean_value=1 THEN N'Tak' WHEN pa.boolean_value=0 THEN N'Nie' END,o.label) AS value FROM inventory.product_attributes pa JOIN inventory.attribute_definitions a ON a.id=pa.attribute_id LEFT JOIN inventory.attribute_options o ON o.id=pa.option_id WHERE pa.product_id=p.id FOR JSON PATH)) AS attributes FROM inventory.products p JOIN inventory.units u ON u.id=? WHERE p.id=? FOR JSON PATH,WITHOUT_ARRAY_WRAPPER)",
            String.class,
            factor,
            unit,
            id
        );
        return new Quote(p.get("name") + " [" + p.get("sku") + "]", factor, snapshot);
    }

    /**
     * Przygotowuję odpowiedź błędu niepoprawnych danych wejściowych.
     * @param text tekst do przetworzenia ({@code String})
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private ResponseStatusException bad(String text) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, text);
    }
}
