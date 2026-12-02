-- Run in master using a DBA account. Existing databases are left unchanged.
USE master;
GO
IF DB_ID(N'uiwms') IS NULL
BEGIN
    EXEC(N'CREATE DATABASE [uiwms] COLLATE Latin1_General_100_CI_AS_SC');
END;
GO
-- Provision logins/users separately with your DBA. Never commit real passwords.
-- Then run the Flyway migrations against uiwms (not master).
