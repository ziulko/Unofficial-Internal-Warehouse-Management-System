package pl.uiwms.administration;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.departments.DepartmentsService;
import pl.uiwms.identity.CurrentAccess;

@Service
public class EmployeeEditsService {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;
    private final EmployeeService profiles;
    private final DepartmentsService positions;

    /**
     * Przygotowuję obiekt EmployeeEditsService z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param profiles serwis odczytu profili pracowników ({@code EmployeeService})
     * @param positions słownik stanowisk ({@code DepartmentsService})
     */
    public EmployeeEditsService(
        JdbcTemplate jdbc,
        CurrentAccess access,
        EmployeeService profiles,
        DepartmentsService positions
    ) {
        this.jdbc = jdbc;
        this.access = access;
        this.profiles = profiles;
        this.positions = positions;
    }

    public record Change(
        long id,
        String eventId,
        String action,
        String field,
        String oldValue,
        String newValue,
        String actor,
        LocalDateTime occurredAt,
        LocalDate effectiveOn
    ) {}

    /**
     * Odczytuję historię danych i zatrudnienia pracownika.
     * Zapytania obejmują tabele: hr.employee_changes, iam.users.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * @return kolekcja wyników dotyczących danych i zatrudnienia pracownika
     */
    public List<Change> history(Authentication auth, long id) {
        var user = access.user(auth);
        boolean self = user.employeeId() != null && user.employeeId() == id;
        if (!self) {
            access.require(auth, false);
        }
        boolean salary = self || user.canReadCompensation();
        return jdbc.query(
            """
            SELECT TOP (300) c.*, u.display_name AS actor FROM hr.employee_changes c
            LEFT JOIN iam.users u ON u.id=c.actor_user_id
            WHERE c.employee_id=? AND (c.is_compensation=0 OR ?=1) ORDER BY c.id DESC
            """,
            (rs, n) ->
                new Change(
                    rs.getLong("id"),
                    rs.getString("event_id"),
                    rs.getString("action"),
                    rs.getString("field_name"),
                    rs.getString("old_value"),
                    rs.getString("new_value"),
                    rs.getString("actor"),
                    rs.getTimestamp("occurred_at").toLocalDateTime(),
                    rs.getDate("effective_on") == null
                        ? null
                        : rs.getDate("effective_on").toLocalDate()
                ),
            id,
            salary
        );
    }

    /**
     * Odczytuję lub przygotowuję dane wskazanego pracownika.
     * Zapytania obejmują tabele: hr.employees.
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * @param version wersja rekordu lub formatu ({@code String})
     * @return dane operacji danych i zatrudnienia pracownika przeznaczone do odpowiedzi API
     */
    private Map<String, Object> employee(long id, String version) {
        var rows = jdbc.queryForList(
            "SELECT * FROM hr.employees WITH (UPDLOCK,HOLDLOCK) WHERE id=?",
            id
        );
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Nie znaleziono pracownika.");
        }
        var row = rows.getFirst();
        if (
            !HexFormat.of()
                .formatHex((byte[]) row.get("version"))
                .equals(version)
        ) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Dane zostały zmienione przez inną osobę. Otwórz profil ponownie przed zapisem."
            );
        }
        return row;
    }

    /**
     * Odczytuję umowę wraz z danymi potrzebnymi do kontroli jej zmiany.
     * Zapytania obejmują tabele: hr.employment_contracts.
     * @param employee pracownik objęty operacją ({@code long})
     * @param contract dane umowy pracownika ({@code long})
     * @return dane operacji danych i zatrudnienia pracownika przeznaczone do odpowiedzi API
     */
    private Map<String, Object> contractRow(long employee, long contract) {
        var rows = jdbc.queryForList(
            "SELECT * FROM hr.employment_contracts WHERE employee_id=? AND id=?",
            employee,
            contract
        );
        if (rows.isEmpty()) {
            throw new ResponseStatusException(
                HttpStatus.NOT_FOUND,
                "Nie znaleziono umowy tego pracownika."
            );
        }
        return rows.getFirst();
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
     * Normalizuję tekst do postaci wymaganej przez operację.
     * @param value wartość wejściowa do sprawdzenia lub przekształcenia ({@code Object})
     * @return tekst ustalony przez metodę dla danych i zatrudnienia pracownika
     */
    private String text(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof BigDecimal n) {
            return n.stripTrailingZeros().toPlainString();
        }
        return value.toString();
    }

    /**
     * Zapisuję zmianę danych i zatrudnienia pracownika.
     * @param event zdarzenie aplikacji lub interfejsu ({@code UUID})
     * @param employee pracownik objęty operacją ({@code long})
     * @param actor autor operacji ({@code long})
     * @param action rodzaj akcji do wykonania ({@code String})
     * @param field nazwa sprawdzanego pola ({@code String})
     * @param before stan przed zmianą ({@code Object})
     * @param after stan po zmianie ({@code Object})
     * @param salary true oznacza wpis historii jako dane wynagrodzenia o ograniczonej widoczności ({@code boolean})
     * @param effective data obowiązywania zmiany ({@code LocalDate})
     * @return true, jeśli zapisałem różnicę w historii; false, jeśli wartości po zamianie na tekst są jednakowe
     */
    private boolean change(
        UUID event,
        long employee,
        long actor,
        String action,
        String field,
        Object before,
        Object after,
        boolean salary,
        LocalDate effective
    ) {
        if (Objects.equals(text(before), text(after))) {
            return false;
        }
        jdbc.update(
            """
            INSERT hr.employee_changes(event_id,employee_id,actor_user_id,action,field_name,old_value,new_value,is_compensation,effective_on)
            VALUES (?,?,?,?,?,?,?,?,?)
            """,
            event.toString(),
            employee,
            actor,
            action,
            field,
            text(before),
            text(after),
            salary,
            effective
        );
        return true;
    }

    /**
     * Wymuszam zmianę rowversion pracownika i zapisuję autora oraz rodzaj operacji w audycie.
     * Zapytania obejmują tabele: hr.employees.
     * @param employee pracownik objęty operacją ({@code long})
     * @param actor autor operacji ({@code long})
     * @param action rodzaj akcji do wykonania ({@code String})
     * Nie zwracam wartości.
     */
    private void finish(long employee, long actor, String action) {
        jdbc.update("UPDATE hr.employees SET first_name=first_name WHERE id=?", employee);
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id) VALUES (?,?, 'employee',?)",
            actor,
            action,
            Long.toString(employee)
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

    /**
     * Wymagam uprawnienia do danych wynagrodzeń dla wykonywanej operacji.
     * @param user profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * Nie zwracam wartości.
     */
    private void requireSalary(CurrentAccess.SessionUser user) {
        if (!user.canManageCompensation()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
    }

    /**
     * Sprawdzam, czy wskazany dział jest aktywny.
     * Zapytania obejmują tabele: org.departments.
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * Nie zwracam wartości.
     */
    private void departmentActive(long id) {
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM org.departments WHERE id=? AND is_active=1",
                Integer.class,
                id
            ) == 0
        ) {
            throw bad("Wybierz aktywny dział.");
        }
    }

    /**
     * Wymagam aktywnego typu umowy o wskazanym identyfikatorze.
     * Zapytania obejmują tabele: hr.contract_types.
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * Nie zwracam wartości.
     */
    private void typeActive(long id) {
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM hr.contract_types WHERE id=? AND is_active=1",
                Integer.class,
                id
            ) == 0
        ) {
            throw bad("Wybierz aktywny typ umowy.");
        }
    }

    /**
     * Zapisuję dane osobowe pracownika po sprawdzeniu wersji i uprawnień.
     * Zapytania obejmują tabele: hr.employment_contracts, hr.employee_departments, hr.employees, iam.users.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * @param input dane operacji opisane przez typ EmployeeEditsController.Personal ({@code EmployeeEditsController.Personal})
     * @return wynik operacji w postaci EmployeesController.Profile
     */
    @Transactional
    public EmployeesController.Profile personal(
        Authentication auth,
        long id,
        EmployeeEditsController.Personal input
    ) {
        var user = access.require(auth, true);
        access.require(auth, false);
        var old = employee(id, input.expectedVersion());
        if (
            !Objects.equals(date(old.get("hired_on")), input.hiredOn()) ||
            !Objects.equals(date(old.get("left_on")), input.leftOn())
        ) {
            throw bad(
                "Daty zatrudnienia zmieniaj w sekcji Okresy zatrudnienia, aby zachować przerwy i powroty."
            );
        }
        if (input.leftOn() != null && input.leftOn().isBefore(input.hiredOn())) {
            throw bad("Koniec zatrudnienia nie może poprzedzać początku.");
        }
        if (
            jdbc.queryForObject(
                """
                SELECT (SELECT COUNT(*) FROM hr.employment_contracts WHERE employee_id=? AND valid_from<?)
                  +(SELECT COUNT(*) FROM hr.employee_departments WHERE employee_id=? AND valid_from<?)
                """,
                Integer.class,
                id,
                input.hiredOn(),
                id,
                input.hiredOn()
            ) > 0
        ) {
            throw bad(
                "Data zatrudnienia nie może być późniejsza niż zapisane umowy lub przypisania do działów."
            );
        }
        var event = UUID.randomUUID();
        boolean changed = false;
        changed |= change(
            event,
            id,
            user.id(),
            "employee.personal",
            "firstName",
            old.get("first_name"),
            input.firstName(),
            false,
            null
        );
        changed |= change(
            event,
            id,
            user.id(),
            "employee.personal",
            "lastName",
            old.get("last_name"),
            input.lastName(),
            false,
            null
        );
        changed |= change(
            event,
            id,
            user.id(),
            "employee.personal",
            "email",
            old.get("email"),
            input.email(),
            false,
            null
        );
        changed |= change(
            event,
            id,
            user.id(),
            "employee.personal",
            "hiredOn",
            old.get("hired_on"),
            input.hiredOn(),
            false,
            null
        );
        changed |= change(
            event,
            id,
            user.id(),
            "employee.personal",
            "leftOn",
            old.get("left_on"),
            input.leftOn(),
            false,
            null
        );
        if (changed) {
            jdbc.update(
                "UPDATE hr.employees SET first_name=?,last_name=?,email=?,hired_on=?,left_on=? WHERE id=?",
                input.firstName(),
                input.lastName(),
                input.email(),
                input.hiredOn(),
                input.leftOn(),
                id
            );
            jdbc.update(
                "UPDATE iam.users SET display_name=? WHERE employee_id=?",
                input.firstName() + " " + input.lastName(),
                id
            );
            finish(id, user.id(), "employee.personal");
        }
        return profiles.profile(auth, id);
    }

    /**
     * Zapisuję awans lub przeniesienie od wskazanej daty, zamykając poprzednie główne przypisanie i rejestrując różnice w historii.
     * Zapytania obejmują tabele: hr.employment_periods, hr.employee_departments, org.departments.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * @param input dane operacji opisane przez typ EmployeeEditsController.Department ({@code EmployeeEditsController.Department})
     * @return wynik operacji w postaci EmployeesController.Profile
     */
    @Transactional
    public EmployeesController.Profile department(
        Authentication auth,
        long id,
        EmployeeEditsController.Department input
    ) {
        var user = access.require(auth, true);
        access.require(auth, false);
        var employee = employee(id, input.expectedVersion());
        departmentActive(input.departmentId());
        var periodRows = jdbc.queryForList(
            "SELECT * FROM hr.employment_periods WHERE employee_id=? AND valid_from<=? AND (valid_to IS NULL OR valid_to>=?)",
            id,
            input.effectiveFrom(),
            input.effectiveFrom()
        );
        if (periodRows.isEmpty()) {
            throw bad(
                "Data zmiany działu lub stanowiska musi przypadać w zapisanym okresie zatrudnienia."
            );
        }
        var period = periodRows.getFirst();
        var periodEnd = date(period.get("valid_to"));
        var rows = jdbc.queryForList(
            """
            SELECT TOP (1) ed.*,d.name FROM hr.employee_departments ed JOIN org.departments d ON d.id=ed.department_id
            WHERE ed.employee_id=? AND ed.is_primary=1 AND ed.valid_from>=? AND (? IS NULL OR ed.valid_from<=?) ORDER BY ed.valid_from DESC,ed.id DESC
            """,
            id,
            period.get("valid_from"),
            periodEnd,
            periodEnd
        );
        var old = rows.isEmpty() ? null : rows.getFirst();
        if (old != null && input.effectiveFrom().isBefore(date(old.get("valid_from")))) {
            throw bad(
                "Data zmiany nie może poprzedzać ostatniego otwartego przypisania. Dla zmiany w tym samym dniu podaj jego datę początku."
            );
        }
        String newName = jdbc.queryForObject(
            "SELECT name FROM org.departments WHERE id=?",
            String.class,
            input.departmentId()
        );
        var selectedPosition = positions.resolve(
            input.departmentId(),
            input.positionId(),
            input.positionTitle()
        );
        String title = selectedPosition.title();
        var event = UUID.randomUUID();
        boolean changed = false;
        changed |= change(
            event,
            id,
            user.id(),
            "department.change",
            "department",
            old == null ? null : old.get("name"),
            newName,
            false,
            input.effectiveFrom()
        );
        changed |= change(
            event,
            id,
            user.id(),
            "department.change",
            "positionTitle",
            old == null ? null : old.get("position_title"),
            title,
            false,
            input.effectiveFrom()
        );
        if (
            old != null &&
            old.get("valid_to") != null &&
            date(old.get("valid_to")).isBefore(input.effectiveFrom())
        ) {
            changed |= change(
                event,
                id,
                user.id(),
                "department.change",
                "department.validFrom",
                old.get("valid_from"),
                input.effectiveFrom(),
                false,
                input.effectiveFrom()
            );
        }
        if (changed) {
            if (old != null && date(old.get("valid_from")).equals(input.effectiveFrom())) {
                jdbc.update(
                    "UPDATE hr.employee_departments SET department_id=?,position_id=?,position_title=? WHERE id=?",
                    input.departmentId(),
                    selectedPosition.id(),
                    title,
                    old.get("id")
                );
            } else {
                LocalDate newEnd =
                    old != null &&
                    old.get("valid_to") != null &&
                    !date(old.get("valid_to")).isBefore(input.effectiveFrom())
                        ? date(old.get("valid_to"))
                        : periodEnd;
                if (
                    old != null &&
                    (old.get("valid_to") == null ||
                        !date(old.get("valid_to")).isBefore(input.effectiveFrom()))
                ) {
                    jdbc.update(
                        "UPDATE hr.employee_departments SET valid_to=? WHERE id=?",
                        input.effectiveFrom().minusDays(1),
                        old.get("id")
                    );
                }
                jdbc.update(
                    "INSERT hr.employee_departments(employee_id,department_id,position_id,position_title,valid_from,valid_to,is_primary) VALUES (?,?,?,?,?,?,1)",
                    id,
                    input.departmentId(),
                    selectedPosition.id(),
                    title,
                    input.effectiveFrom(),
                    newEnd
                );
            }
            finish(id, user.id(), "department.change");
        }
        return profiles.profile(auth, id);
    }

    /**
     * Zamykam stawki wynagrodzenia.
     * Zapytania obejmują tabele: hr.compensation_rates.
     * @param employee pracownik objęty operacją ({@code long})
     * @param contract dane umowy pracownika ({@code long})
     * @param end koniec okresu lub okna technicznego ({@code LocalDate})
     * @param user profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @param event zdarzenie aplikacji lub interfejsu ({@code UUID})
     * @return true, jeśli zamknąłem przynajmniej jedną stawkę na datę końca umowy; false, jeśli nie było czego zmieniać
     */
    private boolean closeRates(
        long employee,
        long contract,
        LocalDate end,
        CurrentAccess.SessionUser user,
        UUID event
    ) {
        if (end == null) {
            return false;
        }
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM hr.compensation_rates WHERE contract_id=? AND valid_from>?",
                Integer.class,
                contract,
                end
            ) > 0
        ) {
            throw bad("Umowa nie może kończyć się przed początkiem zapisanej stawki.");
        }
        var rates = jdbc.queryForList(
            "SELECT * FROM hr.compensation_rates WHERE contract_id=? AND (valid_to IS NULL OR valid_to>?)",
            contract,
            end
        );
        if (!rates.isEmpty()) {
            requireSalary(user);
        }
        for (var rate : rates) {
            change(
                event,
                employee,
                user.id(),
                "contract.change",
                "rate.validTo",
                rate.get("valid_to"),
                end,
                true,
                end
            );
            jdbc.update(
                "UPDATE hr.compensation_rates SET valid_to=? WHERE id=?",
                end,
                rate.get("id")
            );
        }
        return !rates.isEmpty();
    }

    /**
     * Odczytuję lub zapisuję dane umowy pracownika.
     * Zapytania obejmują tabele: hr.employment_periods, hr.employment_contracts, hr.compensation_rates, hr.contract_types.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * @param contractId identyfikator umowy ({@code Long})
     * @param input dane operacji opisane przez typ EmployeeEditsController.ContractInput ({@code EmployeeEditsController.ContractInput})
     * @return wynik operacji w postaci EmployeesController.Profile
     */
    @Transactional
    public EmployeesController.Profile contract(
        Authentication auth,
        long id,
        Long contractId,
        EmployeeEditsController.ContractInput input
    ) {
        var user = access.require(auth, true);
        access.require(auth, false);
        var employee = employee(id, input.expectedVersion());
        typeActive(input.contractTypeId());
        if (input.validFrom().isBefore(date(employee.get("hired_on")))) {
            throw bad("Umowa nie może poprzedzać zatrudnienia.");
        }
        if (input.validTo() != null && input.validTo().isBefore(input.validFrom())) {
            throw bad("Koniec umowy nie może poprzedzać początku.");
        }
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM hr.employment_periods WHERE employee_id=? AND valid_from<=? AND (valid_to IS NULL OR (? IS NOT NULL AND valid_to>=?))",
                Integer.class,
                id,
                input.validFrom(),
                input.validTo(),
                input.validTo()
            ) == 0
        ) {
            throw bad(
                "Cała umowa musi mieścić się w jednym okresie zatrudnienia. Najpierw dodaj powrót do firmy lub popraw koniec umowy."
            );
        }
        if (contractId != null && input.previousContractId() != null) {
            throw bad("Przy edycji umowy nie wybieraj poprzedniej umowy.");
        }
        var old = contractId == null ? null : contractRow(id, contractId);
        var event = UUID.randomUUID();
        if (contractId == null && input.previousContractId() != null) {
            var previous = contractRow(id, input.previousContractId());
            if (!input.validFrom().isAfter(date(previous.get("valid_from")))) {
                throw bad(
                    "Kolejna umowa musi zaczynać się po początku poprzedniej. Do korekty użyj edycji umowy."
                );
            }
            var end = date(previous.get("valid_to"));
            if (end == null || !end.isBefore(input.validFrom())) {
                var newEnd = input.validFrom().minusDays(1);
                closeRates(id, input.previousContractId(), newEnd, user, event);
                change(
                    event,
                    id,
                    user.id(),
                    "contract.change",
                    "contract.previousValidTo",
                    end,
                    newEnd,
                    false,
                    newEnd
                );
                jdbc.update(
                    "UPDATE hr.employment_contracts SET valid_to=? WHERE id=?",
                    newEnd,
                    input.previousContractId()
                );
            }
        }
        if (
            jdbc.queryForObject(
                """
                SELECT COUNT(*) FROM hr.employment_contracts WHERE employee_id=? AND (? IS NULL OR id<>?)
                  AND valid_from<=COALESCE(?,CONVERT(date,'99991231')) AND (valid_to IS NULL OR valid_to>=?)
                """,
                Integer.class,
                id,
                contractId,
                contractId,
                input.validTo(),
                input.validFrom()
            ) > 0
        ) {
            throw bad(
                "Okres umowy nakłada się na inną umowę. Przy nowej umowie wybierz poprzednią do zakończenia."
            );
        }
        boolean ratesChanged = false;
        if (old != null) {
            if (
                jdbc.queryForObject(
                    "SELECT COUNT(*) FROM hr.compensation_rates WHERE contract_id=? AND valid_from<?",
                    Integer.class,
                    contractId,
                    input.validFrom()
                ) > 0
            ) {
                throw bad("Początek umowy nie może przypadać po początku zapisanej stawki.");
            }
            ratesChanged = closeRates(id, contractId, input.validTo(), user, event);
        }
        String newType = jdbc.queryForObject(
            "SELECT name FROM hr.contract_types WHERE id=?",
            String.class,
            input.contractTypeId()
        );
        String oldType =
            old == null
                ? null
                : jdbc.queryForObject(
                      "SELECT name FROM hr.contract_types WHERE id=?",
                      String.class,
                      old.get("contract_type_id")
                  );
        String number = input.contractNumber().strip();
        boolean changed = false;
        changed |= change(
            event,
            id,
            user.id(),
            "contract.change",
            "contract.type",
            oldType,
            newType,
            false,
            input.validFrom()
        );
        changed |= change(
            event,
            id,
            user.id(),
            "contract.change",
            "contract.number",
            old == null ? null : old.get("contract_number"),
            number,
            false,
            input.validFrom()
        );
        changed |= change(
            event,
            id,
            user.id(),
            "contract.change",
            "contract.validFrom",
            old == null ? null : old.get("valid_from"),
            input.validFrom(),
            false,
            input.validFrom()
        );
        changed |= change(
            event,
            id,
            user.id(),
            "contract.change",
            "contract.validTo",
            old == null ? null : old.get("valid_to"),
            input.validTo(),
            false,
            input.validFrom()
        );
        changed |= change(
            event,
            id,
            user.id(),
            "contract.change",
            "contract.weeklyHours",
            old == null ? null : old.get("weekly_hours"),
            input.weeklyHours(),
            false,
            input.validFrom()
        );
        if (old == null) {
            jdbc.update(
                "INSERT hr.employment_contracts(employee_id,contract_type_id,contract_number,valid_from,valid_to,weekly_hours) VALUES (?,?,?,?,?,?)",
                id,
                input.contractTypeId(),
                number,
                input.validFrom(),
                input.validTo(),
                input.weeklyHours()
            );
        } else if (changed) {
            jdbc.update(
                "UPDATE hr.employment_contracts SET contract_type_id=?,contract_number=?,valid_from=?,valid_to=?,weekly_hours=? WHERE id=?",
                input.contractTypeId(),
                number,
                input.validFrom(),
                input.validTo(),
                input.weeklyHours(),
                contractId
            );
        }
        if (changed || ratesChanged) {
            finish(id, user.id(), "contract.change");
        }
        return profiles.profile(auth, id);
    }

    /**
     * Przygotowuję albo zapisuję stawkę wynagrodzenia pracownika.
     * Zapytania obejmują tabele: hr.compensation_rates.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * @param contractId identyfikator umowy ({@code long})
     * @param input dane operacji opisane przez typ EmployeeEditsController.RateInput ({@code EmployeeEditsController.RateInput})
     * @return wynik operacji w postaci EmployeesController.Profile
     */
    @Transactional
    public EmployeesController.Profile rate(
        Authentication auth,
        long id,
        long contractId,
        EmployeeEditsController.RateInput input
    ) {
        var user = access.require(auth, false);
        requireSalary(user);
        employee(id, input.expectedVersion());
        var contract = contractRow(id, contractId);
        LocalDate contractEnd = date(contract.get("valid_to"));
        LocalDate end = input.validTo() == null ? contractEnd : input.validTo();
        if (
            input.effectiveFrom().isBefore(date(contract.get("valid_from"))) ||
            (contractEnd != null &&
                (input.effectiveFrom().isAfter(contractEnd) || end.isAfter(contractEnd)))
        ) {
            throw bad("Okres stawki musi mieścić się w umowie.");
        }
        if (end != null && end.isBefore(input.effectiveFrom())) {
            throw bad("Koniec stawki nie może poprzedzać początku.");
        }
        var rates = jdbc.queryForList(
            "SELECT TOP (1) * FROM hr.compensation_rates WHERE contract_id=? ORDER BY valid_from DESC,id DESC",
            contractId
        );
        var old = rates.isEmpty() ? null : rates.getFirst();
        if (old != null && input.effectiveFrom().isBefore(date(old.get("valid_from")))) {
            throw bad(
                "Data zmiany nie może poprzedzać ostatniej stawki. Dla korekty podaj datę jej początku."
            );
        }
        var event = UUID.randomUUID();
        boolean changed = false;
        changed |= change(
            event,
            id,
            user.id(),
            "compensation.change",
            "rate.amount",
            old == null ? null : old.get("amount"),
            input.amount(),
            true,
            input.effectiveFrom()
        );
        changed |= change(
            event,
            id,
            user.id(),
            "compensation.change",
            "rate.currency",
            old == null ? null : old.get("currency"),
            input.currency(),
            true,
            input.effectiveFrom()
        );
        changed |= change(
            event,
            id,
            user.id(),
            "compensation.change",
            "rate.rateBasis",
            old == null ? null : old.get("rate_basis"),
            input.rateBasis(),
            true,
            input.effectiveFrom()
        );
        changed |= change(
            event,
            id,
            user.id(),
            "compensation.change",
            "rate.amountBasis",
            old == null ? null : old.get("amount_basis"),
            input.amountBasis(),
            true,
            input.effectiveFrom()
        );
        changed |= change(
            event,
            id,
            user.id(),
            "compensation.change",
            "rate.validFrom",
            old == null ? null : old.get("valid_from"),
            input.effectiveFrom(),
            true,
            input.effectiveFrom()
        );
        changed |= change(
            event,
            id,
            user.id(),
            "compensation.change",
            "rate.validTo",
            old == null ? null : old.get("valid_to"),
            end,
            true,
            input.effectiveFrom()
        );
        if (changed) {
            if (old != null && input.effectiveFrom().equals(date(old.get("valid_from")))) {
                jdbc.update(
                    "UPDATE hr.compensation_rates SET amount=?,currency=?,rate_basis=?,amount_basis=?,valid_to=? WHERE id=?",
                    input.amount(),
                    input.currency(),
                    input.rateBasis(),
                    input.amountBasis(),
                    end,
                    old.get("id")
                );
            } else {
                if (
                    old != null &&
                    (old.get("valid_to") == null ||
                        !date(old.get("valid_to")).isBefore(input.effectiveFrom()))
                ) {
                    change(
                        event,
                        id,
                        user.id(),
                        "compensation.change",
                        "rate.previousValidTo",
                        old.get("valid_to"),
                        input.effectiveFrom().minusDays(1),
                        true,
                        input.effectiveFrom()
                    );
                    jdbc.update(
                        "UPDATE hr.compensation_rates SET valid_to=? WHERE id=?",
                        input.effectiveFrom().minusDays(1),
                        old.get("id")
                    );
                }
                jdbc.update(
                    "INSERT hr.compensation_rates(contract_id,valid_from,valid_to,amount,currency,rate_basis,amount_basis) VALUES (?,?,?,?,?,?,?)",
                    contractId,
                    input.effectiveFrom(),
                    end,
                    input.amount(),
                    input.currency(),
                    input.rateBasis(),
                    input.amountBasis()
                );
            }
            finish(id, user.id(), "compensation.change");
        }
        return profiles.profile(auth, id);
    }

    /**
     * Zapisuję okres zatrudnienia, zachowując możliwość powrotu pracownika po przerwie.
     * Zapytania obejmują tabele: hr.employment_periods, hr.employment_contracts, hr.employee_departments, hr.employees.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * @param periodId identyfikator okresu zatrudnienia ({@code Long})
     * @param input dane operacji opisane przez typ EmployeeEditsController.Employment ({@code EmployeeEditsController.Employment})
     * @return wynik operacji w postaci EmployeesController.Profile
     */
    @Transactional
    public EmployeesController.Profile employment(
        Authentication auth,
        long id,
        Long periodId,
        EmployeeEditsController.Employment input
    ) {
        var user = access.require(auth, true);
        access.require(auth, false);
        employee(id, input.expectedVersion());
        if (input.validTo() != null && input.validTo().isBefore(input.validFrom())) {
            throw bad("Koniec okresu zatrudnienia nie może poprzedzać początku.");
        }
        var existing =
            periodId == null
                ? List.<Map<String, Object>>of()
                : jdbc.queryForList(
                      "SELECT * FROM hr.employment_periods WHERE id=? AND employee_id=?",
                      periodId,
                      id
                  );
        if (periodId != null && existing.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        var old = existing.isEmpty() ? null : existing.getFirst();
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM hr.employment_periods WHERE employee_id=? AND (? IS NULL OR id<>?) AND valid_from<=COALESCE(?,CONVERT(date,'99991231')) AND (valid_to IS NULL OR valid_to>=?)",
                Integer.class,
                id,
                periodId,
                periodId,
                input.validTo(),
                input.validFrom()
            ) > 0
        ) {
            throw bad(
                "Okresy zatrudnienia nie mogą się nakładać. Najpierw zakończ poprzedni okres."
            );
        }
        var event = UUID.randomUUID();
        if (old != null) {
            var oldStart = date(old.get("valid_from"));
            var oldEnd = date(old.get("valid_to"));
            var contracts = jdbc.queryForList(
                "SELECT * FROM hr.employment_contracts WHERE employee_id=? AND valid_from>=? AND (? IS NULL OR valid_from<=?)",
                id,
                oldStart,
                oldEnd,
                oldEnd
            );
            var departments = jdbc.queryForList(
                "SELECT * FROM hr.employee_departments WHERE employee_id=? AND valid_from>=? AND (? IS NULL OR valid_from<=?)",
                id,
                oldStart,
                oldEnd,
                oldEnd
            );
            for (var row : contracts) {
                var start = date(row.get("valid_from"));
                var end = date(row.get("valid_to"));
                if (
                    start.isBefore(input.validFrom()) ||
                    (input.validTo() != null && start.isAfter(input.validTo()))
                ) {
                    throw bad("Okres zatrudnienia musi obejmować początki zapisanych umów.");
                }
                if (input.validTo() != null && (end == null || end.isAfter(input.validTo()))) {
                    closeRates(
                        id,
                        ((Number) row.get("id")).longValue(),
                        input.validTo(),
                        user,
                        event
                    );
                    change(
                        event,
                        id,
                        user.id(),
                        "employment.change",
                        "contract.validTo",
                        end,
                        input.validTo(),
                        false,
                        input.validTo()
                    );
                    jdbc.update(
                        "UPDATE hr.employment_contracts SET valid_to=? WHERE id=?",
                        input.validTo(),
                        row.get("id")
                    );
                }
            }
            for (var row : departments) {
                var start = date(row.get("valid_from"));
                var end = date(row.get("valid_to"));
                if (
                    start.isBefore(input.validFrom()) ||
                    (input.validTo() != null && start.isAfter(input.validTo()))
                ) {
                    throw bad(
                        "Okres zatrudnienia musi obejmować początki przypisań do działów i stanowisk."
                    );
                }
                if (input.validTo() != null && (end == null || end.isAfter(input.validTo()))) {
                    change(
                        event,
                        id,
                        user.id(),
                        "employment.change",
                        "department.validTo",
                        end,
                        input.validTo(),
                        false,
                        input.validTo()
                    );
                    jdbc.update(
                        "UPDATE hr.employee_departments SET valid_to=? WHERE id=?",
                        input.validTo(),
                        row.get("id")
                    );
                }
            }
        }
        boolean changed = false;
        changed |= change(
            event,
            id,
            user.id(),
            "employment.change",
            "employment.validFrom",
            old == null ? null : old.get("valid_from"),
            input.validFrom(),
            false,
            input.validFrom()
        );
        changed |= change(
            event,
            id,
            user.id(),
            "employment.change",
            "employment.validTo",
            old == null ? null : old.get("valid_to"),
            input.validTo(),
            false,
            input.validFrom()
        );
        if (changed) {
            if (old == null) {
                jdbc.update(
                    "INSERT hr.employment_periods(employee_id,valid_from,valid_to) VALUES (?,?,?)",
                    id,
                    input.validFrom(),
                    input.validTo()
                );
            } else {
                jdbc.update(
                    "UPDATE hr.employment_periods SET valid_from=?,valid_to=? WHERE id=?",
                    input.validFrom(),
                    input.validTo(),
                    periodId
                );
            }
            jdbc.update(
                "UPDATE hr.employees SET hired_on=(SELECT MIN(valid_from) FROM hr.employment_periods WHERE employee_id=?),left_on=(SELECT TOP (1) valid_to FROM hr.employment_periods WHERE employee_id=? ORDER BY valid_from DESC,id DESC) WHERE id=?",
                id,
                id,
                id
            );
            finish(id, user.id(), "employment.change");
        }
        return profiles.profile(auth, id);
    }
}
