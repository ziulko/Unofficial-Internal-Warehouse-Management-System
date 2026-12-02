-- Keep runtime grants reusable when provisioning another database (e.g. tests).
CREATE ROLE uiwms_runtime AUTHORIZATION dbo;
GRANT SELECT ON OBJECT::iam.users TO uiwms_runtime;
GRANT SELECT ON OBJECT::iam.credentials TO uiwms_runtime;
GRANT SELECT ON OBJECT::iam.company_owner TO uiwms_runtime;
GRANT SELECT ON OBJECT::iam.user_roles TO uiwms_runtime;
GRANT SELECT ON OBJECT::iam.roles TO uiwms_runtime;
GRANT SELECT ON SCHEMA::org TO uiwms_runtime;
GRANT SELECT, INSERT ON SCHEMA::hr TO uiwms_runtime;
GRANT SELECT ON SCHEMA::inventory TO uiwms_runtime;
GRANT EXECUTE ON OBJECT::iam.has_permission TO uiwms_runtime;
GRANT EXECUTE ON OBJECT::inventory.post_stock_movement TO uiwms_runtime;
GRANT INSERT ON OBJECT::audit.events TO uiwms_runtime;
IF DATABASE_PRINCIPAL_ID(N'uiwms_app') IS NOT NULL
    ALTER ROLE uiwms_runtime ADD MEMBER uiwms_app;
