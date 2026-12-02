CREATE TABLE inventory.issue_documents(
 id BIGINT IDENTITY PRIMARY KEY,request_id UNIQUEIDENTIFIER NOT NULL UNIQUE,request_hash CHAR(64) NOT NULL,
 location_id BIGINT NOT NULL REFERENCES inventory.locations(id),employee_id BIGINT NULL REFERENCES hr.employees(id),
 reference NVARCHAR(80) NOT NULL,performed_by BIGINT NOT NULL REFERENCES iam.users(id),created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE TABLE inventory.issue_document_materials(
 document_id BIGINT NOT NULL REFERENCES inventory.issue_documents(id),product_id BIGINT NOT NULL REFERENCES inventory.products(id),
 movement_id BIGINT NOT NULL UNIQUE REFERENCES inventory.stock_movements(id),
 quantity DECIMAL(19,6) NOT NULL CHECK(quantity>0),sku NVARCHAR(80) NOT NULL,name NVARCHAR(250) NOT NULL,unit NVARCHAR(80) NOT NULL,
 PRIMARY KEY(document_id,product_id)
);
CREATE TABLE inventory.issue_document_assets(
 document_id BIGINT NOT NULL REFERENCES inventory.issue_documents(id),asset_id BIGINT NOT NULL REFERENCES inventory.assets(id),
 movement_id BIGINT NOT NULL UNIQUE REFERENCES inventory.tool_movements(id),
 asset_tag NVARCHAR(80) NOT NULL,sku NVARCHAR(80) NOT NULL,name NVARCHAR(250) NOT NULL,
 PRIMARY KEY(document_id,asset_id)
);
CREATE INDEX ix_issue_documents_location ON inventory.issue_documents(location_id,id DESC);
GRANT SELECT,INSERT ON OBJECT::inventory.issue_documents TO uiwms_runtime;
GRANT SELECT,INSERT ON OBJECT::inventory.issue_document_materials TO uiwms_runtime;
GRANT SELECT,INSERT ON OBJECT::inventory.issue_document_assets TO uiwms_runtime;
GO
