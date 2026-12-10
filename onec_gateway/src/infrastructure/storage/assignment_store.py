import sqlite3
from contextlib import contextmanager
from pathlib import Path

from src.schemas.events import Assignment, Confirmation


class Conflict(Exception):
    pass


class AssignmentStore:
    def __init__(self, path: str):
        self.path = path

    @contextmanager
    def connect(self):
        connection = sqlite3.connect(self.path, timeout=1)
        try:
            with connection:
                yield connection
        finally:
            connection.close()

    def start(self):
        Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute('''CREATE TABLE IF NOT EXISTS assignments (
                id TEXT PRIMARY KEY, payload TEXT NOT NULL, delivered INTEGER NOT NULL DEFAULT 0,
                confirmation TEXT, confirmation_id TEXT UNIQUE)''')

    def accept(self, event: Assignment) -> bool:
        value = event.model_dump_json(exclude_none=True)
        with self.connect() as db:
            db.execute("INSERT OR IGNORE INTO assignments(id, payload) VALUES (?, ?)", (str(event.externalId), value))
            row = db.execute("SELECT payload, delivered FROM assignments WHERE id=?", (str(event.externalId),)).fetchone()
            if row[0] != value:
                raise Conflict("assignment already exists with different data")
            return bool(row[1])

    def delivered(self, external_id: str):
        with self.connect() as db:
            db.execute("UPDATE assignments SET delivered=1 WHERE id=?", (external_id,))

    def get(self, external_id: str) -> tuple[Assignment, Confirmation | None] | None:
        with self.connect() as db:
            row = db.execute("SELECT payload, confirmation FROM assignments WHERE id=?", (external_id,)).fetchone()
        if row is None:
            return None
        return Assignment.model_validate_json(row[0]), Confirmation.model_validate_json(row[1]) if row[1] else None

    def confirm(self, event: Confirmation):
        value = event.model_dump_json()
        with self.connect() as db:
            try:
                cursor = db.execute(
                    "UPDATE assignments SET confirmation=?, confirmation_id=? WHERE id=? AND confirmation IS NULL",
                    (value, event.confirmationId, str(event.externalId)),
                )
            except sqlite3.IntegrityError:
                raise Conflict("confirmation id already belongs to another assignment") from None
            if cursor.rowcount == 0:
                row = db.execute("SELECT confirmation FROM assignments WHERE id=?", (str(event.externalId),)).fetchone()
                if row is None:
                    raise KeyError(str(event.externalId))
                if row[0] != value:
                    raise Conflict("signed confirmation cannot be changed")
