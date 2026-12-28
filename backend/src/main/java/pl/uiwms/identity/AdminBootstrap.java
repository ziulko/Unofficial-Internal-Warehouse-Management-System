package pl.uiwms.identity;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
@ConditionalOnProperty(name = "app.bootstrap.enabled", havingValue = "true")
public class AdminBootstrap implements ApplicationRunner {

    private final PasswordEncoder encoder;
    private final String url, username, password, adminPassword;

    /**
     * Przygotowuję obiekt AdminBootstrap z przekazanych danych i zależności.
     * @param encoder mechanizm haszowania i weryfikacji haseł ({@code PasswordEncoder})
     * @param url adres połączenia z bazą ({@code String})
     * @param username login konta ({@code String})
     * @param password hasło używane przez tę operację; nie umieszczam go w komentarzach ani logach ({@code String})
     * @param adminPassword hasło inicjalizowanego administratora ({@code String})
     */
    public AdminBootstrap(
        PasswordEncoder encoder,
        @Value("${spring.datasource.url}") String url,
        @Value("${spring.flyway.user}") String username,
        @Value("${spring.flyway.password}") String password,
        @Value("${APP_ADMIN_PASSWORD}") String adminPassword
    ) {
        this.encoder = encoder;
        this.url = url;
        this.username = username;
        this.password = password;
        this.adminPassword = adminPassword;
    }

    /**
     * Wykonuję czynność uruchamianą przy starcie komponentu.
     * Zapytania obejmują tabele: iam.users, iam.roles.
     * @param args argumenty wywołania ({@code ApplicationArguments})
     * Nie zwracam wartości.
     */
    @Override
    public void run(ApplicationArguments args) {
        var source = new DriverManagerDataSource(url, username, password);
        var jdbc = new JdbcTemplate(source);
        new TransactionTemplate(new DataSourceTransactionManager(source)).executeWithoutResult(
            status -> {
                if (
                    jdbc.queryForObject(
                        "SELECT COUNT(*) FROM iam.users WITH (UPDLOCK, HOLDLOCK) WHERE is_chat_echo = 0",
                        Integer.class
                    ) != 0
                ) {
                    return;
                }
                if (
                    adminPassword.length() < 12 ||
                    adminPassword.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72
                ) {
                    throw new IllegalStateException(
                        "Bootstrap password must contain at least 12 characters and at most 72 UTF-8 bytes"
                    );
                }
                Long id = jdbc.queryForObject(
                    "INSERT iam.users(username, display_name) OUTPUT INSERTED.id VALUES ('admin', N'Administrator')",
                    Long.class
                );
                jdbc.update(
                    "INSERT iam.credentials(user_id, password_hash, must_change_password) VALUES (?, ?, 0)",
                    id,
                    encoder.encode(adminPassword)
                );
                jdbc.update(
                    "INSERT iam.user_roles(user_id, role_id) SELECT ?, id FROM iam.roles WHERE code = 'ADMIN'",
                    id
                );
                jdbc.update(
                    "INSERT audit.events(actor_user_id, action, entity_type, entity_id) VALUES (?, 'admin.bootstrap', 'user', ?)",
                    id,
                    id.toString()
                );
            }
        );
    }
}
