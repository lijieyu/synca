"""Only additive, single-statement operations enter a live SQLite database."""
from contextlib import closing
import hashlib
import re
import sqlite3


def expand(database, folder):
    files = sorted(folder.glob('*.sql'))
    if not files:
        return
    with closing(sqlite3.connect(database, timeout=5)) as db, db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('CREATE TABLE IF NOT EXISTS synca_expansions (name TEXT PRIMARY KEY, digest TEXT NOT NULL)')
        for file in files:
            statement = file.read_text().strip()
            digest = hashlib.sha256(statement.encode()).hexdigest()
            previous = db.execute('SELECT digest FROM synca_expansions WHERE name=?', (file.name,)).fetchone()
            if previous:
                if previous[0] != digest:
                    raise ValueError('Never edit a published migration')
                continue
            # No triggers, constraints on existing data, DML or table rebuilds.
            if not (re.fullmatch(r'ALTER TABLE \w+ ADD COLUMN \w+ (?:TEXT|INTEGER|REAL|BLOB)(?: NOT NULL DEFAULT (?:-?\d+|\'\'))?;?', statement, re.I)
                    or re.fullmatch(r'CREATE (?:TABLE (?:IF NOT EXISTS )?\w+|INDEX (?:IF NOT EXISTS )?\w+ ON \w+)\s*\([^;]+\);?', statement, re.I | re.S)):
                raise ValueError('Online migration is not backward compatible: ' + file.name)
            # A new installation can be bootstrapped by the app before its
            # first release. Only accept an identical, plain nullable column.
            addition = re.fullmatch(r'ALTER TABLE (\w+) ADD COLUMN (\w+) (TEXT|INTEGER|REAL|BLOB);?', statement, re.I)
            existing = None
            if addition:
                table, column, kind = addition.groups()
                existing = db.execute(
                    'SELECT type, "notnull", dflt_value, pk, hidden FROM pragma_table_xinfo(?) WHERE name=?',
                    (table, column)).fetchone()
                if existing and existing != (kind.upper(), 0, None, 0, 0):
                    raise ValueError('Existing column has incompatible definition: ' + file.name)
            if not existing:
                db.execute(statement)
            db.execute('INSERT INTO synca_expansions VALUES (?,?)', (file.name, digest))


def backup(source, target):
    with closing(sqlite3.connect(source.as_uri() + '?mode=ro', uri=True)) as db, closing(sqlite3.connect(target)) as copy:
        db.backup(copy, pages=128)
        if copy.execute('PRAGMA quick_check').fetchone() != ('ok',):
            raise ValueError('Invalid SQLite backup')


def schema(dbfile):
    with closing(sqlite3.connect(dbfile)) as db:
        return list(db.execute("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name"))
