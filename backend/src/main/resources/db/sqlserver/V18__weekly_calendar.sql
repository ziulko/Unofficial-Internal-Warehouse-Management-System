-- All event instants are UTC; presentation and local input use Europe/Warsaw.
ALTER TABLE workspace.calendar_events ADD location NVARCHAR(500) NULL,
 status VARCHAR(20) NOT NULL CONSTRAINT df_calendar_status DEFAULT 'ACTIVE',
 created_at DATETIME2(3) NOT NULL CONSTRAINT df_calendar_created DEFAULT SYSUTCDATETIME(),
 CONSTRAINT ck_calendar_status CHECK(status IN('ACTIVE','CANCELLED'));
CREATE TABLE workspace.calendar_participants(
 event_id BIGINT NOT NULL REFERENCES workspace.calendar_events(id),
 employee_id BIGINT NOT NULL REFERENCES hr.employees(id),
 participation_status VARCHAR(20) NOT NULL CHECK(participation_status IN('CONFIRMED','INVITED')),
 PRIMARY KEY(event_id,employee_id)
);
CREATE INDEX ix_calendar_participant ON workspace.calendar_participants(employee_id,participation_status,event_id);
CREATE INDEX ix_calendar_time ON workspace.calendar_events(status,starts_at,ends_at) INCLUDE(created_by,title);
INSERT iam.permissions(code,description) VALUES('calendar.events.create',N'Tworzenie wydarzeń w zakresie funkcji organizacyjnej');
INSERT iam.permission_catalog(permission_code,module_code,label,is_delegable,is_implemented,monitor_position_coverage)
VALUES('calendar.events.create','calendar',N'Tworzenie wydarzeń przez liderów i przełożonych',0,1,0);
INSERT iam.role_permissions(role_id,permission_code) SELECT id,'calendar.events.create' FROM iam.roles WHERE code IN('ADMIN','BOARD_MEMBER','DEPARTMENT_HEAD');
GRANT SELECT,INSERT,UPDATE ON OBJECT::workspace.calendar_events TO uiwms_runtime;
GRANT SELECT,INSERT ON OBJECT::workspace.calendar_participants TO uiwms_runtime;
