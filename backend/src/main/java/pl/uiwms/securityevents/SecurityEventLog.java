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
    private final AtomicLong dropped=new AtomicLong(),failures=new AtomicLong(),stored=new AtomicLong(),lastWarning=new AtomicLong();
    private volatile String lastStoredAt;
    public SecurityEventLog(SecurityEventStore store,ObjectMapper json,
        @Value("${app.security-events.queue-capacity:1000}") int capacity,
        @Value("${app.security-events.retention-days:90}") int retentionDays){
        if(capacity<1||capacity>10000||retentionDays<7||retentionDays>3650)throw new IllegalArgumentException("Invalid security event queue or retention settings");
        this.store=store;this.json=json;this.queue=new ArrayBlockingQueue<>(capacity);this.retentionDays=retentionDays;
    }
    public void record(SecurityEvent event){
        try{
            LoggerFactory.getLogger("uiwms.security.events").info(json.writeValueAsString(event));
            if(!queue.offer(event)){dropped.incrementAndGet();warn();}
        }catch(RuntimeException error){failures.incrementAndGet();warn();}
    }
    private void warn(){
        long now=System.currentTimeMillis(),last=lastWarning.get();
        if(now-last>60000&&lastWarning.compareAndSet(last,now))
            LoggerFactory.getLogger(getClass()).warn("Security event storage degraded: dropped={}, failures={}; check the protected JSON log stream",dropped.get(),failures.get());
    }
    @Scheduled(fixedDelayString="${app.security-events.flush-delay-ms:1000}")
    public void flush(){
        var batch=new ArrayList<SecurityEvent>();queue.drainTo(batch,100);
        if(batch.isEmpty())return;
        try{store.append(batch);stored.addAndGet(batch.size());lastStoredAt=Instant.now().toString();}
        catch(RuntimeException error){failures.incrementAndGet();for(var event:batch)if(!queue.offer(event))dropped.incrementAndGet();warn();}
    }
    @Scheduled(fixedDelayString="${app.security-events.retention-delay-ms:3600000}",initialDelayString="${app.security-events.retention-initial-delay-ms:60000}")
    public void purge(){try{store.purge(retentionDays);}catch(RuntimeException error){failures.incrementAndGet();warn();}}
    public Map<String,Object> status(){
        var result=new LinkedHashMap<String,Object>();result.put("queued",queue.size());result.put("dropped",dropped.get());
        result.put("persistenceFailures",failures.get());result.put("storedSinceStart",stored.get());
        result.put("lastStoredAt",lastStoredAt);result.put("retentionDays",retentionDays);return result;
    }
}
