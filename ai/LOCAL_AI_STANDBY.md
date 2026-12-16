# Local AI PostgreSQL standby

This optional standby runs on the user's machine, not on the web server or remote
AI database host. Compose service: `ai-backup-db`, database/user: `tourism_ai`,
local port: `5434`, persistent Docker volume: `datn-n7_ai_backup_pgdata`.
The password is private `AI_BACKUP_DB_PASSWORD` in root `.env`.

Start the database with:

```powershell
docker compose -f compose.yml -f compose.ai.local.yml -f compose.ai-backup.yml up -d --no-deps ai-backup-db
```

AI runtime settings:

```dotenv
AI_DATABASE_MODE=standalone
AI_DATABASE_URL=postgresql://USER:PASSWORD@REMOTE_HOST:5433/tourism_ai?sslmode=disable
AI_DATABASE_FALLBACK_URL=postgresql://tourism_ai:PASSWORD@ai-backup-db:5432/tourism_ai?sslmode=disable
AI_DATABASE_CONNECT_TIMEOUT=3
AI_VECTOR_STORAGE=qdrant
AI_EMBEDDING_TEXT=description
```

On startup, the factory probes the primary for up to three seconds. For a network
outage only, it verifies local `ai_service.standby_control` and selects the local
database. Authentication/schema errors are not silently hidden by failover.
Every store created by that process, including route-cache stores, uses the same
selected database. It never retries an application transaction on another DB.

**No automatic failback or live replication.** If a running process loses its
database connection, the current operation fails safely. Restart AI to select a
verified standby. If the remote database returns, reconcile local conversations,
drafts and interactions before restarting onto the remote database; otherwise
new local state would disappear from the user's view.

## Initial recovery on 2026-12-16

The remote TCP port 5433 was inaccessible. The local standby was recovered from:

- The existing remote schema dump (17 public, 20 ai_service, 3 ai_indexing tables).
  A local-only standby verification table was added in ai_service.
- The verified current import artifacts: 7,599 places and corresponding
  description-v1 indexing metadata, using exactly the same IDs and descriptions.
- Zero PostgreSQL vectors. Existing vectors remain in Qdrant Cloud; no indexing
  or model download was performed.

The schema dump contained unsupported `pg_attver` column statistics options;
only these options were removed for stock PostgreSQL 17 compatibility. Tables,
columns, constraints and functions were retained. The obsolete catalog/data from
before the user's reset was deliberately not restored.

Recent remote conversations, profiles and histories **could not be copied** while
the primary was unavailable. This is not a claim of a byte-for-byte current remote
snapshot. Current catalog and vector metadata were compared across all 7,599 IDs.

## Full refresh when the remote database is available

`scripts/sync_ai_standby.py` reads a repeatable-read, read-only remote snapshot and
writes only to the exact local database `127.0.0.1:5434/tourism_ai`. It checks schema
compatibility and copies all application/migration tables plus sequence values.
It refuses to overwrite local conversations unless `--replace-local-state` is
explicitly supplied. It never writes to the remote database or Qdrant.

```powershell
python ai/scripts/sync_ai_standby.py
# Stop the local AI service and reconcile/export local state before applying:
python ai/scripts/sync_ai_standby.py --apply
```

Private host connection URL: ignored `outputs/ai-local-backup/local.env`.
Do not commit that file or root `.env`. No remote server configuration changed.
