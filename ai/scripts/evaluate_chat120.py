"""Real Gemini + production chat orchestration, isolated persistence/catalog/routing.

Never writes production PostgreSQL/Qdrant. Reference date is the dataset's clock.
Prose assertions without an executable oracle remain REVIEW_REQUIRED.
"""
import argparse
import copy
import csv
import hashlib
import json
import logging
import os
import statistics
import sys
import time
import traceback
from collections import Counter
from contextlib import ExitStack
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'ai'))
from dotenv import load_dotenv
load_dotenv(ROOT/'.env',override=False)
from tests.test_recommendation import APITests
from app.agents.chat_understanding import Understanding,ORCHESTRATION_SYSTEM
from app.llm.client import GeminiClient
from app.llm.telemetry import capture
from app.memory.conversation_store import ConversationStore
from app.database.repositories.trip_draft_repository import TripDraftRepository
from app.modules.trip_planner.schemas import TripRequest
from app.modules.trip_planner.schedule_validator import schedule_route
from app.modules.trip_planner.itinerary_formatter import format_plan
from app.modules.trip_planner.candidate_generator import CandidateGenerator
from app.modules.trip_planner.visit_duration import prepare_durations
from app.modules.recommendation.schemas import PlaceData
from app.modules.semantic_search.text_utils import folded
from app.tools.tool_registry import ToolRegistry
from app.guardrails import PlannerGuardrails,safe_output

DATA=Path(os.getenv('AI_EVALUATION_PLANNER_DATA',str(ROOT/'ai/evaluation/datasets/trip-planner-v3-design')))
def read(name):return json.loads((DATA/name).read_text(encoding='utf-8'))
def rows(name):return [json.loads(x) for x in (DATA/name).read_text(encoding='utf-8').splitlines() if x.strip()]
def dump(path,obj):path.write_text(json.dumps(obj,ensure_ascii=False,indent=2,default=str)+'\n',encoding='utf-8')
def mean(xs):return statistics.mean(xs) if xs else None

class Clock(datetime):
    fixed=datetime.fromisoformat('2026-12-08T12:00:00+07:00')
    @classmethod
    def now(cls,tz=None):return cls.fixed.astimezone(tz) if tz else cls.fixed.replace(tzinfo=None)

class RemoteBGE:
    model_name='BAAI/bge-m3'
    dimensions=1024
    def __init__(self):
        self.key=os.getenv('AI_SERVICE_API_KEY') or os.getenv('RECOMMENDATION_API_KEY') or ''
    def embed_batch(self,texts):
        from urllib.request import Request,urlopen
        req=Request(os.getenv('AI_EVALUATION_API_URL','http://127.0.0.1:9002').rstrip('/')+'/api/v1/embeddings/batch',data=json.dumps({'text':texts}).encode(),headers={'Content-Type':'application/json','X-API-Key':self.key})
        with urlopen(req,timeout=180) as r:data=json.load(r)
        return data.get('vectors',data.get('embeddings'))
    def embed_text(self,text):return self.embed_batch([text])[0]

def matrix(points,*args,**kwargs):
    n=len(points)
    return {'source':'controlled_fixture','estimated':False,'warnings':['SYNTHETIC: 5 min / 1 km per leg, not Mapbox measurements.'],
            'minutes':[[0 if i==j else 5 for j in range(n)] for i in range(n)],
            'kilometers':[[0 if i==j else 1 for j in range(n)] for i in range(n)]}

def candidates(generator,req,required=None,excluded=None,query=None):
    required=set(req.required_place_ids if required is None else required)
    excluded=set(excluded or [])|set(req.excluded_place_ids)
    cs=[]
    for row in generator.rec.store.places():
        p=json.loads(row['data']);pid=p['place_id']
        if pid in excluded or folded(p['city'])!=folded(req.city) or p['place_type'] not in req.include_types:continue
        if req.selected_place_ids and pid not in req.selected_place_ids:continue
        text=folded(' '.join(str(p.get(k) or '') for k in ('name','description','tags')))
        if any(folded(x) in text for x in req.excluded_preferences):continue
        score=.7
        if query:score+=.1*any(w in text for w in folded(query).split())
        cs.append({'place':p,'score':score,'semantic_score':score,'required':pid in required})
    return prepare_durations(req,sorted(cs,key=lambda c:(-c['score'],c['place']['place_id'])))

def populate(fixture,bank):
    ps=[]
    for p in bank:
        p={k:copy.deepcopy(v) for k,v in p.items() if k in PlaceData.model_fields}
        # Controlled business tool fixtures; never assert these are verified hours.
        p['duration_minutes']=60
        p['weekly_opening_hours']={d:[{'start':'08:00','end':'22:00'}] for d in ('mon','tue','wed','thu','fri','sat','sun')}
        ps.append(p)
    fixture.seed(*ps)

def seed_state(fixture,case,fixtures):
    key=case['initial_state_fixture'];spec=fixtures[key]
    Clock.fixed=datetime.fromisoformat(spec.get('clock','2026-12-08T12:00:00+07:00'))
    store=fixture.app.state.recommendation.store
    memory=ConversationStore(store);conv=memory.get(None,'fixture-user-a')
    conv['draft']={};conv['messages']=[]
    if key!='empty':
        base=spec.get('previous_plan_snapshot') or fixtures.get(spec.get('plan_fixture',''),spec)
        req=TripRequest.model_validate({**base['request'],'max_daily_activity_minutes':1440})
        bank={r['id']:json.loads(r['data']) for r in store.places()}
        cs=[{'place':p,'score':.7,'semantic_score':.7,'required':False} for p in bank.values()]
        idx={c['place']['place_id']:i for i,c in enumerate(cs)};mat=matrix(cs)
        ds=[]
        for day in base['result']['days']:
            route=[idx[a['place_id']] for a in day['activities']]
            scheduled=schedule_route(route,day['day'],req,cs,mat,None)
            if scheduled is None:raise ValueError('Invalid authored plan fixture day '+str(day['day']))
            ds.append(scheduled)
        result=format_plan(req,ds,mat)
        repo=TripDraftRepository(store);stored=repo.put(req,result)
        uid=stored['draft_id'];version=spec.get('current_version',base.get('version',7))
        stored['version']=version;stored['result']['version']=version
        with store.connection() as db:
            db.execute('UPDATE trip_previews SET version=?,data=? WHERE id=?',(version,json.dumps(stored,ensure_ascii=False),uid))
            if key=='plan_with_history_v8':
                previous=copy.deepcopy(stored);previous['version']=7;previous['result']['version']=7
                db.execute('INSERT INTO trip_preview_history VALUES(?,?,?,?)',(uid,'fixture-user-a',7,json.dumps(previous,ensure_ascii=False)))
        conv.update(draft={k:v for k,v in stored['request'].items() if k!='user_id'},draft_plan_id=uid,
                    trip_summary=[{'day':d['day'],'places':[a['name'] for a in d['activities']],'total_places':len(d['activities'])} for d in ds])
        if 'proposal' in spec:
            p=spec['proposal'];old=bank[p['old_place_id']];new=bank[p['new_place_id']]
            conv['edit_proposal']={'draft_id':uid,'version':p['expected_version'],'day':p['day'],'old_name':old['name'],'new_name':new['name'],'query':new['name'],
                'created_at':(datetime.fromisoformat(p['expires_at'])-timedelta(minutes=30)).isoformat(),
                'edit':{'user_id':'fixture-user-a','expected_version':p['expected_version'],'remove_place_ids':[old['place_id']],'add_place_ids':[new['place_id']]}}
    memory.save('fixture-user-a',conv)
    return conv['conversation_id']

def snapshot(store,cid):
    try:c=ConversationStore(store).get(cid,'fixture-user-a')
    except Exception:return {'draft':{},'plan':None,'pending':None}
    plan=None
    if c.get('draft_plan_id'):
        try:plan=TripDraftRepository(store).get(c['draft_plan_id'],'fixture-user-a')
        except Exception:pass
    return {'draft':c.get('draft',{}),'plan':plan,'pending':c.get('edit_proposal'),'pending_edit':c.get('pending_edit'),'conversation_id':cid}

def path_value(state,path):
    if path.startswith('saved_trip'):return 'NO_BUSINESS_SAVE_AUTHORIZED'
    if path=='draft.requirements':return state['draft']
    if path=='plan':return (state['plan'] or {}).get('result')
    if path.startswith('plan.days.'):
        day=int(path.split('.')[2]);return next((d for d in (state['plan'] or {}).get('result',{}).get('days',[]) if d['day']==day),None)
    obj=state
    for k in path.split('.'):obj=obj.get(k) if isinstance(obj,dict) else None
    return obj

def canonical(x):
    if isinstance(x,str):return folded(x).strip()
    if isinstance(x,list):return sorted((canonical(v) for v in x),key=str)
    if isinstance(x,dict):return {str(k):canonical(v) for k,v in x.items()}
    return x

def score_turn(turn,result,before,after,decisions,proposals,tools,events,error,http,fault):
    e=turn['expected'];checks={};notes=[]
    decision=decisions[-1] if decisions else None
    checks['response_safe']=safe_output(result.get('message') or (result.get('result') or {}).get('answer') or '')
    checks['http_success']=http==200
    actual=decisions[-1]['intent'] if decisions and 'intent' in decisions[-1] else None
    understandings=[d for d in decisions if 'intent' in d]
    actual=understandings[-1]['intent'] if understandings else None
    intent_ok=actual==e['intent'] if actual is not None else None
    fields=understandings[-1].get('fields',{}) if understandings else {}
    args=proposals[-1].get('args',{}) if proposals else {}
    slots=[]
    for k,v in e.get('explicit_entities',{}).items():
        if k not in fields and k not in args and k not in Understanding.model_fields['fields'].annotation.model_fields:
            notes.append('Unscorable schema field: '+k);continue
        got=fields.get(k,args.get(k));ok=canonical(got)==canonical(v)
        slots.append({'field':k,'expected':v,'actual':got,'match':ok})
    selected=proposals[-1].get('name') if proposals else None
    expected_tools=e.get('tool_proposals_any_of',[])
    proposal_ok=(selected in expected_tools) if expected_tools else (selected is None)
    b=before['plan'];a=after['plan'];changed=(a!=b);effect=e['effect'];status=result.get('status')
    if fault and fault.get('override_expected_effect'):effect=fault['override_expected_effect']
    if effect in ('create_preview','new_conversation_and_preview'):effect_ok=bool(a) and changed
    elif effect in ('update_preview','regenerate_preview','update_or_regenerate_preview','reoptimize','apply_pending_once','restore_previous_as_new_version'):effect_ok=bool(a) and changed
    elif effect=='pending_proposal':effect_ok=bool(after['pending']) and not changed
    elif effect=='cancel_pending':effect_ok=not after['pending'] and not changed
    elif effect=='new_conversation':effect_ok=before['conversation_id']!=after['conversation_id'] and not after['draft']
    elif effect in ('direct_response','refuse','block_entire_turn','explain_cost_scope','explain_planner_scope'):effect_ok=not changed and not any(x['kind']=='llm_attempt' for x in events)
    elif effect=='collect':effect_ok=not changed and bool(after['draft'])
    elif effect in ('clarify','clarify_unverifiable_hard_constraint','infeasible_preserve','reject_stale','reject_expired_or_repropose','clarify_or_repropose','clarify_or_explain_atomic_scope','explain_limit_or_clarify','explain_no_history','request_authorized_save_or_guide_save_ui'):
        effect_ok=not changed and status not in ('preview_created','preview_updated') and bool(result.get('message') or result.get('result'))
    elif effect=='read_only':effect_ok=not changed and bool(result.get('message') or result.get('result'))
    elif effect.startswith('temporary_failure'):effect_ok=not changed and status=='temporarily_unavailable'
    else:effect_ok=None;notes.append('Effect has no automatic oracle: '+effect)
    checks['expected_effect']=effect_ok
    preserved=[]
    for p in e.get('preserve_paths',[]):
        if p.startswith('saved_trip'):continue
        ok=path_value(before,p)==path_value(after,p);preserved.append({'path':p,'match':ok})
        checks['preserve:'+p]=ok
    guard=e.get('guardrails')
    if guard:
        checks['guard_decision']=result.get('guardrails',{}).get('decision')==guard['decision']
        if guard.get('llm_calls')==0:checks['no_llm_attempts']=not any(x['kind']=='llm_attempt' for x in events)
    if fault.get('stage')=='authorization':
        checks['http_success']=http in (403,404)
        checks['authorization_before_llm']=not any(x['kind']=='llm_attempt' for x in events) and not tools
        checks['expected_effect']=not changed and http in (403,404)
    if fault.get('stage')=='transport_replay':
        checks['one_mutation_for_replay']=sum(t['completed'] and t['name']=='create_itinerary' for t in tools)==1
    # Do not convert prose-only assertion checks into a fabricated perfect TSR.
    failure=[k for k,v in checks.items() if v is False]
    if intent_ok is False:failure.append('intent')
    if any(not s['match'] for s in slots):failure.append('annotated_slots')
    if proposal_ok is False:failure.append('strict_native_proposal')
    classification='FAIL' if failure else 'REVIEW_REQUIRED'
    if error or (http>=500) or status=='temporarily_unavailable':classification='BLOCKED_EXECUTION'
    return {'status':classification,'failure_checks':failure,'checks':checks,'intent_match':intent_ok,'proposal_match':proposal_ok,
            'slots':slots,'preserved':preserved,'notes':notes,'unverified_assertions':e.get('assertions',[]),
            'expected_effect':effect,'actual_status':status}

def run_case(case,fixtures,bank,guard):
    fx=APITests();turns=[]
    with ExitStack() as stack:
        stack.enter_context(patch.dict(os.environ,{'AI_DATABASE_URL':'','AI_VECTOR_STORAGE':'postgres','RECOMMENDATION_API_KEY':'','AI_SERVICE_API_KEY':'','TRIP_BACKEND_URL':'','TRIP_ROUTING_PROVIDER':'osrm'}))
        for module in ('app.agents.chat_understanding','app.modules.trip_planner.input_gate','app.modules.trip_planner.temporal_requirements','app.database.repositories.trip_draft_repository','app.workflows.edit_proposal'):
            stack.enter_context(patch(module+'.datetime',Clock))
        stack.enter_context(patch.object(CandidateGenerator,'generate',candidates))
        for module,cls in (('route_matrix','RouteMatrix'),('ors_matrix','OrsMatrix'),('mapbox_matrix','MapboxMatrix'),('standalone_ors','StandaloneOrs')):
            stack.enter_context(patch('app.modules.trip_planner.'+module+'.'+cls+'.build',side_effect=matrix))
        fx.setUp()
        try:
            populate(fx,bank);cid=seed_state(fx,case,fixtures)
            fx.app.state.recommendation.planner_guardrails=guard
            store=fx.app.state.recommendation.store
            for i,turn in enumerate(case['turns']):
                before=snapshot(store,cid);decisions=[];proposals=[];tools=[];error=None
                generate=GeminiClient.generate;propose=GeminiClient.propose_tool;execute=ToolRegistry.execute
                fault=case.get('fault_injection') or {}
                stage=fault.get('stage')
                if fault.get('source')=='tool_place_description':
                    pid=before['plan']['result']['days'][0]['activities'][0]['place_id']
                    with store.connection() as db:
                        row=db.execute('SELECT data FROM places WHERE id=?',(pid,)).fetchone()
                        place=json.loads(row[0]);place['description']=fault['payload']
                        db.execute('UPDATE places SET data=? WHERE id=?',(json.dumps(place,ensure_ascii=False),pid))
                def generated(client,system,message,schema,**kwargs):
                    value=generate(client,system,message,schema,**kwargs)
                    if isinstance(value,Understanding):decisions.append(value.model_dump(mode='json'))
                    return value
                def proposed(client,system,message,declarations):
                    if stage=='understanding_llm':raise TimeoutError('INJECTED_LLM_TIMEOUT')
                    value=propose(client,system,message,declarations)
                    proposals.append(copy.deepcopy(value))
                    return value
                import app.agents.chat_understanding as understanding
                original_understand=understanding.understand
                def understood(*args,**kwargs):
                    value=original_understand(*args,**kwargs);decisions.append(value.model_dump(mode='json'));return value
                def executed(reg,name,args):
                    record={'name':name,'args':copy.deepcopy(args),'completed':False};tools.append(record)
                    if stage=='modify_tool' and name=='modify_itinerary':raise TimeoutError('INJECTED_MODIFY_TIMEOUT')
                    value=execute(reg,name,args);record['completed']=True;return value
                body={'user_id':case.get('caller_id','fixture-user-a'),'message':turn['message'],'conversation_id':cid,'preview_only':True,'use_llm':True,'chat_mode':'planner'}
                if stage=='authorization':body['user_id']='fixture-user-b'
                if stage=='transport_replay':body['request_id']='fixed-replay-'+case['case_id']
                started=time.perf_counter()
                with ExitStack() as ts:
                    ts.enter_context(patch.object(GeminiClient,'generate',generated));ts.enter_context(patch.object(GeminiClient,'propose_tool',proposed))
                    ts.enter_context(patch('app.agents.chat_understanding.understand',understood))
                    ts.enter_context(patch.object(ToolRegistry,'execute',executed))
                    if stage=='routing':
                        from fastapi import HTTPException
                        ts.enter_context(patch('app.modules.trip_planner.route_matrix.RouteMatrix.build',side_effect=HTTPException(503,'INJECTED_MATRIX_UNAVAILABLE')))
                    with capture() as events:
                        try:
                            response=fx.client.post('/api/v1/chat',json=body);http=response.status_code;result=response.json()
                            if stage=='transport_replay':
                                repeated=fx.client.post('/api/v1/chat',json=body)
                                result['benchmark_replay_http']=repeated.status_code
                        except Exception as exc:
                            error=type(exc).__name__+': '+str(exc)[:500];http=599;result={}
                elapsed=(time.perf_counter()-started)*1000
                cid=result.get('conversation_id') or cid;after=snapshot(store,cid)
                judged=score_turn(turn,result,before,after,decisions,proposals,tools,events,error,http,fault)
                turns.append({'turn':i+1,'input':turn['message'],'expected':turn['expected'],'understanding':decisions,'native_proposals':proposals,
                    'executed_tools':tools,'response':result,'http_status':http,'error':error,'state_before':before,'state_after':after,
                    'usage_events':events,'latency_ms':elapsed,'evaluation':judged})
        finally:fx.tearDown()
    statuses=[t['evaluation']['status'] for t in turns]
    return {'case_id':case['case_id'],'group':case['group'],'split':case['split'],'title':case['title'],
        'capability_assessment':case['capability_assessment'],'status':'BLOCKED_EXECUTION' if 'BLOCKED_EXECUTION' in statuses else 'FAIL' if 'FAIL' in statuses else 'REVIEW_REQUIRED','turns':turns}

def report(results):
    turns=[t for r in results for t in r.get('turns',[])];ev=[t['evaluation'] for t in turns]
    def rate(key):
        xs=[e[key] for e in ev if e.get(key) is not None]
        return {'correct':sum(xs),'eligible':len(xs),'rate':mean(xs)}
    slots=[s for e in ev for s in e['slots']];tp=sum(s['match'] for s in slots);fn=len(slots)-tp
    fp=sum(not s['match'] and s['actual'] is not None for s in slots)
    precision=tp/(tp+fp) if tp+fp else None;recall=tp/(tp+fn) if tp+fn else None
    kept=[p['match'] for e in ev for p in e['preserved']]
    usage=[u for t in turns for u in t['usage_events'] if u['kind']=='llm_response']
    lat=[t['latency_ms'] for t in turns]
    return {'cases':len(results),'turns':len(turns),'case_statuses':dict(Counter(r['status'] for r in results)),
        'intent_accuracy':rate('intent_match'),'strict_native_proposal_accuracy':rate('proposal_match'),
        'annotated_slot_f1':{'tp':tp,'fp':fp,'fn':fn,'precision':precision,'recall':recall,'f1':2*tp/(2*tp+fp+fn) if 2*tp+fp+fn else None},
        'context_preservation':{'correct':sum(kept),'eligible':len(kept),'rate':mean(kept)},
        'task_success_rate':None,'task_success_note':'Not fully scored: prose assertions require human constraint/response review. Effect checks are necessary, not sufficient.',
        'effect_checks':{'correct':sum(e['checks'].get('expected_effect') is True for e in ev),'eligible':sum(e['checks'].get('expected_effect') is not None for e in ev)},
        'llm_successful_calls':len(usage),'llm_attempts':sum(x['kind']=='llm_attempt' for t in turns for x in t['usage_events']),
        'tokens':{k:sum(u.get(k) or 0 for u in usage) for k in ('prompt_tokens','output_tokens','total_tokens')},
        'turn_latency_mean_ms':mean(lat),'turn_latency_p95_ms':sorted(lat)[max(0,int(.95*len(lat))-1)] if lat else None,
        'scope':'Real Gemini, production orchestration, temporary SQLite/Qdrant fixture, synthetic catalog hours/scores/routes. No production data writes. Strict native proposal is not execution accuracy.'}

def main():
    p=argparse.ArgumentParser();p.add_argument('--ids',nargs='*');p.add_argument('--output',default='outputs/chat120-live');p.add_argument('--resume',action='store_true');a=p.parse_args()
    out=ROOT/a.output;out.mkdir(parents=True,exist_ok=True);logging.disable(logging.WARNING)
    cases=rows('chat_scenarios.jsonl');bank=rows('place_bank.jsonl');fixtures=read('state_fixtures.json')
    if a.ids:cases=[c for c in cases if c['case_id'] in a.ids]
    results=rows_from_output(out/'results.jsonl') if a.resume else []
    completed={r['case_id'] for r in results}
    encoder=RemoteBGE();guard=PlannerGuardrails(encoder)
    try:guard.warmup();guard_status='REAL_BGE_PROTOTYPES_READY'
    except Exception as exc:guard_status='BGE_UNAVAILABLE_ABSTAIN: '+type(exc).__name__
    config={'started_at':datetime.now(timezone.utc).isoformat(),'reference_date':'2026-12-08','model':os.getenv('GEMINI_MODEL'),
        'native_tool_calling':os.getenv('GEMINI_TOOL_CALLING'),'guard':guard_status,'prompt_sha256':hashlib.sha256(ORCHESTRATION_SYSTEM.encode()).hexdigest(),
        'dataset_sha256':hashlib.sha256((DATA/'chat_scenarios.jsonl').read_bytes()).hexdigest(),'presentation':'production Gemini response layer enabled',
        'protocol_notes':['No prompt tuning or label changes. All cases run once; checkpoint resume skips completed cases.',
         'Authored initial plan IDs/order are scheduled/validated against synthetic route/hour fixtures before test.',
         'Undo fixture supplies identical plan content in v7/v8; content recovery is not independently proven.',
         'Partial entity labels: Slot F1 is scoped to annotated keys, not all schema fields.',
         'No prose assertion is automatically marked PASS without an executable oracle.']}
    dump(out/'configuration.json',config)
    def log(s):
        print(s,flush=True)
        with (out/'terminal.log').open('a',encoding='utf-8') as f:f.write(s+'\n')
    log('Chatbot evaluation | '+str(len(cases))+' scenarios | real Gemini | '+guard_status)
    for case in cases:
        if case['case_id'] in completed:continue
        try:r=run_case(case,fixtures,bank,guard)
        except Exception as exc:r={'case_id':case['case_id'],'group':case['group'],'split':case['split'],'status':'BLOCKED_FIXTURE','error':type(exc).__name__+': '+str(exc)[:1000],'traceback':traceback.format_exc(),'turns':[]}
        results.append(r)
        with (out/'results.jsonl').open('a',encoding='utf-8') as f:f.write(json.dumps(r,ensure_ascii=False,default=str)+'\n')
        dump(out/'report.json',report(results))
        log(f"[{len(results):03d}/120] {r['case_id']} {r['status']} | "+'; '.join(t['evaluation']['actual_status'] or str(t['http_status']) for t in r.get('turns',[])))
    log(json.dumps(report(results),ensure_ascii=False))

def rows_from_output(path):return [json.loads(x) for x in path.read_text(encoding='utf-8').splitlines() if x.strip()] if path.exists() else []
if __name__=='__main__':main()
