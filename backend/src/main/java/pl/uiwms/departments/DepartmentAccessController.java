package pl.uiwms.departments;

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
@RequestMapping("/api/v1/departments/{department}/members/{assignment}/access")
public class DepartmentAccessController {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;
    private final DepartmentsService departments;
    private final AccessNotifications notices;

    /**
     * Przygotowuję obiekt DepartmentAccessController z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param departments działy objęte operacją ({@code DepartmentsService})
     * @param notices serwis powiadomień ({@code AccessNotifications})
     */
    public DepartmentAccessController(
        JdbcTemplate jdbc,
        CurrentAccess access,
        DepartmentsService departments,
        AccessNotifications notices
    ) {
        this.jdbc = jdbc;
        this.access = access;
        this.departments = departments;
        this.notices = notices;
    }

    public record Decision(
        boolean approved,
        @NotBlank @Pattern(regexp = "[0-9a-fA-F]{16}") String expectedVersion
    ) {}

    /**
     * Zapisuję decyzję dotyczącą oczekującej operacji z kontrolą aktualnego stanu.
     * Zapytania obejmują tabele: org.structure_state, hr.employee_departments, org.positions, org.position_permissions oraz powiązane dane.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param department dział objęty operacją ({@code long})
     * @param assignment przypisanie pracownika lub narzędzia ({@code long})
     * @param input dane operacji opisane przez typ Decision ({@code Decision})
     * @return dane operacji zatwierdzania uprawnień stanowiska przeznaczone do odpowiedzi API
     */
    @PostMapping
    @Transactional
    public Object decide(
        Authentication auth,
        @PathVariable long department,
        @PathVariable long assignment,
        @Valid @RequestBody Decision input
    ) {
        jdbc.queryForList("SELECT revision FROM org.structure_state WITH(HOLDLOCK) WHERE id=1");
        var detail = departments.detail(auth, department);
        if (!detail.department().canManagePositions()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        var actor = access.user(auth);
        var initial = jdbc.queryForList(
            "SELECT employee_id,position_id FROM hr.employee_departments WHERE id=? AND department_id=?",
            assignment,
            department
        );
        if (initial.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        var positionId = (Number) initial.getFirst().get("position_id");
        if (input.approved()) {
            if (positionId == null) {
                throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Najpierw przypisz pracownikowi stanowisko."
                );
            }
            var p = jdbc.queryForList(
                "SELECT id FROM org.positions WITH(HOLDLOCK) WHERE id=? AND department_id=? AND is_active=1",
                positionId,
                department
            );
            if (p.isEmpty()) {
                throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Nie można zatwierdzić praw z dezaktywowanego stanowiska."
                );
            }
            for (String code : jdbc.queryForList(
                "SELECT permission_code FROM org.position_permissions WHERE position_id=? AND effect='ALLOW'",
                String.class,
                positionId
            )) {
                if (!departments.canDelegate(auth, department, code)) {
                    throw new ResponseStatusException(
                        HttpStatus.FORBIDDEN,
                        "Stanowisko zawiera prawo spoza Twojego zakresu nadawania."
                    );
                }
            }
        }
        long employee = ((Number) initial.getFirst().get("employee_id")).longValue();
        jdbc.queryForList(
            "SELECT id FROM hr.employees WITH(UPDLOCK,HOLDLOCK) WHERE id=?",
            employee
        );
        var rows = jdbc.queryForList(
            "SELECT * FROM hr.employee_departments WITH(UPDLOCK,HOLDLOCK) WHERE id=? AND department_id=? AND valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(valid_to IS NULL OR valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))",
            assignment,
            department
        );
        if (
            rows.isEmpty() ||
            !HexFormat.of()
                .formatHex((byte[]) rows.getFirst().get("access_version"))
                .equalsIgnoreCase(input.expectedVersion())
        ) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Przypisanie zmieniło się. Odśwież dział przed decyzją."
            );
        }
        if (
            !Boolean.TRUE.equals(
                jdbc.queryForObject(
                    "SELECT org.is_current_member(?,?)",
                    Boolean.class,
                    employee,
                    department
                )
            )
        ) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Pracownik nie jest obecnie zatrudniony w tym dziale."
            );
        }
        // Recheck the actor after acquiring locks; a role may have been withdrawn meanwhile.
        if (!departments.detail(auth, department).department().canManagePositions()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        if (Boolean.valueOf(input.approved()).equals(rows.getFirst().get("access_approved"))) {
            return departments.detail(auth, department);
        }
        String source = input.approved()
            ? actor.role().equals("OWNER")
                ? "OWNER"
                : actor.canManageAccess()
                  ? "ADMIN"
                  : "HEAD"
            : "REVOKED";
        jdbc.update(
            "UPDATE hr.employee_departments SET access_approved=?,access_approved_by=?,access_approved_at=SYSUTCDATETIME(),access_source=?,access_request_id=CASE WHEN ?=0 THEN NEWID() ELSE access_request_id END WHERE id=?",
            input.approved(),
            actor.id(),
            source,
            input.approved(),
            assignment
        );
        UUID event = UUID.randomUUID();
        jdbc.update(
            "INSERT hr.employee_changes(event_id,employee_id,actor_user_id,action,field_name,old_value,new_value,is_compensation,effective_on) VALUES(?,?,?,'department.access','department.access',?,?,0,CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))",
            event.toString(),
            employee,
            actor.id(),
            rows.getFirst().get("access_approved").toString(),
            input.approved() ? "Zatwierdzono" : "Cofnięto zgodę"
        );
        jdbc.update("UPDATE hr.employees SET first_name=first_name WHERE id=?", employee);
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) VALUES(?,'department.access','employee',?,?)",
            actor.id(),
            Long.toString(employee),
            "{\"assignmentId\":" + assignment + ",\"approved\":" + input.approved() + "}"
        );
        if (input.approved()) {
            notices.approved(assignment, actor.id());
        }
        return departments.detail(auth, department);
    }
}
