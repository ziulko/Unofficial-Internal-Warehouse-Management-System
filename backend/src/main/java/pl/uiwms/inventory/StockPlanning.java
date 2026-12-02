package pl.uiwms.inventory;

import java.math.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class StockPlanning {
 private final JdbcTemplate jdbc;
 public StockPlanning(JdbcTemplate jdbc){this.jdbc=jdbc;}
 public List<Map<String,Object>> metrics(long warehouse){return jdbc.queryForList("""
  SELECT p.id,p.sku,p.name,p.is_active AS active,p.category_id AS categoryId,u.name AS unit,p.base_unit_id AS baseUnitId,
   s.minimum_quantity AS minimum,s.target_quantity AS target,s.version AS policyVersionBytes,
   CASE WHEN p.tracking_mode='SERIAL' THEN COALESCE(a.quantity,0) ELSE COALESCE(b.quantity,0) END AS warehouseQuantity,
   COALESCE(o.quantity,0) AS incoming
  FROM inventory.products p JOIN inventory.units u ON u.id=p.base_unit_id
  LEFT JOIN inventory.stock_policies s ON s.product_id=p.id AND s.warehouse_id=?
  OUTER APPLY(SELECT SUM(sb.quantity) AS quantity FROM inventory.stock_balances sb JOIN inventory.locations l ON l.id=sb.location_id WHERE sb.product_id=p.id AND l.warehouse_id=?) b
  OUTER APPLY(SELECT COUNT_BIG(*) AS quantity FROM inventory.assets aa JOIN inventory.locations l ON l.id=aa.location_id WHERE aa.product_id=p.id AND aa.status='AVAILABLE' AND l.warehouse_id=?) a
  OUTER APPLY(SELECT SUM((ol.quantity-ol.received_quantity)*ol.base_quantity_per_unit) AS quantity FROM purchasing.order_lines ol JOIN purchasing.orders po ON po.id=ol.order_id JOIN inventory.warehouses w ON w.id=? WHERE ol.product_id=p.id AND po.status IN('SUBMITTED','APPROVED','ORDERED') AND po.destination_warehouse_id=w.id) o
  """,warehouse,warehouse,warehouse,warehouse).stream().map(row->{Object bytes=row.remove("policyVersionBytes");row.put("policyVersion",bytes==null?null:HexFormat.of().formatHex((byte[])bytes));BigDecimal available=new BigDecimal(row.get("warehouseQuantity").toString()),incoming=new BigDecimal(row.get("incoming").toString()),minimum=(BigDecimal)row.get("minimum"),target=(BigDecimal)row.get("target");row.put("lowStock",minimum!=null&&minimum.signum()>0&&available.compareTo(minimum)<=0);row.put("suggested",target==null?BigDecimal.ZERO:target.subtract(available).subtract(incoming).max(BigDecimal.ZERO));return row;}).toList();}
 public Map<String,Object> metric(long warehouse,long product){return metrics(warehouse).stream().filter(m->((Number)m.get("id")).longValue()==product).findFirst().orElseThrow();}
}
