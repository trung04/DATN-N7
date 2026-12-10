"""Export truthful offline recommendation measurements and a portable report."""
import csv,json,html,sys,statistics,hashlib,zipfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from evaluation.recommendation120_dataset import load
ROOT=Path(__file__).resolve().parents[2];DATA=ROOT/'ai/evaluation/datasets/recommendation-v2-120'
RESULTS=ROOT/'ai/evaluation/results/recommendation-v2-120';OUT=ROOT/'outputs/recommendation-evaluation-120'
METHODS={'rating_only':'Chỉ Bayesian Rating','tfidf':'TF-IDF','semantic':'BGE-M3 thuần','content_rating':'BGE-M3 + Rating',
 'personalized_legacy':'Hành vi + MMR cũ','personalized_current':'Hành vi + Guarded MMR hiện tại','personalized_selected':'Hành vi + Guarded MMR chọn trên validation'}
GROUPS={'cold':'Chưa có lịch sử','aligned':'Lịch sử nhất quán','history_only':'Chỉ có lịch sử',
 'changed_preferences':'Sở thích mới khác lịch sử','negative':'Tiêu cực / loại trừ','multi_interest':'Nhiều sở thích',
 'all':'Toàn bộ','test':'Test','validation':'Validation'}

def main():
    OUT.mkdir(parents=True,exist_ok=True);report=json.loads((RESULTS/'report.json').read_text(encoding='utf-8'))
    cases,qrels=load(DATA);bycase={c['case_id']:c for c in cases}
    places={p['place_id']:p for p in (json.loads(x) for x in (DATA/'catalog.jsonl').read_text(encoding='utf-8').splitlines())}
    for name,expected in report['dataset']['files_sha256'].items():assert hashlib.sha256((DATA/name).read_bytes()).hexdigest()==expected,name
    totals={};details=[]
    for method in METHODS:
        path=RESULTS/method/'runs.jsonl';runs=[json.loads(x) for x in path.read_text(encoding='utf-8').splitlines()]
        assert len(runs)==len({r['case_id'] for r in runs})==120,method
        for r in runs:
            c=bycase[r['case_id']];assert r['case_profile_hash']==hashlib.sha256(json.dumps(c,sort_keys=True).encode()).hexdigest(),('stale profile',method,c['case_id'])
            assert set(r['ids'])<=set(qrels[c['case_id']]),('scope/history leakage',method,c['case_id'])
            for k in (5,10,20):
                m=r['metrics'][str(k)]
                assert m['exclusion_violations']==m['scope_violations']==0
                details.append([METHODS[method],r['case_id'],GROUPS[c['cohort']],r['split'],k,m['precision'],m['recall'],m['mrr'],m['ndcg'],m['ild'],m['preference_coverage'],m['exclusion_violations'],m['returned']])
        totals[method]=len(runs)
    overview=[r for r in report['reports'] if r['group'] in ('all','test')]
    groups=[r for r in report['reports'] if r['group'].startswith('test:') and r['k']==10]
    selection=report['selection'];params=selection['selected']['parameters']
    values={
     'summary':[[METHODS[r['method']],GROUPS[r['group']],r['k'],r['profiles'],r['precision'],r['recall'],r['mrr'],r['ndcg'],r['ild'],r['preference_coverage'],r['exclusion_violations'],r['ild_n']] for r in overview],
     'groups':[[METHODS[r['method']],GROUPS[r['group'].split(':')[1]],r['profiles'],r['precision'],r['recall'],r['mrr'],r['ndcg'],r['ild'],r['preference_coverage'],r['exclusion_violations'],r['ild_n']] for r in groups],
     'profiles':[[c['case_id'],GROUPS[c['cohort']],c['family'],c['split'],'; '.join(c['preferences']),'; '.join(c['target_concepts']),
        c['filters']['city'],c['filters']['place_type'],len(c['history']),len(c['history_partition_ids']),len(c['negative_ids']),len(c['explicit_excluded_ids']),c['candidate_count'],c['relevant_total']] for c in cases],
     'history':[[c['case_id'],e['event_id'],e['place_id'],places[e['place_id']]['name'],e['action'],e.get('active'),e.get('rating'),e['occurred_at']] for c in cases for e in c['history']],
     'details':details,
     'tuning':[[r['parameters']['preference_alpha'],r['parameters']['mmr_lambda'],r['parameters']['mmr_relevance_tolerance'],r['parameters']['personalized_content_weight'],r['ndcg'],r['recall'],r['ild'],r['preference_coverage'],r['violations'],'Được chọn' if r['parameters']==params else None] for r in selection['trials']],
     'manifest':report['dataset'],'parameters':params,'vector_mismatch_count':len(report['vector_audit']['payload_document_mismatches'])}
    (OUT/'workbook_data.json').write_text(json.dumps(values,ensure_ascii=False),encoding='utf-8')
    def percent(value):return 'Không xác định' if value is None else f'{100*value:.2f}%'
    def decimal(value):return 'Không xác định' if value is None else f'{value:.4f}'
    def table(rows):
        header=['Phương pháp','Nhóm','K','Hồ sơ','Precision','Recall','MRR','nDCG','ILD','Coverage','Vi phạm']
        text='<table><tr>'+''.join('<th>'+x+'</th>' for x in header)+'</tr>'
        for r in rows:
            group=GROUPS.get(r['group'],GROUPS.get(r['group'].split(':')[-1],r['group']))
            row=[METHODS[r['method']],group,r['k'],r['profiles'],percent(r['precision']),percent(r['recall']),decimal(r['mrr']),decimal(r['ndcg']),decimal(r['ild']),percent(r['preference_coverage']),r['exclusion_violations']]
            text+='<tr>'+''.join('<td>'+html.escape(str(x))+'</td>' for x in row)+'</tr>'
        return text+'</table>'
    test10=[r for r in report['reports'] if r['group']=='test' and r['k']==10]
    h='''<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Recommendation 120 hồ sơ</title><style>body{font:16px/1.6 Arial,sans-serif;background:#f3f7f5;color:#203e35;max-width:1350px;margin:35px auto;padding:0 24px}h1{font-size:30px}section{padding:24px;border-radius:16px;background:white;margin:24px 0;overflow:auto}table{border-collapse:collapse;white-space:nowrap;width:100%;font-size:13px}td,th{padding:10px;border-bottom:1px solid #dae4df;text-align:right}th{background:#eaf2ed}td:first-child,th:first-child,td:nth-child(2){text-align:left}.note{padding:16px;background:#fff1cf;border-radius:12px}summary{font-weight:bold;cursor:pointer}</style><h1>Đánh giá Recommendation</h1>'''
    h+=f"<p>Catalog {len(places):,} địa điểm. 120 hồ sơ mô phỏng, 680 hành vi, {report['dataset']['judgment_count']:,} nhãn silver. Validation 24 / test 96; family không giao nhau.</p>"
    h+='<p class="note"><b>Nhãn tự động, không phải human gold; hành vi không phải người dùng thật.</b> So sánh in-process trên cùng pool và cùng loại trừ cứng. TF-IDF/BGE thuần không có đầu vào khi chỉ có lịch sử: trả rỗng, không truyền nhãn đích ẩn để làm đẹp kết quả. Xem theo nhóm để tránh kết luận sai từ trung bình.</p>'
    h+='<section><h2>Tập test tại K=10</h2>'+table(test10)+'</section>'
    h+='<section><h2>Từng nhóm trên tập test tại K=10</h2>'+table(groups)+'</section>'
    h+='<section><h2>Cấu hình chọn trên validation</h2><pre>'+html.escape(json.dumps(params,indent=2))+'</pre><p>'+html.escape(selection['policy'])+'</p><p>Không tự thay mặc định của dịch vụ đang chạy.</p></section>'
    h+='<section><details><summary>Xem K=5,10,20 và toàn bộ hồ sơ</summary>'+table(overview)+'</details></section>'
    h+='<section><h2>Đối chiếu với cấu hình hiện tại</h2><ul>'
    for r in report['paired_selected_vs_current_test']:
        h+='<li>'+html.escape(r['metric_at_10'])+': chênh lệch trung bình '+decimal(r['mean_difference'])+', CI 95% bootstrap theo '+str(r['families'])+' family: '+html.escape(str(r['family_bootstrap_95_ci']))+'</li>'
    h+='</ul><p>CI chứa 0: chưa có bằng chứng rõ về cải thiện ổn định. Không coi 96 biến thể hồ sơ là 96 người dùng độc lập.</p></section>'
    h+=f'<section><h2>Giới hạn dữ liệu</h2><p>Có {values["vector_mismatch_count"]} địa điểm khác metadata giữa payload vector và catalog, bao gồm đổi loại địa điểm. Giữ nguyên vector như hệ thống đang có, không âm thầm sửa index hoặc embedding lại. Kết quả có thể chịu ảnh hưởng sai khác này. Thời gian raw là in-process, cache embedding sở thích, không gồm HTTP/model startup/fit TF-IDF; không so với latency HTTP Search.</p><p>Những ID cùng tên chuẩn hóa với địa điểm lịch sử được giữ lại khỏi tập đánh giá để tránh rò rỉ tên trùng. Không khẳng định mọi chi nhánh cùng tên là cùng một thực thể ngoài đời.</p></section></html>'
    (OUT/'Bao_cao_Recommendation_120.html').write_text(h,encoding='utf-8')
    lines=['# Đánh giá Recommendation trên 120 hồ sơ','',
       '**Nhãn silver, lịch sử mô phỏng. Không phải nghiên cứu người dùng thực hoặc human gold.**','',
       f"Catalog {len(places)} địa điểm; 120 hồ sơ; 680 hành vi; {report['dataset']['judgment_count']} nhãn. Validation 24 / test 96.",'',
       '| Phương pháp | P@10 | R@10 | MRR@10 | nDCG@10 | ILD@10 | Coverage@10 | Vi phạm |',
       '|---|---:|---:|---:|---:|---:|---:|---:|']
    for r in test10:lines.append(f"| {METHODS[r['method']]} | {percent(r['precision'])} | {percent(r['recall'])} | {decimal(r['mrr'])} | {decimal(r['ndcg'])} | {decimal(r['ild'])} | {percent(r['preference_coverage'])} | {r['exclusion_violations']} |")
    lines+=['','Cấu hình được chọn chỉ trên validation: `'+json.dumps(params)+'`. Không tự triển khai lên dịch vụ đang chạy.','',
       'Xem bảng từng nhóm để đánh giá đúng phạm vi: baseline nội dung thuần không dùng lịch sử, do đó nhóm history_only trả rỗng. Mỗi nhóm test có 16 hồ sơ, toàn bộ mỗi nhóm có 20 hồ sơ.','',
       '20 kiểm thử riêng xác minh personalized native tự loại địa điểm rating thấp mà không dựa vào mask loại trừ của benchmark.','',
       f"{values['vector_mismatch_count']} địa điểm có metadata chưa đồng nhất giữa catalog và Qdrant. Giữ nguyên index như thực tế, không tạo embedding mới."]
    (OUT/'KET_QUA.md').write_text('\n'.join(lines)+'\n',encoding='utf-8')
    (OUT/'selected_parameters.json').write_text(json.dumps(params,indent=2),encoding='utf-8')
    print(json.dumps({'requests':totals,'profiles':len(cases),'history_events':len(values['history'])},ensure_ascii=True))

if __name__=='__main__':main()
