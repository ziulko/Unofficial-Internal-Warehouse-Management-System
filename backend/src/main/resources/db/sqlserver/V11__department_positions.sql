CREATE TABLE org.positions (
    id BIGINT IDENTITY PRIMARY KEY,
    department_id BIGINT NOT NULL REFERENCES org.departments(id),
    name NVARCHAR(160) NOT NULL,
    name_normalized AS LOWER(LTRIM(RTRIM(name))) PERSISTED,
    description NVARCHAR(1000) NULL,
    is_active BIT NOT NULL DEFAULT 1,
    created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    version ROWVERSION,
    CHECK (LEN(LTRIM(RTRIM(name)))>0),
    UNIQUE (department_id,id)
);
CREATE UNIQUE INDEX ux_department_position_name ON org.positions(department_id,name_normalized);
INSERT org.positions(department_id,name)
SELECT department_id,MIN(LTRIM(RTRIM(position_title))) FROM hr.employee_departments
WHERE NULLIF(LTRIM(RTRIM(position_title)),N'') IS NOT NULL
GROUP BY department_id,LOWER(LTRIM(RTRIM(position_title)));
INSERT org.positions(department_id,name)
SELECT d.id,N'Pracownik' FROM org.departments d WHERE NOT EXISTS
  (SELECT 1 FROM org.positions p WHERE p.department_id=d.id AND p.name_normalized=N'pracownik');
ALTER TABLE hr.employee_departments ADD position_id BIGINT NULL;
UPDATE ed SET position_id=p.id FROM hr.employee_departments ed JOIN org.positions p
  ON p.department_id=ed.department_id AND p.name_normalized=LOWER(LTRIM(RTRIM(ed.position_title)));
ALTER TABLE hr.employee_departments ADD CONSTRAINT fk_assignment_position
  FOREIGN KEY(department_id,position_id) REFERENCES org.positions(department_id,id);
INSERT iam.permissions(code,description) VALUES
('department.read',N'Podgląd własnego działu lub działów administrowanych'),
('positions.manage',N'Zarządzanie słownikiem stanowisk w zakresie działu');
INSERT iam.role_permissions(role_id,permission_code)
SELECT r.id,p.code FROM iam.roles r CROSS JOIN iam.permissions p
WHERE (r.code IN ('ADMIN','DEPARTMENT_HEAD') AND p.code IN ('department.read','positions.manage'))
 OR (r.code IN ('EMPLOYEE','WAREHOUSE_WORKER','ACCOUNTANT') AND p.code='department.read');
GRANT SELECT,INSERT,UPDATE,DELETE ON OBJECT::org.positions TO uiwms_runtime;
