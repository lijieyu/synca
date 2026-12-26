CREATE INDEX IF NOT EXISTS idx_storage_active ON messages(user_id,file_size)
        WHERE (is_deleted=0 AND attachment_purged!=1 AND type IN ('image','file'));
