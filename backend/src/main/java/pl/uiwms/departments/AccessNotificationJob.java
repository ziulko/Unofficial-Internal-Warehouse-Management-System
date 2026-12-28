package pl.uiwms.departments;

import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public class AccessNotificationJob {

    private final JdbcTemplate jdbc;
    private final AccessNotifications notices;

    /**
     * Przygotowuję obiekt AccessNotificationJob z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param notices serwis powiadomień ({@code AccessNotifications})
     */
    public AccessNotificationJob(JdbcTemplate jdbc, AccessNotifications notices) {
        this.jdbc = jdbc;
        this.notices = notices;
    }

    /**
     * Dostarczam oczekujące powiadomienie właściwemu odbiorcy.
     * Zapytania obejmują tabele: hr.employee_departments, iam.users, iam.user_roles, iam.roles oraz powiązane dane.
     * Nie zwracam wartości.
     */
    @Scheduled(
        fixedDelayString = "${app.department.access-notice-delay-ms:15000}",
        initialDelayString = "${app.department.access-notice-initial-ms:5000}"
    )
    public void deliver() {
        // Reconcile missing recipients too: a newly appointed head receives existing pending requests.
        var ids = jdbc.queryForList(
            """
            SELECT TOP(100) ed.id FROM hr.employee_departments ed
            WHERE ed.access_approved=0 AND ed.position_id IS NOT NULL
            AND ed.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')
            AND(ed.valid_to IS NULL OR ed.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))
            AND org.is_current_member(ed.employee_id,ed.department_id)=1
            AND EXISTS(SELECT 1 FROM iam.users u JOIN iam.user_roles ur ON ur.user_id=u.id JOIN iam.roles r ON r.id=ur.role_id
              WHERE r.code='DEPARTMENT_HEAD' AND ur.department_id=ed.department_id AND u.is_enabled=1
              AND org.is_current_member(u.employee_id,ed.department_id)=1 AND iam.has_permission(u.id,'positions.manage',ed.department_id)=1
              AND NOT EXISTS(SELECT 1 FROM workspace.notifications n JOIN workspace.notification_recipients nr ON nr.notification_id=n.id
                WHERE n.source_event=ed.access_request_id AND n.target_kind='DEPARTMENT_ACCESS_PENDING' AND nr.user_id=u.id))
            ORDER BY ed.id
            """,
            Long.class
        );
        for (long id : ids) {
            try {
                notices.pending(id);
            } catch (Exception ex) {
                LoggerFactory.getLogger(getClass()).warn(
                    "Department access notice will retry: {}",
                    ex.getClass().getSimpleName()
                );
            }
        }
    }
}
