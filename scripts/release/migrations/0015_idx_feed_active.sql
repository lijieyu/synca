CREATE INDEX IF NOT EXISTS idx_feed_active ON messages(user_id,created_at,id)
        WHERE (scratchpad_asset=0 AND is_deleted=0);
