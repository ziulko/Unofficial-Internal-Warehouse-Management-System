package pl.uiwms.administration;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/employees")
public class EmployeeEditsController {

    private final EmployeeEditsService service;

    /**
     * Przygotowuję obiekt EmployeeEditsController z przekazanych danych i zależności.
     * @param service serwis realizujący operację biznesową ({@code EmployeeEditsService})
     */
    public EmployeeEditsController(EmployeeEditsService service) {
        this.service = service;
    }

    /**
     * Odczytuję historię danych i zatrudnienia pracownika.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * @return kolekcja wyników dotyczących danych i zatrudnienia pracownika
     */
    @GetMapping("/{id}/changes")
    public List<EmployeeEditsService.Change> history(Authentication auth, @PathVariable long id) {
        return service.history(auth, id);
    }

    /**
     * Zapisuję dane osobowe pracownika po sprawdzeniu wersji i uprawnień.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * @param input dane operacji opisane przez typ Personal ({@code Personal})
     * @return wynik operacji w postaci EmployeesController.Profile
     */
    @PostMapping("/{id}/personal")
    public EmployeesController.Profile personal(
        Authentication auth,
        @PathVariable long id,
        @Valid @RequestBody Personal input
    ) {
        return service.personal(auth, id, input);
    }

    /**
     * Przekazuję zmianę działu lub stanowiska pracownika do serwisu z datą obowiązywania i wersją profilu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * @param input dane operacji opisane przez typ Department ({@code Department})
     * @return wynik operacji w postaci EmployeesController.Profile
     */
    @PostMapping("/{id}/department")
    public EmployeesController.Profile department(
        Authentication auth,
        @PathVariable long id,
        @Valid @RequestBody Department input
    ) {
        return service.department(auth, id, input);
    }

    /**
     * Dodaję umowę pracownika.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * @param input dane operacji opisane przez typ ContractInput ({@code ContractInput})
     * @return wynik operacji w postaci EmployeesController.Profile
     */
    @PostMapping("/{id}/contracts")
    public EmployeesController.Profile addContract(
        Authentication auth,
        @PathVariable long id,
        @Valid @RequestBody ContractInput input
    ) {
        return service.contract(auth, id, null, input);
    }

    /**
     * Odczytuję lub zapisuję dane umowy pracownika.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * @param contractId identyfikator umowy ({@code long})
     * @param input dane operacji opisane przez typ ContractInput ({@code ContractInput})
     * @return wynik operacji w postaci EmployeesController.Profile
     */
    @PostMapping("/{id}/contracts/{contractId}")
    public EmployeesController.Profile contract(
        Authentication auth,
        @PathVariable long id,
        @PathVariable long contractId,
        @Valid @RequestBody ContractInput input
    ) {
        return service.contract(auth, id, contractId, input);
    }

    /**
     * Przygotowuję albo zapisuję stawkę wynagrodzenia pracownika.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * @param contractId identyfikator umowy ({@code long})
     * @param input dane operacji opisane przez typ RateInput ({@code RateInput})
     * @return wynik operacji w postaci EmployeesController.Profile
     */
    @PostMapping("/{id}/contracts/{contractId}/rates")
    public EmployeesController.Profile rate(
        Authentication auth,
        @PathVariable long id,
        @PathVariable long contractId,
        @Valid @RequestBody RateInput input
    ) {
        return service.rate(auth, id, contractId, input);
    }

    /**
     * Dodaję okres zatrudnienia.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * @param input dane operacji opisane przez typ Employment ({@code Employment})
     * @return wynik operacji w postaci EmployeesController.Profile
     */
    @PostMapping("/{id}/employment-periods")
    public EmployeesController.Profile addEmployment(
        Authentication auth,
        @PathVariable long id,
        @Valid @RequestBody Employment input
    ) {
        return service.employment(auth, id, null, input);
    }

    /**
     * Zapisuję okres zatrudnienia, zachowując możliwość powrotu pracownika po przerwie.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją danych i zatrudnienia pracownika ({@code long})
     * @param periodId identyfikator okresu zatrudnienia ({@code long})
     * @param input dane operacji opisane przez typ Employment ({@code Employment})
     * @return wynik operacji w postaci EmployeesController.Profile
     */
    @PostMapping("/{id}/employment-periods/{periodId}")
    public EmployeesController.Profile employment(
        Authentication auth,
        @PathVariable long id,
        @PathVariable long periodId,
        @Valid @RequestBody Employment input
    ) {
        return service.employment(auth, id, periodId, input);
    }

    public record Employment(
        @NotNull LocalDate validFrom,
        LocalDate validTo,
        @NotBlank String expectedVersion
    ) {}

    public record Personal(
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
        LocalDate leftOn,
        @NotBlank String expectedVersion
    ) {
        /**
         * Przygotowuję obiekt Personal z przekazanych danych i zależności.
         * @param firstName imię pracownika ({@code String})
         * @param lastName nazwisko pracownika ({@code String})
         * @param email adres e-mail ({@code String})
         * @param hiredOn data rozpoczęcia zatrudnienia ({@code LocalDate})
         * @param leftOn data zakończenia zatrudnienia ({@code LocalDate})
         * @param expectedVersion wersja rekordu otrzymana przy odczycie, służąca do wykrywania konfliktów ({@code String})
         */
        public Personal {
            firstName = EmployeeValidation.name(firstName);
            lastName = EmployeeValidation.name(lastName);
            email = EmployeeValidation.email(email);
        }
    }

    public record Department(
        @NotNull @Positive Long departmentId,
        @Positive Long positionId,
        @Size(max = 160) String positionTitle,
        @NotNull LocalDate effectiveFrom,
        @NotBlank String expectedVersion
    ) {}

    public record ContractInput(
        @NotNull @Positive Long contractTypeId,
        @NotBlank @Size(max = 80) String contractNumber,
        @NotNull LocalDate validFrom,
        LocalDate validTo,
        @DecimalMin("0.01")
        @DecimalMax("168")
        @Digits(integer = 3, fraction = 2)
        BigDecimal weeklyHours,
        @Positive Long previousContractId,
        @NotBlank String expectedVersion
    ) {}

    public record RateInput(
        @NotNull @DecimalMin("0") @Digits(integer = 15, fraction = 4) BigDecimal amount,
        @NotBlank @Pattern(regexp = "[A-Z]{3}") String currency,
        @NotBlank @Pattern(regexp = "HOUR|MONTH") String rateBasis,
        @NotBlank @Pattern(regexp = "GROSS|NET|INVOICE") String amountBasis,
        @NotNull LocalDate effectiveFrom,
        LocalDate validTo,
        @NotBlank String expectedVersion
    ) {}
}
