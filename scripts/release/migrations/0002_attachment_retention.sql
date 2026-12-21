CREATE TABLE IF NOT EXISTS attachment_retention_runs (policy TEXT PRIMARY KEY, cutoff TEXT NOT NULL, last_row INTEGER NOT NULL, upper_row INTEGER NOT NULL, extended INTEGER NOT NULL);
