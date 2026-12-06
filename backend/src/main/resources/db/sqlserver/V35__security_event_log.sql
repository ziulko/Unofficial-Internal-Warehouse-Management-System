-- Security telemetry is separate from successful business-change history.
CREATE TABLE audit.security_events (
    id BIGINT IDENTITY PRIMARY KEY,
    event_id UNIQUEIDENTIFIER NOT NULL UNIQUE,
    request_id UNIQUEIDENTIFIER NOT NULL UNIQUE,
    occurred_at DATETIME2(3) NOT NULL,
    event_type VARCHAR(60) NOT NULL,
    reason VARCHAR(60) NOT NULL,
    severity VARCHAR(10) NOT NULL CHECK(severity IN('INFO','WARN','ERROR')),
    actor_user_id BIGINT NULL,
    target_user_id BIGINT NULL,
    http_method VARCHAR(10) NOT NULL,
    route_template VARCHAR(200) NOT NULL,
    http_status SMALLINT NOT NULL CHECK(http_status BETWEEN 100 AND 599),
    peer_ip VARCHAR(64) NULL,
    duration_ms BIGINT NOT NULL CHECK(duration_ms>=0)
);
CREATE INDEX ix_security_events_time ON audit.security_events(occurred_at,id);
CREATE INDEX ix_security_events_type_time ON audit.security_events(event_type,occurred_at) INCLUDE(actor_user_id,target_user_id,peer_ip,http_status);
GRANT SELECT,INSERT ON OBJECT::audit.security_events TO uiwms_runtime;
DENY UPDATE,DELETE ON OBJECT::audit.security_events TO uiwms_runtime;
GO
CREATE PROCEDURE audit.purge_security_events @retention_days INT AS
BEGIN
    SET NOCOUNT ON;
    IF @retention_days<7 OR @retention_days>3650
        THROW 53500,'Security event retention must be between 7 and 3650 days.',1;
    DELETE TOP(1000) FROM audit.security_events
    WHERE occurred_at<DATEADD(day,-@retention_days,SYSUTCDATETIME());
END;
GO
GRANT EXECUTE ON OBJECT::audit.purge_security_events TO uiwms_runtime;
