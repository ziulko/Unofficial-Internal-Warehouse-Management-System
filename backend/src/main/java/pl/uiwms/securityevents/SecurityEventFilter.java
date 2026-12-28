package pl.uiwms.securityevents;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerMapping;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
public class SecurityEventFilter extends OncePerRequestFilter {

    private final SecurityEventLog log;

    /**
     * Przygotowuję obiekt SecurityEventFilter z przekazanych danych i zależności.
     * @param log rejestr zdarzeń bezpieczeństwa ({@code SecurityEventLog})
     */
    public SecurityEventFilter(SecurityEventLog log) {
        this.log = log;
    }

    /**
     * Sprawdzam, czy wskazane żądanie powinno ominąć ten filtr.
     * @param request bieżące żądanie HTTP ({@code HttpServletRequest})
     * @return true dla ścieżek spoza /api/v1/, które pomijam przy rejestrowaniu zdarzeń tego filtra
     */
    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith("/api/v1/");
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
    ) throws IOException, ServletException {
        var previous = SecurityEventContext.CURRENT.get();
        var state = new SecurityEventContext.State(
            "POST".equals(request.getMethod()) &&
                "/api/v1/auth/login".equals(request.getRequestURI())
        );
        SecurityEventContext.CURRENT.set(state);
        response.setHeader("X-Request-ID", state.requestId.toString());
        long start = System.nanoTime();
        boolean failed = false;
        try {
            chain.doFilter(request, response);
        } catch (IOException | ServletException | RuntimeException error) {
            failed = true;
            throw error;
        } finally {
            try {
                int status = failed && !response.isCommitted() ? 500 : response.getStatus();
                var type = failed
                    ? SecurityEventType.OPERATION_ERROR
                    : state.type == null
                      ? classify(status)
                      : state.type;
                if (type != null) {
                    String peer = request.getRemoteAddr();
                    if (peer == null || !peer.matches("[0-9a-fA-F:.]{1,64}")) {
                        peer = null;
                    }
                    String method = Set.of(
                        "GET",
                        "POST",
                        "PUT",
                        "PATCH",
                        "DELETE",
                        "HEAD",
                        "OPTIONS"
                    ).contains(request.getMethod())
                        ? request.getMethod()
                        : "OTHER";
                    try {
                        log.record(
                            new SecurityEvent(
                                "uiwms.security.v1",
                                UUID.randomUUID(),
                                state.requestId,
                                Instant.now().toString(),
                                type,
                                failed
                                    ? SecurityReason.SERVER_FAILURE
                                    : state.reason == null
                                      ? reason(type)
                                      : state.reason,
                                failed ? "ERROR" : severity(type, status),
                                state.actor,
                                state.target,
                                method,
                                route(request, state),
                                status,
                                peer,
                                Math.max(0, (System.nanoTime() - start) / 1_000_000)
                            )
                        );
                    } catch (RuntimeException loggingFailure) {
                        org.slf4j.LoggerFactory.getLogger(getClass()).warn(
                            "Security telemetry failed for request {}",
                            state.requestId
                        );
                    }
                }
            } finally {
                if (previous == null) {
                    SecurityEventContext.CURRENT.remove();
                } else {
                    SecurityEventContext.CURRENT.set(previous);
                }
            }
        }
    }

    /**
     * Normalizuję trasę HTTP do dozwolonego szablonu.
     * @param request bieżące żądanie HTTP ({@code HttpServletRequest})
     * @param state stan zapisywany przez operację ({@code SecurityEventContext.State})
     * @return tekst ustalony przez metodę dla zdarzeń bezpieczeństwa
     */
    static String route(HttpServletRequest request, SecurityEventContext.State state) {
        if (state.login) {
            return "/api/v1/auth/login";
        }
        if ("/api/v1/auth/logout".equals(request.getRequestURI())) {
            return "/api/v1/auth/logout";
        }
        var pattern = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
        if (pattern != null) {
            String value = pattern.toString();
            if (value.length() <= 200 && value.matches("/api/v1/[a-zA-Z0-9/{}_.:-]+")) {
                return value;
            }
        }
        return "/api/v1/{unmatched}";
    }

    /**
     * Ustalam kategorię zdarzenia na podstawie wyniku żądania i jego kontekstu.
     * @param status stan operacji lub zasobu ({@code int})
     * @return wynik operacji w postaci SecurityEventType
     */
    static SecurityEventType classify(int status) {
        return switch (status) {
            case 400, 422 -> SecurityEventType.INPUT_REJECTED;
            case 401 -> SecurityEventType.AUTH_REQUIRED;
            case 403 -> SecurityEventType.ACCESS_DENIED;
            case 404 -> SecurityEventType.RESOURCE_UNAVAILABLE;
            case 409 -> SecurityEventType.OPERATION_CONFLICT;
            case 413 -> SecurityEventType.UPLOAD_REJECTED;
            case 405, 415 -> SecurityEventType.REQUEST_REJECTED;
            case 429 -> SecurityEventType.REQUEST_THROTTLED;
            default -> status >= 500 ? SecurityEventType.OPERATION_ERROR : null;
        };
    }

    /**
     * Ustalam dozwolony kod przyczyny zdarzenia.
     * @param type typ elementu ({@code SecurityEventType})
     * @return wynik operacji w postaci SecurityReason
     */
    static SecurityReason reason(SecurityEventType type) {
        return switch (type) {
            case AUTH_LOGIN_FAILED -> SecurityReason.CREDENTIALS_REJECTED;
            case AUTH_LOGIN_SUCCEEDED -> SecurityReason.AUTHENTICATED;
            case AUTH_LOGOUT -> SecurityReason.LOGGED_OUT;
            case AUTH_SERVICE_ERROR -> SecurityReason.AUTH_BACKEND_FAILURE;
            case AUTH_REQUIRED -> SecurityReason.AUTHENTICATION_REQUIRED;
            case SESSION_INVALID -> SecurityReason.SESSION_REVOKED;
            case PASSWORD_CHANGE_REQUIRED -> SecurityReason.INITIAL_PASSWORD_REQUIRED;
            case CSRF_REJECTED -> SecurityReason.CSRF_INVALID;
            case ACCESS_DENIED -> SecurityReason.PERMISSION_REQUIRED;
            case RESOURCE_UNAVAILABLE -> SecurityReason.NOT_FOUND_OR_HIDDEN;
            case INPUT_REJECTED -> SecurityReason.INVALID_INPUT;
            case OPERATION_CONFLICT -> SecurityReason.BUSINESS_OR_CONCURRENT_CONFLICT;
            case UPLOAD_REJECTED -> SecurityReason.UPLOAD_LIMIT;
            case REQUEST_REJECTED -> SecurityReason.METHOD_OR_MEDIA_REJECTED;
            case REQUEST_THROTTLED -> SecurityReason.TOO_MANY_REQUESTS;
            case FILE_INTEGRITY_FAILURE -> SecurityReason.STORED_CONTENT_MISMATCH;
            case SECURITY_EVENTS_VIEWED -> SecurityReason.AUDIT_READ;
            default -> SecurityReason.SERVER_FAILURE;
        };
    }

    /**
     * Przypisuję poziom ważności do zdarzenia.
     * @param type typ elementu ({@code SecurityEventType})
     * @param status stan operacji lub zasobu ({@code int})
     * @return tekst ustalony przez metodę dla zdarzeń bezpieczeństwa
     */
    static String severity(SecurityEventType type, int status) {
        if (status >= 500) {
            return "ERROR";
        }
        if (
            Set.of(
                SecurityEventType.AUTH_LOGIN_FAILED,
                SecurityEventType.CSRF_REJECTED,
                SecurityEventType.ACCESS_DENIED,
                SecurityEventType.REQUEST_THROTTLED
            ).contains(type)
        ) {
            return "WARN";
        }
        return "INFO";
    }
}
