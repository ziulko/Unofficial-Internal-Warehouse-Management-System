package pl.uiwms.securityevents;

import java.sql.*;
import java.time.Instant;
import java.util.List;
import org.springframework.jdbc.core.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;

@Service
public class SecurityEventStore {
    private final JdbcTemplate jdbc;
    public SecurityEventStore(JdbcTemplate jdbc){this.jdbc=jdbc;}
    @Transactional(propagation=Propagation.REQUIRES_NEW)
    public void append(List<SecurityEvent> events){
        jdbc.batchUpdate("""
            INSERT audit.security_events(event_id,request_id,occurred_at,event_type,reason,severity,
                actor_user_id,target_user_id,http_method,route_template,http_status,peer_ip,duration_ms)
            SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?
            WHERE NOT EXISTS(SELECT 1 FROM audit.security_events WITH(UPDLOCK,HOLDLOCK) WHERE event_id=?)
            """,new BatchPreparedStatementSetter(){
                @Override public int getBatchSize(){return events.size();}
                @Override public void setValues(PreparedStatement p,int index)throws SQLException {
                    var e=events.get(index);
                    p.setString(1,e.eventId().toString());p.setString(2,e.requestId().toString());
                    p.setTimestamp(3,Timestamp.from(Instant.parse(e.timestamp())));
                    p.setString(4,e.eventType().name());p.setString(5,e.reason().name());p.setString(6,e.severity());
                    p.setObject(7,e.actorUserId(),Types.BIGINT);p.setObject(8,e.targetUserId(),Types.BIGINT);
                    p.setString(9,e.method());p.setString(10,e.route());p.setInt(11,e.status());p.setString(12,e.peerIp());
                    p.setLong(13,e.durationMs());p.setString(14,e.eventId().toString());
                }
            });
    }
    public void purge(int days){jdbc.update("EXEC audit.purge_security_events @retention_days=?",days);}
}
