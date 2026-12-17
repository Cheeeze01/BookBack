"""Private, append-only tester dialogue log and offline CSV export.

This database has no HTTP route. It lives under STARBOOK_DATA_DIR alongside
the existing account database, so a mounted /data volume retains it.
"""
import argparse
import csv
import sqlite3
from datetime import datetime, timezone
from pathlib import Path


class ConversationLogs:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.execute('''CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY,
                turn_id TEXT NOT NULL,
                position INTEGER NOT NULL,
                user_id TEXT NOT NULL,
                book_id TEXT NOT NULL,
                chapter INTEGER NOT NULL,
                scope TEXT NOT NULL,
                recorded_at TEXT NOT NULL,
                role TEXT NOT NULL,
                name TEXT NOT NULL,
                content TEXT NOT NULL
            )''')
            db.execute('CREATE INDEX IF NOT EXISTS messages_user_turn ON messages(user_id, turn_id, position)')

    def connect(self):
        return sqlite3.connect(self.path, timeout=10)

    def record(self, *, turn_id, user_id, book_id, chapter, scope, question, replies):
        now = datetime.now(timezone.utc).isoformat(timespec='seconds')
        rows = [(turn_id, 0, user_id, book_id, chapter, scope, now, 'user', '사용자', question)]
        rows.extend((turn_id, i, user_id, book_id, chapter, scope, now,
                     reply['role'], reply['name'], reply['content'])
                    for i, reply in enumerate(replies, 1))
        with self.connect() as db:
            db.executemany('''INSERT INTO messages
                (turn_id, position, user_id, book_id, chapter, scope, recorded_at, role, name, content)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)''', rows)


def export_csv(db_path, output):
    """Export exact text as UTF-8 with BOM for Korean Excel installations."""
    fields = ('turn_id', 'position', 'user_id', 'book_id', 'chapter', 'scope',
              'recorded_at', 'role', 'name', 'content')
    with sqlite3.connect(f'file:{Path(db_path).resolve()}?mode=ro', uri=True) as db:
        with open(output, 'w', encoding='utf-8-sig', newline='') as file:
            writer = csv.writer(file)
            writer.writerow(fields)
            writer.writerows(db.execute('SELECT '+','.join(fields)+' FROM messages ORDER BY id'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Export private Bookbag tester dialogue as CSV')
    parser.add_argument('--db', required=True, help='Path to tester-conversations.sqlite3')
    parser.add_argument('--output', required=True, help='CSV output file path')
    args = parser.parse_args()
    export_csv(args.db, args.output)
