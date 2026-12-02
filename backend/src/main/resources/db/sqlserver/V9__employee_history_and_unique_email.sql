CREATE TABLE hr.employee_changes (
    id BIGINT IDENTITY PRIMARY KEY,
    event_id UNIQUEIDENTIFIER NOT NULL,
    employee_id BIGINT NOT NULL REFERENCES hr.employees(id),
    actor_user_id BIGINT NULL REFERENCES iam.users(id),
    action VARCHAR(60) NOT NULL,
    field_name VARCHAR(100) NOT NULL,
    old_value NVARCHAR(1000) NULL,
    new_value NVARCHAR(1000) NULL,
    is_compensation BIT NOT NULL DEFAULT 0,
    effective_on DATE NULL,
    occurred_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE INDEX ix_employee_changes ON hr.employee_changes(employee_id, id DESC);

-- Approved cleanup: retain the address on the oldest card, preserve every card,
-- account and contract. Log the removed values before clearing them.
DECLARE @duplicates TABLE (id BIGINT PRIMARY KEY, email NVARCHAR(254));
;WITH ranked AS (
    SELECT id, email, ROW_NUMBER() OVER (PARTITION BY LOWER(LTRIM(RTRIM(email))) ORDER BY id) AS rn
    FROM hr.employees WHERE NULLIF(LTRIM(RTRIM(email)), N'') IS NOT NULL
)
INSERT @duplicates SELECT id, email FROM ranked WHERE rn > 1;
INSERT hr.employee_changes(event_id, employee_id, action, field_name, old_value, new_value)
SELECT NEWID(), id, 'email.deduplicate', 'email', email, NULL FROM @duplicates;
UPDATE e SET email = NULL FROM hr.employees e JOIN @duplicates d ON d.id=e.id;
UPDATE hr.employees SET email=NULL WHERE email IS NOT NULL AND LEN(LTRIM(RTRIM(email)))=0;

ALTER TABLE hr.employees ADD email_normalized AS LOWER(LTRIM(RTRIM(email))) PERSISTED;
ALTER TABLE hr.employees ADD CONSTRAINT ck_employee_email_not_blank CHECK (email IS NULL OR LEN(LTRIM(RTRIM(email))) > 0);
CREATE UNIQUE INDEX ux_employee_email_normalized ON hr.employees(email_normalized) WHERE email IS NOT NULL;
GRANT UPDATE ON SCHEMA::hr TO uiwms_runtime;
-- Display name follows personal name changes; credential/role edits remain separate.
GRANT UPDATE ON OBJECT::iam.users(display_name) TO uiwms_runtime;
