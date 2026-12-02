ALTER TABLE inventory.products ADD is_returnable BIT NOT NULL CONSTRAINT df_products_returnable DEFAULT 0;
GO
UPDATE inventory.products SET is_returnable=1 WHERE tracking_mode='SERIAL';
ALTER TABLE inventory.asset_assignments ADD kit_complete BIT NULL;
CREATE TABLE inventory.material_returns(
 id BIGINT IDENTITY PRIMARY KEY,request_id UNIQUEIDENTIFIER NOT NULL UNIQUE,
 document_id BIGINT NOT NULL,product_id BIGINT NOT NULL,quantity DECIMAL(19,6) NOT NULL CHECK(quantity>0),
 reference NVARCHAR(120) NOT NULL,performed_by BIGINT NOT NULL REFERENCES iam.users(id),created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 FOREIGN KEY(document_id,product_id) REFERENCES inventory.issue_document_materials(document_id,product_id)
);
GRANT SELECT,INSERT ON OBJECT::inventory.material_returns TO uiwms_runtime;
DECLARE @drop NVARCHAR(MAX)=N'';
SELECT @drop=@drop+N'ALTER TABLE inventory.stock_movements DROP CONSTRAINT '+QUOTENAME(name)+N';' FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID('inventory.stock_movements') AND definition LIKE '%movement_type%';
EXEC sp_executesql @drop;
ALTER TABLE inventory.stock_movements ADD CONSTRAINT ck_stock_movement_kind CHECK(movement_type IN('RECEIPT','ISSUE','RETURN','ADJUSTMENT'));
ALTER TABLE inventory.stock_movements ADD CONSTRAINT ck_stock_movement_sign CHECK((movement_type IN('RECEIPT','RETURN') AND quantity_delta>0) OR(movement_type='ISSUE' AND quantity_delta<0) OR movement_type='ADJUSTMENT');
GO
CREATE OR ALTER PROCEDURE inventory.post_stock_movement
 @request_id UNIQUEIDENTIFIER,@product_id BIGINT,@location_id BIGINT,@quantity_delta DECIMAL(19,6),@movement_type VARCHAR(20),@reference NVARCHAR(120),@performed_by BIGINT,@receipt_id BIGINT=NULL
AS BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;
 BEGIN TRY
 BEGIN TRANSACTION;
 DECLARE @department BIGINT;
 SELECT @department=w.department_id FROM inventory.locations l JOIN inventory.warehouses w ON w.id=l.warehouse_id WHERE l.id=@location_id AND l.is_active=1 AND w.is_active=1;
 IF @department IS NULL OR(@movement_type IN('RECEIPT','RETURN') AND iam.has_permission(@performed_by,'warehouse.stock.receive',@department)=0) OR(@movement_type='ISSUE' AND iam.has_permission(@performed_by,'warehouse.stock.issue',@department)=0) OR(@movement_type='ADJUSTMENT' AND iam.has_permission(@performed_by,'warehouse.stock.post',@department)=0) THROW 51001,'Stock posting not permitted.',1;
 IF EXISTS(SELECT 1 FROM inventory.stock_movements WITH(UPDLOCK,HOLDLOCK) WHERE request_id=@request_id) BEGIN
 IF NOT EXISTS(SELECT 1 FROM inventory.stock_movements WHERE request_id=@request_id AND product_id=@product_id AND location_id=@location_id AND quantity_delta=@quantity_delta AND movement_type=@movement_type AND performed_by=@performed_by AND reference=@reference AND(receipt_id=@receipt_id OR(receipt_id IS NULL AND @receipt_id IS NULL))) THROW 51004,'Request ID already used.',1;
 COMMIT;RETURN;END;
 IF NOT EXISTS(SELECT 1 FROM inventory.products WHERE id=@product_id AND tracking_mode='BULK' AND(is_active=1 OR @movement_type IN('ISSUE','RETURN') OR @receipt_id IS NOT NULL)) THROW 51002,'Bulk product required.',1;
 IF @receipt_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM inventory.receipts WHERE id=@receipt_id AND request_id=@request_id AND product_id=@product_id AND location_id=@location_id AND base_quantity=@quantity_delta AND performed_by=@performed_by) THROW 51004,'Receipt does not match stock movement.',1;
 IF NOT EXISTS(SELECT 1 FROM inventory.stock_balances WITH(UPDLOCK,HOLDLOCK) WHERE product_id=@product_id AND location_id=@location_id) INSERT inventory.stock_balances(product_id,location_id) VALUES(@product_id,@location_id);
 UPDATE inventory.stock_balances SET quantity=quantity+@quantity_delta WHERE product_id=@product_id AND location_id=@location_id AND quantity+@quantity_delta>=0;
 IF @@ROWCOUNT<>1 THROW 51003,'Insufficient stock.',1;
 INSERT inventory.stock_movements(request_id,product_id,location_id,quantity_delta,movement_type,reference,performed_by,receipt_id) VALUES(@request_id,@product_id,@location_id,@quantity_delta,@movement_type,@reference,@performed_by,@receipt_id);
 COMMIT;
 END TRY BEGIN CATCH IF XACT_STATE()<>0 ROLLBACK;THROW;END CATCH;
END;
GO
