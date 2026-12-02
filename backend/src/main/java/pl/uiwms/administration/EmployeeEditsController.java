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
    public EmployeeEditsController(EmployeeEditsService service) { this.service = service; }
    @GetMapping("/{id}/changes")
    public List<EmployeeEditsService.Change> history(Authentication auth, @PathVariable long id) { return service.history(auth, id); }
    @PostMapping("/{id}/personal")
    public EmployeesController.Profile personal(Authentication auth, @PathVariable long id, @Valid @RequestBody Personal input) { return service.personal(auth, id, input); }
    @PostMapping("/{id}/department")
    public EmployeesController.Profile department(Authentication auth, @PathVariable long id, @Valid @RequestBody Department input) { return service.department(auth, id, input); }
    @PostMapping("/{id}/contracts")
    public EmployeesController.Profile addContract(Authentication auth, @PathVariable long id, @Valid @RequestBody ContractInput input) { return service.contract(auth, id, null, input); }
    @PostMapping("/{id}/contracts/{contractId}")
    public EmployeesController.Profile contract(Authentication auth, @PathVariable long id, @PathVariable long contractId, @Valid @RequestBody ContractInput input) { return service.contract(auth, id, contractId, input); }
    @PostMapping("/{id}/contracts/{contractId}/rates")
    public EmployeesController.Profile rate(Authentication auth, @PathVariable long id, @PathVariable long contractId, @Valid @RequestBody RateInput input) { return service.rate(auth, id, contractId, input); }
    @PostMapping("/{id}/employment-periods")
    public EmployeesController.Profile addEmployment(Authentication auth,@PathVariable long id,@Valid @RequestBody Employment input){return service.employment(auth,id,null,input);}
    @PostMapping("/{id}/employment-periods/{periodId}")
    public EmployeesController.Profile employment(Authentication auth,@PathVariable long id,@PathVariable long periodId,@Valid @RequestBody Employment input){return service.employment(auth,id,periodId,input);}
    public record Employment(@NotNull LocalDate validFrom,LocalDate validTo,@NotBlank String expectedVersion) {}

    public record Personal(
        @NotBlank @Size(max=100) @Pattern(regexp=EmployeeValidation.NAME, message="Imię może zawierać litery, spacje, łączniki i apostrofy; nie może zawierać cyfr.") String firstName,
        @NotBlank @Size(max=100) @Pattern(regexp=EmployeeValidation.NAME, message="Nazwisko może zawierać litery, spacje, łączniki i apostrofy; nie może zawierać cyfr.") String lastName,
        @Email @Size(max=254) String email, @NotNull LocalDate hiredOn, LocalDate leftOn, @NotBlank String expectedVersion
    ) { public Personal { firstName=EmployeeValidation.name(firstName); lastName=EmployeeValidation.name(lastName); email=EmployeeValidation.email(email); } }
    public record Department(@NotNull @Positive Long departmentId, @Positive Long positionId, @Size(max=160) String positionTitle,
        @NotNull LocalDate effectiveFrom, @NotBlank String expectedVersion) {}
    public record ContractInput(@NotNull @Positive Long contractTypeId, @NotBlank @Size(max=80) String contractNumber,
        @NotNull LocalDate validFrom, LocalDate validTo,
        @DecimalMin("0.01") @DecimalMax("168") @Digits(integer=3,fraction=2) BigDecimal weeklyHours,
        @Positive Long previousContractId, @NotBlank String expectedVersion) {}
    public record RateInput(@NotNull @DecimalMin("0") @Digits(integer=15,fraction=4) BigDecimal amount,
        @NotBlank @Pattern(regexp="[A-Z]{3}") String currency, @NotBlank @Pattern(regexp="HOUR|MONTH") String rateBasis,
        @NotBlank @Pattern(regexp="GROSS|NET|INVOICE") String amountBasis,
        @NotNull LocalDate effectiveFrom, LocalDate validTo, @NotBlank String expectedVersion) {}
}
