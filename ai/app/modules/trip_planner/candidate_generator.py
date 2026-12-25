import json
import re
from app.modules.semantic_search.schemas import PlaceSearchRequest, SearchFilters
from app.modules.semantic_search.text_utils import folded
from app.modules.recommendation.schemas import RecommendationRequest
from .candidate_ranker import rank_candidate
from .preference_analyzer import PreferenceAnalyzer
from app.modules.recommendation.eligibility import service_only
from app.tools.semantic_search_tool import semantic_search
from app.tools.recommendation_tool import recommend


def transport_provider(place):
    return place['place_type']=='Attraction' and bool(re.search(r'\b(car rental|private car|car travel|car transfer|airport transfer|thue xe|dich vu xe)\b',folded(place['name'])))

class CandidateGenerator:
    def __init__(self,rec):
        self.rec=rec
    def generate(self, req, required=None, excluded=None, query=None):
        remote=getattr(self.rec,'remote_retrieval',False)
        hotel_starts=set(req.day_start_place_ids.values())
        initial_ids=set(req.required_place_ids if required is None else required)|set(req.selected_place_ids)|set(req.optional_place_ids)|hotel_starts
        source=(self.rec.store.places_by_ids(initial_ids) if remote else self.rec.store.places())
        rows = {r["id"]:json.loads(r["data"]) for r in source}
        excluded = set(req.excluded_place_ids) | set(excluded or [])
        if req.free_only:
            excluded.update(pid for pid,p in rows.items() if not (p.get('price') or {}).get('is_free',False))
        import re
        for pid,place in rows.items():
            content=folded(' '.join(str(place.get(k) or '') for k in ('name','description','tags','categories','travel_styles')))
            if any(re.search(r'\b'+re.escape(folded(term))+r'\b',content) for term in req.excluded_preferences):
                excluded.add(pid)
        required = set(req.required_place_ids if required is None else required)
        missing = [pid for pid in required if pid not in rows]
        if req.selected_place_ids:
            selected=set(req.selected_place_ids)
            if not required<=selected:raise ValueError('All required places must be in selected_place_ids when a selection is supplied')
            if selected-set(rows):raise ValueError('Selected place does not exist')
        if missing:
            raise ValueError("Địa điểm bắt buộc không tồn tại: "+", ".join(sorted(missing)))
        blocked = [pid for pid in required if pid in excluded or not rows[pid]["active"] or
                   folded(rows[pid]["city"]) != folded(req.city) or (rows[pid]["place_type"] not in req.include_types and not (pid in hotel_starts and rows[pid]['place_type']=='Hotel')) or
                   rows[pid]["latitude"] is None or rows[pid]["longitude"] is None]
        if blocked:
            raise ValueError("Địa điểm bắt buộc bị loại, sai thành phố/loại hoặc thiếu tọa độ: "+", ".join(sorted(blocked)))
        query = PreferenceAnalyzer.query(req,self.rec.store,query)
        scores = {};semantic_scores={}

#   Sinh tập địa điểm ứng viên (Candidate Generation)  phục vụ thuật tóa lập lịch trình , mỗi lời gọi lấy tối data 80 kết quả từng loại rồi chọn mặc định 40 ứng viên 

        for kind in req.include_types:
            search = semantic_search(self.rec,PlaceSearchRequest(query=query, infer_filters=False,
                filters=SearchFilters(city=req.city,place_type=kind,exclude_place_ids=list(excluded)),limit=80))
            recommended = recommend(self.rec,RecommendationRequest(user_id=req.user_id,city=req.city,
                place_type=kind,preferences=req.preferences,query=query,limit=80,
                exclude_place_ids=list(excluded),mode='personalized_mmr',refresh_variety=False))
            if remote:
                ids={p['place_id'] for p in search['results']}|{p['place_id'] for p in recommended['recommendations']}
                rows.update({r['id']:json.loads(r['data']) for r in self.rec.store.places_by_ids(ids)})
            rec_scores = {p["place_id"]:p["score"] for p in recommended["recommendations"]}
            semantic_scores.update({p['place_id']:p.get('content_score',0) for p in recommended['recommendations']})
            for rank, result in enumerate(search["results"],1):
                pid = result["place_id"]
                p = rows[pid]
                if remote:
                    content=folded(' '.join(str(p.get(k) or '') for k in ('name','description','tags','categories','travel_styles')))
                    if any(re.search(r'\b'+re.escape(folded(term))+r'\b',content) for term in req.excluded_preferences):continue
                    if req.free_only and not (p.get('price') or {}).get('is_free',False):continue
                if p["latitude"] is None or p["longitude"] is None or ((service_only(p) or transport_provider(p)) and pid not in required):
                    continue
                scores[pid] = rank_candidate(rank,rec_scores.get(pid,0),p["rating"])
        for pid in required:
            scores.setdefault(pid,0.5)
        for pid in req.optional_place_ids:
            if pid in scores:scores[pid]=min(1,scores[pid]+.15)
        # Rank interests before route minimization; soft dislikes never filter a venue.
        if req.preference_weights or req.avoided_preferences:
            from app.core.vectors import normalize
            vector_rows=(self.rec.store.places_by_ids(scores,vectors=True) if remote else self.rec.store.places())
            stored_vectors={row['id']:row.get('vector') for row in vector_rows}
            terms=list(req.preference_weights)
            vectors=self.rec.content.embedding.embed_batch(terms) if terms else []
            profiles=[(normalize(v),req.preference_weights[t]) for t,v in zip(terms,vectors)]
            total=sum(req.preference_weights.values()) or 1
            for pid in scores:
                p=rows[pid]
                content=folded(' '.join(str(p.get(k) or '') for k in ('name','description','tags','categories')))
                if profiles:
                    raw=stored_vectors.get(pid)
                    vector=normalize(json.loads(raw)) if isinstance(raw,str) and raw else None
                    if vector is None or (profiles[0][0] is not None and vector.shape!=profiles[0][0].shape):
                        vector=normalize(self.rec.content.embedding.embed_text(self.rec._text(p)))
                    similarity=sum(w*float(q@vector) for q,w in profiles if q is not None and vector is not None)/total
                    semantic_scores[pid]=similarity
                    scores[pid]=.4*scores[pid]+.6*max(0,min(1,(similarity+1)/2))
                if any(re.search(r'\b'+re.escape(folded(t))+r'\b',content) for t in req.avoided_preferences):scores[pid]*=.5
        if req.selected_place_ids:
            scores={pid:scores.get(pid,.5) for pid in req.selected_place_ids if pid not in excluded and rows[pid]['active']
                    and folded(rows[pid]['city'])==folded(req.city) and (rows[pid]['place_type'] in req.include_types or pid in hotel_starts and rows[pid]['place_type']=='Hotel')
                    and rows[pid]['latitude'] is not None and rows[pid]['longitude'] is not None}
            if len(scores)!=len(req.selected_place_ids):raise ValueError('Selected place is inactive, filtered or missing coordinates')
        ordered = sorted(scores,key=lambda pid:(-int(pid in required),-scores[pid],pid))[:max(req.candidate_limit,len(required))]
        if req.fill_day and not req.selected_place_ids:
            from .schemas import minutes
            from .time_suitability import night_market
            if minutes(req.daily_window.end)>19*60:
                evening=sorted((pid for pid in scores if night_market(rows[pid])),key=lambda pid:(-scores[pid],pid))[:req.days]
                daylight=sorted((pid for pid in scores if rows[pid]['place_type']=='Attraction' and not night_market(rows[pid])),key=lambda pid:(-scores[pid],pid))[:min(req.days*5,req.candidate_limit//2)]
                keep=list(dict.fromkeys([*sorted(required),*evening,*daylight,*ordered]))
                ordered=keep[:max(req.candidate_limit,len(required))]
        candidates=[{"place":rows[pid],"score":scores[pid],"semantic_score":semantic_scores.get(pid,.5),"required":pid in required} for pid in ordered]
        from .visit_duration import prepare_durations
        from .time_suitability import mark_sunset_candidates
        return mark_sunset_candidates(req,prepare_durations(req,candidates,self.rec))
