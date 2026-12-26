"""Offline schema and old-writer compatibility checks for the 1.3.1 patch."""
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
import sqlite3
import unittest

from release.expand import expand, schema

MIGRATIONS = Path(__file__).parent/'release'/'migrations'


class ExpandReviewFixes(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name)/'app.db'
        self.folder = self.path.parent/'new'
        self.folder.mkdir()
        for file in sorted(MIGRATIONS.glob('*.sql')):
            if file.name[:4] >= '0005':
                (self.folder/file.name).write_bytes(file.read_bytes())
        with closing(sqlite3.connect(self.path)) as db, db:
            db.executescript("""
            CREATE TABLE users (id TEXT PRIMARY KEY);
            CREATE TABLE messages (id TEXT PRIMARY KEY, user_id TEXT, created_at TEXT, file_size INTEGER,
                is_deleted INTEGER, attachment_purged INTEGER, type TEXT, scratchpad_asset INTEGER);
            CREATE TABLE sessions (token TEXT PRIMARY KEY, created_at TEXT);
            CREATE TABLE device_push_tokens (token TEXT PRIMARY KEY);
            INSERT INTO users VALUES('u');
            INSERT INTO messages (id, user_id) VALUES('m','u');
            INSERT INTO sessions VALUES('old','2026-12-27');
            """)

    def test_previous_release_can_still_write_and_retry_is_stable(self):
        expand(self.path, self.folder)
        expected = schema(self.path)
        expand(self.path, self.folder)
        self.assertEqual(expected, schema(self.path))
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("INSERT INTO sessions(token,created_at) VALUES('new','2026-12-27')")
            db.execute("INSERT INTO device_push_tokens(token) VALUES('push')")
            self.assertEqual(db.execute("SELECT count(*) FROM sessions WHERE revocation_hash IS NULL").fetchone(), (2,))
            self.assertEqual(db.execute("SELECT session_ref FROM device_push_tokens").fetchone(), (None,))
            db.execute("INSERT INTO text_send_receipts(user_id,mutation_id,mutation_hash,message_id) VALUES('u','k','h','m')")
            db.execute("DELETE FROM messages WHERE id='m'")
            self.assertEqual(db.execute("SELECT count(*) FROM text_send_receipts").fetchone(), (0,))
            self.assertEqual(db.execute("SELECT count(*) FROM deadline_jobs").fetchone(), (0,))
            self.assertEqual(db.execute("SELECT count(*) FROM deadline_model_slots").fetchone(), (0,))

    def test_independently_bootstrapped_database(self):
        with closing(sqlite3.connect(self.path)) as db:
            db.execute('ALTER TABLE sessions ADD COLUMN revocation_hash TEXT')
            db.execute('ALTER TABLE device_push_tokens ADD COLUMN session_ref TEXT')
        expand(self.path, self.folder)
        self.assertTrue(any(row[1] == 'sessions_revocation' for row in schema(self.path)))

    def test_reject_changes_to_applied_migrations(self):
        expand(self.path, self.folder)
        before = schema(self.path)
        first = min(self.folder.glob('*.sql'))
        first.write_text('ALTER TABLE users ADD COLUMN unexpected INTEGER')
        with self.assertRaisesRegex(ValueError, 'published migration'):
            expand(self.path, self.folder)
        self.assertEqual(before, schema(self.path))

    def test_reject_incompatible_column_or_dml(self):
        with closing(sqlite3.connect(self.path)) as db:
            db.execute('ALTER TABLE sessions ADD COLUMN revocation_hash INTEGER')
        before = schema(self.path)
        with self.assertRaises(ValueError):
            expand(self.path, self.folder)
        self.assertEqual(before, schema(self.path))
        extra = self.folder/'0000.sql'
        extra.write_text("UPDATE sessions SET token = 'no'")
        with self.assertRaises(ValueError):
            expand(self.path, self.folder)


if __name__ == '__main__':
    unittest.main()
