"""FastAPI application factory and service lifecycle; HTTP routes live in app.api.router."""
import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI
from app.core.config import Settings
from app.core.logging import configure_logging
from app.core.exceptions import install_exception_handlers
from app.database.factory import create_store
from app.modules.recommendation.service import RecommendationService
from app.modules.semantic_search.image_search import ClipEmbeddingService,ImageSearchService
from app.api.router import router

logger=logging.getLogger(__name__)

def create_app(*,embedding=None,qdrant=None,db_path=None,ranking_config=None,clip_embedding=None):
    @asynccontextmanager
    async def lifespan(application):
        configure_logging()
        settings=Settings.from_env()
        owned_qdrant=None
        store=None
        try:
            store=create_store(db_path)
            if embedding is None:
                from app.modules.semantic_search.embedding_service import EmbeddingService
                encoder=EmbeddingService()
            else:encoder=embedding
            if qdrant is None:
                from app.database.qdrant import QdrantService
                owned_qdrant=QdrantService()
                client=owned_qdrant.client
            else:client=qdrant
            application.state.settings=settings
            application.state.embedding=encoder
            application.state.qdrant=client
            application.state.image_search=ImageSearchService(clip_embedding or ClipEmbeddingService(),client)
            try:application.state.image_search.ensure_collection()
            except Exception:logger.warning("Image collection pending; image API will retry initialization",exc_info=True)
            application.state.recommendation=RecommendationService(store,encoder,client,
                settings.recommendation_collection,settings.vector_name,ranking_config)
            from app.guardrails import for_service,PROTOTYPE_HASH
            guard=for_service(application.state.recommendation)
            if guard.calibration.get('model')==encoder.model_name and guard.calibration.get('prototype_hash')==PROTOTYPE_HASH:
                try:guard.warmup()
                except Exception:logger.warning('Guardrail prototype warmup unavailable; uncertain requests remain eligible for LLM')
            yield
        finally:
            if store is not None and hasattr(store,'close'):store.close()
            if owned_qdrant is not None:owned_qdrant.close()
    application=FastAPI(title="AI Embedding & Tourism Recommendation Service",version="2.0.0",lifespan=lifespan)
    application.include_router(router)
    install_exception_handlers(application)
    return application

app=create_app()
