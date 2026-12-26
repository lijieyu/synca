CREATE TABLE IF NOT EXISTS deadline_model_slots (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, next_at INTEGER NOT NULL
    );
