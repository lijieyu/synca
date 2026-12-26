CREATE TABLE IF NOT EXISTS text_send_receipts (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        mutation_id TEXT NOT NULL, mutation_hash TEXT NOT NULL,
        message_id TEXT NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
        PRIMARY KEY(user_id,mutation_id)
    );
