from app.core.config import env
"""Trusted-config OSRM/Mapbox/ORS table adapter; estimates are labelled and never replace no-route pairs."""
import json
import math
import time
from urllib.request import urlopen
from urllib.parse import urlsplit
from fastapi import HTTPException
from app.core.geo import distance_km
from .route_cache import (
    current_routing_provider,
    load_cached_pairs,
    route_cache_ttl_seconds,
    route_pair_key,
    save_cached_pairs,
)


class RouteMatrix:
    def __init__(self, store=None):
        self.store = store

    def _osrm_url(self, transport):
        base = env(f"TRIP_OSRM_{transport.upper()}_URL")
        if transport == "driving":
            base = base or env("TRIP_OSRM_URL")
        return (base or "").strip()

    def _build_osrm(self, locations, transport, allow_estimates, explicit_osrm=False):
        base = self._osrm_url(transport)
        if not base:
            if not allow_estimates:
                raise HTTPException(
                    503,
                    {"code": "OSRM_MATRIX_UNAVAILABLE", "message": "Chưa cấu hình máy chủ OSRM cho lộ trình lái xe."},
                )
            return None

        parsed = urlsplit(base)
        if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError("Routing URL phải dùng http hoặc https")

        n = len(locations)
        coordinates = [[p["longitude"], p["latitude"]] for p in locations]
        now = time.time()
        ttl = route_cache_ttl_seconds()
        keys = [
            [route_pair_key("osrm-v1", transport, a, b) if i != j else "" for j, b in enumerate(coordinates)]
            for i, a in enumerate(coordinates)
        ]
        wanted = list({k for row in keys for k in row if k})
        hits = load_cached_pairs(self.store, wanted, now) if self.store is not None else {}
        cached = len(hits)

        missing_indices = sorted({
            idx
            for i in range(n)
            for j in range(n)
            if i != j and keys[i][j] not in hits
            for idx in (i, j)
        })

        if missing_indices:
            profile = {"driving": "driving", "walking": "foot", "cycling": "bike"}[transport]
            subset_coords = ";".join(f"{coordinates[i][0]},{coordinates[i][1]}" for i in missing_indices)
            try:
                with urlopen(
                    f"{base.rstrip('/')}/table/v1/{profile}/{subset_coords}?annotations=duration,distance",
                    timeout=15,
                ) as response:
                    raw = response.read(4_000_001)
                if len(raw) > 4_000_000:
                    raise ValueError("Routing response quá lớn")
                data = json.loads(raw)
                m = len(missing_indices)
                if data.get("code") != "Ok":
                    raise ValueError("Routing provider không trả Ok")
                for key in ("durations", "distances"):
                    matrix = data[key]
                    if len(matrix) != m or any(len(row) != m for row in matrix):
                        raise ValueError("Routing matrix sai kích thước")
                    if any(v is not None and (not math.isfinite(v) or v < 0) for row in matrix for v in row):
                        raise ValueError("Routing matrix không hợp lệ")
                values = []
                expires_at = time.time() + ttl
                for x, i in enumerate(missing_indices):
                    for y, j in enumerate(missing_indices):
                        if i == j or keys[i][j] in hits:
                            continue
                        seconds = data["durations"][x][y]
                        meters = data["distances"][x][y]
                        if seconds is None or meters is None:
                            seconds = meters = None
                        hits[keys[i][j]] = (seconds, meters)
                        values.append((keys[i][j], seconds, meters, expires_at))
                if self.store is not None and values:
                    save_cached_pairs(self.store, values)
            except Exception as exc:
                if not allow_estimates or explicit_osrm:
                    raise HTTPException(
                        503,
                        {"code": "OSRM_MATRIX_UNAVAILABLE", "message": "Không lấy được ma trận đường bộ từ OSRM."},
                    ) from exc
                return None

        return {
            "source": "osrm",
            "estimated": False,
            "transport": transport,
            "minutes": [[0 if i == j else None if hits[keys[i][j]][0] is None else hits[keys[i][j]][0] / 60 for j in range(n)] for i in range(n)],
            "kilometers": [[0 if i == j else None if hits[keys[i][j]][1] is None else hits[keys[i][j]][1] / 1000 for j in range(n)] for i in range(n)],
            "place_ids": [p.get("place_id") for p in locations],
            "cached_pairs": cached,
            "warnings": ["Thời gian đường bộ từ OSRM cục bộ, không bao gồm giao thông thời gian thực."],
        }

# có nhiệm vụ xây dựng ma trận thời gian từ quãng đường di chuyển giữa các địa điểm ứng viên 
    def build(self, locations, transport, allow_estimates=True):
        provider = current_routing_provider() or env("TRIP_ROUTING_PROVIDER", "configured")
        if provider == "mapbox":
            from .mapbox_matrix import MapboxMatrix
            return MapboxMatrix(self.store).build(locations, transport)
        if provider == "osrm":
            if transport in ("walking", "cycling"):
                from .mapbox_matrix import MapboxMatrix
                result = MapboxMatrix(self.store).build(locations, transport)
                warnings = list(result.get("warnings") or [])
                warnings.append("OSRM cục bộ chỉ dùng profile lái xe; đã tự động chuyển sang Mapbox cho phương tiện này.")
                return {**result, "warnings": warnings}
            result = self._build_osrm(locations, transport, allow_estimates, explicit_osrm=True)
            if result is not None:
                return result
        if provider == "ors":
            from .ors_matrix import OrsMatrix
            return OrsMatrix().build(locations, transport)
        if provider == "configured":
            if env("TRIP_ORS_MODE", "auto") == "direct" or (env("TRIP_ORS_MODE", "auto") == "auto" and env("ORS_API_KEY")):
                from .standalone_ors import StandaloneOrs
                return StandaloneOrs().build(locations, transport)
            if self._osrm_url(transport):
                result = self._build_osrm(locations, transport, allow_estimates, explicit_osrm=False)
                if result is not None:
                    return result
                warning = "Routing provider lỗi; dùng ước tính hình học cho toàn bộ ma trận"
            else:
                if not allow_estimates:
                    raise HTTPException(503, "Chưa cấu hình routing đường bộ cho phương tiện này")
                warning = "Chưa có routing đường bộ; khoảng cách/thời gian là ước tính, không xác minh đường đi hoặc giao thông"
        else:
            warning = "Chưa cấu hình routing đường bộ cho phương tiện này"
            if not allow_estimates:
                raise HTTPException(503, warning)

        speed = {"driving": 25.0, "walking": 4.5, "cycling": 12.0}[transport]
        factor = 1.15 if transport == "walking" else 1.3
        distances = [[distance_km(a["latitude"], a["longitude"], b["latitude"], b["longitude"]) * factor for b in locations] for a in locations]
        return {
            "source": "haversine_estimate",
            "estimated": True,
            "transport": transport,
            "minutes": [[v / speed * 60 for v in row] for row in distances],
            "kilometers": distances,
            "assumed_speed_kmh": speed,
            "distance_multiplier": factor,
            "warnings": [warning],
        }
