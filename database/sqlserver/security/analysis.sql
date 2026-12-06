-- Read-only analysis examples. Run only with authorized access.
-- All timestamps in this table are UTC. A candidate is not a confirmed incident.
SET NOCOUNT ON;

-- Recent application events; do not export real identifiers publicly.
SELECT TOP(100) occurred_at,request_id,event_type,reason,severity,
    actor_user_id,target_user_id,http_status,http_method,route_template,peer_ip
FROM audit.security_events
WHERE occurred_at>=DATEADD(hour,-24,SYSUTCDATETIME())
ORDER BY occurred_at DESC,id DESC;

-- Candidate: repeated rejected credentials in the past five minutes.
-- peer_ip may identify a shared reverse proxy, not the originating workstation.
SELECT peer_ip,target_user_id,COUNT(*) AS attempts,
    MIN(occurred_at) AS first_seen,MAX(occurred_at) AS last_seen
FROM audit.security_events
WHERE event_type='AUTH_LOGIN_FAILED'
  AND occurred_at>=DATEADD(minute,-5,SYSUTCDATETIME())
GROUP BY peer_ip,target_user_id
HAVING COUNT(*)>=5
ORDER BY attempts DESC;

-- Candidate: repeated denials, including deliberately hidden resources.
SELECT actor_user_id,event_type,route_template,COUNT(*) AS attempts
FROM audit.security_events
WHERE event_type IN('ACCESS_DENIED','RESOURCE_UNAVAILABLE','CSRF_REJECTED')
  AND occurred_at>=DATEADD(minute,-15,SYSUTCDATETIME())
GROUP BY actor_user_id,event_type,route_template
HAVING COUNT(*)>=5
ORDER BY attempts DESC;

-- Availability and integrity: investigate cause rather than assuming an attack.
SELECT TOP(100) occurred_at,request_id,event_type,reason,http_status,route_template
FROM audit.security_events
WHERE event_type IN('AUTH_SERVICE_ERROR','OPERATION_ERROR','FILE_INTEGRITY_FAILURE')
  AND occurred_at>=DATEADD(hour,-24,SYSUTCDATETIME())
ORDER BY occurred_at DESC,id DESC;
