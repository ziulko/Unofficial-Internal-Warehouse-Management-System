INSERT iam.permissions(code,description) VALUES
 ('backups.read',N'Podgląd kopii i historii operacji'),
 ('backups.create',N'Tworzenie i walidacja kopii'),
 ('backups.restore',N'Odtwarzanie danych z kopii'),
 ('backups.configure',N'Harmonogram i odroczenie kopii'),
 ('maintenance.access',N'Dostęp techniczny po zakończeniu kopii');
INSERT iam.permission_catalog(permission_code,module_code,label,is_delegable,is_implemented)
SELECT code,'administration',description,0,1 FROM iam.permissions
WHERE code IN('backups.read','backups.create','backups.restore','backups.configure','maintenance.access');
-- No automatic ADMIN grants. Only the owner delegates these technical rights.
GO
