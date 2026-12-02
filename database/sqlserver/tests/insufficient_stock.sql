-- Run with sqlcmd -b against a DISPOSABLE migrated database. No fixtures survive.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
BEGIN TRY
    INSERT iam.users(username, display_name) VALUES (N'__stock_rollback_test', N'Stock rollback test');
    DECLARE @user BIGINT = SCOPE_IDENTITY();
    INSERT iam.user_roles(user_id, role_id) SELECT @user, id FROM iam.roles WHERE code = 'ADMIN';
    INSERT inventory.products(sku, name, category_id, base_unit_id, tracking_mode)
    SELECT '__STOCK_ROLLBACK_TEST', N'Test product', c.id, u.id, 'BULK'
    FROM inventory.categories c CROSS JOIN inventory.units u WHERE c.code = 'CEMENT' AND u.code = 'KG';
    DECLARE @product BIGINT = SCOPE_IDENTITY();
    INSERT inventory.warehouses(department_id, code, name)
    SELECT id, '__ROLLBACK_WH', N'Test warehouse' FROM org.departments WHERE code = 'WAREHOUSE';
    DECLARE @warehouse BIGINT = SCOPE_IDENTITY();
    INSERT inventory.locations(warehouse_id, code, name) VALUES (@warehouse, 'A', N'Test location');
    DECLARE @location BIGINT = SCOPE_IDENTITY();
    DECLARE @request UNIQUEIDENTIFIER = NEWID();
    -- This attempts to issue from a zero balance. Procedure rolls back the entire transaction.
    EXEC inventory.post_stock_movement @request, @product, @location, -1, 'ISSUE', N'Rollback test', @user;
    THROW 52100, 'Unexpected success: issuing from zero balance.', 1;
END TRY
BEGIN CATCH
    DECLARE @error INT = ERROR_NUMBER();
    IF XACT_STATE() <> 0 ROLLBACK;
    IF @error <> 51003 THROW;
    IF EXISTS (SELECT 1 FROM iam.users WHERE username = N'__stock_rollback_test')
        THROW 52101, 'Transaction fixtures were not rolled back.', 1;
    PRINT 'PASS: insufficient stock rejected; all writes rolled back.';
END CATCH;
GO
