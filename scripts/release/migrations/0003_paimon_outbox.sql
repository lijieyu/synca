CREATE TABLE IF NOT EXISTS paimon_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN ('task.created','task.updated','feedback.created')),
    occurred_at TEXT NOT NULL,
    message_id TEXT REFERENCES messages(id) ON DELETE CASCADE,
    feedback_id TEXT UNIQUE REFERENCES feedbacks(id) ON DELETE CASCADE,
    revision TEXT,
    state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','sending','accepted','failed','cancelled')),
    attempts INTEGER NOT NULL DEFAULT 0,
    due_at INTEGER,
    finished_at INTEGER,
    reason TEXT CHECK (reason IN ('delivery_failed','lease_expired','inactive')),
    UNIQUE(message_id, revision),
    CHECK ((event_type='feedback.created' AND feedback_id IS NOT NULL AND message_id IS NULL AND revision IS NULL)
        OR (event_type!='feedback.created' AND message_id IS NOT NULL AND feedback_id IS NULL AND revision IS NOT NULL))
);
