ALTER TABLE workspace.notifications ADD target_kind VARCHAR(30) NOT NULL CONSTRAINT df_notification_target DEFAULT 'PROFILE_TOOLS';
GO
-- Preserve existing operational access without inventing a historical approver.
ALTER TABLE hr.employee_departments ADD access_approved BIT NOT NULL CONSTRAINT df_assignment_access DEFAULT 0,
 access_approved_by BIGINT NULL REFERENCES iam.users(id),access_approved_at DATETIME2(3) NULL,
 access_source VARCHAR(12) NOT NULL CONSTRAINT df_assignment_access_source DEFAULT 'PENDING',access_version ROWVERSION;
GO
UPDATE hr.employee_departments SET access_approved=1,access_source='LEGACY';
GO
CREATE TABLE org.board_removal_requests(
 id BIGINT IDENTITY PRIMARY KEY,target_user_id BIGINT NOT NULL REFERENCES iam.users(id),appointment_id BIGINT NOT NULL,
 requested_by BIGINT NOT NULL REFERENCES iam.users(id),reason NVARCHAR(1000) NOT NULL,
 requested_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),status VARCHAR(12) NOT NULL DEFAULT 'PENDING',
 decided_by BIGINT NULL REFERENCES iam.users(id),decided_at DATETIME2(3) NULL,
 CHECK(status IN('PENDING','APPROVED','REJECTED','CANCELLED'))
);
CREATE UNIQUE INDEX ux_pending_board_removal ON org.board_removal_requests(target_user_id) WHERE status='PENDING';
GRANT SELECT,INSERT,UPDATE ON OBJECT::org.board_removal_requests TO uiwms_runtime;
GO
CREATE OR ALTER TRIGGER hr.tr_reset_assignment_access ON hr.employee_departments AFTER UPDATE AS BEGIN
 SET NOCOUNT ON;
 IF UPDATE(position_id) OR UPDATE(department_id) OR UPDATE(valid_from)
 UPDATE ed SET access_approved=0,access_approved_by=NULL,access_approved_at=NULL,access_source='PENDING'
 FROM hr.employee_departments ed JOIN inserted i ON i.id=ed.id JOIN deleted d ON d.id=i.id
 WHERE ISNULL(i.position_id,-1)<>ISNULL(d.position_id,-1) OR i.department_id<>d.department_id OR i.valid_from<>d.valid_from;
END;
GO
CREATE OR ALTER FUNCTION iam.is_full_administrator(@user BIGINT) RETURNS BIT AS BEGIN
 IF NOT EXISTS(SELECT 1 FROM iam.users WHERE id=@user AND is_enabled=1) RETURN 0;
 IF EXISTS(SELECT 1 FROM iam.company_owner WHERE user_id=@user) RETURN 1;
 IF NOT EXISTS(SELECT 1 FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id WHERE ur.user_id=@user AND ur.department_id IS NULL AND r.code='ADMIN') RETURN 0;
 IF EXISTS(SELECT 1 FROM iam.user_permission_overrides WHERE user_id=@user AND effect='DENY') RETURN 0;
 IF EXISTS(SELECT 1 FROM iam.users u JOIN hr.employee_departments ed ON ed.employee_id=u.employee_id JOIN org.position_permissions pp ON pp.position_id=ed.position_id AND pp.department_id=ed.department_id
  WHERE u.id=@user AND pp.effect='DENY' AND ed.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ed.valid_to IS NULL OR ed.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))
  AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=u.employee_id AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')))) RETURN 0;
 IF (SELECT COUNT(DISTINCT rp.permission_code) FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id JOIN iam.role_permissions rp ON rp.role_id=r.id WHERE ur.user_id=@user AND ur.department_id IS NULL AND r.code='ADMIN' AND rp.permission_code IN('credentials.reset','compensation.read','compensation.manage','access.manage'))<>4 RETURN 0;
 IF EXISTS(SELECT 1 FROM iam.permission_catalog pc JOIN iam.modules m ON m.code=pc.module_code WHERE pc.permission_code IN('credentials.reset','compensation.read','compensation.manage','access.manage') AND(pc.is_implemented=0 OR m.is_implemented=0 OR m.is_active=0)) RETURN 0;
 RETURN 1;
END;
GO
GRANT EXECUTE ON OBJECT::iam.is_full_administrator TO uiwms_runtime;
GO
CREATE OR ALTER FUNCTION org.is_board_member(@user BIGINT) RETURNS BIT AS BEGIN
 IF EXISTS(SELECT 1 FROM iam.users u JOIN iam.user_roles ur ON ur.user_id=u.id JOIN iam.roles r ON r.id=ur.role_id
 WHERE u.id=@user AND u.is_enabled=1 AND ur.department_id IS NULL AND r.code='BOARD_MEMBER'
 AND(EXISTS(SELECT 1 FROM iam.company_owner WHERE user_id=@user) OR EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=u.employee_id AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))))) RETURN 1;
 RETURN 0;
END;
GO
CREATE OR ALTER FUNCTION iam.has_permission(@user_id BIGINT,@permission VARCHAR(100),@department_id BIGINT)
RETURNS BIT
AS
BEGIN
 IF NOT EXISTS(SELECT 1 FROM iam.users WHERE id=@user_id AND is_enabled=1) RETURN 0;
 IF NOT EXISTS(SELECT 1 FROM iam.permissions WHERE code=@permission) RETURN 0;
 IF EXISTS(SELECT 1 FROM iam.permission_catalog pc JOIN iam.modules m ON m.code=pc.module_code WHERE pc.permission_code=@permission AND(pc.is_implemented=0 OR m.is_implemented=0 OR m.is_active=0)) RETURN 0;
 IF EXISTS(SELECT 1 FROM iam.company_owner WHERE user_id=@user_id) RETURN 1;
 IF EXISTS(SELECT 1 FROM iam.user_permission_overrides WHERE user_id=@user_id AND permission_code=@permission AND effect='DENY'
   AND(department_id IS NULL OR department_id=@department_id)) RETURN 0;
 -- Job DENY remains in force even if a referenced job has been deactivated.
 IF @department_id IS NOT NULL AND EXISTS(
   SELECT 1 FROM iam.users u JOIN hr.employee_departments ed ON ed.employee_id=u.employee_id
   JOIN org.position_permissions pp ON pp.position_id=ed.position_id AND pp.department_id=ed.department_id
   WHERE u.id=@user_id AND ed.department_id=@department_id AND pp.permission_code=@permission AND pp.effect='DENY'
   AND ed.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')
   AND(ed.valid_to IS NULL OR ed.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))
   AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=u.employee_id
     AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')
     AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')))) RETURN 0;
 -- Operational access is explicit: a generic employee role never grants it by itself.
 IF EXISTS(SELECT 1 FROM iam.permission_catalog WHERE permission_code=@permission AND is_delegable=1)
 AND NOT EXISTS(SELECT 1 FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id WHERE ur.user_id=@user_id AND r.code='ADMIN' AND ur.department_id IS NULL AND iam.is_full_administrator(@user_id)=1)
 BEGIN
  IF @department_id IS NULL RETURN 0;
  IF NOT EXISTS(SELECT 1 FROM org.department_permission_pool WHERE department_id=@department_id AND permission_code=@permission AND is_enabled=1) RETURN 0;
  IF NOT EXISTS(SELECT 1 FROM iam.users u JOIN hr.employee_departments ed ON ed.employee_id=u.employee_id WHERE u.id=@user_id AND ed.department_id=@department_id
   AND ed.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ed.valid_to IS NULL OR ed.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))
   AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=u.employee_id AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')))) RETURN 0;
  IF NOT EXISTS(SELECT 1 FROM iam.user_permission_overrides WHERE user_id=@user_id AND permission_code=@permission AND effect='ALLOW' AND(department_id IS NULL OR department_id=@department_id))
   AND NOT EXISTS(SELECT 1 FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id JOIN org.department_permission_pool pool ON pool.department_id=ur.department_id WHERE ur.user_id=@user_id AND ur.department_id=@department_id AND r.code='DEPARTMENT_HEAD' AND pool.permission_code=@permission AND pool.is_enabled=1 AND pool.delegate_to_heads=1)
   AND NOT EXISTS(SELECT 1 FROM iam.users u JOIN hr.employee_departments ed ON ed.employee_id=u.employee_id JOIN org.positions p ON p.id=ed.position_id AND p.department_id=ed.department_id JOIN org.position_permissions pp ON pp.position_id=p.id AND pp.department_id=p.department_id
    WHERE u.id=@user_id AND ed.department_id=@department_id AND ed.access_approved=1 AND p.is_active=1 AND pp.permission_code=@permission AND pp.effect='ALLOW'
    AND ed.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ed.valid_to IS NULL OR ed.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))) RETURN 0;
 END;
 IF EXISTS(SELECT 1 FROM iam.user_permission_overrides WHERE user_id=@user_id AND permission_code=@permission AND effect='ALLOW'
   AND(department_id IS NULL OR department_id=@department_id)) RETURN 1;
 IF EXISTS(SELECT 1 FROM iam.user_roles ur JOIN iam.role_permissions rp ON rp.role_id=ur.role_id JOIN iam.roles r ON r.id=ur.role_id
   WHERE ur.user_id=@user_id AND rp.permission_code=@permission AND(ur.department_id IS NULL OR(ur.department_id=@department_id
   AND EXISTS(SELECT 1 FROM iam.users u JOIN hr.employee_departments ed ON ed.employee_id=u.employee_id
     WHERE u.id=@user_id AND ed.department_id=@department_id
     AND ed.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')
     AND(ed.valid_to IS NULL OR ed.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))
     AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=u.employee_id
       AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')
       AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))))
   AND(r.code<>'DEPARTMENT_HEAD' OR NOT EXISTS(SELECT 1 FROM org.delegable_permissions WHERE code=@permission)
     OR EXISTS(SELECT 1 FROM org.department_permission_pool pool WHERE pool.department_id=@department_id AND pool.permission_code=@permission AND pool.is_enabled=1 AND pool.delegate_to_heads=1))))) RETURN 1;
 IF @department_id IS NOT NULL AND EXISTS(
   SELECT 1 FROM iam.users u JOIN hr.employee_departments ed ON ed.employee_id=u.employee_id
   JOIN org.positions p ON p.id=ed.position_id AND p.department_id=ed.department_id AND p.is_active=1
   JOIN org.position_permissions pp ON pp.position_id=p.id AND pp.department_id=p.department_id
   JOIN org.department_permission_pool pool ON pool.department_id=pp.department_id AND pool.permission_code=pp.permission_code AND pool.is_enabled=1
   WHERE u.id=@user_id AND ed.department_id=@department_id AND ed.access_approved=1 AND pp.permission_code=@permission AND pp.effect='ALLOW'
   AND ed.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')
   AND(ed.valid_to IS NULL OR ed.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))
   AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=u.employee_id
     AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')
     AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')))) RETURN 1;
 IF @department_id IS NOT NULL AND EXISTS(
 SELECT 1 FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id
 JOIN org.department_permission_pool pool ON pool.department_id=ur.department_id AND pool.permission_code=@permission AND pool.is_enabled=1 AND pool.delegate_to_heads=1
 JOIN iam.permission_catalog pc ON pc.permission_code=pool.permission_code AND pc.is_delegable=1 AND pc.is_implemented=1
 JOIN iam.users u ON u.id=ur.user_id JOIN hr.employee_departments ed ON ed.employee_id=u.employee_id AND ed.department_id=ur.department_id
 WHERE ur.user_id=@user_id AND ur.department_id=@department_id AND r.code='DEPARTMENT_HEAD'
 AND ed.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ed.valid_to IS NULL OR ed.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))
 AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=u.employee_id AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')))) RETURN 1;
 RETURN 0;
END;
GO

CREATE OR ALTER FUNCTION hr.employee_position_flags(@employee BIGINT,@day DATE) RETURNS INT AS BEGIN
 DECLARE @flags INT=0;
 IF NOT EXISTS(SELECT 1 FROM hr.employment_periods WHERE employee_id=@employee AND valid_from<=@day AND(valid_to IS NULL OR valid_to>=@day)) RETURN 0;
 IF NOT EXISTS(SELECT 1 FROM hr.employee_departments WHERE employee_id=@employee AND valid_from<=@day AND(valid_to IS NULL OR valid_to>=@day))
  OR EXISTS(SELECT 1 FROM hr.employee_departments WHERE employee_id=@employee AND valid_from<=@day AND(valid_to IS NULL OR valid_to>=@day) AND position_id IS NULL) SET @flags=@flags|1;
 IF EXISTS(SELECT 1 FROM hr.employee_departments ed JOIN org.positions p ON p.id=ed.position_id AND p.department_id=ed.department_id WHERE ed.employee_id=@employee AND ed.valid_from<=@day AND(ed.valid_to IS NULL OR ed.valid_to>=@day) AND p.is_active=0) SET @flags=@flags|2;
 IF EXISTS(SELECT 1 FROM hr.employee_departments ed JOIN org.positions p ON p.id=ed.position_id AND p.department_id=ed.department_id WHERE ed.employee_id=@employee AND ed.valid_from<=@day AND(ed.valid_to IS NULL OR ed.valid_to>=@day) AND p.is_active=1 AND p.accepts_new_assignments=0) SET @flags=@flags|4;
 IF EXISTS(SELECT 1 FROM hr.employee_departments ed JOIN org.departments d ON d.id=ed.department_id WHERE ed.employee_id=@employee AND ed.valid_from<=@day AND(ed.valid_to IS NULL OR ed.valid_to>=@day) AND d.is_active=0) SET @flags=@flags|8;
 IF EXISTS(SELECT 1 FROM hr.employee_departments WHERE employee_id=@employee AND position_id IS NOT NULL AND access_approved=0 AND valid_from<=@day AND(valid_to IS NULL OR valid_to>=@day)) SET @flags=@flags|16;
 RETURN @flags;
END;
GO
