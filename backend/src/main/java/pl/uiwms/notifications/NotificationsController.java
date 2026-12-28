package pl.uiwms.notifications;

import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import pl.uiwms.identity.CurrentAccess;

@RestController
@RequestMapping("/api/v1/notifications")
public class NotificationsController {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;

    /**
     * Przygotowuję obiekt NotificationsController z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     */
    public NotificationsController(JdbcTemplate jdbc, CurrentAccess access) {
        this.jdbc = jdbc;
        this.access = access;
    }

    /**
     * Odczytuję listę powiadomień.
     * Zapytania obejmują tabele: workspace.notification_recipients, workspace.notifications, iam.users.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return kolekcja wyników dotyczących powiadomień
     */
    @GetMapping
    public Object list(Authentication auth) {
        long user = access.user(auth).id();
        return Map.of(
            "unread",
            jdbc.queryForObject(
                "SELECT COUNT_BIG(*) FROM workspace.notification_recipients WHERE user_id=? AND read_at IS NULL",
                Long.class,
                user
            ),
            "items",
            jdbc.queryForList(
                "SELECT TOP(50) n.id,n.body,n.target_kind AS targetKind,n.target_department_id AS targetDepartmentId,n.target_assignment_id AS targetAssignmentId,n.created_at AS createdAt,r.read_at AS readAt,COALESCE(u.display_name,N'System') AS sender FROM workspace.notifications n LEFT JOIN iam.users u ON u.id=n.created_by JOIN workspace.notification_recipients r ON r.notification_id=n.id WHERE r.user_id=? ORDER BY n.id DESC",
                user
            )
        );
    }

    /**
     * Oznaczam powiadomienie bieżącego odbiorcy jako przeczytane; zachowuję datę wcześniejszego odczytu.
     * Zapytania obejmują tabele: workspace.notification_recipients.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją powiadomień ({@code long})
     * Nie zwracam wartości.
     */
    @PostMapping("/{id}/read")
    public void read(Authentication auth, @PathVariable long id) {
        jdbc.update(
            "UPDATE workspace.notification_recipients SET read_at=COALESCE(read_at,SYSUTCDATETIME()) WHERE notification_id=? AND user_id=?",
            id,
            access.user(auth).id()
        );
    }

    /**
     * Oznaczam wszystkie nieprzeczytane powiadomienia bieżącego odbiorcy jako przeczytane.
     * Zapytania obejmują tabele: workspace.notification_recipients.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * Nie zwracam wartości.
     */
    @PostMapping("/read-all")
    public void all(Authentication auth) {
        jdbc.update(
            "UPDATE workspace.notification_recipients SET read_at=SYSUTCDATETIME() WHERE user_id=? AND read_at IS NULL",
            access.user(auth).id()
        );
    }
}
