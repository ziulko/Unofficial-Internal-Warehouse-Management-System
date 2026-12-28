package pl.uiwms.organization;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/organization")
public class OrganizationController {

    private final JdbcTemplate jdbc;
    private final OrganizationAccess access;

    /**
     * Przygotowuję obiekt OrganizationController z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code OrganizationAccess})
     */
    public OrganizationController(JdbcTemplate jdbc, OrganizationAccess access) {
        this.jdbc = jdbc;
        this.access = access;
    }

    public record Appointment(
        @Positive long employeeId,
        @Pattern(regexp = "BOARD_MEMBER|DEPARTMENT_HEAD") @NotNull String kind,
        Long departmentId,
        boolean enabled,
        @PositiveOrZero long expectedRevision
    ) {}

    public record RemovalRequest(
        @Positive long targetUserId,
        @NotBlank @Size(max = 1000) String reason,
        @PositiveOrZero long expectedRevision
    ) {}

    public record RemovalDecision(boolean approved, @PositiveOrZero long expectedRevision) {}

    public record OwnerBoard(boolean enabled, @PositiveOrZero long expectedRevision) {}

    public record Supervision(
        @Positive long departmentId,
        Long boardUserId,
        @PositiveOrZero long expectedRevision
    ) {}

    public record GroupInput(
        @Positive long departmentId,
        @NotBlank @Size(max = 160) String name,
        @Size(max = 2000) String purpose,
        @NotNull @Pattern(regexp = "TEAM|PROJECT|DUTY") String type,
        @Positive long leaderEmployeeId,
        boolean active,
        @NotNull @Size(max = 200) List<@Positive Long> memberIds,
        String expectedVersion
    ) {}

    public record MembersInput(
        @NotBlank String expectedVersion,
        @NotNull @Size(max = 200) List<@Positive Long> memberIds
    ) {}

    /**
     * Przygotowuję odpowiedź błędu niepoprawnych danych wejściowych.
     * @param message treść komunikatu ({@code String})
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    /**
     * Przygotowuję błąd konfliktu stanu lub wersji rekordu.
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private ResponseStatusException conflict() {
        return new ResponseStatusException(
            HttpStatus.CONFLICT,
            "Struktura lub grupa została zmieniona. Odśwież widok przed ponownym zapisem."
        );
    }

    /**
     * Sprawdzam lub przekształcam wersję rekordu używaną do kontroli równoczesnych zmian.
     * @param row wiersz lub jego indeks ({@code Map<String, Object>})
     * @return tekst ustalony przez metodę dla organizacji firmy i grup
     */
    private String version(Map<String, Object> row) {
        return HexFormat.of().formatHex((byte[]) row.get("version"));
    }

    /**
     * Blokuję wersję struktury organizacyjnej na czas zmiany.
     * Zapytania obejmują tabele: org.structure_state.
     * @param expected oczekiwany wynik lub stan odniesienia ({@code long})
     * @return liczba lub identyfikator ustalony przez metodę
     */
    private long lockStructure(long expected) {
        long n = jdbc.queryForObject(
            "SELECT revision FROM org.structure_state WITH(UPDLOCK,HOLDLOCK) WHERE id=1",
            Long.class
        );
        if (n != expected) {
            throw conflict();
        }
        return n;
    }

    /**
     * Przesuwam stan operacji do kolejnego etapu.
     * Zapytania obejmują tabele: org.structure_state.
     * Nie zwracam wartości.
     */
    private void advance() {
        jdbc.update("UPDATE org.structure_state SET revision=revision+1 WHERE id=1");
    }

    /**
     * Zapisuję autora i szczegóły zmiany w historii operacji.
     * @param actor autor operacji ({@code long})
     * @param action rodzaj akcji do wykonania ({@code String})
     * @param entity typ zasobu objętego zmianą ({@code String})
     * @param id identyfikator zasobu objętego operacją organizacji firmy i grup ({@code String})
     * @param json dane JSON ({@code String})
     * Nie zwracam wartości.
     */
    private void audit(long actor, String action, String entity, String id, String json) {
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) VALUES (?,?,?,?,?)",
            actor,
            action,
            entity,
            id,
            json
        );
    }

    /**
     * Zapisuję zmianę funkcji organizacyjnej w historii wskazanego pracownika.
     * @param event zdarzenie aplikacji lub interfejsu ({@code UUID})
     * @param employee pracownik objęty operacją ({@code long})
     * @param actor autor operacji ({@code long})
     * @param action rodzaj akcji do wykonania ({@code String})
     * @param field nazwa sprawdzanego pola ({@code String})
     * @param before stan przed zmianą ({@code String})
     * @param after stan po zmianie ({@code String})
     * Nie zwracam wartości.
     */
    private void employeeHistory(
        UUID event,
        long employee,
        long actor,
        String action,
        String field,
        String before,
        String after
    ) {
        jdbc.update(
            "INSERT hr.employee_changes(event_id,employee_id,actor_user_id,action,field_name,old_value,new_value,is_compensation,effective_on) VALUES (?,?,?,?,?,?,?,0,CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))",
            event.toString(),
            employee,
            actor,
            action,
            field,
            before,
            after
        );
    }

    /**
     * Odnajduję aktywne konto przypisane do pracownika.
     * Zapytania obejmują tabele: iam.users.
     * @param employee pracownik objęty operacją ({@code long})
     * @return dane operacji organizacji firmy i grup przeznaczone do odpowiedzi API
     */
    private Map<String, Object> employeeAccount(long employee) {
        var r = jdbc.queryForList(
            "SELECT u.id,u.is_enabled,u.display_name,org.employee_level(u.employee_id) AS level FROM iam.users u WHERE u.employee_id=?",
            employee
        );
        if (r.isEmpty()) {
            throw bad("Wybrany pracownik nie ma konta aplikacji.");
        }
        return r.getFirst();
    }

    /**
     * Sprawdzam aktywne zatrudnienie pracownika w wybranym terminie.
     * Zapytania obejmują tabele: hr.employment_periods.
     * @param employee pracownik objęty operacją ({@code long})
     * Nie zwracam wartości.
     */
    private void employed(long employee) {
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM hr.employment_periods WHERE employee_id=? AND valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(valid_to IS NULL OR valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))",
                Integer.class,
                employee
            ) == 0
        ) {
            throw bad("Pracownik nie jest obecnie zatrudniony.");
        }
    }

    /**
     * Odczytuję podsumowanie organizacji firmy i grup.
     * Zapytania obejmują tabele: org.structure_state, org.board_removal_requests, iam.users, iam.company_owner oraz powiązane dane.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji organizacji firmy i grup przeznaczone do odpowiedzi API
     */
    @GetMapping
    public Map<String, Object> overview(Authentication auth) {
        var actor = access.user(auth);
        boolean admin = access.administrator(auth);
        var result = new LinkedHashMap<String, Object>();
        result.put(
            "revision",
            jdbc.queryForObject("SELECT revision FROM org.structure_state WHERE id=1", Long.class)
        );
        result.put("canManageBoard", access.owner(auth));
        result.put("canManageSupervision", access.owner(auth));
        result.put("canRequestBoardRemoval", access.canRequestBoardRemoval(auth));
        result.put(
            "boardRemovalRequests",
            jdbc.queryForList(
                "SELECT TOP(200) r.id,r.target_user_id AS targetUserId,t.display_name AS target,r.requested_by AS requestedBy,a.display_name AS requester,r.reason,r.status,r.requested_at AS requestedAt,r.decided_at AS decidedAt,d.display_name AS decidedBy FROM org.board_removal_requests r JOIN iam.users t ON t.id=r.target_user_id JOIN iam.users a ON a.id=r.requested_by LEFT JOIN iam.users d ON d.id=r.decided_by WHERE ?=1 OR r.requested_by=? ORDER BY CASE WHEN r.status='PENDING' THEN 0 ELSE 1 END,r.id DESC",
                access.owner(auth),
                actor.id()
            )
        );
        var owners = jdbc.queryForList(
            "SELECT u.id AS userId,u.employee_id AS employeeId,u.display_name AS name,org.is_board_member(u.id) AS onBoard FROM iam.company_owner o JOIN iam.users u ON u.id=o.user_id"
        );
        result.put("owner", owners.isEmpty() ? null : owners.getFirst());
        result.put(
            "board",
            jdbc.queryForList(
                "SELECT DISTINCT u.id AS userId,u.employee_id AS employeeId,u.display_name AS name,org.is_board_member(u.id) AS active,CASE WHEN EXISTS(SELECT 1 FROM org.board_removal_requests br WHERE br.target_user_id=u.id AND br.status='PENDING') THEN CAST(1 AS bit) ELSE CAST(0 AS bit) END AS removalPending FROM iam.users u JOIN iam.user_roles ur ON ur.user_id=u.id JOIN iam.roles r ON r.id=ur.role_id WHERE r.code='BOARD_MEMBER' AND ur.department_id IS NULL ORDER BY u.display_name"
            )
        );
        var departments = jdbc.queryForList(
            "SELECT d.id,d.name,s.board_user_id AS boardUserId,CASE WHEN org.is_board_member(s.board_user_id)=1 THEN u.display_name END AS boardName FROM org.departments d LEFT JOIN org.department_supervision s ON s.department_id=d.id LEFT JOIN iam.users u ON u.id=s.board_user_id WHERE d.is_active=1 ORDER BY d.name"
        );
        for (var dept : departments) {
            long id = ((Number) dept.get("id")).longValue();
            dept.put(
                "isMember",
                actor.employeeId() != null && access.member(actor.employeeId(), id)
            );
            dept.put("canManageHeads", access.canManageHeads(auth, id));
            dept.put("canManageGroups", access.groups(auth, id));
            dept.put(
                "heads",
                jdbc.queryForList(
                    "SELECT DISTINCT u.id AS userId,u.employee_id AS employeeId,u.display_name AS name,CASE WHEN u.is_enabled=1 AND org.is_current_member(u.employee_id,?)=1 THEN CAST(1 AS bit) ELSE CAST(0 AS bit) END AS active FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id JOIN iam.users u ON u.id=ur.user_id WHERE r.code='DEPARTMENT_HEAD' AND ur.department_id=? ORDER BY u.display_name",
                    id,
                    id
                )
            );
        }
        result.put("departments", departments);
        var groups = new ArrayList<Map<String, Object>>();
        for (var row : jdbc.queryForList(
            "SELECT g.*,e.first_name+N' '+e.last_name AS leader FROM org.work_groups g JOIN hr.employees e ON e.id=g.leader_employee_id ORDER BY g.is_active DESC,g.name"
        )) {
            if (
                canView(auth, row) &&
                ((Boolean) row.get("is_active") ||
                    access.groups(auth, ((Number) row.get("department_id")).longValue()))
            ) {
                groups.add(groupDto(auth, row));
            }
        }
        result.put("groups", groups);
        return result;
    }

    /**
     * Odczytuję listę osób dla organizacji firmy i grup.
     * Zapytania obejmują tabele: hr.employees, iam.users, hr.employment_periods.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param departmentId identyfikator działu ({@code Long})
     * @return kolekcja wyników dotyczących organizacji firmy i grup
     */
    @GetMapping("/people")
    public List<Map<String, Object>> people(
        Authentication auth,
        @RequestParam(required = false) Long departmentId
    ) {
        if (departmentId == null) {
            access.require(access.administrator(auth));
            return jdbc.queryForList(
                "SELECT e.id,e.first_name+N' '+e.last_name AS name,u.id AS userId FROM hr.employees e LEFT JOIN iam.users u ON u.employee_id=e.id AND u.is_enabled=1 WHERE EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=e.id AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))) ORDER BY e.last_name,e.first_name,e.id"
            );
        }
        access.require(
            access.oversees(auth, departmentId) ||
                access.groups(auth, departmentId) ||
                leadsDepartmentGroup(auth, departmentId)
        );
        return jdbc.queryForList(
            "SELECT e.id,e.first_name+N' '+e.last_name AS name,u.id AS userId FROM hr.employees e LEFT JOIN iam.users u ON u.employee_id=e.id AND u.is_enabled=1 WHERE org.is_current_member(e.id,?)=1 ORDER BY e.last_name,e.first_name,e.id",
            departmentId
        );
    }

    /**
     * Obsługuję powołanie w zakresie organizacji firmy i grup.
     * Zapytania obejmują tabele: hr.employees, iam.company_owner, iam.roles, iam.user_roles.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Appointment ({@code Appointment})
     * Nie zwracam wartości.
     */
    @PostMapping("/appointments")
    @Transactional
    public void appointment(Authentication auth, @Valid @RequestBody Appointment input) {
        var actor = access.user(auth);
        boolean board = input.kind().equals("BOARD_MEMBER");
        if (board) {
            access.require(access.owner(auth));
            if (input.departmentId() != null) {
                throw bad("Członek zarządu ma zakres całej firmy.");
            }
        } else {
            if (input.departmentId() == null) {
                throw bad("Wybierz dział.");
            }
            access.require(access.canManageHeads(auth, input.departmentId()));
        }
        lockStructure(input.expectedRevision());
        access.require(
            board ? access.owner(auth) : access.canManageHeads(auth, input.departmentId())
        );
        jdbc.queryForList(
            "SELECT id FROM hr.employees WITH(UPDLOCK,HOLDLOCK) WHERE id=?",
            input.employeeId()
        );
        var target = employeeAccount(input.employeeId());
        long user = ((Number) target.get("id")).longValue();
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM iam.company_owner WHERE user_id=?",
                Integer.class,
                user
            ) > 0 &&
            !board
        ) {
            throw bad(
                "Właściciel pozostaje osobną funkcją nadrzędną; nie powołuj go tym formularzem na szefa działu."
            );
        }
        if (input.enabled()) {
            employed(input.employeeId());
            if (!Boolean.TRUE.equals(target.get("is_enabled"))) {
                throw bad("Konto pracownika jest wyłączone.");
            }
            if (!board && !access.member(input.employeeId(), input.departmentId())) {
                throw bad("Szef musi być obecnie przypisany do tego działu.");
            }
        }
        String scope = board ? "department_id IS NULL" : "department_id=?";
        var args = new ArrayList<Object>(List.of(user, input.kind()));
        if (!board) {
            args.add(input.departmentId());
        }
        long role = jdbc.queryForObject(
            "SELECT id FROM iam.roles WHERE code=?",
            Long.class,
            input.kind()
        );
        var rows = jdbc.queryForList(
            "SELECT ur.id FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id WHERE ur.user_id=? AND r.code=? AND " +
                scope,
            args.toArray()
        );
        if (input.enabled() && rows.isEmpty()) {
            jdbc.update(
                "INSERT iam.user_roles(user_id,role_id,department_id,assigned_by) VALUES (?,?,?,?)",
                user,
                role,
                input.departmentId(),
                actor.id()
            );
        }
        if (!input.enabled()) {
            for (var row : rows) {
                jdbc.update("DELETE iam.user_roles WHERE id=?", row.get("id"));
            }
        }
        if (board && !input.enabled()) {
            jdbc.update("DELETE org.department_supervision WHERE board_user_id=?", user);
            cancelRemovalRequests(user, actor.id());
        }
        advance();
        employeeHistory(
            UUID.randomUUID(),
            input.employeeId(),
            actor.id(),
            "organization.appointment",
            board ? "organization.board" : "organization.head",
            rows.isEmpty() ? null : input.kind(),
            input.enabled() ? input.kind() : null
        );
        audit(
            actor.id(),
            "organization.appointment",
            "employee",
            Long.toString(input.employeeId()),
            "{\"kind\":\"" +
                input.kind() +
                "\",\"enabled\":" +
                input.enabled() +
                ",\"departmentId\":" +
                input.departmentId() +
                "}"
        );
    }

    /**
     * Zapisuję powiadomienie dla wskazanego użytkownika.
     * @param target miejsce docelowe lub wskazany zasób ({@code long})
     * @param actor autor operacji ({@code long})
     * @param title tytuł elementu ({@code String})
     * @param body treść żądania ({@code String})
     * Nie zwracam wartości.
     */
    private void notifyUser(long target, long actor, String title, String body) {
        long id = jdbc.queryForObject(
            "INSERT workspace.notifications(created_by,title,body,target_kind) OUTPUT INSERTED.id VALUES(?,?,?,'ORGANIZATION')",
            Long.class,
            actor,
            title,
            body
        );
        jdbc.update(
            "INSERT workspace.notification_recipients(notification_id,user_id) VALUES(?,?)",
            id,
            target
        );
    }

    /**
     * Zamykam nieaktualne wnioski o odwołanie ze zmienionej funkcji.
     * Zapytania obejmują tabele: org.board_removal_requests.
     * @param target miejsce docelowe lub wskazany zasób ({@code long})
     * @param actor autor operacji ({@code long})
     * Nie zwracam wartości.
     */
    private void cancelRemovalRequests(long target, long actor) {
        jdbc.update(
            "UPDATE org.board_removal_requests SET status='CANCELLED',decided_by=?,decided_at=SYSUTCDATETIME() WHERE target_user_id=? AND status='PENDING'",
            actor,
            target
        );
    }

    /**
     * Tworzę wniosek o odwołanie członka zarządu wymagający decyzji właściciela.
     * Zapytania obejmują tabele: iam.user_roles, iam.roles, org.board_removal_requests, iam.company_owner.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ RemovalRequest ({@code RemovalRequest})
     * @return dane operacji organizacji firmy i grup przeznaczone do odpowiedzi API
     */
    @PostMapping("/board-removals")
    @Transactional
    public Object requestBoardRemoval(
        Authentication auth,
        @Valid @RequestBody RemovalRequest input
    ) {
        access.require(access.canRequestBoardRemoval(auth));
        lockStructure(input.expectedRevision());
        access.require(access.canRequestBoardRemoval(auth));
        var roles = jdbc.queryForList(
            "SELECT ur.id FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id WHERE ur.user_id=? AND ur.department_id IS NULL AND r.code='BOARD_MEMBER'",
            Long.class,
            input.targetUserId()
        );
        if (roles.isEmpty()) {
            throw bad("Wybrana osoba nie ma powołania do zarządu.");
        }
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM org.board_removal_requests WHERE target_user_id=? AND status='PENDING'",
                Integer.class,
                input.targetUserId()
            ) > 0
        ) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Wniosek o odwołanie tej osoby czeka już na decyzję właściciela."
            );
        }
        long actor = access.user(auth).id();
        long id = jdbc.queryForObject(
            "INSERT org.board_removal_requests(target_user_id,appointment_id,requested_by,reason) OUTPUT INSERTED.id VALUES(?,?,?,?)",
            Long.class,
            input.targetUserId(),
            roles.getFirst(),
            actor,
            input.reason().strip()
        );
        notifyUser(
            jdbc.queryForObject("SELECT user_id FROM iam.company_owner", Long.class),
            actor,
            "Wniosek o odwołanie z zarządu",
            "Nowy wniosek o odwołanie członka zarządu czeka na Twoją decyzję. Otwórz Organizację i sprawdź uzasadnienie. Sam wniosek nie zmienia funkcji."
        );
        advance();
        audit(
            actor,
            "organization.board.removal.request",
            "board_removal_request",
            Long.toString(id),
            "{}"
        );
        return Map.of("id", id);
    }

    /**
     * Zapisuję decyzję właściciela dotyczącą odwołania członka zarządu.
     * Zapytania obejmują tabele: org.board_removal_requests, iam.user_roles, iam.roles, iam.users.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją organizacji firmy i grup ({@code long})
     * @param input dane operacji opisane przez typ RemovalDecision ({@code RemovalDecision})
     * Nie zwracam wartości.
     */
    @PostMapping("/board-removals/{id}/decision")
    @Transactional
    public void decideBoardRemoval(
        Authentication auth,
        @PathVariable long id,
        @Valid @RequestBody RemovalDecision input
    ) {
        access.require(access.owner(auth));
        lockStructure(input.expectedRevision());
        access.require(access.owner(auth));
        var rows = jdbc.queryForList(
            "SELECT * FROM org.board_removal_requests WITH(UPDLOCK,HOLDLOCK) WHERE id=?",
            id
        );
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        var request = rows.getFirst();
        if (!request.get("status").equals("PENDING")) {
            throw conflict();
        }
        long actor = access.user(auth).id(),
            target = ((Number) request.get("target_user_id")).longValue();
        if (input.approved()) {
            int changed = jdbc.update(
                "DELETE ur FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id WHERE ur.id=? AND ur.user_id=? AND ur.department_id IS NULL AND r.code='BOARD_MEMBER'",
                request.get("appointment_id"),
                target
            );
            if (changed != 1) {
                throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Powołanie zmieniło się od złożenia wniosku. Odrzuć nieaktualny wniosek."
                );
            }
            jdbc.update("DELETE org.department_supervision WHERE board_user_id=?", target);
            var employee = jdbc.queryForList(
                "SELECT employee_id FROM iam.users WHERE id=? AND employee_id IS NOT NULL",
                Long.class,
                target
            );
            if (!employee.isEmpty()) {
                employeeHistory(
                    UUID.randomUUID(),
                    employee.getFirst(),
                    actor,
                    "organization.appointment",
                    "organization.board",
                    "BOARD_MEMBER",
                    null
                );
            }
        }
        jdbc.update(
            "UPDATE org.board_removal_requests SET status=?,decided_by=?,decided_at=SYSUTCDATETIME() WHERE id=?",
            input.approved() ? "APPROVED" : "REJECTED",
            actor,
            id
        );
        notifyUser(
            ((Number) request.get("requested_by")).longValue(),
            actor,
            "Decyzja właściciela",
            input.approved()
                ? "Właściciel zatwierdził wniosek o odwołanie z zarządu. Szczegóły są w Organizacji."
                : "Właściciel odrzucił wniosek o odwołanie z zarządu. Funkcja pozostaje bez zmian."
        );
        advance();
        audit(
            actor,
            input.approved()
                ? "organization.board.removal.approve"
                : "organization.board.removal.reject",
            "board_removal_request",
            Long.toString(id),
            "{}"
        );
    }

    /**
     * Zmieniam udział właściciela w zarządzie.
     * Zapytania obejmują tabele: iam.user_roles, iam.roles.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ OwnerBoard ({@code OwnerBoard})
     * Nie zwracam wartości.
     */
    @PostMapping("/owner-board")
    @Transactional
    public void ownerBoard(Authentication auth, @Valid @RequestBody OwnerBoard input) {
        access.require(access.owner(auth));
        lockStructure(input.expectedRevision());
        access.require(access.owner(auth));
        var actor = access.user(auth);
        var roles = jdbc.queryForList(
            "SELECT ur.id FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id WHERE ur.user_id=? AND ur.department_id IS NULL AND r.code='BOARD_MEMBER'",
            Long.class,
            actor.id()
        );
        if (input.enabled() && roles.isEmpty()) {
            jdbc.update(
                "INSERT iam.user_roles(user_id,role_id,assigned_by) SELECT ?,id,? FROM iam.roles WHERE code='BOARD_MEMBER'",
                actor.id(),
                actor.id()
            );
        }
        if (!input.enabled()) {
            for (long role : roles) {
                jdbc.update("DELETE iam.user_roles WHERE id=?", role);
            }
            jdbc.update("DELETE org.department_supervision WHERE board_user_id=?", actor.id());
            cancelRemovalRequests(actor.id(), actor.id());
        }
        advance();
        if (actor.employeeId() != null) {
            employeeHistory(
                UUID.randomUUID(),
                actor.employeeId(),
                actor.id(),
                "organization.appointment",
                "organization.board",
                roles.isEmpty() ? null : "BOARD_MEMBER",
                input.enabled() ? "BOARD_MEMBER" : null
            );
        }
        audit(
            actor.id(),
            "organization.owner.board",
            "user",
            Long.toString(actor.id()),
            "{\"enabled\":" + input.enabled() + "}"
        );
    }

    /**
     * Zapisuję nadzór w zakresie organizacji firmy i grup.
     * Zapytania obejmują tabele: org.departments.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Supervision ({@code Supervision})
     * Nie zwracam wartości.
     */
    @PostMapping("/supervision")
    @Transactional
    public void supervision(Authentication auth, @Valid @RequestBody Supervision input) {
        access.require(access.owner(auth));
        lockStructure(input.expectedRevision());
        access.require(access.owner(auth));
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM org.departments WHERE id=? AND is_active=1",
                Integer.class,
                input.departmentId()
            ) != 1
        ) {
            throw bad("Wybierz aktywny dział.");
        }
        if (input.boardUserId() != null && !access.board(input.boardUserId())) {
            throw bad("Wybierz aktywnego członka zarządu.");
        }
        jdbc.update(
            "DELETE org.department_supervision WHERE department_id=?",
            input.departmentId()
        );
        if (input.boardUserId() != null) {
            jdbc.update(
                "INSERT org.department_supervision(department_id,board_user_id) VALUES (?,?)",
                input.departmentId(),
                input.boardUserId()
            );
        }
        advance();
        audit(
            access.user(auth).id(),
            "organization.supervision",
            "department",
            Long.toString(input.departmentId()),
            "{\"boardUserId\":" + input.boardUserId() + "}"
        );
    }

    /**
     * Przygotowuję grupę w zakresie organizacji firmy i grup.
     * Zapytania obejmują tabele: org.work_groups, hr.employees.
     * @param id identyfikator zasobu objętego operacją organizacji firmy i grup ({@code long})
     * @param lock true włącza blokadę rekordu podczas odczytu w transakcji ({@code boolean})
     * @return dane operacji organizacji firmy i grup przeznaczone do odpowiedzi API
     */
    private Map<String, Object> group(long id, boolean lock) {
        var r = jdbc.queryForList(
            "SELECT g.*,e.first_name+N' '+e.last_name AS leader FROM org.work_groups g " +
                (lock ? "WITH(UPDLOCK,HOLDLOCK) " : "") +
                "JOIN hr.employees e ON e.id=g.leader_employee_id WHERE g.id=?",
            id
        );
        if (r.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return r.getFirst();
    }

    /**
     * Sprawdzam, czy wykonawca prowadzi tę aktywną grupę, nadal należy do jej działu i nie ma zakazu groups.manage.
     * Zapytania obejmują tabele: iam.user_permission_overrides.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param group dane grupy roboczej ({@code Map<String, Object>})
     * @return true, jeśli pracownik prowadzi aktywną grupę, nadal należy do jej działu i nie ma indywidualnego zakazu groups.manage
     */
    private boolean leader(Authentication auth, Map<String, Object> group) {
        var u = access.user(auth);
        long dept = ((Number) group.get("department_id")).longValue();
        return (
            Boolean.TRUE.equals(group.get("is_active")) &&
            u.employeeId() != null &&
            u.employeeId() == ((Number) group.get("leader_employee_id")).longValue() &&
            access.member(u.employeeId(), dept) &&
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM iam.user_permission_overrides WHERE user_id=? AND permission_code='groups.manage' AND effect='DENY' AND(department_id IS NULL OR department_id=?)",
                Integer.class,
                u.id(),
                dept
            ) == 0
        );
    }

    /**
     * Sprawdzam, czy pracownik prowadzi grupę w wybranym dziale.
     * Zapytania obejmują tabele: org.work_groups.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param dept identyfikator lub dane działu ({@code long})
     * @return true, jeśli wykonawca spełnia warunki lidera przynajmniej jednej aktywnej grupy działu
     */
    private boolean leadsDepartmentGroup(Authentication auth, long dept) {
        var u = access.user(auth);
        if (u.employeeId() == null) {
            return false;
        }
        return jdbc
            .queryForList(
                "SELECT id FROM org.work_groups WHERE department_id=? AND leader_employee_id=? AND is_active=1",
                Long.class,
                dept,
                u.employeeId()
            )
            .stream()
            .anyMatch(id -> leader(auth, group(id, false)));
    }

    /**
     * Sprawdzam prawo do odczytu wskazanego zasobu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param g grupa objęta operacją ({@code Map<String, Object>})
     * @return true, jeśli wykonawca nadzoruje dział, zarządza jego grupami lub jest aktualnym członkiem działu
     */
    private boolean canView(Authentication auth, Map<String, Object> g) {
        long dept = ((Number) g.get("department_id")).longValue();
        var u = access.user(auth);
        return (
            access.oversees(auth, dept) ||
            access.groups(auth, dept) ||
            (u.employeeId() != null && access.member(u.employeeId(), dept))
        );
    }

    /**
     * Składam dane grupy udostępniane interfejsowi.
     * Zapytania obejmują tabele: org.work_group_members, hr.employees.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param g grupa objęta operacją ({@code Map<String, Object>})
     * @return dane operacji organizacji firmy i grup przeznaczone do odpowiedzi API
     */
    private Map<String, Object> groupDto(Authentication auth, Map<String, Object> g) {
        long id = ((Number) g.get("id")).longValue(),
            dept = ((Number) g.get("department_id")).longValue();
        boolean manager = access.groups(auth, dept);
        var m = new LinkedHashMap<String, Object>();
        m.put("id", id);
        m.put("departmentId", dept);
        m.put("name", g.get("name"));
        m.put("purpose", g.get("purpose"));
        m.put("type", g.get("group_type"));
        m.put("active", g.get("is_active"));
        m.put("version", version(g));
        m.put("leaderEmployeeId", g.get("leader_employee_id"));
        m.put("leader", g.get("leader"));
        m.put(
            "leaderEligible",
            access.member(((Number) g.get("leader_employee_id")).longValue(), dept)
        );
        m.put("canEdit", manager);
        m.put("canEditMembers", manager || leader(auth, g));
        m.put(
            "members",
            jdbc.queryForList(
                "SELECT e.id,e.first_name+N' '+e.last_name AS name,org.is_current_member(e.id,?) AS eligible FROM org.work_group_members m JOIN hr.employees e ON e.id=m.employee_id WHERE m.group_id=? AND m.valid_to IS NULL ORDER BY e.last_name,e.first_name,e.id",
                dept,
                id
            )
        );
        return m;
    }

    /**
     * Odczytuję szczegóły organizacji firmy i grup.
     * Zapytania obejmują tabele: audit.events, iam.users.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją organizacji firmy i grup ({@code long})
     * @return dane operacji organizacji firmy i grup przeznaczone do odpowiedzi API
     */
    @GetMapping("/groups/{id}")
    public Map<String, Object> detail(Authentication auth, @PathVariable long id) {
        var g = group(id, false);
        access.require(canView(auth, g));
        var dto = groupDto(auth, g);
        dto.put(
            "history",
            jdbc.queryForList(
                "SELECT TOP(100) a.action,a.occurred_at AS occurredAt,u.display_name AS actor FROM audit.events a LEFT JOIN iam.users u ON u.id=a.actor_user_id WHERE a.entity_type='work_group' AND a.entity_id=? ORDER BY a.id DESC",
                Long.toString(id)
            )
        );
        return dto;
    }

    /**
     * Normalizuję zbiór uczestników i kontroluję ich identyfikatory.
     * Zapytania obejmują tabele: hr.employees, org.work_group_members, org.work_groups.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją organizacji firmy i grup ({@code long})
     * @param dept identyfikator lub dane działu ({@code long})
     * @param leader identyfikator lidera grupy ({@code long})
     * @param ids identyfikatory wybranych elementów ({@code List<Long>})
     * Nie zwracam wartości.
     */
    private void memberSet(Authentication auth, long id, long dept, long leader, List<Long> ids) {
        var members = new TreeSet<Long>(ids);
        members.add(leader);
        if (members.size() > 200) {
            throw bad("Grupa może mieć najwyżej 200 osób, włącznie z liderem.");
        }
        for (Long e : members) {
            jdbc.queryForList("SELECT id FROM hr.employees WITH(UPDLOCK,HOLDLOCK) WHERE id=?", e);
            if (!access.member(e, dept)) {
                throw bad(
                    "Każdy członek i lider muszą być aktualnie zatrudnieni i przypisani do działu grupy."
                );
            }
        }
        var before = jdbc.queryForList(
            "SELECT employee_id FROM org.work_group_members WHERE group_id=? AND valid_to IS NULL",
            Long.class,
            id
        );
        long actor = access.user(auth).id();
        UUID event = UUID.randomUUID();
        String groupName = jdbc.queryForObject(
            "SELECT name FROM org.work_groups WHERE id=?",
            String.class,
            id
        );
        for (Long e : before) {
            if (!members.contains(e)) {
                employeeHistory(
                    event,
                    e,
                    actor,
                    "group.membership",
                    "group.member",
                    groupName,
                    null
                );
            }
        }
        for (Long e : members) {
            if (!before.contains(e)) {
                employeeHistory(
                    event,
                    e,
                    actor,
                    "group.membership",
                    "group.member",
                    null,
                    groupName
                );
            }
        }
        for (Long old : before) {
            if (!members.contains(old)) {
                jdbc.update(
                    "UPDATE org.work_group_members SET valid_to=SYSUTCDATETIME() WHERE group_id=? AND employee_id=? AND valid_to IS NULL",
                    id,
                    old
                );
            }
        }
        for (Long e : members) {
            if (!before.contains(e)) {
                jdbc.update(
                    "INSERT org.work_group_members(group_id,employee_id) VALUES (?,?)",
                    id,
                    e
                );
            }
        }
    }

    /**
     * Zapisuję zmianę konfiguracji lub składu grupy w audycie.
     * Zapytania obejmują tabele: org.work_group_members, org.work_groups.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją organizacji firmy i grup ({@code long})
     * @param action rodzaj akcji do wykonania ({@code String})
     * Nie zwracam wartości.
     */
    private void groupAudit(Authentication auth, long id, String action) {
        String snapshot = jdbc.queryForObject(
            "SELECT (SELECT g.id,g.department_id,g.name,g.purpose,g.group_type,g.leader_employee_id,g.is_active,JSON_QUERY((SELECT employee_id FROM org.work_group_members m WHERE m.group_id=g.id AND m.valid_to IS NULL FOR JSON PATH)) AS members FROM org.work_groups g WHERE g.id=? FOR JSON PATH,WITHOUT_ARRAY_WRAPPER)",
            String.class,
            id
        );
        audit(access.user(auth).id(), action, "work_group", Long.toString(id), snapshot);
    }

    /**
     * Tworzę nowy wpis organizacji firmy i grup.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ GroupInput ({@code GroupInput})
     * @return dane operacji organizacji firmy i grup przeznaczone do odpowiedzi API
     */
    @PostMapping("/groups")
    @Transactional
    public Map<String, Object> create(Authentication auth, @Valid @RequestBody GroupInput input) {
        access.require(access.groups(auth, input.departmentId()));
        if (!input.active()) {
            throw bad("Nowa grupa musi być aktywna.");
        }
        if (!access.member(input.leaderEmployeeId(), input.departmentId())) {
            throw bad("Lider musi być obecnie przypisany do działu grupy.");
        }
        long id = jdbc.queryForObject(
            "INSERT org.work_groups(department_id,name,purpose,group_type,leader_employee_id) OUTPUT INSERTED.id VALUES (?,?,?,?,?)",
            Long.class,
            input.departmentId(),
            input.name().strip(),
            input.purpose(),
            input.type(),
            input.leaderEmployeeId()
        );
        memberSet(auth, id, input.departmentId(), input.leaderEmployeeId(), input.memberIds());
        employeeHistory(
            UUID.randomUUID(),
            input.leaderEmployeeId(),
            access.user(auth).id(),
            "group.leadership",
            "group.leader",
            null,
            input.name().strip()
        );
        access.require(access.groups(auth, input.departmentId()));
        groupAudit(auth, id, "group.create");
        return groupDto(auth, group(id, false));
    }

    /**
     * Zapisuję zmiany organizacji firmy i grup.
     * Zapytania obejmują tabele: org.work_groups.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją organizacji firmy i grup ({@code long})
     * @param input dane operacji opisane przez typ GroupInput ({@code GroupInput})
     * @return dane operacji organizacji firmy i grup przeznaczone do odpowiedzi API
     */
    @PostMapping("/groups/{id}")
    @Transactional
    public Map<String, Object> save(
        Authentication auth,
        @PathVariable long id,
        @Valid @RequestBody GroupInput input
    ) {
        var old = group(id, true);
        long dept = ((Number) old.get("department_id")).longValue();
        access.require(access.groups(auth, dept));
        if (input.departmentId() != dept) {
            throw bad("Dział grupy pozostaje niezmienny. Utwórz osobną grupę dla innego działu.");
        }
        if (!version(old).equals(input.expectedVersion())) {
            throw conflict();
        }
        if (input.active()) {
            memberSet(auth, id, dept, input.leaderEmployeeId(), input.memberIds());
        } else if (
            input.leaderEmployeeId() != ((Number) old.get("leader_employee_id")).longValue()
        ) {
            throw bad("Przy archiwizacji zachowaj dotychczasowego lidera.");
        }
        jdbc.update(
            "UPDATE org.work_groups SET name=?,purpose=?,group_type=?,leader_employee_id=?,is_active=? WHERE id=?",
            input.name().strip(),
            input.purpose(),
            input.type(),
            input.leaderEmployeeId(),
            input.active(),
            id
        );
        if (input.leaderEmployeeId() != ((Number) old.get("leader_employee_id")).longValue()) {
            var event = UUID.randomUUID();
            employeeHistory(
                event,
                ((Number) old.get("leader_employee_id")).longValue(),
                access.user(auth).id(),
                "group.leadership",
                "group.leader",
                (String) old.get("name"),
                null
            );
            employeeHistory(
                event,
                input.leaderEmployeeId(),
                access.user(auth).id(),
                "group.leadership",
                "group.leader",
                null,
                input.name().strip()
            );
        }
        access.require(access.groups(auth, dept));
        groupAudit(auth, id, "group.update");
        return groupDto(auth, group(id, false));
    }

    /**
     * Odczytuję lub sprawdzam uczestników grupy albo wydarzenia.
     * Zapytania obejmują tabele: org.work_groups.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją organizacji firmy i grup ({@code long})
     * @param input dane operacji opisane przez typ MembersInput ({@code MembersInput})
     * @return kolekcja wyników dotyczących organizacji firmy i grup
     */
    @PostMapping("/groups/{id}/members")
    @Transactional
    public Map<String, Object> members(
        Authentication auth,
        @PathVariable long id,
        @Valid @RequestBody MembersInput input
    ) {
        var g = group(id, true);
        long dept = ((Number) g.get("department_id")).longValue();
        access.require(access.groups(auth, dept) || leader(auth, g));
        if (!Boolean.TRUE.equals(g.get("is_active"))) {
            throw bad("Grupa jest zarchiwizowana.");
        }
        if (!version(g).equals(input.expectedVersion())) {
            throw conflict();
        }
        memberSet(
            auth,
            id,
            dept,
            ((Number) g.get("leader_employee_id")).longValue(),
            input.memberIds()
        );
        jdbc.update("UPDATE org.work_groups SET name=name WHERE id=?", id);
        access.require(access.groups(auth, dept) || leader(auth, g));
        groupAudit(auth, id, "group.members.update");
        return groupDto(auth, group(id, false));
    }

    /**
     * Odczytuję informacje organizacyjne pracownika.
     * Zapytania obejmują tabele: iam.user_roles, iam.roles, iam.users, org.department_supervision oraz powiązane dane.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją organizacji firmy i grup ({@code long})
     * @return dane operacji organizacji firmy i grup przeznaczone do odpowiedzi API
     */
    @GetMapping("/employees/{id}")
    public Map<String, Object> employeeInfo(Authentication auth, @PathVariable long id) {
        var u = access.user(auth);
        access.require(u.canViewEmployees() || Objects.equals(u.employeeId(), id));
        var m = new LinkedHashMap<String, Object>();
        m.put("level", jdbc.queryForObject("SELECT org.employee_level(?)", String.class, id));
        m.put(
            "departments",
            jdbc.queryForList(
                "SELECT DISTINCT d.id,d.name, (SELECT STRING_AGG(CONVERT(nvarchar(max),u.display_name),N', ') FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id JOIN iam.users u ON u.id=ur.user_id WHERE ur.department_id=d.id AND r.code='DEPARTMENT_HEAD' AND u.is_enabled=1 AND org.is_current_member(u.employee_id,d.id)=1) AS heads, COALESCE((SELECT u.display_name FROM org.department_supervision s JOIN iam.users u ON u.id=s.board_user_id WHERE s.department_id=d.id AND org.is_board_member(u.id)=1),(SELECT u.display_name FROM iam.company_owner o JOIN iam.users u ON u.id=o.user_id)) AS supervisor FROM hr.employee_departments ed JOIN org.departments d ON d.id=ed.department_id WHERE ed.employee_id=? AND org.is_current_member(?,d.id)=1 AND ed.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ed.valid_to IS NULL OR ed.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))",
                id,
                id
            )
        );
        m.put(
            "groups",
            jdbc.queryForList(
                "SELECT g.id,g.name,g.group_type AS type,g.department_id AS departmentId,CASE WHEN g.leader_employee_id=? THEN 1 ELSE 0 END AS isLeader,e.first_name+N' '+e.last_name AS leader FROM org.work_groups g JOIN org.work_group_members m ON m.group_id=g.id AND m.valid_to IS NULL JOIN hr.employees e ON e.id=g.leader_employee_id WHERE m.employee_id=? AND g.is_active=1 AND org.is_current_member(?,g.department_id)=1 ORDER BY g.name",
                id,
                id,
                id
            )
        );
        return m;
    }
}
