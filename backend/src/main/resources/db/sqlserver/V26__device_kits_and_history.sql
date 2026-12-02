ALTER TABLE inventory.tool_movements ADD kit_complete BIT NULL;
CREATE TABLE inventory.asset_kit_items(
 id BIGINT IDENTITY PRIMARY KEY,asset_id BIGINT NOT NULL REFERENCES inventory.assets(id),
 name NVARCHAR(160) NOT NULL,expected_quantity INT NOT NULL CHECK(expected_quantity BETWEEN 1 AND 1000),
 good_quantity INT NOT NULL CHECK(good_quantity>=0),is_consumable BIT NOT NULL DEFAULT 0,
 serial_number NVARCHAR(160) NULL,CHECK(good_quantity<=expected_quantity)
);
CREATE INDEX ix_asset_kit ON inventory.asset_kit_items(asset_id,id);
CREATE TABLE inventory.asset_kit_events(
 id BIGINT IDENTITY PRIMARY KEY,request_id UNIQUEIDENTIFIER NOT NULL UNIQUE,
 asset_id BIGINT NOT NULL REFERENCES inventory.assets(id),item_id BIGINT NULL REFERENCES inventory.asset_kit_items(id),
 action VARCHAR(20) NOT NULL,performed_by BIGINT NOT NULL REFERENCES iam.users(id),
 note NVARCHAR(1000) NOT NULL,before_json NVARCHAR(MAX) NULL,after_json NVARCHAR(MAX) NULL,
 created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),request_hash CHAR(64) NOT NULL
);
CREATE INDEX ix_asset_kit_history ON inventory.asset_kit_events(asset_id,id DESC);
GRANT SELECT,INSERT,UPDATE ON OBJECT::inventory.asset_kit_items TO uiwms_runtime;
GRANT SELECT,INSERT ON OBJECT::inventory.asset_kit_events TO uiwms_runtime;
GO
