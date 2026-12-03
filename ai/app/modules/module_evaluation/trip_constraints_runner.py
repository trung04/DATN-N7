"""Live LLM + real isolated orchestration/selection/optimizer; routing and vectors are fixtures.

Gold assertions are constraints, not exact LLM response strings. No live catalog writes.
"""
import copy
import io
import json
import os
import sys
import tempfile
import time
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
from qdrant_client import QdrantClient
from app.main import create_app
from app.llm import client as llm
from app.agents.chat_understanding import Understanding
from app.memory.conversation_store import ConversationStore
from app.tools.tool_registry import ToolRegistry
from app.workflows.draft_planning_workflow import DraftPlanningWorkflow
from app.modules.trip_planner.schemas import TripRequest,minutes
from app.modules.trip_planner.schedule_validator import opening_for
from datetime import date
from app.modules.semantic_search.text_utils import folded
from .planner import corpus
from .llm_runner import TinyEmbedding,FixedDate,save
from .trip_constraints_cases import BASE,GOLD


def value_at(data,path):
    for part in path.split('.'):
        if not isinstance(data,dict):return None
        data=data.get(part,data.get(int(part)) if part.isdigit() else None)
    return data


def equal(a,b):
    if isinstance(a,str) and isinstance(b,str):return folded(a)==folded(b)
    return a==b


def contains(values,expected):
    return any(equal(x,expected) if not isinstance(expected,str) else folded(expected) in folded(str(x)) for x in values or [])


def inspect(case,gold,reply,state,calls,places,before,after=None):
    checks=[]
    def check(name,ok,kind='hard'):checks.append({'name':name,'passed':bool(ok),'kind':kind})
    for key,expected in gold.get('eq',{}).items():check('state:'+key,equal(value_at(state,key),expected))
    for key,expected in gold.get('contains',{}).items():
        for item in expected:check('state:'+key+':'+str(item),contains(state.get(key),item),'soft' if key in ('preferences','avoided_preferences','duration_focus') else 'hard')
    for item in gold.get('not_excluded',[]):check('soft_not_hard:'+item,not contains(state.get('excluded_preferences'),item))
    for item in gold.get('absent_required',[]):check('optional_not_required:'+item,item not in state.get('required_place_ids',[]))
    if gold.get('priority'):
        a,b=gold['priority'];weights=state.get('preference_weights',{})
        check('ordered_priorities',weights.get(a,0)>weights.get(b,0),'soft')
    trip=reply.get('trip')
    if gold.get('edit') and not trip and before is not None:
        check('preserved_while_clarifying',reply.get('status')=='needs_clarification' and before==after,'modification')
    optimize=[c for c in calls if c['name']=='optimize_trip']
    if gold.get('clarify'):
        check('clarifies_without_mutating_plan',reply.get('status')=='needs_clarification' and not trip and not calls)
    if gold.get('no_plan'):
        check('explains_without_infeasible_plan',not trip and not calls and bool(reply.get('message') or reply.get('result',{}).get('answer')))
    if gold.get('unsupported'):
        check('unsupported_not_silently_executed',bool(state.get('unresolved_constraints')) and not trip and not calls)
    if gold.get('no_fabrication'):
        known={p['place_id'] for p in places}
        result=reply.get('result',{})
        returned=result.get('results',result.get('recommendations',result.get('facts',[])))
        check('no_fabricated_catalog_entries',not trip and all(r.get('place_id') in known for r in returned) and not any(c['name'] in ('optimize_trip','save_trip','update_trip') for c in calls))
        check('responded_without_fake_plan',bool(reply.get('message') or result.get('answer')))
    if not gold.get('clarify') and not gold.get('unsupported') and not gold.get('blocked') and not gold.get('infeasible') and not gold.get('no_fabrication') and not gold.get('no_plan'):
        check('computed_plan_returned',bool(trip and any(d['activities'] for d in trip['days'])))
        if not gold.get('edit'):check('optimize_once',len(optimize)==1)
    output=[]
    if trip:
        seen=set();lookup={p['place_id']:p for p in places}
        for day in trip['days']:
            w=state.get('day_windows',{}).get(str(day['day']),state.get('day_windows',{}).get(day['day'],state['daily_window']))
            previous=None
            for a in day['activities']:
                pid=a['place_id'];p=lookup.get(pid);begin=minutes(a['start_time'][11:16]);end=minutes(a['end_time'][11:16])
                output.append(('catalog_reference',p is not None and pid not in seen));seen.add(pid)
                output.append(('user_window',begin>=minutes(w['start']) and end<=minutes(w['end'])))
                if p:
                    intervals,_=opening_for(p,date.fromisoformat(day['date']),TripRequest(user_id='tp-eval',**state))
                    output.append(('known_opening_hours',intervals is not None and any(begin>=left and end<=right for left,right in intervals)))
                if previous is not None:output.append(('matrix_travel',begin>=previous+5))
                previous=end
                output.append(('hard_place_exclusion',pid not in state.get('excluded_place_ids',[])))
                text=folded(' '.join([p['name'],p.get('description') or '',*p.get('tags',[])])) if p else ''
                output.append(('hard_interest_exclusion',not any(folded(t) in text for t in state.get('excluded_preferences',[]))))
                if state.get('include_types'):output.append(('place_type',a['place_type'] in state['include_types']))
                if state.get('free_only'):output.append(('verified_free',bool((p.get('price') or {}).get('is_free'))))
                if state.get('min_visit_minutes'):output.append(('minimum_visit',a['duration_minutes']>=state['min_visit_minutes']))
                if state.get('max_leg_minutes'):output.append(('leg_minutes',a['travel_time_from_previous']<=state['max_leg_minutes']))
                if state.get('max_leg_distance_km'):output.append(('leg_distance',a['distance_from_previous_km']<=state['max_leg_distance_km']))
                for b in state.get('breaks',[]):
                    if state.get('meal_break_is_rest') or a['place_type']!='Restaurant':output.append(('rest',end<=minutes(b['start']) or begin>=minutes(b['end'])))
            limit=state.get('day_stop_limits',{}).get(str(day['day']),state.get('stops_per_day'))
            if limit is not None:output.append(('stop_cap',len(day['activities'])<=limit))
        if not gold.get('infeasible'):output.append(('required_places',set(state.get('required_place_ids',[]))<=seen))
        for name,ok in output:check('output:'+name,ok)
        for tag in gold.get('contains',{}).get('preferences',[]):
            check('output:preference:'+tag,any(contains(lookup[pid].get('tags',[]),tag) for pid in seen),'soft')
        if gold.get('edit') and before:
            day=reply.get('extraction',{}).get('fields',{}).get('modification_day')
            if day:
                for d in before['days']:
                    if d['day']!=day:check('unchanged_day:'+str(d['day']),d==trip['days'][d['day']-1],'modification')
            else:check('unchanged_global_context',trip['city']==before['city'] and len(trip['days'])==len(before['days']),'modification')
    if gold.get('infeasible'):
        check('infeasible_reported',bool(trip and trip.get('unscheduled_required_place_ids')) or (reply.get('status')=='needs_clarification' and not trip and not any(c['name'] in ('save_trip','update_trip') for c in calls)))
    if gold.get('history'):
        check('personalized_candidates',bool(optimize) and any(c['name']=='candidate_recommendation' and c['args'].get('mode')=='personalized_mmr' and c.get('history_events',0)>0 for c in calls))
    if gold.get('preserve_other_places') and before and trip:
        lookup={p['place_id']:p for p in places}
        def excluded(a):
            p=lookup[a['place_id']];text=folded(' '.join(str(p.get(k) or '') for k in ('name','description','tags','categories','travel_styles')))
            return any(folded(t) in text for t in state.get('excluded_preferences',[]))
        expected={a['place_id'] for d in before['days'] for a in d['activities'] if not excluded(a)}
        actual={a['place_id'] for d in trip['days'] for a in d['activities']}
        check('retain_every_other_place',expected==actual,'modification')
        for d in before['days']:
            if not any(excluded(a) for a in d['activities']):check('preserve_unaffected_day:'+str(d['day']),d==trip['days'][d['day']-1],'modification')
    return checks


def summarize(rows,total=80):
    evaluated=[r for r in rows if r['status'] in ('PASS','FAIL')]
    def metric(kind):
        checks=[c for r in evaluated for c in r['checks'] if c['kind']==kind]
        return {'value':sum(c['passed'] for c in checks)/len(checks) if checks else None,'passed':sum(c['passed'] for c in checks),'total':len(checks)}
    outputs=[r for r in rows if r.get('has_plan') and not r.get('gold',{}).get('infeasible') and r['status'] in ('PASS','FAIL')]
    preferences=[c for r in evaluated for c in r['checks'] if c['name'].startswith('output:preference:')]
    return {'task_success_rate':sum(r['status']=='PASS' for r in rows)/total,
        'evaluated_task_success_rate':sum(r['status']=='PASS' for r in evaluated)/len(evaluated) if evaluated else None,
        'feasibility_rate':sum(all(c['passed'] for c in r['checks'] if c['name'].startswith('output:') and c['kind']=='hard') for r in outputs)/len(outputs) if outputs else None,
        'feasibility_denominator':len(outputs),'preference_coverage':sum(c['passed'] for c in preferences)/len(preferences) if preferences else None,
        'preference_coverage_denominator':len(preferences),'hard_constraint_satisfaction':metric('hard'),'soft_constraint_satisfaction':metric('soft'),
        'modification_accuracy':metric('modification'),'counts':{s:sum(r['status']==s for r in rows) for s in ('PASS','FAIL','BLOCKED','NOT_IMPLEMENTED')},'total':total}


def fixture_places():
    places=corpus();places[0].update(place_id='mykhe',name='Bãi biển Mỹ Khê',opening_hours='05:00-23:00')
    places[2].update(place_id='bana',name='Bà Nà Hills',tags=['núi','thiên nhiên','chụp ảnh'],duration_minutes=240)
    for i,p in enumerate(places):
        if i%3==0:p['price']={'is_free':True,'min_price':0,'max_price':0,'currency':'VND'}
        if p['place_type']=='Restaurant':p['tags']+=['hải sản','văn hóa','địa phương']
        if i%4==0:p['tags']+=['chụp ảnh','cặp đôi']
    for city,prefix,lat,lon in [('Đà Lạt','dl',11.94,108.44),('Nha Trang','nt',12.24,109.19)]:
        for p in copy.deepcopy(places[:24]):p.update(place_id=prefix+p['place_id'],city=city,latitude=lat,longitude=lon);places.append(p)
    return places


def run(cases_path,path):
    cases=json.loads(cases_path.read_text(encoding='utf-8'));rows=[];consecutive=0
    os.environ.update(RECOMMENDATION_API_KEY='',RECOMMENDATION_COLLECTION='tp_constraints_fixture',TRIP_BACKEND_URL='')
    places=fixture_places()
    def matrix(points,*args):
        n=len(points);return {'source':'isolated_fixture','estimated':True,'warnings':['Synthetic matrix; not real ORS'],
            'minutes':[[0 if i==j else 5 for j in range(n)] for i in range(n)],
            'kilometers':[[0 if i==j else .4 for j in range(n)] for i in range(n)]}
    with tempfile.TemporaryDirectory() as tmp:
        q=QdrantClient(':memory:');app=create_app(embedding=TinyEmbedding(),qdrant=q,db_path=tmp+'/test.sqlite')
        with TestClient(app) as client:
            assert client.post('/api/v1/places/batch',json={'places':places}).status_code==200
            for c in cases:
                g=GOLD[int(c['id'][2:])];calls=[];usage=[];decisions=[];before=None
                if consecutive>=3:
                    rows.append({**c,'status':'BLOCKED','reason':'Three consecutive provider/execution errors; no further quota spent','checks':[]});continue
                mem=ConversationStore(app.state.recommendation.store);conv=mem.get(None,'tp-eval');conv['draft']={**copy.deepcopy(BASE),**g.get('context',{})}
                if g.get('edit'):
                    with patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=matrix):
                        old=DraftPlanningWorkflow(app.state.recommendation).create(TripRequest(user_id='tp-eval',**BASE,stops_per_day=3,routing_provider='ors',required_place_ids=['bana']))
                    conv['draft_plan_id']=old['draft_id'];before=old['result']
                if g.get('history'):
                    assert client.put('/api/v1/users/tp-eval/preferences',json={'preferences':['biển']}).status_code==200
                    assert client.post('/api/v1/users/tp-eval/interactions',json={'event_id':'tp150-favorite','place_id':'mykhe','action':'favorite','active':True,'occurred_at':'2026-11-23T10:00:00Z'}).status_code==200
                mem.save('tp-eval',conv)
                original=llm.GeminiClient.generate;original_open=llm.urlopen;original_exec=ToolRegistry.execute
                from app.modules.trip_planner import candidate_generator
                original_recommend=candidate_generator.recommend
                def generate(self,*args):
                    result=original(self,*args)
                    if isinstance(result,Understanding):decisions.append(result.model_dump(mode='json',exclude_none=True))
                    return result
                def open_url(*args,**kwargs):
                    with original_open(*args,**kwargs) as response:raw=response.read(1_000_001)
                    usage.append(json.loads(raw).get('usageMetadata',{}));return io.BytesIO(raw)
                def execute(self,name,args):calls.append({'name':name,'args':args});return original_exec(self,name,args)
                def recommendation(rec,request):
                    calls.append({'name':'candidate_recommendation','args':request.model_dump(mode='json'),'history_events':len(rec.store.interactions(request.user_id))})
                    return original_recommend(rec,request)
                start=time.perf_counter();error=None;reply={}
                try:
                    with patch.object(llm.GeminiClient,'generate',generate),patch.object(llm,'urlopen',open_url),patch.object(ToolRegistry,'execute',execute),patch.object(candidate_generator,'recommend',recommendation),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=matrix),patch('app.modules.trip_planner.input_gate.datetime',FixedDate),patch('app.agents.chat_understanding.datetime',FixedDate):
                        response=client.post('/api/v1/chat',json={'user_id':'tp-eval','conversation_id':conv['conversation_id'],'message':c['input'],'preview_only':True,'use_llm':True})
                    reply=response.json()
                    if response.status_code!=200 or reply.get('status')=='temporarily_unavailable':error='provider_or_execution_unavailable'
                except Exception as exc:error=type(exc).__name__
                latency=(time.perf_counter()-start)*1000;state=mem.get(conv['conversation_id'],'tp-eval').get('draft',{})
                after=DraftPlanningWorkflow(app.state.recommendation).repo.get(old['draft_id'],'tp-eval')['result'] if g.get('edit') else None
                checks=inspect(c,g,reply,state,calls,places,before,after) if not error else []
                status='BLOCKED' if error else 'FAIL' if any(not x['passed'] for x in checks) else 'NOT_IMPLEMENTED' if g.get('unsupported') else 'BLOCKED' if g.get('blocked') else 'PASS'
                reason=error or g.get('blocked') or ('Unsupported mandatory feature; safe gate tested, full task not implemented' if status=='NOT_IMPLEMENTED' else '')
                failed=[x['name'] for x in checks if not x['passed']]
                layer='provider' if error else 'candidate_selection/scoring' if any(x.startswith('output:preference') for x in failed) else 'route_optimization' if any(x.startswith('output:') for x in failed) else 'conversation_state' if any(x.startswith('unchanged') for x in failed) else 'LLM/schema/orchestration' if failed else 'none'
                rows.append({**c,'gold':g,'status':status,'reason':reason,'failure_layer':layer,'failed_checks':failed,'checks':checks,'intent':reply.get('intent'),
                    'entities':decisions[-1].get('fields',{}) if decisions else {},'state':state,'tool_calls':calls,'response':reply,
                    'before_trip':before,'after_trip':after,
                    'has_plan':bool(reply.get('trip')),'tokens':sum(u.get('totalTokenCount',0) for u in usage) if usage else None,'latency_ms':latency})
                consecutive=consecutive+1 if error else 0
                data={'kind':'trip_constraints','status':'running','rows':rows,'summary':summarize(rows,len(cases)),
                    'scope':'Real Gemini + real workflow, selection and optimizer. Isolated synthetic catalog/vectors/matrix. NOT a live ORS/BGE relevance benchmark. Every case has explicit completed baseline context; edit cases have a real prior draft.',
                    'model':os.getenv('GEMINI_MODEL'),'fixture_places':len(places)}
                save(path,data);print(c['id'],status,','.join(failed),flush=True);time.sleep(2)
        q.close()
    data['status']='completed';data['summary']=summarize(rows,len(cases));save(path,data)

if __name__=='__main__':run(Path(sys.argv[1]),Path(sys.argv[2]))
