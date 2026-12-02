CREATE TABLE iam.modules (
 code VARCHAR(80) PRIMARY KEY,name NVARCHAR(160) NOT NULL,is_implemented BIT NOT NULL DEFAULT 0,is_active BIT NOT NULL DEFAULT 1
);
INSERT iam.modules(code,name,is_implemented) VALUES
('warehouse',N'Magazyn',1),('orders',N'Zamówienia',1),('chat',N'Komunikacja',1),('calendar',N'Kalendarz',1),('administration',N'Administracja i HR',1),('invoices',N'Faktury',1);
CREATE TABLE iam.permission_catalog (
 permission_code VARCHAR(100) PRIMARY KEY REFERENCES iam.permissions(code),module_code VARCHAR(80) NOT NULL REFERENCES iam.modules(code),
 label NVARCHAR(200) NOT NULL,is_delegable BIT NOT NULL DEFAULT 0,is_implemented BIT NOT NULL DEFAULT 0
);
INSERT iam.permission_catalog(permission_code,module_code,label,is_delegable,is_implemented)
SELECT p.code,CASE WHEN p.code LIKE 'warehouse.%' THEN 'warehouse' WHEN p.code LIKE 'orders.%' THEN 'orders' WHEN p.code LIKE 'chat.%' THEN 'chat' WHEN p.code LIKE 'calendar.%' THEN 'calendar' WHEN p.code LIKE 'invoices.%' THEN 'invoices' ELSE 'administration' END,
 COALESCE(d.label,p.description),CASE WHEN d.code IS NULL THEN 0 ELSE 1 END,1
FROM iam.permissions p LEFT JOIN org.delegable_permissions d ON d.code=p.code;
-- Replace the closed code CHECK with an extensible, module-owned catalog.
DECLARE @constraint sysname;SELECT @constraint=name FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID('org.delegable_permissions');
IF @constraint IS NOT NULL EXEC('ALTER TABLE org.delegable_permissions DROP CONSTRAINT '+@constraint);
ALTER TABLE org.delegable_permissions ADD CONSTRAINT fk_delegable_catalog FOREIGN KEY(code) REFERENCES iam.permission_catalog(permission_code);
DELETE org.position_permissions WHERE permission_code IN('chat.read','chat.send');
DELETE org.department_permission_pool WHERE permission_code IN('chat.read','chat.send');
DELETE org.delegable_permissions WHERE code IN('chat.read','chat.send');
UPDATE iam.permission_catalog SET is_delegable=0 WHERE permission_code IN('chat.read','chat.send');
ALTER TABLE org.department_permission_pool ADD is_enabled BIT NOT NULL DEFAULT 1,delegate_to_heads BIT NOT NULL DEFAULT 1;
CREATE TABLE org.department_policy_state(department_id BIGINT PRIMARY KEY REFERENCES org.departments(id),revision BIGINT NOT NULL DEFAULT 0);
INSERT org.department_policy_state(department_id) SELECT id FROM org.departments;
CREATE TABLE purchasing.categories(id BIGINT IDENTITY PRIMARY KEY,code VARCHAR(60) NOT NULL UNIQUE,name NVARCHAR(160) NOT NULL,is_active BIT NOT NULL DEFAULT 1);
INSERT purchasing.categories(code,name) VALUES('BUILDING',N'Materiały budowlane'),('OFFICE',N'Artykuły biurowe'),('OTHER',N'Pozostałe zakupy');
CREATE TABLE purchasing.order_rules (
 id BIGINT IDENTITY PRIMARY KEY,department_id BIGINT NOT NULL REFERENCES org.departments(id),category_id BIGINT NOT NULL REFERENCES purchasing.categories(id),
 max_amount DECIMAL(19,4) NULL CHECK(max_amount>0),is_active BIT NOT NULL DEFAULT 1,version ROWVERSION,
 UNIQUE(department_id,category_id)
);
CREATE TABLE purchasing.rule_approvers(rule_id BIGINT NOT NULL REFERENCES purchasing.order_rules(id),user_id BIGINT NOT NULL REFERENCES iam.users(id),PRIMARY KEY(rule_id,user_id));
ALTER TABLE purchasing.orders ADD rule_id BIGINT NULL REFERENCES purchasing.order_rules(id),total_amount DECIMAL(19,4) NULL CHECK(total_amount>0);
CREATE INDEX ix_order_rules ON purchasing.orders(rule_id,status);
GRANT SELECT,INSERT ON OBJECT::iam.modules TO uiwms_runtime;
GRANT SELECT,INSERT ON OBJECT::iam.permission_catalog TO uiwms_runtime;
GRANT INSERT ON OBJECT::iam.permissions TO uiwms_runtime;
GRANT INSERT ON OBJECT::org.delegable_permissions TO uiwms_runtime;
GRANT INSERT,UPDATE ON OBJECT::org.department_permission_pool TO uiwms_runtime;
GRANT INSERT,UPDATE ON OBJECT::org.department_policy_state TO uiwms_runtime;
GRANT SELECT,INSERT,UPDATE ON OBJECT::purchasing.categories TO uiwms_runtime;
GRANT SELECT,INSERT,UPDATE ON OBJECT::purchasing.order_rules TO uiwms_runtime;
GRANT SELECT,INSERT,DELETE ON OBJECT::purchasing.rule_approvers TO uiwms_runtime;
GRANT SELECT,INSERT,UPDATE ON OBJECT::purchasing.orders TO uiwms_runtime;
GRANT SELECT,INSERT ON OBJECT::purchasing.order_lines TO uiwms_runtime;
GRANT SELECT,INSERT ON OBJECT::purchasing.order_decisions TO uiwms_runtime;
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
CREATE OR ALTER FUNCTION purchasing.is_current_accountant(@user BIGINT) RETURNS BIT AS BEGIN
 IF EXISTS(SELECT 1 FROM iam.users u JOIN hr.employee_departments ed ON ed.employee_id=u.employee_id JOIN org.departments d ON d.id=ed.department_id
 WHERE u.id=@user AND u.is_enabled=1 AND d.code='ACCOUNTING' AND d.is_active=1
 AND ed.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ed.valid_to IS NULL OR ed.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))
 AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=u.employee_id AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')))) RETURN 1;
 RETURN 0;END;
GO
GRANT EXECUTE ON OBJECT::purchasing.is_current_accountant TO uiwms_runtime;
GO
CREATE OR ALTER TRIGGER purchasing.tr_order_decision_authorization ON purchasing.order_decisions AFTER INSERT AS BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted i JOIN purchasing.orders o ON o.id=i.order_id
 LEFT JOIN purchasing.order_rules r ON r.id=o.rule_id
 WHERE o.status<>'SUBMITTED' OR o.requested_by=i.decided_by OR r.id IS NULL OR r.is_active=0 OR purchasing.is_current_accountant(i.decided_by)=0
 OR NOT EXISTS(SELECT 1 FROM purchasing.rule_approvers a WHERE a.rule_id=r.id AND a.user_id=i.decided_by)
 OR(r.max_amount IS NOT NULL AND o.total_amount>r.max_amount)
 OR EXISTS(SELECT 1 FROM iam.user_permission_overrides x WHERE x.user_id=i.decided_by AND x.permission_code='orders.approve' AND x.effect='DENY' AND(x.department_id IS NULL OR x.department_id=o.department_id)))
 THROW 51010,'Only a designated current accountant may decide an order; self approval is forbidden.',1;
END;
GO
