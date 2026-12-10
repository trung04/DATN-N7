"""Publish authored benchmark data for review; never execute models or planners."""
import hashlib
import html
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'ai/evaluation/datasets/trip-planner-v3-design'
OUT = ROOT / 'outputs/trip-planner-test-dataset'


def read(name):
    return json.loads((DATA / name).read_text(encoding='utf-8'))


def lines(name):
    return [json.loads(s) for s in (DATA / name).read_text(encoding='utf-8').splitlines()]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    roles = read('place_roles.json')
    bank = {p['place_id']: p for p in lines('place_bank.jsonl')}
    # Human-reviewable concept evidence, not model output or measured relevance.
    concepts = {
        'beach': ['beach', 'beach_duplicate', 'beach_alt'],
        'temple': ['temple', 'temple_alt'],
        'seafood': ['seafood'],
    }
    indirect = {'beach': ['park'], 'temple': ['mountain'], 'seafood': []}
    judgments = []
    for case in lines('algorithm_cases.jsonl'):
        for pid in case['candidate_place_ids']:
            evidence = []
            matched = []
            for concept in case['independent_relevance']['target_concepts']:
                direct = pid in [roles[r] for r in concepts[concept]]
                partial = pid in [roles[r] for r in indirect[concept]]
                grade = 3 if direct else 1 if partial else 0
                evidence.append({'concept': concept, 'grade': grade,
                    'basis': 'named venue role/name in frozen catalog' if direct else
                    'adjacent park/coastal or mountain/spiritual context; review required' if partial else
                    'no assigned evidence for this concept; not proof of absence'})
                if direct:
                    matched.append(concept)
            judgments.append({'case_id': case['case_id'], 'place_id': pid,
                'place_name': bank[pid]['name'], 'concept_judgments': evidence,
                'grade': max((x['grade'] for x in evidence), default=0),
                'covered_concepts': matched, 'label_status': 'DRAFT_REFERENCE_REQUIRES_HUMAN_REVIEW',
                'execution_status': 'NOT_RUN'})
    path = DATA / 'relevance_judgments.jsonl'
    path.write_text(''.join(json.dumps(x, ensure_ascii=False)+'\n' for x in judgments), encoding='utf-8')
    manifest = read('manifest.json')
    manifest['draft_relevance_judgments'] = len(judgments)
    manifest['files_sha256'][path.name] = hashlib.sha256(path.read_bytes()).hexdigest()
    (DATA / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    esc = lambda x: html.escape(str(x))
    pretty = lambda x: esc(json.dumps(x, ensure_ascii=False, indent=2))
    sections = []
    for c in lines('chat_scenarios.jsonl'):
        turns = ''.join(f'<h4>Lượt {i}</h4><p class="message">{esc(t["message"])}</p>'
            f'<pre>{pretty(t["expected"])}</pre>' for i,t in enumerate(c['turns'],1))
        sections.append(f'<details data-kind="chat"><summary>{esc(c["case_id"])} · {esc(c["title"])}</summary>'
            f'<p>Nhóm: {esc(c["group"])} · {esc(c["split"])} · {esc(c["capability_assessment"])} · NOT_RUN</p>'
            f'<p>Trạng thái đầu: {esc(c["initial_state_fixture"])}</p>{turns}'
            f'<pre>{pretty({k:c[k] for k in ("notes","fault_injection") if k in c})}</pre></details>')
    sections.append('<h2>60 bài toán thuật toán</h2>')
    for c in lines('algorithm_cases.jsonl'):
        req = {k:v for k,v in c['request'].items() if k not in ('opening_overrides','duration_overrides')}
        sections.append(f'<details data-kind="planner"><summary>{esc(c["case_id"])} · {esc(c["title"])}</summary>'
            f'<p>{esc(c["group"])} · {esc(c["split"])} · Kỳ vọng thiết kế: {esc(c["expected_outcome"])} · NOT_RUN</p>'
            f'<p>Ma trận giả lập: {esc(c["route_fixture"])}</p><pre>{pretty(req)}</pre>'
            f'<h4>Ràng buộc bắt buộc</h4><pre>{pretty(c["hard_assertions"])}</pre>'
            f'<h4>Điều kiện mềm</h4><pre>{pretty(c["soft_assertions"])}</pre>'
            f'<p>Lý do bất khả thi: {esc(c["infeasibility_reason"])}</p>'
            '<p>Giờ mở cửa, thời lượng và chi tiết đầy đủ nằm trong JSONL. Chưa xác nhận lời giải bằng thuật toán.</p></details>')
    report = '''<!doctype html><html lang="vi"><meta charset="utf-8"><title>Bộ kiểm thử AI Trip Planner</title>
<style>body{font:16px/1.6 system-ui;max-width:1100px;margin:36px auto;padding:0 24px;color:#173e3b;background:#f5f8f6}h1{line-height:1.3}details{background:white;border:1px solid #d2dfd8;border-radius:12px;margin:12px 0;padding:14px}summary{cursor:pointer;font-weight:650}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f4f6f7;padding:14px;font-size:13px;color:#243a46}.notice{padding:18px;background:#fff2cc;border-radius:12px}input{box-sizing:border-box;width:100%;padding:15px;font:inherit;border:1px solid #afc6bc;border-radius:10px;position:sticky;top:8px}.message{padding:15px;border-left:4px solid #21826b}a{color:#08745c}</style>
<h1>Bộ dữ liệu kiểm thử AI Trip Planner</h1><p class="notice"><b>NOT_RUN — chưa chạy kiểm thử, chưa gọi Gemini, chưa có chỉ số.</b><br>120 kịch bản chat (138 lượt nhập) và 60 bài toán × 3 thuật toán dự kiến. Các nhãn là đặc tả cần duyệt, không phải kết quả thực nghiệm.</p>
<p>Catalog tham chiếu 6.261 địa điểm; ngân hàng kiểm soát 13 bản ghi. Ma trận và giờ mở cửa là giả lập, không phải dữ liệu định tuyến/giờ mở cửa thực địa.</p>
<p>Chat: 24 validation / 96 test. Thuật toán: 12 validation / 48 test.</p>
<p><a href="Bo_du_lieu_Trip_Planner_NOT_RUN.zip">Tải toàn bộ dữ liệu và tài liệu</a></p>
<input id="q" placeholder="Tìm theo mã, câu nhập, nhóm hoặc điều kiện…"><h2>120 kịch bản chatbot</h2>'''
    report += ''.join(sections) + '''<script>document.getElementById('q').addEventListener('input',e=>{const q=e.target.value.toLocaleLowerCase('vi');document.querySelectorAll('details').forEach(d=>d.hidden=!d.textContent.toLocaleLowerCase('vi').includes(q));});</script></html>'''
    (OUT/'Bo_du_lieu_Trip_Planner_NOT_RUN.html').write_text(report, encoding='utf-8')
    with zipfile.ZipFile(OUT/'Bo_du_lieu_Trip_Planner_NOT_RUN.zip','w',zipfile.ZIP_DEFLATED) as z:
        for p in sorted(DATA.iterdir()):
            if p.is_file():
                z.write(p, 'trip-planner-v3-design/'+p.name)
        z.write(OUT/'Bo_du_lieu_Trip_Planner_NOT_RUN.html', 'Bo_du_lieu_Trip_Planner_NOT_RUN.html')
    print(json.dumps({'status':'NOT_RUN','chat_scenarios':120,'chat_turns':138,'algorithm_cases':60,
        'draft_judgments':len(judgments),'output':str(OUT)},ensure_ascii=True))


if __name__ == '__main__':
    main()
