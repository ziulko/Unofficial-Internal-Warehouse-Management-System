CREATE SCHEMA org;
GO
CREATE SCHEMA iam;
GO
CREATE SCHEMA hr;
GO
CREATE SCHEMA inventory;
GO
CREATE SCHEMA purchasing;
GO
CREATE SCHEMA billing;
GO
CREATE SCHEMA messaging;
GO
CREATE SCHEMA workspace;
GO
CREATE SCHEMA audit;
GO

CREATE TABLE org.departments (
    id BIGINT IDENTITY PRIMARY KEY,
    code VARCHAR(40) NOT NULL UNIQUE,
    name NVARCHAR(160) NOT NULL,
    parent_id BIGINT NULL REFERENCES org.departments(id),
    is_active BIT NOT NULL DEFAULT 1,
    created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    version ROWVERSION,
    CONSTRAINT ck_department_parent CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE TABLE hr.employees (
    id BIGINT IDENTITY PRIMARY KEY,
    employee_number VARCHAR(40) NOT NULL UNIQUE,
    first_name NVARCHAR(100) NOT NULL,
    last_name NVARCHAR(100) NOT NULL,
    email NVARCHAR(254) NULL,
    hired_on DATE NOT NULL,
    left_on DATE NULL,
    created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    version ROWVERSION,
    CONSTRAINT ck_employee_dates CHECK (left_on IS NULL OR left_on >= hired_on)
);
CREATE TABLE iam.users (
    id BIGINT IDENTITY PRIMARY KEY,
    employee_id BIGINT NULL REFERENCES hr.employees(id),
    username NVARCHAR(100) NOT NULL UNIQUE,
    display_name NVARCHAR(160) NOT NULL,
    is_enabled BIT NOT NULL DEFAULT 1,
    created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    version ROWVERSION
);
CREATE UNIQUE INDEX ux_user_employee ON iam.users(employee_id) WHERE employee_id IS NOT NULL;
CREATE TABLE iam.credentials (
    user_id BIGINT PRIMARY KEY REFERENCES iam.users(id),
    password_hash VARCHAR(255) NOT NULL,
    must_change_password BIT NOT NULL DEFAULT 1,
    changed_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    version ROWVERSION
);
-- At most one owner; bootstrap must supply the singleton row before business use.
CREATE TABLE iam.company_owner (
    singleton_id TINYINT PRIMARY KEY CHECK (singleton_id = 1),
    user_id BIGINT NOT NULL UNIQUE REFERENCES iam.users(id),
    assigned_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE TABLE iam.permissions (
    code VARCHAR(100) PRIMARY KEY,
    description NVARCHAR(250) NOT NULL
);
CREATE TABLE iam.roles (
    id BIGINT IDENTITY PRIMARY KEY,
    code VARCHAR(60) NOT NULL UNIQUE,
    name NVARCHAR(120) NOT NULL,
    is_system BIT NOT NULL DEFAULT 0
);
CREATE TABLE iam.role_permissions (
    role_id BIGINT NOT NULL REFERENCES iam.roles(id),
    permission_code VARCHAR(100) NOT NULL REFERENCES iam.permissions(code),
    PRIMARY KEY (role_id, permission_code)
);
CREATE TABLE iam.user_roles (
    id BIGINT IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES iam.users(id),
    role_id BIGINT NOT NULL REFERENCES iam.roles(id),
    department_id BIGINT NULL REFERENCES org.departments(id),
    assigned_by BIGINT NULL REFERENCES iam.users(id),
    assigned_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE UNIQUE INDEX ux_user_role_global ON iam.user_roles(user_id, role_id) WHERE department_id IS NULL;
CREATE UNIQUE INDEX ux_user_role_department ON iam.user_roles(user_id, role_id, department_id) WHERE department_id IS NOT NULL;
CREATE TABLE iam.user_permission_overrides (
    id BIGINT IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES iam.users(id),
    permission_code VARCHAR(100) NOT NULL REFERENCES iam.permissions(code),
    department_id BIGINT NULL REFERENCES org.departments(id),
    effect VARCHAR(5) NOT NULL CHECK (effect IN ('ALLOW', 'DENY')),
    reason NVARCHAR(500) NOT NULL,
    assigned_by BIGINT NOT NULL REFERENCES iam.users(id),
    assigned_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE UNIQUE INDEX ux_override_global ON iam.user_permission_overrides(user_id, permission_code) WHERE department_id IS NULL;
CREATE UNIQUE INDEX ux_override_department ON iam.user_permission_overrides(user_id, permission_code, department_id) WHERE department_id IS NOT NULL;
CREATE TABLE hr.employee_departments (
    id BIGINT IDENTITY PRIMARY KEY,
    employee_id BIGINT NOT NULL REFERENCES hr.employees(id),
    department_id BIGINT NOT NULL REFERENCES org.departments(id),
    position_title NVARCHAR(160) NULL,
    valid_from DATE NOT NULL,
    valid_to DATE NULL,
    is_primary BIT NOT NULL DEFAULT 0,
    CONSTRAINT ck_assignment_dates CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE INDEX ix_employee_departments_lookup ON hr.employee_departments(employee_id, department_id, valid_from, valid_to);
CREATE UNIQUE INDEX ux_open_primary_department ON hr.employee_departments(employee_id) WHERE is_primary = 1 AND valid_to IS NULL;
CREATE TABLE hr.contract_types (
    id BIGINT IDENTITY PRIMARY KEY,
    code VARCHAR(40) NOT NULL UNIQUE,
    name NVARCHAR(120) NOT NULL,
    is_active BIT NOT NULL DEFAULT 1
);
CREATE TABLE hr.employment_contracts (
    id BIGINT IDENTITY PRIMARY KEY,
    employee_id BIGINT NOT NULL REFERENCES hr.employees(id),
    contract_type_id BIGINT NOT NULL REFERENCES hr.contract_types(id),
    contract_number NVARCHAR(80) NOT NULL UNIQUE,
    valid_from DATE NOT NULL,
    valid_to DATE NULL,
    weekly_hours DECIMAL(6,2) NULL CHECK (weekly_hours > 0 AND weekly_hours <= 168),
    version ROWVERSION,
    CONSTRAINT ck_contract_dates CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE INDEX ix_contract_employee ON hr.employment_contracts(employee_id, valid_from);
CREATE TABLE hr.compensation_rates (
    id BIGINT IDENTITY PRIMARY KEY,
    contract_id BIGINT NOT NULL REFERENCES hr.employment_contracts(id),
    valid_from DATE NOT NULL,
    valid_to DATE NULL,
    amount DECIMAL(19,4) NOT NULL CHECK (amount >= 0),
    currency CHAR(3) NOT NULL DEFAULT 'PLN',
    rate_basis VARCHAR(10) NOT NULL CHECK (rate_basis IN ('HOUR', 'MONTH')),
    amount_basis VARCHAR(10) NOT NULL CHECK (amount_basis IN ('GROSS', 'NET', 'INVOICE')),
    version ROWVERSION,
    CONSTRAINT ck_rate_dates CHECK (valid_to IS NULL OR valid_to >= valid_from),
    CONSTRAINT uq_rate_start UNIQUE (contract_id, valid_from)
);
GO
-- NULL request scope means a global operation, not any department.
CREATE FUNCTION iam.has_permission(@user_id BIGINT, @permission VARCHAR(100), @department_id BIGINT)
RETURNS BIT
AS
BEGIN
    IF NOT EXISTS (SELECT 1 FROM iam.users WHERE id = @user_id AND is_enabled = 1) RETURN 0;
    IF NOT EXISTS (SELECT 1 FROM iam.permissions WHERE code = @permission) RETURN 0;
    IF EXISTS (SELECT 1 FROM iam.company_owner WHERE user_id = @user_id) RETURN 1;
    IF EXISTS (SELECT 1 FROM iam.user_permission_overrides WHERE user_id = @user_id
        AND permission_code = @permission AND effect = 'DENY'
        AND (department_id IS NULL OR department_id = @department_id)) RETURN 0;
    IF EXISTS (SELECT 1 FROM iam.user_permission_overrides WHERE user_id = @user_id
        AND permission_code = @permission AND effect = 'ALLOW'
        AND (department_id IS NULL OR department_id = @department_id)) RETURN 1;
    IF EXISTS (SELECT 1 FROM iam.user_roles ur JOIN iam.role_permissions rp ON rp.role_id = ur.role_id
        WHERE ur.user_id = @user_id AND rp.permission_code = @permission
        AND (ur.department_id IS NULL OR ur.department_id = @department_id)) RETURN 1;
    RETURN 0;
END;
GO

CREATE TRIGGER iam.tr_owner_assignment ON iam.company_owner
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM iam.company_owner)
        THROW 51010, 'Transfer ownership instead of deleting the company owner.', 1;
    IF EXISTS (SELECT 1 FROM iam.company_owner o JOIN iam.users u ON u.id = o.user_id WHERE u.is_enabled = 0)
        THROW 51011, 'The company owner must be an enabled user.', 1;
END;
GO

CREATE TRIGGER iam.tr_owner_must_remain_enabled ON iam.users
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted i JOIN iam.company_owner o ON o.user_id = i.id WHERE i.is_enabled = 0)
        THROW 51012, 'Transfer ownership before disabling the company owner.', 1;
END;
GO
