from app.core.timing import measure
"""Place indexing and the current content-based + Bayesian rating service."""
import hashlib
import json
import logging
import threading


from app.core.config import RankingConfig
from app.core.vectors import normalize
from app.modules.semantic_search.vector_repository import PlaceVectorRepository
from .content_rating import recommend_content_rating
from .eligibility import ELIGIBILITY_VERSION
from .embedding_document import document_version, embedding_document
from .schemas import PlaceData

logger = logging.getLogger(__name__)
RANKING_VERSION = "explicit-content-rating-guarded-mmr-v4"


class RecommendationService:
    def __init__(self, store, embedding, qdrant, collection="documents_bge_m3", vector_name="dense", config=None):
        self.store, self.embedding = store, embedding
        self.config = config or RankingConfig.from_env()
        self.content = PlaceVectorRepository(qdrant, embedding, collection, vector_name)
        self.model = f"{embedding.model_name}:{embedding.dimensions}:{document_version()}"
        self.remote_retrieval = False
        from app.core.config import env
        if env('AI_VECTOR_STORAGE', 'postgres') == 'qdrant':
            from app.database.postgres import PostgresStore
            from app.database.qdrant_vectors import QdrantVectors
            if not isinstance(store, PostgresStore):
                raise ValueError('Qdrant-only vector storage requires a production PostgreSQL store')
            store.vector_storage = QdrantVectors(self.content, self.model)
            self.remote_retrieval = hasattr(store,'places_by_ids')
        signature = self.model + ELIGIBILITY_VERSION + RANKING_VERSION + json.dumps(self.config.__dict__, sort_keys=True)
        self.version = "content-rating-v1-" + hashlib.sha256(signature.encode()).hexdigest()[:10]
        self.lock = threading.RLock()

    def _text(self, place):
        return embedding_document(place, getattr(self.embedding, "max_text_length", 8000))

    def upsert_places(self, places, *, return_embeddings=False, timings=None):
        results = []
        with self.lock:
            for item in places:
                place = (self.store.indexing_place(item) if hasattr(self.store,'indexing_place') else
                         json.loads(self.store.place(item.place_id)['data']) if hasattr(self.store,'save_place_embedding')
                         else item.model_dump(mode='json'))
                place_id = place['place_id']
                with measure(timings, "PREPROCESS"):
                    text = self._text(place)
                digest = hashlib.sha256((self.model + text).encode()).hexdigest()
                with self.store.connection() as db:
                    old = db.execute("SELECT vector,content_hash,model FROM places WHERE id=?", (place_id,)).fetchone()
                if getattr(self.store, 'vector_storage', None) and old:
                    loaded = self.store.vector_storage.hydrate([{'id':place_id,'vector':None,
                        'content_hash':old[1],'model':old[2],'indexed':1}])[0]
                    old = (loaded['vector'],old[1],old[2])
                reused = bool(old and old[1] == digest and old[2] == self.model and old[0])
                if reused:
                    vector = json.loads(old[0])
                else:
                    with measure(timings, "EMBEDDING"):
                        value = normalize(self.embedding.embed_text(text))
                    if value is None or len(value) != self.embedding.dimensions:
                        raise ValueError("Model trả embedding rỗng hoặc sai số chiều")
                    vector = value.tolist()
                if hasattr(self.store, 'save_place_embedding'):
                    self.store.save_place_embedding(place_id, place, vector, digest, self.model)
                else:
                    with self.store.connection() as db:
                        db.execute("""INSERT INTO places VALUES (?,?,?,?,?,0) ON CONFLICT(id) DO UPDATE SET
                            data=excluded.data,vector=excluded.vector,content_hash=excluded.content_hash,model=excluded.model,indexed=0""",
                            (place_id, json.dumps(place, ensure_ascii=False), json.dumps(vector), digest, self.model))
                indexed = True
                try:
                    with measure(timings, "QDRANT_WRITE"):
                        self.content.upsert(place, vector, self.model)
                except Exception:
                    logger.exception("Qdrant indexing pending for %s", item.place_id)
                    indexed = False
                else:
                    if hasattr(self.store, 'mark_place_indexed'):
                        self.store.mark_place_indexed(place_id)
                    else:
                        with self.store.connection() as db:
                            db.execute("UPDATE places SET indexed=1 WHERE id=?", (place_id,))
                result = {"place_id": place_id, "indexed": indexed}
                if return_embeddings:
                    result.update({"point_id": self.content.point_id(place_id),
                        "model": self.embedding.model_name, "dimensions": self.embedding.dimensions,
                        "collection": self.content.collection, "vector_name": self.content.vector_name,
                        "embedding": vector, "content_hash": digest, "reused_embedding": reused})
                results.append(result)
        return {"saved": len(results), "pending_index": sum(not x["indexed"] for x in results), "items": results}

    def upsert_reviews(self, reviews):
        with self.lock:
            self.store.save_reviews(reviews)
        return {"saved_reviews": len(reviews), "places": {"saved": 0, "pending_index": 0, "items": []},
                "note": "Reviews stored separately; factual place vectors are unchanged"}

    def reindex(self, limit=100):
        rows = [r for r in self.store.places() if not r["indexed"] or r["model"] != self.model or not r["content_hash"]]
        return self.upsert_places([PlaceData.model_validate_json(r["data"]) for r in rows[:limit]])

    def _vector(self, row):
        if not row["vector"] or row["model"] != self.model or not row["content_hash"]:
            return None
        vector = normalize(json.loads(row["vector"]))
        return vector if vector is not None and vector.shape == (self.embedding.dimensions,) else None

    def recommend(self, request, *, now=None, log=True):
        if request.infer_place_type and not request.place_type and request.query:
            from app.modules.semantic_search.text_utils import folded,negative_before,TYPES
            import re
            text=folded(request.query)
            matches=[kind for kind,aliases in TYPES.items() if any(
                (match:=re.search(r'\b'+re.escape(alias)+r'\b',text)) and
                not negative_before(text,match.start()) for alias in aliases)]
            if len(matches)==1:
                request=request.model_copy(update={'place_type':matches[0]})
        with self.lock:
            return recommend_content_rating(self, request, now=now, log=log)

    def status(self):
        if hasattr(self.store,'catalog_counts'):
            count,pending=self.store.catalog_counts(self.model)
        else:
            rows = self.store.places()
            count=len(rows)
            pending=sum(not r['indexed'] or r['model']!=self.model or not r['content_hash'] for r in rows)
        total = self.config.content_weight + self.config.quality_weight
        return {"collection": self.content.collection, "vector_name": self.content.vector_name,
                "document_version": document_version(), "reviews_in_place_vector": False,
                "places": count, "pending_index": pending,
                "embedding_model": self.model, "model_version": self.version, "mode": "content_rating",
                "supported_modes": ["content_rating", "personalized_mmr"],
                "ranking_config": {"content_weight": self.config.content_weight / total,
                                   "quality_weight": self.config.quality_weight / total,
                                   "prior_strength": self.config.prior_strength,
                                   "candidate_limit": self.config.candidate_limit,
                                   "max_interest_groups": self.config.max_interest_groups}}
