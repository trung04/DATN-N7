"""Isolated real-service cold/warm profiling; never changes production routing.

Uses configured PostgreSQL/Qdrant/Gemini/OSRM and creates preview-only test plans.
Trace files contain timings and method names, never prompts, keys or SQL values.
Run in the existing AI container with PYTHONPATH=/app.
"""
import argparse
import asyncio
from collections import defaultdict
from contextlib import contextmanager
from contextvars import ContextVar
from functools import wraps
import json
from pathlib import Path
import re
import time
import uuid

trace=ContextVar('latency_trace',default=None)
stack=ContextVar('latency_stack',default=())


@contextmanager
def span(name):
    events=trace.get()
    if events is None:
        yield;return
    parents=stack.get();idx=len(events)
    event={'name':name,'parent':parents[-1] if parents else None,'ms':0}
    events.append(event);token=stack.set((*parents,idx));tick=time.perf_counter()
    try:yield
    finally:
        event['ms']=(time.perf_counter()-tick)*1000
        stack.reset(token)


def wrap(obj,name,label=None):
    original=getattr(obj,name)
    @wraps(original)
    def measured(*args,**kwargs):
        with span(label or name):return original(*args,**kwargs)
    setattr(obj,name,measured)


def install(rec):
    import psycopg
    from app.database.postgres import Connection,Cursor
    from app.database.standalone_postgres import StandalonePostgresStore
    from app.llm.client import GeminiClient
    from app.modules.trip_planner.candidate_generator import CandidateGenerator
    from app.modules.trip_planner.itinerary_optimizer import PlanningEngine
    from app.modules.trip_planner.requirement_extractor import RequirementExtractor
    from app.modules.trip_planner.route_matrix import RouteMatrix
    wrap(psycopg,'connect','postgres.connect')
    original=StandalonePostgresStore.connection
    @contextmanager
    def connection(self,_connection=original):
        with span('postgres.session'):
            with _connection(self) as db:yield db
    StandalonePostgresStore.connection=connection
    original_execute=Connection.execute
    def execute(self,query,params=()):
        op=query.split()[0].lower() if query.strip() else 'empty'
        match=re.search(r'\b(?:FROM|INTO|UPDATE)\s+([a-z_][a-z0-9_.]*)',query,re.I)
        table=match.group(1) if match else 'other'
        with span('postgres.sql.'+op+'.'+table):return original_execute(self,query,params)
    Connection.execute=execute
    for name in ('fetchone','fetchall'):wrap(Cursor,name,'postgres.'+name)
    for name in ('places','place','place_display_metadata','preferences','interactions'):
        wrap(rec.store,name,'store.'+name)
    for name in ('catalog_cities','catalog_names','search_documents','quality_candidates','rating_priors'):
        if hasattr(rec.store,name):wrap(rec.store,name,'store.'+name)
    if hasattr(rec.store,'places_by_ids'):wrap(rec.store,'places_by_ids','store.places_by_ids')
    wrap(rec.store.vector_storage,'hydrate','vector.hydrate')
    wrap(rec.content.qdrant,'retrieve','qdrant.retrieve')
    wrap(rec.content.qdrant,'query_points','qdrant.query_points')
    wrap(rec.embedding,'embed_text','bge.embed_text')
    wrap(rec.embedding,'embed_batch','bge.embed_batch')
    wrap(rec,'recommend','recommendation.rank')
    wrap(GeminiClient,'_invoke','gemini.request')
    wrap(CandidateGenerator,'generate','planner.candidates')
    for method in ('prepare','build','plan_day','schedule'):
        wrap(PlanningEngine,method,'planner.'+method)
    wrap(RequirementExtractor,'extract','requirements.extract')
    wrap(RouteMatrix,'build','routing.matrix')
    rec._profile_counts={'retrieve_requests':0,'vector_ids_requested':0,'vector_ids_unique':set(),
                         'ann_queries':0,'ann_limit_sum':0,'ann_hits':0,'bounded_metadata_ids':set()}
    for method in ('retrieve','query_points'):
        original=getattr(rec.content.qdrant,method)
        def counted(*args,_method=method,_original=original,**kwargs):
            count=rec._profile_counts
            if _method=='retrieve':
                ids=kwargs.get('ids',[]);count['retrieve_requests']+=1;count['vector_ids_requested']+=len(ids)
                count['vector_ids_unique'].update(map(str,ids))
            else:count['ann_queries']+=1;count['ann_limit_sum']+=kwargs.get('limit',0)
            result=_original(*args,**kwargs)
            if _method=='query_points':count['ann_hits']+=len(result.points)
            return result
        setattr(rec.content.qdrant,method,counted)
    if hasattr(rec.store,'places_by_ids'):
        original=rec.store.places_by_ids
        def bounded(ids,**kwargs):
            ids=list(ids);rec._profile_counts['bounded_metadata_ids'].update(ids)
            return original(ids,**kwargs)
        rec.store.places_by_ids=bounded


def summarize(events,total):
    child=defaultdict(float)
    for e in events:
        if e['parent'] is not None:child[e['parent']]+=e['ms']
    stats=defaultdict(lambda:{'calls':0,'inclusive_ms':0,'exclusive_ms':0})
    for i,e in enumerate(events):
        s=stats[e['name']];s['calls']+=1;s['inclusive_ms']+=e['ms']
        s['exclusive_ms']+=max(0,e['ms']-child[i])
    roots=sum(e['ms'] for e in events if e['parent'] is None)
    stats['unwrapped_python']={'calls':1,'inclusive_ms':max(0,total-roots),'exclusive_ms':max(0,total-roots)}
    return sorted([{'name':k,**{a:round(v,2) if isinstance(v,float) else v for a,v in s.items()}} for k,s in stats.items()],key=lambda x:-x['exclusive_ms'])


async def main(args):
    import torch
    torch.set_num_threads(4)
    torch.set_num_interop_threads(1)
    from app.main import create_app
    from app.workflows.chat_workflow import ChatWorkflow,UnifiedChatRequest
    from app.api.chat_contract import complete_chat_envelope
    from app.llm.telemetry import capture
    app=create_app();started=time.perf_counter()
    async with app.router.lifespan_context(app):
        startup=(time.perf_counter()-started)*1000
        rec=app.state.recommendation;install(rec)
        report={'startup_ms':round(startup,2),'runs':[],'note':'Inclusive timings overlap; exclusive timings partition request work.'}
        print('Model startup seconds:',round(startup/1000,2),flush=True)
        for i in range(args.repeats):
            for key,value in rec._profile_counts.items():
                rec._profile_counts[key]=set() if isinstance(value,set) else 0
            body=UnifiedChatRequest(user_id='latency-profile-'+str(uuid.uuid4()),
                message='Lập lịch Đà Nẵng 1 ngày cho 2 người, khởi hành 20/12/2026, ô tô, 9h-18h, thích biển và hải sản. Tự phân bổ thời gian.',
                use_llm=True,preview_only=True)
            events=[];token=trace.set(events);tick=time.perf_counter()
            print(f'RUN {i+1}/{args.repeats}: '+('cold' if i==0 else 'warm'),flush=True)
            try:
                with capture() as llm:
                    result=complete_chat_envelope(ChatWorkflow(rec).run(body))
            finally:trace.reset(token)
            total=(time.perf_counter()-tick)*1000
            usage=[{k:v for k,v in e.items() if k in ('kind','name','latency_ms','input_tokens','output_tokens','total_tokens','attempt')} for e in llm]
            trip=result.get('trip') or {};days=trip.get('days') or []
            counts={k:(len(v) if isinstance(v,set) else v) for k,v in rec._profile_counts.items()}
            run={'run':i+1,'cache':'cold' if i==0 else 'warm','status':result.get('status'),'total_ms':round(total,2),
                'workload':counts,'plan':{'days':len(days),'places':sum(len(d.get('activities',[])) for d in days),
                    'unscheduled_required':len(trip.get('unscheduled_required_place_ids',[])),
                    'routing_source':trip.get('routing',{}).get('source'),'remote_retrieval':getattr(rec,'remote_retrieval',False)},
                'summary':summarize(events,total),'trace':events,'telemetry':usage}
            report['runs'].append(run)
            Path(args.output).write_text(json.dumps(report,indent=2),encoding='utf-8')
            print('RESULT '+json.dumps({k:v for k,v in run.items() if k not in ('trace','telemetry')}) ,flush=True)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--repeats',type=int,default=2)
    p.add_argument('--output',default='/tmp/planner-latency.json')
    asyncio.run(main(p.parse_args()))
