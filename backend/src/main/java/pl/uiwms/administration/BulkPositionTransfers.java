package pl.uiwms.administration;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.identity.CurrentAccess;

/** Atomic transfers of one inactive assignment per employee; payroll and contracts are untouched. */
@RestController
@RequestMapping("/api/v1/employees/bulk-position-transfers")
public class BulkPositionTransfers {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;

    /**
     * Przygotowuję obiekt BulkPositionTransfers z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     */
    public BulkPositionTransfers(JdbcTemplate jdbc, CurrentAccess access) {
        this.jdbc = jdbc;
        this.access = access;
    }

    public record Selected(
        @Positive long employeeId,
        @Positive long assignmentId,
        @NotBlank @Pattern(regexp = "[0-9a-fA-F]{16}") String expectedVersion
    ) {}

    public record Input(
        @Positive long sourcePositionId,
        @Positive long targetPositionId,
        @NotNull LocalDate effectiveFrom,
        @NotNull @Size(min = 1, max = 100) List<@NotNull @Valid Selected> employees,
        @Size(max = 64) String previewToken
    ) {}

    public record Candidate(
        long employeeId,
        long assignmentId,
        String employeeNumber,
        String name,
        String version,
        LocalDate validFrom,
        LocalDate validTo,
        boolean eligible
    ) {}

    public record CandidatePage(List<Candidate> items, long total, int page, int pageSize) {}

    public record Person(
        long employeeId,
        long assignmentId,
        String employeeNumber,
        String name,
        LocalDate previousFrom,
        LocalDate previousTo,
        LocalDate targetTo,
        boolean correction
    ) {}

    public record Preview(
        String token,
        long sourcePositionId,
        String sourcePosition,
        long targetPositionId,
        String targetPosition,
        String department,
        LocalDate effectiveFrom,
        List<Person> employees
    ) {}

    private record Plan(Preview preview, List<Selected> selection) {}

    /**
     * Wyznaczam bieżącą datę używaną przez moduł.
     * @return wynik operacji w postaci LocalDate
     */
    private LocalDate today() {
        return LocalDate.now(ZoneId.of("Europe/Warsaw"));
    }

    /**
     * Sprawdzam wymagany zakres zarządzania przed wykonaniem operacji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return profil sesji ze sprawdzonym zakresem dostępu
     */
    private CurrentAccess.SessionUser manage(Authentication auth) {
        var user = access.require(auth, true);
        access.require(auth, false);
        return user;
    }

    /**
     * Przygotowuję odpowiedź błędu niepoprawnych danych wejściowych.
     * @param text tekst do przetworzenia ({@code String})
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private ResponseStatusException bad(String text) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, text);
    }

    /**
     * Przygotowuję błąd konfliktu stanu lub wersji rekordu.
     * @param text tekst do przetworzenia ({@code String})
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private ResponseStatusException conflict(String text) {
        return new ResponseStatusException(HttpStatus.CONFLICT, text);
    }

    /**
     * Normalizuję lub formatuję datę używaną w operacji.
     * @param value wartość wejściowa do sprawdzenia lub przekształcenia ({@code Object})
     * @return wynik operacji w postaci LocalDate
     */
    private LocalDate date(Object value) {
        return value == null ? null : ((java.sql.Date) value).toLocalDate();
    }

    /**
     * Sprawdzam lub przekształcam wersję rekordu używaną do kontroli równoczesnych zmian.
     * @param row wiersz lub jego indeks ({@code Map<String, Object>})
     * @return tekst ustalony przez metodę dla zbiorowego przenoszenia pracowników
     */
    private String version(Map<String, Object> row) {
        return HexFormat.of().formatHex((byte[]) row.get("version"));
    }

    /**
     * Przygotowuję opcje zbiorowego przenoszenia pracowników.
     * Zapytania obejmują tabele: org.positions, org.departments, hr.employee_departments, hr.employees oraz powiązane dane.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji zbiorowego przenoszenia pracowników przeznaczone do odpowiedzi API
     */
    @GetMapping("/options")
    public Map<String, Object> options(Authentication auth) {
        manage(auth);
        return Map.of(
            "sources",
            jdbc.queryForList(
                """
                SELECT p.id,p.department_id AS departmentId,p.name,d.name AS department,COUNT(DISTINCT e.id) AS employees
                FROM org.positions p JOIN org.departments d ON d.id=p.department_id AND d.is_active=1
                JOIN hr.employee_departments ed ON ed.position_id=p.id AND ed.department_id=p.department_id
                JOIN hr.employees e ON e.id=ed.employee_id
                WHERE p.is_active=0 AND ed.valid_from<=? AND(ed.valid_to IS NULL OR ed.valid_to>=?)
                AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=e.id AND ep.valid_from<=? AND(ep.valid_to IS NULL OR ep.valid_to>=?))
                GROUP BY p.id,p.department_id,p.name,d.name ORDER BY d.name,p.name
                """,
                today(),
                today(),
                today(),
                today()
            ),
            "targets",
            jdbc.queryForList(
                "SELECT p.id,p.department_id AS departmentId,p.name FROM org.positions p JOIN org.departments d ON d.id=p.department_id WHERE p.is_active=1 AND p.accepts_new_assignments=1 AND d.is_active=1 ORDER BY d.name,p.name"
            )
        );
    }

    /**
     * Przygotowuję stanowisko dla zbiorowego przenoszenia pracowników.
     * Zapytania obejmują tabele: org.positions, org.departments.
     * @param id identyfikator zasobu objętego operacją zbiorowego przenoszenia pracowników ({@code long})
     * @param locked zablokowany stan zasobu ({@code boolean})
     * @return dane operacji zbiorowego przenoszenia pracowników przeznaczone do odpowiedzi API
     */
    private Map<String, Object> position(long id, boolean locked) {
        var rows = jdbc.queryForList(
            "SELECT p.*,d.name AS department,d.is_active AS department_active FROM org.positions p " +
                (locked ? "WITH(HOLDLOCK) " : "") +
                "JOIN org.departments d " +
                (locked ? "WITH(HOLDLOCK) " : "") +
                "ON d.id=p.department_id WHERE p.id=?",
            id
        );
        if (rows.isEmpty()) {
            throw bad("Nie znaleziono stanowiska.");
        }
        return rows.getFirst();
    }

    /**
     * Sprawdzam, czy źródłowe przypisanie nadal spełnia warunki przeniesienia.
     * @param source źródło danych ({@code Map<String, Object>})
     * Nie zwracam wartości.
     */
    private void sourceValid(Map<String, Object> source) {
        if (Boolean.TRUE.equals(source.get("is_active"))) {
            throw bad(
                "Wybierz stanowisko dezaktywowane. Stanowisko tylko wycofane nie jest źródłem tej operacji."
            );
        }
        if (!Boolean.TRUE.equals(source.get("department_active"))) {
            throw bad(
                "Dział źródłowy jest nieaktywny. Zmianę działu wykonaj w indywidualnym profilu."
            );
        }
    }

    private static final String CANDIDATES = """
    WITH candidates AS(
      SELECT e.id AS employee_id,e.employee_number,e.first_name,e.last_name,e.email,e.version,ed.id AS assignment_id,ed.valid_from,ed.valid_to,
      ROW_NUMBER() OVER(PARTITION BY e.id ORDER BY ed.id) AS row_number,COUNT(*) OVER(PARTITION BY e.id) AS assignment_count
      FROM hr.employee_departments ed JOIN hr.employees e ON e.id=ed.employee_id
      WHERE ed.position_id=? AND ed.valid_from<=? AND(ed.valid_to IS NULL OR ed.valid_to>=?)
      AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=e.id AND ep.valid_from<=? AND(ep.valid_to IS NULL OR ep.valid_to>=?))
    )
    """;

    /**
     * Odczytuję kandydatów do operacji zbiorowego przenoszenia pracowników.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param sourcePositionId identyfikator stanowiska, z którego przenoszę pracowników ({@code long})
     * @param page numer strony wyników ({@code int})
     * @param q tekst wyszukiwania ({@code String})
     * @return wynik operacji w postaci CandidatePage
     */
    @GetMapping("/candidates")
    public CandidatePage candidates(
        Authentication auth,
        @RequestParam long sourcePositionId,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "") String q
    ) {
        manage(auth);
        sourceValid(position(sourcePositionId, false));
        if (page < 0 || page > 1000000 || q.length() > 300) {
            throw bad("Nieprawidłowe wyszukiwanie lub numer strony.");
        }
        var tokens = q.strip().isEmpty() ? new String[0] : q.strip().split("\\s+");
        if (tokens.length > 12) {
            throw bad("Wpisz najwyżej 12 słów.");
        }
        String where = " WHERE row_number=1";
        var args = new ArrayList<Object>(
            List.of(sourcePositionId, today(), today(), today(), today())
        );
        for (String token : tokens) {
            where +=
                " AND (CONVERT(varchar(30),employee_id) LIKE ? ESCAPE '~' OR employee_number LIKE ? ESCAPE '~' OR first_name LIKE ? ESCAPE '~' OR last_name LIKE ? ESCAPE '~' OR email LIKE ? ESCAPE '~')";
            String pattern =
                "%" +
                token.replace("~", "~~").replace("%", "~%").replace("_", "~_").replace("[", "~[") +
                "%";
            for (int i = 0; i < 5; i++) {
                args.add(pattern);
            }
        }
        long total = jdbc.queryForObject(
            CANDIDATES + " SELECT COUNT_BIG(*) FROM candidates" + where,
            Long.class,
            args.toArray()
        );
        args.add(page * 10);
        var items = jdbc.query(
            CANDIDATES +
                " SELECT * FROM candidates" +
                where +
                " ORDER BY last_name,first_name,employee_id OFFSET ? ROWS FETCH NEXT 10 ROWS ONLY",
            (rs, n) ->
                new Candidate(
                    rs.getLong("employee_id"),
                    rs.getLong("assignment_id"),
                    rs.getString("employee_number"),
                    rs.getString("first_name") + " " + rs.getString("last_name"),
                    HexFormat.of().formatHex(rs.getBytes("version")),
                    rs.getDate("valid_from").toLocalDate(),
                    rs.getDate("valid_to") == null ? null : rs.getDate("valid_to").toLocalDate(),
                    rs.getInt("assignment_count") == 1
                ),
            args.toArray()
        );
        return new CandidatePage(items, total, page, 10);
    }

    /**
     * Wyznaczam plan zbiorowego przenoszenia pracowników.
     * Zapytania obejmują tabele: hr.employees, hr.employee_departments, hr.employment_periods.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Input ({@code Input})
     * @param locked zablokowany stan zasobu ({@code boolean})
     * @return wynik operacji w postaci Plan
     */
    private Plan plan(Authentication auth, Input input, boolean locked) {
        var actor = manage(auth);
        if (input.sourcePositionId() == input.targetPositionId()) {
            throw bad("Wybierz inne stanowisko docelowe.");
        }
        // Both source and destination remain stable until the transaction finishes.
        var positions = new HashMap<Long, Map<String, Object>>();
        for (long id : java.util.stream.LongStream.of(
            input.sourcePositionId(),
            input.targetPositionId()
        )
            .sorted()
            .toArray()) {
            positions.put(id, position(id, locked));
        }
        var source = positions.get(input.sourcePositionId());
        var target = positions.get(input.targetPositionId());
        sourceValid(source);
        if (!Objects.equals(source.get("department_id"), target.get("department_id"))) {
            throw bad(
                "Przeniesienie zbiorowe zachowuje dział. Wybierz stanowisko z tego samego działu."
            );
        }
        if (
            !Boolean.TRUE.equals(target.get("is_active")) ||
            !Boolean.TRUE.equals(target.get("accepts_new_assignments")) ||
            !Boolean.TRUE.equals(target.get("department_active"))
        ) {
            throw bad("Stanowisko docelowe musi być aktywne i dopuszczone do nowych przypisań.");
        }
        var selected = input
            .employees()
            .stream()
            .sorted(Comparator.comparingLong(Selected::employeeId))
            .toList();
        var ids = new HashSet<Long>();
        var people = new ArrayList<Person>();
        var snapshot = new StringBuilder(
            actor.id() +
                "|" +
                today() +
                "|" +
                input.sourcePositionId() +
                "|" +
                version(source) +
                "|" +
                input.targetPositionId() +
                "|" +
                version(target) +
                "|" +
                input.effectiveFrom()
        );
        for (var ref : selected) {
            if (!ids.add(ref.employeeId())) {
                throw bad("Pracownik może wystąpić w operacji tylko raz.");
            }
            var employees = jdbc.queryForList(
                "SELECT * FROM hr.employees " +
                    (locked ? "WITH(UPDLOCK,HOLDLOCK) " : "") +
                    "WHERE id=?",
                ref.employeeId()
            );
            if (employees.isEmpty()) {
                throw conflict("Nie znaleziono wybranego pracownika. Odśwież listę.");
            }
            var employee = employees.getFirst();
            if (!version(employee).equalsIgnoreCase(ref.expectedVersion())) {
                throw conflict(
                    "Dane pracownika ID " +
                        ref.employeeId() +
                        " zmieniły się. Odśwież listę i ponownie wybierz osoby."
                );
            }
            var assignments = jdbc.queryForList(
                "SELECT * FROM hr.employee_departments " +
                    (locked ? "WITH(UPDLOCK,HOLDLOCK) " : "") +
                    "WHERE employee_id=? AND position_id=? AND department_id=? AND valid_from<=? AND(valid_to IS NULL OR valid_to>=?) ORDER BY id",
                ref.employeeId(),
                input.sourcePositionId(),
                source.get("department_id"),
                today(),
                today()
            );
            if (
                assignments.size() != 1 ||
                ((Number) assignments.getFirst().get("id")).longValue() != ref.assignmentId()
            ) {
                throw conflict(
                    "Pracownik ID " +
                        ref.employeeId() +
                        " nie ma już dokładnie jednego bieżącego przypisania do stanowiska źródłowego. Sprawdź profil."
                );
            }
            var assignment = assignments.getFirst();
            var periods = jdbc.queryForList(
                "SELECT * FROM hr.employment_periods " +
                    (locked ? "WITH(HOLDLOCK) " : "") +
                    "WHERE employee_id=? AND valid_from<=? AND(valid_to IS NULL OR valid_to>=?)",
                ref.employeeId(),
                today(),
                today()
            );
            if (periods.size() != 1) {
                throw bad(
                    "Pracownik ID " +
                        ref.employeeId() +
                        " nie ma jednego aktualnego okresu zatrudnienia."
                );
            }
            var period = periods.getFirst();
            LocalDate from = date(assignment.get("valid_from")),
                to = date(assignment.get("valid_to")),
                periodFrom = date(period.get("valid_from")),
                periodTo = date(period.get("valid_to"));
            if (
                input.effectiveFrom().isBefore(from) ||
                input.effectiveFrom().isBefore(periodFrom) ||
                (to != null && input.effectiveFrom().isAfter(to)) ||
                (periodTo != null && input.effectiveFrom().isAfter(periodTo))
            ) {
                throw bad(
                    "Data przeniesienia pracownika ID " +
                        ref.employeeId() +
                        " nie mieści się w bieżącym przypisaniu i okresie zatrudnienia. Sprawdź zaplanowane zmiany w profilu."
                );
            }
            LocalDate targetTo =
                to == null
                    ? periodTo
                    : periodTo == null
                      ? to
                      : to.isBefore(periodTo)
                        ? to
                        : periodTo;
            people.add(
                new Person(
                    ref.employeeId(),
                    ref.assignmentId(),
                    (String) employee.get("employee_number"),
                    employee.get("first_name") + " " + employee.get("last_name"),
                    from,
                    to,
                    targetTo,
                    input.effectiveFrom().equals(from)
                )
            );
            snapshot
                .append('|')
                .append(ref.employeeId())
                .append('|')
                .append(version(employee))
                .append('|')
                .append(people.getLast())
                .append('|')
                .append(assignment.get("position_title"))
                .append('|')
                .append(assignment.get("is_primary"))
                .append('|')
                .append(period.get("id"))
                .append('|')
                .append(periodFrom)
                .append('|')
                .append(periodTo);
        }
        // Explicit scalar fields bind the preview to the relevant assignment and employment period.
        String token;
        try {
            token = HexFormat.of().formatHex(
                java.security.MessageDigest.getInstance("SHA-256").digest(
                    snapshot.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8)
                )
            );
        } catch (java.security.NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
        return new Plan(
            new Preview(
                token,
                input.sourcePositionId(),
                (String) source.get("name"),
                input.targetPositionId(),
                (String) target.get("name"),
                (String) source.get("department"),
                input.effectiveFrom(),
                people
            ),
            selected
        );
    }

    /**
     * Przygotowuję podgląd zbiorowego przenoszenia pracowników.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Input ({@code Input})
     * @return wynik operacji w postaci Preview
     */
    @PostMapping("/preview")
    @Transactional(readOnly = true)
    public Preview preview(Authentication auth, @Valid @RequestBody Input input) {
        return plan(auth, input, false).preview();
    }

    /**
     * Zatwierdzam przygotowane zmiany zbiorowego przenoszenia pracowników.
     * Zapytania obejmują tabele: hr.employee_departments, hr.employees.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Input ({@code Input})
     * @return dane operacji zbiorowego przenoszenia pracowników przeznaczone do odpowiedzi API
     */
    @PostMapping
    @Transactional
    public Map<String, Object> commit(Authentication auth, @Valid @RequestBody Input input) {
        var plan = plan(auth, input, true);
        if (input.previewToken() == null || !plan.preview().token().equals(input.previewToken())) {
            throw conflict(
                "Podsumowanie jest nieaktualne. Sprawdź listę i ponownie przygotuj podgląd. Nie przeniesiono żadnej osoby."
            );
        }
        long actor = manage(auth).id();
        var event = UUID.randomUUID();
        for (var person : plan.preview().employees()) {
            var row = jdbc.queryForMap(
                "SELECT * FROM hr.employee_departments WHERE id=?",
                person.assignmentId()
            );
            if (person.correction()) {
                jdbc.update(
                    "UPDATE hr.employee_departments SET position_id=?,position_title=? WHERE id=?",
                    input.targetPositionId(),
                    plan.preview().targetPosition(),
                    person.assignmentId()
                );
            } else {
                jdbc.update(
                    "UPDATE hr.employee_departments SET valid_to=? WHERE id=?",
                    input.effectiveFrom().minusDays(1),
                    person.assignmentId()
                );
                jdbc.update(
                    "INSERT hr.employee_departments(employee_id,department_id,position_id,position_title,valid_from,valid_to,is_primary) VALUES (?,?,?,?,?,?,?)",
                    person.employeeId(),
                    row.get("department_id"),
                    input.targetPositionId(),
                    plan.preview().targetPosition(),
                    input.effectiveFrom(),
                    person.targetTo(),
                    row.get("is_primary")
                );
            }
            history(
                event,
                person.employeeId(),
                actor,
                "positionId",
                Long.toString(input.sourcePositionId()),
                Long.toString(input.targetPositionId()),
                input.effectiveFrom()
            );
            history(
                event,
                person.employeeId(),
                actor,
                "positionTitle",
                (String) row.get("position_title"),
                plan.preview().targetPosition(),
                input.effectiveFrom()
            );
            history(
                event,
                person.employeeId(),
                actor,
                "department.validFrom",
                person.previousFrom().toString(),
                input.effectiveFrom().toString(),
                input.effectiveFrom()
            );
            jdbc.update(
                "UPDATE hr.employees SET first_name=first_name WHERE id=?",
                person.employeeId()
            );
            jdbc.update(
                "INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) VALUES (?,'employee.bulk-position-transfer','employee',?,?)",
                actor,
                Long.toString(person.employeeId()),
                "{\"batchId\":\"" +
                    event +
                    "\",\"sourcePositionId\":" +
                    input.sourcePositionId() +
                    ",\"targetPositionId\":" +
                    input.targetPositionId() +
                    ",\"effectiveFrom\":\"" +
                    input.effectiveFrom() +
                    "\"}"
            );
        }
        return Map.of(
            "batchId",
            event.toString(),
            "transferred",
            plan.preview().employees().size(),
            "effectiveFrom",
            input.effectiveFrom()
        );
    }

    /**
     * Odczytuję historię zbiorowego przenoszenia pracowników.
     * @param event zdarzenie aplikacji lub interfejsu ({@code UUID})
     * @param employee pracownik objęty operacją ({@code long})
     * @param actor autor operacji ({@code long})
     * @param field nazwa sprawdzanego pola ({@code String})
     * @param oldValue poprzednia wartość ({@code String})
     * @param newValue nowa wartość ({@code String})
     * @param date data używana przez operację ({@code LocalDate})
     * Nie zwracam wartości.
     */
    private void history(
        UUID event,
        long employee,
        long actor,
        String field,
        String oldValue,
        String newValue,
        LocalDate date
    ) {
        jdbc.update(
            "INSERT hr.employee_changes(event_id,employee_id,actor_user_id,action,field_name,old_value,new_value,is_compensation,effective_on) VALUES (?,?,?,'position.bulk-transfer',?,?,?,0,?)",
            event.toString(),
            employee,
            actor,
            field,
            oldValue,
            newValue,
            date
        );
    }
}
