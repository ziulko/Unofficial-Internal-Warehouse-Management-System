
ALTER TABLE workspace.notifications ALTER COLUMN created_by BIGINT NULL;
ALTER TABLE workspace.notifications ADD target_department_id BIGINT NULL,target_assignment_id BIGINT NULL,source_event UNIQUEIDENTIFIER NULL;
GO
CREATE UNIQUE INDEX ux_notification_source ON workspace.notifications(source_event,target_kind) WHERE source_event IS NOT NULL;
ALTER TABLE hr.employee_departments ADD access_request_id UNIQUEIDENTIFIER NOT NULL CONSTRAINT df_access_request DEFAULT NEWID();
GO
CREATE OR ALTER TRIGGER hr.tr_reset_assignment_access ON hr.employee_departments AFTER UPDATE AS BEGIN
 SET NOCOUNT ON;
 IF UPDATE(position_id) OR UPDATE(department_id) OR UPDATE(valid_from)
 UPDATE ed SET access_approved=0,access_approved_by=NULL,access_approved_at=NULL,access_source='PENDING',access_request_id=NEWID()
 FROM hr.employee_departments ed JOIN inserted i ON i.id=ed.id JOIN deleted d ON d.id=i.id
 WHERE ISNULL(i.position_id,-1)<>ISNULL(d.position_id,-1) OR i.department_id<>d.department_id OR i.valid_from<>d.valid_from;
END;
GO
