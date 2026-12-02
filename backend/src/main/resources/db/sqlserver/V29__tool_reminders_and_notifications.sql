ALTER TABLE workspace.notifications ADD request_id UNIQUEIDENTIFIER NULL,assignment_id BIGINT NULL REFERENCES inventory.asset_assignments(id);
GO
CREATE UNIQUE INDEX ux_notification_request ON workspace.notifications(created_by,request_id) WHERE request_id IS NOT NULL;
GO
ALTER TABLE messaging.messages ADD tool_reminder_json NVARCHAR(MAX) NULL CHECK(tool_reminder_json IS NULL OR ISJSON(tool_reminder_json)=1);
GO
GRANT SELECT,INSERT ON OBJECT::workspace.notifications TO uiwms_runtime;
GO
GRANT SELECT,INSERT,UPDATE ON OBJECT::workspace.notification_recipients TO uiwms_runtime;
GO
GRANT UPDATE ON OBJECT::messaging.messages(tool_reminder_json) TO uiwms_runtime;
GO
