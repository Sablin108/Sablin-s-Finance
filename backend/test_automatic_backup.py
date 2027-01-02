import sqlite3
import tempfile
import unittest
from contextlib import closing
from datetime import datetime
from pathlib import Path

from automatic_backup import create_database_backup
from database import engine


class AutomaticBackupTests(unittest.TestCase):
    def setUp(self):
        self.temporary_directory = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary_directory.name)
        self.database_path = self.root / "finance.db"
        self.backup_directory = self.root / "backups"
        with closing(sqlite3.connect(self.database_path)) as connection:
            connection.execute("CREATE TABLE goals (name TEXT NOT NULL)")
            connection.execute("INSERT INTO goals (name) VALUES (?)", ("Путешествие",))
            connection.commit()

    def tearDown(self):
        self.temporary_directory.cleanup()

    def test_daily_backup_is_integrity_checked_and_created_only_once(self):
        now = datetime(2027, 1, 2, 12, 0)
        backup_path = create_database_backup(
            "daily",
            self.database_path,
            self.backup_directory,
            now,
        )
        with closing(sqlite3.connect(backup_path)) as connection:
            self.assertEqual(connection.execute("PRAGMA integrity_check").fetchone(), ("ok",))
            self.assertEqual(connection.execute("SELECT name FROM goals").fetchone(), ("Путешествие",))

        with closing(sqlite3.connect(self.database_path)) as connection:
            connection.execute("INSERT INTO goals (name) VALUES (?)", ("Резерв",))
            connection.commit()
        repeated_path = create_database_backup(
            "daily",
            self.database_path,
            self.backup_directory,
            now,
        )

        self.assertEqual(repeated_path, backup_path)
        with closing(sqlite3.connect(repeated_path)) as connection:
            self.assertEqual(connection.execute("SELECT COUNT(*) FROM goals").fetchone(), (1,))

    def test_destructive_change_backups_are_separate_snapshots(self):
        first = create_database_backup(
            "before-change",
            self.database_path,
            self.backup_directory,
            datetime(2027, 1, 2, 12, 0, 0),
        )
        second = create_database_backup(
            "before-change",
            self.database_path,
            self.backup_directory,
            datetime(2027, 1, 2, 12, 0, 1),
        )

        self.assertNotEqual(first, second)
        self.assertTrue(first.is_file())
        self.assertTrue(second.is_file())

    def test_missing_database_does_not_create_backup(self):
        missing_path = self.root / "missing.db"

        with self.assertRaises(FileNotFoundError):
            create_database_backup(
                "daily",
                missing_path,
                self.backup_directory,
                datetime(2027, 1, 2),
            )

        self.assertFalse(self.backup_directory.exists())

    def test_application_database_uses_durable_sqlite_settings(self):
        with engine.connect() as connection:
            self.assertEqual(connection.exec_driver_sql("PRAGMA journal_mode").scalar(), "wal")
            self.assertEqual(connection.exec_driver_sql("PRAGMA synchronous").scalar(), 2)
            self.assertEqual(connection.exec_driver_sql("PRAGMA foreign_keys").scalar(), 1)
