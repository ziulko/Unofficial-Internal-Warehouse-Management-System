package pl.uiwms.shared.config;

import jakarta.servlet.DispatcherType;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.context.SecurityContextHolderFilter;
import org.springframework.security.web.csrf.CsrfException;
import pl.uiwms.identity.AccountPrincipal;
import pl.uiwms.identity.AccountSessionFilter;
import pl.uiwms.identity.CurrentAccess;
import pl.uiwms.operations.*;
import pl.uiwms.securityevents.*;

@Configuration
public class SecurityConfig {

    /**
     * Konfiguruję BCrypt do haszowania i weryfikacji haseł kont.
     * @return konfiguracja BCrypt używana przez Spring Security
     */
    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder(12);
    }

    /**
     * Konfiguruję sesję, CSRF, autoryzację endpointów oraz obsługę logowania i wylogowania.
     * @param http konfigurator łańcucha zabezpieczeń Spring Security ({@code HttpSecurity})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param operations serwis kopii, aktualizacji i przerwy technicznej ({@code OperationsService})
     * @return łańcuch zabezpieczeń żądań HTTP
     */
    @Bean
    SecurityFilterChain securityFilterChain(
        HttpSecurity http,
        CurrentAccess access,
        OperationsService operations
    ) throws Exception {
        return http
            .authorizeHttpRequests(auth ->
                auth
                    .dispatcherTypeMatchers(DispatcherType.ERROR)
                    .permitAll()
                    .requestMatchers(
                        "/actuator/health",
                        "/api/v1/system/info",
                        "/api/v1/system/maintenance",
                        "/api/v1/auth/csrf",
                        "/api/v1/auth/login"
                    )
                    .permitAll()
                    .requestMatchers("/api/v1/admin/**")
                    .hasAnyRole("ADMIN", "OWNER")
                    .anyRequest()
                    .authenticated()
            )
            .formLogin(form ->
                form
                    .loginProcessingUrl("/api/v1/auth/login")
                    .successHandler((request, response, auth) -> {
                        var state = operations.maintenance();
                        var user = access.user(auth);
                        if (
                            Boolean.TRUE.equals(state.get("active")) &&
                            (!Boolean.TRUE.equals(state.get("adminAllowed")) ||
                                !(user.role().equals("OWNER") || user.canAccessMaintenance()))
                        ) {
                            var session = request.getSession(false);
                            if (session != null) {
                                session.invalidate();
                            }
                            org.springframework.security.core.context.SecurityContextHolder.clearContext();
                            MaintenanceFilter.reject(response);
                            return;
                        }
                        request
                            .getSession()
                            .setAttribute("maintenanceEpoch", state.getOrDefault("epoch", ""));
                        if (auth.getPrincipal() instanceof AccountPrincipal principal) {
                            SecurityEventContext.actor(principal.userId());
                        }
                        SecurityEventContext.mark(
                            SecurityEventType.AUTH_LOGIN_SUCCEEDED,
                            SecurityReason.AUTHENTICATED
                        );
                        response.setStatus(204);
                    })
                    .failureHandler((request, response, error) -> {
                        if (
                            error instanceof
                                org.springframework.security.authentication.AuthenticationServiceException
                        ) {
                            SecurityEventContext.mark(
                                SecurityEventType.AUTH_SERVICE_ERROR,
                                SecurityReason.AUTH_BACKEND_FAILURE
                            );
                            response.sendError(503, "Usługa logowania jest chwilowo niedostępna");
                        } else {
                            SecurityEventContext.mark(
                                SecurityEventType.AUTH_LOGIN_FAILED,
                                SecurityReason.CREDENTIALS_REJECTED
                            );
                            response.sendError(401, "Nieprawidłowy login lub hasło");
                        }
                    })
            )
            .logout(logout ->
                logout
                    .logoutUrl("/api/v1/auth/logout")
                    .logoutSuccessHandler((request, response, auth) -> {
                        if (
                            auth != null &&
                            auth.getPrincipal() instanceof AccountPrincipal principal
                        ) {
                            SecurityEventContext.actor(principal.userId());
                        }
                        SecurityEventContext.mark(
                            SecurityEventType.AUTH_LOGOUT,
                            SecurityReason.LOGGED_OUT
                        );
                        response.setStatus(204);
                    })
            )
            .exceptionHandling(errors ->
                errors
                    .authenticationEntryPoint((request, response, error) -> response.sendError(401))
                    .accessDeniedHandler((request, response, error) -> {
                        if (error instanceof CsrfException) {
                            SecurityEventContext.mark(
                                SecurityEventType.CSRF_REJECTED,
                                SecurityReason.CSRF_INVALID
                            );
                        }
                        response.sendError(403);
                    })
            )
            .addFilterAfter(new SecurityActorFilter(), SecurityContextHolderFilter.class)
            .addFilterBefore(
                new MaintenanceFilter(operations, access),
                UsernamePasswordAuthenticationFilter.class
            )
            .addFilterBefore(new AccountSessionFilter(access), AuthorizationFilter.class)
            .build();
    }
}
