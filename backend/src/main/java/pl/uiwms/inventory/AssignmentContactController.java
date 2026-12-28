package pl.uiwms.inventory;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.util.UUID;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/inventory/assignments/{id}")
public class AssignmentContactController {

    private final AssignmentContactService service;

    /**
     * Przygotowuję obiekt AssignmentContactController z przekazanych danych i zależności.
     * @param service serwis realizujący operację biznesową ({@code AssignmentContactService})
     */
    public AssignmentContactController(AssignmentContactService service) {
        this.service = service;
    }

    public record Request(@NotNull UUID requestId) {}

    /**
     * Przygotowuję lub zapisuję powiadomienie dla odbiorcy.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją przypomnień o wydanych narzędziach ({@code long})
     * @param input dane operacji opisane przez typ Request ({@code Request})
     * @return dane operacji przypomnień o wydanych narzędziach przeznaczone do odpowiedzi API
     */
    @PostMapping("/notification")
    public Object notification(
        Authentication a,
        @PathVariable long id,
        @Valid @RequestBody Request input
    ) {
        return service.send(a, id, input.requestId(), false);
    }

    /**
     * Zapisuję wiadomość w rozmowie po sprawdzeniu członkostwa i danych wejściowych.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją przypomnień o wydanych narzędziach ({@code long})
     * @param input dane operacji opisane przez typ Request ({@code Request})
     * @return dane operacji przypomnień o wydanych narzędziach przeznaczone do odpowiedzi API
     */
    @PostMapping("/message")
    public Object message(
        Authentication a,
        @PathVariable long id,
        @Valid @RequestBody Request input
    ) {
        return service.send(a, id, input.requestId(), true);
    }
}
