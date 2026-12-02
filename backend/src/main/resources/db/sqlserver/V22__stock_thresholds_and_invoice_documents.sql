CREATE TABLE inventory.stock_policies(
 product_id BIGINT NOT NULL REFERENCES inventory.products(id),warehouse_id BIGINT NOT NULL REFERENCES inventory.warehouses(id),
 minimum_quantity DECIMAL(19,6) NOT NULL CHECK(minimum_quantity>=0),target_quantity DECIMAL(19,6) NOT NULL,
 updated_by BIGINT NOT NULL REFERENCES iam.users(id),updated_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),version ROWVERSION,
 PRIMARY KEY(product_id,warehouse_id),CHECK(target_quantity>=minimum_quantity)
);
CREATE TABLE inventory.replenishment_requests(
 request_id UNIQUEIDENTIFIER PRIMARY KEY,request_hash CHAR(64) NOT NULL,created_by BIGINT NOT NULL REFERENCES iam.users(id),order_id BIGINT NOT NULL REFERENCES purchasing.orders(id)
);
CREATE TABLE billing.invoice_documents(
 id BIGINT IDENTITY PRIMARY KEY,department_id BIGINT NOT NULL REFERENCES org.departments(id),
 request_id UNIQUEIDENTIFIER NOT NULL UNIQUE,uploaded_by BIGINT NOT NULL REFERENCES iam.users(id),
 title NVARCHAR(200) NOT NULL,original_filename NVARCHAR(180) NOT NULL,content VARBINARY(MAX) NOT NULL,
 byte_size INT NOT NULL CHECK(byte_size>0 AND byte_size<=10485760),sha256 CHAR(64) NOT NULL,
 page_count INT NOT NULL CHECK(page_count BETWEEN 1 AND 100),uploaded_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 CHECK(DATALENGTH(content)=byte_size)
);
CREATE UNIQUE INDEX ux_invoice_document_hash ON billing.invoice_documents(department_id,sha256);
CREATE INDEX ix_invoice_documents_department ON billing.invoice_documents(department_id,uploaded_at DESC);
GRANT SELECT,INSERT,UPDATE ON OBJECT::inventory.stock_policies TO uiwms_runtime;
GRANT SELECT,INSERT ON OBJECT::inventory.replenishment_requests TO uiwms_runtime;
GRANT SELECT,INSERT ON OBJECT::billing.invoice_documents TO uiwms_runtime;
UPDATE iam.permission_catalog SET label=CASE permission_code WHEN 'invoices.read' THEN N'Odczyt i podgląd faktur PDF' ELSE N'Dodawanie faktur PDF' END,is_delegable=1 WHERE permission_code IN('invoices.read','invoices.manage');
INSERT org.delegable_permissions(code,label) SELECT permission_code,label FROM iam.permission_catalog pc WHERE permission_code IN('invoices.read','invoices.manage') AND NOT EXISTS(SELECT 1 FROM org.delegable_permissions d WHERE d.code=pc.permission_code);
-- No automatic grants to employees, jobs or department pools. Existing explicit permissions remain effective.
GO
