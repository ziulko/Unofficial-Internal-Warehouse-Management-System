package pl.uiwms.departments;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.identity.CurrentAccess;

@Service
public class DepartmentsService {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;
    private final pl.uiwms.governance.ConfigurationHealth health;

    /**
     * Przygotowuję obiekt DepartmentsService z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param health serwis diagnostyki konfiguracji i brakujących uprawnień ({@code pl.uiwms.governance.ConfigurationHealth})
     */
    public DepartmentsService(
        JdbcTemplate jdbc,
        CurrentAccess access,
        pl.uiwms.governance.ConfigurationHealth health
    ) {
        this.jdbc = jdbc;
        this.access = access;
        this.health = health;
    }

    public record Department(
        long id,
        String name,
        boolean canManagePositions,
        boolean canCreateChat,
        boolean canConfigurePool
    ) {}

    public record Position(
        long id,
        long departmentId,
        String name,
        String description,
        boolean active,
        String version,
        long assignments,
        String duties,
        List<String> allowedPermissions,
        List<String> deniedPermissions,
        boolean acceptsNewAssignments,
        long currentEmployees
    ) {}

    public record PermissionOption(String code, String label, boolean canGrant, boolean inPool) {}

    public record Member(
        long employeeId,
        String name,
        String position,
        boolean primary,
        long assignmentId,
        Long positionId,
        boolean accessApproved,
        String accessSource,
        String accessVersion,
        String approvedBy,
        java.time.Instant approvedAt
    ) {}

    public record Detail(
        Department department,
        List<Position> positions,
        List<Member> members,
        List<PermissionOption> permissionOptions,
        List<pl.uiwms.governance.ConfigurationHealth.Warning> warnings
    ) {}

    public record Selection(Long id, String title) {}

    /**
     * Wyznaczam bieżącą datę używaną przez moduł.
     * @return wynik operacji w postaci LocalDate
     */
    private LocalDate today() {
        return LocalDate.now(ZoneId.of("Europe/Warsaw"));
    }

    /**
     * Sprawdzam lub przygotowuję wskazane uprawnienie w jego zakresie.
     * @param user bieżący użytkownik lub login ({@code long})
     * @param code kod elementu lub wynik operacji ({@code String})
     * @param dept identyfikator lub dane działu ({@code long})
     * @return true, jeśli iam.has_permission potwierdzi prawo konta w tym dziale
     */
    private boolean permission(long user, String code, long dept) {
        return Boolean.TRUE.equals(
            jdbc.queryForObject("SELECT iam.has_permission(?,?,?)", Boolean.class, user, code, dept)
        );
    }

    /**
     * Sprawdzam członkostwo w zakresie działów i stanowisk.
     * Zapytania obejmują tabele: hr.employee_departments, hr.employment_periods.
     * @param user profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @param dept identyfikator lub dane działu ({@code long})
     * @return true, jeśli konto ma pracownika z obowiązującym dziś przypisaniem do działu i okresem zatrudnienia
     */
    private boolean member(CurrentAccess.SessionUser user, long dept) {
        return (
            user.employeeId() != null &&
            jdbc.queryForObject(
                """
                SELECT COUNT(*) FROM hr.employee_departments ed WHERE ed.employee_id=? AND ed.department_id=?
                AND ed.valid_from<=? AND (ed.valid_to IS NULL OR ed.valid_to>=?)
                AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=ed.employee_id AND ep.valid_from<=? AND (ep.valid_to IS NULL OR ep.valid_to>=?))
                """,
                Integer.class,
                user.employeeId(),
                dept,
                today(),
                today(),
                today(),
                today()
            ) > 0
        );
    }

    /**
     * Sprawdzam dodatkowe prawa wymagane przez uprzywilejowaną operację.
     * @param user profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @return true dla roli konta ADMIN lub OWNER; sam wynik nie potwierdza szczegółowych uprawnień
     */
    private boolean privileged(CurrentAccess.SessionUser user) {
        return user.role().equals("ADMIN") || user.role().equals("OWNER");
    }

    /**
     * Sprawdzam funkcję szefa działu w aktualnym zakresie.
     * Zapytania obejmują tabele: iam.user_roles, iam.roles.
     * @param user profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @param dept identyfikator lub dane działu ({@code long})
     * @return true, jeśli aktualny członek działu ma w nim rolę DEPARTMENT_HEAD
     */
    private boolean head(CurrentAccess.SessionUser user, long dept) {
        return (
            member(user, dept) &&
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id WHERE ur.user_id=? AND ur.department_id=? AND r.code='DEPARTMENT_HEAD'",
                Integer.class,
                user.id(),
                dept
            ) > 0
        );
    }

    /**
     * Sprawdzam dostęp do działów i stanowisk.
     * Zapytania obejmują tabele: org.departments.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param dept identyfikator lub dane działu ({@code long})
     * @return wynik operacji w postaci Department
     */
    private Department authorized(Authentication auth, long dept) {
        var user = access.user(auth);
        if (
            !permission(user.id(), "department.read", dept) ||
            (!privileged(user) && !member(user, dept))
        ) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        var names = jdbc.queryForList(
            "SELECT name FROM org.departments WHERE id=? AND is_active=1",
            String.class,
            dept
        );
        if (names.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        boolean scope = user.role().equals("OWNER") || user.canManageAccess() || head(user, dept);
        return new Department(
            dept,
            names.getFirst(),
            scope && permission(user.id(), "positions.manage", dept),
            scope && permission(user.id(), "chat.department.create", dept),
            user.canManageAccess() && permission(user.id(), "system.manage", dept)
        );
    }

    /**
     * Odczytuję dane dostępne w zakresie użytkownika dla działów i stanowisk.
     * Zapytania obejmują tabele: org.departments.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return kolekcja wyników dotyczących działów i stanowisk
     */
    public List<Department> mine(Authentication auth) {
        var user = access.user(auth);
        var result = new ArrayList<Department>();
        for (Long id : jdbc.queryForList(
            "SELECT id FROM org.departments WHERE is_active=1 ORDER BY name",
            Long.class
        )) {
            if (
                permission(user.id(), "department.read", id) &&
                (privileged(user) || member(user, id))
            ) {
                result.add(authorized(auth, id));
            }
        }
        return result;
    }

    /**
     * Sprawdzam, czy nadawane prawo mieści się w puli dostępnej osobie delegującej.
     * Zapytania obejmują tabele: org.department_permission_pool, iam.permission_catalog, iam.modules.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param dept identyfikator lub dane działu ({@code long})
     * @param code kod elementu lub wynik operacji ({@code String})
     * @return true, jeśli wykonawca ma prawo, a pula działu i aktywny, wdrożony moduł pozwalają je delegować; uwzględniam też ograniczenie delegowania szefom
     */
    public boolean canDelegate(Authentication auth, long dept, String code) {
        var user = access.user(auth);
        return (
            permission(user.id(), code, dept) &&
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM org.department_permission_pool pool JOIN iam.permission_catalog pc ON pc.permission_code=pool.permission_code JOIN iam.modules m ON m.code=pc.module_code WHERE pool.department_id=? AND pool.permission_code=? AND pool.is_enabled=1 AND pc.is_delegable=1 AND pc.is_implemented=1 AND m.is_active=1 AND m.is_implemented=1 AND(?=1 OR pool.delegate_to_heads=1)",
                Integer.class,
                dept,
                code,
                user.role().equals("OWNER") || user.canManageAccess()
            ) == 1
        );
    }

    /**
     * Odczytuję szczegóły działów i stanowisk.
     * Zapytania obejmują tabele: hr.employee_departments, hr.employees, iam.users, hr.employment_periods oraz powiązane dane.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param dept identyfikator lub dane działu ({@code long})
     * @return wynik operacji w postaci Detail
     */
    public Detail detail(Authentication auth, long dept) {
        var department = authorized(auth, dept);
        var positions = positions(dept, true)
            .stream()
            .filter(p -> department.canManagePositions() || p.active())
            .toList();
        var members = jdbc.query(
            """
            SELECT e.id,e.first_name+N' '+e.last_name AS name,ed.position_title,ed.is_primary,ed.id AS assignment_id,ed.position_id,ed.access_approved,ed.access_source,ed.access_version,ed.access_approved_at,a.display_name AS approved_by FROM hr.employee_departments ed
            JOIN hr.employees e ON e.id=ed.employee_id LEFT JOIN iam.users a ON a.id=ed.access_approved_by WHERE ed.department_id=? AND ed.valid_from<=? AND (ed.valid_to IS NULL OR ed.valid_to>=?)
            AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=e.id AND ep.valid_from<=? AND (ep.valid_to IS NULL OR ep.valid_to>=?))
            ORDER BY e.last_name,e.first_name,e.id
            """,
            (rs, n) ->
                new Member(
                    rs.getLong("id"),
                    rs.getString("name"),
                    rs.getString("position_title"),
                    rs.getBoolean("is_primary"),
                    rs.getLong("assignment_id"),
                    rs.getObject("position_id", Long.class),
                    rs.getBoolean("access_approved"),
                    rs.getString("access_source"),
                    HexFormat.of().formatHex(rs.getBytes("access_version")),
                    rs.getString("approved_by"),
                    rs.getTimestamp("access_approved_at") == null
                        ? null
                        : rs
                              .getTimestamp("access_approved_at")
                              .toLocalDateTime()
                              .toInstant(java.time.ZoneOffset.UTC)
                ),
            dept,
            today(),
            today(),
            today(),
            today()
        );
        var user = access.user(auth);
        var pool = jdbc.query(
            "SELECT p.code,p.label,CASE WHEN pool.permission_code IS NULL THEN CAST(0 AS bit) ELSE CAST(1 AS bit) END AS in_pool FROM org.delegable_permissions p LEFT JOIN org.department_permission_pool pool ON pool.permission_code=p.code AND pool.department_id=? ORDER BY p.label",
            (rs, n) ->
                new PermissionOption(
                    rs.getString("code"),
                    rs.getString("label"),
                    department.canManagePositions() &&
                        canDelegate(auth, dept, rs.getString("code")),
                    rs.getBoolean("in_pool")
                ),
            dept
        );
        return new Detail(
            department,
            positions,
            members,
            pool,
            department.canManagePositions() ? health.department(dept) : List.of()
        );
    }

    /**
     * Odczytuję stanowiska dla działów i stanowisk.
     * Zapytania obejmują tabele: org.position_permissions, hr.employee_departments, hr.employee_changes, hr.employment_periods oraz powiązane dane.
     * @param dept identyfikator lub dane działu ({@code long})
     * @param inactive informacja o nieaktywnym wpisie ({@code boolean})
     * @return kolekcja wyników dotyczących działów i stanowisk
     */
    public List<Position> positions(long dept, boolean inactive) {
        var rules = jdbc.queryForList(
            "SELECT position_id,permission_code,effect FROM org.position_permissions WHERE department_id=? ORDER BY permission_code",
            dept
        );
        return jdbc.query(
            """
            SELECT p.*,(SELECT COUNT_BIG(*) FROM hr.employee_departments ed WHERE ed.position_id=p.id) + CASE WHEN EXISTS(SELECT 1 FROM hr.employee_changes c WHERE c.field_name='positionId' AND(c.old_value=CONVERT(nvarchar(100),p.id) OR c.new_value=CONVERT(nvarchar(100),p.id))) THEN 1 ELSE 0 END AS assignments,
              (SELECT COUNT(DISTINCT ed.employee_id) FROM hr.employee_departments ed WHERE ed.position_id=p.id AND ed.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ed.valid_to IS NULL OR ed.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')) AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=ed.employee_id AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')))) AS current_employees
            FROM org.positions p WHERE p.department_id=? AND ((p.is_active=1 AND p.accepts_new_assignments=1) OR ?=1) ORDER BY p.is_active DESC,p.name
            """,
            (rs, n) -> {
                long id = rs.getLong("id");
                return new Position(
                    id,
                    rs.getLong("department_id"),
                    rs.getString("name"),
                    rs.getString("description"),
                    rs.getBoolean("is_active"),
                    HexFormat.of().formatHex(rs.getBytes("version")),
                    rs.getLong("assignments"),
                    rs.getString("duties"),
                    rules
                        .stream()
                        .filter(
                            r ->
                                ((Number) r.get("position_id")).longValue() == id &&
                                r.get("effect").equals("ALLOW")
                        )
                        .map(r -> (String) r.get("permission_code"))
                        .toList(),
                    rules
                        .stream()
                        .filter(
                            r ->
                                ((Number) r.get("position_id")).longValue() == id &&
                                r.get("effect").equals("DENY")
                        )
                        .map(r -> (String) r.get("permission_code"))
                        .toList(),
                    rs.getBoolean("accepts_new_assignments"),
                    rs.getLong("current_employees")
                );
            },
            dept,
            inactive
        );
    }

    // A free-text legacy request can only resolve an existing dictionary entry.
    // We never create job positions implicitly during employee creation/promotion.
    /**
     * Odszukuję aktywne stanowisko dopuszczające przypisania w wybranym dziale po id lub dawnej nazwie i sprawdzam ich zgodność.
     * Zapytania obejmują tabele: org.positions.
     * @param department dział objęty operacją ({@code long})
     * @param id identyfikator zasobu objętego operacją działów i stanowisk ({@code Long})
     * @param legacyTitle historyczna nazwa stanowiska ({@code String})
     * @return wynik operacji w postaci Selection
     */
    public Selection resolve(long department, Long id, String legacyTitle) {
        if (id == null && (legacyTitle == null || legacyTitle.isBlank())) {
            return new Selection(null, null);
        }
        var rows =
            id == null
                ? jdbc.queryForList(
                      "SELECT id,name FROM org.positions WITH(HOLDLOCK) WHERE department_id=? AND is_active=1 AND accepts_new_assignments=1 AND name_normalized=LOWER(LTRIM(RTRIM(?)))",
                      department,
                      legacyTitle
                  )
                : jdbc.queryForList(
                      "SELECT id,name FROM org.positions WITH(HOLDLOCK) WHERE department_id=? AND is_active=1 AND accepts_new_assignments=1 AND id=?",
                      department,
                      id
                  );
        if (rows.isEmpty()) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Wybierz aktywne stanowisko dopuszczone do nowych przypisań w tym dziale."
            );
        }
        var row = rows.getFirst();
        if (
            id != null &&
            legacyTitle != null &&
            !legacyTitle.isBlank() &&
            !legacyTitle.strip().equalsIgnoreCase((String) row.get("name"))
        ) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Stanowisko musi pochodzić z wybranego słownika."
            );
        }
        return new Selection(((Number) row.get("id")).longValue(), (String) row.get("name"));
    }

    public record Affected(long employeeId, String name, boolean scheduled) {}

    public record Impact(
        String version,
        String token,
        List<Affected> employees,
        List<String> permissions
    ) {}

    /**
     * Wyliczam pracowników i uprawnienia, na które wpłynie planowana zmiana stanowiska.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param dept identyfikator lub dane działu ({@code long})
     * @param id identyfikator zasobu objętego operacją działów i stanowisk ({@code long})
     * @return wynik operacji w postaci Impact
     */
    public Impact impact(Authentication auth, long dept, long id) {
        manage(auth, dept);
        return impact(dept, id);
    }

    /**
     * Wyliczam pracowników i uprawnienia, na które wpłynie planowana zmiana stanowiska.
     * Zapytania obejmują tabele: org.positions, hr.employee_departments, hr.employment_periods, hr.employees oraz powiązane dane.
     * @param dept identyfikator lub dane działu ({@code long})
     * @param id identyfikator zasobu objętego operacją działów i stanowisk ({@code long})
     * @return wynik operacji w postaci Impact
     */
    private Impact impact(long dept, long id) {
        var versions = jdbc.queryForList(
            "SELECT version FROM org.positions WHERE id=? AND department_id=?",
            id,
            dept
        );
        if (versions.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        String version = HexFormat.of().formatHex((byte[]) versions.getFirst().get("version"));
        var employees = jdbc.query(
            """
            SELECT DISTINCT e.id,e.first_name+N' '+e.last_name AS name,CASE WHEN EXISTS(SELECT 1 FROM hr.employee_departments cur WHERE cur.employee_id=e.id AND cur.position_id=ed.position_id AND cur.valid_from<=? AND(cur.valid_to IS NULL OR cur.valid_to>=?)) AND EXISTS(SELECT 1 FROM hr.employment_periods current_ep WHERE current_ep.employee_id=e.id AND current_ep.valid_from<=? AND(current_ep.valid_to IS NULL OR current_ep.valid_to>=?)) THEN 0 ELSE 1 END AS scheduled
            FROM hr.employee_departments ed JOIN hr.employees e ON e.id=ed.employee_id
            WHERE ed.position_id=? AND ed.department_id=? AND(ed.valid_to IS NULL OR ed.valid_to>=?)
            AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=e.id AND(ep.valid_to IS NULL OR ep.valid_to>=?) AND(ep.valid_to IS NULL OR ep.valid_to>=ed.valid_from) AND(ed.valid_to IS NULL OR ep.valid_from<=ed.valid_to))
            ORDER BY e.id
            """,
            (rs, n) ->
                new Affected(rs.getLong("id"), rs.getString("name"), rs.getBoolean("scheduled")),
            today(),
            today(),
            today(),
            today(),
            id,
            dept,
            today(),
            today()
        );
        var permissions = jdbc.queryForList(
            "SELECT permission_code FROM org.position_permissions WHERE position_id=? AND effect='ALLOW' ORDER BY permission_code",
            String.class,
            id
        );
        String value = version + employees.toString() + permissions.toString();
        try {
            return new Impact(
                version,
                HexFormat.of().formatHex(
                    java.security.MessageDigest.getInstance("SHA-256").digest(
                        value.getBytes(java.nio.charset.StandardCharsets.UTF_8)
                    )
                ),
                employees,
                permissions
            );
        } catch (java.security.NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    /**
     * Sprawdzam wymagany zakres zarządzania przed wykonaniem operacji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param dept identyfikator lub dane działu ({@code long})
     * Nie zwracam wartości.
     */
    private void manage(Authentication auth, long dept) {
        if (!authorized(auth, dept).canManagePositions()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
    }

    /**
     * Zapisuję zmiany działów i stanowisk.
     * Zapytania obejmują tabele: org.position_permissions, org.positions, org.department_permission_pool.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param dept identyfikator lub dane działu ({@code long})
     * @param id identyfikator zasobu objętego operacją działów i stanowisk ({@code Long})
     * @param input dane operacji opisane przez typ DepartmentsController.PositionInput ({@code DepartmentsController.PositionInput})
     * @return wynik operacji w postaci Detail
     */
    @Transactional
    public Detail save(
        Authentication auth,
        long dept,
        Long id,
        DepartmentsController.PositionInput input
    ) {
        manage(auth, dept);
        var actor = access.user(auth);
        String name = input.name().strip().replaceAll("\\s+", " ");
        if (name.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Podaj nazwę stanowiska.");
        }
        Map<String, String> before = new HashMap<>();
        boolean reactivating = false;
        boolean accepts =
            input.acceptsNewAssignments() == null ? true : input.acceptsNewAssignments();
        if (id != null) {
            lock(dept, id, input.expectedVersion());
            for (var row : jdbc.queryForList(
                "SELECT permission_code,effect FROM org.position_permissions WHERE position_id=?",
                id
            )) {
                before.put((String) row.get("permission_code"), (String) row.get("effect"));
            }
            var state = jdbc.queryForMap(
                "SELECT is_active,accepts_new_assignments FROM org.positions WHERE id=?",
                id
            );
            boolean activeBefore = Boolean.TRUE.equals(state.get("is_active"));
            boolean acceptsBefore = Boolean.TRUE.equals(state.get("accepts_new_assignments"));
            if (input.acceptsNewAssignments() == null) {
                accepts = (!activeBefore && input.active()) || acceptsBefore;
            }
            if (activeBefore != input.active() || acceptsBefore != (input.active() && accepts)) {
                var currentImpact = impact(dept, id);
                if (!currentImpact.token().equals(input.impactToken())) {
                    throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "Najpierw sprawdź listę pracowników i potwierdź zmianę. Przypisania mogły się zmienić."
                    );
                }
            }
            reactivating = input.active() && (!activeBefore || (!acceptsBefore && accepts));
        }
        var allowed =
            input.allowedPermissions() == null
                ? before
                      .entrySet()
                      .stream()
                      .filter(e -> e.getValue().equals("ALLOW"))
                      .map(Map.Entry::getKey)
                      .toList()
                : input.allowedPermissions();
        List<String> denied;
        var pool = jdbc.queryForList(
            "SELECT permission_code FROM org.department_permission_pool WHERE department_id=?",
            String.class,
            dept
        );
        denied = pool
            .stream()
            .filter(code -> !allowed.contains(code))
            .toList();
        if (
            !pool.containsAll(allowed) ||
            !pool.containsAll(denied) ||
            allowed.stream().anyMatch(denied::contains)
        ) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Wybierz wyłącznie uprawnienia z puli tego działu. Uprawnienia HR, haseł i administracji nie mogą być delegowane przez stanowisko."
            );
        }
        for (String code : allowed) {
            if (
                (reactivating || !"ALLOW".equals(before.get(code))) &&
                !canDelegate(auth, dept, code)
            ) {
                throw new ResponseStatusException(
                    HttpStatus.FORBIDDEN,
                    "Nie możesz nadać uprawnienia, którego sam nie posiadasz w tym dziale."
                );
            }
        }
        for (var rule : before.entrySet()) {
            if (
                rule.getValue().equals("DENY") &&
                !denied.contains(rule.getKey()) &&
                !canDelegate(auth, dept, rule.getKey())
            ) {
                throw new ResponseStatusException(
                    HttpStatus.FORBIDDEN,
                    "Nie możesz zdjąć zakazu poza swoim zakresem uprawnień."
                );
            }
        }
        if (id == null) {
            id = jdbc.queryForObject(
                "INSERT org.positions(department_id,name,description,is_active,accepts_new_assignments) OUTPUT INSERTED.id VALUES (?,?,?,?,?)",
                Long.class,
                dept,
                name,
                input.description(),
                input.active(),
                input.active() && accepts
            );
        } else {
            jdbc.update(
                "UPDATE org.positions SET name=?,description=?,is_active=?,accepts_new_assignments=? WHERE department_id=? AND id=?",
                name,
                input.description(),
                input.active(),
                input.active() && accepts,
                dept,
                id
            );
        }
        jdbc.update("UPDATE org.positions SET duties=? WHERE id=?", input.duties(), id);
        jdbc.update("DELETE org.position_permissions WHERE position_id=?", id);
        for (String code : new HashSet<>(allowed)) {
            jdbc.update(
                "INSERT org.position_permissions(position_id,department_id,permission_code,effect) VALUES (?,?,?,'ALLOW')",
                id,
                dept,
                code
            );
        }
        for (String code : new HashSet<>(denied)) {
            jdbc.update(
                "INSERT org.position_permissions(position_id,department_id,permission_code,effect) VALUES (?,?,?,'DENY')",
                id,
                dept,
                code
            );
        }
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) SELECT ?,'position.save','position',?,(SELECT id,name,is_active,accepts_new_assignments FROM org.positions WHERE id=? FOR JSON PATH,WITHOUT_ARRAY_WRAPPER)",
            actor.id(),
            Long.toString(id),
            id
        );
        return detail(auth, dept);
    }

    /**
     * Zakładam XLOCK na stanowisko w dziale i sprawdzam zgodność rowversion; brak rekordu to 404, a inna wersja to 409.
     * Zapytania obejmują tabele: org.positions.
     * @param dept identyfikator lub dane działu ({@code long})
     * @param id identyfikator zasobu objętego operacją działów i stanowisk ({@code long})
     * @param version wersja rekordu lub formatu ({@code String})
     * Nie zwracam wartości.
     */
    private void lock(long dept, long id, String version) {
        var rows = jdbc.queryForList(
            "SELECT version FROM org.positions WITH(XLOCK,HOLDLOCK) WHERE id=? AND department_id=?",
            id,
            dept
        );
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        if (
            !HexFormat.of()
                .formatHex((byte[]) rows.getFirst().get("version"))
                .equals(version)
        ) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Stanowisko zostało zmienione. Odśwież listę."
            );
        }
    }

    /**
     * Usuwam wskazany wpis działów i stanowisk.
     * Zapytania obejmują tabele: hr.employee_departments, hr.employee_changes.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param dept identyfikator lub dane działu ({@code long})
     * @param id identyfikator zasobu objętego operacją działów i stanowisk ({@code long})
     * @param version wersja rekordu lub formatu ({@code String})
     * @return wynik operacji w postaci Detail
     */
    @Transactional
    public Detail remove(Authentication auth, long dept, long id, String version) {
        manage(auth, dept);
        lock(dept, id, version);
        if (
            Boolean.TRUE.equals(
                jdbc.queryForObject(
                    "SELECT CASE WHEN EXISTS(SELECT 1 FROM hr.employee_departments WHERE position_id=?) OR EXISTS(SELECT 1 FROM hr.employee_changes WHERE field_name='positionId' AND(old_value=CONVERT(nvarchar(100),?) OR new_value=CONVERT(nvarchar(100),?))) THEN CAST(1 AS bit) ELSE CAST(0 AS bit) END",
                    Boolean.class,
                    id,
                    id,
                    id
                )
            )
        ) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Stanowisko jest użyte w historii pracowników. Dezaktywuj je zamiast usuwać."
            );
        }
        jdbc.update(
            "DELETE org.position_permissions WHERE position_id=? AND department_id=?",
            id,
            dept
        );
        jdbc.update("DELETE org.positions WHERE id=? AND department_id=?", id, dept);
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id) VALUES (?,'position.delete','position',?)",
            access.user(auth).id(),
            Long.toString(id)
        );
        return detail(auth, dept);
    }
}
