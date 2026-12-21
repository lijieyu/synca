CREATE INDEX IF NOT EXISTS idx_users_registered ON users(created_at DESC, id DESC);
