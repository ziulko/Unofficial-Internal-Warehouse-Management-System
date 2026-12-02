CREATE TABLE inventory.asset_inspections(
 id BIGINT IDENTITY PRIMARY KEY,request_id UNIQUEIDENTIFIER NOT NULL UNIQUE,
 asset_id BIGINT NOT NULL REFERENCES inventory.assets(id),purpose VARCHAR(12) NOT NULL CHECK(purpose IN('RECEIPT','RETURN')),
 performed_by BIGINT NOT NULL REFERENCES iam.users(id),comment NVARCHAR(1000) NULL,
 checklist_json NVARCHAR(MAX) NOT NULL CHECK(ISJSON(checklist_json)=1),request_hash CHAR(64) NOT NULL,
 created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
);
GRANT SELECT,INSERT ON OBJECT::inventory.asset_inspections TO uiwms_runtime;
GO
