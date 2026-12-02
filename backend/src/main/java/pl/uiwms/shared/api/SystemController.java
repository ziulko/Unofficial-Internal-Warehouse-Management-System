package pl.uiwms.shared.api;

import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/system")
public class SystemController {
    @GetMapping("/info")
    public SystemInfo info() {
        return new SystemInfo("Unofficial Internal Warehouse Management System", "0.1.0",
            List.of("warehouse", "communication", "dashboard", "calendar", "invoices", "administration"));
    }

    public record SystemInfo(String name, String version, List<String> modules) {}
}
