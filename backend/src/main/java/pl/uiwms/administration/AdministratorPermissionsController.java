package pl.uiwms.administration;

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

@RestController
@RequestMapping("/api/v1/administration/account-permissions")
public class AdministratorPermissionsController {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;
    private static final List<String> CODES = List.of(
        "hr.create",
        "hr.manage",
        "compensation.manage",
        "credentials.reset",
        "hr.read",
        "compensation.read",
        "accounts.create",
        "backups.read",
        "backups.create",
        "backups.restore",
        "backups.configure",
        "maintenance.access"
    );

    /**
     * Przygotowuję obiekt AdministratorPermissionsController z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     */
    public AdministratorPermissionsController(JdbcTemplate jdbc, CurrentAccess access) {
        this.jdbc = jdbc;
        this.access = access;
    }

    public record Input(
        @NotNull @PositiveOrZero Long expectedVersion,
        @NotNull Boolean canCreateEmployees,
        @NotNull Boolean canEditEmployees,
        @NotNull Boolean canManageCompensation,
        @NotNull Boolean canResetPasswords,
        @NotNull Boolean canReadEmployees,
        @NotNull Boolean canReadCompensation,
        @NotNull Boolean canCreateAccounts,
        Boolean canReadBackups,
        Boolean canCreateBackups,
        Boolean canRestoreBackups,
        Boolean canConfigureBackups,
        Boolean canAccessMaintenance
    ) {}

    /**
     * Sprawdzam, czy operację wykonuje właściciel firmy.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return profil sesji ze sprawdzonym zakresem dostępu
     */
    private CurrentAccess.SessionUser owner(Authentication auth) {
        var actor = access.user(auth);
        if (!actor.role().equals("OWNER")) {
            throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "Uprawnienia administratorów ustala właściciel."
            );
        }
        return actor;
    }

    /**
     * Przekształcam wiersz danych uprawnień administratorów.
     * Zapytania obejmują tabele: iam.users, iam.credentials, iam.user_roles, iam.roles oraz powiązane dane.
     * @param id identyfikator zasobu objętego operacją uprawnień administratorów ({@code long})
     * @return dane operacji uprawnień administratorów przeznaczone do odpowiedzi API
     */
    private Map<String, Object> row(long id) {
        var rows = jdbc.queryForList(
            """
            SELECT u.id,u.username,u.display_name AS displayName,u.is_enabled AS enabled,c.security_version AS version,
             iam.has_permission(u.id,'hr.create',NULL) AS canCreateEmployees,iam.has_permission(u.id,'hr.manage',NULL) AS canEditEmployees,
             iam.has_permission(u.id,'compensation.manage',NULL) AS canManageCompensation,iam.has_permission(u.id,'credentials.reset',NULL) AS canResetPasswords,
             iam.has_permission(u.id,'hr.read',NULL) AS canReadEmployees,iam.has_permission(u.id,'compensation.read',NULL) AS canReadCompensation,
             iam.has_permission(u.id,'accounts.create',NULL) AS canCreateAccounts,
             iam.has_permission(u.id,'backups.read',NULL) AS canReadBackups,iam.has_permission(u.id,'backups.create',NULL) AS canCreateBackups,
             iam.has_permission(u.id,'backups.restore',NULL) AS canRestoreBackups,iam.has_permission(u.id,'backups.configure',NULL) AS canConfigureBackups,
             iam.has_permission(u.id,'maintenance.access',NULL) AS canAccessMaintenance
            FROM iam.users u JOIN iam.credentials c ON c.user_id=u.id WHERE u.id=?
            AND EXISTS(SELECT 1 FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND ur.department_id IS NULL AND r.code='ADMIN')
            AND NOT EXISTS(SELECT 1 FROM iam.company_owner WHERE user_id=u.id)
            """,
            id
        );
        if (rows.isEmpty()) {
            throw new ResponseStatusException(
                HttpStatus.NOT_FOUND,
                "Nie znaleziono konta administratora."
            );
        }
        return rows.getFirst();
    }

    /**
     * Odczytuję listę uprawnień administratorów.
     * Zapytania obejmują tabele: iam.users, iam.user_roles, iam.roles, iam.company_owner.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return kolekcja wyników dotyczących uprawnień administratorów
     */
    @GetMapping
    public Object list(Authentication auth) {
        owner(auth);
        return jdbc
            .queryForList(
                "SELECT u.id FROM iam.users u WHERE EXISTS(SELECT 1 FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND ur.department_id IS NULL AND r.code='ADMIN') AND NOT EXISTS(SELECT 1 FROM iam.company_owner WHERE user_id=u.id) ORDER BY u.display_name,u.id",
                Long.class
            )
            .stream()
            .map(this::row)
            .toList();
    }

    /**
     * Zapisuję zmiany uprawnień administratorów.
     * Zapytania obejmują tabele: iam.company_owner, iam.credentials.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją uprawnień administratorów ({@code long})
     * @param input dane operacji opisane przez typ Input ({@code Input})
     * @return dane operacji uprawnień administratorów przeznaczone do odpowiedzi API
     */
    @PostMapping("/{id}")
    @Transactional
    public Object save(
        Authentication auth,
        @PathVariable long id,
        @Valid @RequestBody Input input
    ) {
        var actor = owner(auth);
        jdbc.queryForList(
            "SELECT user_id FROM iam.company_owner WITH(HOLDLOCK) WHERE user_id=?",
            actor.id()
        );
        owner(auth);
        var versions = jdbc.queryForList(
            "SELECT security_version FROM iam.credentials WITH(UPDLOCK,HOLDLOCK) WHERE user_id=?",
            Long.class,
            id
        );
        if (versions.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        var before = row(id);
        if (!Boolean.TRUE.equals(before.get("enabled"))) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Konto jest wyłączone. Najpierw przywróć jego aktywność."
            );
        }
        if (!versions.getFirst().equals(input.expectedVersion())) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Uprawnienia konta zmieniły się. Odśwież panel przed zapisem."
            );
        }
        List<Boolean> flags = List.of(
            input.canCreateEmployees(),
            input.canEditEmployees(),
            input.canManageCompensation(),
            input.canResetPasswords(),
            input.canReadEmployees(),
            input.canReadCompensation(),
            input.canCreateAccounts(),
            Boolean.TRUE.equals(input.canReadBackups()),
            Boolean.TRUE.equals(input.canCreateBackups()),
            Boolean.TRUE.equals(input.canRestoreBackups()),
            Boolean.TRUE.equals(input.canConfigureBackups()),
            Boolean.TRUE.equals(input.canAccessMaintenance())
        );
        for (int n = 0; n < CODES.size(); n++) {
            String code = CODES.get(n);
            jdbc.update(
                "DELETE iam.user_permission_overrides WHERE user_id=? AND department_id IS NULL AND permission_code=?",
                id,
                code
            );
            if (n >= 7 ? flags.get(n) : !flags.get(n)) {
                jdbc.update(
                    "INSERT iam.user_permission_overrides(user_id,permission_code,effect,reason,assigned_by) VALUES(?,?,?,N'Decyzja właściciela w panelu uprawnień kont',?)",
                    id,
                    code,
                    flags.get(n) ? "ALLOW" : "DENY",
                    actor.id()
                );
            }
        }
        jdbc.update(
            "UPDATE iam.credentials SET security_version=security_version+1 WHERE user_id=?",
            id
        );
        var after = row(id);
        String details = "{\"before\":" + json(before) + ",\"after\":" + json(after) + "}";
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) VALUES(?,'access.owner.update','user',?,?)",
            actor.id(),
            Long.toString(id),
            details
        );
        return after;
    }

    /**
     * Przekształcam dane do postaci JSON wymaganej przez operację.
     * @param value wartość wejściowa do sprawdzenia lub przekształcenia ({@code Map<String, Object>})
     * @return tekst ustalony przez metodę dla uprawnień administratorów
     */
    private String json(Map<String, Object> value) {
        var fields = new ArrayList<String>();
        for (String key : List.of(
            "canCreateEmployees",
            "canEditEmployees",
            "canManageCompensation",
            "canResetPasswords",
            "canReadEmployees",
            "canReadCompensation",
            "canCreateAccounts",
            "canReadBackups",
            "canCreateBackups",
            "canRestoreBackups",
            "canConfigureBackups",
            "canAccessMaintenance"
        )) {
            fields.add("\"" + key + "\":" + value.get(key));
        }
        return "{" + String.join(",", fields) + "}";
    }
}
