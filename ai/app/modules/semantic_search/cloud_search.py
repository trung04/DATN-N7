"""Bounded dense retrieval in Qdrant, followed by authoritative metadata checks."""
import json
import uuid
from app.core.geo import distance_km
from app.core.vectors import normalize
from .text_utils import folded, feature_key, place_features


def eligible(place, filters):
    if not place.get('active') or place['place_id'] in filters.exclude_place_ids:return False,None
    if filters.city and folded(place['city'])!=folded(filters.city):return False,None
    if filters.place_type and place['place_type']!=filters.place_type:return False,None
    if filters.category and folded(filters.category) not in {folded(c) for c in place.get('categories',[])}:return False,None
    if filters.budget and folded(place.get('budget') or '')!=folded(filters.budget):return False,None
    if filters.family_friendly is not None and place.get('family_friendly') is not filters.family_friendly:return False,None
    if filters.min_rating is not None and (place.get('rating') is None or place['rating']<filters.min_rating):return False,None
    features=place_features(place)
    if not {feature_key(x) for x in filters.amenities}<=features:return False,None
    if filters.excluded_amenities and (not place.get('amenities') or {feature_key(x) for x in filters.excluded_amenities}&features):return False,None
    distance=None
    if filters.latitude is not None and place.get('latitude') is not None:
        distance=distance_km(filters.latitude,filters.longitude,place['latitude'],place['longitude'])
    if filters.radius_km is not None and (distance is None or distance>filters.radius_km):return False,None
    return True,distance


def search_cloud(service,body):
    from .text_search import bm25,interpret
    cities=service.store.catalog_cities()
    filters,inferred,warnings,unsupported=interpret(body,[{'city':c} for c in cities])
    if filters.city:
        canonical=next((c for c in cities if folded(c)==folded(filters.city)),filters.city)
        filters=filters.model_copy(update={'city':canonical})
    pool=min(2000,max(100,5*(body.offset+body.limit)))
    dense=body.method in ('bge','hybrid');lexical=body.method in ('bm25','hybrid')
    lexical_scores={};lexical_rank={}
    if lexical:
        documents=[p for p in service.store.search_documents() if eligible(p,filters)[0]]
        if body.method=='bm25':
            from app.modules.recommendation.place_document import place_document
            text=[place_document(p) for p in documents]
        else:
            text=[' '.join([p['name']]*3+p.get('categories',[])+p.get('tags',[])+p.get('amenities',[])+[(p.get('description') or '')[:4000],p['city']]) for p in documents]
        values=bm25(body.query,text)
        ordered=sorted((i for i,v in enumerate(values) if v>0),key=lambda i:(-values[i],documents[i]['place_id']))
        lexical_rank={documents[i]['place_id']:r for r,i in enumerate(ordered,1)}
        lexical_scores={documents[i]['place_id']:values[i] for i in ordered}
        lexical_ids=[documents[i]['place_id'] for i in ordered[:pool]]
    else:lexical_ids=[]
    query=normalize(service.embedding.embed_text(body.query)) if dense else None 
    hits=service.content.candidate_hits(query,filters,service.model,pool) if query is not None else []
    ids=list(dict.fromkeys([p.payload['place_id'] for p in hits if p.payload and p.payload.get('place_id')]+lexical_ids))
    rows={r['id']:r for r in service.store.places_by_ids(ids)}
    similarities={};semantic_rank={}
    for hit in hits:
        payload=hit.payload or {};pid=payload.get('place_id');row=rows.get(pid)
        if not row or not row['indexed'] or row['model']!=service.model or payload.get('content_hash')!=row['content_hash']:continue
        if not eligible(json.loads(row['data']),filters)[0]:continue
        similarities[pid]=float(hit.score);semantic_rank[pid]=len(semantic_rank)+1
    results=[];ratings={}
    for pid,row in rows.items():
        place=json.loads(row['data']);valid,distance=eligible(place,filters)
        if not valid:continue
        similarity=similarities.get(pid)
        if body.min_similarity is not None and (similarity is None or similarity<body.min_similarity):continue
        if body.method=='bge' and pid not in semantic_rank:continue
        if body.method=='bm25' and pid not in lexical_rank:continue
        if pid not in semantic_rank and pid not in lexical_rank:continue
        keyword=lexical_scores.get(pid,0.);exact=folded(body.query)==folded(place['name'])
        score=(keyword if body.method=='bm25' else similarity if body.method=='bge' else
               sum(1/(60+ranks[pid]) for ranks in (semantic_rank,lexical_rank) if pid in ranks))
        reasons=[]
        if exact:reasons.append('Tên địa điểm khớp chính xác')
        if keyword>0:reasons.append('Khớp từ khóa trong tên hoặc nội dung')
        if similarity is not None:reasons.append('Xếp hạng ngữ nghĩa BGE-M3 trên Qdrant')
        results.append({'place_id':pid,'name':place['name'],'place_type':place['place_type'],'city':place['city'],
            'score':score,'semantic_score':similarity,'keyword_score':keyword,'exact_name_match':exact,
            'distance_km':distance,'image_url':place.get('image_url'),'reasons':reasons})
        ratings[pid]=place.get('rating')
    results.sort(key=lambda p:(-int(p['exact_name_match']) if body.method=='hybrid' else 0,-p['score'],p['place_id']))
    if body.sort_by=='name':results.sort(key=lambda p:(folded(p['name']),p['place_id']),reverse=body.sort_order=='desc')
    elif body.sort_by=='rating':
        direction=-1 if body.sort_order=='desc' else 1
        results.sort(key=lambda p:(ratings[p['place_id']] is None,direction*(ratings[p['place_id']] or 0),p['place_id']))
    if not results:warnings.append('Không có kết quả phù hợp; không tự nới điều kiện bắt buộc.')
    return {'request_id':str(uuid.uuid4()),'query':body.query,'parser':'vietnamese_rules_v1',
        'inferred_filters':inferred,'applied_filters':filters.model_dump(mode='json',exclude_none=True),
        'unsupported_requirements':unsupported,'warnings':warnings,
        'retrieval':{'bge':'qdrant_topn_bge','hybrid':'qdrant_bge_bm25_rrf','bm25':'bm25'}[body.method],
        'model':'BM25(k1=1.2,b=0.75)' if body.method=='bm25' else service.model,
        'total':len(results),'offset':body.offset,'limit':body.limit,'results':results[body.offset:body.offset+body.limit]}
