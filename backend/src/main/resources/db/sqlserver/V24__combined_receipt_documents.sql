CREATE TABLE inventory.receipt_documents(
 id BIGINT IDENTITY PRIMARY KEY,request_id UNIQUEIDENTIFIER NOT NULL UNIQUE,request_hash CHAR(64) NOT NULL,
 location_id BIGINT NOT NULL REFERENCES inventory.locations(id),reference NVARCHAR(80) NOT NULL,
 performed_by BIGINT NOT NULL REFERENCES iam.users(id),created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE TABLE inventory.receipt_document_lines(
 document_id BIGINT NOT NULL REFERENCES inventory.receipt_documents(id),receipt_id BIGINT NOT NULL UNIQUE REFERENCES inventory.receipts(id),
 sku NVARCHAR(80) NOT NULL,name NVARCHAR(500) NOT NULL,unit NVARCHAR(80) NOT NULL,
 PRIMARY KEY(document_id,receipt_id)
);
CREATE INDEX ix_receipt_documents_location ON inventory.receipt_documents(location_id,id DESC);
GRANT SELECT,INSERT ON OBJECT::inventory.receipt_documents TO uiwms_runtime;
GRANT SELECT,INSERT ON OBJECT::inventory.receipt_document_lines TO uiwms_runtime;
GO
