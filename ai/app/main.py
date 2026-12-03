"""FastAPI application factory and service lifecycle; HTTP routes live in app.api.router."""
import logging
import re
import uuid
from contextlib import asynccontextmanager
from fastapi import FastAPI
from app.core.config import Settings
from app.core.logging import configure_logging
from app.core.exceptions import install_exception_handlers
from app.database.store import create_store
from app.modules.recommendation.service import RecommendationService
from app.modules.semantic_search.image_search import ClipEmbeddingService,ImageSearchService
from app.api.router import router

logger=logging.getLogger(__name__)
REQUEST_ID = re.compile(r"[A-Za-z0-9._:-]{1,128}")

def create_app(*,embedding=None,qdrant=None,db_path=None,store=None,ranking_config=None,clip_embedding=None):
    @asynccontextmanager
    async def lifespan(application):
        configure_logging()
        settings=Settings.from_env()
        owned_qdrant=None
        owned_store=None
        try:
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
            owned_store=store or create_store(settings,sqlite_path=db_path)
            application.state.store=owned_store
            application.state.recommendation=RecommendationService(owned_store,encoder,client,
                settings.recommendation_collection,settings.vector_name,ranking_config)
            from app.guardrails import for_service,PROTOTYPE_HASH
            guard=for_service(application.state.recommendation)
            if guard.calibration.get('model')==encoder.model_name and guard.calibration.get('prototype_hash')==PROTOTYPE_HASH:
                try:guard.warmup()
                except Exception:logger.warning('Guardrail prototype warmup unavailable; uncertain requests remain eligible for LLM')
            yield
        finally:
            if owned_qdrant is not None:owned_qdrant.close()
            if owned_store is not None and owned_store is not store:owned_store.close()
    application=FastAPI(title="AI Embedding & Tourism Recommendation Service",version="2.0.0",lifespan=lifespan)

    @application.middleware("http")
    async def request_identity(request, call_next):
        supplied=request.headers.get("x-request-id","")
        request_id=supplied if REQUEST_ID.fullmatch(supplied) else str(uuid.uuid4())
        request.state.request_id=request_id
        response=await call_next(request)
        response.headers["X-Request-ID"]=request_id
        return response

    application.include_router(router)
    install_exception_handlers(application)
    return application

app=create_app()
