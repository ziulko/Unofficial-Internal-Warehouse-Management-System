-- Runtime can serve HR endpoints; per-user authorization remains in the API.
-- This deployment uses the separately provisioned uiwms_app database user.
IF DATABASE_PRINCIPAL_ID(N'uiwms_app') IS NOT NULL
BEGIN
    GRANT SELECT ON OBJECT::iam.company_owner TO uiwms_app;
    GRANT SELECT ON OBJECT::iam.user_roles TO uiwms_app;
    GRANT SELECT ON OBJECT::iam.roles TO uiwms_app;
    GRANT SELECT ON SCHEMA::org TO uiwms_app;
    GRANT SELECT, INSERT ON SCHEMA::hr TO uiwms_app;
END;
