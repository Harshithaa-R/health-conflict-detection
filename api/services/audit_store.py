import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parents[2]
AUDIT_LOG = Path(os.environ.get(
    "AUDIT_LOG_PATH", str(PROJECT_ROOT / "data" / "processed" / "audit_log.csv")
))
AUDIT_COLUMNS = [
    "patient_id",
    "name",
    "district",
    "conflict_types",
    "resolution_method",
    "resolved_by",
    "resolved_at",
    "reason",
    "manual_overrides",
]


def _database_path() -> Path:
    configured = Path(
        os.environ.get(
            "AUDIT_DATABASE_PATH",
            os.environ.get("AUTH_DATABASE_PATH", "data/auth.sqlite3"),
        )
    )
    return configured if configured.is_absolute() else PROJECT_ROOT / configured


def _connect() -> sqlite3.Connection:
    path = _database_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path, timeout=15)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA busy_timeout = 15000")
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


@contextmanager
def _database():
    connection = _connect()
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def _record_values(record: dict[str, Any]) -> tuple[str, ...]:
    values = []
    for column in AUDIT_COLUMNS:
        value = record.get(column, "")
        if value is None or pd.isna(value):
            value = ""
        if not isinstance(value, str):
            value = str(value)
        values.append(value)
    values[0] = str(record["patient_id"])
    return tuple(values)


def init_audit_store() -> None:
    with _database() as connection:
        connection.execute("PRAGMA journal_mode = WAL")
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS review_audit (
                audit_id INTEGER PRIMARY KEY AUTOINCREMENT,
                patient_id TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL DEFAULT '',
                district TEXT NOT NULL DEFAULT '',
                conflict_types TEXT NOT NULL DEFAULT '',
                resolution_method TEXT NOT NULL DEFAULT '',
                resolved_by TEXT NOT NULL DEFAULT '',
                resolved_at TEXT NOT NULL DEFAULT '',
                reason TEXT NOT NULL DEFAULT '',
                manual_overrides TEXT NOT NULL DEFAULT '{}'
            );
            CREATE INDEX IF NOT EXISTS review_audit_resolved_at_idx
                ON review_audit(resolved_at);
            CREATE TABLE IF NOT EXISTS audit_migrations (
                source_path TEXT PRIMARY KEY,
                imported_at TEXT NOT NULL,
                imported_rows INTEGER NOT NULL
            );
            """
        )

        source_path = AUDIT_LOG.resolve()
        if not source_path.is_file():
            return
        migration_key = str(source_path)
        already_imported = connection.execute(
            "SELECT 1 FROM audit_migrations WHERE source_path = ?",
            (migration_key,),
        ).fetchone()
        if already_imported:
            return

        legacy = pd.read_csv(source_path, dtype={"patient_id": str})
        imported = 0
        for record in legacy.to_dict(orient="records"):
            normalized = {column: record.get(column, "") for column in AUDIT_COLUMNS}
            if not normalized["manual_overrides"]:
                normalized["manual_overrides"] = "{}"
            connection.execute(
                """
                INSERT OR IGNORE INTO review_audit (
                    patient_id, name, district, conflict_types, resolution_method,
                    resolved_by, resolved_at, reason, manual_overrides
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                _record_values(normalized),
            )
            imported += connection.execute("SELECT changes()").fetchone()[0]
        connection.execute(
            """
            INSERT INTO audit_migrations (source_path, imported_at, imported_rows)
            VALUES (?, ?, ?)
            """,
            (migration_key, datetime.now(timezone.utc).isoformat(), imported),
        )


def read_audit_log() -> pd.DataFrame:
    with _database() as connection:
        rows = connection.execute(
            """
            SELECT patient_id, name, district, conflict_types, resolution_method,
                   resolved_by, resolved_at, reason, manual_overrides
            FROM review_audit ORDER BY audit_id
            """
        ).fetchall()
    return pd.DataFrame([dict(row) for row in rows], columns=AUDIT_COLUMNS)


def audit_store_ready() -> bool:
    with _database() as connection:
        table = connection.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'review_audit'"
        ).fetchone()
    return table is not None


def resolved_patient_ids() -> set[str]:
    with _database() as connection:
        rows = connection.execute(
            "SELECT patient_id FROM review_audit"
        ).fetchall()
    return {str(row["patient_id"]) for row in rows}


def append_resolution(record: dict[str, Any]) -> None:
    values = _record_values(record)
    try:
        with _database() as connection:
            connection.execute("BEGIN IMMEDIATE")
            connection.execute(
                """
                INSERT INTO review_audit (
                    patient_id, name, district, conflict_types, resolution_method,
                    resolved_by, resolved_at, reason, manual_overrides
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                values,
            )
    except sqlite3.IntegrityError as error:
        if "review_audit.patient_id" in str(error):
            raise ValueError("This conflict has already been reviewed") from error
        raise


def decode_manual_overrides(value: Any) -> dict[str, Any]:
    if not isinstance(value, str) or not value:
        return {}
    parsed = json.loads(value)
    if not isinstance(parsed, dict):
        raise ValueError("Stored manual overrides must be a JSON object")
    return {str(key): number for key, number in parsed.items()}
