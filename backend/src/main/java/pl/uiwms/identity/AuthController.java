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

    /**
     * Przygotowuję obiekt AuthController z przekazanych danych i zależności.
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     */
    public AuthController(CurrentAccess access) {
        this.access = access;
    }

    /**
     * Odczytuję profil zalogowanego konta wraz z jego aktualnymi uprawnieniami.
     * @param authentication bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return profil bieżącej sesji z uprawnieniami i powiązaniem pracownika
     */
    @GetMapping("/me")
    public CurrentAccess.SessionUser me(Authentication authentication) {
        return access.user(authentication);
    }

    /**
     * Udostępniam nazwę nagłówka i token CSRF wymagane przy zapisie danych.
     * @param token token CSRF i nazwa nagłówka przygotowane przez Spring Security ({@code CsrfToken})
     * @return nazwa nagłówka i token CSRF dla żądań zapisu
     */
    @GetMapping("/csrf")
    public Token csrf(CsrfToken token) {
        return new Token(token.getHeaderName(), token.getToken());
    }

    public record Token(String headerName, String token) {}
}
