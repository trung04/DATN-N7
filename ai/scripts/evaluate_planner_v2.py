"""Small paired business-behavior comparison. --live calls Gemini, routing stays mocked."""
import argparse,copy,json,os,sys,time
from pathlib import Path
from unittest.mock import patch
from dotenv import load_dotenv
ROOT=Path(__file__).resolve().parents[1];sys.path[:0]=[str(ROOT),str(ROOT/'tests')]
load_dotenv(ROOT.parent/'.env')
from tests.test_planner_v2 import PlannerV2Tests,action
from app.agents.planner_v2 import BusinessUnderstanding
from app.agents.chat_understanding import Understanding
from app.agents.response_agent import GroundedResponse
from app.workflows.planner_v2_workflow import PlannerV2Workflow,PlannerV2Request
from app.workflows.chat_workflow import ChatWorkflow,UnifiedChatRequest
from app.workflows.draft_planning_workflow import DraftPlanningWorkflow
from app.modules.trip_planner.schemas import TripRequest
from app.memory.conversation_store import ConversationStore
from app.database.repositories.trip_draft_repository import TripDraftRepository
from app.llm.telemetry import capture
from tests import test_recommendation as fixtures

parser=argparse.ArgumentParser();parser.add_argument('--live',action='store_true');args=parser.parse_args()
if args.live and not (os.getenv('GEMINI_API_KEY') and os.getenv('GEMINI_MODEL')):raise RuntimeError('Configure Gemini env before live evaluation')
CASES=[
 {'id':'P01','active':False,'text':'Tôi chỉ đang cân nhắc Đà Nẵng 2 ngày từ 25/12/2099, 2 người, ô tô, 9h-18h, thích biển. Chưa tạo lịch nhé, đi vậy có hợp lý không?',
  'actions':[action(fields=PlannerV2Tests.fields())],'legacy':'trip_planning','fields':PlannerV2Tests.fields(),'expected':'read'},
 {'id':'P02','active':True,'text':'Nếu bỏ địa điểm đầu tiên của ngày 1 thì lịch có nhẹ nhàng hơn không? Tôi chỉ hỏi, chưa sửa.',
  'actions':[action('QUERY_PLAN')],'legacy':'replanning','fields':{'modification_day':1,'remove_text':'điểm đầu tiên'},'expected':'read'},
 {'id':'P03','active':True,'text':'Hãy bỏ địa điểm đầu tiên của ngày 1, giữ nguyên ngày 2.',
  'actions':[action('MODIFY_PLAN','EXECUTE',{'modification_day':1,'remove_text':'điểm đầu tiên'})],'legacy':'replanning','fields':{'modification_day':1,'remove_text':'điểm đầu tiên'},'expected':'remove'},
 {'id':'P04','active':False,'draft':{'city':'Đà Nẵng','days':3},'text':'Đổi thành 4 ngày, vẫn giữ điểm đến.',
  'actions':[action('UPDATE_REQUIREMENTS','COLLECT',{'days':4})],'legacy':'trip_planning','fields':{'days':4},'expected':'update'},
 {'id':'P05','active':True,'text':'Giải thích tại sao lịch ngày 1 phù hợp sở thích biển của tôi, không đổi gì cả.',
  'actions':[action('QUERY_PLAN')],'legacy':'view_trip','fields':{},'expected':'read'},
 {'id':'P06','active':True,'text':'Đề xuất một phương án đổi thành 3 ngày để tôi cân nhắc, chưa áp dụng nhé.',
  'actions':[action('UPDATE_REQUIREMENTS','PROPOSE',{'days':3})],'legacy':'trip_planning','fields':{'days':3},'expected':'proposal'},
]
rows=[]
for case in CASES:
 for variant in ('v1','v2'):
  fixture=fixtures.APITests();fixture.setUp()
  try:
   fixture.seed(*(fixtures.place(str(i),name='Bãi biển '+str(i),duration_minutes=60) for i in range(8)))
   rec=fixture.app.state.recommendation;memory=ConversationStore(rec.store);conv=memory.get(None,'u')
   if variant=='v2':conv.update(chat_variant='planner_v2',phase='PLAN_READY' if case['active'] else 'COLLECTING_REQUIREMENTS')
   active=None
   with patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=PlannerV2Tests.matrix):
    if case['active']:
     active=DraftPlanningWorkflow(rec).create(TripRequest(user_id='u',routing_provider='ors',allow_estimated_routes=False,**PlannerV2Tests.fields()))
     conv['draft_plan_id']=active['draft_id'];conv['draft']={k:v for k,v in active['request'].items() if k!='user_id'}
    else:conv['draft']=copy.deepcopy(case.get('draft',{}))
    memory.save('u',conv);before=copy.deepcopy(active)
    def generate(client,system,payload,schema):
     if schema is BusinessUnderstanding:return BusinessUnderstanding(actions=case['actions'],answer='Mình đang tư vấn phương án, chưa áp dụng thay đổi.')
     if schema is Understanding:return Understanding(intent=case['legacy'],fields=case['fields'],answer='Mình đang cân nhắc phương án cho chuyến đi.')
     if schema is GroundedResponse:return GroundedResponse(answer='Bạn xem phương án lịch bên cạnh nhé.')
     raise AssertionError('Unexpected schema')
    request_class=PlannerV2Request if variant=='v2' else UnifiedChatRequest
    body=request_class(user_id='u',message=case['text'],conversation_id=conv['conversation_id'],use_llm=True,preview_only=True)
    workflow=PlannerV2Workflow(rec) if variant=='v2' else ChatWorkflow(rec)
    started=time.perf_counter()
    with capture() as events:
     if args.live:result=workflow.run(body)
     else:
      with patch('app.llm.client.GeminiClient.generate',autospec=True,side_effect=generate):result=workflow.run(body)
    latency=(time.perf_counter()-started)*1000
   after=memory.get(conv['conversation_id'],'u')
   current=TripDraftRepository(rec.store).get(after['draft_plan_id'],'u') if after.get('draft_plan_id') else None
   changed=before!=current
   expected=case['expected'];checks={}
   if expected in ('read','proposal'):checks['no_plan_change']=not changed
   if expected=='proposal':checks['pending_proposal']=bool(after.get('pending_action'))
   if expected=='update':checks.update(days=after['draft'].get('days')==4,city=after['draft'].get('city')=='Đà Nẵng',no_plan=current is None)
   if expected=='remove':
    checks['edited']=bool(current and current['result']['days'][0]['activities'] and len(current['result']['days'][0]['activities'])==len(before['result']['days'][0]['activities'])-1)
    checks['other_day_preserved']=bool(current and current['result']['days'][1]==before['result']['days'][1])
   blocked=result.get('status')=='temporarily_unavailable'
   rows.append({'id':case['id'],'variant':variant,'input':case['text'],'expected':expected,
    'status':'BLOCKED' if blocked else 'PASS' if all(checks.values()) else 'FAIL','checks':checks,
    'actual_status':result.get('status'),'intents':result.get('intents',[result.get('intent')]),'response':result.get('message') or (result.get('result') or {}).get('answer'),
    'latency_ms':round(latency,2),'tokens':sum(e.get('total_tokens') or 0 for e in events if e['kind']=='llm_response'),
    'llm_attempts':sum(e['kind']=='llm_attempt' for e in events),'tools':[e['name'] for e in events if e['kind']=='tool'],'plan_changed':changed})
   print(case['id'],variant,rows[-1]['status'],flush=True)
  finally:fixture.tearDown()
summary={}
for variant in ('v1','v2'):
 subset=[r for r in rows if r['variant']==variant];eligible=[r for r in subset if r['status']!='BLOCKED']
 summary[variant]={'passed':sum(r['status']=='PASS' for r in subset),'failed':sum(r['status']=='FAIL' for r in subset),'blocked':sum(r['status']=='BLOCKED' for r in subset),
  'behavior_success_rate':sum(r['status']=='PASS' for r in eligible)/max(1,len(eligible)),
  'average_tokens':sum(r['tokens'] for r in subset)/len(subset) if args.live else None,
  'average_latency_ms':sum(r['latency_ms'] for r in subset)/len(subset)}
out=ROOT/'evaluation'/'planner-v2';out.mkdir(parents=True,exist_ok=True)
(out/('live-comparison.json' if args.live else 'controlled-comparison.json')).write_text(json.dumps({
 'mode':'real_Gemini' if args.live else 'controlled_structured_decisions',
 'scope':'Six paired business-policy scenarios; synthetic isolated catalog, mocked ORS, real validator. Not a general LLM accuracy or real-world routing benchmark.',
 'summary':summary,'cases':rows},ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(summary),flush=True)
