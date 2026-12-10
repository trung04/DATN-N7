import logging
from pathlib import Path
from fastapi.responses import FileResponse
from fastapi import APIRouter, Depends, HTTPException, Request
from app.core.auth import authorize
from app.core.config import env
from app.modules.semantic_search.router import router as semantic_router
from app.modules.recommendation.router import router as recommendation_router
from app.modules.trip_planner.router import router as trip_router
from app.workflows.chat_workflow import ChatWorkflow,UnifiedChatRequest
from app.modules.search_evaluation.router import router as evaluation_router

router=APIRouter()
from app.api.integration import router as integration_router
router.include_router(integration_router)
router.include_router(semantic_router)
router.include_router(recommendation_router)
router.include_router(trip_router)
from app.modules.trip_planner.demo_router import router as demo_trip_router
router.include_router(demo_trip_router)
router.include_router(evaluation_router)
from app.modules.module_evaluation.router import router as module_evaluation_router
router.include_router(module_evaluation_router)
logger=logging.getLogger(__name__)

@router.get('/planner-evaluation',include_in_schema=False)
def module_evaluation_page():
    return FileResponse(Path(__file__).resolve().parents[1]/'static'/'planner-evaluation.html',media_type='text/html',headers={'Cache-Control':'no-store'})

@router.get("/",include_in_schema=False)
@router.get("/demo",include_in_schema=False)
def demo_page():
    return FileResponse(Path(__file__).resolve().parents[1]/"static"/"demo.html",media_type="text/html",
        headers={"Cache-Control":"no-store"})


@router.get('/evaluation',include_in_schema=False)
def evaluation_page():
    return FileResponse(Path(__file__).resolve().parents[1]/'static'/'evaluation.html',
                        media_type='text/html',headers={'Cache-Control':'no-store'})

@router.get("/demo-assets/{filename}", include_in_schema=False)
def demo_asset(filename: str):
    if filename not in {"explore.css", "explore.js", "behavior-demo.js", "recommendation-ui.js", "evaluation.js", "benchmark-results.js", "recommendation-results.js", "evaluation.css", "chat-planner.js", "evaluation-history.js"}:
        raise HTTPException(404, "Không tìm thấy tài nguyên")
    return FileResponse(Path(__file__).resolve().parents[1]/"static"/filename,
                        headers={"Cache-Control":"no-store"})

@router.get("/health")
def health(request: Request):
    model=request.app.state.embedding
    return {"status":"healthy","model":model.model_name,"device":model.device,"dimensions":model.dimensions}

@router.get("/ready")
def ready(request: Request):
    try:request.app.state.qdrant.get_collections()
    except Exception:raise HTTPException(503,"Qdrant chưa sẵn sàng; recommendation có thể dùng local fallback")
    try:
        pending=request.app.state.recommendation.status()['pending_index']
    except ConnectionError:
        raise HTTPException(503,'PostgreSQL chưa sẵn sàng') from None
    return {"status":"ready","pending_index":pending}

@router.get("/qdrant/collection-info")
def collection_info(request: Request):
    try:
        collection=env("QDRANT_COLLECTION_NAME","documents_bge_m3")
        info=request.app.state.qdrant.get_collection(collection)
        return {"collection_name":collection,"status":info.status,"points_count":info.points_count,"vectors":info.config.params.vectors}
    except Exception:
        logger.exception("Không thể lấy thông tin collection")
        raise HTTPException(500,"Không thể lấy thông tin collection từ Qdrant")

@router.post("/api/v1/chat",dependencies=[Depends(authorize)],tags=["Travel assistant"])
def chat(body: UnifiedChatRequest,request: Request):
    import time
    from app.llm.telemetry import capture
    started=time.perf_counter()
    with capture() as events:
        result=ChatWorkflow(request.app.state.recommendation).run(body)
    from .chat_contract import complete_chat_envelope
    result=complete_chat_envelope(result)
    # Technical timing only: no user text, coordinates, credentials or plan IDs.
    logger.info('Chat timing status=%s total_ms=%.0f llm_attempts=%s llm_ms=%.0f stages=%s',
        result.get('status'),(time.perf_counter()-started)*1000,
        sum(e['kind']=='llm_attempt' for e in events),
        sum(e.get('latency_ms',0) for e in events if e['kind']=='llm_response'),
        {e['name']:round(e['latency_ms']) for e in events if e['kind']=='stage'})
    return result

from app.workflows.planner_v2_workflow import PlannerV2Workflow,PlannerV2Request

@router.post('/api/v2/planner/chat',dependencies=[Depends(authorize)],tags=['Experimental itinerary assistant'])
def planner_v2_chat(body:PlannerV2Request,request:Request):
    return PlannerV2Workflow(request.app.state.recommendation).run(body)

@router.get('/planner-v2',include_in_schema=False)
def planner_v2_demo():
    return FileResponse(Path(__file__).resolve().parents[1]/'static'/'planner-v2.html',media_type='text/html',headers={'Cache-Control':'no-store'})

from app.modules.semantic_search.indexing import router as indexing_router
router.include_router(indexing_router)
