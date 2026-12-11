import io
import json
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from app.database.sqlite import Store
from app.modules.trip_planner.itinerary_optimizer import PlanningEngine
from app.modules.trip_planner.mapbox_matrix import MapboxMatrix
from app.modules.trip_planner.route_cache import (
    DEFAULT_ROUTE_CACHE_TTL_SECONDS,
    route_cache_ttl_seconds,
    routing_provider_scope,
)
from app.modules.trip_planner.route_matrix import RouteMatrix
from app.modules.trip_planner.schemas import TripRequest


class OsrmRoutingAndCacheTests(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.store = Store(str(Path(self.tmpdir.name) / "test.sqlite3"))

    def tearDown(self):
        self.tmpdir.cleanup()

    def _points(self, count=2):
        return [
            {"place_id": f"p{i}", "latitude": 16.0 + i * 0.01, "longitude": 108.2 + i * 0.01}
            for i in range(count)
        ]

    def test_default_cache_ttl_is_30_days(self):
        with patch.dict(os.environ, {"TRIP_ROUTE_CACHE_TTL_SECONDS": "", "ORS_CACHE_TTL_SECONDS": ""}):
            self.assertEqual(route_cache_ttl_seconds(), DEFAULT_ROUTE_CACHE_TTL_SECONDS)
            self.assertEqual(route_cache_ttl_seconds(), 2592000)

    def test_osrm_driving_uses_osrm_and_caches_for_30_days(self):
        payload = {"code": "Ok", "durations": [[0, 300], [320, 0]], "distances": [[0, 2500], [2600, 0]]}
        before = time.time()
        with (
            patch.dict(os.environ, {"TRIP_ROUTING_PROVIDER": "osrm", "TRIP_OSRM_URL": "http://osrm:5000", "TRIP_OSRM_DRIVING_URL": ""}),
            patch("app.modules.trip_planner.route_matrix.urlopen", return_value=io.BytesIO(json.dumps(payload).encode())) as http,
        ):
            first = RouteMatrix(self.store).build(self._points(2), "driving", allow_estimates=False)
            second = RouteMatrix(self.store).build(self._points(2), "driving", allow_estimates=False)

        self.assertEqual(http.call_count, 1)
        self.assertEqual(first["source"], "osrm")
        self.assertEqual(first["cached_pairs"], 0)
        self.assertEqual(second["source"], "osrm")
        self.assertEqual(second["cached_pairs"], 2)
        self.assertAlmostEqual(second["minutes"][0][1], 5.0)
        self.assertAlmostEqual(second["kilometers"][0][1], 2.5)
        with self.store.connection() as db:
            rows = db.execute("SELECT expires_at FROM route_pairs").fetchall()
        self.assertEqual(len(rows), 2)
        for row in rows:
            self.assertGreaterEqual(row[0], before + 2592000 - 5)

    def test_osrm_walking_and_cycling_fallback_to_mapbox(self):
        fake_mapbox = {
            "source": "mapbox",
            "estimated": False,
            "transport": "walking",
            "minutes": [[0, 12], [12, 0]],
            "kilometers": [[0, 1.0], [1.0, 0]],
            "warnings": ["Mapbox warning"],
        }
        with (
            patch.dict(os.environ, {"TRIP_ROUTING_PROVIDER": "osrm", "TRIP_OSRM_URL": "http://osrm:5000"}),
            patch.object(MapboxMatrix, "build", return_value=fake_mapbox) as mb,
            patch("app.modules.trip_planner.route_matrix.urlopen") as osrm_http,
        ):
            walk = RouteMatrix(self.store).build(self._points(2), "walking", allow_estimates=False)
            cycle = RouteMatrix(self.store).build(self._points(2), "cycling", allow_estimates=False)

        self.assertEqual(walk["source"], "mapbox")
        self.assertEqual(cycle["source"], "mapbox")
        self.assertEqual(mb.call_count, 2)
        osrm_http.assert_not_called()
        self.assertTrue(any("Mapbox" in w for w in walk["warnings"]))

    def test_request_scope_overrides_stored_draft_provider(self):
        class StubRec:
            store = self.store

        engine = PlanningEngine(StubRec())
        candidates = [{"place": p} for p in self._points(2)]
        old_draft_req = TripRequest(user_id="u1", city="Đà Nẵng", start_date="2099-12-15", days=1, routing_provider="mapbox", transport="driving")
        payload = {"code": "Ok", "durations": [[0, 180], [180, 0]], "distances": [[0, 1500], [1500, 0]]}

        with (
            patch.dict(os.environ, {"TRIP_ROUTING_PROVIDER": "mapbox", "TRIP_OSRM_URL": "http://osrm:5000"}),
            patch("app.modules.trip_planner.route_matrix.urlopen", return_value=io.BytesIO(json.dumps(payload).encode())),
            patch.object(MapboxMatrix, "build") as mb,
            routing_provider_scope("osrm"),
        ):
            matrix, _ = engine.prepare(old_draft_req, candidates)

        self.assertEqual(matrix["source"], "osrm")
        mb.assert_not_called()


if __name__ == "__main__":
    unittest.main()
