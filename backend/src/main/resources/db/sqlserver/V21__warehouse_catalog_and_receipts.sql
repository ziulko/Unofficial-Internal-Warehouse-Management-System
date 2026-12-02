ALTER TABLE inventory.products ADD family_name NVARCHAR(160) NOT NULL CONSTRAINT df_product_family DEFAULT N'',brand NVARCHAR(120) NULL;
ALTER TABLE inventory.categories ADD purchasing_category_id BIGINT NULL REFERENCES purchasing.categories(id);
ALTER TABLE purchasing.orders ADD destination_warehouse_id BIGINT NULL REFERENCES inventory.warehouses(id);
ALTER TABLE purchasing.order_lines ADD base_quantity_per_unit DECIMAL(19,6) NULL CHECK(base_quantity_per_unit>0),received_quantity DECIMAL(19,6) NOT NULL CONSTRAINT df_order_received DEFAULT 0,product_snapshot NVARCHAR(MAX) NULL CHECK(product_snapshot IS NULL OR ISJSON(product_snapshot)=1);
GO
ALTER TABLE purchasing.order_lines ADD CONSTRAINT ck_order_received_quantity CHECK(received_quantity>=0 AND received_quantity<=quantity);
CREATE TABLE inventory.receipts(id BIGINT IDENTITY PRIMARY KEY,request_id UNIQUEIDENTIFIER NOT NULL UNIQUE,request_hash CHAR(64) NOT NULL,product_id BIGINT NOT NULL REFERENCES inventory.products(id),location_id BIGINT NOT NULL REFERENCES inventory.locations(id),order_line_id BIGINT NULL REFERENCES purchasing.order_lines(id),quantity DECIMAL(19,6) NOT NULL CHECK(quantity>0),base_quantity DECIMAL(19,6) NOT NULL CHECK(base_quantity>0),reference NVARCHAR(120) NOT NULL,performed_by BIGINT NOT NULL REFERENCES iam.users(id),created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME());
ALTER TABLE inventory.stock_movements ADD receipt_id BIGINT NULL REFERENCES inventory.receipts(id);
ALTER TABLE inventory.assets ADD location_id BIGINT NULL REFERENCES inventory.locations(id),receipt_id BIGINT NULL REFERENCES inventory.receipts(id),kit_snapshot NVARCHAR(MAX) NULL CHECK(kit_snapshot IS NULL OR ISJSON(kit_snapshot)=1),accessory_notes NVARCHAR(1000) NULL;
CREATE TABLE inventory.tool_movements(id BIGINT IDENTITY PRIMARY KEY,request_id UNIQUEIDENTIFIER NOT NULL UNIQUE,asset_id BIGINT NOT NULL REFERENCES inventory.assets(id),movement_type VARCHAR(10) NOT NULL CHECK(movement_type IN('RECEIPT','ISSUE','RETURN')),employee_id BIGINT NULL REFERENCES hr.employees(id),performed_by BIGINT NOT NULL REFERENCES iam.users(id),reference NVARCHAR(120) NOT NULL,created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME());
GRANT SELECT,INSERT,UPDATE ON OBJECT::inventory.products TO uiwms_runtime;
GRANT SELECT,INSERT,UPDATE ON OBJECT::inventory.categories TO uiwms_runtime;
GRANT SELECT,INSERT ON OBJECT::inventory.units TO uiwms_runtime;
GRANT SELECT,INSERT,UPDATE ON OBJECT::inventory.warehouses TO uiwms_runtime;
GRANT SELECT,INSERT,UPDATE ON OBJECT::inventory.locations TO uiwms_runtime;
GRANT SELECT,INSERT,DELETE ON OBJECT::inventory.product_attributes TO uiwms_runtime;
GRANT SELECT,INSERT,DELETE ON OBJECT::inventory.product_units TO uiwms_runtime;
GRANT SELECT,INSERT ON OBJECT::inventory.attribute_definitions TO uiwms_runtime;
GRANT SELECT,INSERT ON OBJECT::inventory.category_attributes TO uiwms_runtime;
GRANT UPDATE ON OBJECT::purchasing.order_lines TO uiwms_runtime;
GRANT SELECT,INSERT,UPDATE ON OBJECT::inventory.assets TO uiwms_runtime;
GRANT SELECT,INSERT,UPDATE ON OBJECT::inventory.asset_assignments TO uiwms_runtime;
GRANT SELECT,INSERT ON OBJECT::inventory.receipts TO uiwms_runtime;
GRANT SELECT,INSERT ON OBJECT::inventory.tool_movements TO uiwms_runtime;
GRANT EXECUTE ON OBJECT::inventory.post_stock_movement TO uiwms_runtime;
GO
INSERT inventory.categories(code,name) SELECT v.code,v.name FROM(VALUES('GK',N'Płyty gipsowo-kartonowe'),('SCREWS',N'Wkręty'),('NAILS',N'Gwoździe'),('OTHER_MATERIALS',N'Pozostałe materiały'),('OFFICE',N'Artykuły biurowe'))v(code,name) WHERE NOT EXISTS(SELECT 1 FROM inventory.categories c WHERE c.code=v.code);
UPDATE c SET purchasing_category_id=p.id FROM inventory.categories c JOIN purchasing.categories p ON p.code=CASE WHEN c.code='OFFICE' THEN 'OFFICE' WHEN c.code IN('TOOLS','GK','SCREWS','NAILS','CEMENT','PAINT') THEN 'BUILDING' ELSE 'OTHER' END WHERE c.purchasing_category_id IS NULL;
INSERT inventory.units(code,name,decimal_places) SELECT v.code,v.name,v.dp FROM(VALUES('MM',N'Milimetr',3),('BOX',N'Pudełko',0),('PACK',N'Opakowanie',0),('M2',N'Metr kwadratowy',3))v(code,name,dp) WHERE NOT EXISTS(SELECT 1 FROM inventory.units u WHERE u.code=v.code);
INSERT inventory.attribute_definitions(code,name,value_type) SELECT v.code,v.name,v.type FROM(VALUES
 ('PURPOSE',N'Przeznaczenie / materiał','TEXT'),('COATING',N'Powłoka / wykończenie','TEXT'),('DIAMETER_MM',N'Średnica (mm)','NUMBER'),('LENGTH_MM',N'Długość (mm)','NUMBER'),('THICKNESS_MM',N'Grubość (mm)','NUMBER'),('WIDTH_MM',N'Szerokość (mm)','NUMBER'),('MODEL',N'Model','TEXT'),('BATTERY_INCLUDED',N'Bateria w zestawie','BOOLEAN'),('BATTERY_COUNT',N'Liczba baterii','NUMBER'),('CHARGER_INCLUDED',N'Ładowarka w zestawie','BOOLEAN'),('OWN_PACKAGING',N'Własne opakowanie','BOOLEAN'),('PACKAGING_TYPE',N'Rodzaj opakowania / walizki','TEXT'),('ACCESSORIES',N'Pozostałe akcesoria / zawartość zestawu','TEXT'))v(code,name,type) WHERE NOT EXISTS(SELECT 1 FROM inventory.attribute_definitions a WHERE a.code=v.code);
INSERT inventory.category_attributes(category_id,attribute_id,is_required) SELECT c.id,a.id,CASE WHEN c.code='TOOLS' AND a.code='POWER_SOURCE' THEN 1 ELSE 0 END FROM inventory.categories c CROSS JOIN inventory.attribute_definitions a WHERE
 ((c.code='TOOLS' AND a.code IN('POWER_SOURCE','MODEL','BATTERY_SYSTEM','VOLTAGE','BATTERY_CAPACITY','BATTERY_INCLUDED','BATTERY_COUNT','CHARGER_INCLUDED','OWN_PACKAGING','PACKAGING_TYPE','ACCESSORIES')) OR
 (c.code='GK' AND a.code IN('COLOR','THICKNESS_MM','WIDTH_MM','LENGTH_MM')) OR(c.code IN('SCREWS','NAILS') AND a.code IN('PURPOSE','COLOR','COATING','DIAMETER_MM','LENGTH_MM')) OR(c.code='CEMENT' AND a.code='CEMENT_CLASS'))
 AND NOT EXISTS(SELECT 1 FROM inventory.category_attributes ca WHERE ca.category_id=c.id AND ca.attribute_id=a.id);
UPDATE ca SET is_required=1 FROM inventory.category_attributes ca JOIN inventory.categories c ON c.id=ca.category_id JOIN inventory.attribute_definitions a ON a.id=ca.attribute_id WHERE c.code='TOOLS' AND a.code='POWER_SOURCE';
INSERT inventory.warehouses(department_id,code,name) SELECT id,'MAIN',N'Magazyn główny' FROM org.departments WHERE code='WAREHOUSE' AND NOT EXISTS(SELECT 1 FROM inventory.warehouses WHERE code='MAIN');
INSERT inventory.locations(warehouse_id,code,name) SELECT id,'GENERAL',N'Strefa ogólna' FROM inventory.warehouses w WHERE w.code='MAIN' AND NOT EXISTS(SELECT 1 FROM inventory.locations l WHERE l.warehouse_id=w.id AND l.code='GENERAL');
GO
CREATE OR ALTER PROCEDURE inventory.post_stock_movement
 @request_id UNIQUEIDENTIFIER,@product_id BIGINT,@location_id BIGINT,@quantity_delta DECIMAL(19,6),@movement_type VARCHAR(20),@reference NVARCHAR(120),@performed_by BIGINT,@receipt_id BIGINT=NULL
AS BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;
 BEGIN TRY
 BEGIN TRANSACTION;
 DECLARE @department BIGINT;
 SELECT @department=w.department_id FROM inventory.locations l JOIN inventory.warehouses w ON w.id=l.warehouse_id WHERE l.id=@location_id AND l.is_active=1 AND w.is_active=1;
 IF @department IS NULL OR(@movement_type='RECEIPT' AND iam.has_permission(@performed_by,'warehouse.stock.receive',@department)=0) OR(@movement_type='ISSUE' AND iam.has_permission(@performed_by,'warehouse.stock.issue',@department)=0) OR(@movement_type='ADJUSTMENT' AND iam.has_permission(@performed_by,'warehouse.stock.post',@department)=0) THROW 51001,'Stock posting not permitted.',1;
 IF EXISTS(SELECT 1 FROM inventory.stock_movements WITH(UPDLOCK,HOLDLOCK) WHERE request_id=@request_id) BEGIN
 IF NOT EXISTS(SELECT 1 FROM inventory.stock_movements WHERE request_id=@request_id AND product_id=@product_id AND location_id=@location_id AND quantity_delta=@quantity_delta AND movement_type=@movement_type AND performed_by=@performed_by AND reference=@reference AND(receipt_id=@receipt_id OR(receipt_id IS NULL AND @receipt_id IS NULL))) THROW 51004,'Request ID already used.',1;
 COMMIT;RETURN;END;
 IF NOT EXISTS(SELECT 1 FROM inventory.products WHERE id=@product_id AND tracking_mode='BULK' AND(is_active=1 OR @movement_type='ISSUE' OR @receipt_id IS NOT NULL)) THROW 51002,'Bulk product required.',1;
 IF @receipt_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM inventory.receipts WHERE id=@receipt_id AND request_id=@request_id AND product_id=@product_id AND location_id=@location_id AND base_quantity=@quantity_delta AND performed_by=@performed_by) THROW 51004,'Receipt does not match stock movement.',1;
 IF NOT EXISTS(SELECT 1 FROM inventory.stock_balances WITH(UPDLOCK,HOLDLOCK) WHERE product_id=@product_id AND location_id=@location_id) INSERT inventory.stock_balances(product_id,location_id) VALUES(@product_id,@location_id);
 UPDATE inventory.stock_balances SET quantity=quantity+@quantity_delta WHERE product_id=@product_id AND location_id=@location_id AND quantity+@quantity_delta>=0;
 IF @@ROWCOUNT<>1 THROW 51003,'Insufficient stock.',1;
 INSERT inventory.stock_movements(request_id,product_id,location_id,quantity_delta,movement_type,reference,performed_by,receipt_id) VALUES(@request_id,@product_id,@location_id,@quantity_delta,@movement_type,@reference,@performed_by,@receipt_id);
 COMMIT;
 END TRY BEGIN CATCH IF XACT_STATE()<>0 ROLLBACK;THROW;END CATCH;
END;
GO
