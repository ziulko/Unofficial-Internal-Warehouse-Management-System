CREATE TABLE departments (
    id UUID PRIMARY KEY,
    name VARCHAR(120) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE app_users (
    id UUID PRIMARY KEY,
    username VARCHAR(100) NOT NULL UNIQUE,
    display_name VARCHAR(160) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE department_memberships (
    user_id UUID NOT NULL REFERENCES app_users(id),
    department_id UUID NOT NULL REFERENCES departments(id),
    PRIMARY KEY (user_id, department_id)
);
CREATE INDEX idx_department_memberships_department ON department_memberships(department_id);

CREATE TABLE user_roles (
    user_id UUID NOT NULL REFERENCES app_users(id),
    role VARCHAR(40) NOT NULL CHECK (role IN ('USER', 'MANAGER', 'ADMIN')),
    PRIMARY KEY (user_id, role)
);
