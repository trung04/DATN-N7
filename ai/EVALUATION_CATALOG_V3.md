# Evaluation on the current 7,599-place catalog

The 2026-12-16 run is saved in ignored `outputs/evaluation-v3-7599/`.
Open `Bao_cao_3_module_AI.html` or `KET_QUA_MOI.md`; the ZIP contains cases,
judgments, ranking runs, vector snapshot, metrics and detailed failure records.
No credentials or private `.env` files are packaged.

## Protocol

- Search: 120 queries (25 simple, 25 multi-condition, 25 paraphrase, 15 entity,
  15 noisy, 15 no-evidence). 41 Da Nang / 40 Hoi An / 39 Hue queries.
  Evaluate BM25, BGE Cloud Top-N and BM25+BGE RRF at K=5,10,20.
- Recommendation: 120 profiles, 40 per city, 20 semantic families and 6 cohorts:
  cold start, aligned history, history only, changed preferences, negative
  feedback and multi-interest. 1,052 simulated events, historical identities
  excluded from test candidates. Compare TF-IDF, BGE content, BGE+Rating and
  behavioral Guarded MMR. No hyperparameter tuning on this dataset.
- Search has 103,780 silver judgments; Recommendation has 111,189. Grade 0–3,
  relevant >=2. Fixed independent concept rules assign labels before ranking.
  These are not human gold labels. Denominators are retained for every metric.
- Test/validation families are kept together (96/24 cases). Precision includes
  no-evidence cases; Recall/MRR exclude undefined cases, nDCG excludes zero IDCG.
  The new multi-city results cannot be directly compared to earlier Da Nang-only
  results or earlier metrics using only answerable cases.
- The TF-IDF baseline preserves its factual-field representation; BGE vectors
  use description-v1. This is an implementation comparison, not a same-input
  representation ablation. Baseline cached/offline latency and live ANN latency
  are separately scoped in the report.
- Vector audit found 7,582 valid current-model vectors and 17 missing/wrong-model
  IDs during the run. Index contents were not repaired to improve metrics.
- Chatbot: 120 scenarios / 138 turns, real configured Gemini, current prompts,
  mocked business/routing tools and temporary fixture persistence. The 13 venue
  roles use canonical IDs from the current catalog. Synthetic opening/route
  fixtures isolate orchestration; these are not live route quality measurements.
- First 16 chatbot cases were repeated because the old harness omitted the new
  `timeout_seconds` argument. Both raw phases remain archived; final reports use
  the full corrected segment, not cherry-picked successes. No prompt changes.
- Do not call REVIEW_REQUIRED a complete PASS. Full prose Task Success Rate
  requires human review. Native tool-proposal accuracy is not complete executed
  tool-call accuracy. Faults/provider errors remain visible.
- Planner: 60 controlled problems ×3 algorithms ×3 runtime repeats, with shared
  frozen matrices/candidates. Real venue identities, synthetic hours/travel
  matrices and independently authored reference judgments. Distances/times are
  explicitly not OSRM field measurements. Five design-blocked cases are retained.
- Guardrails: 52 fixed regression/holdout examples, current calibrated thresholds
  unchanged, real BGE API and Gemini spies. No real Gemini calls in this suite.
- RAM is per-process Linux VmHWM; BGE is CPU, model VRAM=0. Cloud RAM is not measured.

## Entry points

`scripts/evaluate_catalog_v3.py --output PATH` creates the snapshot, queries,
profiles and silver labels, evaluates Search/Recommendation and resumes completed
case/method pairs. Run in the existing AI environment with cached BGE weights.

`scripts/evaluate_planner60.py --dataset PATH --output PATH --repeats 3`
runs the updated controlled planner dataset.

`scripts/evaluate_chat120.py --output PATH --resume` accepts
`AI_EVALUATION_PLANNER_DATA` and `AI_EVALUATION_API_URL`; it uses real Gemini and
mocked business tools. Do not run it as a health check.

`scripts/evaluate_guardrails_current.py --output FILE` uses the existing BGE API
and spies. It does not recalibrate thresholds.

`scripts/package_catalog_v3_evaluation.py OUTPUT_FOLDER` packages completed
results; no model/API calls are made by the packaging step.

## Mapbox disabled locally

`VITE_MAPBOX_ENABLED=false` disables the shared frontend Mapbox token hook and
the settings fetch even when the server has a saved token. The flag is baked
into the frontend build. `MAPBOX_ENABLED=false` rejects Mapbox matrix calls
before any network request. `TRIP_ROUTING_PROVIDER=osrm` retains local routing.
No Mapbox credentials/account were revoked or altered on the server.
