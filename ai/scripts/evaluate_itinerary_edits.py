"""Small live edit audit: real Gemini, synthetic isolated catalog, mocked ORS."""
import copy,json,sys,time
from pathlib import Path
from unittest.mock import patch
from dotenv import load_dotenv
ROOT=Path(__file__).resolve().parents[1];sys.path[:0]=[str(ROOT),str(ROOT/'tests')]
load_dotenv(ROOT.parent/'.env')
from tests.test_itinerary_edit_acceptance import ItineraryEditAcceptance
from app.workflows.chat_workflow import ChatWorkflow,UnifiedChatRequest
from app.llm.telemetry import capture

rows=[];stop=False
cases=('proposal_confirmation',) if '--proposal' in sys.argv else ('calendar_day','hypothetical','pending_add_day','scoped_window')
for case in cases:
    if stop:
        rows.append({'id':case,'status':'BLOCKED','reason':'Stopped after provider failure to preserve quota'});continue
    fixture=ItineraryEditAcceptance();fixture.setUp()
    try:
        fixture.plan()
        from tests import test_recommendation as fixtures
        fixture.seed(fixtures.place('foreign-a',name='東京'),fixtures.place('foreign-b',name='海鮮'))
        old=copy.deepcopy(fixture.old);rec=fixture.app.state.recommendation
        first=fixture.first(2)['name']
        messages={'calendar_day':['Ngày 27/12/2099 bỏ '+first],
                  'hypothetical':['Nếu bỏ điểm đầu ngày 1 thì có nhẹ hơn không? Tôi chỉ hỏi, chưa sửa.'],
                  'pending_add_day':['Thêm Chùa Nam Hải vào lịch.','Ngày 2'],
                  'scoped_window':['Ngày 2 chỉ tham quan từ 10h đến 18h, giữ nguyên các ngày khác.'],
                  'proposal_confirmation':['Đề xuất thay '+first+' bằng một điểm tâm linh, chưa áp dụng nhé.','Đồng ý áp dụng phương án đó.']}[case]
        outputs=[];started=time.perf_counter()
        with capture() as events,patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=fixture.matrix):
            for text in messages:
                result=ChatWorkflow(rec).run(UnifiedChatRequest(user_id='u',conversation_id=fixture.conv['conversation_id'],message=text,use_llm=True,preview_only=True))
                outputs.append(result)
                if case=='proposal_confirmation' and len(outputs)==1:
                    proposal_unchanged=fixture.snapshot()==old
                    proposal=fixture.state().get('edit_proposal')
                if result.get('status')=='temporarily_unavailable':stop=True;break
        after=fixture.snapshot();checks={}
        if case=='hypothetical':checks['no_mutation']=after==old
        else:
            checks['updated']=after['version']==old['version']+1
            checks['unaffected_days']=all(a==b for a,b in zip(old['result']['days'],after['result']['days']) if a['day']!=2)
            if case=='calendar_day':checks['removed']=first not in [a['name'] for a in after['result']['days'][1]['activities']]
            if case=='pending_add_day':checks['added']='9' in [a['place_id'] for a in after['result']['days'][1]['activities']]
            if case=='scoped_window':checks['window']=after['result']['days'][1]['window']=={'start':'10:00','end':'18:00'}
            if case=='proposal_confirmation':
                checks['proposal_readonly']=proposal_unchanged
                checks['proposal_ready']=outputs[0].get('status')=='proposal_ready'
                checks['exact_replacement']=bool(proposal and proposal['edit']['add_place_ids'][0] in [a['place_id'] for a in after['result']['days'][1]['activities']])
        attempts=sum(e['kind']=='llm_attempt' for e in events);responses=sum(e['kind']=='llm_response' for e in events)
        row={'id':case,'input_sequence':messages,'status':'BLOCKED' if stop else 'PASS' if all(checks.values()) else 'FAIL',
             'checks':checks,'responses':[{'status':o.get('status'),'message':o.get('message'),'intent':o.get('intent')} for o in outputs],
             'tools':[e['name'] for e in events if e['kind']=='tool'],'llm_attempts':attempts,
             'tokens':sum(e.get('total_tokens') or 0 for e in events if e['kind']=='llm_response'),
             'latency_ms':round((time.perf_counter()-started)*1000,2)}
        rows.append(row);print(case,row['status'],flush=True)
        if attempts>responses:stop=True
    finally:fixture.tearDown()
out=ROOT/'evaluation'/'itinerary-edit';out.mkdir(parents=True,exist_ok=True)
summary={s:sum(r['status']==s for r in rows) for s in ('PASS','FAIL','BLOCKED')}
(out/('live-proposal.json' if '--proposal' in sys.argv else 'live.json')).write_text(json.dumps({'scope':'Real Gemini, mocked ORS, synthetic catalog; validator/storage real. Exploratory cases, not a general LLM accuracy claim.',
    'summary':summary,'cases':rows},ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(summary),flush=True)
