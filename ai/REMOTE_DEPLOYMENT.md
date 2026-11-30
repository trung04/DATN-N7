# Remote AI deployment

The AI stack is deployed independently from the web stack. The web backend is
the only application client; browsers never call the AI endpoint directly.

## Ownership

- Web PostgreSQL remains the source of truth for business POIs and saved itineraries.
- AI PostgreSQL stores the AI catalog mirror and AI-owned user state.
- Qdrant stores rebuildable vector indexes.
- `route_matrix_cache.sqlite3` remains a temporary ORS cache until the routing
  provider migration is implemented.

The initial PostgreSQL migration reserves `index_jobs`, sync checkpoint, and
`routing_cache` tables for those follow-ups. Automatic catalog jobs and the
PostgreSQL route-cache adapter are not active runtime paths yet.

## Windows Docker Desktop now, Linux later

Copy `ai/.env.example` to `ai/.env`, replace every placeholder, then run from
the repository root:

```powershell
docker compose --env-file ai/.env -f ai/compose.ai.yml up -d --build
docker compose --env-file ai/.env -f ai/compose.ai.yml ps
```

The same Compose file is portable to Linux Docker Engine. Named volumes keep
AI PostgreSQL, Qdrant, the routing cache and model downloads outside the
containers.

## Private endpoint

The default bind is `127.0.0.1`. Publish it through Tailscale Serve or another
authenticated private tunnel and set the web server's `AI_BASE_URL` to that
stable HTTPS endpoint. If the tunnel requires a non-loopback bind, set
`AI_BIND_HOST` explicitly to the intended private interface; never expose
PostgreSQL or Qdrant.

Use the same high-entropy value for `RECOMMENDATION_API_KEY` on the AI server
and `AI_API_KEY` on the web server. Rotate it by updating both deployments.

## Deliberately deferred catalog synchronization

Automatic polling/outbox synchronization is not implemented in this change.
Until that follow-up is completed, use the existing explicit catalog sync
command and verify `/ready` plus `/api/v1/recommendation/status` after import.

Required follow-up before treating remote indexing as automatic:

1. add an idempotent catalog checkpoint;
2. pull changes by `catalogVersion` or deliver a transactional outbox event;
3. enqueue stale POIs for background indexing;
4. handle delete/inactive tombstones;
5. reconcile AI PostgreSQL and Qdrant against Web PostgreSQL.

## Legacy data

Do not mount or mutate the old SQLite/Qdrant volumes during the initial deploy.
Audit a snapshot first. Reuse vectors only when model, dimension, document
version and content hash match.

For a seed whose source IDs differ from the UUIDs in Web PostgreSQL, first build
a read-only, one-to-one canonical mapping. The reconciliation command defaults
to a dry run and refuses unresolved or many-to-one matches:

```powershell
python scripts/reconcile_seed_catalog.py C:\path\seed.zip `
  --web-env-file ..\.env --output data\import\catalog-id-map.json
# Repeat with --apply only after reviewing the counts.
```

Import the copied SQLite snapshot with canonical Web UUIDs. Keep imported rows
pending until Qdrant has been rebuilt and reconciled:

```powershell
docker compose --env-file .env -f compose.ai.yml run --rm -T `
  -v "${PWD}\data\import:/import:ro" ai `
  python -m scripts.migrate_sqlite_to_postgres `
  /import/ai-seed/seed-data/recommendation.sqlite3 `
  --place-id-map /import/catalog-id-map.json --reuse-place-vectors `
  --mark-pending-index --batch-size 250 --apply

docker compose --env-file .env -f compose.ai.yml run --rm -T ai `
  python -m scripts.rebuild_qdrant_from_postgres --batch-size 100
```

The Qdrant rebuild reuses audited vectors, generates point IDs from canonical
Web UUIDs, verifies the complete point-ID set, and only then marks PostgreSQL
rows indexed. It does not re-embed unchanged documents.
