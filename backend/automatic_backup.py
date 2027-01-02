import os
import sqlite3
import tempfile
from datetime import datetime
from pathlib import Path
from threading import Lock
from typing import Literal


BackupReason = Literal["daily", "before-change", "before-import"]
_backup_lock = Lock()

_local_app_data = os.environ.get("LOCALAPPDATA")
if _local_app_data:
    BACKUP_DIRECTORY = Path(_local_app_data) / "Sablin Finance" / "Backups"
else:
    BACKUP_DIRECTORY = Path.home() / "AppData" / "Local" / "Sablin Finance" / "Backups"


def _check_integrity(path: Path) -> None:
    connection = sqlite3.connect(str(path), timeout=30)
    try:
        result = connection.execute("PRAGMA integrity_check").fetchone()
    finally:
        connection.close()
    if result != ("ok",):
        raise sqlite3.DatabaseError(f"SQLite integrity check failed for {path}")


def create_database_backup(
    reason: BackupReason,
    source_path: Path,
    backup_directory: Path = BACKUP_DIRECTORY,
    now: datetime | None = None,
) -> Path:
    if not source_path.is_file():
        raise FileNotFoundError(f"SQLite database does not exist: {source_path}")

    timestamp = now or datetime.now().astimezone()
    if reason == "daily":
        destination = backup_directory / f"daily-{timestamp:%Y%m%d}.sqlite3"
    else:
        destination = backup_directory / f"{reason}-{timestamp:%Y%m%d-%H%M%S-%f}.sqlite3"

    with _backup_lock:
        backup_directory.mkdir(parents=True, exist_ok=True)
        if destination.exists():
            _check_integrity(destination)
            return destination

        temporary_path: Path | None = None
        try:
            with tempfile.NamedTemporaryFile(
                prefix=f".{destination.stem}-",
                suffix=".tmp",
                dir=backup_directory,
                delete=False,
            ) as temporary_file:
                temporary_path = Path(temporary_file.name)

            source = sqlite3.connect(str(source_path), timeout=30)
            try:
                target = sqlite3.connect(str(temporary_path), timeout=30)
                try:
                    source.backup(target)
                finally:
                    target.close()
            finally:
                source.close()

            _check_integrity(temporary_path)
            os.replace(temporary_path, destination)
            temporary_path = None
            return destination
        finally:
            if temporary_path is not None and temporary_path.exists():
                temporary_path.unlink()
