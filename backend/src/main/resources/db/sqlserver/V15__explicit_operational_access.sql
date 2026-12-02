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
 AND NOT EXISTS(SELECT 1 FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id WHERE ur.user_id=@user_id AND r.code='ADMIN' AND ur.department_id IS NULL)
 BEGIN
  IF @department_id IS NULL RETURN 0;
  IF NOT EXISTS(SELECT 1 FROM org.department_permission_pool WHERE department_id=@department_id AND permission_code=@permission AND is_enabled=1) RETURN 0;
  IF NOT EXISTS(SELECT 1 FROM iam.users u JOIN hr.employee_departments ed ON ed.employee_id=u.employee_id WHERE u.id=@user_id AND ed.department_id=@department_id
   AND ed.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ed.valid_to IS NULL OR ed.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))
   AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=u.employee_id AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')))) RETURN 0;
  IF NOT EXISTS(SELECT 1 FROM iam.user_permission_overrides WHERE user_id=@user_id AND permission_code=@permission AND effect='ALLOW' AND(department_id IS NULL OR department_id=@department_id))
   AND NOT EXISTS(SELECT 1 FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id JOIN org.department_permission_pool pool ON pool.department_id=ur.department_id WHERE ur.user_id=@user_id AND ur.department_id=@department_id AND r.code='DEPARTMENT_HEAD' AND pool.permission_code=@permission AND pool.is_enabled=1 AND pool.delegate_to_heads=1)
   AND NOT EXISTS(SELECT 1 FROM iam.users u JOIN hr.employee_departments ed ON ed.employee_id=u.employee_id JOIN org.positions p ON p.id=ed.position_id AND p.department_id=ed.department_id JOIN org.position_permissions pp ON pp.position_id=p.id AND pp.department_id=p.department_id
    WHERE u.id=@user_id AND ed.department_id=@department_id AND p.is_active=1 AND pp.permission_code=@permission AND pp.effect='ALLOW'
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
   WHERE u.id=@user_id AND ed.department_id=@department_id AND pp.permission_code=@permission AND pp.effect='ALLOW'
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
