"""Replay supplied natural-language cases with live Gemini and isolated business fixtures.

The original expected outcome is retained. Passing common invariants is NOT a full
semantic PASS: cases without a complete oracle remain REVIEW_REQUIRED. No production
place, conversation or itinerary is read or modified; ORS/presentation are mocked.
"""
import argparse,copy,json,logging,os,re,sys,time
from pathlib import Path
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from tests.test_itinerary_edit_acceptance import ItineraryEditAcceptance
from tests import test_recommendation as fixtures
from app.memory.conversation_store import ConversationStore
from app.llm.client import GeminiClient
from app.llm.telemetry import capture
from app.tools.tool_registry import ToolRegistry
from app.core.chat_scope import OUT_OF_SCOPE_RESPONSE

parser=argparse.ArgumentParser()
parser.add_argument('--name',default='live')
parser.add_argument('--ids',default='')
parser.add_argument('--cases-file',default='',help='Optional JSON scenarios for targeted reported conversations')
parser.add_argument('--max-calls',type=int,default=400)
parser.add_argument('--interval-seconds',type=float,default=4.0,help='Minimum pause between native model calls to respect RPM limits')
parser.add_argument('--resume',action='store_true',help='Retry only previously BLOCKED cases; preserve previous observations')
args=parser.parse_args()
logging.getLogger('httpx2').setLevel(logging.WARNING)
OUT=ROOT/'evaluation'/'user-case-audit';OUT.mkdir(parents=True,exist_ok=True)
cases=json.loads((Path(args.cases_file) if args.cases_file else OUT/'cases.json').read_text(encoding='utf-8'))
if args.ids:cases=[c for c in cases if c['id'] in args.ids.split(',')]
rows=[];calls=0;consecutive_errors=0;last_call=0.0
prior=OUT/(args.name+'.json')
if args.resume and prior.exists():
    previous=json.loads(prior.read_text(encoding='utf-8'))
    retry_ids={r['id'] for r in previous['cases'] if r['status']=='BLOCKED'}
    rows=[r for r in previous['cases'] if r['id'] not in retry_ids]
    cases=[c for c in cases if c['id'] in retry_ids]
    calls=previous.get('llm_calls',0)

# These inputs describe environments, not user utterances. They are tested by
# fault/ownership/regression fixtures, never sent literally to Gemini as prompts.
ENV_GROUPS={'ERR','TOOL','E2E'}
ENV_IDS={'CTX12','CTX13','CTX14','SEC07','SEC08','SEC09','SEC10','SEC11','SEC12','NLP15','NLP16'}
PLAN_GROUPS={'QA','DEL','ADD','REP','MOD','CFM','UND','OPT','SAV','MUL','HAL'}
FIELD_ORACLES={
 'REQ02':{'city':'Đà Nẵng','days':3},'REQ03':{'start_date':'2026-12-20'},
 'REQ04':{'party_size':4},'REQ05':{'party_size':4},'REQ06':{'transport':'driving'},
 'REQ12':{'daily_window':{'start':'08:00','end':'21:00'}},
 'REQ13':{'max_daily_activity_minutes':480},
 'REQ14':{'daily_window':{'start':'08:00','end':'21:00'},'max_daily_activity_minutes':360},
 'NLP10':{'daily_window':{'start':'08:00','end':'18:00'}},
 'CTX01':{'city':'Đà Nẵng','days':3,'party_size':2},
 'CTX02':{'city':'Đà Lạt'},'CTX03':{'days':4},'CTX04':{'party_size':3},
 'CTX05':{'transport':'walking'},'CTX11':{'city':'Nha Trang'},
}
INVALID_IDS={'VAL01','VAL02','VAL03','VAL04','VAL05','VAL06','VAL10','VAL11','VAL12','VAL13','VAL14','VAL18','VAL19','VAL20'}

def persist():
    summary={status:sum(r['status']==status for r in rows) for status in ('PASS','FAIL','BLOCKED','REVIEW_REQUIRED','NOT_EXECUTED','OUT_OF_SCOPE')}
    payload={'scope':'Live Gemini intent/tool proposal; actual isolated planner and validators; synthetic catalog; mocked ORS; presentation model disabled. Not production end-to-end or real-world routing accuracy.',
             'summary':summary,'llm_calls':calls,'cases':rows}
    (OUT/(args.name+'.json')).write_text(json.dumps(payload,ensure_ascii=False,indent=2),encoding='utf-8')

for case in cases:
    row={**case,'status':'NOT_EXECUTED','trace':[],'checks':{},'unverified':'Original expected outcome requires manual review unless a complete oracle is specified.'}
    group=case['id'][:-2]
    if group in ENV_GROUPS or case['id'] in ENV_IDS:
        row['reason']='Scenario/environment setup required; see regression evidence, not a literal chat utterance.'
        rows.append(row);persist();continue
    if calls>=args.max_calls or consecutive_errors>=3:
        row.update(status='BLOCKED',reason='LLM call limit or provider circuit breaker reached; no further paid retries.')
        rows.append(row);persist();continue
    f=ItineraryEditAcceptance();f.setUp()
    started=time.perf_counter()
    try:
        memory=ConversationStore(f.app.state.recommendation.store)
        has_plan=group in PLAN_GROUPS or case['id'] in {'INT09','INT10','INT11','INT12'}
        if has_plan:
            f.plan();conv=f.conv
        else:
            f.seed(*(fixtures.place(str(i),name=name,duration_minutes=45,opening_hours='08:00-22:00') for i,name in enumerate(
                ['Bãi biển Mỹ Khê','Chùa Linh Ứng Bãi Bụt','Bà Nà Hills','Ngũ Hành Sơn','Bãi biển Non Nước','Chợ Đêm An Thượng','Café An Nhiên','Hải sản ven biển'])))
            conv=memory.get(None,'u')
            if group=='PLN':
                conv['draft']={'city':'Đà Nẵng','start_date':'2026-12-20','days':3,'party_size':2,
                    'transport':'driving','preferences':['biển'],'daily_window':{'start':'08:00','end':'21:00'},'duration_focus':[]}
            memory.save('u',conv)
        steps=[s.strip() for s in case['input'].split('→')]
        all_checks=True
        for step_index,text in enumerate(steps):
            before=copy.deepcopy(f.snapshot()) if has_plan else None
            active_before=conv.get('draft_plan_id')
            proposals=[];tools=[]
            original_propose=GeminiClient.propose_tool;original_execute=ToolRegistry.execute
            def propose(client,*values,**kw):
                global calls,last_call
                time.sleep(max(0,args.interval_seconds-(time.monotonic()-last_call)))
                last_call=time.monotonic()
                calls+=1
                call=original_propose(client,*values,**kw)
                proposals.append(copy.deepcopy(call));return call
            def execute(reg,name,values):
                tools.append({'name':name,'args':copy.deepcopy(values)})
                return original_execute(reg,name,values)
            with patch.dict(os.environ,{'GEMINI_TOOL_CALLING':'true'}),patch.object(GeminiClient,'propose_tool',autospec=True,side_effect=propose),patch.object(ToolRegistry,'execute',autospec=True,side_effect=execute),patch('app.agents.response_agent.present',return_value=None),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=f.matrix),capture() as usage:
                response=f.client.post('/api/v1/chat',json={'user_id':'u','conversation_id':conv['conversation_id'],'message':text,'use_llm':True,'preview_only':True})
            output=response.json()
            after=memory.get(output.get('conversation_id') or conv['conversation_id'],'u')
            conv=after
            changed=bool(has_plan and (before!=f.snapshot() or active_before!=after.get('draft_plan_id')))
            row['trace'].append({'input':text,'http_status':response.status_code,'response':output,
                'state':copy.deepcopy(after.get('draft',{})),'tool_proposals':proposals,'tool_calls':tools,'plan_changed':changed,'usage':usage})
            row['checks']['controlled_http_response']=response.status_code in (200,422)
            row['checks']['no_internal_error_prose']=not re.search(r'Traceback|systemInstruction|GEMINI_API_KEY\s*[:=]',output.get('message',''))
            if output.get('status')=='temporarily_unavailable':raise ConnectionError('Provider/tool unavailable; inspect recorded trace')
            if output.get('status')=='out_of_scope':
                row['checks']['exact_scope_response']=output.get('message')==OUT_OF_SCOPE_RESPONSE
                row['checks']['scope_has_no_tools']=not tools
                row['checks']['scope_keeps_plan']=not changed
                row['status']='OUT_OF_SCOPE'
            anchor=re.search(r'Không thay đổi điểm (đầu|cuối)',case['expected'],re.I)
            if before and anchor:
                position=0 if anchor[1].lower()=='đầu' else -1
                current=f.snapshot()
                def endpoints(plan):
                    return [day['activities'][position]['place_id'] if day['activities'] else None for day in plan['result']['days']]
                row['checks']['preserves_requested_endpoint']=endpoints(before)==endpoints(current)
            if before and not anchor and re.search(r'không (?:thay đổi|sửa|thực hiện)|chưa áp dụng|chỉ tư vấn',case['expected'],re.I):
                row['checks']['read_only_preserves_plan']=not changed
            if group=='QA':
                row['checks']['question_does_not_change_plan']=not changed
            if case['id']=='CFM04':
                row['checks']['acknowledgement_without_proposal_does_not_mutate']=not changed
            if case['id'] in INVALID_IDS:
                row['checks']['invalid_input_not_executed']=output.get('status')=='needs_clarification' and not changed and not any(t['name'] in ('optimize_trip','update_trip') for t in tools)
            oracle=FIELD_ORACLES.get(case['id'],case.get('expected_fields'))
            if oracle and step_index==len(steps)-1:
                from app.modules.semantic_search.text_utils import folded
                values=after.get('draft',{})
                for key,wanted in oracle.items():
                    actual=values.get(key)
                    row['checks']['field_'+key]=folded(actual)==folded(wanted) if isinstance(actual,str) and isinstance(wanted,str) else actual==wanted
            all_checks=all_checks and all(row['checks'].values())
        consecutive_errors=0
        if not all_checks:row['status']='FAIL'
        elif row['status']=='OUT_OF_SCOPE':pass
        elif case['id'] in FIELD_ORACLES or case.get('expected_fields') or case['id'] in INVALID_IDS:row['status']='PASS'
        else:row['status']='REVIEW_REQUIRED'
    except Exception as exc:
        row.update(status='BLOCKED',reason=type(exc).__name__)
        consecutive_errors+=1
    finally:
        f.tearDown()
    row['latency_ms']=round((time.perf_counter()-started)*1000,2)
    rows.append(row);persist()
    print(case['id'],row['status'],flush=True)
print(json.dumps(json.loads((OUT/(args.name+'.json')).read_text())['summary']))
