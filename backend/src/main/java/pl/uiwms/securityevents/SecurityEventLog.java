package pl.uiwms.securityevents;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.atomic.*;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

@Service
public class SecurityEventLog {

    private final SecurityEventStore store;
    private final ObjectMapper json;
    private final ArrayBlockingQueue<SecurityEvent> queue;
    private final int retentionDays;
    private final AtomicLong dropped = new AtomicLong(),
        failures = new AtomicLong(),
        stored = new AtomicLong(),
        lastWarning = new AtomicLong();
    private volatile String lastStoredAt;

    /**
     * Przygotowuję obiekt SecurityEventLog z przekazanych danych i zależności.
     * @param store serwis trwałego zapisu zdarzeń ({@code SecurityEventStore})
     * @param json dane JSON ({@code ObjectMapper})
     * @param capacity pojemność kolejki zdarzeń ({@code int})
     * @param retentionDays czas przechowywania zdarzeń w dniach ({@code int})
     */
    public SecurityEventLog(
        SecurityEventStore store,
        ObjectMapper json,
        @Value("${app.security-events.queue-capacity:1000}") int capacity,
        @Value("${app.security-events.retention-days:90}") int retentionDays
    ) {
        if (capacity < 1 || capacity > 10000 || retentionDays < 7 || retentionDays > 3650) {
            throw new IllegalArgumentException(
                "Invalid security event queue or retention settings"
            );
        }
        this.store = store;
        this.json = json;
        this.queue = new ArrayBlockingQueue<>(capacity);
        this.retentionDays = retentionDays;
    }

    /**
     * Zapisuję wpis zdarzeń bezpieczeństwa.
     * @param event zdarzenie aplikacji lub interfejsu ({@code SecurityEvent})
     * Nie zwracam wartości.
     */
    public void record(SecurityEvent event) {
        try {
            LoggerFactory.getLogger("uiwms.security.events").info(json.writeValueAsString(event));
            if (!queue.offer(event)) {
                dropped.incrementAndGet();
                warn();
            }
        } catch (RuntimeException error) {
            failures.incrementAndGet();
            warn();
        }
    }

    /**
     * Rejestruję ostrzeżenie diagnostyczne zgodnie z ograniczeniem częstotliwości.
     * Nie zwracam wartości.
     */
    private void warn() {
        long now = System.currentTimeMillis(),
            last = lastWarning.get();
        if (now - last > 60000 && lastWarning.compareAndSet(last, now)) {
            LoggerFactory.getLogger(getClass()).warn(
                "Security event storage degraded: dropped={}, failures={}; check the protected JSON log stream",
                dropped.get(),
                failures.get()
            );
        }
    }

    /**
     * Zapisuję partię oczekujących zdarzeń i obsługuję błąd zapisu.
     * Nie zwracam wartości.
     */
    @Scheduled(fixedDelayString = "${app.security-events.flush-delay-ms:1000}")
    public void flush() {
        var batch = new ArrayList<SecurityEvent>();
        queue.drainTo(batch, 100);
        if (batch.isEmpty()) {
            return;
        }
        try {
            store.append(batch);
            stored.addAndGet(batch.size());
            lastStoredAt = Instant.now().toString();
        } catch (RuntimeException error) {
            failures.incrementAndGet();
            for (var event : batch) {
                if (!queue.offer(event)) {
                    dropped.incrementAndGet();
                }
            }
            warn();
        }
    }

    /**
     * Usuwam dane kwalifikujące się do sprzątania według zasad retencji.
     * Nie zwracam wartości.
     */
    @Scheduled(
        fixedDelayString = "${app.security-events.retention-delay-ms:3600000}",
        initialDelayString = "${app.security-events.retention-initial-delay-ms:60000}"
    )
    public void purge() {
        try {
            store.purge(retentionDays);
        } catch (RuntimeException error) {
            failures.incrementAndGet();
            warn();
        }
    }

    /**
     * Zwracam liczniki kolejki, odrzuceń i błędów zapisu audytu oraz czas ostatniego zapisu i retencję.
     * @return dane operacji zdarzeń bezpieczeństwa przeznaczone do odpowiedzi API
     */
    public Map<String, Object> status() {
        var result = new LinkedHashMap<String, Object>();
        result.put("queued", queue.size());
        result.put("dropped", dropped.get());
        result.put("persistenceFailures", failures.get());
        result.put("storedSinceStart", stored.get());
        result.put("lastStoredAt", lastStoredAt);
        result.put("retentionDays", retentionDays);
        return result;
    }
}
