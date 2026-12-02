CREATE TABLE messaging.channels (
    id BIGINT IDENTITY PRIMARY KEY,
    name NVARCHAR(160) NOT NULL,
    channel_type VARCHAR(12) NOT NULL CHECK (channel_type IN ('COMPANY', 'DEPARTMENT', 'PRIVATE')),
    department_id BIGINT NULL REFERENCES org.departments(id),
    created_by BIGINT NOT NULL REFERENCES iam.users(id),
    created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    archived_at DATETIME2(3) NULL,
    CHECK ((channel_type = 'DEPARTMENT' AND department_id IS NOT NULL) OR
           (channel_type IN ('COMPANY', 'PRIVATE') AND department_id IS NULL))
);
CREATE INDEX ix_channels_department ON messaging.channels(department_id, channel_type);
CREATE TABLE messaging.channel_members (
    channel_id BIGINT NOT NULL REFERENCES messaging.channels(id),
    user_id BIGINT NOT NULL REFERENCES iam.users(id),
    is_moderator BIT NOT NULL DEFAULT 0,
    joined_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    PRIMARY KEY (channel_id, user_id)
);
CREATE INDEX ix_channel_member_user ON messaging.channel_members(user_id, channel_id);
CREATE TABLE messaging.messages (
    id BIGINT IDENTITY PRIMARY KEY,
    channel_id BIGINT NOT NULL REFERENCES messaging.channels(id),
    sender_id BIGINT NOT NULL REFERENCES iam.users(id),
    body NVARCHAR(4000) NOT NULL CHECK (LEN(LTRIM(RTRIM(body))) > 0),
    created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    edited_at DATETIME2(3) NULL,
    deleted_at DATETIME2(3) NULL,
    version ROWVERSION
);
CREATE INDEX ix_channel_message_page ON messaging.messages(channel_id, id DESC);
CREATE TABLE workspace.dashboard_layouts (
    user_id BIGINT PRIMARY KEY REFERENCES iam.users(id),
    schema_version INT NOT NULL DEFAULT 1 CHECK (schema_version > 0),
    layout_json NVARCHAR(MAX) NOT NULL CHECK (ISJSON(layout_json) = 1),
    updated_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    version ROWVERSION
);
CREATE TABLE workspace.notifications (
    id BIGINT IDENTITY PRIMARY KEY,
    created_by BIGINT NOT NULL REFERENCES iam.users(id),
    title NVARCHAR(200) NOT NULL,
    body NVARCHAR(4000) NOT NULL,
    created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
);
-- Resolve company/department broadcasts into recipients at send time.
CREATE TABLE workspace.notification_recipients (
    notification_id BIGINT NOT NULL REFERENCES workspace.notifications(id),
    user_id BIGINT NOT NULL REFERENCES iam.users(id),
    read_at DATETIME2(3) NULL,
    PRIMARY KEY (notification_id, user_id)
);
CREATE INDEX ix_notification_inbox ON workspace.notification_recipients(user_id, read_at, notification_id);
CREATE TABLE workspace.calendar_events (
    id BIGINT IDENTITY PRIMARY KEY,
    department_id BIGINT NULL REFERENCES org.departments(id),
    created_by BIGINT NOT NULL REFERENCES iam.users(id),
    title NVARCHAR(200) NOT NULL,
    description NVARCHAR(2000) NULL,
    starts_at DATETIME2(3) NOT NULL,
    ends_at DATETIME2(3) NOT NULL,
    version ROWVERSION,
    CHECK (ends_at > starts_at)
);
CREATE INDEX ix_events_department_time ON workspace.calendar_events(department_id, starts_at);
CREATE TABLE audit.events (
    id BIGINT IDENTITY PRIMARY KEY,
    actor_user_id BIGINT NULL REFERENCES iam.users(id),
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(100) NOT NULL,
    entity_id NVARCHAR(100) NULL,
    correlation_id UNIQUEIDENTIFIER NULL,
    details_json NVARCHAR(MAX) NULL CHECK (details_json IS NULL OR ISJSON(details_json) = 1),
    occurred_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE INDEX ix_audit_entity ON audit.events(entity_type, entity_id, occurred_at);
CREATE INDEX ix_audit_actor ON audit.events(actor_user_id, occurred_at);
