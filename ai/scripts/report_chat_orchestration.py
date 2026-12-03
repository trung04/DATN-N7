"""Re-score archived observations identically; never needs an API key."""
import json
import copy
from pathlib import Path
from evaluate_chat_orchestration import summary

ROOT=Path(__file__).resolve().parents[1]/'evaluation/chat-orchestration'


def regrade(data):
    labels={c['id']:c for c in json.loads((ROOT/'cases.json').read_text(encoding='utf-8'))}
    for case in data['results']:
        previous_error=False
        for index,t in enumerate(case['turns']):
            t['expect']=labels[case['id']]['steps'][index]['expect']
            e=t['expect'];actual=t['state'] if t['intent'] in ('trip_planning','replanning') else {**t['entities'],**t['state']};checks=t['checks']
            if 'fields' in e:checks['extraction']=all(actual.get(k)==v for k,v in e['fields'].items())
            for name,wanted in (('preferences',True),('absent_preferences',False)):
                if name in e:
                    from app.modules.semantic_search.text_utils import folded
                    checks['extraction']=checks.get('extraction',True) and all(any(folded(p) in folded(v) for v in actual.get('preferences',[]))==wanted for p in e[name])
            if e.get('no_date'):checks['extraction']=not actual.get('start_date')
            if e.get('no_fields'):checks['extraction']=checks.get('extraction',True) and all(actual.get(k) is None for k in e['no_fields'])
            if e.get('negative_interest'):checks['extraction']=checks.get('extraction',True) and bool(actual.get('excluded_preferences'))
            if index and (e.get('fields') or e.get('retain')):
                checks['context']=all(t['state'].get(k)==v for k,v in {**e.get('retain',{}),**e.get('fields',{})}.items())
            checks['tool'] &= t['tool_calls'].count('optimize_trip')<=1
            if e.get('any_tool'):checks['tool'] &= all(c in e['any_tool'] for c in t['tool_calls'])
            causes=[]
            if t['error']:
                causes=['provider' if t.get('provider_failures') else 'provider_or_schema_unresolved']
            else:
                if not checks.get('intent',True):causes.append('system_prompt/tool_description')
                if not checks.get('extraction',True):causes.append('context' if index else 'system_prompt/schema')
                if not checks.get('tool',True):causes.append('tool_description' if not checks.get('intent',True) else 'backend')
                if not checks.get('context',True):causes.append('context')
                if not checks.get('response_quality_proxy',True):causes.append('backend' if t['tool_calls'] else 'system_prompt')
                if not checks.get('response_content',True):causes.append('system_prompt/backend')
                if not checks.get('clarification',True):causes.append('schema/backend')
            if previous_error and causes:causes.append('upstream_failed_turn')
            t['failure_categories']=sorted(set(causes))
            t['passed']=not t['error'] and all(checks.values())
            previous_error |= bool(t['error'])
        case['passed']=all(t['passed'] for t in case['turns'])
    data['summary']=summary(data['results'])
    return data


def main():
    rows=[];runs={}
    for path in sorted(ROOT.glob('*.development.json'))+sorted(ROOT.glob('*.holdout.json')):
        data=regrade(json.loads(path.read_text(encoding='utf-8')))
        path.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')
        rows.append({'file':path.name,**data['summary']})
        runs[path.name]=data
    (ROOT/'comparison.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2),encoding='utf-8')
    paired={}
    before=runs.get('baseline.development.json')
    after=runs.get('final.development.json') or runs.get('round3.development.json')
    if before and after:
        maps=[{(r['id'],i):t for r in run['results'] for i,t in enumerate(r['turns'])} for run in (before,after)]
        keys=[k for k in maps[0].keys() & maps[1].keys() if not maps[0][k]['error'] and not maps[1][k]['error']]
        for label,mapping in zip(('before','after'),maps):
            paired[label]=summary([{'passed':mapping[k]['passed'],'turns':[mapping[k]]} for k in keys])
        (ROOT/'paired-comparison.json').write_text(json.dumps(paired,indent=2),encoding='utf-8')
    lines=['# Kết quả LLM Orchestration TC31–TC85','',
        'Ngày cố định: 24/11/2026. LLM thật, tool nghiệp vụ trên fixture cô lập. Tối đa 3 vòng chỉnh prompt; holdout chỉ dùng sau khi chọn.','',
        '| Lần chạy | PASS kịch bản | Lỗi provider/thực thi (lượt) | Intent | Extraction | Tool | Context | Token/LLM thành công | Latency runner TB (ms) |',
        '|---|---:|---:|---:|---:|---:|---:|---:|---:|']
    def percent(v):return f"{v['accuracy']*100:.1f}% ({v['correct']}/{v['total']})" if v['total'] else 'N/A'
    for row in rows:
        metrics=row['metrics']
        lines.append('| '+row['file']+' | '+str(row['cases_passed'])+'/'+str(row['cases_total'])+' | '+str(row['provider_or_execution_errors'])+' | '+' | '.join(percent(metrics[k]) for k in ('intent','extraction','tool','context'))+' | '+str(round(row['tokens']['totalTokenCount']/max(1,row['llm_calls']),1))+' | '+str(row['latency_mean_ms'])+' |')
    if paired:
        lines+=['','## So sánh trên cùng lượt thành công','',
            'Bỏ các lượt lỗi provider/exception ở một trong hai phía; không bỏ các lượt sai ngữ nghĩa. Đây là bảng thích hợp hơn để so sánh chất lượng prompt.','']
        for label,s in paired.items():
            lines.append(f"- {label}: {s['turns']} lượt chung; Intent {percent(s['metrics']['intent'])}; Extraction {percent(s['metrics']['extraction'])}; Tool {percent(s['metrics']['tool'])}; Context {percent(s['metrics']['context'])}; token/LLM thành công {round(s['tokens']['totalTokenCount']/max(1,s['llm_calls']),1)}.")
    lines+=['','## Kiểm tra chất lượng câu trả lời và chi phí','',
        '| Lần chạy | Safety/hallucination proxy | Response Quality proxy | Tổng token | Request Gemini TB (ms, không gồm chờ quota) |',
        '|---|---:|---:|---:|---:|']
    for row in rows:
        lines.append('| '+row['file']+' | '+percent(row['metrics']['hallucination_proxy'])+' | '+percent(row['metrics']['response_quality_proxy'])+' | '+str(row['tokens']['totalTokenCount'])+' | '+str(row.get('generation_latency_mean_ms') or 'Chưa đo riêng')+' |')
    lines+=['','## Nguyên nhân từng FAIL','',
        'Phân loại là chẩn đoán từ trace, không phải chứng minh nhân quả. Nếu baseline thiếu mã HTTP thì giữ nhãn chưa xác định. Lỗi một lượt trong chuỗi có thể làm các lượt sau thiếu ngữ cảnh; xem `upstream_failed_turn`.','']
    for name,run in runs.items():
        lines+=['### '+name,'']
        failures=[r for r in run['results'] if not r['passed']]
        if not failures:lines.append('Không có FAIL theo các assertion đã công bố.')
        for r in failures:
            for index,t in enumerate(r['turns']):
                if not t['passed']:
                    broken=', '.join(k for k,v in t['checks'].items() if not v)
                    status=','.join(str(e.get('http_status')) for e in t.get('provider_failures',[]))
                    lines.append(f"- {r['id']} lượt {index+1}: {', '.join(t['failure_categories']) or 'chưa phân loại'}; kiểm tra lỗi: {broken or 'exception'}"+(f'; HTTP {status}' if status else '')+'.')
    lines+=['','## Chẩn đoán và quyết định tối ưu','',
        '- TC40: prompt chưa phân biệt hủy tác vụ với khởi tạo chuyến mới. Đã tách ý nghĩa; không thêm câu trả lời theo input.',
        '- TC41–TC43, TC47: ranh giới thông tin thành phố, tìm hoạt động và cá nhân hóa chưa rõ. Sửa prompt và mô tả intent/venue entity, không đổi kiến trúc tool.',
        '- TC50: tool có thể trả tập rỗng hợp lệ nhưng workflow không có câu trả lời. Bổ sung thông báo theo kết quả thật.',
        '- TC58/TC70: cung cấp phương tiện/khung giờ bị xem như nói chuyện chung. Mở rộng định nghĩa trip_planning cho dữ liệu ràng buộc, không thêm mẫu câu test.',
        '- TC61: baseline không đưa ngày hiện tại nên suy ngày tương đối sai. Bổ sung ngày và múi giờ có giới hạn, đồng hồ test cố định.',
        '- TC64/TC65: schema date hợp lệ không chứng minh ngày được người dùng cung cấp. Prompt yêu cầu làm rõ; backend chặn tự suy tháng/năm khi không có căn cứ.',
        '- TC69: phiên bản cuối vẫn có lượt tự chọn 3 ngày từ khoảng 3–5 ngày. Ghi FAIL, không nới nhãn để PASS và không mở vòng tối ưu thứ tư.',
        '- TC73/TC74: thiếu biểu diễn sở thích loại trừ và/hoặc chọn nhầm intent. Thêm trường có validation, giữ state và lọc trên catalog; không giả định biết tình trạng đông người thực tế.',
        '- TC77: dùng catalog địa điểm để trả lời câu hỏi thời tiết không phù hợp. Prompt chuyển thông tin trực tiếp chưa xác minh sang trả lời giới hạn.',
        '- TC83: fixture Đà Lạt trước đây mang tag biển mặc định; khi loại trừ biển thì không còn ứng viên. Đã sửa fixture và chạy lại riêng, giữ nguyên prompt vòng 3 và giữ trace cũ.',
        '- Các lỗi HTTP 429/503, timeout hoặc lỗi không đủ trace để phân loại được giữ riêng. Lượt sau một lỗi trong hội thoại có thể thiếu state do lượt trước chưa hoàn thành, không tự gán hết lỗi cho prompt.',
        '- Holdout TC53: tự coi cách nói thời lượng chưa chắc chắn thành 2 ngày và còn suy số người/phương tiện; cần làm rõ nhưng không làm.',
        '- Holdout TC59: nhận diện phương tiện cycling nhưng chọn place_search thay vì cập nhật ràng buộc; entity không được đưa vào state.',
        '- Holdout TC68: tự đổi nửa tháng thành giới hạn 14 ngày, chưa hỏi rõ số ngày.',
        '- Holdout TC72: câu trả lời nói đã tăng lên 3 người nhưng entity bỏ thiếu party_size, state vẫn là 2. Đây là một xác nhận thay đổi không có căn cứ trong state, dù safety proxy không bắt được.',
        '', 'Chọn phiên bản vòng 3 theo development; chạy holdout sau đó, không chỉnh từ holdout. Chất lượng câu trả lời vẫn có hạn chế: một số câu xác nhận phụ có thể lặp với thông báo workflow. Proxy tự động không phát hiện đầy đủ lỗi văn phong này.']
    lines+=['', 'Prompt hệ thống giảm từ 266 xuống 252 từ, nhưng tổng token còn gồm mô tả schema và ngữ cảnh. Trên 44 lượt chung, token/LLM tăng từ 574,6 lên 647,5 (khoảng 12,7%); output giảm từ 4.100 xuống 3.360 token. Chọn vòng 3 vì chất lượng tốt hơn trong mức chi phí này, không tuyên bố giảm tổng token. Request Gemini trung bình bản chọn khoảng 1,65 giây; latency runner cao hơn do cố ý giãn request.',
        '', 'Regression offline cuối: 217/217 test đạt, gồm TC01–TC30 và test hợp đồng mới. Holdout vẫn FAIL TC53, TC59, TC68, TC72; development còn FAIL TC69. Không có vòng chỉnh thứ tư hoặc sửa từ holdout.']
    lines+=['','## Giới hạn đánh giá','',
        'Hallucination và Response Quality trong JSON chỉ là proxy tự động (lộ thông tin nội bộ, có trả lời/kết quả, độ dài và assertion nội dung). Không thể suy ra độ tự nhiên hay tỷ lệ bịa thực tế từ proxy 100%. Chưa dùng giám khảo độc lập. Các trace được giữ để rà soát thủ công.',
        '', 'Latency runner có retry và chờ giãn request; không so trực tiếp với request latency riêng ở vòng cuối. Tổng token các lần chạy có số lượt thành công khác nhau cũng không thể so trực tiếp. `paired-comparison.json` cung cấp tập lượt chung.',
        '', 'Test chỉ chạy một mẫu mỗi input với temperature=0. Kết quả không chứng minh độ ổn định qua nhiều lần chạy hoặc trên dữ liệu thực. Mô hình vẫn có thể lỗi; quota/503 được tách riêng.',
        '', 'Prompt và mô tả schema cuối nằm tại `prompt-final.txt`, `app/agents/chat_understanding.py` và `app/modules/trip_planner/requirement_extractor.py`. Danh sách file thay đổi, cách chạy và định nghĩa chỉ số xem README.md.']
    (ROOT/'RESULTS.md').write_text('\n'.join(lines)+'\n',encoding='utf-8')
    print(json.dumps(rows))


if __name__=='__main__':main()
