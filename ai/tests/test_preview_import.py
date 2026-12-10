import os
import unittest
from datetime import date, timedelta
from unittest.mock import patch
from tests import test_recommendation as fixtures


class PreviewImportTests(unittest.TestCase):
    seed = fixtures.APITests.seed

    def setUp(self):
        fixtures.APITests.setUp(self)
        self.routing_env = patch.dict(
            os.environ,
            {
                "TRIP_OSRM_URL": "",
                "TRIP_OSRM_DRIVING_URL": "",
                "TRIP_OSRM_WALKING_URL": "",
                "TRIP_OSRM_CYCLING_URL": "",
            },
        )
        self.routing_env.start()

    def tearDown(self):
        self.routing_env.stop()
        fixtures.APITests.tearDown(self)

    def test_import_snapshot_and_replan_single_day_via_chat(self):
        self.seed(
            fixtures.place("p1", name="Bảo tàng Chăm", categories=["Bảo tàng"], latitude=16.060, longitude=108.223, duration_minutes=60),
            fixtures.place("p2", name="Cầu Rồng", categories=["Điểm tham quan"], latitude=16.061, longitude=108.227, duration_minutes=60),
            fixtures.place("p3", name="Bãi biển Mỹ Khê", categories=["Biển"], latitude=16.059, longitude=108.247, duration_minutes=90),
            fixtures.place("p4", name="Chùa Linh Ứng", categories=["Văn hóa"], latitude=16.100, longitude=108.277, duration_minutes=75),
        )

        d1 = (date.today() + timedelta(days=30)).isoformat()
        d2 = (date.today() + timedelta(days=31)).isoformat()
        imported = self.client.post(
            "/api/v1/trips/previews/import",
            json={
                "user_id": "u-import",
                "city": "Đà Nẵng",
                "start_date": d1,
                "days": 2,
                "party_size": 2,
                "preferences": ["biển", "văn hóa"],
                "day_plans": [
                    {
                        "day": 1,
                        "date": d1,
                        "activities": [
                            {"place_id": "p1", "start_time": f"{d1}T09:00:00+07:00", "end_time": f"{d1}T10:30:00+07:00", "notes": ["Ghé bảo tàng"]},
                            {"place_id": "p2", "start_time": f"{d1}T11:00:00+07:00", "end_time": f"{d1}T12:00:00+07:00", "notes": []},
                        ],
                    },
                    {
                        "day": 2,
                        "date": d2,
                        "activities": [
                            {"place_id": "p3", "start_time": f"{d2}T09:00:00+07:00", "end_time": f"{d2}T10:30:00+07:00", "notes": []},
                        ],
                    },
                ],
            },
        )
        self.assertEqual(imported.status_code, 200, imported.text)
        body = imported.json()
        self.assertEqual(body["version"], 1)
        self.assertTrue(body["result"]["preview_only"])
        self.assertFalse(body["result"]["saved"])
        draft_id = body["draft_id"]

        # Chat removes p1 on Day 1 -> Day 2 stays untouched and version increments
        chat_res = self.client.post(
            "/api/v1/chat",
            json={
                "user_id": "u-import",
                "intent": "trip_planning",
                "preview_only": True,
                "draft_id": draft_id,
                "expected_version": 1,
                "message": "Bỏ Bảo tàng Chăm ở ngày 1",
                "use_llm": False,
            },
        )
        self.assertEqual(chat_res.status_code, 200, chat_res.text)
        chat_body = chat_res.json()
        self.assertEqual(chat_body["status"], "preview_updated")
        self.assertIsNotNone(chat_body["trip"])
        self.assertEqual(chat_body["trip"]["version"], 2)
        day1_ids = [a["place_id"] for a in chat_body["trip"]["days"][0]["activities"]]
        day2_ids = [a["place_id"] for a in chat_body["trip"]["days"][1]["activities"]]
        self.assertNotIn("p1", day1_ids)
        self.assertIn("p2", day1_ids)
        self.assertEqual(day2_ids, ["p3"])

    def test_import_empty_snapshot_returns_422(self):
        d1 = (date.today() + timedelta(days=30)).isoformat()
        res = self.client.post(
            "/api/v1/trips/previews/import",
            json={
                "user_id": "u-import",
                "city": "Đà Nẵng",
                "start_date": d1,
                "days": 1,
                "party_size": 2,
                "day_plans": [{"day": 1, "date": d1, "activities": []}],
            },
        )
        self.assertEqual(res.status_code, 422, res.text)
