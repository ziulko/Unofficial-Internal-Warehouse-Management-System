package pl.uiwms.operations;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.mock.web.*;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import pl.uiwms.identity.CurrentAccess;

class MaintenanceFilterTest {

    OperationsService operations;
    CurrentAccess access;
    MaintenanceFilter filter;

    /**
     * Przygotowuję izolowane zależności i stan wymagany przez test.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @BeforeEach
    void setup() {
        operations = mock(OperationsService.class);
        access = mock(CurrentAccess.class);
        filter = new MaintenanceFilter(operations, access);
    }

    /**
     * Czyszczę stan przechowywany dla bieżącej operacji.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    /**
     * Sprawdzam odmowę logowania podczas kopii przed odczytem bazy.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void refusesLoginDuringSnapshotWithoutDatabaseLookup() throws Exception {
        when(operations.maintenance()).thenReturn(
            Map.of("active", true, "adminAllowed", false, "epoch", "pause")
        );
        var response = new MockHttpServletResponse();
        filter.doFilter(
            new MockHttpServletRequest("POST", "/api/v1/auth/login"),
            response,
            (req, res) -> fail("Must not authenticate")
        );
        assertEquals(503, response.getStatus());
        assertTrue(response.getContentAsString().contains("MAINTENANCE"));
        verifyNoInteractions(access);
    }

    /**
     * Sprawdzam odrzucenie starej sesji także po zakończeniu okna technicznego.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void oldSessionExpiresEvenAfterWindowEnds() throws Exception {
        when(operations.maintenance()).thenReturn(Map.of("active", false, "epoch", "new"));
        var request = new MockHttpServletRequest("GET", "/api/v1/auth/me");
        request.getSession().setAttribute("maintenanceEpoch", "old");
        SecurityContextHolder.getContext().setAuthentication(
            new UsernamePasswordAuthenticationToken("admin", "", List.of())
        );
        var response = new MockHttpServletResponse();
        filter.doFilter(request, response, (req, res) -> fail("Old session must expire"));
        assertEquals(401, response.getStatus());
        assertNull(SecurityContextHolder.getContext().getAuthentication());
    }

    /**
     * Sprawdzam wymaganie jawnego uprawnienia do dostępu technicznego.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void technicalAccessStillRequiresExplicitPermission() throws Exception {
        when(operations.maintenance()).thenReturn(
            Map.of("active", true, "adminAllowed", true, "epoch", "pause")
        );
        var request = new MockHttpServletRequest("GET", "/api/v1/operations");
        request.getSession().setAttribute("maintenanceEpoch", "pause");
        var auth = new UsernamePasswordAuthenticationToken("admin", "", List.of());
        SecurityContextHolder.getContext().setAuthentication(auth);
        var user = mock(CurrentAccess.SessionUser.class);
        when(user.role()).thenReturn("ADMIN");
        when(user.canAccessMaintenance()).thenReturn(false);
        when(access.user(auth)).thenReturn(user);
        var response = new MockHttpServletResponse();
        filter.doFilter(request, response, (req, res) -> fail("Missing permission"));
        assertEquals(503, response.getStatus());
    }

    /**
     * Sprawdzam dostęp właściciela z nowej sesji po zakończeniu kopii.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void ownerCanUseFreshSessionAfterSnapshot() throws Exception {
        when(operations.maintenance()).thenReturn(
            Map.of("active", true, "adminAllowed", true, "epoch", "pause")
        );
        var request = new MockHttpServletRequest("GET", "/api/v1/operations");
        request.getSession().setAttribute("maintenanceEpoch", "pause");
        var auth = new UsernamePasswordAuthenticationToken("owner", "", List.of());
        SecurityContextHolder.getContext().setAuthentication(auth);
        var user = mock(CurrentAccess.SessionUser.class);
        when(user.role()).thenReturn("OWNER");
        when(access.user(auth)).thenReturn(user);
        var response = new MockHttpServletResponse();
        boolean[] called = { false };
        filter.doFilter(request, response, (req, res) -> called[0] = true);
        assertTrue(called[0]);
    }

    /**
     * Sprawdzam blokadę dostępu przy nieczytelnym stanie przerwy.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void unreadableStateFailsClosed() throws Exception {
        when(operations.maintenance()).thenThrow(new IllegalStateException());
        var response = new MockHttpServletResponse();
        filter.doFilter(
            new MockHttpServletRequest("GET", "/api/v1/inventory"),
            response,
            (req, res) -> fail("Must fail closed")
        );
        assertEquals(503, response.getStatus());
    }
}
