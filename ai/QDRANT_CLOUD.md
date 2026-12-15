# Qdrant Cloud

The service accepts local Qdrant or a Cloud HTTPS endpoint. The only shared
Qdrant client is created in `app/database/qdrant.py`; the Cloud Database API key
is passed to that client and is never exposed to the frontend.

1. Create a cluster at https://cloud.qdrant.io/ and copy its exact HTTPS endpoint.
2. In that cluster's API Keys section, create a **Database API key** with the
   permissions needed for upsert and payload indexes. A Cloud Management Key
   does not authenticate database requests.
3. Put the following into the ignored root `.env` for `compose.ai.local.yml`,
   or `ai/.env` for the separate `ai/compose.ai.yml` deployment:

```env
QDRANT_URL=https://YOUR_CLUSTER_ENDPOINT:6333
QDRANT_API_KEY=REPLACE_PRIVATELY
QDRANT_COLLECTION_NAME=documents_bge_m3
RECOMMENDATION_COLLECTION=documents_bge_m3
RECOMMENDATION_VECTOR_NAME=dense
```

4. Transfer existing points and payloads to Cloud before switching the running
   service. Preserve canonical place IDs, named vector configuration (`dense`,
   1024 dimensions, cosine for current BGE-M3), model tags and metadata. Existing
   vectors can be copied without calling BGE-M3 again. Preserve the local volume
   until counts, IDs and example search/recommendation results are verified.
5. Recreate only the AI container with the selected compose stack after filling
   the Cloud settings. Do not delete PostgreSQL vectors merely because Cloud is
   reachable; all current AI writers must support Qdrant-only storage first.

## Catalog consistency gate

Read [SHARED_DATABASE.md](SHARED_DATABASE.md) before selecting which vectors to
transfer. The latest read-only check found 6,311 active catalog IDs in the remote
PostgreSQL database and 6,261 IDs in local Qdrant, with zero exact ID matches.
Uploading the local collection alone does not resolve that mismatch. Use the
collection matching the authoritative catalog, or copy the catalog's existing
vectors with verified IDs into a new collection. Do not remap by names alone.

## Migration completed on 2026-12-15

The configured Cloud cluster received `documents_bge_m3` (6,261 points),
`tourism_places_v1` (2,144 points), and `tourism_images_clip_v1` (empty).
The transfer preserved and read back every ID, payload and vector, and recreated
payload indexes. No embedding model was called and no source data was deleted.
These collections may overlap; counts are not a count of unique tourist places.

`ai/scripts/copy_qdrant_to_cloud.py --apply` performs the transfer and rejects
populated destination collections to prevent overwriting. Without `--apply`, it
only checks source/target collections. It must not be rerun against the populated
Cloud collections without a separately planned migration.

The running local AI container was switched using an image derived from its
previous runtime, changing only Qdrant connection support and Cloud settings.
Database credentials, service keys and model/data mounts were preserved.
Private runtime overrides and the migration verification report are stored under
`outputs/qdrant-cloud-migration/`, protected by a local `.gitignore`.
Future source builds use the Cloud URL/key from the ignored env file via Compose.
The remote shared PostgreSQL cutover is still a separate, incomplete task.

Official setup: https://qdrant.tech/documentation/cloud/getting-started/
