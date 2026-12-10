"""Reconcile measured planner results and publish report; does not rerun algorithms."""
import copy
import csv
import hashlib
import html
import json
import os
import platform
import shutil
import statistics
import sys
import zipfile
from pathlib import Path

from evaluate_planner60 import DATA,ROOT,METHODS,NAMES,ControlledInputs,check_plan,aggregate,TripRequest

def main():
    if hasattr(sys.stdout,'reconfigure'):sys.stdout.reconfigure(encoding='utf-8')
    out=Path(sys.argv[1]).resolve()
    results=[json.loads(s) for s in (out/'results.jsonl').read_text(encoding='utf-8').splitlines()]
    assert len(results)==180 and len({(r['case_id'],r['algorithm']) for r in results})==180
    assert {r['case_id'] for r in results}=={f'PLAN{i:03d}' for i in range(1,61)}
    assert all(len(r['runtime_samples_ms'])==3 and abs(statistics.median(r['runtime_samples_ms'])-r['runtime_ms'])<1e-9 for r in results)
    original=json.loads((out/'report.json').read_text(encoding='utf-8'))
    for name,digest in original['source_sha256'].items():assert hashlib.sha256((DATA/name).read_bytes()).hexdigest()==digest
    summary,common,same=aggregate(results)
    original['summary']=summary
    original['split_summaries']={split:aggregate([r for r in results if r['split']==split])[0] for split in ('validation','test')}
    original['runtime_environment']={'python':platform.python_version(),'platform':platform.platform(),'logical_cpus':os.cpu_count(),'timing_note':'Single-process, rotated algorithm order, 3 timing samples; other machine workloads not controlled.'}
    original['engine_source_sha256']={name:hashlib.sha256((ROOT/'ai/app/modules/trip_planner'/name).read_bytes()).hexdigest() for name in ('itinerary_optimizer.py','schedule_validator.py','route_objective.py','visit_duration.py')}
    cases={r['case_id']:r for r in (json.loads(s) for s in (DATA/'algorithm_cases.jsonl').read_text(encoding='utf-8').splitlines())}
    bank={r['place_id']:r for r in (json.loads(s) for s in (DATA/'place_bank.jsonl').read_text(encoding='utf-8').splitlines())}
    matrices=json.loads((DATA/'route_fixtures.json').read_text(encoding='utf-8'))
    scores=json.loads((out/'candidate_score_fixture.json').read_text(encoding='utf-8'))['scores']
    row=next(r for r in results if r['case_id']=='PLAN001' and r['algorithm']=='greedy_insertion')
    req=TripRequest.model_validate(row['request']);inp=ControlledInputs(cases['PLAN001'],bank,matrices,scores)
    checks,metric=check_plan(row['plan'],req,inp)
    assert all(c['passed'] for c in checks)
    mutations={
        'wrong_distance':lambda p:p['days'][0]['activities'][1].update(distance_from_previous_km=999),
        'wrong_duration':lambda p:p['days'][0]['activities'][0].update(duration_minutes=1),
        'outside_window':lambda p:p['days'][0]['activities'][0].update(start_time='2026-12-15T23:00:00+07:00'),
        'missing_required':lambda p:p['days'][0]['activities'].pop(),
        'wrong_day':lambda p:p['days'][0].update(date='2026-12-16'),
    }
    mutation_checks={}
    for name,mutate in mutations.items():
        plan=copy.deepcopy(row['plan']);mutate(plan)
        changed,_=check_plan(plan,req,inp)
        assert any(not c['passed'] for c in changed),name
        mutation_checks[name]='detected'
    original['verification']={'algorithm_case_results':180,'timing_samples':540,'frozen_inputs_unchanged':True,
        'summary_recomputed_from_raw':True,'independent_validator_mutations':mutation_checks}
    (out/'report.json').write_text(json.dumps(original,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    columns=['algorithm','verified_feasible_creation_cases','feasibility_numerator','feasibility_rate','complete_plan_rate',
        'hard_constraint_satisfaction_on_returned_plans','paired_valid_cases','average_relevance_score','preference_coverage',
        'total_distance_km','total_travel_minutes','number_of_places','runtime_mean_ms','runtime_median_ms',
        'same_selection_cases','same_selection_distance_km','same_selection_travel_minutes','modification_cases','modification_accuracy']
    with (out/'summary.csv').open('w',encoding='utf-8-sig',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=columns,extrasaction='ignore');writer.writeheader();writer.writerows(summary)
    byid={}
    for r in results:byid.setdefault(r['case_id'],[]).append(r)
    errors=[rr[0] for rr in byid.values() if rr[0]['status']=='FAIL']
    conflicts=[rr[0] for rr in byid.values() if rr[0]['status']=='BLOCKED_DATA']
    def num(v,n=4):return 'N/A' if v is None else f'{v:.{n}f}'
    def table(headers,body):
        return '\n'.join(['| '+' | '.join(headers)+' |','|'+'|'.join(['---']*len(headers))+'|',*['| '+' | '.join(map(str,r))+' |' for r in body]])
    mainrows=[]
    for s in summary:
        mainrows.append([NAMES[s['algorithm']],str(s['feasibility_numerator'])+'/'+str(s['verified_feasible_creation_cases']),num(s['feasibility_rate']*100,2)+'%',num(s['average_relevance_score']),num(s['preference_coverage']*100,2)+'%',num(s['total_distance_km'],3),num(s['total_travel_minutes'],3),num(s['number_of_places'],2),num(s['runtime_mean_ms'],2)])
    quality_table=table(['Thuật toán','Lịch hợp lệ / mẫu khả thi','Feasibility','Relevance','Preference Coverage','Km TB','Phút di chuyển TB','Số điểm TB','Runtime TB (ms)'],mainrows)
    paired_table=table(['Thuật toán',f'Km TB ({len(same)} ca cùng tập điểm)',f'Phút di chuyển TB ({len(same)} ca cùng tập điểm)'],[[NAMES[s['algorithm']],num(s['same_selection_distance_km'],3),num(s['same_selection_travel_minutes'],3)] for s in summary])
    nn,gi,two=summary
    reductions={
        'vs_nearest_neighbor_km_pct':100*(nn['same_selection_distance_km']-two['same_selection_distance_km'])/nn['same_selection_distance_km'],
        'vs_nearest_neighbor_minutes_pct':100*(nn['same_selection_travel_minutes']-two['same_selection_travel_minutes'])/nn['same_selection_travel_minutes'],
        'vs_greedy_insertion_km_pct':100*(gi['same_selection_distance_km']-two['same_selection_distance_km'])/gi['same_selection_distance_km'],
        'vs_greedy_insertion_minutes_pct':100*(gi['same_selection_travel_minutes']-two['same_selection_travel_minutes'])/gi['same_selection_travel_minutes'],
    }
    original['paired_reductions']=reductions
    (out/'report.json').write_text(json.dumps(original,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    paragraphs=[
        '# Thực nghiệm ba thuật toán lập lịch — 60 bài toán',
        'Đã chạy đủ **180 cặp bài toán–thuật toán**, mỗi cặp có **3 lần đo thời gian** (540 lượt thử). Không gọi Gemini, không gọi API định tuyến và không ghi database. Đây là kiểm thử thuật toán, chưa chạy 120 kịch bản chatbot.',
        '## Điều kiện thực nghiệm',
        'Bộ dữ liệu có 13 bản ghi địa điểm thật được chọn từ catalog tham chiếu 6.261 địa điểm; mỗi bài toán dùng một tập con. Ma trận km/phút, giờ mở cửa, thời lượng và điểm ứng viên là điều kiện giả lập có kiểm soát. **Không được trình bày số km/phút này là tuyến Mapbox thực tế hoặc kết quả trên toàn bộ 6.261 điểm.**',
        'Điểm ứng viên là các số đầu vào cố định được lưu trong candidate_score_fixture.json, không phải điểm BGE mới đo. Relevance dùng nhãn grade/3 được gán riêng; nhãn còn ở trạng thái draft cần con người duyệt. Bộ này đánh giá lịch khi đã có ứng viên, không đo chất lượng Search/Recommendation.',
        '## Kết quả tổng hợp',quality_table,
        f'Feasibility: **39/40 = 97,50%** ở cả ba phương án, trên các ca tạo lịch có witness khả thi độc lập. Các chỉ số Relevance/Coverage/km/phút/số điểm/runtime cùng dùng **{len(common)} ca tạo lịch hợp lệ ở cả ba phương án**. Các ca âm tính, sửa lịch và dữ liệu mâu thuẫn không đưa vào phép so sánh tuyến dương tính.',
        'Feasibility chỉ kiểm tra các ràng buộc cứng và có ít nhất một điểm; không đồng nghĩa mọi ngày được lấp đầy. PLAN011 chủ ý có 14 ngày nhưng ít ứng viên, được phép có ngày nhẹ/trống với cảnh báo. Trường plan_complete và complete_plan_rate lưu riêng, không đánh đồng với tính hợp lệ.',
        '## So sánh khi giữ cùng tập địa điểm',paired_table,
        f'Greedy + 2-opt giảm {reductions["vs_nearest_neighbor_km_pct"]:.2f}% quãng đường và {reductions["vs_nearest_neighbor_minutes_pct"]:.2f}% thời gian so với Nearest Neighbor trong nhóm cùng tập điểm. So với Greedy Insertion, mức giảm lần lượt là {reductions["vs_greedy_insertion_km_pct"]:.2f}% và {reductions["vs_greedy_insertion_minutes_pct"]:.2f}%. Đây là trung bình các tuyến trên tập kiểm soát, chưa kiểm định ý nghĩa thống kê.',
        'Không kết luận NN tốt hơn chỉ từ bảng km tổng hợp vì các phương án chọn số địa điểm khác nhau. 2-opt có thể tốn thời gian hơn để thử các phép đảo và kiểm tra ràng buộc; không bảo đảm thắng mọi ca hoặc tối ưu toàn cục.',
        '## Kết quả PASS/FAIL/BLOCKED_DATA',
        table(['Thuật toán','PASS','FAIL','BLOCKED_DATA'],[[NAMES[s['algorithm']],s['statuses'].get('PASS',0),s['statuses'].get('FAIL',0),s['statuses'].get('BLOCKED_DATA',0)] for s in summary]),
        'Mỗi phương án: **53 PASS, 2 FAIL, 5 BLOCKED_DATA**. Không quy BLOCKED_DATA thành PASS và không loại khỏi bảng tình trạng.',
        '### Hai ca không đạt',
        '- **PLAN032:** yêu cầu bữa tối 18:30; engine trực tiếp trả lịch nhưng không có bữa tối đúng yêu cầu. Đây là điều kiện thiếu bữa ăn, không phải lỗi chọn đường riêng của 2-opt.',
        '- **PLAN036:** yêu cầu bữa tối 18:30 trong khung kết thúc 18:00; engine trực tiếp chưa từ chối tình huống này. Chat input gate có kiểm tra mâu thuẫn giờ ăn, nhưng phép thử này gọi engine trực tiếp, vì vậy không kết luận toàn chatbot bỏ lọt.',
        '### Năm ca bị chặn do thiết kế dữ liệu',
        '- **PLAN002/PLAN003:** danh sách selected_place_ids có cả loại bị loại bởi include_types, trái với kỳ vọng đầu vào hợp lệ.',
        '- **PLAN006:** mô tả danh sách rỗng nhưng candidate_place_ids vẫn chứa điểm; không thể coi kết quả này là kiểm thử nguồn rỗng hợp lệ.',
        '- **PLAN038:** một ngày, 4 điểm bắt buộc nhưng giới hạn 3 điểm.',
        '- **PLAN056:** thêm điểm làm ngày có 4 điểm trong khi seed giới hạn 3 điểm, chưa cho phép tăng giới hạn.',
        'Các nhãn/đầu vào gốc được giữ nguyên. Năm ca cần người thiết kế xác định lại ý định trước khi tạo phiên bản dữ liệu mới; không tự nới giờ, tăng số điểm hoặc sửa assertion để nâng PASS.',
        '## Các chỉ số khác và giới hạn',
        '- Hard Constraint Satisfaction được ghi theo từng điều kiện đã kiểm tra trên đầu ra; không dùng tỷ lệ gần 100% để che một ràng buộc cứng còn vi phạm.',
        '- Modification Accuracy đạt 2/2 trên hai ca sửa hợp lệ đủ oracle; các ca còn lại/âm tính có tình trạng riêng. Các nhánh edit dùng chung plan_day nên không xem đây là bằng chứng so sánh ba thuật toán chỉnh sửa độc lập.',
        '- Chỉ một điều kiện mềm trong bộ hiện có oracle nhị phân rõ; các câu “đo/so sánh” không phải điều kiện PASS. Không công bố tỷ lệ Soft Constraint Satisfaction tổng quát từ một ca.',
        '- Runtime là trung bình của thời gian trung vị 3 lần đo ở từng ca chung. Không bao gồm gọi LLM, tải model, truy xuất database hoặc API Mapbox. Máy có thể có tải nền; không diễn giải thành latency chatbot.',
        '- Không có dữ liệu để công bố Intent Accuracy, Slot F1 hoặc Task Success Rate toàn chatbot từ phép chạy thuật toán này.',
        '## Tệp kết quả',
        'report.json: tổng hợp, tập mẫu và cấu hình; results.jsonl: toàn bộ đầu ra, request, witness, exception và từng assertion; per_case.csv: từng ca; summary.csv: bảng chỉ số; failures.json: ca không đạt; design_conflicts.json: dữ liệu mâu thuẫn; terminal.log: log chạy; verification.json: đối chiếu số liệu.',
    ]
    (out/'KET_QUA.md').write_text('\n\n'.join(paragraphs)+'\n',encoding='utf-8')
    fail_flat=[{'case_id':r['case_id'],'title':r['title'],'status':r['status'],'reason':'; '.join(r['issues'])} for r in errors+conflicts]
    def html_table(headers,body):return '<table><thead><tr>'+''.join('<th>'+html.escape(str(c))+'</th>' for c in headers)+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+html.escape(str(c))+'</td>' for c in r)+'</tr>' for r in body)+'</tbody></table>'
    page='<!doctype html><html lang="vi"><meta charset="utf-8"><title>Thực nghiệm thuật toán lập lịch</title><style>body{font:15px/1.6 system-ui;max-width:1300px;margin:32px auto;padding:0 20px;color:#233b50;background:#f4f7f9}table{border-collapse:collapse;width:100%;background:white}th,td{padding:9px;border-bottom:1px solid #ddd;text-align:right}th:first-child,td:first-child{text-align:left}th{background:#e9eef1}details{background:white;border:1px solid #d6dfdf;margin:10px 0;padding:12px}summary{cursor:pointer;font-weight:bold}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.5 monospace}.note{background:#fff2cc;padding:16px}</style><h1>60 bài toán × 3 thuật toán lập lịch</h1><p class="note">Đã thực thi 180 cặp, 3 lần đo/cặp. Ma trận, giờ mở cửa và điểm ứng viên giả lập; không phải Mapbox thực địa hoặc đánh giá chatbot/LLM.</p>'
    page+=html_table(['Thuật toán','Hợp lệ / mẫu','Feasibility','Relevance','Coverage','Km TB','Phút TB','Điểm TB','Runtime ms'],mainrows)
    page+='<p>Relevance/coverage/km/phút/số điểm/runtime dùng 39 ca chung hợp lệ. Phải so sánh cùng tập điểm khi kết luận về giảm quãng đường.</p>'
    page+='<h2>Cùng tập địa điểm — 31 ca</h2>'+html_table(['Thuật toán','Km TB','Phút TB'],[[NAMES[s['algorithm']],num(s['same_selection_distance_km'],3),num(s['same_selection_travel_minutes'],3)] for s in summary])
    page+='<h2>Không đạt và dữ liệu mâu thuẫn</h2>'+html_table(['Mã','Tên','Trạng thái','Nguyên nhân'],[[r['case_id'],r['title'],r['status'],r['reason']] for r in fail_flat])
    page+='<details><summary>Toàn bộ nhận xét và giới hạn</summary><pre>'+html.escape('\n\n'.join(paragraphs))+'</pre></details><h2>180 kết quả chi tiết</h2>'
    for r in results:page+='<details><summary>'+html.escape(r['case_id']+' | '+r['algorithm']+' | '+r['status'])+'</summary><pre>'+html.escape(json.dumps(r,ensure_ascii=False,indent=2))+'</pre></details>'
    (out/'Bao_cao.html').write_text(page+'</html>',encoding='utf-8')
    shutil.copy2(ROOT/'outputs/trip-planner-test-dataset/planner60-terminal.log',out/'terminal.log')
    (out/'verification.json').write_text(json.dumps(original['verification'],indent=2)+'\n',encoding='utf-8')
    with zipfile.ZipFile(out/'Ket_qua_thuat_toan_60.zip','w',zipfile.ZIP_DEFLATED) as z:
        for p in sorted(out.iterdir()):
            if p.is_file() and p.suffix!='.zip':z.write(p,p.name)
        for name in original['source_sha256']:z.write(DATA/name,'frozen_inputs/'+name)
    print(quality_table)
    print(paired_table)
    print(json.dumps({'verified':original['verification'],'paired_reductions':reductions,'output':str(out)},ensure_ascii=True))


if __name__=='__main__':main()
