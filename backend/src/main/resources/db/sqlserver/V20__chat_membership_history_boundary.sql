-- IDs give an exact boundary even when joining and sending share a millisecond.
ALTER TABLE messaging.channel_members ADD joined_after_message_id BIGINT NOT NULL CONSTRAINT df_chat_join_boundary DEFAULT 0;
