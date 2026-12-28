package pl.uiwms.identity;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Set;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.server.ResponseStatusException;

public class AccountSessionFilter extends OncePerRequestFilter {

    private final CurrentAccess access;
    private static final Set<String> CHANGE_ALLOWED = Set.of(
        "/api/v1/auth/me",
        "/api/v1/auth/csrf",
        "/api/v1/auth/logout",
        "/api/v1/account/password"
    );

    /**
     * Przygotowuję obiekt AccountSessionFilter z przekazanych danych i zależności.
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     */
    public AccountSessionFilter(CurrentAccess access) {
        this.access = access;
    }

    /**
     * Sprawdzam żądanie HTTP w filtrze i przekazuję je dalej albo zapisuję odpowiedź odrzucającą.
     * @param request bieżące żądanie HTTP ({@code HttpServletRequest})
     * @param response odpowiedź HTTP ({@code HttpServletResponse})
     * @param chain łańcuch filtrów HTTP ({@code FilterChain})
     * Nie zwracam wartości.
     */
    @Override
    protected void doFilterInternal(
        HttpServletRequest request,
        HttpServletResponse response,
        FilterChain chain
    ) throws ServletException, IOException {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (
            auth != null &&
            auth.isAuthenticated() &&
            !(auth instanceof AnonymousAuthenticationToken) &&
            request.getRequestURI().startsWith("/api/v1/")
        ) {
            try {
                var user = access.user(auth);
                if (
                    user.mustChangePassword() && !CHANGE_ALLOWED.contains(request.getRequestURI())
                ) {
                    pl.uiwms.securityevents.SecurityEventContext.mark(
                        pl.uiwms.securityevents.SecurityEventType.PASSWORD_CHANGE_REQUIRED,
                        pl.uiwms.securityevents.SecurityReason.INITIAL_PASSWORD_REQUIRED
                    );
                    response.setStatus(403);
                    response.setContentType("application/json;charset=UTF-8");
                    response
                        .getWriter()
                        .write(
                            "{\"message\":\"Przed dalszą pracą zmień hasło początkowe.\",\"code\":\"PASSWORD_CHANGE_REQUIRED\"}"
                        );
                    return;
                }
            } catch (ResponseStatusException ex) {
                pl.uiwms.securityevents.SecurityEventContext.mark(
                    pl.uiwms.securityevents.SecurityEventType.SESSION_INVALID,
                    pl.uiwms.securityevents.SecurityReason.SESSION_REVOKED
                );
                var session = request.getSession(false);
                if (session != null) {
                    session.invalidate();
                }
                SecurityContextHolder.clearContext();
                response.sendError(401);
                return;
            }
        }
        chain.doFilter(request, response);
    }
}
