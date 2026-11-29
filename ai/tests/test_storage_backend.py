import json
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
from scripts.migrate_sqlite_to_postgres import migrate, remap_rows
from scripts.reconcile_seed_catalog import reconcile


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

    def test_reconcile_uses_type_category_for_same_name_and_coordinates(self):
        seed = [
            {"place_id": "old-hotel", "name": "Shared", "latitude": 16.1,
             "longitude": 108.2, "place_type": "Hotel"},
            {"place_id": "old-food", "name": "Shared", "latitude": 16.1,
             "longitude": 108.2, "place_type": "Restaurant"},
        ]
        web = [
            {"id": "web-food", "name": "Shared", "latitude": 16.1,
             "longitude": 108.2, "categories": ["Nhà hàng"]},
            {"id": "web-hotel", "name": "Shared", "latitude": 16.1,
             "longitude": 108.2, "categories": ["Khách sạn"]},
        ]

        mapping, methods = reconcile(seed, web)

        self.assertEqual(mapping, {"old-hotel": "web-hotel", "old-food": "web-food"})
        self.assertEqual(methods, {"name_coordinates_type_category": 2})

    def test_remap_marks_place_pending_and_updates_review_reference(self):
        place = [["old", '{"place_id":"old","name":"A"}', "[1,0]", "hash", "model", 1]]
        review = [["r1", "old", '{"place_id":"old","rating":5}']]

        mapped_place = remap_rows("places", place, {"old": "canonical"},
                                  mark_pending_index=True)
        mapped_review = remap_rows("reviews", review, {"old": "canonical"},
                                   mark_pending_index=True)

        self.assertEqual(mapped_place[0][0], "canonical")
        self.assertEqual(json.loads(mapped_place[0][1])["place_id"], "canonical")
        self.assertEqual(mapped_place[0][5], 0)
        self.assertEqual(mapped_review[0][1], "canonical")
        self.assertEqual(json.loads(mapped_review[0][2])["place_id"], "canonical")

        pending_without_mapping = remap_rows(
            "places", place, None, mark_pending_index=True)
        self.assertEqual(pending_without_mapping[0][0], "old")
        self.assertEqual(pending_without_mapping[0][5], 0)

    def test_migration_rejects_mapping_for_a_different_snapshot(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "legacy.sqlite3"
            store = Store(path)
            with store.connection() as db:
                db.execute(
                    "INSERT INTO places VALUES (?,?,?,?,?,?)",
                    ("source", '{"place_id":"source"}', "[1,0]", "hash", "model", 1),
                )

            with self.assertRaisesRegex(ValueError, "Mapping/source ID mismatch"):
                migrate(path, None, apply=False, mapping={
                    "different": "11111111-1111-4111-8111-111111111111",
                })


if __name__ == "__main__":
    unittest.main()
