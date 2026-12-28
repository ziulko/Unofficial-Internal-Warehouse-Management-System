package pl.uiwms.identity;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class CurrentAccess {

    private final JdbcTemplate jdbc;

    /**
     * Przygotowuję obiekt CurrentAccess z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     */
    public CurrentAccess(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Odczytuję aktywne konto, sprawdzam wersję sesji i składam jego bieżące uprawnienia.
     * Zapytania obejmują tabele: iam.company_owner, iam.user_roles, iam.roles, iam.users oraz powiązane dane.
     * @param authentication bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return profil aktywnej sesji z aktualnymi uprawnieniami
     */
    public SessionUser user(Authentication authentication) {
        var rows = jdbc.query(
            """
            SELECT u.id, u.username, u.display_name, u.employee_id, c.must_change_password, c.security_version,
              CASE WHEN EXISTS (SELECT 1 FROM iam.company_owner o WHERE o.user_id = u.id) THEN 1 ELSE 0 END AS owner,
              CASE WHEN EXISTS (SELECT 1 FROM iam.user_roles ur JOIN iam.roles r ON r.id = ur.role_id
                WHERE ur.user_id = u.id AND ur.department_id IS NULL AND r.code = 'ADMIN') THEN 1 ELSE 0 END AS admin
            FROM iam.users u JOIN iam.credentials c ON c.user_id = u.id WHERE u.username = ? AND u.is_enabled = 1
            """,
            (rs, row) ->
                new Identity(
                    rs.getLong("id"),
                    rs.getString("username"),
                    rs.getString("display_name"),
                    rs.getBoolean("owner"),
                    rs.getBoolean("admin"),
                    rs.getObject("employee_id", Long.class),
                    rs.getBoolean("must_change_password"),
                    rs.getLong("security_version")
                ),
            authentication.getName()
        );
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        var identity = rows.getFirst();
        if (
            !(authentication.getPrincipal() instanceof AccountPrincipal principal) ||
            principal.securityVersion() != identity.securityVersion()
        ) {
            throw new ResponseStatusException(
                HttpStatus.UNAUTHORIZED,
                "Sesja wygasła. Zaloguj się ponownie."
            );
        }
        boolean privileged = identity.owner() || identity.admin();
        boolean canReset = privileged && permitted(identity.id(), "credentials.reset");
        boolean salaryRead = privileged && permitted(identity.id(), "compensation.read");
        boolean salaryWrite = privileged && permitted(identity.id(), "compensation.manage");
        return new SessionUser(
            identity.id(),
            identity.username(),
            identity.displayName(),
            identity.owner() ? "OWNER" : identity.admin() ? "ADMIN" : "USER",
            privileged && permitted(identity.id(), "hr.read"),
            privileged && permitted(identity.id(), "hr.manage"),
            privileged &&
                permitted(identity.id(), "hr.create") &&
                permitted(identity.id(), "hr.read"),
            salaryRead,
            salaryWrite,
            identity.employeeId(),
            identity.mustChangePassword(),
            canReset,
            privileged && permitted(identity.id(), "accounts.create"),
            privileged && permitted(identity.id(), "accounts.history.read"),
            Boolean.TRUE.equals(
                jdbc.queryForObject(
                    "SELECT iam.is_full_administrator(?)",
                    Boolean.class,
                    identity.id()
                )
            ),
            identity.owner()
                ? "OWNER"
                : jdbc.queryForObject(
                      "SELECT org.employee_level(?)",
                      String.class,
                      identity.employeeId()
                  ),
            privileged && permitted(identity.id(), "backups.read"),
            privileged && permitted(identity.id(), "maintenance.access")
        );
    }

    /**
     * Sprawdzam w bazie, czy konto ma wskazane uprawnienie.
     * @param userId identyfikator konta użytkownika ({@code long})
     * @param permission kod sprawdzanego uprawnienia ({@code String})
     * @return true, jeśli iam.has_permission potwierdzi globalne uprawnienie konta
     */
    private boolean permitted(long userId, String permission) {
        return Boolean.TRUE.equals(
            jdbc.queryForObject(
                "SELECT iam.has_permission(?, ?, NULL)",
                Boolean.class,
                userId,
                permission
            )
        );
    }

    /**
     * Wymagam prawa odczytu albo edycji pracowników i zwracam bieżący profil sesji.
     * @param authentication bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param write true wymaga prawa edycji pracowników, false wymaga prawa odczytu ({@code boolean})
     * @return profil sesji ze sprawdzonym zakresem dostępu
     */
    public SessionUser require(Authentication authentication, boolean write) {
        var user = user(authentication);
        if (write ? !user.canManageEmployees() : !user.canViewEmployees()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        return user;
    }

    /**
     * Wymagam prawa do tworzenia pracowników i zwracam bieżący profil sesji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return profil sesji ze sprawdzonym zakresem dostępu
     */
    public SessionUser requireCreation(Authentication auth) {
        var user = user(auth);
        if (!user.canCreateEmployees()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        return user;
    }

    private record Identity(
        long id,
        String username,
        String displayName,
        boolean owner,
        boolean admin,
        Long employeeId,
        boolean mustChangePassword,
        long securityVersion
    ) {}

    public record SessionUser(
        long id,
        String username,
        String displayName,
        String role,
        boolean canViewEmployees,
        boolean canManageEmployees,
        boolean canCreateEmployees,
        boolean canReadCompensation,
        boolean canManageCompensation,
        Long employeeId,
        boolean mustChangePassword,
        boolean canResetPasswords,
        boolean canCreateAccounts,
        boolean canReadAccountHistory,
        boolean canManageAccess,
        String organizationLevel,
        boolean canReadBackups,
        boolean canAccessMaintenance
    ) {}
}
