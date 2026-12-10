"""One frozen labelled corpus/matrix per run, shared by all algorithms."""
import copy
import math
import time
import statistics
from datetime import datetime
from app.modules.recommendation.schemas import PlaceData
from app.modules.trip_planner.schemas import TripRequest,minutes
from app.modules.trip_planner.itinerary_optimizer import PlanningEngine
from app.modules.trip_planner.visit_duration import prepare_durations
from app.modules.trip_planner.time_suitability import sunset_minute
from app.modules.trip_planner.schedule_validator import opening_for
from app.core.vectors import normalize
from .cases import PLANNER_CASES

def corpus():
    rows=[]
    groups=[('Bãi biển',['biển','hoàng hôn']),('Chùa',['chùa','văn hóa']),('Công viên',['thiên nhiên','yên tĩnh']),('Bảo tàng',['văn hóa'])]
    for i in range(24):
        name,tags=groups[i%4]
        rows.append(PlaceData(place_id='a'+str(i),name=f'{name} fixture {i}',city='Đà Nẵng',place_type='Attraction',tags=tags,
            description='Trải nghiệm '+', '.join(tags),latitude=16.04+i*.0007,longitude=108.2+i*.0003,duration_minutes=60,opening_hours='08:00-22:00').model_dump(mode='json'))
    for i in range(9):
        rows.append(PlaceData(place_id='r'+str(i),name=f'Nhà hàng fixture {i}',city='Đà Nẵng',place_type='Restaurant',tags=['ẩm thực'],
            description='Trải nghiệm ẩm thực',latitude=16.05+i*.0006,longitude=108.21+i*.0003,duration_minutes=60,opening_hours='10:00-22:00').model_dump(mode='json'))
    for i in range(3):
        rows.append(PlaceData(place_id='n'+str(i),name=f'Chợ đêm fixture {i}',city='Đà Nẵng',place_type='Attraction',tags=['chợ đêm','ẩm thực'],
            latitude=16.06+i*.001,longitude=108.22,duration_minutes=60,opening_hours='18:00-23:00').model_dump(mode='json'))
    rows.append(PlaceData(place_id='closed',name='Điểm đóng cửa fixture',city='Đà Nẵng',place_type='Attraction',tags=['văn hóa'],
        latitude=16.05,longitude=108.2,weekly_opening_hours={},duration_minutes=60).model_dump(mode='json'))
    return rows

def validate(plan,req,places,matrix):
    errors=[];seen=set();lookup={p['place_id']:i for i,p in enumerate(places)}
    for d in plan['days']:
        previous=None;previous_end=None;meals=set()
        window=req.day_windows.get(d['day'],req.daily_window)
        finish_day=datetime.fromisoformat(d['end_time']);finish_minute=finish_day.hour*60+finish_day.minute
        rest=sum(max(0,min(finish_minute,minutes(b.end))-max(minutes(window.start),minutes(b.start))) for b in req.breaks)
        moving=0
        if not req.meal_break_is_rest:
            for a in d['activities']:
                moving+=max(0,min(780,minutes(a['arrival_time'][11:16]))-max(720,minutes(a['departure_time'][11:16])))
        active=finish_minute-minutes(window.start)-rest+moving if req.fill_day else finish_minute-minutes(window.start)
        if active>req.activity_limit(d['day']):errors.append('activity_budget')
        for a in d['activities']:
            pid=a['place_id'];start=datetime.fromisoformat(a['start_time']);end=datetime.fromisoformat(a['end_time'])
            begin,finish=start.hour*60+start.minute,end.hour*60+end.minute
            if pid in seen:errors.append('duplicate')
            seen.add(pid)
            if pid in req.excluded_place_ids:errors.append('excluded')
            if begin<minutes(window.start) or finish>minutes(window.end) or finish-begin!=a['duration_minutes']:errors.append('day_window/duration')
            p=places[lookup[pid]];intervals,_=opening_for(p,start.date(),req)
            if intervals is not None and not any(begin>=l and finish<=r for l,r in intervals):errors.append('opening_hours')
            if previous is not None:
                leg=matrix['minutes'][lookup[previous]][lookup[pid]]
                if leg is None or (start-previous_end).total_seconds()/60<leg:errors.append('travel/overlap')
                if req.max_leg_minutes and leg>req.max_leg_minutes:errors.append('leg_limit')
            slot=a.get('meal_slot')
            if slot in ('lunch','dinner'):
                w=req.meal_windows[slot]
                if slot in meals or begin<minutes(w.start) or finish>minutes(w.end):errors.append('meal_window')
                meals.add(slot)
            if a.get('time_intent')=='night_market' and begin<1080:errors.append('night_market')
            if a.get('time_intent')=='sunset':
                setting=sunset_minute(start.date(),p['latitude'],p['longitude'])
                if begin>setting-10 or finish<setting+10:errors.append('sunset')
            for b in req.breaks:
                if begin<minutes(b.end) and finish>minutes(b.start) and not(slot=='lunch' and not req.meal_break_is_rest):errors.append('break')
            previous,previous_end=pid,end
    if set(req.required_place_ids)-seen:errors.append('required_missing')
    return sorted(set(errors))

def run(encoder):
    places=corpus();start=time.perf_counter()
    vectors=[normalize(v) for v in encoder.embed_batch([p['name']+'. '+(p['description'] or '')+' '+', '.join(p['tags']) for p in places])]
    queries=[normalize(v) for v in encoder.embed_batch([', '.join(c['preferences']) for c in PLANNER_CASES])]
    preparation=(time.perf_counter()-start)*1000
    n=len(places)
    matrix={'source':'frozen_synthetic_matrix','estimated':True,'warnings':['Ma trận benchmark cố định, không phải ORS thật.'],
        'minutes':[[0 if i==j else 4+((i*7+j*3)%12) for j in range(n)] for i in range(n)]}
    matrix['kilometers']=[[v*.4 for v in row] for row in matrix['minutes']]
    rows=[]
    for c,q in zip(PLANNER_CASES,queries):
        for method in ('nearest_neighbor','greedy_insertion','greedy_2opt'):
            req=TripRequest(user_id='benchmark',city='Đà Nẵng',start_date='2026-12-01',days=c['days'],preferences=c['preferences'],
                daily_window={'start':c['start'],'end':c['end']},optimizer=method,activity_budget_mode='auto',fill_day=True,
                visit_duration_mode='adaptive',required_place_ids=c.get('required',[]),max_leg_minutes=c.get('max_leg_minutes'))
            scores=[float(q@v) for v in vectors]
            cs=[{'place':p,'score':(s+1)/2,'semantic_score':(s+1)/2,'required':p['place_id'] in req.required_place_ids} for p,s in zip(places,scores)]
            prepare_durations(req,cs)
            engine=PlanningEngine(None);engine.candidates=lambda *_:copy.deepcopy(cs)
            engine.prepare=lambda *_:(copy.deepcopy(matrix),None)
            begin=time.perf_counter();plan=engine.build(req);runtime=(time.perf_counter()-begin)*1000
            errors=validate(plan,req,places,matrix)
            selected=[a for d in plan['days'] for a in d['activities']]
            ids={a['place_id'] for a in selected};tags={t for p in places if p['place_id'] in ids for t in p['tags']}
            relevant=[scores[i] for i,p in enumerate(places) if p['place_id'] in ids]
            expected=c.get('expected_feasible',True)
            rows.append({'id':c['id'],'name':c['name'],'algorithm':method,'expected_feasible':expected,
                'feasible':bool(selected) and not errors,'violations':errors,
                'task_success':(not errors and bool(selected)) if expected else bool(set(req.required_place_ids)-ids),
                'average_relevance_score':statistics.mean(relevant) if relevant else None,
                'preference_coverage':len(set(c['preferences'])&tags)/len(c['preferences']),
                'total_travel_minutes':sum(d['total_travel_seconds'] for d in plan['days'])/60,
                'number_of_visited_places':len(ids),'runtime_ms':runtime,'plan':plan,'request':req.model_dump(mode='json')})
    summaries=[]
    for method in ('nearest_neighbor','greedy_insertion','greedy_2opt'):
        subset=[r for r in rows if r['algorithm']==method];positive=[r for r in subset if r['expected_feasible']]
        summaries.append({'algorithm':method,'feasibility_rate':sum(r['feasible'] for r in positive)/len(positive),
            'task_success_rate':sum(r['task_success'] for r in subset)/len(subset),
            **{k:statistics.mean(r[k] for r in positive if r[k] is not None) for k in ['average_relevance_score','preference_coverage','total_travel_minutes','number_of_visited_places','runtime_ms']}})
    return {'summary':summaries,'rows':rows,'preparation_ms':preparation,'model':encoder.model_name,
        'scope':'Corpus fixture gán nhãn thủ công + BGE thật + ma trận giả lập cố định; không phải benchmark ORS/live catalog.',
        'relevance_definition':'Cosine BGE thô [-1,1], không phải xác suất. Coverage dùng gold tags độc lập, không dùng cosine để gán nhãn.',
        'feasibility_definition':'Kiểm tra lại độc lập giờ mở cửa, giờ ngày, thời lượng, di chuyển, nghỉ, bữa ăn, chợ đêm/hoàng hôn, điểm bắt buộc, trùng và ngân sách. P06 không khả thi có chủ ý, tách khỏi mẫu số feasibility; xem task_success.',
        'cases':PLANNER_CASES,'gold_corpus':places,'matrix':matrix}
