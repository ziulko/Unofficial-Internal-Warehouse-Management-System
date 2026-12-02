ALTER TABLE iam.credentials ADD security_version BIGINT NOT NULL CONSTRAINT df_credential_security_version DEFAULT 0;
INSERT iam.permissions(code, description) VALUES
('accounts.create', N'Tworzenie kont pracowników'),
('accounts.history.read', N'Odczyt historii kont pracowników');
INSERT iam.role_permissions(role_id, permission_code)
SELECT r.id, p.code FROM iam.roles r CROSS JOIN iam.permissions p
WHERE r.code = 'ADMIN' AND p.code IN ('accounts.create', 'accounts.history.read');
GRANT INSERT ON OBJECT::iam.users TO uiwms_runtime;
GRANT INSERT, UPDATE ON OBJECT::iam.credentials TO uiwms_runtime;
GRANT INSERT, DELETE ON OBJECT::iam.user_roles TO uiwms_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON OBJECT::iam.user_permission_overrides TO uiwms_runtime;
GRANT SELECT ON OBJECT::audit.events TO uiwms_runtime;
CREATE INDEX ix_audit_user_history ON audit.events(entity_type, entity_id, id DESC) INCLUDE (actor_user_id, action, occurred_at);
