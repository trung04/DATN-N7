# Shared web/AI PostgreSQL and Qdrant-only vectors

## Intended deployment

The web backend and AI use the same PostgreSQL database. Web business tables
remain in `public`; AI state/catalog/indexing metadata remain in `ai_service`
and `ai_indexing`. The frontend continues to call the backend, never PostgreSQL.

Set `AI_DATABASE_MODE=standalone` to preserve the existing authenticated catalog
sync integration. Sharing a database does not change ownership of these tables.
Set `AI_VECTOR_STORAGE=qdrant` on **every AI process** to read BGE vectors from
Qdrant and write only hashes, model names and indexing status to PostgreSQL.
Auxiliary model vectors are stored in separate Qdrant collections, never in
PostgreSQL. In-memory arrays are still necessary to calculate cosine/MMR scores;
this change does not replace the ranking algorithms with ANN retrieval.

## Current preflight (2026-12-15)

- Target: `100.66.44.84:5433/tourism_ai` is reachable with the supplied account.
- It contains 6,311 active AI catalog places.
- Its `public.places` and `public.users` are legacy AI tables, **not** web entities.
- PostGIS is not installed or available on that PostgreSQL server. The web schema
  requires `places.location` of type `geography`.
- Local Qdrant collection `documents_bge_m3` contains 6,261 place payload IDs.
  None of the 6,311 remote catalog IDs match those payload IDs.
- No database was switched and no PostgreSQL vectors were removed.

## Required cutover order

1. Back up target PostgreSQL, local web PostgreSQL, and the selected Qdrant
   collection. Stop web/AI/indexing writers participating in the cutover.
2. The PostgreSQL server owner must make the matching PostGIS extension binaries
   available, then enable the extension in the target database. A SQL connection
   alone cannot install missing extension files into the server image.
3. Preserve legacy `public` tables in an archive schema; restore compatible web
   schema/data from the authoritative web database. Do not overwrite legacy
   `users` or `places` using a blind restore.
4. Select the Qdrant collection corresponding to the target catalog, or transfer
   its existing PostgreSQL vectors to a new Qdrant collection using canonical
   catalog IDs and verified payloads. This is a data transfer, not re-embedding.
   Do not infer ID mappings by name alone.
5. Verify coverage, dimensions, model tags and vector equality before removal.
   Switch all AI writers to the updated source with `AI_VECTOR_STORAGE=qdrant`.
   Validate search, recommendation and planner against the chosen collection.
6. Remove the vector values from `ai_service.place_embeddings`, auxiliary vector
   tables and archived legacy vectors only after the verified backup and writer
   cutover. Retain indexing metadata columns/rows. Never delete catalog/state.
7. Apply `compose.shared-database.yml` after the existing compose overlays, using
   private environment values below. Do not enable it before steps 1–6.

```env
SHARED_DATABASE_HOST=100.66.44.84
SHARED_DATABASE_PORT=5433
SHARED_DATABASE_NAME=tourism_ai
SHARED_DATABASE_USER=tourism_ai
SHARED_DATABASE_PASSWORD=REPLACE_PRIVATELY
SHARED_AI_DATABASE_URL=postgresql://tourism_ai:URL_ENCODED_PASSWORD@100.66.44.84:5433/tourism_ai?sslmode=disable
AI_VECTOR_STORAGE=qdrant
```

Keep real passwords in ignored environment files. Never commit them. PostgreSQL
transport without TLS here relies on the private Tailscale connection.

## Verification already performed

`python -m pytest tests/test_qdrant_only_vectors.py -q` from `ai/`: 8 passed.
Tests check Qdrant reads, no PostgreSQL fallback, stale/inactive/model-mismatched
vector rejection and auxiliary collection isolation. No Gemini calls or model
downloads are involved. Live read-only preflight is saved locally under
`outputs/shared-database-preflight/verification.json`.
