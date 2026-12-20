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
        base=30 if place['place_type']=='Hotel' else reference if reference and reference!=60 else int(5*round((45+45*weight)/5))
        cap=base if place['place_type']=='Hotel' else max(base,120 if place['place_type']=='Restaurant' else 180)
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


def schedule_paced(route,day,req,candidates,matrix,anchor,schedule):
    current=schedule(route,day,req,candidates,matrix,anchor)
    from .travel_pace import stop_range
    if current or not route or not stop_range(req):return current
    from .schemas import minutes,TimeWindow
    from .schedule_validator import opening_for
    from .time_suitability import night_market
    from datetime import timedelta
    window=req.day_windows.get(day,req.daily_window)
    begin,end=minutes(window.start),minutes(window.end)
    def late(i):
        c=candidates[i];p=c['place']
        if c.get('sunset_visit') or night_market(p) or p['place_id'] in req.visit_windows:return True
        intervals,_=opening_for(p,req.start_date+timedelta(days=day-1),req)
        return bool(intervals and intervals[0][0]>begin)
    if not any(late(i) for i in route):return None
    # Move the start inside the allowed window instead of charging unused
    # morning hours against a short afternoon/evening trip's activity budget.
    for start in range(begin+30,end,30):
        shifted=req.model_copy(deep=True)
        shifted.day_windows[day]=TimeWindow(start=f'{start//60:02d}:{start%60:02d}',end=window.end)
        current=schedule(route,day,shifted,candidates,matrix,anchor)
        if current:
            current['window']=window.model_dump()
            current['total_elapsed_minutes']=minutes(current['end_time'][11:16])-begin
            return current
    return None


def fit_durations(route,day,req,candidates,matrix,anchor,schedule):
    """Recover feasibility by shortening only adaptive estimates, in 5-minute steps.

    Lowest priority estimates surrender time first; explicit and catalog-specific
    dwell times, meal slots, opening hours and all routing limits remain binding.
    This is pure scheduling: no database writes, embedding or routing API calls.
    """
    from copy import deepcopy
    current=schedule_paced(route,day,req,candidates,matrix,anchor,schedule)
    if current or req.visit_duration_mode!='adaptive' or not req.rebalance_visit_durations:return current,candidates
    local=deepcopy(candidates)
    while True:
        choices=[i for i in route if local[i].get('visit_minutes',0)>local[i].get('visit_floor',local[i].get('visit_minutes',0))]
        if not choices:return None,local
        i=min(choices,key=lambda j:(local[j].get('duration_weight',1),-local[j]['visit_minutes'],j))
        local[i]['visit_minutes']=max(local[i]['visit_floor'],local[i]['visit_minutes']-5)
        local[i]['duration_source']='reallocated_estimate'
        current=schedule_paced(route,day,req,local,matrix,anchor,schedule)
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
        trial=schedule_paced(route,day,req,local,matrix,anchor,schedule)
        if trial:
            current=trial;added[i]+=5
        else:
            local[i]['visit_minutes']-=5;blocked.add(i)
    return current
