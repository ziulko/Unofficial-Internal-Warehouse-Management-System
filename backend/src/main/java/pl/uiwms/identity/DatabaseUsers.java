package pl.uiwms.identity;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Service;

@Service
public class DatabaseUsers implements UserDetailsService {

    private final JdbcTemplate jdbc;

    /**
     * Przygotowuję obiekt DatabaseUsers z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     */
    public DatabaseUsers(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Odczytuję konto po loginie i przygotowuję dane wymagane przez Spring Security.
     * Zapytania obejmują tabele: iam.users, iam.credentials, iam.user_roles, iam.roles oraz powiązane dane.
     * @param username login konta ({@code String})
     * @return dane konta wymagane do uwierzytelnienia przez Spring Security
     */
    @Override
    public UserDetails loadUserByUsername(String username) {
        var users = jdbc.query(
            """
            SELECT u.id, u.username, u.is_enabled, c.password_hash, c.security_version
            FROM iam.users u JOIN iam.credentials c ON c.user_id = u.id WHERE u.username = ?
            """,
            (rs, row) -> {
                long id = rs.getLong("id");
                pl.uiwms.securityevents.SecurityEventContext.loginTarget(id);
                var roles = jdbc.queryForList(
                    """
                    SELECT r.code FROM iam.user_roles ur JOIN iam.roles r ON r.id = ur.role_id
                    WHERE ur.user_id = ? AND ur.department_id IS NULL
                    UNION SELECT 'OWNER' WHERE EXISTS (SELECT 1 FROM iam.company_owner WHERE user_id = ?)
                    """,
                    String.class,
                    id,
                    id
                );
                return new AccountPrincipal(
                    id,
                    rs.getString("username"),
                    rs.getString("password_hash"),
                    rs.getBoolean("is_enabled"),
                    roles
                        .stream()
                        .map(role -> new SimpleGrantedAuthority("ROLE_" + role))
                        .toList(),
                    rs.getLong("security_version")
                );
            },
            username
        );
        if (users.isEmpty()) {
            throw new UsernameNotFoundException("Nieprawidłowe dane logowania");
        }
        return users.getFirst();
    }
}
