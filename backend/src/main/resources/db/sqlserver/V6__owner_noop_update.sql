-- A trigger also fires for an UPDATE matching zero rows. Initial setup can have
-- no owner yet; a no-op must not be mistaken for removal of an existing owner.
CREATE OR ALTER TRIGGER iam.tr_owner_assignment ON iam.company_owner
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM inserted) AND NOT EXISTS (SELECT 1 FROM deleted) RETURN;
    IF NOT EXISTS (SELECT 1 FROM iam.company_owner)
        THROW 51010, 'Transfer ownership instead of deleting the company owner.', 1;
    IF EXISTS (SELECT 1 FROM iam.company_owner o JOIN iam.users u ON u.id = o.user_id WHERE u.is_enabled = 0)
        THROW 51011, 'The company owner must be an enabled user.', 1;
END;
GO
