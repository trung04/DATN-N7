"""Estimated dwell times, separate from factual catalog duration and rating.

No LLM computes minutes. Extra dwell is added only if re-scheduling remains valid.
"""
import math
from app.core.vectors import normalize


def prepare_durations(req,candidates,rec=None):
    if req.visit_duration_mode!='adaptive' or not candidates:return candidates
    raw=[float(c.get('semantic_score',c['score'])) for c in candidates]
    if req.duration_focus and rec is not None:
        query=normalize(rec.content.embedding.embed_text('. '.join(req.duration_focus)))
        if query is not None:
            rows=(rec.store.places_by_ids([c['place']['place_id'] for c in candidates],vectors=True)
                  if getattr(rec,'remote_retrieval',False) else rec.store.places())
            vectors={r['id']:r.get('vector') for r in rows}
            import json
            raw=[]
            for c in candidates:
                vector=vectors.get(c['place']['place_id'])
                value=normalize(json.loads(vector)) if isinstance(vector,str) and vector else None
                if value is None or value.shape!=query.shape:
                    value=normalize(rec.content.embedding.embed_text(rec._text(c['place'])))
                raw.append(float(query@value) if value is not None else 0.)
    if req.duration_focus:
        from app.modules.semantic_search.text_utils import folded
        named={folded(term) for term in req.duration_focus}
        raw=[value+2 if folded(candidate['place']['name']) in named else value for candidate,value in zip(candidates,raw)]
    low,high=min(raw),max(raw)
    for c,score in zip(candidates,raw):
        weight=(score-low)/(high-low) if high-low>1e-8 else .5
        place=c['place'];pid=place['place_id']
        reference=place.get('duration_minutes')
        # Generic one-hour catalog entries are a reference, not a hard booking.
        base=reference if reference and reference!=60 else int(5*round((45+45*weight)/5))
        cap=max(base,120 if place['place_type']=='Restaurant' else 180)
        if reference and reference>180:cap=reference
        c['visit_minutes']=max(req.duration_overrides.get(pid,base),req.min_visit_minutes or 0)
        # These floors are scheduling estimates, not verified opening/dwell facts.
        # Catalog-specific durations and explicit user durations are never shortened.
        floor=base if reference and reference!=60 else (45 if place['place_type']=='Restaurant' else 30)
        c['visit_floor']=req.duration_overrides.get(pid,max(floor,req.min_visit_minutes or 0))
        c['visit_cap']=req.duration_overrides.get(pid,cap)
        c['duration_weight']=.1+weight*weight
        c['duration_source']='explicit' if pid in req.duration_overrides else 'focus_estimate' if req.duration_focus else 'similarity_estimate'
    return candidates


def fit_durations(route,day,req,candidates,matrix,anchor,schedule):
    """Recover feasibility by shortening only adaptive estimates, in 5-minute steps.

    Lowest priority estimates surrender time first; explicit and catalog-specific
    dwell times, meal slots, opening hours and all routing limits remain binding.
    This is pure scheduling: no database writes, embedding or routing API calls.
    """
    from copy import deepcopy
    current=schedule(route,day,req,candidates,matrix,anchor)
    if current or req.visit_duration_mode!='adaptive' or not req.rebalance_visit_durations:return current,candidates
    local=deepcopy(candidates)
    while True:
        choices=[i for i in route if local[i].get('visit_minutes',0)>local[i].get('visit_floor',local[i].get('visit_minutes',0))]
        if not choices:return None,local
        i=min(choices,key=lambda j:(local[j].get('duration_weight',1),-local[j]['visit_minutes'],j))
        local[i]['visit_minutes']=max(local[i]['visit_floor'],local[i]['visit_minutes']-5)
        local[i]['duration_source']='reallocated_estimate'
        current=schedule(route,day,req,local,matrix,anchor)
        if current:return current,local


def distribute_spare_time(route,day,req,candidates,matrix,anchor,schedule):
    """Weighted fair allocation in 5-minute units; check EVERY changed schedule."""
    current,fitted=fit_durations(route,day,req,candidates,matrix,anchor,schedule)
    if not current or req.visit_duration_mode!='adaptive':return current
    from copy import deepcopy
    local=deepcopy(fitted)
    for i,activity in zip(route,current['activities']):local[i]['visit_minutes']=activity['duration_minutes']
    added={i:0 for i in route};blocked=set()
    while True:
        choices=[i for i in route if i not in blocked and local[i].get('visit_minutes',0)+5<=local[i].get('visit_cap',0)]
        if not choices:break
        i=min(choices,key=lambda j:((added[j]+5)/local[j].get('duration_weight',1),j))
        local[i]['visit_minutes']+=5
        trial=schedule(route,day,req,local,matrix,anchor)
        if trial:
            current=trial;added[i]+=5
        else:
            local[i]['visit_minutes']-=5;blocked.add(i)
    return current
