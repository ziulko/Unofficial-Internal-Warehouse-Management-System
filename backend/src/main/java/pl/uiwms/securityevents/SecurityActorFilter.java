package pl.uiwms.securityevents;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;
import pl.uiwms.identity.AccountPrincipal;

public class SecurityActorFilter extends OncePerRequestFilter {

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
    ) throws IOException, ServletException {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        if (
            authentication != null &&
            authentication.isAuthenticated() &&
            authentication.getPrincipal() instanceof AccountPrincipal principal
        ) {
            SecurityEventContext.actor(principal.userId());
        }
        chain.doFilter(request, response);
    }
}
