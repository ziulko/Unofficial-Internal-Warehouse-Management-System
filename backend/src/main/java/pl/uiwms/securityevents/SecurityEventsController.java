package pl.uiwms.securityevents;

import java.time.Instant;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.identity.CurrentAccess;

@RestController
@RequestMapping("/api/v1/admin/security-events")
public class SecurityEventsController {

    private final CurrentAccess access;
    private final JdbcTemplate jdbc;
    private final SecurityEventLog log;

    /**
     * Przygotowuję obiekt SecurityEventsController z przekazanych danych i zależności.
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param log rejestr zdarzeń bezpieczeństwa ({@code SecurityEventLog})
     */
    public SecurityEventsController(CurrentAccess access, JdbcTemplate jdbc, SecurityEventLog log) {
        this.access = access;
        this.jdbc = jdbc;
        this.log = log;
    }

    /**
     * Sprawdzam uprawnienia do zdarzeń bezpieczeństwa.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * Nie zwracam wartości.
     */
    private void authorize(Authentication auth) {
        var user = access.user(auth);
        if (
            !Set.of("ADMIN", "OWNER").contains(user.role()) ||
            !user.canManageAccess() ||
            !Boolean.TRUE.equals(
                jdbc.queryForObject(
                    "SELECT iam.has_permission(?,'audit.read',NULL)",
                    Boolean.class,
                    user.id()
                )
            )
        ) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
    }

    /**
     * Odczytuję listę zdarzeń bezpieczeństwa.
     * Zapytania obejmują tabele: audit.security_events.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param eventType kod rodzaju zdarzenia bezpieczeństwa ({@code String})
     * @param from początek zakresu ({@code Instant})
     * @param beforeId identyfikator before ({@code Long})
     * @param limit maksymalna liczba zwracanych wpisów ({@code int})
     * @return kolekcja wyników dotyczących zdarzeń bezpieczeństwa
     */
    @GetMapping
    public Object list(
        Authentication auth,
        @RequestParam(required = false) String eventType,
        @RequestParam(required = false) Instant from,
        @RequestParam(required = false) Long beforeId,
        @RequestParam(defaultValue = "50") int limit
    ) {
        authorize(auth);
        if (limit < 1 || limit > 100 || (beforeId != null && beforeId < 1)) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Nieprawidłowy zakres dziennika."
            );
        }
        var args = new ArrayList<Object>();
        String filter = "";
        if (eventType != null) {
            try {
                SecurityEventType.valueOf(eventType);
            } catch (IllegalArgumentException ex) {
                throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Nieprawidłowy typ zdarzenia."
                );
            }
            filter += " AND event_type=?";
            args.add(eventType);
        }
        filter += " AND occurred_at>=?";
        args.add(java.sql.Timestamp.from(from == null ? Instant.now().minusSeconds(86400) : from));
        if (beforeId != null) {
            filter += " AND id<?";
            args.add(beforeId);
        }
        args.add(limit + 1);
        var rows = jdbc.queryForList(
            "SELECT id,event_id AS eventId,request_id AS requestId,occurred_at AS occurredAt,event_type AS eventType,reason,severity,actor_user_id AS actorUserId,target_user_id AS targetUserId,http_method AS method,route_template AS route,http_status AS status,peer_ip AS peerIp,duration_ms AS durationMs FROM audit.security_events WHERE 1=1" +
                filter +
                " ORDER BY id DESC OFFSET 0 ROWS FETCH NEXT ? ROWS ONLY",
            args.toArray()
        );
        boolean more = rows.size() > limit;
        if (more) {
            rows.removeLast();
        }
        SecurityEventContext.mark(
            SecurityEventType.SECURITY_EVENTS_VIEWED,
            SecurityReason.AUDIT_READ
        );
        return Map.of("items", rows, "hasMore", more);
    }

    /**
     * Sprawdzam dostęp do audytu, oznaczam jego odczyt i zwracam stan kolejki oraz trwałego zapisu zdarzeń.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji zdarzeń bezpieczeństwa przeznaczone do odpowiedzi API
     */
    @GetMapping("/status")
    public Object status(Authentication auth) {
        authorize(auth);
        SecurityEventContext.mark(
            SecurityEventType.SECURITY_EVENTS_VIEWED,
            SecurityReason.AUDIT_READ
        );
        return log.status();
    }
}
