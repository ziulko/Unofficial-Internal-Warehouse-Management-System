package pl.uiwms.securityevents;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.util.UUID;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.*;
import org.springframework.web.servlet.HandlerMapping;
import tools.jackson.databind.json.JsonMapper;

class SecurityEventFilterTest {

    SecurityEventLog log;
    SecurityEventFilter filter;

    /**
     * Przygotowuję izolowane zależności i stan wymagany przez test.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @BeforeEach
    void setup() {
        log = mock(SecurityEventLog.class);
        filter = new SecurityEventFilter(log);
    }

    /**
     * Czyszczę stan przechowywany dla bieżącej operacji.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @AfterEach
    void clear() {
        assertNull(SecurityEventContext.CURRENT.get());
    }

    /**
     * Odczytuję zdarzenie przechwycone przez zależność testową.
     * @return wynik operacji w postaci SecurityEvent
     */
    SecurityEvent captured() {
        var argument = ArgumentCaptor.forClass(SecurityEvent.class);
        verify(log).record(argument.capture());
        return argument.getValue();
    }

    /**
     * Sprawdzam klasyfikację odpowiedzi HTTP do zdarzeń bezpieczeństwa.
     * @param status stan operacji lub zasobu ({@code int})
     * @param expected oczekiwany wynik lub stan odniesienia ({@code SecurityEventType})
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @ParameterizedTest
    @CsvSource({
        "400,INPUT_REJECTED",
        "401,AUTH_REQUIRED",
        "403,ACCESS_DENIED",
        "404,RESOURCE_UNAVAILABLE",
        "405,REQUEST_REJECTED",
        "409,OPERATION_CONFLICT",
        "413,UPLOAD_REJECTED",
        "415,REQUEST_REJECTED",
        "422,INPUT_REJECTED",
        "429,REQUEST_THROTTLED",
        "500,OPERATION_ERROR",
        "503,OPERATION_ERROR",
    })
    void classifiesResponses(int status, SecurityEventType expected) throws Exception {
        var response = new MockHttpServletResponse();
        filter.doFilter(
            new MockHttpServletRequest("POST", "/api/v1/employees"),
            response,
            (req, res) -> response.setStatus(status)
        );
        var event = captured();
        assertEquals(expected, event.eventType());
        assertEquals(status, event.status());
        assertEquals(event.requestId().toString(), response.getHeader("X-Request-ID"));
        assertTrue(event.durationMs() >= 0);
    }

    /**
     * Sprawdzam pomijanie zwykłych udanych wywołań API w rejestrze bezpieczeństwa.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void logsNoRoutineSuccessfulApiCalls() throws Exception {
        filter.doFilter(
            new MockHttpServletRequest("GET", "/api/v1/employees"),
            new MockHttpServletResponse(),
            (req, res) -> {}
        );
        verifyNoInteractions(log);
    }

    /**
     * Sprawdzam odrzucenie nieufnych danych żądania i zapis samego szablonu trasy.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void rejectsUntrustedRequestDataAndUsesOnlyRouteTemplate() throws Exception {
        String secret = "DO_NOT_RECORD_SECRET_MARKER";
        var request = new MockHttpServletRequest("POST", "/api/v1/employees/" + secret);
        request.setQueryString("token=" + secret);
        request.addParameter("password", secret);
        request.addParameter("username", secret);
        request.addHeader("Cookie", secret);
        request.addHeader("Authorization", "Bearer " + secret);
        request.addHeader("User-Agent", secret);
        request.addHeader("X-Request-ID", secret);
        request.addHeader("X-Forwarded-For", "198.51.100.77");
        request.setRemoteAddr("127.0.0.1");
        request.setAttribute(
            HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE,
            "/api/v1/employees/{id}"
        );
        filter.doFilter(request, new MockHttpServletResponse(), (req, res) ->
            ((MockHttpServletResponse) res).setStatus(403)
        );
        var event = captured();
        String json = JsonMapper.builder().build().writeValueAsString(event);
        assertFalse(json.contains(secret));
        assertFalse(json.contains("198.51.100.77"));
        assertEquals("127.0.0.1", event.peerIp());
        assertEquals("/api/v1/employees/{id}", event.route());
    }

    /**
     * Sprawdzam zapis konta ustalonego przez serwer bez surowego loginu.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void recordsServerDerivedTargetWithoutRawLogin() throws Exception {
        var request = new MockHttpServletRequest("POST", "/api/v1/auth/login");
        filter.doFilter(request, new MockHttpServletResponse(), (req, res) -> {
            SecurityEventContext.loginTarget(41);
            SecurityEventContext.actor(99);
            SecurityEventContext.mark(
                SecurityEventType.AUTH_LOGIN_FAILED,
                SecurityReason.CREDENTIALS_REJECTED
            );
            ((MockHttpServletResponse) res).setStatus(401);
        });
        var event = captured();
        assertEquals(41L, event.targetUserId());
        assertNull(event.actorUserId());
        assertEquals(SecurityEventType.AUTH_LOGIN_FAILED, event.eventType());
    }

    /**
     * Sprawdzam rejestrowanie błędu serwera bez treści wyjątku.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void recordsServerFailureWithoutExceptionMessage() throws Exception {
        var request = new MockHttpServletRequest("POST", "/api/v1/test/SECRET_PATH");
        assertThrows(IllegalStateException.class, () ->
            filter.doFilter(request, new MockHttpServletResponse(), (req, res) -> {
                throw new IllegalStateException("SECRET_EXCEPTION");
            })
        );
        var event = captured();
        assertEquals(500, event.status());
        assertEquals("/api/v1/{unmatched}", event.route());
        assertFalse(JsonMapper.builder().build().writeValueAsString(event).contains("SECRET"));
    }

    /**
     * Sprawdzam, że błąd rejestrowania zdarzeń nie zmienia odpowiedzi biznesowej.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void telemetryFailureDoesNotChangeBusinessResponse() throws Exception {
        doThrow(new IllegalStateException("LOGGING_SECRET")).when(log).record(any());
        var response = new MockHttpServletResponse();
        assertDoesNotThrow(() ->
            filter.doFilter(
                new MockHttpServletRequest("POST", "/api/v1/test"),
                response,
                (req, res) -> response.setStatus(409)
            )
        );
        assertEquals(409, response.getStatus());
    }

    /**
     * Sprawdzam odrzucenie niepoprawnego adresu partnera i metody HTTP.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void discardsMalformedPeerAndMethod() throws Exception {
        var request = new MockHttpServletRequest("SECRET_METHOD", "/api/v1/test");
        request.setRemoteAddr("fake\r\nSECRET");
        var response = new MockHttpServletResponse();
        filter.doFilter(request, response, (req, res) -> response.setStatus(403));
        assertEquals("OTHER", captured().method());
        var argument = ArgumentCaptor.forClass(SecurityEvent.class);
        verify(log, atLeastOnce()).record(argument.capture());
        assertNull(argument.getValue().peerIp());
    }

    /**
     * Sprawdzam nadanie odrębnego identyfikatora każdemu żądaniu.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void generatesDifferentIdentifiersForEachRequest() throws Exception {
        var a = new MockHttpServletResponse();
        var b = new MockHttpServletResponse();
        filter.doFilter(new MockHttpServletRequest("GET", "/api/v1/test"), a, (req, res) -> {});
        filter.doFilter(new MockHttpServletRequest("GET", "/api/v1/test"), b, (req, res) -> {});
        assertNotEquals(
            UUID.fromString(a.getHeader("X-Request-ID")),
            UUID.fromString(b.getHeader("X-Request-ID"))
        );
    }

    /**
     * Sprawdzam zachowanie ustalonego statusu odpowiedzi przy błędzie jej przekazania.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void preservesCommittedStatusWhenTransferFails() throws Exception {
        var response = new MockHttpServletResponse();
        assertThrows(java.io.IOException.class, () ->
            filter.doFilter(
                new MockHttpServletRequest("GET", "/api/v1/test"),
                response,
                (req, res) -> {
                    response.setStatus(200);
                    response.flushBuffer();
                    throw new java.io.IOException("SECRET_TRANSFER_ERROR");
                }
            )
        );
        var event = captured();
        assertEquals(200, event.status());
        assertEquals(SecurityEventType.OPERATION_ERROR, event.eventType());
        assertEquals("ERROR", event.severity());
    }
}
