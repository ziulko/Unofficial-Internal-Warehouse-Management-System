package pl.uiwms.identity;

import org.springframework.security.core.Authentication;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {
    private final CurrentAccess access;
    public AuthController(CurrentAccess access) { this.access = access; }
    @GetMapping("/me")
    public CurrentAccess.SessionUser me(Authentication authentication) { return access.user(authentication); }
    @GetMapping("/csrf")
    public Token csrf(CsrfToken token) { return new Token(token.getHeaderName(), token.getToken()); }
    public record Token(String headerName, String token) {}
}
