package pl.uiwms.administration;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.departments.DepartmentsService;
import pl.uiwms.identity.AccountsController.AccountInput;
import pl.uiwms.identity.AccountsService;
import pl.uiwms.identity.CurrentAccess;

@RestController
@RequestMapping("/api/v1/employees")
public class EmployeesController {

    private final EmployeeService service;

    /**
     * Przygotowuję obiekt EmployeesController z przekazanych danych i zależności.
     * @param service serwis realizujący operację biznesową ({@code EmployeeService})
     */
    public EmployeesController(EmployeeService service) {
        this.service = service;
    }

    /**
     * Odczytuję listę pracowników.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param page numer strony wyników ({@code int})
     * @param q tekst wyszukiwania ({@code String})
     * @param attentionOnly flaga ograniczająca wynik do pozycji wymagających uwagi ({@code boolean})
     * @return kolekcja wyników dotyczących pracowników
     */
    @GetMapping
    public EmployeePage list(
        Authentication auth,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "") String q,
        @RequestParam(defaultValue = "false") boolean attentionOnly
    ) {
        return service.list(auth, page, q, attentionOnly);
    }

    /**
     * Przygotowuję opcje pracowników.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return wynik operacji w postaci Options
     */
    @GetMapping("/options")
    public Options options(Authentication auth) {
        return service.options(auth);
    }

    /**
     * Odczytuję profil w zakresie pracowników.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją pracowników ({@code long})
     * @return wynik operacji w postaci Profile
     */
    @GetMapping("/{id}")
    public Profile profile(Authentication auth, @PathVariable long id) {
        return service.profile(auth, id);
    }

    /**
     * Odczytuję własny profil pracowniczy powiązany z bieżącym kontem.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return profil bieżącej sesji z uprawnieniami i powiązaniem pracownika
     */
    @GetMapping("/me")
    public Profile me(Authentication auth) {
        return service.ownProfile(auth);
    }

    /**
     * Tworzę nowy wpis pracowników.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ NewEmployee ({@code NewEmployee})
     * @return wynik operacji w postaci Profile
     */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Profile create(Authentication auth, @Valid @RequestBody NewEmployee input) {
        return service.create(auth, input);
    }

    public record Employee(
        long id,
        String employeeNumber,
        String firstName,
        String lastName,
        String email,
        LocalDate hiredOn,
        LocalDate leftOn,
        String departments,
        String version,
        List<String> positionWarnings,
        String organizationLevel,
        String leadingGroups
    ) {}

    public record Attention(
        long total,
        long missingPosition,
        long inactivePosition,
        long retiredPosition,
        long inactiveDepartment,
        long pendingAccess
    ) {}

    public record EmployeePage(
        List<Employee> items,
        int page,
        int pageSize,
        long total,
        Attention attention,
        List<pl.uiwms.governance.ConfigurationHealth.Warning> configurationWarnings
    ) {}

    public record Option(long id, String name) {}

    public record Options(
        List<Option> departments,
        List<Option> contractTypes,
        List<DepartmentsService.Position> positions
    ) {}

    public record Assignment(
        long id,
        long departmentId,
        Long positionId,
        String department,
        String positionTitle,
        LocalDate validFrom,
        LocalDate validTo,
        boolean accessApproved,
        String accessSource
    ) {}

    public record Rate(
        BigDecimal amount,
        String currency,
        String rateBasis,
        String amountBasis,
        LocalDate validFrom,
        LocalDate validTo,
        BigDecimal monthlyAmount,
        boolean monthlyEstimated
    ) {}

    public record Contract(
        long id,
        long contractTypeId,
        String number,
        String type,
        LocalDate validFrom,
        LocalDate validTo,
        BigDecimal weeklyHours,
        List<Rate> rates
    ) {}

    public record EmploymentPeriod(long id, LocalDate validFrom, LocalDate validTo) {}

    public record Profile(
        Employee employee,
        List<Assignment> assignments,
        List<Contract> contracts,
        boolean compensationVisible,
        AccountsService.Created createdAccount,
        List<EmploymentPeriod> employmentPeriods
    ) {}

    public record NewEmployee(
        @NotBlank
        @Size(max = 100)
        @Pattern(
            regexp = EmployeeValidation.NAME,
            message = "Imię może zawierać litery, spacje, łączniki i apostrofy; nie może zawierać cyfr."
        )
        String firstName,
        @NotBlank
        @Size(max = 100)
        @Pattern(
            regexp = EmployeeValidation.NAME,
            message = "Nazwisko może zawierać litery, spacje, łączniki i apostrofy; nie może zawierać cyfr."
        )
        String lastName,
        @Email @Size(max = 254) String email,
        @NotNull LocalDate hiredOn,
        @NotNull @Positive Long departmentId,
        @Size(max = 160) String positionTitle,
        @Positive Long positionId,
        @NotNull @Positive Long contractTypeId,
        @NotBlank @Size(max = 80) String contractNumber,
        @NotNull LocalDate validFrom,
        LocalDate validTo,
        @DecimalMin("0.01")
        @DecimalMax("168")
        @Digits(integer = 3, fraction = 2)
        BigDecimal weeklyHours,
        @DecimalMin("0") @Digits(integer = 15, fraction = 4) BigDecimal rateAmount,
        @Pattern(regexp = "[A-Z]{3}") String rateCurrency,
        @Pattern(regexp = "HOUR|MONTH") String rateBasis,
        @Pattern(regexp = "GROSS|NET|INVOICE") String amountBasis,
        @Valid AccountInput account
    ) {
        /**
         * Przygotowuję obiekt NewEmployee z przekazanych danych i zależności.
         * @param firstName imię pracownika ({@code String})
         * @param lastName nazwisko pracownika ({@code String})
         * @param email adres e-mail ({@code String})
         * @param hiredOn data rozpoczęcia zatrudnienia ({@code LocalDate})
         * @param departmentId identyfikator działu ({@code Long})
         * @param positionTitle nazwa stanowiska ({@code String})
         * @param positionId identyfikator stanowiska ({@code Long})
         * @param contractTypeId identyfikator rodzaju umowy ({@code Long})
         * @param contractNumber numer umowy ({@code String})
         * @param validFrom data początku obowiązywania ({@code LocalDate})
         * @param validTo data końca obowiązywania ({@code LocalDate})
         * @param weeklyHours liczba godzin pracy w tygodniu ({@code BigDecimal})
         * @param rateAmount kwota stawki ({@code BigDecimal})
         * @param rateCurrency waluta stawki ({@code String})
         * @param rateBasis podstawa naliczania stawki ({@code String})
         * @param amountBasis podstawa podanej kwoty ({@code String})
         * @param account dane konta użytkownika ({@code AccountInput})
         */
        public NewEmployee {
            firstName = EmployeeValidation.name(firstName);
            lastName = EmployeeValidation.name(lastName);
            email = EmployeeValidation.email(email);
        }
    }
}

@Service
class EmployeeService {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;
    private final AccountsService accounts;
    private final DepartmentsService departments;
    private final pl.uiwms.governance.ConfigurationHealth health;

    /**
     * Przygotowuję obiekt EmployeeService z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param accounts serwis zarządzania kontami i hasłami ({@code AccountsService})
     * @param departments działy objęte operacją ({@code DepartmentsService})
     * @param health serwis diagnostyki konfiguracji i brakujących uprawnień ({@code pl.uiwms.governance.ConfigurationHealth})
     */
    EmployeeService(
        JdbcTemplate jdbc,
        CurrentAccess access,
        AccountsService accounts,
        DepartmentsService departments,
        pl.uiwms.governance.ConfigurationHealth health
    ) {
        this.jdbc = jdbc;
        this.access = access;
        this.accounts = accounts;
        this.departments = departments;
        this.health = health;
    }

    private static final String EMPLOYEE_SQL = """
    SELECT e.*,org.employee_level(e.id) AS organization_level,
      (SELECT STRING_AGG(CONVERT(nvarchar(max),g.name),N', ') FROM org.work_groups g WHERE g.leader_employee_id=e.id AND g.is_active=1 AND org.is_current_member(e.id,g.department_id)=1) AS leading_groups,hr.employee_position_flags(e.id,CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')) AS position_flags, (SELECT STRING_AGG(d.name, N', ') FROM hr.employee_departments ed
      JOIN org.departments d ON d.id = ed.department_id
      WHERE ed.employee_id = e.id AND ed.valid_from <= ? AND (ed.valid_to IS NULL OR ed.valid_to >= ?)) AS departments
    FROM hr.employees e
    """;

    /**
     * Wyznaczam bieżącą datę używaną przez moduł.
     * @return wynik operacji w postaci LocalDate
     */
    private LocalDate today() {
        return LocalDate.now(ZoneId.of("Europe/Warsaw"));
    }

    /**
     * Odczytuję lub przygotowuję dane wskazanego pracownika.
     * @param rs wiersz odczytywany z wyniku SQL ({@code java.sql.ResultSet})
     * @param row wiersz lub jego indeks ({@code int})
     * @return wynik operacji w postaci EmployeesController.Employee
     */
    private EmployeesController.Employee employee(
        java.sql.ResultSet rs,
        int row
    ) throws java.sql.SQLException {
        return new EmployeesController.Employee(
            rs.getLong("id"),
            rs.getString("employee_number"),
            rs.getString("first_name"),
            rs.getString("last_name"),
            rs.getString("email"),
            rs.getDate("hired_on").toLocalDate(),
            date(rs, "left_on"),
            rs.getString("departments"),
            java.util.HexFormat.of().formatHex(rs.getBytes("version")),
            warningCodes(rs.getInt("position_flags")),
            rs.getString("organization_level"),
            rs.getString("leading_groups")
        );
    }

    /**
     * Wyznaczam kody ostrzeżeń dotyczących przypisań pracownika.
     * @param flags flagi sterujące działaniem ({@code int})
     * @return kolekcja wyników dotyczących pracowników
     */
    private List<String> warningCodes(int flags) {
        var result = new java.util.ArrayList<String>();
        if ((flags & 1) != 0) {
            result.add("NO_POSITION");
        }
        if ((flags & 2) != 0) {
            result.add("INACTIVE_POSITION");
        }
        if ((flags & 4) != 0) {
            result.add("RETIRED_POSITION");
        }
        if ((flags & 8) != 0) {
            result.add("INACTIVE_DEPARTMENT");
        }
        if ((flags & 16) != 0) {
            result.add("PENDING_ACCESS");
        }
        return result;
    }

    /**
     * Normalizuję lub formatuję datę używaną w operacji.
     * @param rs wiersz odczytywany z wyniku SQL ({@code java.sql.ResultSet})
     * @param column nazwa kolumny SQL ({@code String})
     * @return wynik operacji w postaci LocalDate
     */
    private LocalDate date(java.sql.ResultSet rs, String column) throws java.sql.SQLException {
        var value = rs.getDate(column);
        return value == null ? null : value.toLocalDate();
    }

    /**
     * Odczytuję listę pracowników.
     * Zapytania obejmują tabele: hr.employee_departments, org.departments, hr.employees.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param page numer strony wyników ({@code int})
     * @param q tekst wyszukiwania ({@code String})
     * @param attentionOnly flaga ograniczająca wynik do pozycji wymagających uwagi ({@code boolean})
     * @return kolekcja wyników dotyczących pracowników
     */
    public EmployeesController.EmployeePage list(
        Authentication auth,
        int page,
        String q,
        boolean attentionOnly
    ) {
        access.require(auth, false);
        if (page < 0 || page > 1000000) {
            throw bad("Nieprawidłowy numer strony.");
        }
        if (q.length() > 300) {
            throw bad("Wyszukiwanie może mieć najwyżej 300 znaków.");
        }
        var tokens = q.strip().isEmpty() ? new String[0] : q.strip().split("\\s+");
        if (tokens.length > 12) {
            throw bad("Wpisz najwyżej 12 słów wyszukiwania.");
        }
        var where = new StringBuilder(" WHERE 1=1");
        var args = new java.util.ArrayList<Object>();
        if (attentionOnly) {
            where.append(
                " AND hr.employee_position_flags(e.id,CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))<>0"
            );
        }
        for (String token : tokens) {
            String pattern =
                "%" +
                token.replace("~", "~~").replace("%", "~%").replace("_", "~_").replace("[", "~[") +
                "%";
            where.append(
                " AND (CONVERT(varchar(30),e.id) LIKE ? ESCAPE '~' OR e.employee_number LIKE ? ESCAPE '~' OR e.first_name LIKE ? ESCAPE '~' OR e.last_name LIKE ? ESCAPE '~' OR e.email LIKE ? ESCAPE '~' OR EXISTS(SELECT 1 FROM hr.employee_departments s JOIN org.departments d ON d.id=s.department_id WHERE s.employee_id=e.id AND s.valid_from<=? AND (s.valid_to IS NULL OR s.valid_to>=?) AND (d.name LIKE ? ESCAPE '~' OR d.code LIKE ? ESCAPE '~')))"
            );
            for (int i = 0; i < 5; i++) {
                args.add(pattern);
            }
            args.add(today());
            args.add(today());
            args.add(pattern);
            args.add(pattern);
        }
        long total = jdbc.queryForObject(
            "SELECT COUNT_BIG(*) FROM hr.employees e" + where,
            Long.class,
            args.toArray()
        );
        var rowArgs = new java.util.ArrayList<Object>();
        rowArgs.add(today());
        rowArgs.add(today());
        rowArgs.addAll(args);
        rowArgs.add(page * 10);
        var items = jdbc.query(
            EMPLOYEE_SQL +
                where +
                " ORDER BY e.last_name,e.first_name,e.id OFFSET ? ROWS FETCH NEXT 10 ROWS ONLY",
            this::employee,
            rowArgs.toArray()
        );
        var attention = jdbc.queryForObject(
            """
            SELECT COUNT_BIG(CASE WHEN flags<>0 THEN 1 END) AS total,COUNT_BIG(CASE WHEN flags&1<>0 THEN 1 END) AS missing,
              COUNT_BIG(CASE WHEN flags&2<>0 THEN 1 END) AS inactive,COUNT_BIG(CASE WHEN flags&4<>0 THEN 1 END) AS retired,COUNT_BIG(CASE WHEN flags&8<>0 THEN 1 END) AS department,COUNT_BIG(CASE WHEN flags&16<>0 THEN 1 END) AS pending
            FROM hr.employees e CROSS APPLY(SELECT hr.employee_position_flags(e.id,?) AS flags) a
            """,
            (rs, n) ->
                new EmployeesController.Attention(
                    rs.getLong("total"),
                    rs.getLong("missing"),
                    rs.getLong("inactive"),
                    rs.getLong("retired"),
                    rs.getLong("department"),
                    rs.getLong("pending")
                ),
            today()
        );
        var warnings = departments
            .mine(auth)
            .stream()
            .flatMap(d -> health.department(d.id()).stream())
            .toList();
        return new EmployeesController.EmployeePage(items, page, 10, total, attention, warnings);
    }

    /**
     * Przygotowuję opcje pracowników.
     * Zapytania obejmują tabele: org.departments, hr.contract_types.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return wynik operacji w postaci EmployeesController.Options
     */
    public EmployeesController.Options options(Authentication auth) {
        access.require(auth, false);
        return new EmployeesController.Options(
            jdbc.query(
                "SELECT id, name FROM org.departments WHERE is_active = 1 ORDER BY name",
                (rs, row) -> new EmployeesController.Option(rs.getLong(1), rs.getString(2))
            ),
            jdbc.query(
                "SELECT id, name FROM hr.contract_types WHERE is_active = 1 ORDER BY name",
                (rs, row) -> new EmployeesController.Option(rs.getLong(1), rs.getString(2))
            ),
            jdbc
                .queryForList("SELECT id FROM org.departments WHERE is_active=1", Long.class)
                .stream()
                .flatMap(id -> departments.positions(id, false).stream())
                .toList()
        );
    }

    /**
     * Odczytuję profil w zakresie pracowników.
     * Zapytania obejmują tabele: hr.employee_departments, org.departments, hr.employment_contracts, hr.contract_types oraz powiązane dane.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją pracowników ({@code long})
     * @return wynik operacji w postaci EmployeesController.Profile
     */
    public EmployeesController.Profile profile(Authentication auth, long id) {
        var user = access.user(auth);
        boolean self = user.employeeId() != null && user.employeeId() == id;
        if (!self) {
            access.require(auth, false);
        }
        boolean showCompensation = self || user.canReadCompensation();
        var rows = jdbc.query(
            EMPLOYEE_SQL + " WHERE e.id = ?",
            this::employee,
            today(),
            today(),
            id
        );
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Nie znaleziono pracownika.");
        }
        var assignments = jdbc.query(
            """
            SELECT ed.*, d.name FROM hr.employee_departments ed JOIN org.departments d ON d.id = ed.department_id
            WHERE ed.employee_id = ? ORDER BY ed.valid_from DESC, ed.id DESC
            """,
            (rs, row) ->
                new EmployeesController.Assignment(
                    rs.getLong("id"),
                    rs.getLong("department_id"),
                    rs.getObject("position_id", Long.class),
                    rs.getString("name"),
                    rs.getString("position_title"),
                    date(rs, "valid_from"),
                    date(rs, "valid_to"),
                    rs.getBoolean("access_approved"),
                    rs.getString("access_source")
                ),
            id
        );
        var contracts = jdbc.query(
            """
            SELECT c.*, t.name FROM hr.employment_contracts c JOIN hr.contract_types t ON t.id = c.contract_type_id
            WHERE c.employee_id = ? ORDER BY c.valid_from DESC, c.id DESC
            """,
            (rs, row) -> {
                long contractId = rs.getLong("id");
                BigDecimal weeklyHours = rs.getBigDecimal("weekly_hours");
                List<EmployeesController.Rate> rates = showCompensation
                    ? jdbc.query(
                          """
                          SELECT * FROM hr.compensation_rates WHERE contract_id = ? ORDER BY valid_from DESC
                          """,
                          (rate, n) ->
                              new EmployeesController.Rate(
                                  rate.getBigDecimal("amount"),
                                  rate.getString("currency"),
                                  rate.getString("rate_basis"),
                                  rate.getString("amount_basis"),
                                  date(rate, "valid_from"),
                                  date(rate, "valid_to"),
                                  monthly(
                                      rate.getBigDecimal("amount"),
                                      rate.getString("rate_basis"),
                                      weeklyHours
                                  ),
                                  rate.getString("rate_basis").equals("HOUR")
                              ),
                          contractId
                      )
                    : List.of();
                return new EmployeesController.Contract(
                    contractId,
                    rs.getLong("contract_type_id"),
                    rs.getString("contract_number"),
                    rs.getString("name"),
                    date(rs, "valid_from"),
                    date(rs, "valid_to"),
                    rs.getBigDecimal("weekly_hours"),
                    rates
                );
            },
            id
        );
        var periods = jdbc.query(
            "SELECT * FROM hr.employment_periods WHERE employee_id=? ORDER BY valid_from DESC,id DESC",
            (rs, n) ->
                new EmployeesController.EmploymentPeriod(
                    rs.getLong("id"),
                    date(rs, "valid_from"),
                    date(rs, "valid_to")
                ),
            id
        );
        return new EmployeesController.Profile(
            rows.getFirst(),
            assignments,
            contracts,
            showCompensation,
            null,
            periods
        );
    }

    /**
     * Odczytuję profil pracownika powiązanego z bieżącym kontem.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return wynik operacji w postaci EmployeesController.Profile
     */
    public EmployeesController.Profile ownProfile(Authentication auth) {
        var user = access.user(auth);
        if (user.employeeId() == null) {
            throw new ResponseStatusException(
                HttpStatus.NOT_FOUND,
                "Twoje konto nie jest jeszcze powiązane z kartą pracownika."
            );
        }
        return profile(auth, user.employeeId());
    }

    /**
     * Wyliczam miesięczny szacunek wynagrodzenia na podstawie stawki i czasu pracy.
     * @param amount kwota ({@code BigDecimal})
     * @param basis podstawa rozliczenia ({@code String})
     * @param weeklyHours liczba godzin pracy w tygodniu ({@code BigDecimal})
     * @return miesięczny szacunek wynagrodzenia, a nie rozliczona wypłata
     */
    private BigDecimal monthly(BigDecimal amount, String basis, BigDecimal weeklyHours) {
        if (basis.equals("MONTH")) {
            return amount;
        }
        return weeklyHours == null
            ? null
            : amount
                  .multiply(weeklyHours)
                  .multiply(BigDecimal.valueOf(52))
                  .divide(BigDecimal.valueOf(12), 2, java.math.RoundingMode.HALF_UP);
    }

    /**
     * Tworzę nowy wpis pracowników.
     * Zapytania obejmują tabele: org.departments, hr.contract_types.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ EmployeesController.NewEmployee ({@code EmployeesController.NewEmployee})
     * @return wynik operacji w postaci EmployeesController.Profile
     */
    @Transactional
    public EmployeesController.Profile create(
        Authentication auth,
        EmployeesController.NewEmployee input
    ) {
        var user = access.requireCreation(auth);
        // The response is a full profile, so creation also requires read access.
        access.require(auth, false);
        if (input.validFrom().isBefore(input.hiredOn())) {
            throw bad("Umowa nie może zaczynać się przed zatrudnieniem.");
        }
        if (input.validTo() != null && input.validTo().isBefore(input.validFrom())) {
            throw bad("Data końca umowy nie może poprzedzać początku.");
        }
        if (input.rateAmount() != null && !user.canManageCompensation()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        if (
            input.rateAmount() != null &&
            (input.rateCurrency() == null ||
                input.rateBasis() == null ||
                input.amountBasis() == null)
        ) {
            throw bad("Uzupełnij walutę i rodzaj stawki.");
        }
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM org.departments WHERE id = ? AND is_active = 1",
                Integer.class,
                input.departmentId()
            ) == 0
        ) {
            throw bad("Wybierz aktywny dział.");
        }
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM hr.contract_types WHERE id = ? AND is_active = 1",
                Integer.class,
                input.contractTypeId()
            ) == 0
        ) {
            throw bad("Wybierz aktywny typ umowy.");
        }
        // Acquire the position lock before inserting HR rows; lifecycle changes use the same order.
        var position = departments.resolve(
            input.departmentId(),
            input.positionId(),
            input.positionTitle()
        );
        Long id = jdbc.queryForObject(
            """
            INSERT hr.employees(employee_number, first_name, last_name, email, hired_on)
            OUTPUT INSERTED.id VALUES (?, ?, ?, ?, ?)
            """,
            Long.class,
            "EMP-" +
                UUID.randomUUID().toString().substring(0, 18).toUpperCase(java.util.Locale.ROOT),
            input.firstName().strip(),
            input.lastName().strip(),
            input.email() == null || input.email().isBlank() ? null : input.email().strip(),
            input.hiredOn()
        );
        jdbc.update(
            "INSERT hr.employment_periods(employee_id,valid_from) VALUES (?,?)",
            id,
            input.hiredOn()
        );
        jdbc.update(
            """
            INSERT hr.employee_departments(employee_id, department_id, position_id, position_title, valid_from, is_primary) VALUES (?, ?, ?, ?, ?, 1)
            """,
            id,
            input.departmentId(),
            position.id(),
            position.title(),
            input.hiredOn()
        );
        Long contract = jdbc.queryForObject(
            """
            INSERT hr.employment_contracts(employee_id, contract_type_id, contract_number, valid_from, valid_to, weekly_hours)
            OUTPUT INSERTED.id VALUES (?, ?, ?, ?, ?, ?)
            """,
            Long.class,
            id,
            input.contractTypeId(),
            input.contractNumber().strip(),
            input.validFrom(),
            input.validTo(),
            input.weeklyHours()
        );
        if (input.rateAmount() != null) {
            jdbc.update(
                """
                INSERT hr.compensation_rates(contract_id, valid_from, valid_to, amount, currency, rate_basis, amount_basis)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                contract,
                input.validFrom(),
                input.validTo(),
                input.rateAmount(),
                input.rateCurrency(),
                input.rateBasis(),
                input.amountBasis()
            );
        }
        jdbc.update(
            "INSERT audit.events(actor_user_id, action, entity_type, entity_id) VALUES (?, 'employee.create', 'employee', ?)",
            user.id(),
            id.toString()
        );
        var createdAccount =
            input.account() == null
                ? null
                : accounts.create(
                      auth,
                      id,
                      input.account().username(),
                      input.account().password(),
                      input.account().role()
                  );
        var profile = profile(auth, id);
        return new EmployeesController.Profile(
            profile.employee(),
            profile.assignments(),
            profile.contracts(),
            profile.compensationVisible(),
            createdAccount,
            profile.employmentPeriods()
        );
    }

    /**
     * Przygotowuję odpowiedź błędu niepoprawnych danych wejściowych.
     * @param message treść komunikatu ({@code String})
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
