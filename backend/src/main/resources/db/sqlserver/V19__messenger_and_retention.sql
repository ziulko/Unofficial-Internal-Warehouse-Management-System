ALTER TABLE iam.users ADD is_chat_echo BIT NOT NULL CONSTRAINT df_user_chat_echo DEFAULT 0;
ALTER TABLE messaging.channels ADD conversation_kind VARCHAR(10) NOT NULL CONSTRAINT df_conversation_kind DEFAULT 'GROUP',
 pair_low BIGINT NULL REFERENCES iam.users(id),pair_high BIGINT NULL REFERENCES iam.users(id),
 last_activity_at DATETIME2(3) NOT NULL CONSTRAINT df_channel_activity DEFAULT SYSUTCDATETIME(),version ROWVERSION;
ALTER TABLE messaging.channel_members ADD last_read_message_id BIGINT NOT NULL CONSTRAINT df_chat_read DEFAULT 0;
ALTER TABLE messaging.messages ADD client_nonce UNIQUEIDENTIFIER NULL,request_hash CHAR(64) NULL;
GO
IF EXISTS(SELECT 1 FROM iam.users WHERE username='__system_chat_echo' AND is_chat_echo=0)
 THROW 53001,'Reserved chat echo username already exists.',1;
INSERT iam.users(username,display_name,is_enabled,is_chat_echo)
SELECT '__system_chat_echo',N'test (echo)',0,1 WHERE NOT EXISTS(SELECT 1 FROM iam.users WHERE is_chat_echo=1);
CREATE UNIQUE INDEX ux_single_chat_echo ON iam.users(is_chat_echo) WHERE is_chat_echo=1;
ALTER TABLE messaging.channels ADD CONSTRAINT ck_conversation_kind CHECK(conversation_kind IN('DIRECT','GROUP','ECHO')),
 CONSTRAINT ck_conversation_pair CHECK((conversation_kind='GROUP' AND pair_low IS NULL AND pair_high IS NULL) OR(conversation_kind IN('DIRECT','ECHO') AND pair_low IS NOT NULL AND pair_high IS NOT NULL AND pair_low<pair_high));
CREATE UNIQUE INDEX ux_conversation_pair ON messaging.channels(pair_low,pair_high) WHERE pair_low IS NOT NULL;
CREATE UNIQUE INDEX ux_message_client_nonce ON messaging.messages(sender_id,client_nonce) WHERE client_nonce IS NOT NULL;
-- Empty text is allowed only by the application when attachments are present.
DECLARE @drop NVARCHAR(MAX)=N'';
SELECT @drop=@drop+N'ALTER TABLE messaging.messages DROP CONSTRAINT '+QUOTENAME(name)+N';'
FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID('messaging.messages') AND definition LIKE '%body%';
EXEC sp_executesql @drop;
CREATE TABLE messaging.settings(id TINYINT PRIMARY KEY CHECK(id=1),retention_days INT NOT NULL CHECK(retention_days BETWEEN 1 AND 3650),version ROWVERSION);
INSERT messaging.settings(id,retention_days) VALUES(1,30);
CREATE TABLE messaging.bookmarks(message_id BIGINT NOT NULL REFERENCES messaging.messages(id) ON DELETE CASCADE,user_id BIGINT NOT NULL REFERENCES iam.users(id),created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),PRIMARY KEY(message_id,user_id));
CREATE INDEX ix_chat_bookmark_user ON messaging.bookmarks(user_id,message_id);
CREATE TABLE messaging.file_blobs(id UNIQUEIDENTIFIER PRIMARY KEY,byte_size BIGINT NOT NULL CHECK(byte_size BETWEEN 1 AND 10485760),sha256 CHAR(64) NOT NULL,created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME());
CREATE TABLE messaging.attachments(id UNIQUEIDENTIFIER PRIMARY KEY,message_id BIGINT NOT NULL REFERENCES messaging.messages(id) ON DELETE CASCADE,blob_id UNIQUEIDENTIFIER NOT NULL REFERENCES messaging.file_blobs(id),filename NVARCHAR(180) NOT NULL);
CREATE INDEX ix_chat_attachment_message ON messaging.attachments(message_id);
CREATE INDEX ix_chat_attachment_blob ON messaging.attachments(blob_id);
GRANT SELECT,INSERT,UPDATE ON OBJECT::messaging.channels TO uiwms_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON OBJECT::messaging.channel_members TO uiwms_runtime;
GRANT SELECT,INSERT,DELETE ON OBJECT::messaging.messages TO uiwms_runtime;
GRANT SELECT,INSERT,DELETE ON OBJECT::messaging.bookmarks TO uiwms_runtime;
GRANT SELECT,INSERT,DELETE ON OBJECT::messaging.attachments TO uiwms_runtime;
GRANT SELECT,INSERT,DELETE ON OBJECT::messaging.file_blobs TO uiwms_runtime;
GRANT SELECT,UPDATE ON OBJECT::messaging.settings TO uiwms_runtime;
