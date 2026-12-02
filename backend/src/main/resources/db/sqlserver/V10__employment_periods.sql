CREATE TABLE hr.employment_periods (
    id BIGINT IDENTITY PRIMARY KEY,
    employee_id BIGINT NOT NULL REFERENCES hr.employees(id),
    valid_from DATE NOT NULL,
    valid_to DATE NULL,
    CONSTRAINT ck_employment_period_dates CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE INDEX ix_employment_periods_employee ON hr.employment_periods(employee_id, valid_from);
CREATE UNIQUE INDEX ux_employment_period_open ON hr.employment_periods(employee_id) WHERE valid_to IS NULL;
INSERT hr.employment_periods(employee_id,valid_from,valid_to) SELECT id,hired_on,left_on FROM hr.employees;
