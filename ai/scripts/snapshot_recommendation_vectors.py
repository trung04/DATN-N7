"""Read existing Qdrant vectors into an offline evaluation snapshot; no writes."""
import hashlib,json,sys,shutil,time
from pathlib import Path
from urllib.request import Request,urlopen
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from app.modules.recommendation.place_document import place_document
from app.modules.recommendation.eligibility import service_only

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'ai/evaluation/datasets/recommendation-v2-120'

def canonical_document(p):
    value=dict(p);generic={'khách sạn','nhà hàng','điểm tham quan'}
    value['city']=(value.get('city') or '').strip().casefold()
    for key in ('categories','tags','amenities','travel_styles','best_visit_times','suitable_for'):
        items=[str(x).strip().casefold() for x in value.get(key) or []]
        if key=='categories':items=[x for x in items if x not in generic]
        value[key]=sorted(set(items))
    return place_document(value)

def main():
    OUT.mkdir(parents=True,exist_ok=True)
    source=ROOT/'ai/evaluation/datasets/place-search-v2-120/catalog_snapshot.jsonl'
    target=OUT/'catalog.jsonl'
    if target.exists() and target.read_bytes()!=source.read_bytes():raise ValueError('Frozen catalog changed; use new dataset version')
    if not target.exists():shutil.copyfile(source,target)
    catalog=[json.loads(line) for line in target.read_text(encoding='utf-8').splitlines()]
    byid={p['place_id']:p for p in catalog};vectors={};mismatches=[];literal_mismatches=[];models=set();offset=None
    fields=['place_id','model','name','place_type','city','categories','amenities','tags','travel_styles','best_visit_times','suitable_for','description']
    while True:
        body={'limit':128,'with_payload':fields,'with_vector':['dense']}
        if offset is not None:body['offset']=offset
        req=Request('http://127.0.0.1:6335/collections/documents_bge_m3/points/scroll',
            data=json.dumps(body).encode(),headers={'Content-Type':'application/json'})
        with urlopen(req,timeout=90) as response:result=json.load(response)['result']
        for point in result['points']:
            payload=point['payload'];pid=payload.get('place_id')
            if pid not in byid:continue
            vector=np.asarray(point['vector']['dense'],dtype=np.float32)
            if vector.shape!=(1024,) or not np.all(np.isfinite(vector)) or not .99<float(np.linalg.norm(vector))<1.01:raise ValueError('Invalid normalized vector '+pid)
            if place_document(payload)!=place_document(byid[pid]):literal_mismatches.append(pid)
            if canonical_document(payload)!=canonical_document(byid[pid]):mismatches.append(pid)
            if pid in vectors:raise ValueError('Duplicate vector place_id')
            vectors[pid]=vector/np.linalg.norm(vector);models.add(payload.get('model'))
        offset=result.get('next_page_offset')
        if len(vectors)%1024<128:print(f'Existing vectors: {len(vectors)}/{len(byid)}',flush=True)
        if offset is None:break
    assert set(vectors)==set(byid),(len(vectors),len(byid))
    assert models=={'BAAI/bge-m3:1024:facts-v2'},models
    ids=sorted(vectors);np.savez_compressed(OUT/'vectors.npz',ids=np.asarray(ids),vectors=np.stack([vectors[pid] for pid in ids]))
    audit={'catalog_count':len(catalog),'vectors':len(vectors),'model':next(iter(models)),
        'dimensions':1024,'reembedded_places':0,'payload_document_mismatches':mismatches,
        'literal_document_mismatch_count':len(literal_mismatches),
        'normalization_policy':'Audit ignores city capitalization, array order/case and generic category labels added by catalog API. All existing vectors retained as deployed; material metadata mismatches explicitly disclosed, not silently repaired.',
        'service_only_places':sum(service_only(p) for p in catalog),
        'catalog_sha256':hashlib.sha256(target.read_bytes()).hexdigest(),
        'vectors_sha256':hashlib.sha256((OUT/'vectors.npz').read_bytes()).hexdigest()}
    (OUT/'vector_audit.json').write_text(json.dumps(audit,indent=2),encoding='utf-8')
    print(json.dumps({k:v for k,v in audit.items() if k!='payload_document_mismatches'}|{'material_mismatch_count':len(mismatches)}),flush=True)

if __name__=='__main__':main()
