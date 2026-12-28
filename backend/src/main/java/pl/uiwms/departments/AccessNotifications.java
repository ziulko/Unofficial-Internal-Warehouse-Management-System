package pl.uiwms.departments;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Durable, per-assignment-request notifications; no HR compensation data is included. */
@Service
public class AccessNotifications {

    private final JdbcTemplate jdbc;

    /**
     * Przygotowuję obiekt AccessNotifications z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     */
    public AccessNotifications(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static final String HEADS = """
    SELECT DISTINCT u.id FROM iam.users u JOIN iam.user_roles ur ON ur.user_id=u.id JOIN iam.roles r ON r.id=ur.role_id
    WHERE r.code='DEPARTMENT_HEAD' AND ur.department_id=? AND u.is_enabled=1
    AND org.is_current_member(u.employee_id,?)=1 AND iam.has_permission(u.id,'positions.manage',?)=1
    """;

    /**
     * Przygotowuję komunikat kierowany do użytkownika.
     * Zapytania obejmują tabele: workspace.notifications.
     * @param source źródło danych ({@code Object})
     * @param kind rodzaj operacji lub zasobu ({@code String})
     * @param actor autor operacji ({@code Long})
     * @param department dział objęty operacją ({@code long})
     * @param assignment przypisanie pracownika lub narzędzia ({@code long})
     * @param title tytuł elementu ({@code String})
     * @param body treść żądania ({@code String})
     * @return liczba lub identyfikator ustalony przez metodę
     */
    private long notice(
        Object source,
        String kind,
        Long actor,
        long department,
        long assignment,
        String title,
        String body
    ) {
        var ids = jdbc.queryForList(
            "SELECT id FROM workspace.notifications WITH(UPDLOCK,HOLDLOCK) WHERE source_event=? AND target_kind=?",
            Long.class,
            source,
            kind
        );
        return ids.isEmpty()
            ? jdbc.queryForObject(
                  "INSERT workspace.notifications(created_by,title,body,target_kind,target_department_id,target_assignment_id,source_event) OUTPUT INSERTED.id VALUES(?,?,?,?,?,?,?)",
                  Long.class,
                  actor,
                  title,
                  body,
                  kind,
                  department,
                  assignment,
                  source
              )
            : ids.getFirst();
    }

    /**
     * Dodaję odbiorcę powiadomienia tylko wtedy, gdy nie jest już przypisany; nie zmieniam stanu odczytu istniejącego wpisu.
     * Zapytania obejmują tabele: workspace.notification_recipients.
     * @param notice dane powiadomienia ({@code long})
     * @param user bieżący użytkownik lub login ({@code long})
     * Nie zwracam wartości.
     */
    private void recipient(long notice, long user) {
        jdbc.update(
            "IF NOT EXISTS(SELECT 1 FROM workspace.notification_recipients WITH(UPDLOCK,HOLDLOCK) WHERE notification_id=? AND user_id=?) INSERT workspace.notification_recipients(notification_id,user_id) VALUES(?,?)",
            notice,
            user,
            notice,
            user
        );
    }

    /**
     * Powiadamiam uprawnionych szefów o aktualnym przypisaniu pracownika oczekującym na zatwierdzenie praw.
     * Zapytania obejmują tabele: hr.employee_departments, hr.employees, org.departments.
     * Zmiany wykonuję w transakcji.
     * @param assignment przypisanie pracownika lub narzędzia ({@code long})
     * Nie zwracam wartości.
     */
    @Transactional
    public void pending(long assignment) {
        var rows = jdbc.queryForList(
            """
            SELECT ed.*,e.first_name+N' '+e.last_name AS name,d.name AS department FROM hr.employee_departments ed WITH(UPDLOCK,HOLDLOCK)
            JOIN hr.employees e ON e.id=ed.employee_id JOIN org.departments d ON d.id=ed.department_id AND d.is_active=1
            WHERE ed.id=? AND ed.access_approved=0 AND ed.position_id IS NOT NULL
            AND ed.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')
            AND(ed.valid_to IS NULL OR ed.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))
            AND org.is_current_member(ed.employee_id,ed.department_id)=1
            """,
            assignment
        );
        if (rows.isEmpty()) {
            return;
        }
        var row = rows.getFirst();
        long dept = ((Number) row.get("department_id")).longValue();
        var heads = jdbc.queryForList(HEADS, Long.class, dept, dept, dept);
        if (heads.isEmpty()) {
            return;
        }
        long notification = notice(
            row.get("access_request_id"),
            "DEPARTMENT_ACCESS_PENDING",
            null,
            dept,
            assignment,
            "Zatwierdzenie praw pracownika",
            row.get("name") +
                " czeka na zatwierdzenie praw stanowiska w dziale " +
                row.get("department") +
                ". Sprawdź przypisanie i przywileje w Moim dziale."
        );
        for (long head : heads) {
            recipient(notification, head);
        }
    }

    /**
     * Powiadamiam aktywne konta pracownika o zatwierdzeniu praw jego stanowiska; źródło zdarzenia chroni przed duplikatami.
     * Zapytania obejmują tabele: hr.employee_departments, org.departments, iam.users.
     * Zmiany wykonuję w transakcji.
     * @param assignment przypisanie pracownika lub narzędzia ({@code long})
     * @param actor autor operacji ({@code long})
     * Nie zwracam wartości.
     */
    @Transactional
    public void approved(long assignment, long actor) {
        var rows = jdbc.queryForList(
            "SELECT ed.*,d.name AS department FROM hr.employee_departments ed JOIN org.departments d ON d.id=ed.department_id WHERE ed.id=? AND ed.access_approved=1",
            assignment
        );
        if (rows.isEmpty()) {
            return;
        }
        var row = rows.getFirst();
        var users = jdbc.queryForList(
            "SELECT id FROM iam.users WHERE employee_id=? AND is_enabled=1",
            Long.class,
            row.get("employee_id")
        );
        if (users.isEmpty()) {
            return;
        }
        long notification = notice(
            row.get("access_request_id"),
            "DEPARTMENT_ACCESS_APPROVED",
            actor,
            ((Number) row.get("department_id")).longValue(),
            assignment,
            "Zatwierdzono prawa stanowiska",
            "Zatwierdzono Twoje prawa stanowiska w dziale " +
                row.get("department") +
                ". Szczegóły przypisania znajdziesz w Moim dziale. Inne role i indywidualne ograniczenia nadal obowiązują."
        );
        for (long user : users) {
            recipient(notification, user);
        }
    }
}
