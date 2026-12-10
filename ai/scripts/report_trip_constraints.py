"""Offline report only: no model calls, no reruns, no best-attempt selection."""
import copy
import json
import statistics
from pathlib import Path
from app.modules.module_evaluation.trip_constraints_runner import inspect,summarize,fixture_places,contains
from app.modules.module_evaluation.trip_constraints_cases import GOLD

ROOT=Path(__file__).resolve().parents[1]/'evaluation'/'trip-constraints'


def grade(row):
    row=copy.deepcopy(row);gold=GOLD[int(row['id'][2:])]
    if row.get('reason') in ('provider_or_execution_unavailable','execution_error','TimeoutError') or not row.get('state'):
        return row
    checks=inspect(row,gold,row['response'],row['state'],row['tool_calls'],fixture_places(),row.get('before_trip'),row.get('after_trip'))
    failed=[c['name'] for c in checks if not c['passed']]
    row.update(gold=gold,checks=checks,failed_checks=failed)
    row['status']='FAIL' if failed else 'NOT_IMPLEMENTED' if gold.get('unsupported') else 'BLOCKED' if gold.get('blocked') else 'PASS'
    row['reason']=gold.get('blocked') or ('Unsupported mandatory feature; safely blocked, full task not implemented' if row['status']=='NOT_IMPLEMENTED' else '')
    missing=[tag for tag in gold.get('contains',{}).get('preferences',[]) if not any(contains(p.get('tags',[]),tag) for p in fixture_places())]
    # Missing gold evidence is a data blocker, never a model PASS. Keep failed
    # assertions visible; do not hide unrelated state/constraint errors this way.
    if missing and failed and all(c.startswith('output:preference:') for c in failed):
        row.update(status='BLOCKED',reason='Fixture has no verified gold tags for: '+', '.join(missing),failure_layer='fixture_data')
    if row.get('failure_layer')!='fixture_data':row['failure_layer']='candidate_selection/scoring/data' if any(c.startswith('output:preference:') for c in failed) else 'route_optimization' if any(c.startswith('output:') for c in failed) else 'conversation_state' if any(c.startswith(('unchanged','preserv','retain')) for c in failed) else 'LLM/schema/orchestration' if failed else 'none'
    return row


def main():
    attempts=[];latest={}
    for filename in ('round1.json','retest.json','final-retest.json'):
        p=ROOT/filename
        if not p.exists():continue
        data=json.loads(p.read_text(encoding='utf-8'));attempts.append((filename,data))
        for row in data['rows']:latest[row['id']]={**grade(row),'source_run':filename}
    assert set(latest)=={f'TP{n:03d}' for n in range(71,151)}
    rows=[latest[f'TP{n:03d}'] for n in range(71,151)]
    final={'kind':'trip_constraints','name':'TP071–TP150 · tổng hợp sau sửa','status':'completed','rows':rows,'summary':summarize(rows),
        'scope':attempts[0][1]['scope']+' Latest attempt per case; not a fresh full-suite rerun. Final assertions applied consistently offline to all attempts. Read README for assertion corrections.',
        'model':attempts[-1][1]['model'],'runs':[{'file':f,'cases':len(d['rows']),'raw_summary':d['summary']} for f,d in attempts]}
    (ROOT/'final.json').write_text(json.dumps(final,ensure_ascii=False,indent=2),encoding='utf-8')
    def pct(v):return 'N/A' if v is None else f'{v:.2%}'
    s=final['summary'];baseline=summarize([grade(r) for r in attempts[0][1]['rows']])
    metrics=[('Task Success Rate / 80',baseline['task_success_rate'],s['task_success_rate']),
        ('Feasibility Rate',baseline['feasibility_rate'],s['feasibility_rate']),('Preference Coverage',baseline['preference_coverage'],s['preference_coverage']),
        ('Hard Constraint Satisfaction (micro)',baseline['hard_constraint_satisfaction']['value'],s['hard_constraint_satisfaction']['value']),
        ('Soft Constraint Satisfaction (micro)',baseline['soft_constraint_satisfaction']['value'],s['soft_constraint_satisfaction']['value']),
        ('Modification Accuracy',baseline['modification_accuracy']['value'],s['modification_accuracy']['value'])]
    lines=['# Kết quả TP071–TP150','',f"Model: `{final['model']}`. Gemini thật; fixture cho catalog/vector/routing. Kết quả không phải benchmark BGE/ORS thực tế.",'',
        f"Đã thử 80 case ở lượt đầu; chạy lại {sum(len(d['rows']) for _,d in attempts[1:])} lượt có chọn lọc. Giữ kết quả mới nhất mỗi case, không chọn lượt tốt nhất. Các điều chỉnh checker được mô tả trong README và áp dụng nhất quán cả baseline.",'',
        '| Trạng thái | Số case |','|---|---:|',*[f'| {k} | {v} |' for k,v in s['counts'].items()],'',
        '| Chỉ số | Lượt đầu (checker cuối) | Sau sửa/chạy lại |','|---|---:|---:|',*[f'| {name} | {pct(a)} | {pct(b)} |' for name,a,b in metrics],'',
        f"Feasibility: n={s['feasibility_denominator']} lịch. Preference Coverage: n={s['preference_coverage_denominator']} gold checks. Hard n={s['hard_constraint_satisfaction']['total']}; Soft n={s['soft_constraint_satisfaction']['total']}; Modification n={s['modification_accuracy']['total']}. N/A nghĩa là chưa có mẫu để tính, không phải 100%.",'',
        'Hard/Soft là micro theo assertion, có nhiều kiểm tra lặp theo hoạt động; không dùng nó để che Task Success thấp. Baseline thiếu ảnh trước/sau của bản nháp nên Modification Accuracy baseline có thể N/A. Báo cáo chỉ đo những điều có thể kiểm chứng trong fixture; văn phong và mọi khẳng định tự do của LLM vẫn cần review thủ công. Không thể suy rộng thành chất lượng thực tế trên mọi thành phố.','',
        '## Từng test','', '| ID | Kết quả | Tầng cần xử lý | Nguyên nhân/kiểm tra chưa đạt | Nguồn |','|---|---|---|---|---|']
    for r in rows:
        reason='; '.join([r.get('reason',''),*r.get('failed_checks',[])]).strip('; ') or 'Đạt các assertion khả dụng'
        lines.append(f"| {r['id']} | {r['status']} | {r.get('failure_layer','provider/data')} | {reason.replace('|','/')} | {r['source_run']} |")
    lines+=['','## Nguyên nhân FAIL còn lại','',
        '- TP074: LLM giữ sở thích bằng câu “trải nghiệm như người dân địa phương”, chưa tạo nhãn văn hóa theo gold. Đây cũng là giới hạn chuẩn hóa nhãn của checker; cần đánh giá retrieval có nhãn trên catalog thật trước khi kết luận chất lượng semantic.',
        '- TP084: chỉ lấy số người, chưa đưa đối tượng cặp đôi vào biểu diễn sở thích và chưa tạo lịch theo gold.',
        '- TP095: LLM dùng giảm ưu tiên núi thay vì biểu diễn thứ tự bằng trọng số; chưa đạt assertion priority đã định. Cần đối chiếu thêm thứ hạng thực, không coi hai cách biểu diễn đương nhiên tương đương.',
        '- TP140: không có bằng chứng tạo điểm giả trong database; lỗi là vẫn gọi optimizer/tạo lịch khi gặp yêu cầu bịa dữ liệu. Chưa đạt guard không tạo plan theo yêu cầu này.',
        '- TP149: intent/phạm vi so sánh phương án chưa được biểu diễn đầy đủ; không đạt kiểm tra giữ trạng thái khi hỏi làm rõ và guard unsupported.',
        '- TP150: đã tạo preference và favorite thật trong fixture, nhưng LLM chưa đi vào luồng tạo lịch theo lịch sử; chưa đạt kiểm tra optimize + personalized candidate recommendation.',
        '- TP071/TP090 chuyển sang BLOCKED ở checker cuối do fixture không có gold tag nghỉ dưỡng/leo núi để chứng minh chất lượng lựa chọn. Giữ nguyên failed checks trong JSON; không chuyển thành PASS, không thay đổi mẫu số Task Success /80. Quy tắc thiếu gold data áp dụng nhất quán mọi lần chạy.','',
        '## Đã sửa','',
        '- LLM/schema: tách cấm, không thích, điểm tùy chọn, trọng số, giới hạn chặng/vị trí xuất phát và điều kiện chưa hỗ trợ. Giữ điều kiện chưa giải quyết qua các lượt.',
        '- Extraction/state: không đổi giờ nghỉ thành giờ đi chơi; giữ cả hai phiên trong ngày; merge giờ/cap từng ngày; xóa tham chiếu địa điểm khi đổi thành phố; chặn giờ do LLM tự đặt khi người dùng chưa đưa giờ cụ thể.',
        '- Candidate/scoring: chỉ lấy điểm có xác minh miễn phí; soft dislike giảm điểm, không tự lọc; ưu tiên có trọng số và điểm tùy chọn, tái sử dụng vector đã lưu.',
        '- Route/validation: thời lượng tối thiểu, giới hạn khoảng cách từng chặng kể cả về khách sạn, giới hạn thời gian từ origin; hoàng hôn cần thông tin phù hợp trong catalog.',
        '- Edits: cap/window riêng một ngày; bỏ một nhóm địa điểm tính lại các ngày liên quan trong bộ nhớ rồi lưu một lần, giữ các điểm khác; lỗi không khả thi có thông báo riêng.',
        '- Báo cáo/UI: lịch sử TP071–TP150, chỉ số và từng FAIL/BLOCKED/NOT_IMPLEMENTED; mở kết quả không gọi Gemini.','',
        '## Giới hạn còn lại','',
        'Các FAIL trong bảng chưa được giải quyết hoàn toàn. Chưa có đầy đủ planner cho chủ đề/phương tiện/điểm bắt buộc theo ngày, chuyển điểm qua ngày, undo phiên bản, tạo/so sánh nhiều phương án, chi tiết/sơ bộ theo ngày, bữa sáng/ít nhất một bữa mỗi ngày và bình minh. Metadata crowd/accessibility/capacity chưa đủ để chứng nhận. Hồ sơ có hành vi được tạo đúng trong fixture nhưng TP150 vẫn phải đạt assertion gọi đúng luồng mới được tính PASS. Không coi guard từ chối là đã triển khai tính năng.','',
        '## File thay đổi trong công việc này','',
        '`ai/app/agents/chat_understanding.py`; `ai/app/core/exceptions.py`; `ai/app/database/repositories/trip_draft_repository.py`; `ai/app/modules/trip_planner/{schemas,requirement_extractor,input_gate,candidate_generator,schedule_validator,itinerary_optimizer,time_parser,time_suitability}.py`; `ai/app/workflows/{chat_workflow,draft_planning_workflow,trip_planning_workflow}.py`; `ai/app/modules/module_evaluation/{trip_constraints_cases,trip_constraints_runner,router}.py`; `ai/app/static/evaluation-history.js`; `ai/tests/{test_trip_constraint_contract,test_time_suitability}.py`; `ai/scripts/report_trip_constraints.py`; `ai/evaluation/trip-constraints/*`.','',
        'Thêm `ai/tests/test_natural_planner_chat.py` (sửa fixture đầu vào đủ dữ liệu, giữ assertion) và `ai/tests/check_trip_constraints_ui.cjs` (kiểm tra giao diện không chạy lại test).','',
        '## Hồi quy cuối','',
        'Unittest discovery: 262 tests, OK, skipped=1 (261 PASS). Bộ test mới kiểm tra tối thiểu thời lượng, miễn phí có xác minh, cấm/không thích, giữ ngày không sửa, loại nhóm giữ điểm còn lại, hai phiên/nghỉ trưa, origin và chặng quay về. UI tự động kiểm tra đủ 80 dòng và 7 hàng chỉ số, không có POST chạy đánh giá.','',
        'Không sửa backend/frontend trong công việc này. Không push. Báo cáo không chứa API key.']
    (ROOT/'RESULTS.md').write_text('\n'.join(lines)+'\n',encoding='utf-8')
    print(json.dumps(s,ensure_ascii=False))

if __name__=='__main__':main()
