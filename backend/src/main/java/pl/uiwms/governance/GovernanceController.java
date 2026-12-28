package pl.uiwms.governance;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.identity.CurrentAccess;

@RestController
@RequestMapping("/api/v1/governance")
public class GovernanceController {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;
    private final ConfigurationHealth health;

    /**
     * Przygotowuję obiekt GovernanceController z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param health serwis diagnostyki konfiguracji i brakujących uprawnień ({@code ConfigurationHealth})
     */
    public GovernanceController(
        JdbcTemplate jdbc,
        CurrentAccess access,
        ConfigurationHealth health
    ) {
        this.jdbc = jdbc;
        this.access = access;
        this.health = health;
    }

    public record ModuleInput(
        @NotBlank @Pattern(regexp = "[a-z][a-z0-9_]{1,35}") String code,
        @NotBlank @Size(max = 160) String name
    ) {}

    public record PermissionInput(
        @NotBlank @Pattern(regexp = "custom\\.[a-z][a-z0-9_]{1,35}") String moduleCode,
        @NotBlank @Pattern(regexp = "[a-z][a-z0-9_]{1,35}") String action,
        @NotBlank @Size(max = 200) String label
    ) {}

    public record PoolEntry(@NotBlank String code, boolean enabled, boolean delegateToHeads) {}

    public record PoolInput(
        @PositiveOrZero long expectedRevision,
        @NotNull @Size(max = 200) List<@Valid PoolEntry> entries
    ) {}

    public record CategoryInput(
        @NotBlank @Pattern(regexp = "[A-Z][A-Z0-9_]{1,59}") String code,
        @NotBlank @Size(max = 160) String name
    ) {}

    public record RuleInput(
        @Positive long departmentId,
        @Positive long categoryId,
        @DecimalMin("0.0001") @Digits(integer = 15, fraction = 4) BigDecimal maxAmount,
        boolean active,
        @NotNull @Size(min = 1, max = 100) List<@Positive Long> approverIds,
        String expectedVersion
    ) {}

    /**
     * Sprawdzam wymagany zakres zarządzania przed wykonaniem operacji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return liczba lub identyfikator ustalony przez metodę
     */
    private long manage(Authentication auth) {
        var user = access.user(auth);
        if (
            !user.canManageAccess() ||
            !Boolean.TRUE.equals(
                jdbc.queryForObject(
                    "SELECT iam.has_permission(?,'system.manage',NULL)",
                    Boolean.class,
                    user.id()
                )
            )
        ) {
            throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "Wymagany pełny dostęp do konfiguracji uprawnień."
            );
        }
        return user.id();
    }

    /**
     * Zapisuję autora i szczegóły zmiany w historii operacji.
     * Zapytania obejmują tabele: org.department_permission_pool, purchasing.rule_approvers, purchasing.order_rules, iam.permission_catalog oraz powiązane dane.
     * @param actor autor operacji ({@code long})
     * @param action rodzaj akcji do wykonania ({@code String})
     * @param entity typ zasobu objętego zmianą ({@code String})
     * Nie zwracam wartości.
     */
    private void audit(long actor, String action, String entity) {
        String snapshot = switch (action) {
            case "department.pool.save" -> "SELECT department_id,permission_code,is_enabled,delegate_to_heads FROM org.department_permission_pool WHERE department_id=TRY_CONVERT(bigint,?) FOR JSON PATH";
            case "order.rule.save" -> "SELECT r.id,r.department_id,r.category_id,r.max_amount,r.is_active,JSON_QUERY((SELECT user_id FROM purchasing.rule_approvers a WHERE a.rule_id=r.id FOR JSON PATH)) AS approvers FROM purchasing.order_rules r WHERE r.id=TRY_CONVERT(bigint,?) FOR JSON PATH";
            case "permission.register" -> "SELECT permission_code,module_code,label,is_delegable,is_implemented FROM iam.permission_catalog WHERE permission_code=? FOR JSON PATH";
            case "module.register" -> "SELECT code,name,is_implemented,is_active FROM iam.modules WHERE code=? FOR JSON PATH";
            default -> "SELECT id,code,name,is_active FROM purchasing.categories WHERE code=? FOR JSON PATH";
        };
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) SELECT ?,?,'governance',?,(" +
                snapshot +
                ")",
            actor,
            action,
            entity,
            entity
        );
    }

    /**
     * Przygotowuję odpowiedź błędu niepoprawnych danych wejściowych.
     * @param text tekst do przetworzenia ({@code String})
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private ResponseStatusException bad(String text) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, text);
    }

    /**
     * Odczytuję konfigurację modułów, uprawnień i zasad działania.
     * Zapytania obejmują tabele: org.departments, iam.modules, iam.permission_catalog, org.department_policy_state oraz powiązane dane.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji katalogu uprawnień i zasad zamówień przeznaczone do odpowiedzi API
     */
    @GetMapping
    public Map<String, Object> configuration(Authentication auth) {
        manage(auth);
        return Map.of(
            "warnings",
            jdbc
                .queryForList("SELECT id FROM org.departments WHERE is_active=1", Long.class)
                .stream()
                .flatMap(id -> health.department(id).stream())
                .toList(),
            "modules",
            jdbc.queryForList(
                "SELECT code,name,is_implemented AS implemented,is_active AS active FROM iam.modules ORDER BY name"
            ),
            "permissions",
            jdbc.queryForList(
                "SELECT pc.permission_code AS code,pc.module_code AS moduleCode,pc.label,pc.is_delegable AS delegable,pc.is_implemented AS implemented FROM iam.permission_catalog pc ORDER BY pc.module_code,pc.label"
            ),
            "departments",
            jdbc.queryForList(
                "SELECT d.id,d.name,COALESCE(s.revision,0) AS revision FROM org.departments d LEFT JOIN org.department_policy_state s ON s.department_id=d.id WHERE d.is_active=1 ORDER BY d.name"
            ),
            "pools",
            jdbc.queryForList(
                "SELECT department_id AS departmentId,permission_code AS code,is_enabled AS enabled,delegate_to_heads AS delegateToHeads FROM org.department_permission_pool"
            ),
            "categories",
            jdbc.queryForList(
                "SELECT id,code,name FROM purchasing.categories WHERE is_active=1 ORDER BY name"
            ),
            "approvers",
            jdbc.queryForList(
                "SELECT id,display_name AS name,username FROM iam.users WHERE purchasing.is_current_accountant(id)=1 ORDER BY display_name"
            ),
            "rules",
            jdbc.queryForList(
                "SELECT r.id,r.department_id AS departmentId,r.category_id AS categoryId,r.max_amount AS maxAmount,r.is_active AS active,CONVERT(varchar(16),r.version,2) AS version FROM purchasing.order_rules r"
            ),
            "ruleApprovers",
            jdbc.queryForList(
                "SELECT rule_id AS ruleId,user_id AS userId FROM purchasing.rule_approvers"
            )
        );
    }

    /**
     * Zapisuję definicję modułu w katalogu konfiguracji.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ ModuleInput ({@code ModuleInput})
     * Nie zwracam wartości.
     */
    @PostMapping("/modules")
    @Transactional
    public void module(Authentication auth, @Valid @RequestBody ModuleInput input) {
        long actor = manage(auth);
        jdbc.update(
            "INSERT iam.modules(code,name,is_implemented) VALUES (?,?,0)",
            "custom." + input.code(),
            input.name().strip()
        );
        audit(actor, "module.register", "custom." + input.code());
    }

    /**
     * Rejestruję niewdrożone prawo w planowanym module i audycie; jego obsługę musi później aktywować migracja.
     * Zapytania obejmują tabele: iam.modules.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ PermissionInput ({@code PermissionInput})
     * Nie zwracam wartości.
     */
    @PostMapping("/permissions")
    @Transactional
    public void permission(Authentication auth, @Valid @RequestBody PermissionInput input) {
        long actor = manage(auth);
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM iam.modules WHERE code=? AND is_implemented=0",
                Integer.class,
                input.moduleCode()
            ) != 1
        ) {
            throw bad(
                "Nowe prawa można opisać w planowanym module. Aktywację obsługi wykonuje migracja modułu."
            );
        }
        String code = input.moduleCode() + "." + input.action();
        jdbc.update(
            "INSERT iam.permissions(code,description) VALUES (?,?)",
            code,
            input.label().strip()
        );
        jdbc.update(
            "INSERT iam.permission_catalog(permission_code,module_code,label,is_delegable,is_implemented) VALUES (?,?,?,1,0)",
            code,
            input.moduleCode(),
            input.label().strip()
        );
        audit(actor, "permission.register", code);
    }

    /**
     * Zapisuję dozwolone prawa i delegowanie w puli działu po sprawdzeniu rewizji, katalogu i aktywności modułów.
     * Zapytania obejmują tabele: org.departments, org.department_policy_state, iam.permission_catalog, iam.modules oraz powiązane dane.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param dept identyfikator lub dane działu ({@code long})
     * @param input dane operacji opisane przez typ PoolInput ({@code PoolInput})
     * Nie zwracam wartości.
     */
    @PostMapping("/pools/{dept}")
    @Transactional
    public void pool(
        Authentication auth,
        @PathVariable long dept,
        @Valid @RequestBody PoolInput input
    ) {
        long actor = manage(auth);
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM org.departments WHERE id=? AND is_active=1",
                Integer.class,
                dept
            ) != 1
        ) {
            throw bad("Wybierz aktywny dział.");
        }
        jdbc.update(
            "IF NOT EXISTS(SELECT 1 FROM org.department_policy_state WITH(UPDLOCK,HOLDLOCK) WHERE department_id=?) INSERT org.department_policy_state(department_id) VALUES (?)",
            dept,
            dept
        );
        long revision = jdbc.queryForObject(
            "SELECT revision FROM org.department_policy_state WITH(UPDLOCK,HOLDLOCK) WHERE department_id=?",
            Long.class,
            dept
        );
        if (revision != input.expectedRevision()) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Pula została zmieniona. Odśwież konfigurację."
            );
        }
        var seen = new HashSet<String>();
        for (var entry : input.entries()) {
            if (!seen.add(entry.code())) {
                throw bad("Powtórzone uprawnienie.");
            }
            if (
                jdbc.queryForObject(
                    "SELECT COUNT(*) FROM iam.permission_catalog p JOIN iam.modules m ON m.code=p.module_code JOIN org.delegable_permissions d ON d.code=p.permission_code WHERE p.permission_code=? AND p.is_delegable=1 AND p.is_implemented=1 AND m.is_implemented=1 AND m.is_active=1",
                    Integer.class,
                    entry.code()
                ) != 1
            ) {
                throw bad(
                    "Uprawnienie nie jest dostępne do delegowania. Funkcja musi być obsługiwana przez moduł."
                );
            }
            if (
                jdbc.update(
                    "UPDATE org.department_permission_pool SET is_enabled=?,delegate_to_heads=? WHERE department_id=? AND permission_code=?",
                    entry.enabled(),
                    entry.enabled() && entry.delegateToHeads(),
                    dept,
                    entry.code()
                ) == 0
            ) {
                jdbc.update(
                    "INSERT org.department_permission_pool(department_id,permission_code,is_enabled,delegate_to_heads) VALUES (?,?,?,?)",
                    dept,
                    entry.code(),
                    entry.enabled(),
                    entry.enabled() && entry.delegateToHeads()
                );
            }
        }
        jdbc.update(
            "UPDATE org.department_policy_state SET revision=revision+1 WHERE department_id=?",
            dept
        );
        audit(actor, "department.pool.save", Long.toString(dept));
    }

    /**
     * Dodaję kategorię zakupową i zapisuję tę operację w audycie.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ CategoryInput ({@code CategoryInput})
     * Nie zwracam wartości.
     */
    @PostMapping("/categories")
    @Transactional
    public void category(Authentication auth, @Valid @RequestBody CategoryInput input) {
        long actor = manage(auth);
        jdbc.update(
            "INSERT purchasing.categories(code,name) VALUES (?,?)",
            input.code(),
            input.name().strip()
        );
        audit(actor, "order.category.create", input.code());
    }

    /**
     * Zapisuję regułę zamówień dla działu i kategorii z limitem i wyznaczonymi aktywnymi księgowymi, kontrolując wersję rekordu.
     * Zapytania obejmują tabele: org.departments, purchasing.categories, purchasing.order_rules.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ RuleInput ({@code RuleInput})
     * Nie zwracam wartości.
     */
    @PostMapping("/rules")
    @Transactional
    public void rule(Authentication auth, @Valid @RequestBody RuleInput input) {
        long actor = manage(auth);
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM org.departments WHERE id=? AND is_active=1",
                Integer.class,
                input.departmentId()
            ) != 1 ||
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM purchasing.categories WHERE id=? AND is_active=1",
                Integer.class,
                input.categoryId()
            ) != 1
        ) {
            throw bad("Wybierz aktywny dział i kategorię.");
        }
        for (Long user : new HashSet<>(input.approverIds())) {
            if (
                !Boolean.TRUE.equals(
                    jdbc.queryForObject(
                        "SELECT purchasing.is_current_accountant(?)",
                        Boolean.class,
                        user
                    )
                )
            ) {
                throw bad(
                    "Zatwierdzającym musi być aktywny pracownik księgowości z aktywnym kontem."
                );
            }
        }
        var rows = jdbc.queryForList(
            "SELECT id,CONVERT(varchar(16),version,2) AS version FROM purchasing.order_rules WITH(UPDLOCK,HOLDLOCK) WHERE department_id=? AND category_id=?",
            input.departmentId(),
            input.categoryId()
        );
        long id;
        if (rows.isEmpty()) {
            if (input.expectedVersion() != null) {
                throw new ResponseStatusException(HttpStatus.CONFLICT);
            }
            id = jdbc.queryForObject(
                "INSERT purchasing.order_rules(department_id,category_id,max_amount,is_active) OUTPUT INSERTED.id VALUES (?,?,?,?)",
                Long.class,
                input.departmentId(),
                input.categoryId(),
                input.maxAmount(),
                input.active()
            );
        } else {
            var row = rows.getFirst();
            if (!row.get("version").equals(input.expectedVersion())) {
                throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Zasada została zmieniona. Odśwież konfigurację."
                );
            }
            id = ((Number) row.get("id")).longValue();
            jdbc.update(
                "UPDATE purchasing.order_rules SET max_amount=?,is_active=? WHERE id=?",
                input.maxAmount(),
                input.active(),
                id
            );
        }
        jdbc.update("DELETE purchasing.rule_approvers WHERE rule_id=?", id);
        for (Long user : new HashSet<>(input.approverIds())) {
            jdbc.update("INSERT purchasing.rule_approvers(rule_id,user_id) VALUES (?,?)", id, user);
        }
        audit(actor, "order.rule.save", Long.toString(id));
    }
}
