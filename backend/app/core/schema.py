"""Small, safe schema guard for local SQLite databases.

The project does not ship a general migration system yet. During development, SQLite
databases with an outdated schema are backed up before create_all() builds a fresh schema.
PostgreSQL receives the project-owner column upgrade needed by account-based access.
"""
import logging
import sqlite3
from pathlib import Path

from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine, make_url

logger = logging.getLogger(__name__)

EXPECTED_COLUMNS: dict[str, set[str]] = {
    "projects": {
        "id", "owner_id", "name", "status", "error", "checklist", "context_approved",
        "created_at", "updated_at",
    },
    "users": {"id", "name", "email", "password_hash", "role", "is_active", "created_at"},
    "project_access": {"user_id", "project_id"},
    "documents": {"id", "project_id", "version", "filename", "path", "stats", "warnings",
                  "checklist", "created_at"},
    "sections": {
        "id", "project_id", "document_id", "parent_id", "number", "title", "text", "level",
        "position", "is_leaf", "role", "source", "extra_instructions", "lineage",
    },
    "links": {"id", "project_id", "source_id", "target_id", "kind", "score", "reason", "enabled"},
    "glossary_terms": {"id", "project_id", "term", "definition", "kind", "source_section_id"},
    "context_packs": {"id", "project_id", "section_id", "prompt", "data", "created_at"},
    "backlog_items": {
        "id", "project_id", "key", "kind", "parent_item_id", "source_section_id",
        "source_sections", "title", "body", "status", "confidence", "questions",
    },
    "questions": {
        "id", "project_id", "section_id", "text", "answer", "status", "priority", "created_at",
    },
    "generation_traces": {
        "id", "project_id", "section_id", "prompt", "response_json", "links",
        "global_context_ids", "duration_ms", "attempts", "status", "error", "items_created",
    },
    "run_events": {"id", "project_id", "ts", "stage", "type", "message", "data"},
    "review_events": {"id", "project_id", "item_id", "action", "before", "after", "by", "at"},
}


def sqlite_database_path(database_url: str) -> Path | None:
    url = make_url(database_url)
    if url.get_backend_name() != "sqlite":
        return None
    database = url.database
    if not database or database == ":memory:":
        return None
    return Path(database)


def _table_columns(connection: sqlite3.Connection, table: str) -> set[str]:
    rows = connection.execute(f'PRAGMA table_info("{table}")').fetchall()
    return {row[1] for row in rows}


def sqlite_schema_is_outdated(path: Path) -> bool:
    connection = sqlite3.connect(str(path))
    try:
        for table, expected in EXPECTED_COLUMNS.items():
            existing = _table_columns(connection, table)
            if existing and not expected.issubset(existing):
                missing = sorted(expected - existing)
                logger.warning("SQLite table %s is missing columns: %s", table, ", ".join(missing))
                return True
        return False
    finally:
        connection.close()


def prepare_sqlite_schema(database_url: str) -> Path | None:
    """Back up a stale local SQLite DB so create_all() can recreate the schema.

    Returns the backup path when the file was replaced, otherwise None.
    """
    path = sqlite_database_path(database_url)
    if path is None or not path.exists():
        return None
    if not sqlite_schema_is_outdated(path):
        return None

    backup = path.with_name(path.name + ".bak")
    if backup.exists():
        backup.unlink()
    path.replace(backup)
    for suffix in ("-wal", "-shm"):
        sidecar = Path(str(path) + suffix)
        if sidecar.exists():
            sidecar.unlink()

    logger.warning("Old SQLite schema moved to %s; a fresh dev database will be created", backup)
    return backup


def ensure_postgres_project_owner_column(engine: Engine) -> None:
    if engine.dialect.name != "postgresql":
        return
    inspector = inspect(engine)
    if "projects" not in inspector.get_table_names():
        return
    columns = {column["name"] for column in inspector.get_columns("projects")}
    if "owner_id" in columns:
        return
    with engine.begin() as connection:
        connection.execute(
            text("ALTER TABLE projects ADD COLUMN owner_id VARCHAR(32) REFERENCES users(id)")
        )
        connection.execute(
            text("CREATE INDEX IF NOT EXISTS ix_projects_owner_id ON projects (owner_id)")
        )
