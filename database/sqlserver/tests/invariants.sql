-- Integration checks for a DISPOSABLE database after all current migrations. Always roll back.
-- Run with sqlcmd -b (or SSMS). Never run against a live business database.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
SET XACT_ABORT OFF;
BEGIN TRANSACTION;
BEGIN TRY
    IF EXISTS (SELECT 1 FROM iam.company_owner) THROW 52000, 'Use an unconfigured disposable test database.', 1;
    INSERT iam.users(username, display_name) VALUES (N'__test_owner', N'Test owner');
    DECLARE @owner BIGINT = SCOPE_IDENTITY();
    INSERT iam.company_owner(singleton_id, user_id) VALUES (1, @owner);
    INSERT iam.users(username, display_name) VALUES (N'__test_admin', N'Test admin');
    DECLARE @admin BIGINT = SCOPE_IDENTITY();
    INSERT iam.users(username, display_name) VALUES (N'__test_head', N'Test head');
    DECLARE @head BIGINT = SCOPE_IDENTITY();
    DECLARE @warehouse BIGINT = (SELECT id FROM org.departments WHERE code = 'WAREHOUSE');
    DECLARE @accounting BIGINT = (SELECT id FROM org.departments WHERE code = 'ACCOUNTING');
    DECLARE @today DATE = CONVERT(date, SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time');
    INSERT hr.employees(employee_number,first_name,last_name,hired_on) VALUES('__TEST_HEAD',N'Test',N'Head',@today);
    DECLARE @employee BIGINT = SCOPE_IDENTITY();
    INSERT hr.employment_periods(employee_id,valid_from) VALUES(@employee,@today);
    INSERT hr.employee_departments(employee_id,department_id,valid_from,is_primary) VALUES(@employee,@warehouse,@today,1);
    UPDATE iam.users SET employee_id=@employee WHERE id=@head;
    INSERT iam.user_roles(user_id, role_id) SELECT @admin, id FROM iam.roles WHERE code = 'ADMIN';
    INSERT iam.user_roles(user_id, role_id, department_id) SELECT @head, id, @warehouse FROM iam.roles WHERE code = 'DEPARTMENT_HEAD';
    IF iam.has_permission(@admin, 'credentials.reset', NULL) <> 1 THROW 52001, 'Admin grant missing.', 1;
    INSERT iam.user_permission_overrides(user_id, permission_code, effect, reason, assigned_by)
    VALUES (@admin, 'credentials.reset', 'DENY', N'Test restriction', @owner);
    IF iam.has_permission(@admin, 'credentials.reset', NULL) <> 0 THROW 52002, 'DENY must win.', 1;
    IF iam.has_permission(@admin, 'hr.read', NULL) <> 1 THROW 52003, 'Unrelated access lost.', 1;
    IF iam.has_permission(@head, 'positions.manage', @warehouse) <> 1 THROW 52004, 'Department grant missing.', 1;
    IF iam.has_permission(@head, 'positions.manage', @accounting) <> 0 THROW 52005, 'Cross-department access.', 1;
    IF iam.has_permission(@head, 'positions.manage', NULL) <> 0 THROW 52006, 'Department role became global.', 1;
    IF iam.has_permission(@admin, 'warehouse.read', @warehouse) <> 0 THROW 52012, 'Restricted administrator retained implicit operational access.', 1;
    IF iam.has_permission(@owner, 'compensation.manage', NULL) <> 1 THROW 52007, 'Owner access missing.', 1;
    UPDATE iam.users SET is_enabled = 0 WHERE id = @admin;
    IF iam.has_permission(@admin, 'hr.read', NULL) <> 0 THROW 52008, 'Disabled user has access.', 1;
    UPDATE iam.users SET is_enabled = 1 WHERE id = @admin;
    DECLARE @failed BIT = 0;
    BEGIN TRY
        INSERT iam.company_owner(singleton_id, user_id) VALUES (1, @admin);
    END TRY
    BEGIN CATCH
        IF ERROR_NUMBER() NOT IN (2601, 2627) THROW;
        SET @failed = 1;
    END CATCH;
    IF @failed = 0 THROW 52009, 'Second owner accepted.', 1;

    INSERT inventory.products(sku, name, category_id, base_unit_id, tracking_mode)
    SELECT '__TEST_CEMENT', N'Test cement', c.id, u.id, 'BULK'
    FROM inventory.categories c CROSS JOIN inventory.units u WHERE c.code = 'CEMENT' AND u.code = 'KG';
    DECLARE @product BIGINT = SCOPE_IDENTITY();
    INSERT inventory.warehouses(department_id, code, name) VALUES (@warehouse, '__TEST_WH', N'Test warehouse');
    DECLARE @wh BIGINT = SCOPE_IDENTITY();
    INSERT inventory.locations(warehouse_id, code, name) VALUES (@wh, 'A', N'Test location');
    DECLARE @location BIGINT = SCOPE_IDENTITY();
    DECLARE @request UNIQUEIDENTIFIER = NEWID();
    EXEC inventory.post_stock_movement @request, @product, @location, 25, 'RECEIPT', N'Test', @owner;
    IF (SELECT quantity FROM inventory.stock_balances WHERE product_id = @product AND location_id = @location) <> 25
        THROW 52010, 'Stock receipt failed.', 1;
    -- Invalid attribute type must be rejected by the composite foreign key.
    SET @failed = 0;
    BEGIN TRY
        INSERT inventory.product_attributes(product_id, attribute_id, value_type, text_value)
        SELECT @product, id, 'TEXT', N'Invalid voltage' FROM inventory.attribute_definitions WHERE code = 'VOLTAGE';
    END TRY
    BEGIN CATCH
        IF ERROR_NUMBER() <> 547 THROW;
        SET @failed = 1;
    END CATCH;
    IF @failed = 0 THROW 52011, 'Wrong attribute type accepted.', 1;
    ROLLBACK;
    PRINT 'PASS: permissions, scope, owner uniqueness, receipt and attribute type. Fixtures rolled back.';
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK;
    THROW;
END CATCH;
GO
