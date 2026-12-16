"""Create readable reports from completed v3 runs; never invent missing metrics."""
import csv,html,json,statistics,zipfile
from collections import Counter
from pathlib import Path
import argparse


def read(path,default=None):return json.loads(path.read_text(encoding='utf-8')) if path.exists() else default
def rows(path):return [json.loads(s) for s in path.read_text(encoding='utf-8').splitlines() if s.strip()] if path.exists() else []
def pct(value):return '—' if value is None else f'{100*value:.2f}%'
def number(value):return '—' if value is None else f'{value:.4f}'


def package(folder):
    manifest=read(folder/'manifest.json',{});search=read(folder/'search-summary.json',[]);reco=read(folder/'recommendation-summary.json',[])
    raw_chat=rows(folder/'chatbot/results.jsonl');rerun=rows(folder/'chatbot-harness-rerun/results.jsonl')
    replacements={r['case_id']:r for r in rerun}
    chat=[replacements.get(r['case_id'],r) for r in raw_chat]
    assert len({r['case_id'] for r in chat})==len(chat)
    if chat:
        from evaluate_chat120 import report
        chat_report=report(chat)
        chat_report['harness_correction']={'original_first_cases_preserved':16,'replacement_cases_completed':len(rerun),
            'reason':'Old test wrapper omitted timeout_seconds keyword accepted by current Gemini client. Repeated the complete first 16-case segment with the fixed harness; no prompt/assertion changes.'}
        (folder/'chatbot-final-results.jsonl').write_text(''.join(json.dumps(r,ensure_ascii=False,default=str)+'\n' for r in chat),encoding='utf-8')
        (folder/'chatbot-final-report.json').write_text(json.dumps(chat_report,ensure_ascii=False,indent=2),encoding='utf-8')
    else:chat_report={}
    planner=read(folder/'planner-algorithms/report.json',{});guard=read(folder/'guardrails.json',{});audit=read(folder/'vector-audit.json',{})
    md=['# Bộ đánh giá AI mới — 7.599 địa điểm','',
        'Dữ liệu và kết quả chạy ngày 16/12/2026. Không lấy lại chỉ số cũ, không chỉnh nhãn/prompt/tham số để tăng điểm.',
        f"Catalog: {manifest.get('catalog_count')} địa điểm. Các truy vấn/hồ sơ đánh giá gồm Đà Nẵng, Hội An và Huế; 2 điểm Nha Trang vẫn trong catalog nhưng không nằm trong các scope truy vấn này.",
        f"Search: {manifest.get('search_queries')} truy vấn, {manifest.get('search_judgments')} nhãn. Recommendation: {manifest.get('recommendation_profiles')} hồ sơ, {manifest.get('history_events')} hành vi mô phỏng, {manifest.get('recommendation_judgments')} nhãn.",
        '**Nhãn silver:** quy tắc nội dung độc lập được tạo trước xếp hạng; mức 0–3, từ 2 là liên quan. Chưa phải nhãn người đánh giá. Quy tắc từ vựng có thể thiên lệch về các phương pháp từ vựng.',
        'Precision dùng mọi ca trong split; Recall/MRR chỉ dùng ca có nhãn liên quan, nDCG chỉ dùng ca có gain. Mẫu số từng chỉ số có trong CSV; không được so trực tiếp các bảng trước khác mẫu số.',
        'Văn bản TF-IDF sử dụng biểu diễn factual metadata như baseline đã có; BGE sử dụng vector mô tả description-v1 hiện hành. Đây là so sánh phương án đang cài đặt, không phải ablation cùng một chuỗi đầu vào.','']
    for title,data in [('Search',search),('Recommendation',reco)]:
        md.extend([f'## {title} — tập test, K=10','',
            '| Phương pháp | Số ca OK/tổng | Precision | Recall | MRR | nDCG | ILD | Latency TB (ms) | P95 (ms) |',
            '|---|---:|---:|---:|---:|---:|---:|---:|---:|'])
        for r in data:
            if r['split']!='test' or r['k']!=10:continue
            md.append(f"| {r['method']} | {r['ok']}/{r['attempted']} | {pct(r.get('precision'))} | {pct(r.get('recall'))} | {number(r.get('mrr'))} | {number(r.get('ndcg'))} | {number(r.get('ild'))} | {r.get('latency_mean_ms',0):.2f} | {r.get('latency_p95_ms',0):.2f} |")
        md.append('')
    md+=['Độ trễ được đo trong tiến trình đã nạp model, không tính thời gian startup/warmup. Baseline TF-IDF/BGE thuần chấm điểm offline với vector sở thích đã cache; BGE+Rating/MMR dùng Cloud ANN và metadata local thật. Vì scope khác nhau, không dùng bảng latency này để kết luận tốc độ model tương đối tuyệt đối.','',
         f"**Audit vector:** {audit.get('valid_model_vectors','—')} vector đúng model; {len(audit.get('missing_or_wrong_model_ids',[]))} ID thiếu/sai model. Không tự sửa Cloud khi đo. BGE thuần không tự bịa vector; ILD chỉ tính trên vector hợp lệ.",'']
    md+=['## Chatbot Gemini — 120 kịch bản / 138 lượt thiết kế','',
         f"Đã có kết quả {chat_report.get('cases',0)} kịch bản, {chat_report.get('turns',0)} lượt. Trạng thái: {chat_report.get('case_statuses',{})}.",
         'Gemini thật, prompt hiện hành, tool/routing/mock persistence tạm; danh tính địa điểm từ catalog mới, giờ/scores/tuyến trong fixture không phải thực địa. Không gọi Mapbox.',
         '| Chỉ số | Kết quả |','|---|---:|']
    for label,key in [('Intent Accuracy','intent_accuracy'),('Native Tool Proposal Accuracy','strict_native_proposal_accuracy')]:
        item=chat_report.get(key,{})
        md.append(f"| {label} | {pct(item.get('rate'))} ({item.get('correct',0)}/{item.get('eligible',0)}) |")
    slot=chat_report.get('annotated_slot_f1',{});context=chat_report.get('context_preservation',{});effect=chat_report.get('effect_checks',{})
    turns=[t for r in chat for t in r.get('turns',[])];modify=[t for t in turns if t['expected']['effect'] in ('update_preview','apply_pending_once','restore_previous_as_new_version','reoptimize')]
    modification=[t['evaluation']['checks'].get('expected_effect') for t in modify if t['evaluation']['checks'].get('expected_effect') is not None]
    tokens=chat_report.get('tokens',{})
    raw_reports=[read(folder/'chatbot/report.json',{}),read(folder/'chatbot-harness-rerun/report.json',{})]
    actual_tokens={key:sum(r.get('tokens',{}).get(key,0) for r in raw_reports) for key in ('prompt_tokens','output_tokens','total_tokens')}
    md.extend([f"| Slot Extraction F1 (các slot được gán nhãn) | {pct(slot.get('f1'))} |",
        f"| Context Retention (các đường dẫn có assertion) | {pct(context.get('rate'))} ({context.get('correct',0)}/{context.get('eligible',0)}) |",
        f"| Đúng tác động nghiệp vụ tự động | {pct(effect.get('correct',0)/effect['eligible'] if effect.get('eligible') else None)} ({effect.get('correct',0)}/{effect.get('eligible',0)}) |",
        f"| Modification Effect Accuracy (không thay thế đánh giá prose) | {pct(statistics.mean(modification) if modification else None)} ({sum(modification)}/{len(modification)}) |",
        '| Task Success Rate đầy đủ | Chưa công bố: cần đánh giá thủ công các assertion về nội dung câu trả lời |',
        f"| Token tổng (input/output/total) | {tokens.get('prompt_tokens',0)} / {tokens.get('output_tokens',0)} / {tokens.get('total_tokens',0)} |",
        f"| Token thực tế gồm cả phase harness cũ và 16 ca chạy lại | {actual_tokens['total_tokens']} |",
        f"| Token TB/lượt | {tokens.get('total_tokens',0)/len(turns) if turns else 0:.2f} |",
        f"| Latency TB/P95 (ms) | {chat_report.get('turn_latency_mean_ms') or 0:.2f} / {chat_report.get('turn_latency_p95_ms') or 0:.2f} |",'',
        '**Native proposal accuracy khác execution accuracy.** Không tự gọi nó là Tool Calling Accuracy đầy đủ. REVIEW_REQUIRED nghĩa là qua các oracle tự động, chưa có người chấm câu văn; không được đổi thành PASS hoàn toàn.','',
        '## Guardrails — holdout 52 ca, không thay ngưỡng','',
        '| Chỉ số | Kết quả |','|---|---:|'])
    for label,key in [('Domain Classification Accuracy','accuracy'),('Precision (OUT positive)','precision'),('Recall / OOD Detection Rate','recall'),('F1','f1'),('False Rejection Rate','false_rejection_rate'),('LLM request reduction','llm_request_reduction_rate')]:md.append(f'| {label} | {pct(guard.get(key))} |')
    md.extend([f"| LLM calls ở BLOCK/DIRECT_RESPONSE | {guard.get('forbidden_llm_calls','—')} |",f"| Guard latency TB, ms | {guard.get('latency_mean_ms',0):.2f} |",'',
        '## Thuật toán lập lịch — 60 ca × 3 phương án','',
        'Các ma trận và điều kiện giờ mở cửa được thiết kế có kiểm soát để so sánh thuật toán. Không coi quãng đường/thời gian dưới đây là số đo OSRM thực địa.',
        '| Phương án | PASS | FAIL | BLOCKED_DATA | Feasibility | Relevance | Coverage | Km TB | Phút di chuyển | Số điểm | Runtime ms |',
        '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|'])
    # Preserve the existing detailed algorithm report rather than remapping ambiguous fields.
    algorithm_md=folder/'planner-algorithms/KET_QUA.md'
    if algorithm_md.exists():
        lines=algorithm_md.read_text(encoding='utf-8').splitlines()
        md=md[:-2]+[line for line in lines if line.startswith('|')]+['']
    resources=read(folder/'resource-report.json',{})
    md.extend(['## Tài nguyên và giới hạn','',json.dumps(resources,ensure_ascii=False),
        'BGE chạy CPU; VRAM model = 0. RAM là peak của tiến trình, không suy ra RAM Cloud hoặc RAM riêng từng phương pháp.',
        'Mapbox bị vô hiệu hóa trên frontend (VITE_MAPBOX_ENABLED=false) và AI (MAPBOX_ENABLED=false), OSRM giữ hoạt động. Không thu hồi API key hoặc sửa tài khoản Mapbox.',''])
    failures=[]
    for r in chat:
        if r['status'] in ('FAIL','BLOCKED_EXECUTION','BLOCKED_FIXTURE'):
            for t in r.get('turns',[]):
                if t['evaluation']['status'] not in ('FAIL','BLOCKED_EXECUTION'):continue
                failures.append({'case_id':r['case_id'],'group':r['group'],'status':t['evaluation']['status'],'input':t['input'],
                    'failure_checks':'; '.join(t['evaluation'].get('failure_checks',[])),'actual_status':t['response'].get('status'),
                    'response':t['response'].get('message'),'error':t.get('error')})
    error_analysis=read(folder/'chatbot-error-analysis.json',{})
    if error_analysis:
        md.extend(['## Phân tích lỗi quan sát được','',
            json.dumps({k:v for k,v in error_analysis.items() if k!='blocked_details'},ensure_ascii=False,indent=2),
            'Không mặc định mọi BLOCKED là Gemini quá tải: có thể lỗi provider, schema hoặc workflow; xem trace từng ca.'])
    if failures:
        with (folder/'chatbot-failures.csv').open('w',encoding='utf-8-sig',newline='') as f:
            w=csv.DictWriter(f,list(failures[0]));w.writeheader();w.writerows(failures)
    (folder/'KET_QUA_MOI.md').write_text('\n'.join(md)+'\n',encoding='utf-8')
    def table(data):
        if not data:return '<p>Chưa có kết quả.</p>'
        keys=list(data[0]);return '<div class="scroll"><table><thead><tr>'+''.join('<th>'+html.escape(k)+'</th>' for k in keys)+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+html.escape(str(r.get(k,'—')))+'</td>' for k in keys)+'</tr>' for r in data)+'</tbody></table></div>'
    htmltext='<!doctype html><html lang="vi"><meta charset="utf-8"><title>Đánh giá 3 module AI — 7.599 địa điểm</title><style>body{font:15px/1.6 system-ui;color:#183848;margin:30px auto;max-width:1300px;padding:20px;background:#f5f8f6}h1,h2{color:#176c58}pre{white-space:pre-wrap;background:white;padding:20px;border-radius:12px}.scroll{overflow:auto;background:white}table{border-collapse:collapse;font-size:13px}th,td{border:1px solid #d9e4de;padding:8px;white-space:nowrap}details{background:white;padding:14px;margin:14px 0;border:1px solid #d9e4de;border-radius:12px}summary{cursor:pointer;font-weight:700}</style><h1>Đánh giá 3 module AI — 7.599 địa điểm</h1><p>Kết quả thực chạy; nhãn silver, không hiệu chỉnh theo test. Các nhóm chưa hoàn tất/đòi hỏi người chấm được ghi rõ.</p><pre>'+html.escape('\n'.join(md))+'</pre>'
    for title,data in [('Search: mọi K và split',search),('Recommendation: mọi K và split',reco),('Chatbot: các lỗi cần xử lý',failures)]:htmltext+='<details><summary>'+title+'</summary>'+table(data)+'</details>'
    htmltext+='<details><summary>Chatbot: toàn bộ kịch bản và phản hồi</summary>'+''.join('<details><summary>'+html.escape(r['case_id']+' · '+r['status']+' · '+r['title'])+'</summary><pre>'+html.escape(json.dumps(r,ensure_ascii=False,indent=2,default=str))+'</pre></details>' for r in chat)+'</details></html>'
    (folder/'Bao_cao_3_module_AI.html').write_text(htmltext,encoding='utf-8')
    with zipfile.ZipFile(folder/'Bo_danh_gia_3_module_AI.zip','w',zipfile.ZIP_DEFLATED) as z:
        selected=['manifest.json','search-queries.csv','search-queries.jsonl','search-judgments.csv','search-metrics.csv','search-summary.json','search-runs.jsonl',
            'recommendation-profiles.csv','recommendation-profiles.jsonl','recommendation-judgments.csv','recommendation-metrics.csv','recommendation-summary.json','recommendation-runs.jsonl',
            'chatbot-final-report.json','chatbot-final-results.jsonl','chatbot-failures.csv','guardrails.json','vector-audit.json','KET_QUA_MOI.md','Bao_cao_3_module_AI.html','resource-report.json']
        selected.extend(['catalog.jsonl','vectors.npz'])
        selected.extend(['chatbot-error-analysis.json','chatbot/report.json','chatbot/results.jsonl',
                         'chatbot-harness-rerun/report.json','chatbot-harness-rerun/results.jsonl'])
        for name in selected:
            path=folder/name
            if path.exists():z.write(path,name)
        for sub in ('planner-dataset','planner-algorithms'):
            for path in (folder/sub).glob('*'):
                if path.suffix in ('.json','.jsonl','.csv','.md','.html'):z.write(path,str(path.relative_to(folder)))
    print(json.dumps({'chatbot_cases':len(chat),'search_runs':len(rows(folder/'search-runs.jsonl')),'recommendation_runs':len(rows(folder/'recommendation-runs.jsonl')),'folder':str(folder)}))


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('folder');a=p.parse_args();package(Path(a.folder).resolve())
