ALTER TABLE org.positions ADD accepts_new_assignments BIT NOT NULL CONSTRAINT df_positions_accepts DEFAULT 1;
GO
UPDATE org.positions SET accepts_new_assignments=0 WHERE is_active=0;
ALTER TABLE org.positions ADD CONSTRAINT ck_inactive_position_assignments CHECK(is_active=1 OR accepts_new_assignments=0);
ALTER TABLE iam.permission_catalog ADD monitor_position_coverage BIT NOT NULL CONSTRAINT df_permission_monitor DEFAULT 1;
GO
-- Existing secondary capabilities are not mandatory workflows. Future capabilities opt in by default.
UPDATE iam.permission_catalog SET monitor_position_coverage=0 WHERE permission_code<>'orders.create';
GO
CREATE OR ALTER FUNCTION hr.employee_position_flags(@employee BIGINT,@day DATE) RETURNS INT AS BEGIN
 DECLARE @flags INT=0;
 IF NOT EXISTS(SELECT 1 FROM hr.employment_periods WHERE employee_id=@employee AND valid_from<=@day AND(valid_to IS NULL OR valid_to>=@day)) RETURN 0;
 IF NOT EXISTS(SELECT 1 FROM hr.employee_departments WHERE employee_id=@employee AND valid_from<=@day AND(valid_to IS NULL OR valid_to>=@day))
  OR EXISTS(SELECT 1 FROM hr.employee_departments WHERE employee_id=@employee AND valid_from<=@day AND(valid_to IS NULL OR valid_to>=@day) AND position_id IS NULL) SET @flags=@flags|1;
 IF EXISTS(SELECT 1 FROM hr.employee_departments ed JOIN org.positions p ON p.id=ed.position_id AND p.department_id=ed.department_id WHERE ed.employee_id=@employee AND ed.valid_from<=@day AND(ed.valid_to IS NULL OR ed.valid_to>=@day) AND p.is_active=0) SET @flags=@flags|2;
 IF EXISTS(SELECT 1 FROM hr.employee_departments ed JOIN org.positions p ON p.id=ed.position_id AND p.department_id=ed.department_id WHERE ed.employee_id=@employee AND ed.valid_from<=@day AND(ed.valid_to IS NULL OR ed.valid_to>=@day) AND p.is_active=1 AND p.accepts_new_assignments=0) SET @flags=@flags|4;
 IF EXISTS(SELECT 1 FROM hr.employee_departments ed JOIN org.departments d ON d.id=ed.department_id WHERE ed.employee_id=@employee AND ed.valid_from<=@day AND(ed.valid_to IS NULL OR ed.valid_to>=@day) AND d.is_active=0) SET @flags=@flags|8;
 RETURN @flags;
END;
GO
GRANT EXECUTE ON OBJECT::hr.employee_position_flags TO uiwms_runtime;
GO

CREATE OR ALTER TRIGGER hr.tr_assignment_available_position ON hr.employee_departments AFTER INSERT,UPDATE AS BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted i LEFT JOIN deleted previous ON previous.id=i.id
 JOIN org.positions p WITH(HOLDLOCK) ON p.id=i.position_id AND p.department_id=i.department_id
 WHERE i.position_id IS NOT NULL AND(previous.id IS NULL OR ISNULL(previous.position_id,-1)<>i.position_id OR previous.department_id<>i.department_id)
 AND(p.is_active=0 OR p.accepts_new_assignments=0))
 THROW 51020,'This position is not available for new assignments.',1;
END;
GO
