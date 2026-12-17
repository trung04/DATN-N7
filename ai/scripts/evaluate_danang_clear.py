"""Clear-query Da Nang benchmark; one validation-only weighted RRF search."""
import csv,hashlib,json,sys,statistics,time,os,gc
from pathlib import Path
from collections import Counter
sys.path.insert(0,str(Path(__file__).resolve().parent))
from audit_search_benchmark import readjsonl,save,jsonl,table,catalog_label,SIMPLE,MULTI,reconcile

def main():
    import numpy as np
    import torch
    from sentence_transformers import SentenceTransformer
    from app.modules.semantic_search.text_search import bm25
    torch.set_num_threads(4);torch.set_num_interop_threads(1)
    root=Path(__file__).resolve().parents[2];out=root/'outputs/search-danang-clear';out.mkdir(exist_ok=True)
    (out/'.gitignore').write_text('*\n')
    catalog=[p for p in readjsonl(root/'outputs/evaluation-v3-7599/catalog.jsonl') if p['city']=='Đà Nẵng' and p.get('active',True)]
    specs=[]
    for kind,rows in [('single',SIMPLE),('multi',MULTI)]:
        valid=[]
        for i,(text,venue,criteria) in enumerate(rows):
            if any(catalog_label({'criteria':criteria},p)[0]>=2 for p in catalog if p['place_type']==venue):valid.append((f'{kind}-{i}',text,venue,criteria))
        if kind=='multi':valid=sorted(valid,key=lambda r:hashlib.sha256(r[0].encode()).hexdigest())[:15]
        specs.extend(valid)
    assert len(specs)==40
    families=sorted([r[0] for r in specs],key=lambda x:hashlib.sha256(('danang-holdout:'+x).encode()).hexdigest())
    validation=set(families[:8]);qs=[];grades={}
    for family,text,venue,criteria in specs:
        # Explicit, natural paraphrases; all three variants stay in the same split.
        variants=[text,f'Nhu cầu của tôi: {text[0].lower()+text[1:]}',f'Hãy tìm địa điểm theo yêu cầu sau: {text[0].lower()+text[1:]}']
        for v in variants:
            q=dict(query_id=f'DN{len(qs)+1:03d}',query=v+' tại Đà Nẵng',family=family,category=family.split('-')[0],criteria=criteria,place_type=venue,split='validation' if family in validation else 'test')
            grades[q['query_id']]={p['place_id']:catalog_label(q,p)[0] for p in catalog if p['place_type']==venue}
            q['relevant_total']=sum(g>=2 for g in grades[q['query_id']].values());qs.append(q)
    jsonl(out/'queries.jsonl',qs)
    table(out/'judgments.csv',[dict(query_id=qid,place_id=pid,grade=g) for qid,rows in grades.items() for pid,g in rows.items()])
    save(out/'manifest.json',dict(places=len(catalog),city='Đà Nẵng',queries=len(qs),independent_need_families=40,validation_families=8,test_families=32,validation_queries=24,test_queries=96,label_type='silver; not human-adjudicated',selection='Supported needs only, no ranking-dependent selection; same family kept in one split',input='description only',tuning='One fixed grid on validation only; no test-based choice',invalid_and_other_cities_excluded=True))
    cached=root/'outputs/search-audit-v4';matrices={};qvec={};ids=[p['place_id'] for p in catalog]
    for key,name in [('minilm','sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2'),('bge','BAAI/bge-m3')]:
        data=np.load(cached/f'{key}-vectors.npz');lookup={pid:i for i,pid in enumerate(data['ids'].tolist())}
        matrices[key]=data['vectors'][[lookup[pid] for pid in ids]]
        model=SentenceTransformer(name,device='cpu',local_files_only=True)
        qvec[key]=model.encode([q['query'] for q in qs],batch_size=16,normalize_embeddings=True,show_progress_bar=False)
        del model;gc.collect();print(f'{key}: query vectors complete; catalog vectors reused',flush=True)
    rankings={}
    for n,q in enumerate(qs):
        scope=[i for i,p in enumerate(catalog) if p['place_type']==q['place_type']];pids=[ids[i] for i in scope]
        lexical=bm25(q['query'],[catalog[i]['description'] for i in scope])
        ranks={'bm25':[pids[i] for i in sorted(range(len(scope)),key=lambda j:(-lexical[j],pids[j])) if lexical[i]>0]}
        for key in ('minilm','bge'):
            scores=matrices[key][scope]@qvec[key][n]
            ranks[key]=[pids[i] for i in sorted(range(len(scope)),key=lambda j:(-float(scores[j]),pids[j]))]
        rankings[q['query_id']]=ranks
        print(f'Rank {n+1}/{len(qs)}',flush=True)
    def fused(r,c,weight,depth):
        scores=Counter()
        for method,w in [('bm25',1-weight),('bge',weight)]:
            for pos,pid in enumerate(r[method][:depth],1):scores[pid]+=w/(c+pos)
        return sorted(scores,key=lambda pid:(-scores[pid],pid))
    trials=[]
    for c in (10,30,60):
        for w in (.35,.5,.65,.8):
            for depth in (50,100):
                values=[reconcile(fused(rankings[q['query_id']],c,w,depth)[:20],grades[q['query_id']],10)['ndcg'] for q in qs if q['split']=='validation']
                trials.append(dict(c=c,dense_weight=w,depth=depth,validation_ndcg10=statistics.mean(values)))
    best=sorted(trials,key=lambda r:(-r['validation_ndcg10'],abs(r['dense_weight']-.5),abs(r['c']-60),r['depth']))[0]
    save(out/'selected-config.json',best);table(out/'validation-grid.csv',trials)
    runs=[]
    for q in qs:
        r=rankings[q['query_id']]
        r['hybrid_rrf']=fused(r,60,.5,100)
        r['hybrid_tuned']=fused(r,best['c'],best['dense_weight'],best['depth'])
        for method,ranked in r.items():runs.append(dict(query_id=q['query_id'],method=method,split=q['split'],ids=ranked[:20],metrics={str(k):reconcile(ranked[:20],grades[q['query_id']],k) for k in (5,10,20)}))
    jsonl(out/'runs.jsonl',runs);summary=[]
    for split in ('all','validation','test'):
        for method in ('minilm','bge','bm25','hybrid_rrf','hybrid_tuned'):
            selected=[r for r in runs if r['method']==method and (split=='all' or r['split']==split)]
            for k in (5,10,20):summary.append(dict(method=method,split=split,k=k,queries=len(selected),**{m:statistics.mean(r['metrics'][str(k)][m] for r in selected) for m in ('precision','recall','mrr','ndcg')}))
    save(out/'summary.json',summary);table(out/'metrics.csv',summary)
    lines=['# Search Đà Nẵng — kết quả thực chạy','',f'Catalog: {len(catalog)} địa điểm Đà Nẵng. 120 câu rõ ràng thuộc 40 nhu cầu, mỗi nhu cầu 3 cách diễn đạt; không phải 120 nhu cầu độc lập. Tập test 96 câu/32 nhu cầu; validation 24 câu/8 nhu cầu. Chỉ giữ nhu cầu có nhãn liên quan trong catalog; không có truy vấn vô nghĩa hoặc ngoài thành phố.','', 'Nhãn silver tự động, đã loại bằng chứng từ địa chỉ. Chưa có người độc lập thẩm định. Không sửa nhãn theo xếp hạng.','',f'Hybrid tối ưu: {best}. Chọn duy nhất theo nDCG@10 validation trong 24 cấu hình cố định; không chọn theo test. BM25/MiniLM/BGE và Hybrid dùng cùng mô tả, bộ lọc và ứng viên. Không thêm Rating/MMR. Không thay production.','', '## Kết quả test giữ riêng','', '| Phương pháp | K | Precision | Recall | MRR | nDCG |','|---|---:|---:|---:|---:|---:|']
    for r in summary:
        if r['split']=='test':lines.append('| '+r['method']+' | '+str(r['k'])+' | '+' | '.join(f'{r[m]:.4f}' for m in ('precision','recall','mrr','ndcg'))+' |')
    lines+=['','Các số liệu là offline từ mô tả; không phải đo endpoint Qdrant Cloud. Tái sử dụng toàn bộ vector catalog, chỉ tính vector truy vấn. Không indexing, gọi LLM/Mapbox, hay ghi database. Điểm trên phạm vi truy vấn rõ ràng có đáp án không đại diện cho mọi câu người dùng có thể nhập. Hybrid không được đảm bảo thắng mọi chỉ số.']
    (out/'BAO_CAO.md').write_text('\n'.join(lines),encoding='utf-8')
    import html,zipfile
    (out/'Bao_cao.html').write_text('<meta charset="utf-8"><style>body{max-width:1100px;margin:35px auto;font:16px Arial}pre{white-space:pre-wrap;line-height:1.7}</style><pre>'+html.escape('\n'.join(lines))+'</pre>',encoding='utf-8')
    with zipfile.ZipFile(out/'Search_Da_Nang.zip','w',zipfile.ZIP_DEFLATED) as z:
        for name in ('manifest.json','queries.jsonl','judgments.csv','selected-config.json','validation-grid.csv','runs.jsonl','summary.json','metrics.csv','BAO_CAO.md','Bao_cao.html'):z.write(out/name,name)
    print('TEST RESULTS '+json.dumps([r for r in summary if r['split']=='test' and r['k']==10]),flush=True)

if __name__=='__main__':main()
