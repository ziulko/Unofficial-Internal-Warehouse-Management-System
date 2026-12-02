
INSERT iam.permissions(code,description) VALUES('hr.create',N'Dodawanie pracowników');
INSERT iam.permission_catalog(permission_code,module_code,label,is_delegable,is_implemented)
VALUES('hr.create','administration',N'Dodawanie pracowników',0,1);
INSERT iam.role_permissions(role_id,permission_code)
SELECT DISTINCT role_id,'hr.create' FROM iam.role_permissions WHERE permission_code='hr.manage';
-- Preserve the pre-migration restriction, then allow the owner to separate the two decisions.
INSERT iam.user_permission_overrides(user_id,permission_code,department_id,effect,reason,assigned_by)
SELECT user_id,'hr.create',department_id,'DENY',N'Zachowano wcześniejszy zakaz zarządzania pracownikami',assigned_by
FROM iam.user_permission_overrides WHERE permission_code='hr.manage' AND effect='DENY';
GO
