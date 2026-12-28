package pl.uiwms.governance;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/** Shared operational diagnostics, driven by the module capability catalog. */
@Service
public class ConfigurationHealth {

    private final JdbcTemplate jdbc;

    /**
     * Przygotowuję obiekt ConfigurationHealth z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     */
    public ConfigurationHealth(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Warning(
        String code,
        long departmentId,
        String department,
        String permission,
        String message
    ) {}

    /**
     * Obsługuję dane działu w zakresie wykonywanej operacji.
     * Zapytania obejmują tabele: org.departments, org.department_permission_pool, iam.permission_catalog, iam.modules oraz powiązane dane.
     * @param department dział objęty operacją ({@code long})
     * @return kolekcja wyników dotyczących ostrzeżeń konfiguracji
     */
    public List<Warning> department(long department) {
        return jdbc.query(
            """
            SELECT d.id,d.name,pc.permission_code,pc.label FROM org.departments d
            JOIN org.department_permission_pool pool ON pool.department_id=d.id AND pool.is_enabled=1
            JOIN iam.permission_catalog pc ON pc.permission_code=pool.permission_code AND pc.is_delegable=1 AND pc.is_implemented=1 AND pc.monitor_position_coverage=1
            JOIN iam.modules m ON m.code=pc.module_code AND m.is_implemented=1 AND m.is_active=1
            WHERE d.id=? AND d.is_active=1 AND NOT EXISTS(SELECT 1 FROM org.positions p JOIN org.position_permissions pp ON pp.position_id=p.id AND pp.department_id=p.department_id
              WHERE p.department_id=d.id AND p.is_active=1 AND pp.permission_code=pc.permission_code AND pp.effect='ALLOW')
            ORDER BY pc.label
            """,
            (rs, n) ->
                new Warning(
                    "NO_POSITION_COVERAGE",
                    rs.getLong("id"),
                    rs.getString("name"),
                    rs.getString("permission_code"),
                    "Dział " +
                        rs.getString("name") +
                        ": żadne aktywne stanowisko nie ma przywileju „" +
                        rs.getString("label") +
                        "”. Sprawdź stanowiska i pulę uprawnień."
                ),
            department
        );
    }
}
