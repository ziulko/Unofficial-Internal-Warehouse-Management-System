ALTER TABLE inventory.asset_assignments ADD kit_comment NVARCHAR(1000) NULL;
ALTER TABLE inventory.issue_document_assets ADD assignment_id BIGINT NULL REFERENCES inventory.asset_assignments(id);
ALTER TABLE inventory.asset_inspections ADD assignment_id BIGINT NULL REFERENCES inventory.asset_assignments(id),comparison_json NVARCHAR(MAX) NULL CHECK(comparison_json IS NULL OR ISJSON(comparison_json)=1);
ALTER TABLE inventory.tool_movements ADD request_hash CHAR(64) NULL;
CREATE TABLE inventory.assignment_kit_items(
 assignment_id BIGINT NOT NULL REFERENCES inventory.asset_assignments(id),item_id BIGINT NOT NULL REFERENCES inventory.asset_kit_items(id),
 name NVARCHAR(160) NOT NULL,expected_quantity INT NOT NULL,baseline_quantity INT NOT NULL,issued_quantity INT NOT NULL,
 is_consumable BIT NOT NULL,serial_number NVARCHAR(160) NULL,
 PRIMARY KEY(assignment_id,item_id),CHECK(issued_quantity>=0 AND issued_quantity<=baseline_quantity)
);
GRANT SELECT,INSERT ON OBJECT::inventory.assignment_kit_items TO uiwms_runtime;
GO
