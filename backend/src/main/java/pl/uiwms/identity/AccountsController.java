package pl.uiwms.identity;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
public class AccountsController {
    private final AccountsService service;
    public AccountsController(AccountsService service) { this.service = service; }
    @GetMapping("/account/history")
    public List<AccountsService.Event> history(Authentication auth) { return service.ownHistory(auth); }
    @PostMapping("/account/password")
    @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    public void change(Authentication auth, @Valid @RequestBody PasswordChange input, HttpServletRequest request) {
        service.changeOwn(auth, input.currentPassword(), input.newPassword());
        var session = request.getSession(false); if (session != null) session.invalidate();
        SecurityContextHolder.clearContext();
    }
    @GetMapping("/employees/{id}/account")
    public Object account(Authentication auth, @PathVariable long id) {
        var account = service.account(auth, id); return account == null ? java.util.Map.of("exists", false) : account;
    }
    @PostMapping("/employees/{id}/account")
    public AccountsService.Created create(Authentication auth, @PathVariable long id, @Valid @RequestBody AccountInput input) {
        return service.create(auth, id, input.username(), input.password(), input.role());
    }
    @PostMapping("/employees/{id}/account/reset-password")
    public AccountsService.ResetResult reset(Authentication auth, @PathVariable long id, @Valid @RequestBody PasswordReset input) { return service.reset(auth, id, input.newPassword()); }
    @PostMapping("/employees/{id}/account/access")
    @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    public void access(Authentication auth, @PathVariable long id, @Valid @RequestBody AccessInput input) { service.permissions(auth, id, input.role(), input.deniedPermissions()); }
    public record PasswordChange(@NotBlank @Size(max=256) String currentPassword, @NotBlank @Size(max=72) String newPassword) {}
    public record PasswordReset(@Size(max=72) String newPassword) {}
    public record AccountInput(@NotBlank @Size(max=100) String username, @Size(max=72) String password, @Pattern(regexp="EMPLOYEE|ADMIN") String role) {}
    public record AccessInput(@NotBlank String role, @NotNull List<@NotNull String> deniedPermissions) {}
}
