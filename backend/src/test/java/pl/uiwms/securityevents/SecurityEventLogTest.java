package pl.uiwms.securityevents;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class SecurityEventLogTest {

    /**
     * Przygotowuję bezpieczne zdarzenie do scenariusza testowego.
     * @return wynik operacji w postaci SecurityEvent
     */
    SecurityEvent event() {
        return new SecurityEvent(
            "uiwms.security.v1",
            UUID.randomUUID(),
            UUID.randomUUID(),
            Instant.now().toString(),
            SecurityEventType.AUTH_LOGIN_FAILED,
            SecurityReason.CREDENTIALS_REJECTED,
            "WARN",
            null,
            1L,
            "POST",
            "/api/v1/auth/login",
            401,
            "127.0.0.1",
            1
        );
    }

    /**
     * Sprawdzam ograniczenie kolejki i licznik odrzuconych zdarzeń.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void boundsQueueAndReportsOverflow() {
        var store = mock(SecurityEventStore.class);
        var log = new SecurityEventLog(store, JsonMapper.builder().build(), 1, 90);
        log.record(event());
        log.record(event());
        assertEquals(1, log.status().get("queued"));
        assertEquals(1L, log.status().get("dropped"));
        log.flush();
        verify(store).append(anyList());
        assertEquals(0, log.status().get("queued"));
        assertEquals(1L, log.status().get("storedSinceStart"));
    }

    /**
     * Sprawdzam ponowienie partii po błędzie zapisu i późniejsze odtworzenie działania.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void requeuesFailedBatchAndRecovers() {
        var store = mock(SecurityEventStore.class);
        var log = new SecurityEventLog(store, JsonMapper.builder().build(), 10, 90);
        doThrow(new IllegalStateException("SECRET_DB_ERROR"))
            .doNothing()
            .when(store)
            .append(anyList());
        log.record(event());
        assertDoesNotThrow(log::flush);
        assertEquals(1, log.status().get("queued"));
        assertEquals(1L, log.status().get("persistenceFailures"));
        log.flush();
        assertEquals(0, log.status().get("queued"));
        assertEquals(1L, log.status().get("storedSinceStart"));
        assertNotNull(log.status().get("lastStoredAt"));
    }

    /**
     * Sprawdzam dozwolone wartości retencji i pojemności kolejki.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void validatesRetentionAndCapacity() {
        var store = mock(SecurityEventStore.class);
        var json = JsonMapper.builder().build();
        assertThrows(IllegalArgumentException.class, () ->
            new SecurityEventLog(store, json, 0, 90)
        );
        assertThrows(IllegalArgumentException.class, () -> new SecurityEventLog(store, json, 1, 1));
        assertThrows(IllegalArgumentException.class, () ->
            new SecurityEventLog(store, json, 10001, 90)
        );
    }
}
