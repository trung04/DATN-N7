import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from app.core.config import Settings
from app.database.sqlite import Store
from app.database.store import create_store
from scripts.audit_legacy_store import sqlite_inventory
from scripts.migrate_sqlite_to_postgres import migrate


class StorageBackendTests(unittest.TestCase):
    def test_postgres_requires_database_url(self):
        with patch.dict(os.environ, {"AI_DATABASE_BACKEND": "postgres", "DATABASE_URL": ""}, clear=True):
            with self.assertRaisesRegex(ValueError, "DATABASE_URL"):
                Settings.from_env()

    def test_remote_postgres_requires_service_key(self):
        with patch.dict(os.environ, {
            "AI_DATABASE_BACKEND": "postgres",
            "DATABASE_URL": "postgresql://example.invalid/ai",
            "RECOMMENDATION_API_KEY": "",
        }, clear=True):
            with self.assertRaisesRegex(ValueError, "RECOMMENDATION_API_KEY"):
                Settings.from_env()

    def test_explicit_sqlite_path_keeps_unit_tests_isolated(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "test.sqlite3"
            settings = SimpleNamespace(database_backend="postgres", database_url="unused", db_path="unused")
            store = create_store(settings, sqlite_path=path)
            self.assertIsInstance(store, Store)
            store.ping()
            self.assertTrue(path.exists())

    def test_legacy_audit_and_migration_default_to_read_only(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "legacy.sqlite3"
            store = Store(path)
            with store.connection() as db:
                db.execute(
                    "INSERT INTO places VALUES (?,?,?,?,?,?)",
                    ("place-1", '{"active":true}', "[1,0]", "hash", "fake:2:facts-v2", 1),
                )
            report = sqlite_inventory(path)
            self.assertEqual(report["tables"]["places"]["rows"], 1)
            self.assertEqual(report["places"]["sample_dimensions"]["fake:2:facts-v2"], [2])
            self.assertEqual(migrate(path, None, apply=False), {
                "places": 1,
                "reviews": 0,
                "users": 0,
                "impressions": 0,
                "recommendation_interactions": 0,
            })


if __name__ == "__main__":
    unittest.main()
