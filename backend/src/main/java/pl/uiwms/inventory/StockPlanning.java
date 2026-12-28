package pl.uiwms.inventory;

import java.math.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class StockPlanning {

    private final JdbcTemplate jdbc;

    /**
     * Przygotowuję obiekt StockPlanning z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     */
    public StockPlanning(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Wyliczam stan produktów, dostawy w toku, ostrzeżenie o minimum i sugerowane uzupełnienie do celu osobno dla wybranej hali.
     * Zapytania obejmują tabele: inventory.products, inventory.units, inventory.stock_policies, inventory.stock_balances oraz powiązane dane.
     * @param warehouse hala magazynowa ({@code long})
     * @return lista produktów z ilością dostępną i zamówioną, polityką zapasu, lowStock przy ilości nie większej niż minimum i suggested nie mniejszym od zera
     */
    public List<Map<String, Object>> metrics(long warehouse) {
        return jdbc
            .queryForList(
                """
                SELECT p.id,p.sku,p.name,p.is_active AS active,p.category_id AS categoryId,u.name AS unit,p.base_unit_id AS baseUnitId,
                 s.minimum_quantity AS minimum,s.target_quantity AS target,s.version AS policyVersionBytes,
                 CASE WHEN p.tracking_mode='SERIAL' THEN COALESCE(a.quantity,0) ELSE COALESCE(b.quantity,0) END AS warehouseQuantity,
                 COALESCE(o.quantity,0) AS incoming
                FROM inventory.products p JOIN inventory.units u ON u.id=p.base_unit_id
                LEFT JOIN inventory.stock_policies s ON s.product_id=p.id AND s.warehouse_id=?
                OUTER APPLY(SELECT SUM(sb.quantity) AS quantity FROM inventory.stock_balances sb JOIN inventory.locations l ON l.id=sb.location_id WHERE sb.product_id=p.id AND l.warehouse_id=?) b
                OUTER APPLY(SELECT COUNT_BIG(*) AS quantity FROM inventory.assets aa JOIN inventory.locations l ON l.id=aa.location_id WHERE aa.product_id=p.id AND aa.status='AVAILABLE' AND l.warehouse_id=?) a
                OUTER APPLY(SELECT SUM((ol.quantity-ol.received_quantity)*ol.base_quantity_per_unit) AS quantity FROM purchasing.order_lines ol JOIN purchasing.orders po ON po.id=ol.order_id JOIN inventory.warehouses w ON w.id=? WHERE ol.product_id=p.id AND po.status IN('SUBMITTED','APPROVED','ORDERED') AND po.destination_warehouse_id=w.id) o
                """,
                warehouse,
                warehouse,
                warehouse,
                warehouse
            )
            .stream()
            .map(row -> {
                Object bytes = row.remove("policyVersionBytes");
                row.put(
                    "policyVersion",
                    bytes == null ? null : HexFormat.of().formatHex((byte[]) bytes)
                );
                BigDecimal available = new BigDecimal(row.get("warehouseQuantity").toString()),
                    incoming = new BigDecimal(row.get("incoming").toString()),
                    minimum = (BigDecimal) row.get("minimum"),
                    target = (BigDecimal) row.get("target");
                row.put(
                    "lowStock",
                    minimum != null && minimum.signum() > 0 && available.compareTo(minimum) <= 0
                );
                row.put(
                    "suggested",
                    target == null
                        ? BigDecimal.ZERO
                        : target.subtract(available).subtract(incoming).max(BigDecimal.ZERO)
                );
                return row;
            })
            .toList();
    }

    /**
     * Wybieram metryki jednego produktu z wyliczeń dla hali; brak produktu kończy się wyjątkiem.
     * @param warehouse hala magazynowa ({@code long})
     * @param product identyfikator lub dane produktu ({@code long})
     * @return mapa metryk produktu o podanym id w wybranej hali
     */
    public Map<String, Object> metric(long warehouse, long product) {
        return metrics(warehouse)
            .stream()
            .filter(m -> ((Number) m.get("id")).longValue() == product)
            .findFirst()
            .orElseThrow();
    }
}
