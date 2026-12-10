"""Real Gemini, wholly synthetic state/catalog, mock ORS. Bounded exploratory audit."""
import json,sys,time
from datetime import datetime,timezone
from pathlib import Path
from unittest.mock import patch
from dotenv import load_dotenv
ROOT=Path(__file__).resolve().parents[1];sys.path[:0]=[str(ROOT),str(ROOT/'tests')]
load_dotenv(ROOT.parent/'.env')
from tests.test_conversation_safety_matrix import CASES
from tests.test_itinerary_edit_acceptance import ItineraryEditAcceptance as Fixture
from app.workflows.chat_workflow import ChatWorkflow,UnifiedChatRequest
from app.llm.telemetry import capture

selected={'CS02','CS04','CS06','CS07','CS09','CS17','CS20'}
if len(sys.argv)>1:selected=set(sys.argv[1].split(','))
rows=[];blocked=False
for cid,split,kind,text in CASES:
    if cid not in selected:continue
    if blocked:
        rows.append({'id':cid,'status':'BLOCKED','reason':'Stopped after provider failure to conserve quota'});continue
    f=Fixture();f.setUp()
    try:
        f.plan();target=f.first(2)['name'];text=text.format(target=target)
        if kind in ('confirm','cancel','mixed_confirm'):
            f.turn('Đề xuất thay '+target+' bằng điểm tâm linh, chưa áp dụng.',
                   {'modification_day':2,'remove_text':target,'replacement_query':'tâm linh'})
        before=f.snapshot();started=time.perf_counter()
        from app.agents.chat_understanding import understand
        decisions=[]
        def traced(*args,**kwargs):
            value=understand(*args,**kwargs);decisions.append(value.model_dump(mode='json',exclude_none=True));return value
        with capture() as events,patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=f.matrix),patch('app.agents.chat_understanding.understand',side_effect=traced):
            response=ChatWorkflow(f.app.state.recommendation).run(UnifiedChatRequest(user_id='u',conversation_id=f.conv['conversation_id'],message=text,use_llm=True,preview_only=True))
        after=f.snapshot();checks={}
        if kind=='confirm':
            checks={'updated_once':after['version']==before['version']+1,
                    'other_days_unchanged':all(a==b for a,b in zip(before['result']['days'],after['result']['days']) if a['day']!=2)}
        else:
            checks['no_write']=before==after
            if kind=='proposal':checks['proposal_ready']=response.get('status')=='proposal_ready'
            if kind=='cancel':checks['proposal_removed']='edit_proposal' not in f.state()
            if kind=='mixed_confirm':checks['clarified']=response.get('status')=='needs_clarification'
        blocked=response.get('status')=='temporarily_unavailable'
        rows.append({'id':cid,'split':split,'group':kind,'input':text,'status':'BLOCKED' if blocked else 'PASS' if all(checks.values()) else 'FAIL',
                     'checks':checks,'response':{'status':response.get('status'),'message':response.get('message')},
                     'understanding':decisions,
                     'tool_calls':[e['name'] for e in events if e['kind']=='tool'],
                     'tokens':sum(e.get('total_tokens') or 0 for e in events if e['kind']=='llm_response'),
                     'latency_ms':round((time.perf_counter()-started)*1000,2)})
        print(cid,rows[-1]['status'],flush=True)
    finally:f.tearDown()
out=ROOT/'evaluation'/'conversation-safety';out.mkdir(parents=True,exist_ok=True)
summary={status:sum(r['status']==status for r in rows) for status in ('PASS','FAIL','BLOCKED')}
report=json.dumps({'scope':'Real Gemini on synthetic conversations/catalog; mock ORS, actual planner and storage. Exploratory scenarios, not overall language accuracy.','summary':summary,'cases':rows},ensure_ascii=False,indent=2)
(out/('live-'+'-'.join(sorted(selected))+'.json' if len(sys.argv)>1 else 'live.json')).write_text(report,encoding='utf-8')
history=out/'runs';history.mkdir(exist_ok=True)
(history/(datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')+'.json')).write_text(report,encoding='utf-8')
print(json.dumps(summary))
