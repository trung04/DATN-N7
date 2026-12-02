"""Small real-LLM holdout. No itinerary tools, no routing calls, max 12 requests."""
import argparse,json,statistics,sys,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT))
from dotenv import load_dotenv
load_dotenv(ROOT.parent/'.env',override=False)
from app.agents.chat_understanding import understand
from app.llm.telemetry import capture
parser=argparse.ArgumentParser();parser.add_argument('--phase',choices=('before','after'),default='after');parser.add_argument('--subset',choices=('all','holdout'),default='all');parser.add_argument('--repeats',type=int,choices=(1,2),default=1);args=parser.parse_args()
base={'city':'Đà Nẵng','days':3,'start_date':'2026-12-26','party_size':2,'transport':'driving','preferences':['biển','ẩm thực'],'daily_window':{'start':'08:00','end':'20:00'}}
cases=[
 ('LIVE01','Xin chào',{},False,['general_chat'],{}),
 ('LIVE02','Lập lịch Đà Nẵng 3 ngày từ 26/12/2026, 2 người, ô tô, từ 8h đến 20h, thích biển và ẩm thực, ưu tiên thời gian cho biển',{},False,['trip_planning'],{'days':3,'party_size':2,'transport':'driving','daily_window':{'start':'08:00','end':'20:00'}}),
 ('LIVE03','Khởi hành ngày 26/12/2026',{'city':'Đà Nẵng','days':3},False,['provide_requirements','trip_planning'],{'start_date':'2026-12-26'}),
 ('LIVE04','Ngày hai bỏ Công viên biển Hà Khê',base,True,['replanning'],{'modification_day':2}),
 ('LIVE05','Tôi muốn dành nhiều thời gian hơn cho Công viên biển Hà Khê',base,True,['replanning','trip_planning','provide_requirements'],{}),
 ('LIVE06','Thôi hủy thao tác đang chờ, giữ nguyên lịch',base,True,['cancel_action'],{}),
 ('LIVE07','Cho tôi xem lại lịch đang mở',base,True,['view_trip'],{}),
 ('LIVE08','Quay lại lịch trước lần sửa vừa rồi',base,True,['restore_trip'],{}),
 ('LIVE09','Tìm khách sạn có bể bơi',{},False,['out_of_scope'],{})]
if args.phase=='after':
 cases.extend([
 ('HOLD10','Tạo chuyến Hội An hai ngày từ 29/12/2026, ba người, đi xe đạp, mỗi ngày 09:00–17:00; thích văn hóa, tự phân bổ thời gian',{},False,['trip_planning'],{'days':2,'party_size':3,'transport':'cycling','daily_window':{'start':'09:00','end':'17:00'}}),
 ('HOLD11','Tôi muốn nghỉ nhiều thời gian hơn ở Chùa Linh Ứng, không phải xóa chỗ đó',base,True,['trip_planning','replanning','provide_requirements'],{}),
 ('HOLD12','Bỏ điểm cuối cùng của ngày thứ hai',base,True,['replanning'],{'modification_day':2})])
if args.subset=='holdout':cases=[case for case in cases if case[0].startswith('HOLD')]
records=[]
for index in range(args.repeats):
 for cid,message,draft,has_trip,intents,expected in cases:
  if len(records)>=12:break
  context={'draft':draft,'messages':[],'active_task':'trip_planning' if draft else None,'trip_summary':[{'day':2,'places':['Công viên biển Hà Khê','Bãi biển Mỹ Khê']}] if has_trip else []}
  started=time.perf_counter();entry={'test_id':cid,'repeat':index+1,'mode':'real_llm_classifier_only','split':'holdout' if cid.startswith('HOLD') else 'diagnostic','input':message,'initial_state':context,'expected_intent':intents,'expected_requirements':expected,'expected_tool_calls':'not executed in classifier-only experiment'}
  with capture() as events:
   try:
    decision=understand(message,context,has_trip);fields=decision.fields.model_dump(mode='json',exclude_none=True)
    matches={key:fields.get(key)==value for key,value in expected.items()}
    priority_ok=(not any(fields.get(k) for k in ('remove_text','replacement_query','add_text')) and bool(fields.get('duration_focus'))) if cid=='LIVE05' else True
    entry.update(actual_intent=decision.intent,actual_requirements=fields,response=decision.answer,intent_correct=decision.intent in intents,field_matches=matches,priority_separation_correct=priority_ok,status='PASS' if decision.intent in intents and all(matches.values()) and priority_ok else 'FAIL')
   except Exception as exc:entry.update(status='BLOCKED',error_type=type(exc).__name__)
  entry.update(latency_ms=(time.perf_counter()-started)*1000,usage=events);records.append(entry)
  print(cid,entry['status'],flush=True)
completed=[r for r in records if r['status']!='BLOCKED'];field_values=[v for r in completed for v in r.get('field_matches',{}).values()];latencies=sorted(r['latency_ms'] for r in records);tokens=[e['total_tokens'] for r in records for e in r['usage'] if e['kind']=='llm_response' and e.get('total_tokens') is not None]
summary={'total':len(records),'pass':sum(r['status']=='PASS' for r in records),'fail':sum(r['status']=='FAIL' for r in records),'blocked':sum(r['status']=='BLOCKED' for r in records),'intent_accuracy':sum(r.get('intent_correct',False) for r in completed)/len(completed) if completed else None,'selected_field_accuracy':sum(field_values)/len(field_values) if field_values else None,'evaluated_fields':len(field_values),'average_latency_ms':statistics.mean(latencies) if latencies else None,'p95_latency_ms':latencies[min(len(latencies)-1,int(len(latencies)*.95))] if latencies else None,'total_provider_reported_tokens':sum(tokens) if tokens else None,'average_tokens_per_response':statistics.mean(tokens) if tokens else None,'llm_attempts':sum(e['kind']=='llm_attempt' for r in records for e in r['usage']),'limitations':'Small classifier holdout, not a 95% acceptance claim; no real business-tool Task Success/Feasibility/Modification metrics measured.'}
out=ROOT/'evaluation'/'planner-audit';out.mkdir(parents=True,exist_ok=True);(out/('llm-'+args.phase+('-holdout' if args.subset=='holdout' else '')+'.json')).write_text(json.dumps({'summary':summary,'cases':records},ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(summary),flush=True)
