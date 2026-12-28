package pl.uiwms.shared.api;

import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/system")
public class SystemController {

    private final String revision, sourceDirty;

    /**
     * Przygotowuję obiekt SystemController z przekazanych danych i zależności.
     * @param revision identyfikator wersji lub rewizji ({@code String})
     * @param sourceDirty informacja o niezatwierdzonych zmianach w źródłach obrazu ({@code String})
     */
    public SystemController(
        @Value("${APP_BUILD_REVISION:unknown}") String revision,
        @Value("${APP_BUILD_DIRTY:unknown}") String sourceDirty
    ) {
        this.revision = revision;
        this.sourceDirty = sourceDirty;
    }

    /**
     * Udostępniam wersję i podstawowe informacje o systemie.
     * @return wynik operacji w postaci SystemInfo
     */
    @GetMapping("/info")
    public SystemInfo info() {
        return new SystemInfo(
            "Unofficial Internal Warehouse Management System",
            "0.1.0",
            List.of(
                "warehouse",
                "communication",
                "dashboard",
                "calendar",
                "invoices",
                "administration"
            ),
            revision,
            sourceDirty
        );
    }

    public record SystemInfo(
        String name,
        String version,
        List<String> modules,
        String revision,
        String sourceDirty
    ) {}
}
