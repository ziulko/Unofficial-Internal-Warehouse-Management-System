package pl.uiwms.operations;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.Map;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
public class OperationsController {

    private final OperationsService operations;

    /**
     * Przygotowuję obiekt OperationsController z przekazanych danych i zależności.
     * @param operations serwis kopii, aktualizacji i przerwy technicznej ({@code OperationsService})
     */
    public OperationsController(OperationsService operations) {
        this.operations = operations;
    }

    public record Command(
        @NotNull @Pattern(regexp = "create|validate|restore") String type,
        String archiveId,
        @NotBlank @Size(max = 200) String password,
        @NotBlank String confirmation
    ) {}

    public record Settings(
        Map<String, Object> settings,
        @NotBlank @Size(max = 200) String password,
        @PositiveOrZero long expectedVersion
    ) {}

    /**
     * Odczytuję lub ustawiam stan przerwy technicznej.
     * @return dane operacji kopii i przerwy technicznej przeznaczone do odpowiedzi API
     */
    @GetMapping("/system/maintenance")
    public Object maintenance() {
        return operations.publicStatus();
    }

    /**
     * Odczytuję dane i dostępne akcje panelu administracyjnego.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji kopii i przerwy technicznej przeznaczone do odpowiedzi API
     */
    @GetMapping("/operations")
    public Object panel(Authentication auth) {
        return operations.panel(auth);
    }

    /**
     * Zlecam agentowi utworzenie, walidację lub odtworzenie kopii po kontroli uprawnień, hasła i tekstu potwierdzenia.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Command ({@code Command})
     * @return dane operacji kopii i przerwy technicznej przeznaczone do odpowiedzi API
     */
    @PostMapping("/operations/jobs")
    public Object job(Authentication auth, @Valid @RequestBody Command input) {
        return operations.enqueue(
            auth,
            input.type(),
            input.archiveId(),
            input.password(),
            input.confirmation()
        );
    }

    /**
     * Odczytuję lub zapisuję ustawienia kopii i przerwy technicznej.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Settings ({@code Settings})
     * @return dane operacji kopii i przerwy technicznej przeznaczone do odpowiedzi API
     */
    @PostMapping("/operations/settings")
    public Object settings(Authentication auth, @Valid @RequestBody Settings input) {
        return operations.settings(
            auth,
            input.settings() == null ? Map.of() : input.settings(),
            input.password(),
            input.expectedVersion(),
            false
        );
    }

    /**
     * Odkładam najbliższy termin kopii zgodnie z zasadami harmonogramu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Settings ({@code Settings})
     * @return dane operacji kopii i przerwy technicznej przeznaczone do odpowiedzi API
     */
    @PostMapping("/operations/defer")
    public Object defer(Authentication auth, @Valid @RequestBody Settings input) {
        return operations.settings(auth, Map.of(), input.password(), input.expectedVersion(), true);
    }

    /**
     * Odczytuję stan porównania wersji i konfigurację aktualizacji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji kopii i przerwy technicznej przeznaczone do odpowiedzi API
     */
    @GetMapping("/operations/updates")
    public Object updates(Authentication auth) {
        operations.require(auth, "backups.read");
        return operations.read(
            "updates.json",
            Map.of(
                "mode",
                "scaffold",
                "installationAvailable",
                false,
                "status",
                "not_checked",
                "branchComparison",
                "unknown",
                "releaseComparison",
                "unknown"
            )
        );
    }

    /**
     * Zlecam agentowi sprawdzenie dostępnej wersji systemu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji kopii i przerwy technicznej przeznaczone do odpowiedzi API
     */
    @PostMapping("/operations/updates/check")
    public Object checkUpdates(Authentication auth) {
        var user = operations.require(auth, "backups.read");
        operations.write(
            "update-check.request.json",
            Map.of("requestedBy", user.id(), "requestedAt", java.time.Instant.now().toString())
        );
        return Map.of("status", "queued");
    }

    /**
     * Sprawdzam uprawnienia i odrzucam instalację aktualizacji jako niezaimplementowaną, zwracając HTTP 501.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return brak poprawnego wyniku; zgłaszam brak implementacji operacji
     */
    @PostMapping("/operations/updates/install")
    public Object installUpdate(Authentication auth) {
        operations.require(auth, "backups.configure");
        throw new org.springframework.web.server.ResponseStatusException(
            org.springframework.http.HttpStatus.NOT_IMPLEMENTED,
            "Instalacja aktualizacji pozostaje nieaktywna w wersji szkieletowej."
        );
    }
}
