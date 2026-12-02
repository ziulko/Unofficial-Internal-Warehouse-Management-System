INSERT iam.permissions(code,description) VALUES
('warehouse.stock.issue',N'Wydawanie towaru w zakresie działu'),
('warehouse.stock.receive',N'Przyjmowanie towaru w zakresie działu');
INSERT iam.role_permissions(role_id,permission_code)
SELECT r.id,p.code FROM iam.roles r CROSS JOIN iam.permissions p
WHERE r.code IN ('ADMIN','WAREHOUSE_WORKER','DEPARTMENT_HEAD') AND p.code IN ('warehouse.stock.issue','warehouse.stock.receive');
CREATE TABLE org.delegable_permissions (
 code VARCHAR(100) PRIMARY KEY REFERENCES iam.permissions(code),
 label NVARCHAR(200) NOT NULL,
 CHECK(code IN ('warehouse.read','warehouse.stock.issue','warehouse.stock.receive','orders.read','orders.create','chat.read','chat.send','calendar.manage'))
);
INSERT org.delegable_permissions(code,label) VALUES
('warehouse.read',N'Podgląd magazynu'),('warehouse.stock.issue',N'Wydawanie towaru'),('warehouse.stock.receive',N'Przyjmowanie towaru'),
('orders.read',N'Podgląd zamówień działu'),('orders.create',N'Składanie zamówień'),('chat.read',N'Odczyt czatów działu'),('chat.send',N'Wysyłanie wiadomości'),('calendar.manage',N'Zarządzanie kalendarzem działu');
CREATE TABLE org.department_permission_pool (
 department_id BIGINT NOT NULL REFERENCES org.departments(id),
 permission_code VARCHAR(100) NOT NULL REFERENCES org.delegable_permissions(code),
 PRIMARY KEY(department_id,permission_code)
);
INSERT org.department_permission_pool(department_id,permission_code)
SELECT d.id,p.code FROM org.departments d CROSS JOIN org.delegable_permissions p
WHERE p.code NOT LIKE 'warehouse.%' OR d.code='WAREHOUSE';
ALTER TABLE org.positions ADD duties NVARCHAR(2000) NULL;
CREATE TABLE org.position_permissions (
 position_id BIGINT NOT NULL,
 department_id BIGINT NOT NULL,
 permission_code VARCHAR(100) NOT NULL,
 effect VARCHAR(5) NOT NULL CHECK(effect IN ('ALLOW','DENY')),
 PRIMARY KEY(position_id,permission_code),
 FOREIGN KEY(department_id,position_id) REFERENCES org.positions(department_id,id),
 FOREIGN KEY(department_id,permission_code) REFERENCES org.department_permission_pool(department_id,permission_code)
);
CREATE INDEX ix_assignment_position ON hr.employee_departments(position_id,department_id,employee_id,valid_from,valid_to);
GRANT SELECT ON OBJECT::org.delegable_permissions TO uiwms_runtime;
GRANT SELECT ON OBJECT::org.department_permission_pool TO uiwms_runtime;
GRANT SELECT,INSERT,DELETE ON OBJECT::org.position_permissions TO uiwms_runtime;
GO
CREATE OR ALTER FUNCTION iam.has_permission(@user_id BIGINT,@permission VARCHAR(100),@department_id BIGINT)
RETURNS BIT
AS
BEGIN
 IF NOT EXISTS(SELECT 1 FROM iam.users WHERE id=@user_id AND is_enabled=1) RETURN 0;
 IF NOT EXISTS(SELECT 1 FROM iam.permissions WHERE code=@permission) RETURN 0;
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
   AND(r.code<>'DEPARTMENT_HEAD' OR @permission NOT IN('warehouse.stock.issue','warehouse.stock.receive')
     OR EXISTS(SELECT 1 FROM org.department_permission_pool pool WHERE pool.department_id=@department_id AND pool.permission_code=@permission))))) RETURN 1;
 IF @department_id IS NOT NULL AND EXISTS(
   SELECT 1 FROM iam.users u JOIN hr.employee_departments ed ON ed.employee_id=u.employee_id
   JOIN org.positions p ON p.id=ed.position_id AND p.department_id=ed.department_id AND p.is_active=1
   JOIN org.position_permissions pp ON pp.position_id=p.id AND pp.department_id=p.department_id
   JOIN org.department_permission_pool pool ON pool.department_id=pp.department_id AND pool.permission_code=pp.permission_code
   WHERE u.id=@user_id AND ed.department_id=@department_id AND pp.permission_code=@permission AND pp.effect='ALLOW'
   AND ed.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')
   AND(ed.valid_to IS NULL OR ed.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))
   AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=u.employee_id
     AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')
     AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')))) RETURN 1;
 RETURN 0;
END;
GO
-- Operation-specific permissions prevent an ISSUE restriction being bypassed
-- with the former generic posting permission. Adjustments remain non-delegable.
CREATE OR ALTER PROCEDURE inventory.post_stock_movement
 @request_id UNIQUEIDENTIFIER,@product_id BIGINT,@location_id BIGINT,
 @quantity_delta DECIMAL(19,6),@movement_type VARCHAR(20),@reference NVARCHAR(120),@performed_by BIGINT
AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;
 BEGIN TRY
  BEGIN TRANSACTION;
  DECLARE @department_id BIGINT,@required VARCHAR(100);
  SELECT @department_id=w.department_id FROM inventory.locations l JOIN inventory.warehouses w ON w.id=l.warehouse_id
   WHERE l.id=@location_id AND l.is_active=1 AND w.is_active=1;
  SET @required=CASE @movement_type WHEN 'ISSUE' THEN 'warehouse.stock.issue' WHEN 'RECEIPT' THEN 'warehouse.stock.receive' ELSE 'warehouse.stock.post' END;
  IF @department_id IS NULL OR iam.has_permission(@performed_by,@required,@department_id)=0 THROW 51001,'Stock posting not permitted for this operation and location.',1;
  IF NOT EXISTS(SELECT 1 FROM inventory.products WHERE id=@product_id AND is_active=1 AND tracking_mode='BULK') THROW 51002,'Only active bulk products can use this procedure.',1;
  IF NOT EXISTS(SELECT 1 FROM inventory.stock_balances WITH(UPDLOCK,HOLDLOCK) WHERE product_id=@product_id AND location_id=@location_id)
   INSERT inventory.stock_balances(product_id,location_id) VALUES(@product_id,@location_id);
  UPDATE inventory.stock_balances SET quantity=quantity+@quantity_delta WHERE product_id=@product_id AND location_id=@location_id AND quantity+@quantity_delta>=0;
  IF @@ROWCOUNT<>1 THROW 51003,'Insufficient stock.',1;
  INSERT inventory.stock_movements(request_id,product_id,location_id,quantity_delta,movement_type,reference,performed_by)
   VALUES(@request_id,@product_id,@location_id,@quantity_delta,@movement_type,@reference,@performed_by);
  COMMIT;
 END TRY BEGIN CATCH IF XACT_STATE()<>0 ROLLBACK;THROW;END CATCH;
END;
GO
