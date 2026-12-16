"""Controlled algorithm evaluation of the frozen 60-case design.

No LLM, embedding/routing API, database writes or production-data changes.
Authored candidate scores and matrices isolate the scheduling algorithms.
"""
import argparse
import copy
import csv
import hashlib
import html
import itertools
import json
import math
import statistics
import sys
import time
import traceback
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'ai'))
from app.modules.trip_planner.itinerary_optimizer import PlanningEngine
from app.modules.trip_planner.schemas import TripRequest,DayEdit
from app.modules.trip_planner.visit_duration import prepare_durations
from app.modules.trip_planner.itinerary_formatter import format_plan
from app.core.exceptions import Conflict,EditInfeasible
from pydantic import ValidationError

DATA=ROOT/'ai/evaluation/datasets/trip-planner-v3-design'
METHODS=('nearest_neighbor','greedy_insertion','greedy_2opt')
NAMES={'nearest_neighbor':'Nearest Neighbor','greedy_insertion':'Greedy Insertion','greedy_2opt':'Greedy + Constrained 2-opt'}
def read(name):return json.loads((DATA/name).read_text(encoding='utf-8'))
def rows(name):return [json.loads(s) for s in (DATA/name).read_text(encoding='utf-8').splitlines() if s.strip()]
def dump(path,value):path.write_text(json.dumps(value,ensure_ascii=False,indent=2,default=str)+'\n',encoding='utf-8')
def clock(value):
    value=value[11:16] if 'T' in value else value
    h,m=map(int,value.split(':'));return h*60+m
def mean(values):
    values=[v for v in values if v is not None]
    return statistics.mean(values) if values else None
def advance(start,duration,breaks):
    for left,right in sorted(breaks):
        if start<right and start+duration>left:start=right
    return start
def is_night(p):return 'chợ đêm' in p['name'].lower() or 'night market' in p['name'].lower()


class ControlledInputs:
    def __init__(self,case,bank,matrices,score_fixture):
        self.case=case;self.bank=bank;self.matrices=matrices;self.score_fixture=score_fixture
    def candidates(self,req,required=None,excluded=None,query=None):
        ids=self.case['candidate_place_ids'];required=set(req.required_place_ids if required is None else required)
        excluded=set(excluded or [])|set(req.excluded_place_ids)
        if query:raise ValueError('Live replacement retrieval is outside this controlled benchmark')
        selected=set(req.selected_place_ids) if req.selected_place_ids else set(ids)
        if not required<=selected:raise ValueError('Required IDs missing from selected candidates')
        unknown=selected-set(self.bank)
        if unknown:raise ValueError('Unknown selected IDs')
        invalid=[pid for pid in selected if pid not in excluded and (self.bank[pid]['place_type'] not in req.include_types or not self.bank[pid]['active'] or self.bank[pid]['city']!=req.city or self.bank[pid]['latitude'] is None or self.bank[pid]['longitude'] is None)]
        if invalid:raise ValueError('Selected venue is filtered or lacks coordinates')
        if required&excluded:raise ValueError('Required venue excluded')
        cs=[]
        for pid in ids:
            if pid not in selected or pid in excluded:continue
            score=self.score_fixture[pid]
            cs.append({'place':copy.deepcopy(self.bank[pid]),'score':score['score'],
                'semantic_score':score['focus_score'] if req.duration_focus else score['score'],'required':pid in required})
        return prepare_durations(req,cs)
    def matrix(self,req,cs):
        full=self.matrices[self.case['route_fixture']]
        nodes=[c['place']['place_id'] for c in cs];anchor=None;end_anchor=None
        if req.start_location:anchor=len(nodes);nodes.append('fixture-origin')
        if req.end_location:end_anchor=len(nodes);nodes.append('fixture-destination')
        index={pid:i for i,pid in enumerate(full['node_ids'])}
        factor=self.case['transport_fixture_policy'][req.transport]
        return {'source':full['source'],'estimated':False,'transport':req.transport,
            'warnings':['CONTROLLED SYNTHETIC MATRIX: not real Mapbox/ORS travel measurements.'],
            'end_anchor':end_anchor,'node_ids':nodes,
            'minutes':[[None if full['minutes'][index[a]][index[b]] is None else full['minutes'][index[a]][index[b]]*factor for b in nodes] for a in nodes],
            'kilometers':[[full['kilometers'][index[a]][index[b]] for b in nodes] for a in nodes]},anchor
    def engine(self):
        # Routing is supplied by this harness; do not construct a live DB adapter.
        engine=PlanningEngine(None,routing=object())
        engine.candidates=self.candidates;engine.prepare=self.matrix
        return engine


def intervals(req,p,day):
    key=('mon','tue','wed','thu','fri','sat','sun')[day.weekday()]
    raw=req.opening_overrides.get(p['place_id'])
    if raw is not None:return [(clock(w.start),clock(w.end)) for w in raw.get(key,[])]
    if p.get('weekly_opening_hours') is not None:return [(clock(w['start']),clock(w['end'])) for w in p['weekly_opening_hours'].get(key,[])]
    # No catalog-hour guessing in the independent evaluator.
    return None


def meal_windows(req,p,duration):
    if p['place_type']!='Restaurant':return [(0,1440,None)]
    if p['place_id'] in req.visit_windows:
        w=req.visit_windows[p['place_id']];return [(clock(w.start),clock(w.end),'explicit:'+p['place_id'])]
    result=[]
    for name,w in req.meal_windows.items():
        if name in req.meal_start_times:
            start=clock(req.meal_start_times[name]);result.append((start,start+duration,name))
        else:result.append((clock(w.start),clock(w.end),name))
    return sorted(result)


def earliest_route(ids,k,req,inp):
    """Independent earliest-time witness; no production schedule/optimizer calls."""
    cs=[{'place':inp.bank[pid]} for pid in ids];mat,anchor=inp.matrix(req,cs)
    w=req.day_windows.get(k,req.daily_window);begin,end=clock(w.start),clock(w.end)
    rests=[(clock(x.start),clock(x.end)) for x in req.breaks]
    current=begin;previous=anchor;used=set();distance=0;visits=[]
    for i,pid in enumerate(ids):
        p=inp.bank[pid];duration=req.duration_overrides.get(pid,p.get('duration_minutes') or (45 if p['place_type']=='Restaurant' else 60))
        duration=max(duration,req.min_visit_minutes or 0)
        t=0 if previous is None else mat['minutes'][previous][i]
        d=0 if previous is None else mat['kilometers'][previous][i]
        if t is None or d is None:return None
        if req.max_origin_minutes is not None and (anchor is None or mat['minutes'][anchor][i] is None or mat['minutes'][anchor][i]>req.max_origin_minutes):return None
        if req.max_leg_minutes is not None and math.ceil(t)>req.max_leg_minutes:return None
        if req.max_leg_distance_km is not None and d>req.max_leg_distance_km:return None
        depart=advance(current,math.ceil(t),rests);arrival=depart+math.ceil(t)
        opening=intervals(req,p,req.start_date+timedelta(days=k-1))
        if opening is None:return None
        options=[]
        for left,right in opening:
            if is_night(p):left=max(left,1080)
            if pid in req.visit_windows:
                vw=req.visit_windows[pid];left=max(left,clock(vw.start));right=min(right,clock(vw.end))
            for ml,mr,meal in meal_windows(req,p,duration):
                if meal is not None and meal in used:continue
                if req.meal_start_times and p['place_type']=='Restaurant' and not set(req.meal_start_times)<=used and meal not in req.meal_start_times:continue
                start=advance(max(arrival,left,begin,ml),duration,rests)
                if start+duration<=min(right,end,mr):options.append((start,meal))
        if not options:return None
        start,meal=min(options,key=lambda x:x[0]);current=start+duration
        if meal is not None:used.add(meal)
        distance+=d;visits.append({'place_id':pid,'start_minute':start,'end_minute':current})
        previous=i
    finish=mat['end_anchor'] if mat['end_anchor'] is not None else anchor if req.return_to_start else None
    if ids and finish is not None:
        t,d=mat['minutes'][previous][finish],mat['kilometers'][previous][finish]
        if t is None or d is None:return None
        if req.max_leg_minutes is not None and math.ceil(t)>req.max_leg_minutes:return None
        if req.max_leg_distance_km is not None and d>req.max_leg_distance_km:return None
        current=advance(current,math.ceil(t),rests)+math.ceil(t);distance+=d
    rest=sum(max(0,min(current,r)-max(begin,l)) for l,r in rests)
    active=current-begin-rest if req.fill_day else current-begin
    if current>end or active>req.activity_limit(k):return None
    if req.max_daily_distance_km is not None and distance>req.max_daily_distance_km:return None
    if not set(req.meal_start_times)<=used:return None
    return visits


def witness(req,inp):
    """Bounded exhaustive required-only routing over <=6 required IDs.

    Empty days are allowed as disclosed partial outputs, per PLAN011 specification.
    A witness proves hard-feasibility, not completeness or optimality.
    """
    candidates=inp.candidates(req)
    required=list(req.required_place_ids)
    if not required:
        for c in candidates:
            visits=earliest_route([c['place']['place_id']],1,req,inp)
            if visits:return {'status':'PROVEN_FEASIBLE','days':{'1':visits},'scope':'nonempty hard-feasible schedule, optional stop target not guaranteed'}
        return {'status':'NO_WITNESS','reason':'No single eligible venue can be scheduled on day 1'}
    if len(required)>6:return {'status':'UNVERIFIED','reason':'Witness search bound exceeded'}
    if len(required)>sum(req.stop_limit(k) for k in range(1,req.days+1)):
        return {'status':'PROVEN_INFEASIBLE','reason':'Mandatory count exceeds total stop capacity'}
    cache={}
    def search(k,left):
        if not left:return {}
        if k>req.days:return None
        signature=(k,left)
        if signature in cache:return cache[signature]
        for count in range(min(len(left),req.stop_limit(k)),0,-1):
            for order in itertools.permutations(left,count):
                visit=earliest_route(order,k,req,inp)
                if visit is None:continue
                chosen=set(order);tail=search(k+1,tuple(i for i in left if i not in chosen))
                if tail is not None:
                    value={str(k):visit,**tail};cache[signature]=value;return value
        tail=search(k+1,left);cache[signature]=tail;return tail
    found=search(1,tuple(required))
    return {'status':'PROVEN_FEASIBLE','days':found} if found is not None else {'status':'PROVEN_INFEASIBLE','reason':'Exhaustive required-only route/day search found no valid sequence under authored fixed-duration conditions'}


def check_plan(plan,req,inp):
    """Independent matrix/clock validator, not the production validator."""
    checks=[]
    def ck(name,value):checks.append({'constraint':name,'passed':bool(value)})
    ck('day_count',len(plan['days'])==req.days)
    seen=set();km_sum=0.;minute_sum=0.;all_activities=[]
    for k,day in enumerate(plan['days'],1):
        w=req.day_windows.get(k,req.daily_window);begin,end=clock(w.start),clock(w.end)
        expected_date=req.start_date+timedelta(days=k-1)
        ck(f'day{k}:date',day['date']==expected_date.isoformat())
        ck(f'day{k}:window',day['window']==w.model_dump())
        ck(f'day{k}:stop_limit',len(day['activities'])<=req.stop_limit(k))
        ids=[a['place_id'] for a in day['activities']]
        cs=[{'place':inp.bank[pid]} for pid in ids if pid in inp.bank]
        if len(cs)!=len(ids):ck(f'day{k}:known_ids',False);continue
        mat,anchor=inp.matrix(req,cs)
        previous=anchor;current=begin;daykm=0.;dayminutes=0.;used_meals=set()
        rests=[(clock(b.start),clock(b.end)) for b in req.breaks]
        for i,a in enumerate(day['activities']):
            pid=a['place_id'];p=inp.bank[pid];prefix=f'day{k}:{pid}'
            start,finish=clock(a['start_time']),clock(a['end_time']);duration=a['duration_minutes']
            depart,arrival=clock(a['departure_time']),clock(a['arrival_time'])
            ck(prefix+':unique',pid not in seen);seen.add(pid)
            ck(prefix+':scope',pid not in req.excluded_place_ids and p['active'] and p['city']==req.city and p['place_type'] in req.include_types)
            ck(prefix+':candidate',pid in inp.case['candidate_place_ids'])
            ck(prefix+':date',datetime.fromisoformat(a['start_time']).date()==expected_date and datetime.fromisoformat(a['end_time']).date()==expected_date)
            ck(prefix+':window',begin<=start<finish<=end)
            ck(prefix+':duration',abs(finish-start-duration)<1e-8 and duration>=max(10,req.min_visit_minutes or 0))
            if pid in req.duration_overrides:ck(prefix+':explicit_duration',duration==req.duration_overrides[pid])
            if req.visit_windows.get(pid):
                vw=req.visit_windows[pid];ck(prefix+':visit_window',start>=clock(vw.start) and finish<=clock(vw.end))
            opening=intervals(req,p,expected_date)
            ck(prefix+':opening_known',opening is not None)
            if opening is not None:ck(prefix+':opening',any(start>=l and finish<=r for l,r in opening))
            if is_night(p):ck(prefix+':night',start>=1080)
            meal=a.get('meal_slot')
            if p['place_type']=='Restaurant':
                windows=meal_windows(req,p,duration)
                ck(prefix+':meal',any(name==meal and l<=start and finish<=r for l,r,name in windows))
                ck(prefix+':meal_unique',meal not in used_meals);used_meals.add(meal)
            ck(prefix+':rest_visit',all(not(start<r and finish>l) for l,r in rests))
            t=0 if previous is None else mat['minutes'][previous][i]
            d=0 if previous is None else mat['kilometers'][previous][i]
            ck(prefix+':reachable',t is not None and d is not None)
            if t is not None and d is not None:
                ck(prefix+':travel_clock',arrival==depart+math.ceil(t) and depart>=current and start>=arrival)
                ck(prefix+':travel_value',a['travel_time_from_previous']==math.ceil(t) and abs(a.get('travel_from_previous_seconds',t*60)-t*60)<1e-6 and abs(a['distance_from_previous_km']-d)<.0011)
                ck(prefix+':rest_travel',all(not(depart<r and arrival>l) for l,r in rests))
                if req.max_leg_minutes is not None:ck(prefix+':leg_time',math.ceil(t)<=req.max_leg_minutes)
                if req.max_leg_distance_km is not None:ck(prefix+':leg_km',d<=req.max_leg_distance_km)
                daykm+=d;dayminutes+=t
            if req.max_origin_minutes is not None:
                origin=None if anchor is None else mat['minutes'][anchor][i]
                ck(prefix+':origin_cap',origin is not None and origin<=req.max_origin_minutes)
            current=finish;previous=i;all_activities.append(a)
        finish_anchor=mat['end_anchor'] if mat['end_anchor'] is not None else anchor if req.return_to_start else None
        leg=day.get('return_leg')
        if ids and finish_anchor is not None:
            ck(f'day{k}:return_exists',leg is not None)
            t,d=mat['minutes'][previous][finish_anchor],mat['kilometers'][previous][finish_anchor]
            ck(f'day{k}:return_reachable',t is not None and d is not None)
            if t is not None and d is not None and leg:
                departure,arrival=clock(leg['departure_time']),clock(leg['arrival_time'])
                ck(f'day{k}:return_time',departure>=current and arrival==departure+math.ceil(t) and arrival<=end)
                ck(f'day{k}:return_rest',all(not(departure<r and arrival>l) for l,r in rests))
                if req.max_leg_minutes is not None:ck(f'day{k}:return_cap',math.ceil(t)<=req.max_leg_minutes)
                if req.max_leg_distance_km is not None:ck(f'day{k}:return_km_cap',d<=req.max_leg_distance_km)
                daykm+=d;dayminutes+=t;current=arrival
        else:ck(f'day{k}:no_unrequested_return',leg is None)
        ck(f'day{k}:end_clock',clock(day['end_time'])==current and current<=end)
        rest=sum(max(0,min(current,r)-max(begin,l)) for l,r in rests)
        active=current-begin-rest if req.fill_day else current-begin
        ck(f'day{k}:activity',active<=req.activity_limit(k))
        if req.max_daily_distance_km is not None:ck(f'day{k}:distance_cap',daykm<=req.max_daily_distance_km+1e-8)
        ck(f'day{k}:distance_total',abs(daykm-day['total_distance_km'])<.0011)
        ck(f'day{k}:time_total',abs(dayminutes*60-day.get('total_travel_seconds',dayminutes*60))<1e-6)
        km_sum+=daykm;minute_sum+=dayminutes
    for pid in req.required_place_ids:ck('required:'+pid,pid in seen)
    ck('nonempty_schedule',bool(all_activities))
    for meal,time_value in req.meal_start_times.items():
        # Declared fixed meals are requirements, not merely optional slot overrides.
        ck('requested_meal:'+meal,any(a.get('meal_slot')==meal and clock(a['start_time'])==clock(time_value) for a in all_activities))
    return checks,{'total_distance_km':km_sum,'total_travel_minutes':minute_sum,'number_of_places':len(seen),'selected_ids':sorted(seen)}


def soft_checks(case,plan):
    values=[]
    if case['request']['days']>len(case['candidate_place_ids']):
        values.append({'constraint':'disclose_insufficient_places','passed':plan['status']=='partial' and bool(plan.get('warnings'))})
    # Most soft_assertions are measurement instructions, not binary acceptance criteria.
    # No invented numeric thresholds are assigned to those statements.
    return values


def make_seed(case,inp,fixtures):
    fixture=fixtures['plan_ready_v7']
    raw={**copy.deepcopy(case['request']),**copy.deepcopy(fixture['request']),'optimizer':'greedy_insertion','stops_per_day':3,'activity_budget_mode':'auto'}
    raw['selected_place_ids']=copy.deepcopy(case['candidate_place_ids'])
    req=TripRequest.model_validate(raw)
    cs=inp.candidates(req);matrix,anchor=inp.matrix(req,cs);lookup={c['place']['place_id']:i for i,c in enumerate(cs)}
    engine=inp.engine();days=[]
    for d in fixture['result']['days']:
        route=[lookup[a['place_id']] for a in d['activities']]
        schedule=engine.schedule(route,d['day'],req,cs,matrix,anchor)
        if schedule is None:raise ValueError('Authored common seed cannot be scheduled')
        days.append(schedule)
    result=format_plan(req,days,matrix)
    checks,_=check_plan(result,req,inp)
    if any(not c['passed'] for c in checks):raise ValueError('Common seed failed independent checks')
    return {'request':req.model_dump_json(),'result':json.dumps(result,ensure_ascii=False),'version':7},req,result


def evaluate(case,method,inp,fixtures,judgments,repeats):
    row={'case_id':case['case_id'],'title':case['title'],'group':case['group'],'split':case['split'],
        'algorithm':method,'expected_outcome':case['expected_outcome'],'status':None,'issues':[],
        'oracle':None,'metrics':None,'runtime_samples_ms':[],'plan':None,'exception':None,'checks':[],
        'soft_checks':[],'unscored_soft_assertions':case['soft_assertions'],'execution_track':'edit' if case['day_edit'] else 'create'}
    timings=[];results=[];exceptions=[]
    req=None;seed=None
    try:
        req=TripRequest.model_validate({**case['request'],'optimizer':method})
        inp.candidates(req)
        if case['day_edit']:
            seed,seed_req,seed_plan=make_seed(case,inp,fixtures)
            edit=case['day_edit']
            if len(seed_plan['days'][edit['day']-1]['activities'])+len(edit.get('add_place_ids',[]))-len(edit.get('remove_place_ids',[]))>seed_req.stop_limit(edit['day']):
                row['oracle']={'status':'DESIGN_CONFLICT','reason':'Edit would exceed the authored seed stop limit without permission to relax it'}
            else:row['oracle']={'status':'PROVEN_FEASIBLE' if case['expected_outcome']=='feasible' else 'NEGATIVE_EDIT_CASE','reason':'Common pre-edit fixture independently validated'}
        else:
            row['oracle']=witness(req,inp)
    except (ValueError,KeyError) as exc:
        row['oracle']={'status':'INVALID_INPUT','reason':str(exc)}
    expected=case['expected_outcome']
    if expected=='empty_or_infeasible' and case['candidate_place_ids']:
        row['oracle']={'status':'DESIGN_CONFLICT','reason':'Expected empty-candidate behavior but the authored candidate_place_ids list is nonempty'}
    design_conflict=expected=='feasible' and (row['oracle']['status'] in ('INVALID_INPUT','DESIGN_CONFLICT','PROVEN_INFEASIBLE','NO_WITNESS','UNVERIFIED'))
    design_conflict=design_conflict or row['oracle']['status']=='DESIGN_CONFLICT'
    for repeat in range(repeats):
        start=time.perf_counter()
        try:
            current_req=TripRequest.model_validate({**case['request'],'optimizer':method})
            engine=inp.engine()
            if case['day_edit']:
                if seed is None:raise ValueError('Seed is unavailable')
                old=copy.deepcopy(seed);seed_before=copy.deepcopy(old)
                parsed_edit={k:v for k,v in case['day_edit'].items() if k not in ('day','active_version','fault')}
                parsed_edit.update(user_id=current_req.user_id,expected_version=parsed_edit.get('expected_version',7))
                if case['day_edit'].get('fault'):
                    def unavailable(*a,**kw):raise TimeoutError('Injected synthetic routing timeout')
                    engine.prepare=unavailable
                # Engine.edit reads the optimizer from its stored request.
                old_req=json.loads(old['request']);old_req['optimizer']=method;old['request']=json.dumps(old_req,ensure_ascii=False)
                seed_before=copy.deepcopy(old)
                updated_req,result=engine.edit(old,case['day_edit']['day'],DayEdit.model_validate(parsed_edit))
                assert old==seed_before,'Input seed mutated'
                results.append((updated_req,result,seed_before))
            else:results.append((current_req,engine.build(current_req),None))
            exceptions.append(None)
        except Exception as exc:
            results.append(None);exceptions.append({'type':type(exc).__name__,'message':str(exc),
                'preserved_seed':seed is None or old==seed_before if case['day_edit'] else None})
        timings.append((time.perf_counter()-start)*1000)
    row['runtime_samples_ms']=timings
    row['runtime_ms']=statistics.median(timings)
    row['request']=req.model_dump(mode='json') if req else case['request']
    row['actual_execution_status']='RETURNED' if results[0] else 'RAISED'
    row['exception']=exceptions[0]
    if len({json.dumps(r[1],sort_keys=True,default=str) if r else json.dumps(e,sort_keys=True) for r,e in zip(results,exceptions)})>1:
        row['issues'].append('Non-deterministic results across repeats')
    if results[0]:
        actual_req,plan,old=results[0];row['request']=actual_req.model_dump(mode='json');row['plan']=plan
        checks,metrics=check_plan(plan,actual_req,inp)
        if old:
            oldplan=json.loads(old['result']);target=case['day_edit']['day']
            for before,after in zip(oldplan['days'],plan['days']):
                if before['day']!=target:checks.append({'constraint':'preserve_day:'+str(before['day']),'passed':before==after})
            ids={a['place_id'] for a in plan['days'][target-1]['activities']}
            for pid in case['day_edit'].get('remove_place_ids',[]):checks.append({'constraint':'removed:'+pid,'passed':pid not in ids})
            for pid in case['day_edit'].get('add_place_ids',[]):checks.append({'constraint':'added:'+pid,'passed':pid in ids})
        selected=metrics['selected_ids'];labels=judgments[case['case_id']]
        metrics['average_relevance_score']=mean([labels[pid]['grade']/3 for pid in selected])
        concepts=set(case['independent_relevance']['target_concepts']);covered={c for pid in selected for c in labels[pid]['covered_concepts']}
        metrics['preference_coverage']=len(concepts&covered)/len(concepts) if concepts else None
        metrics['hard_constraint_satisfaction']=sum(c['passed'] for c in checks)/len(checks)
        metrics['hard_feasible']=bool(selected) and all(c['passed'] for c in checks)
        metrics['plan_complete']=plan['status']=='planned'
        row['checks']=checks;row['metrics']=metrics;row['soft_checks']=soft_checks(case,plan)
    else:
        row['issues'].append((exceptions[0] or {}).get('message','No result'))
    if design_conflict:
        row['status']='BLOCKED_DATA';row['issues'].insert(0,'Authored expected outcome conflicts with input or lacks a verified witness')
    elif expected=='feasible':
        row['status']='PASS' if row['metrics'] and row['metrics']['hard_feasible'] and not row['issues'] else 'FAIL'
    else:
        exc=exceptions[0];plan=row['plan'];metric=row['metrics']
        rejected=bool(exc and exc['type'] in ('ValidationError','ValueError','PlanningInfeasible','EditInfeasible','Conflict'))
        partial=bool(plan and (not metric['selected_ids'] or plan['unscheduled_required_place_ids']))
        if expected=='dependency_failure_preserve':success=bool(exc and exc['type']=='TimeoutError' and exc['preserved_seed'])
        elif expected=='reject_stale':success=bool(exc and exc['type']=='Conflict' and exc['preserved_seed'])
        elif expected=='infeasible_edit_preserve':success=bool(exc and exc['type'] in ('EditInfeasible','PlanningInfeasible') and exc['preserved_seed'])
        else:success=rejected or partial
        row['status']='PASS' if success else 'FAIL'
        if not success:row['issues'].append('Negative-case outcome not safely recognized')
    if row['metrics']:
        row['issues'].extend(c['constraint'] for c in row['checks'] if not c['passed'])
    return row


def aggregate(results):
    summary=[]
    # Use the intersection of valid outputs for fair paired route/runtime comparisons.
    valid={m:{r['case_id'] for r in results if r['algorithm']==m and r['execution_track']=='create' and r['expected_outcome']=='feasible' and r['status']=='PASS'} for m in METHODS}
    common=set.intersection(*(valid[m] for m in METHODS))
    same_selection={cid for cid in common if len({tuple(r['metrics']['selected_ids']) for r in results if r['case_id']==cid})==1}
    for method in METHODS:
        rr=[r for r in results if r['algorithm']==method]
        verified=[r for r in rr if r['execution_track']=='create' and r['expected_outcome']=='feasible' and r['oracle']['status']=='PROVEN_FEASIBLE']
        good=[r for r in verified if r['metrics'] and r['metrics']['hard_feasible']]
        hard=[c for r in verified for c in r['checks']]
        paired=[r for r in rr if r['case_id'] in common]
        same=[r for r in rr if r['case_id'] in same_selection]
        soft=[c for r in rr for c in r['soft_checks']]
        item={'algorithm':method,'statuses':dict(Counter(r['status'] for r in rr)),
            'verified_feasible_creation_cases':len(verified),'feasibility_numerator':len(good),
            'feasibility_rate':len(good)/len(verified) if verified else None,
            'complete_plan_rate':sum(bool(r['metrics'] and r['metrics']['hard_feasible'] and r['metrics']['plan_complete']) for r in verified)/len(verified) if verified else None,
            'hard_constraint_satisfaction_on_returned_plans':sum(c['passed'] for c in hard)/len(hard) if hard else None,
            'returned_constraint_checks':len(hard),'scorable_soft_checks':len(soft),
            'soft_constraint_satisfaction':sum(c['passed'] for c in soft)/len(soft) if soft else None,
            'paired_valid_cases':len(paired),'same_selection_cases':len(same)}
        for key in ('average_relevance_score','preference_coverage','total_distance_km','total_travel_minutes','number_of_places'):
            item[key]=mean([r['metrics'][key] for r in paired])
        item['runtime_median_ms']=statistics.median([r['runtime_ms'] for r in paired]) if paired else None
        item['runtime_mean_ms']=mean([r['runtime_ms'] for r in paired])
        item['same_selection_distance_km']=mean([r['metrics']['total_distance_km'] for r in same])
        item['same_selection_travel_minutes']=mean([r['metrics']['total_travel_minutes'] for r in same])
        edit=[r for r in rr if r['execution_track']=='edit' and r['expected_outcome']=='feasible' and r['status']!='BLOCKED_DATA']
        item['modification_accuracy']=sum(r['status']=='PASS' for r in edit)/len(edit) if edit else None
        item['modification_cases']=len(edit)
        summary.append(item)
    return summary,sorted(common),sorted(same_selection)


def main():
    if hasattr(sys.stdout,'reconfigure'):sys.stdout.reconfigure(encoding='utf-8')
    parser=argparse.ArgumentParser();parser.add_argument('--repeats',type=int,default=3)
    parser.add_argument('--dataset');parser.add_argument('--output');args=parser.parse_args()
    global DATA
    if args.dataset:DATA=Path(args.dataset).resolve()
    if not 1<=args.repeats<=5:parser.error('repeats must be 1–5')
    out=Path(args.output).resolve() if args.output else ROOT/'outputs'/('planner60-'+datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ'))
    out.mkdir(parents=True,exist_ok=True)
    cases=rows('algorithm_cases.jsonl');bank={p['place_id']:p for p in rows('place_bank.jsonl')};matrices=read('route_fixtures.json');fixtures=read('state_fixtures.json');roles=read('place_roles.json')
    node_ids=matrices['urban']['node_ids'][:-2]
    scores={pid:{'score':round(.92-.025*i,4),'focus_score':.95 if pid in (roles['beach'],roles['beach_alt']) else .35+.02*i} for i,pid in enumerate(node_ids)}
    dump(out/'candidate_score_fixture.json',{'provenance':'Authored scalar algorithm inputs, not BGE measurements; independent relevance labels are never used to rank candidates. Same inputs for all methods.','scores':scores})
    qrels={}
    for r in rows('relevance_judgments.jsonl'):qrels.setdefault(r['case_id'],{})[r['place_id']]=r
    results=[]
    print(f'Output: {out}\n60 frozen cases × 3 algorithms × {args.repeats} timing repeats; NO LLM/API/DB calls.',flush=True)
    with (out/'results.jsonl').open('w',encoding='utf-8') as f:
        for i,case in enumerate(cases):
            # Rotate order to reduce persistent first-method timing effects.
            for method in METHODS[i%3:]+METHODS[:i%3]:
                inp=ControlledInputs(case,bank,matrices,scores)
                try:r=evaluate(case,method,inp,fixtures,qrels,args.repeats)
                except Exception as exc:
                    r={'case_id':case['case_id'],'title':case['title'],'algorithm':method,'status':'HARNESS_ERROR',
                        'error':type(exc).__name__,'traceback':traceback.format_exc()}
                results.append(r);f.write(json.dumps(r,ensure_ascii=False,default=str)+'\n');f.flush()
                print(f'[{len(results):03d}/180] {case["case_id"]} {method:18s} {r["status"]:14s} {r.get("runtime_ms",0):9.3f} ms',flush=True)
    if any(r['status']=='HARNESS_ERROR' for r in results):
        print('Harness errors require correction before metrics publication.',flush=True);return
    summaries,common,same=aggregate(results)
    report={'created_at':datetime.now(timezone.utc).isoformat(),'scope':'Controlled scheduling algorithms only, synthetic route matrices/opening/duration/candidate-score conditions. Real venue identities; not live routing or chatbot/LLM accuracy.',
        'dataset':'trip-planner-v3-design','cases':60,'algorithm_case_results':len(results),'timing_repeats':args.repeats,
        'source_sha256':{name:hashlib.sha256((DATA/name).read_bytes()).hexdigest() for name in ('algorithm_cases.jsonl','route_fixtures.json','place_bank.jsonl','relevance_judgments.jsonl')},
        'common_valid_creation_cases':common,'same_selection_creation_cases':same,'summary':summaries,
        'notes':['Expected outcomes were not changed. Design conflicts remain BLOCKED_DATA and are listed, not hidden.',
            'Hard-feasibility allows disclosed light/empty days for PLAN011; plan_complete is reported separately.',
            'Independent required-only witnesses verify feasibility before comparing algorithms; scalar ranking inputs are synthetic, not model quality.',
            'Relevance judgments are draft reference labels awaiting human review; relevance/coverage numbers are provisional.',
            'Edit paths reuse the existing shared plan_day implementation; edit rows are excluded from comparative creation metrics.',
            'Runtime is median of repeated in-process algorithm calls including controlled candidate preparation; excludes oracle checks/network/model loading.',
            'Soft measurement instructions without binary oracle remain unscored; reported soft rate covers only explicitly scorable conditions.']}
    dump(out/'report.json',report)
    flat=[]
    for r in results:
        flat.append({k:r.get(k) for k in ('case_id','title','group','split','algorithm','status','expected_outcome','runtime_ms')}|{'oracle':r['oracle']['status'],'issues':'; '.join(r['issues'])}|{k:v for k,v in (r['metrics'] or {}).items() if k!='selected_ids'})
    fields=list(dict.fromkeys(k for r in flat for k in r))
    with (out/'per_case.csv').open('w',encoding='utf-8-sig',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=fields);writer.writeheader();writer.writerows(flat)
    dump(out/'design_conflicts.json',[{k:r[k] for k in ('case_id','title','algorithm','oracle','exception')} for r in results if r['status']=='BLOCKED_DATA'])
    dump(out/'failures.json',[r for r in results if r['status']=='FAIL'])
    lines=['# Kết quả thực nghiệm thuật toán lập lịch trên 60 bài toán','',report['scope'],'',
        '**Không gọi Gemini, không chạy 120 kịch bản chatbot. Không phải số đo Mapbox thực địa.**','',
        '| Thuật toán | PASS | FAIL | BLOCKED_DATA | Feasibility | Mẫu số khả thi | Relevance | Preference Coverage | Km TB | Phút di chuyển TB | Số điểm TB | Runtime TB (ms) |',
        '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
    def fmt(v):return 'N/A' if v is None else f'{v:.4f}'
    for s in summaries:
        lines.append('| '+NAMES[s['algorithm']]+' | '+' | '.join(str(s['statuses'].get(k,0)) for k in ('PASS','FAIL','BLOCKED_DATA'))+' | '+fmt(s['feasibility_rate'])+' | '+str(s['verified_feasible_creation_cases'])+' | '+' | '.join(fmt(s[k]) for k in ('average_relevance_score','preference_coverage','total_distance_km','total_travel_minutes','number_of_places','runtime_mean_ms'))+' |')
    lines.extend(['',f'Chỉ số relevance/coverage/km/phút/số điểm/runtime trong bảng trên dùng cùng {len(common)} ca tạo lịch hợp lệ ở cả ba phương án. Feasibility dùng toàn bộ ca tạo lịch có witness khả thi.',
        f'Có {len(same)} ca chung cùng tập ID được chọn; chỉ dùng nhóm này khi kết luận giảm chi phí với cùng tập địa điểm.','',
        '## Giới hạn và cách đọc','',*['- '+x for x in report['notes']],
        '', 'Xem per_case.csv và results.jsonl để đối chiếu đầy đủ 180 ca. Thất bại và xung đột thiết kế không bị xóa khỏi dữ liệu.'])
    (out/'KET_QUA.md').write_text('\n'.join(lines)+'\n',encoding='utf-8')
    body=''.join(f'<details><summary>{html.escape(r["case_id"]+" | "+r["algorithm"]+" | "+r["status"])}</summary><p>{html.escape(r["title"])}</p><pre>{html.escape(json.dumps(r,ensure_ascii=False,indent=2,default=str))}</pre></details>' for r in results)
    (out/'Bao_cao.html').write_text('<!doctype html><meta charset="utf-8"><title>Đánh giá thuật toán lập lịch</title><style>body{font:15px/1.6 system-ui;max-width:1150px;margin:30px auto;color:#233b50}pre{white-space:pre-wrap;overflow-wrap:anywhere}details{border:1px solid #ddd;padding:12px;margin:8px 0}summary{cursor:pointer;font-weight:bold}</style><h1>Kết quả 60 bài toán × 3 thuật toán</h1><pre>'+html.escape('\n'.join(lines))+'</pre>'+body,encoding='utf-8')
    print('\n'.join(lines[:12]),flush=True)
    print(f'\nSaved report: {out}',flush=True)


if __name__=='__main__':main()
