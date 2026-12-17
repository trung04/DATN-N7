# Import Excel into web PostgreSQL, AI PostgreSQL and Qdrant

The input sheet is `Địa điểm chung`. Other sheets contain audits, reviews or
subsets and are not appended again. Image URLs are metadata only; images and
reviews are not embedded.

1. Configure the private root `.env`: `WEB_DATABASE_HOST`, `WEB_DATABASE_PORT`,
   `WEB_DATABASE_NAME`, `WEB_DATABASE_USER`, `WEB_DATABASE_PASSWORD`,
   `AI_DATABASE_URL`, `AI_DATABASE_MODE=standalone`, `AI_VECTOR_STORAGE=qdrant`,
   `AI_EMBEDDING_TEXT=description`, `QDRANT_URL`, `QDRANT_API_KEY`,
   `RECOMMENDATION_COLLECTION=documents_bge_m3`, `RECOMMENDATION_VECTOR_NAME=dense`.
2. Validate before applying:

   `python -X utf8 ai/scripts/import_cleaned_dual_catalog.py "PATH_TO_FILE.xlsx"`

3. Import by adding `--apply`. No migrations or DDL are executed. Partner hotels,
   bookings and user records are fingerprinted before/after. Existing imported
   IDs are reused; new IDs are deterministic UUID v4 values. The same canonical
   UUID is used in the web database and `ai_service.place_catalog`. Original Excel
   IDs remain in web `provider_place_id`, `source_record_id` and `id-map.json`.
   Qdrant payload `place_id` is this same UUID; the internal Qdrant point ID is
   deterministically derived by the existing `PlaceVectorRepository.point_id`.
   Existing imported places may be restored and refreshed from the new workbook;
   hotel partner place records are never overwritten.
4. Run `index_description_catalog.py` using the existing AI image and cached
   `BAAI/bge-m3` weights. Pass the generated `places.json`. Use
   `AI_EMBEDDING_TEXT=description`; the model signature becomes
   `BAAI/bge-m3:1024:description-v1`. Names, tags, amenities and image URLs never
   enter the encoder. Whitespace/HTML/control characters are normalized, but
   descriptions are never silently truncated. Vectors are normalized 1024-D
   cosine vectors and stored only in Qdrant. PostgreSQL stores hashes, model
   versions and completion flags, with `place_embeddings.vector=NULL`.
5. The indexing job resumes by matching Qdrant model signatures and content
   hashes, uploads in batches, retries transient upload failures and marks a
   batch indexed only after Qdrant confirms the write. PostgreSQL commits are
   separate across servers: rerun the importer to recover after an interrupted
   dual-database commit; this is not a distributed transaction.
6. Verify with:

   `python -X utf8 ai/scripts/verify_cleaned_dual_catalog.py --require-complete`

Outputs are in ignored `outputs/cleaned-catalog-import/`. Never commit `index.env`,
private environment files or database credentials. Keep the runtime and indexing
worker configured with the same `AI_EMBEDDING_TEXT`; otherwise their model
signatures differ and vectors are deliberately ignored. BM25 continues using its
existing factual text representation independently of the embedding text setting.

Import is based on stable source IDs, not place names: distinct establishments
with the same name are retained. Rows with ambiguous existing source IDs fail
before commit rather than guessing. Missing opening hours, prices, visit durations
and ratings are not invented. Run the scripts from the repository root.
