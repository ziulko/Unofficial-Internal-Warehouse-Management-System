-- Keep historical blobs and attachment ownership unchanged. Register a canonical
-- blob only after the application has compared its physical bytes with an upload.
CREATE TABLE messaging.file_contents (
    sha256 CHAR(64) NOT NULL,
    byte_size BIGINT NOT NULL CHECK(byte_size BETWEEN 1 AND 10485760),
    blob_id UNIQUEIDENTIFIER NOT NULL UNIQUE
        REFERENCES messaging.file_blobs(id) ON DELETE CASCADE,
    PRIMARY KEY (sha256, byte_size)
);
CREATE INDEX ix_chat_blob_content ON messaging.file_blobs(sha256, byte_size) INCLUDE(created_at);
GRANT SELECT, INSERT, DELETE ON OBJECT::messaging.file_contents TO uiwms_runtime;
