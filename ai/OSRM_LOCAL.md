# Local OSRM: Hue, Da Nang and Hoi An

## Scope

The car graph is extracted from public OpenStreetMap data with bounding box
`106.7,15.3,108.8,17.1` (west,south,east,north). This is a regional rectangle,
not exact administrative boundaries. It includes nearby connecting roads so
routes between Hue, Da Nang and Hoi An are not cut at city borders.
The rest of Vietnam is not included in the routing graph. The upstream Vietnam
PBF is downloaded only as the source for clipping.

Source: https://download.geofabrik.de/asia/vietnam/
OpenStreetMap attribution: https://www.openstreetmap.org/copyright
Extraction: https://docs.osmcode.org/osmium/latest/osmium-extract.html
OSRM pipeline: https://github.com/Project-OSRM/osrm-backend#using-docker

## Prepare once

From the repository root in PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File ai/scripts/prepare_osrm_local.ps1
```

The script downloads OSM, renumbers road-node IDs locally while preserving their
references to reduce extraction memory, clips with `complete_ways`, and runs `osrm-extract`
with the car profile, `osrm-partition`, and `osrm-customize` (MLD).
It uses at most two preprocessing threads and a 2 GiB container memory limit.
An existing prepared graph is not overwritten. Data under `ai/data/` is ignored
by Git. Graph files and `osrm-routed` must use the same OSRM image version.

## Start

Apply `compose.osrm.local.yml` last in the existing Compose stack. It adds the
OSRM service and sets the AI provider to `osrm` with `http://osrm:5000`.
OSRM binds to host `127.0.0.1:5000`; it is not exposed publicly. Keep the existing
private runtime override if needed to preserve the current database/key settings.

```env
TRIP_ROUTING_PROVIDER=osrm
TRIP_OSRM_URL=http://osrm:5000
TRIP_OSRM_DRIVING_URL=http://osrm:5000
TRIP_ROUTE_CACHE_TTL_SECONDS=2592000
```

For Python running outside Docker, use `http://127.0.0.1:5000` instead.
The AI adapter converts OSRM seconds/meters to minutes/kilometers and stores
directed route pairs in PostgreSQL. It does not change place content, embeddings,
Qdrant Cloud, Gemini, or the scheduling algorithm.

The chat questionnaire and itinerary toolbar no longer ask users to choose a
transport mode. The UI resets a legacy saved map-profile selection to `driving`.
Chat prompts do not proactively ask for transport; `transport` remains in API
schemas for compatibility and explicitly supplied constraints are still retained.

## Limitations

- This graph supports driving only. Do not reuse it as pedestrian/cycling data.
  The current AI code falls back to Mapbox for those transports, requiring a
  working Mapbox token. That token currently returns 401 and needs replacement
  if walking/cycling are required.
- OSRM uses road-network profiles, not real-time traffic or guaranteed arrival
  times. Missing/unreachable road segments must remain unavailable, not invented.
- This changes AI routing only; Mapbox map display and web backend routing are
  separate integrations.

## Verified local deployment (2026-12-15)

- Regional PBF: 25,094,121 bytes; OSRM server approximately 134 MiB RAM after queries.
- Three-city Table API, AI adapter (`source=osrm`, `estimated=false`) and directed
  PostgreSQL cache verified. A repeated three-point matrix returned six cache hits.
- A temporary two-day Da Nang preview completed with 22 activities using OSRM,
  in 19.47 seconds, without calling Gemini. Only that temporary preview was removed.
- Four existing OSRM/cache unit tests passed. Real travel times do not include
  live traffic and are not guaranteed arrival times.
- Qdrant Cloud and PostgreSQL connections were preserved; no POI re-embedding.

Current local runtime command (private override remains on this machine):

```powershell
docker compose -f compose.yml -f compose.ai.local.yml -f outputs/osrm-local/runtime.override.json -f compose.osrm.local.yml up -d --no-deps --no-build osrm ai
```

To verify the deployed matrix and cache again:

```powershell
python ai/scripts/check_osrm_local.py --ai-base http://127.0.0.1:9002
```
