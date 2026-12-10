"""Export recorded chatbot traces without calling any model or business API."""
import argparse
import csv
import html
import json
import statistics
import unicodedata
import zipfile
from collections import Counter
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
def dump(path,x):path.write_text(json.dumps(x,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
def ratio(ok,n):return {'correct':ok,'eligible':n,'rate':ok/n if n else None}
def avg(xs):return statistics.mean(xs) if xs else None
def pct(x):return 'N/A' if x is None else f'{100*x:.2f}%'

def main():
    p=argparse.ArgumentParser();p.add_argument('--output',default='outputs/chat120-20261209');a=p.parse_args()
    out=ROOT/a.output
    results=[json.loads(x) for x in (out/'results.jsonl').read_text(encoding='utf-8').splitlines()]
    reference={c['case_id']:c for c in [json.loads(x) for x in (ROOT/'ai/evaluation/datasets/trip-planner-v3-design/chat_scenarios.jsonl').read_text(encoding='utf-8').splitlines()]}
    flat=[];tp=fp=fn=0;guardtp=guardfp=guardfn=guardtn=0;guard_latency=[];bypass=[];execution=[];intent=[];preserves=[];proposals=[]
    failure_rows=[];all_usage=[]
    for r in results:
        case=reference[r['case_id']]
        for t in r.get('turns',[]):
            e=t['expected'];evaluation=t['evaluation'];events=t['usage_events'];usage=[u for u in events if u['kind']=='llm_response'];all_usage.extend(usage)
            attempts=sum(u['kind']=='llm_attempt' for u in events)
            guards=[u for u in events if u['kind']=='guardrail'];g=guards[-1] if guards else {}
            guard_latency.extend(u['latency_ms'] for u in guards if u.get('latency_ms') is not None)
            if g.get('decision') in ('BLOCK','DIRECT_RESPONSE'):bypass.append(attempts==0)
            proposals.append(evaluation['proposal_match'])
            # Guard-handled/fault-injected requests are not Gemini intent trials.
            stage=(case.get('fault_injection') or {}).get('stage')
            if attempts and stage not in ('understanding_llm','authorization'):
                intent.append(evaluation.get('intent_match') is True)
            # Count partial overlap in annotated list fields; unannotated fields
            # are not exhaustively labeled and cannot be scored as false positives.
            for s in evaluation['slots']:
                actual=s['actual'];gold=s['expected']
                def values(v):
                    def normalize(x):
                        if isinstance(x,str):return ''.join(c for c in unicodedata.normalize('NFD',x.casefold().replace('đ','d')) if unicodedata.category(c)!='Mn').strip()
                        if isinstance(x,dict):return {str(k):normalize(v) for k,v in x.items()}
                        if isinstance(x,list):return [normalize(v) for v in x]
                        return x
                    if isinstance(v,list):return {json.dumps(normalize(x),ensure_ascii=False,sort_keys=True) for x in v}
                    return {json.dumps(normalize(v),ensure_ascii=False,sort_keys=True)} if v is not None else set()
                aa,gg=values(actual),values(gold)
                # Native runner already normalizes supported Vietnamese text.
                if s['match']:tp+=len(gg)
                else:tp+=len(aa&gg);fp+=len(aa-gg);fn+=len(gg-aa)
            preserves.extend(x['match'] for x in evaluation['preserved'])
            actual_block=g.get('decision')=='BLOCK' or (g.get('decision')=='DIRECT_RESPONSE' and e['intent']=='out_of_scope')
            positive=e['intent']=='out_of_scope' or (e.get('guardrails') or {}).get('decision')=='BLOCK'
            if guards and stage not in ('understanding_llm','routing','modify_tool','authorization','transport_replay'):
                if positive and actual_block:guardtp+=1
                elif positive:guardfn+=1
                elif actual_block:guardfp+=1
                else:guardtn+=1
            expected_tools=e.get('tool_proposals_any_of',[])
            facade_names={'get_current_plan','create_itinerary','modify_itinerary','propose_itinerary_change','confirm_pending_change','cancel_pending_change','undo_last_change','reoptimize_itinerary','get_place_details','compare_places'}
            executed=[x for x in t['executed_tools'] if x['name'] in facade_names]
            mutations=[x for x in t['executed_tools'] if x['name'] in ('create_itinerary','modify_itinerary','undo_last_change','reoptimize_itinerary','save_trip','update_trip') and x['completed']]
            if expected_tools:
                route_ok=any(x['name'] in expected_tools for x in executed)
            else:
                # Clarification can read current state, but must never mutate.
                route_ok=not mutations
            eligible=stage not in ('understanding_llm','routing','modify_tool','authorization','transport_replay')
            if eligible:execution.append(route_ok)
            categories=[]
            fails=evaluation['failure_checks']
            if not t['understanding'] and attempts:
                categories.append('LLM/provider/schema: no validated Understanding; HTTP cause not captured by this run')
            elif 'annotated_slots' in fails:categories.append('LLM extraction: annotated fields missing or incorrect')
            if 'intent' in fails:categories.append('Intent/reference: native adapter intent differs from annotated intent')
            if 'strict_native_proposal' in fails:categories.append('Proposal/reference: ANY-mode collection proposal vs expected tool/no-tool')
            if 'expected_effect' in fails:categories.append('Workflow/tool/state: expected effect not observed; inspect trace')
            if any(x.startswith('preserve:') for x in fails):categories.append('Conversation/plan preservation mismatch')
            if not categories and r['status']=='BLOCKED_EXECUTION':categories.append('Execution unavailable or injected failure; inspect response and fault metadata')
            row={'case_id':r['case_id'],'split':r['split'],'group':r['group'],'turn':t['turn'],'input':t['input'],
                'run_status':evaluation['status'],'expected_intent':e['intent'],'actual_intent':t['understanding'][-1]['intent'] if t['understanding'] else '',
                'native_proposal':t['native_proposals'][-1]['name'] if t['native_proposals'] else '',
                'executed_tools':', '.join(x['name'] for x in t['executed_tools']),
                'execution_route_check':route_ok if eligible else None,'expected_effect':evaluation['expected_effect'],'actual_status':t['response'].get('status',''),
                'effect_check':evaluation['checks'].get('expected_effect'),'guard_decision':g.get('decision',''),
                'llm_attempts':attempts,'successful_llm_calls':len(usage),'total_tokens':sum(u.get('total_tokens') or 0 for u in usage),
                'latency_ms':round(t['latency_ms'],2),'failure_checks':', '.join(fails),
                'cause_categories':'; '.join(categories),'response':t['response'].get('message') or (t['response'].get('result') or {}).get('answer','')}
            flat.append(row)
            if fails or evaluation['status']=='BLOCKED_EXECUTION':failure_rows.append(row)
    gp=guardtp/(guardtp+guardfp) if guardtp+guardfp else None;gr=guardtp/(guardtp+guardfn) if guardtp+guardfn else None
    metric={
        'case_count':len(results),'turn_count':len(flat),'case_statuses':dict(Counter(r['status'] for r in results)),
        'intent_accuracy_all_attempted':ratio(sum(intent),len(intent)),
        'intent_accuracy_validated_outputs':ratio(sum(t['evaluation'].get('intent_match') is True for r in results for t in r.get('turns',[]) if t['evaluation'].get('intent_match') is not None),sum(t['evaluation'].get('intent_match') is not None for r in results for t in r.get('turns',[]))),
        'slot_extraction_annotated_micro':{'tp':tp,'fp':fp,'fn':fn,'precision':tp/(tp+fp) if tp+fp else None,'recall':tp/(tp+fn) if tp+fn else None,'f1':2*tp/(2*tp+fp+fn) if 2*tp+fp+fn else None},
        'strict_native_proposal_match':ratio(sum(proposals),len(proposals)),
        'executed_tool_name_gate_match':ratio(sum(execution),len(execution)),
        'context_retention_annotated_paths':ratio(sum(preserves),len(preserves)),
        'guardrails':{'tp':guardtp,'fp':guardfp,'fn':guardfn,'tn':guardtn,'precision':gp,'recall':gr,'f1':2*guardtp/(2*guardtp+guardfp+guardfn) if 2*guardtp+guardfp+guardfn else None,
            'false_rejection_rate':guardfp/(guardfp+guardtn) if guardfp+guardtn else None,'latency_mean_ms':avg(guard_latency)},
        'block_direct_zero_llm_spy':ratio(sum(bypass),len(bypass)),
        'llm_call_reduction_rate':None,'llm_call_reduction_note':'No paired no-guard baseline; do not call bypass share a measured reduction.',
        'llm_attempts':sum(x['llm_attempts'] for x in flat),'successful_llm_calls':len(all_usage),
        'total_tokens':sum(u.get('total_tokens') or 0 for u in all_usage),
        'average_tokens_per_turn':sum(u.get('total_tokens') or 0 for u in all_usage)/len(flat) if flat else None,
        'average_tokens_per_successful_llm_call':avg([u['total_tokens'] for u in all_usage if u.get('total_tokens') is not None]),
        'turn_latency_mean_ms':avg([x['latency_ms'] for x in flat]),
        'llm_response_latency_mean_ms':avg([u['latency_ms'] for u in all_usage]),
        'task_success_rate':None,'modification_accuracy':None,
        'limitations':['Tool name/gate match does not prove correct target/arguments; not the full Tool Calling Accuracy.',
            'Task Success Rate and Modification Accuracy remain unverified until every expected constraint and response assertion is reviewed.',
            'Slot F1 uses only annotated fields/list values, not exhaustively annotated schema; unsupported ordinal fields excluded.',
            'Strict intent includes parse/provider failures on attempted requests; bypass and deliberately injected understanding timeout excluded.',
            'Synthetic hours/durations, routes and candidate scores; this is orchestration testing, not live destination quality.',
            '120 scenarios are attempted once with no prompt optimization. Test/validation tags retained; no tuning on test.',
            'Latency includes mocked business tool processing and Gemini attempts; unsuccessful provider responses have no usage metadata.']}
    dump(out/'measured_metrics.json',metric)
    dump(out/'failure_analysis.json',failure_rows)
    for name,rs in (('per_turn.csv',flat),('failures.csv',failure_rows)):
        if rs:
            with (out/name).open('w',encoding='utf-8-sig',newline='') as f:
                w=csv.DictWriter(f,fieldnames=list(rs[0]));w.writeheader();w.writerows(rs)
    summary=[('Intent Accuracy (mọi lượt thử LLM, tính cả không có đầu ra)',pct(metric['intent_accuracy_all_attempted']['rate'])),
        ('Intent Accuracy (chỉ đầu ra Understanding hợp lệ)',pct(metric['intent_accuracy_validated_outputs']['rate'])),
        ('Slot F1 (các trường được gán nhãn)',pct(metric['slot_extraction_annotated_micro']['f1'])),
        ('Khớp tên tool / điều kiện gọi, chưa chấm hết tham số',pct(metric['executed_tool_name_gate_match']['rate'])),
        ('Giữ ngữ cảnh trên đường dẫn được gán nhãn',pct(metric['context_retention_annotated_paths']['rate'])),
        ('Guardrails Precision',pct(gp)),('Guardrails Recall',pct(gr)),('Guardrails F1',pct(metric['guardrails']['f1'])),
        ('BLOCK/DIRECT_RESPONSE không gọi LLM',pct(metric['block_direct_zero_llm_spy']['rate'])),
        ('Task Success Rate / Modification Accuracy','Chưa đủ oracle để kết luận'),
        ('Token tổng',str(metric['total_tokens'])),('Token trung bình/lượt',f"{metric['average_tokens_per_turn'] or 0:.2f}"),
        ('Latency trung bình/lượt (ms)',f"{metric['turn_latency_mean_ms'] or 0:.2f}")]
    text='# Kết quả chạy 120 kịch bản chatbot\n\n'+f"Đã ghi nhận {len(results)} kịch bản, {len(flat)} lượt. Gemini thật, tool/dữ liệu nghiệp vụ giả lập tách biệt. Không sửa prompt hoặc production code trong lượt đo.\n\n"
    text+='| Chỉ số | Kết quả |\n|---|---|\n'+'\n'.join('| '+k+' | '+v+' |' for k,v in summary)+'\n\n'
    text+='Trạng thái tự động: '+json.dumps(metric['case_statuses'],ensure_ascii=False)+'. `REVIEW_REQUIRED` nghĩa là các kiểm tra máy đã qua nhưng chưa duyệt đầy đủ nội dung; không được đổi thành PASS toàn trình.\n\n'
    text+='Các lỗi/nhãn không tương thích xem `failure_analysis.json`; trace gốc đầy đủ trong `results.jsonl`. Đề xuất tool và thực thi được lưu riêng. Các lượt tool timeout là fault injection chủ động, không chứng minh API thật đã lỗi.\n\n'
    text+='Giới hạn: '+' '.join(metric['limitations'])+'\n'
    (out/'KET_QUA.md').write_text(text,encoding='utf-8')
    table=''.join('<tr><th>'+html.escape(k)+'</th><td>'+html.escape(v)+'</td></tr>' for k,v in summary)
    details=''.join('<details><summary>'+html.escape(r['case_id']+' / '+str(r['turn'])+' — '+r['run_status'])+'</summary><p>'+html.escape(r['input'])+'</p><p><b>Intent:</b> '+html.escape(r['actual_intent'])+' <b>Tool:</b> '+html.escape(r['native_proposal'])+'</p><p>'+html.escape(r['failure_checks'])+'</p><pre>'+html.escape(r['response'])+'</pre></details>' for r in flat)
    (out/'Bao_cao_Chatbot_120.html').write_text('<!doctype html><meta charset="utf-8"><title>Đánh giá chatbot 120</title><style>body{font:16px system-ui;max-width:1150px;margin:30px auto;color:#183d36}table{border-collapse:collapse;width:100%}td,th{border:1px solid #cddbd5;padding:10px;text-align:left}details{border:1px solid #ddd;padding:12px;margin:8px 0}pre{white-space:pre-wrap}summary{cursor:pointer}</style><h1>Kết quả chatbot — 120 kịch bản</h1><p>Gemini thật; business tools/dữ liệu định tuyến giả lập. Các chỉ số chỉ phản ánh phạm vi được ghi rõ; chưa có kết luận PASS toàn trình.</p><table>'+table+'</table><h2>Chi tiết từng lượt</h2>'+details,encoding='utf-8')
    with zipfile.ZipFile(out/'Chatbot_120_logs.zip','w',zipfile.ZIP_DEFLATED) as z:
        for name in ('results.jsonl','report.json','configuration.json','terminal.log','measured_metrics.json','failure_analysis.json','per_turn.csv','failures.csv','KET_QUA.md','Bao_cao_Chatbot_120.html','RUN_NOTES.md','diagnostic_CHAT070.json'):
            if (out/name).exists():z.write(out/name,name)
    print(json.dumps(metric,ensure_ascii=False,indent=2))

if __name__=='__main__':main()
