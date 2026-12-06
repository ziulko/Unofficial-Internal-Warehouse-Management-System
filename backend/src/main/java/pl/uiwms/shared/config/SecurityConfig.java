package pl.uiwms.shared.config;

import jakarta.servlet.DispatcherType;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import pl.uiwms.identity.AccountSessionFilter;
import pl.uiwms.identity.CurrentAccess;
import pl.uiwms.identity.AccountPrincipal;
import pl.uiwms.securityevents.*;
import org.springframework.security.web.context.SecurityContextHolderFilter;
import org.springframework.security.web.csrf.CsrfException;

@Configuration
public class SecurityConfig {
    @Bean
    PasswordEncoder passwordEncoder() { return new BCryptPasswordEncoder(12); }

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http, CurrentAccess access) throws Exception {
        return http.authorizeHttpRequests(auth -> auth
                .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                .requestMatchers("/actuator/health", "/api/v1/system/info", "/api/v1/auth/csrf", "/api/v1/auth/login").permitAll()
                .requestMatchers("/api/v1/admin/**").hasAnyRole("ADMIN", "OWNER")
                .anyRequest().authenticated())
            .formLogin(form -> form.loginProcessingUrl("/api/v1/auth/login")
                .successHandler((request, response, auth) -> {
                    if(auth.getPrincipal() instanceof AccountPrincipal principal)SecurityEventContext.actor(principal.userId());
                    SecurityEventContext.mark(SecurityEventType.AUTH_LOGIN_SUCCEEDED,SecurityReason.AUTHENTICATED);
                    response.setStatus(204);
                })
                .failureHandler((request, response, error) -> {
                    if(error instanceof org.springframework.security.authentication.AuthenticationServiceException){
                        SecurityEventContext.mark(SecurityEventType.AUTH_SERVICE_ERROR,SecurityReason.AUTH_BACKEND_FAILURE);
                        response.sendError(503,"Usługa logowania jest chwilowo niedostępna");
                    }else{
                        SecurityEventContext.mark(SecurityEventType.AUTH_LOGIN_FAILED,SecurityReason.CREDENTIALS_REJECTED);
                        response.sendError(401, "Nieprawidłowy login lub hasło");
                    }
                }))
            .logout(logout -> logout.logoutUrl("/api/v1/auth/logout")
                .logoutSuccessHandler((request, response, auth) -> {
                    if(auth!=null&&auth.getPrincipal() instanceof AccountPrincipal principal)SecurityEventContext.actor(principal.userId());
                    SecurityEventContext.mark(SecurityEventType.AUTH_LOGOUT,SecurityReason.LOGGED_OUT);response.setStatus(204);
                }))
            .exceptionHandling(errors -> errors
                .authenticationEntryPoint((request, response, error) -> response.sendError(401))
                .accessDeniedHandler((request, response, error) -> {
                    if(error instanceof CsrfException)SecurityEventContext.mark(SecurityEventType.CSRF_REJECTED,SecurityReason.CSRF_INVALID);
                    response.sendError(403);
                }))
            .addFilterAfter(new SecurityActorFilter(), SecurityContextHolderFilter.class)
            .addFilterBefore(new AccountSessionFilter(access), AuthorizationFilter.class)
            .build();
    }
}
