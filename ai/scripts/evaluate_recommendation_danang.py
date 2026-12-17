"""Da Nang recommendation comparison using existing profile/ranking/MMR code."""
import gc,html,json,statistics,sys,time,zipfile
from pathlib import Path
from types import SimpleNamespace
from datetime import datetime,timezone
sys.path.insert(0,str(Path(__file__).resolve().parent))
from audit_search_benchmark import readjsonl,jsonl,save,table,catalog_label,reconcile

def main():
    import numpy as np,torch
    from sentence_transformers import SentenceTransformer
    from evaluation import recommendation120_dataset as dataset
    from app.core.config import RankingConfig
    from app.modules.recommendation.schemas import RecommendationRequest
    from app.modules.recommendation.profiles import build_explicit_profile
    from app.modules.recommendation.content_rating import recommend_content_rating
    from app.modules.recommendation.eligibility import display_identity,eligible_for_request
    torch.set_num_threads(4);torch.set_num_interop_threads(1)
    root=Path(__file__).resolve().parents[2];out=root/'outputs/recommendation-danang-current';out.mkdir(exist_ok=True)
    (out/'.gitignore').write_text('*\n')
    catalog=[p for p in readjsonl(root/'outputs/evaluation-v3-7599/catalog.jsonl') if p['city']=='Đà Nẵng' and p.get('active',True)]
    jsonl(out/'catalog.jsonl',catalog)
    cached=np.load(root/'outputs/search-audit-v4/bge-vectors.npz');positions={pid:i for i,pid in enumerate(cached['ids'].tolist())}
    np.savez_compressed(out/'vectors.npz',ids=np.array([p['place_id'] for p in catalog]),vectors=cached['vectors'][[positions[p['place_id']] for p in catalog]])
    dataset.concept_grades=lambda places,concept:{p['place_id']:catalog_label({'criteria':[concept]},p)[0] for p in places}
    dataset.build(out)
    manifest=json.loads((out/'manifest.json').read_text(encoding='utf-8'))
    manifest['version']='recommendation-danang-current-description-v1'
    manifest['limitations']=[x for x in manifest['limitations'] if 'vector_audit.json' not in x]
    manifest['vector_source']='Complete description-v1 evaluation cache; subset to active Da Nang; no production writes'
    manifest['label_corrections']='Generated address clause excluded; unambiguous heritage phrases; same catalog-label rules as search audit'
    save(out/'manifest.json',manifest)
    cases=readjsonl(out/'profiles.jsonl');assert len(cases)==120
    import csv
    grades={}
    with (out/'judgments.csv').open(encoding='utf-8-sig') as f:
        for r in csv.DictReader(f):grades.setdefault(r['case_id'],{})[r['place_id']]=int(r['grade'])
    data=np.load(out/'vectors.npz');vectors=dict(zip(data['ids'].tolist(),data['vectors']))
    assert all(p['place_id'] in vectors for p in catalog)
    texts=sorted({t for c in cases for t in c['preferences']})
    encoder=SentenceTransformer('BAAI/bge-m3',device='cpu',local_files_only=True)
    embeddings=dict(zip(texts,encoder.encode(texts,batch_size=16,normalize_embeddings=True,show_progress_bar=False)))
    del encoder;gc.collect()
    embedding=SimpleNamespace(embed_text=lambda t:embeddings[t],dimensions=1024)
    byid={p['place_id']:p for p in catalog}
    rows_by_type={kind:[dict(id=p['place_id'],data=json.dumps(p,ensure_ascii=False),indexed=1,vector=None,model='benchmark-description-v1',content_hash='cached') for p in catalog if p['place_type']==kind] for kind in ('Hotel','Restaurant','Attraction')}
    runs=[]
    for n,case in enumerate(cases):
        excluded=case['history_partition_ids']+case['negative_ids']+case['explicit_excluded_ids']
        rows=rows_by_type[case['filters']['place_type']]
        store=SimpleNamespace(places=lambda:rows,preferences=lambda user:case['preferences'],interactions=lambda user:case['history'])
        svc=SimpleNamespace(store=store,embedding=embedding,config=RankingConfig(),remote_retrieval=False,model='benchmark-description-v1',
                            content=SimpleNamespace(candidates=lambda *args:[r['id'] for r in rows]),
                            _vector=lambda row:vectors[row['id']],version='offline-production-ranking-description-v1')
        for method in ('bge_content','bge_rating','personalized_mmr','guarded_mmr'):
            tick=time.perf_counter()
            req=RecommendationRequest(user_id='evaluation-'+case['case_id'],preferences=case['preferences'],**case['filters'],exclude_place_ids=excluded,
                limit=10,mode='content_rating' if method in ('bge_content','bge_rating') else 'auto',refresh_variety=False,
                diversity_policy='legacy' if method=='personalized_mmr' else 'guarded')
            if method=='bge_content':
                profile=build_explicit_profile(embedding,req,store,3);ids=[];seen=set()
                if profile.queries:
                    candidates=sorted((pid for pid in grades[case['case_id']] if eligible_for_request(byid[pid],req)),key=lambda pid:(-profile.score(vectors[pid]),pid))
                    for pid in candidates:
                        identity=display_identity(byid[pid])
                        if identity in seen:continue
                        seen.add(identity);ids.append(pid)
                        if len(ids)==10:break
            else:
                result=recommend_content_rating(svc,req,now=datetime.now(timezone.utc),log=False)
                ids=[p['place_id'] for p in result['recommendations']]
            m=reconcile(ids,grades[case['case_id']],10)
            mat=np.stack([vectors[pid] for pid in ids]) if len(ids)>1 else None
            m['ild']=float(((1-np.clip(mat@mat.T,-1,1))/2)[np.triu_indices(len(ids),1)].mean()) if mat is not None else None
            violations=sum(pid in excluded for pid in ids);assert violations==0
            runs.append(dict(case_id=case['case_id'],method=method,split=case['split'],cohort=case['cohort'],ids=ids,metrics=m,exclusion_violations=violations,ranking_only_ms=(time.perf_counter()-tick)*1000))
        print(f'RECO {n+1}/120 {case["case_id"]}',flush=True)
    jsonl(out/'runs.jsonl',runs);summary=[]
    for split in ('all','test','validation'):
        for cohort in ('all',*dataset.GROUPS):
            for method in ('bge_content','bge_rating','personalized_mmr','guarded_mmr'):
                selected=[r for r in runs if r['method']==method and (split=='all' or r['split']==split) and (cohort=='all' or r['cohort']==cohort)]
                row=dict(method=method,split=split,cohort=cohort,profiles=len(selected),empty_lists=sum(not r['ids'] for r in selected))
                for metric in ('precision','recall','mrr','ndcg','ild'):
                    values=[r['metrics'][metric] for r in selected if r['metrics'][metric] is not None]
                    row[metric]=statistics.mean(values) if values else None;row[metric+'_denominator']=len(values)
                summary.append(row)
    save(out/'summary.json',summary);table(out/'metrics.csv',summary)
    test=[r for r in summary if r['split']=='test' and r['cohort']=='all'];assert all(r['profiles']==96 for r in test)
    names={'bge_content':'Content-Based BGE-M3','bge_rating':'Content-Based + Bayesian Rating','personalized_mmr':'Cá nhân hóa + MMR','guarded_mmr':'Cá nhân hóa + Guarded MMR'}
    text=['# Recommendation Đà Nẵng — kết quả thực chạy','',f'Catalog {len(catalog)} địa điểm Đà Nẵng đang hoạt động. 120 hồ sơ mô phỏng = 20 nhóm sở thích × 6 kịch bản; 24 validation và 96 test, tách theo nhóm sở thích. Dùng cùng catalog, vector BGE-M3 mô tả, nhãn và bộ lọc cho bốn phương án.','', 'Các kịch bản: cold-start, lịch sử cùng sở thích, chỉ có lịch sử, đổi sở thích, phản hồi tiêu cực, nhiều sở thích. Lịch sử và ứng viên được tách theo ID và nhóm tên để hạn chế rò rỉ; loại điểm đánh giá thấp và điểm bị loại trừ ở mọi phương án.','', 'Nhãn silver tự động từ catalog, đã loại bằng chứng địa chỉ; chưa được người độc lập thẩm định. Không gán nhãn theo kết quả gợi ý.','', '## Kết quả 96 hồ sơ Test, K=10','', '| Chỉ số | Content-Based | + Bayesian Rating | Cá nhân hóa + MMR | + Guarded MMR |','|---|---:|---:|---:|---:|']
    for metric in ('precision','recall','mrr','ndcg','ild'):text.append('| '+metric+'@10 | '+' | '.join(f'{r[metric]:.4f}' if r[metric] is not None else 'N/A' for r in test)+' |')
    text+=['', '## Điều kiện đo và giới hạn','', 'Đây là benchmark offline: tái sử dụng vector toàn bộ catalog và chạy các hàm profile, scoring, Bayesian Rating, MMR/Guarded MMR hiện có; bộ truy xuất kiểm soát cung cấp cùng toàn bộ ứng viên hợp lệ, không gọi ANN Cloud. Không đo latency API hoặc thay đổi production.','', 'Content-Based thuần trả rỗng ở hồ sơ chỉ có lịch sử và không có sở thích khai báo. Precision vẫn chia 10; các chỉ số chất lượng không được loại các hồ sơ trả rỗng. ILD không xác định khi có dưới 2 kết quả: xem mẫu số từng chỉ số và bảng từng cohort trong metrics.csv; không thay ILD thiếu bằng 0.','', 'ILD = trung bình (1−cosine)/2 trên mọi cặp vector trong Top-10. ILD càng cao càng đa dạng nhưng không đồng nghĩa càng phù hợp. Trọng số nội dung/rating hiện tại 0,6/0,2 được chuẩn hóa thành 75%/25%; Guarded MMR dùng personalized_content_weight=0,95, alpha=0,5, lambda=0,85, tolerance=0,005, pool=100 theo schema. Vì phương án cuối còn khác trọng số và relevance guard, đây không phải phép cô lập tác động duy nhất của MMR.','', 'Không so trực tiếp với số liệu cũ trên catalog khác. Các nhóm mô phỏng không thay thế đánh giá từ hành vi người dùng thật. Không gọi Gemini/Mapbox, không indexing hoặc ghi database.']
    (out/'BAO_CAO.md').write_text('\n'.join(text),encoding='utf-8')
    (out/'Bao_cao.html').write_text('<meta charset="utf-8"><style>body{max-width:1100px;margin:30px auto;font:16px Arial}pre{white-space:pre-wrap;line-height:1.7}</style><pre>'+html.escape('\n'.join(text))+'</pre>',encoding='utf-8')
    with zipfile.ZipFile(out/'Recommendation_Da_Nang.zip','w',zipfile.ZIP_DEFLATED) as z:
        for name in ('manifest.json','profiles.jsonl','interactions.csv','judgments.csv','runs.jsonl','summary.json','metrics.csv','BAO_CAO.md','Bao_cao.html'):z.write(out/name,name)
    print('TEST SUMMARY '+json.dumps(test),flush=True)

if __name__=='__main__':main()
