INSERT org.departments(code,name) SELECT 'ADMINISTRATION',N'Administracja' WHERE NOT EXISTS(SELECT 1 FROM org.departments WHERE code='ADMINISTRATION');
INSERT iam.roles(code,name,is_system) VALUES('BOARD_MEMBER',N'Członek zarządu',1);
INSERT iam.permissions(code,description) VALUES('organization.manage',N'Konfiguracja zarządu i nadzoru działów'),('organization.heads.manage',N'Mianowanie szefów nadzorowanych działów'),('groups.manage',N'Zarządzanie grupami działu');
INSERT iam.modules(code,name,is_implemented) VALUES('organization',N'Organizacja i grupy',1);
INSERT iam.permission_catalog(permission_code,module_code,label,is_delegable,is_implemented,monitor_position_coverage)
SELECT code,'organization',description,0,1,0 FROM iam.permissions WHERE code IN('organization.manage','organization.heads.manage','groups.manage');
INSERT iam.role_permissions(role_id,permission_code) SELECT r.id,p.code FROM iam.roles r CROSS JOIN iam.permissions p
WHERE(r.code='ADMIN' AND p.code IN('organization.manage','organization.heads.manage','groups.manage'))
 OR(r.code='BOARD_MEMBER' AND p.code IN('organization.heads.manage','groups.manage')) OR(r.code='DEPARTMENT_HEAD' AND p.code='groups.manage');
CREATE TABLE org.department_supervision(department_id BIGINT PRIMARY KEY REFERENCES org.departments(id),board_user_id BIGINT NOT NULL REFERENCES iam.users(id));
CREATE TABLE org.structure_state(id TINYINT PRIMARY KEY CHECK(id=1),revision BIGINT NOT NULL DEFAULT 0);
INSERT org.structure_state(id) VALUES(1);
CREATE TABLE org.work_groups (
 id BIGINT IDENTITY PRIMARY KEY,department_id BIGINT NOT NULL REFERENCES org.departments(id),name NVARCHAR(160) NOT NULL,
 name_normalized AS LOWER(LTRIM(RTRIM(name))) PERSISTED,purpose NVARCHAR(2000) NULL,
 group_type VARCHAR(20) NOT NULL CHECK(group_type IN('TEAM','PROJECT','DUTY')),
 leader_employee_id BIGINT NOT NULL REFERENCES hr.employees(id),is_active BIT NOT NULL DEFAULT 1,created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),version ROWVERSION
);
CREATE UNIQUE INDEX ux_work_group_name ON org.work_groups(department_id,name_normalized);
CREATE INDEX ix_work_group_leader ON org.work_groups(leader_employee_id,is_active,department_id) INCLUDE(name);
CREATE TABLE org.work_group_members (
 id BIGINT IDENTITY PRIMARY KEY,group_id BIGINT NOT NULL REFERENCES org.work_groups(id),employee_id BIGINT NOT NULL REFERENCES hr.employees(id),
 valid_from DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),valid_to DATETIME2(3) NULL,
 CHECK(valid_to IS NULL OR valid_to>=valid_from)
);
CREATE UNIQUE INDEX ux_work_group_member ON org.work_group_members(group_id,employee_id) WHERE valid_to IS NULL;
CREATE INDEX ix_work_group_employee ON org.work_group_members(employee_id,valid_to,group_id);
GRANT SELECT,INSERT,UPDATE,DELETE ON OBJECT::org.department_supervision TO uiwms_runtime;
GRANT SELECT,UPDATE ON OBJECT::org.structure_state TO uiwms_runtime;
GRANT SELECT,INSERT,UPDATE ON OBJECT::org.work_groups TO uiwms_runtime;
GRANT SELECT,INSERT,UPDATE ON OBJECT::org.work_group_members TO uiwms_runtime;
GO
CREATE OR ALTER FUNCTION org.is_current_member(@employee BIGINT,@department BIGINT) RETURNS BIT AS BEGIN
 IF EXISTS(SELECT 1 FROM hr.employee_departments ed JOIN org.departments d ON d.id=ed.department_id
 WHERE ed.employee_id=@employee AND ed.department_id=@department AND d.is_active=1
 AND ed.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ed.valid_to IS NULL OR ed.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))
 AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=@employee AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')))) RETURN 1;
 RETURN 0;END;
GO
CREATE OR ALTER FUNCTION org.is_board_member(@user BIGINT) RETURNS BIT AS BEGIN
 IF EXISTS(SELECT 1 FROM iam.users u JOIN iam.user_roles ur ON ur.user_id=u.id JOIN iam.roles r ON r.id=ur.role_id
 WHERE u.id=@user AND u.is_enabled=1 AND ur.department_id IS NULL AND r.code='BOARD_MEMBER'
 AND EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=u.employee_id AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')))) RETURN 1;
 RETURN 0;END;
GO
CREATE OR ALTER FUNCTION org.employee_level(@employee BIGINT) RETURNS VARCHAR(30) AS BEGIN
 IF EXISTS(SELECT 1 FROM iam.company_owner o JOIN iam.users u ON u.id=o.user_id WHERE u.employee_id=@employee AND u.is_enabled=1) RETURN 'OWNER';
 IF EXISTS(SELECT 1 FROM iam.users WHERE employee_id=@employee AND org.is_board_member(id)=1) RETURN 'BOARD_MEMBER';
 IF EXISTS(SELECT 1 FROM iam.users u JOIN iam.user_roles ur ON ur.user_id=u.id JOIN iam.roles r ON r.id=ur.role_id
 WHERE u.employee_id=@employee AND u.is_enabled=1 AND r.code='DEPARTMENT_HEAD' AND org.is_current_member(@employee,ur.department_id)=1) RETURN 'DEPARTMENT_HEAD';
 RETURN 'EMPLOYEE';END;
GO
GRANT EXECUTE ON OBJECT::org.is_current_member TO uiwms_runtime;
GRANT EXECUTE ON OBJECT::org.is_board_member TO uiwms_runtime;
GRANT EXECUTE ON OBJECT::org.employee_level TO uiwms_runtime;
GO
