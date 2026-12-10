"""Prepare small, source-faithful workbook inputs and a standalone HTML report."""
import csv,json,sys,html,zipfile,statistics
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from evaluation.search120_queries import fold
ROOT=Path(__file__).resolve().parents[2]
DATA=ROOT/'ai/evaluation/datasets/place-search-v2-120'
RESULTS=ROOT/'ai/evaluation/results/place-search-v2-120'
OUT=ROOT/'outputs/search-evaluation-120'
LABELS={'bm25':'BM25','bge':'BGE-M3','hybrid':'BGE-M3 + BM25 (RRF)'}
GROUPS={'simple':'Nhu cầu đơn giản','multi':'Nhiều điều kiện','paraphrase':'Diễn đạt gián tiếp',
        'entity':'Tên địa điểm','noisy':'Không dấu / lỗi gõ','no_evidence':'Không có bằng chứng',
        'all':'Toàn bộ 120 câu','answerable':'Câu có địa điểm liên quan','test':'Tập test','validation':'Tập validation'}

def main():
    OUT.mkdir(parents=True,exist_ok=True)
    report=json.loads((RESULTS/'report.json').read_text(encoding='utf-8'))
    answerable=report['dataset_manifest']['answerable_queries'];unanswerable=120-answerable
    queries=[json.loads(x) for x in (DATA/'queries.jsonl').read_text(encoding='utf-8').splitlines()]
    catalog={p['place_id']:p for p in (json.loads(x) for x in (DATA/'catalog_snapshot.jsonl').read_text(encoding='utf-8').splitlines())}
    querymap={q['query_id']:q for q in queries};pool=set();request_count={}
    positive_queries=[q for q in queries if q['relevant_total']>0]
    precision_ceiling=statistics.mean(min(10,q['relevant_total'])/10 for q in positive_queries)
    recall_ceiling=statistics.mean(min(10,q['relevant_total'])/q['relevant_total'] for q in positive_queries)
    for method in LABELS:
        unique={}
        for line in (RESULTS/method/'runs.jsonl').read_text(encoding='utf-8').splitlines():
            r=json.loads(line);unique[(r['query_id'],r['repeat'])]=r
        assert len({r['query_id'] for r in unique.values()})==120,(method,'incomplete')
        request_count[method]=len(unique)
        pool.update((r['query_id'],pid) for r in unique.values() for pid in r['ids'][:20])
    review=[]
    with (DATA/'judgments.csv').open(encoding='utf-8-sig',newline='') as f:
        for r in csv.DictReader(f):
            if (r['query_id'],r['place_id']) not in pool:continue
            p=catalog[r['place_id']];q=querymap[r['query_id']]
            review.append([q['query_id'],q['query'],p['place_id'],p['name'],int(r['grade']),None,
                'draft_silver',r['rationale'],'; '.join(p.get('categories',[])+p.get('tags',[])+p.get('amenities',[])),p.get('description') or ''])
    review.sort(key=lambda r:(r[0],r[3],r[2]))
    summary=[r for r in report['summary'] if r['group'] in ('all','answerable','test')]
    groups=[r for r in report['summary'] if r['group'] in GROUPS and r['group'] not in ('all','answerable','test','validation') and r['k']==10]
    detail=list(csv.DictReader((RESULTS/'per_query.csv').open(encoding='utf-8-sig',newline='')))
    convert=lambda value:float(value) if value!='' else None
    values={
      'summary':[[LABELS[r['method']],GROUPS[r['group']],r['k'],r['query_count'],r['answerable_count'],r['precision'],r['recall'],r['mrr'],r['ndcg'],r['errors'],r['recall_n'],r['ndcg_n']] for r in summary],
      'groups':[[LABELS[r['method']],GROUPS[r['group']],r['query_count'],r['answerable_count'],r['precision'],r['recall'],r['mrr'],r['ndcg'],r['recall_n'],r['ndcg_n']] for r in groups],
      'queries':[[q['query_id'],q['query'],GROUPS[q['category']],q['filters']['city'],q['filters']['place_type'],q['split'],q['family'],q['relevant_total'],q['judgment_count'],', '.join(q['criteria']),q['target_name']] for q in queries],
      'details':[[LABELS[r['method']],r['query_id'],r['query'],GROUPS[r['category']],r['split'],int(r['k']),int(r['relevant_total']),convert(r['precision']),convert(r['recall']),convert(r['mrr']),convert(r['ndcg']),int(r['errors'])] for r in detail],
      'review':review,'no_result':report['no_result_behavior'],'manifest':report['dataset_manifest']}
    (OUT/'workbook_data.json').write_text(json.dumps(values,ensure_ascii=False),encoding='utf-8')
    def pct(v):return 'Không xác định' if v is None else f'{v*100:.2f}%'
    def table(rows):
        header='<tr>'+''.join('<th>'+x+'</th>' for x in ('Phương pháp','Nhóm','K','Số câu','P@K','R@K','MRR@K','nDCG@K'))+'</tr>'
        return '<table>'+header+''.join('<tr>'+''.join('<td>'+html.escape(str(x))+'</td>' for x in (LABELS[r['method']],GROUPS[r['group']],r['k'],r['query_count'],pct(r['precision']),pct(r['recall']),pct(r['mrr']),pct(r['ndcg'])))+'</tr>' for r in rows)+'</table>'
    html_report='''<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Đánh giá tìm kiếm 120 câu</title><style>body{font:16px/1.6 Arial,sans-serif;background:#f4f7f9;color:#20394c;max-width:1200px;margin:40px auto;padding:0 24px}section{background:white;padding:24px;border-radius:16px;margin:24px 0;overflow:auto}h1{font-size:30px}h2{font-size:22px}table{border-collapse:collapse;width:100%;white-space:nowrap;font-size:14px}th,td{padding:10px 12px;text-align:right;border-bottom:1px solid #e1e7ec}th{background:#edf2f6}th:first-child,td:first-child,td:nth-child(2){text-align:left}.note{background:#fff4d5;padding:16px;border-radius:12px}details{margin:18px 0}summary{cursor:pointer;font-weight:bold}</style><h1>Đánh giá tìm kiếm địa điểm</h1>'''
    html_report+=f"<p>120 truy vấn, {len(catalog):,} địa điểm trong snapshot, {report['dataset_manifest']['judgment_count']:,} nhãn silver. Đà Nẵng và loại địa điểm được lọc tường minh. Không gọi Gemini.</p>"
    html_report+=f'<p class="note"><b>Kết quả sơ bộ theo nhãn silver tự động, chưa phải human gold.</b> {answerable} câu có nhãn liên quan; {unanswerable} câu không có nhãn >=2. Không đổi nhãn hoặc xóa câu khó để tăng chỉ số. Recall được tính trên toàn bộ nhãn trong phạm vi lọc; nhãn có thể sai/thiếu bằng chứng và cần rà soát.</p>'
    html_report+='<section><h2>Top-10: các câu có địa điểm liên quan</h2>'+table([r for r in summary if r['group']=='answerable' and r['k']==10])+'</section>'
    html_report+='<section><h2>Top-10: toàn bộ 120 câu</h2>'+table([r for r in summary if r['group']=='all' and r['k']==10])+'<p>Precision tính trên 120 câu. Recall/MRR chỉ tính các câu có nhãn >=2; nDCG chỉ loại các câu có IDCG=0. Xem số mẫu từng chỉ số trong Excel.</p></section>'
    html_report+='<section><h2>Theo nhóm truy vấn (K=10)</h2>'+table(groups)+'</section>'
    html_report+='<section><details><summary>Xem K=5,10,20 và tập test</summary>'+table(summary)+'</details></section>'
    html_report+='<section><h2>Không có bằng chứng phù hợp</h2><ul>'+''.join('<li>'+LABELS[r['method']]+f": tỷ lệ trả rỗng {pct(r['empty_result_rate'])}; vẫn trả địa điểm {pct(r['nonempty_unsupported_rate'])}."+'</li>' for r in report['no_result_behavior'])+'</ul><p>Đây là kiểm tra khả năng từ chối kết quả không được hỗ trợ, không được đưa vào như các câu Recall=1.</p></section>'
    html_report+=f'<section><h2>Hiểu đúng Precision và Recall</h2><p>Truy vấn tên có thể chỉ có một địa điểm đúng: dù tìm đúng Top-1, Precision@10 tối đa vẫn chỉ 10%. Với truy vấn rộng có R địa điểm liên quan, Recall@10 tối đa là min(10,R)/R. Trên {answerable} câu có nhãn liên quan của bộ này, trần lý thuyết trung bình tại K=10 là Precision {pct(precision_ceiling)} và Recall {pct(recall_ceiling)}. Đây là giới hạn theo cấu trúc nhãn, không phải chỉ số đạt được và không thay thế các kết quả đo.</p></section>'
    html_report+='<section><h2>Giới hạn</h2><p>Nhãn dựa trên các nhóm khái niệm trong catalog. Các trường mô tả có thể có dữ liệu làm giàu chưa được xác minh. Chưa đánh giá filter inference, ANN Qdrant, Recommendation hoặc end-to-end chatbot. Latency raw được đo dưới tải không cô lập, không dùng để chọn phương pháp nhanh nhất. Kết quả cũ 36 câu không thuộc báo cáo này.</p></section></html>'
    (OUT/'Bao_cao_Search_120.html').write_text(html_report,encoding='utf-8')
    report_lines=['# Kết quả đánh giá tìm kiếm 120 truy vấn','',
      '**Nhãn silver tự động, chưa được con người xác nhận. Không dùng như kết quả human gold.**','',
      f"Snapshot: {len(catalog)} địa điểm; {report['dataset_manifest']['judgment_count']} nhãn; {answerable} câu có nhãn >=2, {unanswerable} câu chưa có nhãn >=2.",'',
      '| Phương pháp | K | Số câu có liên quan | Precision | Recall | MRR | nDCG |',
      '|---|---:|---:|---:|---:|---:|---:|']
    for r in summary:
        if r['group']=='answerable':report_lines.append(f"| {LABELS[r['method']]} | {r['k']} | {r['query_count']} | {pct(r['precision'])} | {pct(r['recall'])} | {pct(r['mrr'])} | {pct(r['ndcg'])} |")
    report_lines+=['','Có bảng toàn bộ 120 câu, từng nhóm, test/validation và từng truy vấn trong report.json/CSV/Excel. Không trộn các mẫu số.','',
      'Recall thấp với truy vấn rộng có thể do nhiều địa điểm liên quan và K nhỏ; giới hạn tối đa của mỗi câu là min(K,R)/R. Không làm nhỏ tập liên quan để tăng Recall.','',
      'Tập nhãn gán đầy đủ trong phạm vi bộ lọc, nhưng tính đúng chỉ được bảo đảm theo luật silver. Cần review các kết quả Top-20 trong tab Ra soat nhan và bổ sung false negatives trước khi coi là đánh giá cuối.','',
      'Các phương pháp chạy một lần mỗi truy vấn. Một số tiến trình chạy chồng thời gian; không diễn giải latency thành benchmark hiệu năng cô lập. Không có lời gọi Gemini hoặc indexing mới.']
    test10=[r for r in report['summary'] if r['group']=='test' and r['k']==10]
    report_lines+=['','## So sánh trên tập test (K=10)','']
    for metric in ('precision','recall','mrr','ndcg'):
        best=max(test10,key=lambda r:r[metric] if r[metric] is not None else -1)
        report_lines.append(f"- Cao nhất theo {metric}: {LABELS[best['method']]} ({pct(best[metric])}).")
    report_lines+=['','Chỉ chọn phương pháp dựa trên đánh đổi các chỉ số và phạm vi ứng dụng; không mặc định Hybrid luôn thắng. Các kết quả này vẫn phụ thuộc nhãn silver.']
    report_lines+=['',f'Trần lý thuyết trung bình K=10 trên {answerable} câu có nhãn liên quan: Precision {pct(precision_ceiling)}, Recall {pct(recall_ceiling)}. Chỉ là giới hạn từ R và K, không phải kết quả thực nghiệm. Với truy vấn tên chỉ có một điểm đúng, Precision@10 tối đa là 10% dù tìm đúng Top-1.']
    (OUT/'KET_QUA.md').write_text('\n'.join(report_lines)+'\n',encoding='utf-8')
    print(json.dumps({'queries':len(queries),'review_pairs':len(review),'requests':request_count},ensure_ascii=True))

if __name__=='__main__':main()
