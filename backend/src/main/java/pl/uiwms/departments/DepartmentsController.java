package pl.uiwms.departments;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/departments")
public class DepartmentsController {

    private final DepartmentsService service;

    /**
     * Przygotowuję obiekt DepartmentsController z przekazanych danych i zależności.
     * @param service serwis realizujący operację biznesową ({@code DepartmentsService})
     */
    public DepartmentsController(DepartmentsService service) {
        this.service = service;
    }

    /**
     * Odczytuję dane dostępne w zakresie użytkownika dla działów i stanowisk.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return kolekcja wyników dotyczących działów i stanowisk
     */
    @GetMapping("/mine")
    public List<DepartmentsService.Department> mine(Authentication auth) {
        return service.mine(auth);
    }

    /**
     * Odczytuję szczegóły działów i stanowisk.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją działów i stanowisk ({@code long})
     * @return wynik operacji w postaci DepartmentsService.Detail
     */
    @GetMapping("/{id}")
    public DepartmentsService.Detail detail(Authentication auth, @PathVariable long id) {
        return service.detail(auth, id);
    }

    /**
     * Wyliczam pracowników i uprawnienia, na które wpłynie planowana zmiana stanowiska.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją działów i stanowisk ({@code long})
     * @param position dane stanowiska ({@code long})
     * @return wynik operacji w postaci DepartmentsService.Impact
     */
    @GetMapping("/{id}/positions/{position}/impact")
    public DepartmentsService.Impact impact(
        Authentication auth,
        @PathVariable long id,
        @PathVariable long position
    ) {
        return service.impact(auth, id, position);
    }

    /**
     * Tworzę nowy wpis działów i stanowisk.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją działów i stanowisk ({@code long})
     * @param input dane operacji opisane przez typ PositionInput ({@code PositionInput})
     * @return wynik operacji w postaci DepartmentsService.Detail
     */
    @PostMapping("/{id}/positions")
    public DepartmentsService.Detail create(
        Authentication auth,
        @PathVariable long id,
        @Valid @RequestBody PositionInput input
    ) {
        return service.save(auth, id, null, input);
    }

    /**
     * Zapisuję zmiany działów i stanowisk.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją działów i stanowisk ({@code long})
     * @param position dane stanowiska ({@code long})
     * @param input dane operacji opisane przez typ PositionInput ({@code PositionInput})
     * @return wynik operacji w postaci DepartmentsService.Detail
     */
    @PostMapping("/{id}/positions/{position}")
    public DepartmentsService.Detail save(
        Authentication auth,
        @PathVariable long id,
        @PathVariable long position,
        @Valid @RequestBody PositionInput input
    ) {
        return service.save(auth, id, position, input);
    }

    /**
     * Usuwam wskazany wpis działów i stanowisk.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją działów i stanowisk ({@code long})
     * @param position dane stanowiska ({@code long})
     * @param input dane operacji opisane przez typ Removal ({@code Removal})
     * @return wynik operacji w postaci DepartmentsService.Detail
     */
    @PostMapping("/{id}/positions/{position}/delete")
    public DepartmentsService.Detail remove(
        Authentication auth,
        @PathVariable long id,
        @PathVariable long position,
        @Valid @RequestBody Removal input
    ) {
        return service.remove(auth, id, position, input.expectedVersion());
    }

    public record PositionInput(
        @NotBlank @Size(max = 160) String name,
        @Size(max = 1000) String description,
        boolean active,
        String expectedVersion,
        @Size(max = 2000) String duties,
        List<@NotBlank String> allowedPermissions,
        List<@NotBlank String> deniedPermissions,
        Boolean acceptsNewAssignments,
        String impactToken
    ) {}

    public record Removal(@NotBlank String expectedVersion) {}
}
