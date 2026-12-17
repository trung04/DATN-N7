# Qdrant Cloud Top-N retrieval

Production enables this path when `AI_DATABASE_MODE=standalone` and
`AI_VECTOR_STORAGE=qdrant`. The existing API request/response fields remain.

## Execution

1. BGE-M3 encodes the current query or preference profile locally.
2. Qdrant performs cosine nearest-neighbor retrieval with model, active status,
   city, place type, category, rating and geographic filters when applicable.
   Query responses contain IDs/scores and indexing hashes, **not vectors**.
3. PostgreSQL returns authoritative metadata using only those IDs. Active status,
   filters and model/hash freshness are validated again.
4. Recommendation fetches vectors only for its bounded candidate pool and the
   user's interacted places. Existing content scoring, Bayesian Rating and
   guarded MMR then rerank that pool.
5. Trip Planner reuses these candidates. Explicit required/selected places are
   loaded separately, so ANN cannot silently omit a mandatory place. Validators
   read metadata only for the actual scheduled IDs.

Semantic search returns `retrieval=qdrant_topn_bge`. Hybrid returns
`retrieval=qdrant_bge_bm25_rrf`; BM25 still scores its compact cached text corpus
locally and fuses its ranked list with Qdrant's dense ranked list using RRF,
`c=60`. The text cache contains no image arrays or vectors and expires after
30 seconds. Pure BGE search does not read the lexical corpus.

Recommendation returns `retrieval=qdrant_topn`. `REC_CANDIDATE_LIMIT` controls its
semantic retrieval budget (default 500, distributed across unique profile
queries), plus up to 100 rating candidates. With no profile, SQL selects a
bounded quality pool. The Bayesian prior is computed by SQL aggregation over
active catalog ratings, grouped by city/place type; it is no longer calculated
from a downloaded catalog or from the ANN shortlist.

The old local exact implementations remain available for explicit offline test
fixtures; cloud mode never falls back to downloading all vectors when Qdrant
fails. The standalone store's generic `places()` compatibility method returns
cached metadata only in Qdrant mode. New hot paths use `places_by_ids()` instead.

## Compatibility and limits

- Backend search validation accepts both the old local Hybrid retrieval label
  and the new Cloud Hybrid label, preserving pagination and ID validation.
- PostgreSQL and Qdrant IDs, description-only vector signatures, and the existing
  embeddings are unchanged. No reindexing or database migration is needed.
- Semantic search's internal ANN pool is bounded between 100 and 2,000, based on
  requested K/offset. Hybrid unions it with the lexical shortlist. Its `total`
  describes the returned candidate union after filtering, not an exhaustive
  global semantic-match count.
- Hard filters are never relaxed to fill K. Very restrictive post-filters may
  return fewer results. ANN/Top-N ranking is not the previous exhaustive exact
  search; earlier offline retrieval metrics must not be presented as measurements
  of this new serving path without reevaluation.
- Small city/name dictionaries support requirement extraction without reading
  every place's full JSON or vector. Saved-plan validation remains authoritative.

## Verification (2026-12-16)

- 40 search/recommendation regression tests passed before adding two further
  planner-specific Top-N checks. All 7 Top-N contract checks passed, including
  no full-catalog vector scan, no dense-search lexical read, filters, required
  places, positive/negative behavior and cloud failures.
- SQL helpers passed against an isolated disposable local PostgreSQL database:
  compact documents, city/name dictionaries, bounded ID lookup, server-side
  priors, category case handling and excluded IDs. The test database was removed.
- Four runtime backend contract checks passed: legacy/cloud modes accepted,
  unknown mode and malformed pagination rejected.
- Broader planner tests retain old failures expecting mandatory departure dates
  or mandatory optional questions. These were reproduced on unmodified HEAD;
  their assertions were not weakened to report success.
- A full backend build/lint could not run with the installed runtime dependencies:
  Nest CLI, oxlint and Jest type declarations are missing. The changed TypeScript
  contract was transpiled and exercised successfully with Node assertions.
- Evidence is saved locally in `outputs/cleaned-catalog-import/`:
  `topn-regression.log`, `topn-contract-tests.log`, `topn-planner-tests.log`,
  `planner-baseline-check.log`, `planner-baseline-adaptive.log`,
  `backend-topn-build.log`, `backend-topn-typecheck.log`, `backend-topn-lint.log`.
- Live before/after latency measurement is **pending**. The database host
  `100.66.44.84:5433` went offline during the check. No new latency or quality
  result is claimed. Production processes have not been restarted onto this
  code while the database is unavailable, as requested.

The reproducible isolated real-service profiler is
`scripts/profile_planner_latency.py`. It records exclusive and inclusive times
separately; nested timings must not be added together. After the AI database is
online, start the updated AI code, deploy the matching backend contract, run the
same cold/warm scenario and compare PostgreSQL/catalog reads, Qdrant vector
retrieval batches, candidate counts and end-to-end latency with the saved baseline.
