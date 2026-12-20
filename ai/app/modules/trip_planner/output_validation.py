"""Independent acceptance gate before persisting an itinerary."""
import json
import copy
import math
from datetime import datetime,timedelta
from types import SimpleNamespace
from app.core.exceptions import PlanningInfeasible
from app.modules.semantic_search.text_utils import folded
from .schemas import TripResponse,minutes
from .meal_policy import is_default_lunch_break
from .schedule_validator import validate_stored_trip


def assert_plan_valid(store,request,result,allow_partial=False):
    contract=copy.deepcopy(result)
    for day in contract.get('days',[]):
        for activity in day.get('activities',[]):
            for key in ('image_url','rating','review_count','address','description'):activity.pop(key,None)
    for key in ('draft_id','saved','preview_only','storage'):contract.pop(key,None)
    TripResponse.model_validate({**contract,'trip_id':'validation','version':1,'user_id':request.user_id})
    if folded(result['city'])!=folded(request.city) or result['start_date']!=request.start_date.isoformat() or result['party_size']!=request.party_size:
        raise PlanningInfeasible('Plan does not match confirmed trip requirements')
    if result['timezone']!='Asia/Ho_Chi_Minh' or len(result['days'])!=request.days or result['routing']['transport']!=request.transport:
        raise PlanningInfeasible('Plan date count, timezone or transport mismatch')
    selected=None
    if hasattr(store,'places_by_ids'):
        ids=[a['place_id'] for d in result['days'] for a in d['activities']]
        selected={r['id']:json.loads(r['data']) for r in store.places_by_ids(ids)}
    for index,day in enumerate(result['days'],1):
        first_id=request.day_start_place_ids.get(index)
        if first_id and (not day['activities'] or day['activities'][0]['place_id']!=first_id):raise PlanningInfeasible('Hotel start stop must remain first in its selected day')
        expected=request.start_date+timedelta(days=index-1)
        if day['day']!=index or day['date']!=expected.isoformat():raise PlanningInfeasible('Invalid itinerary day/date sequence')
        if day.get('routing') and day['routing']['transport']!=request.transport:raise PlanningInfeasible('Day transport mismatch')
        actual_minutes=0
        for activity in day['activities']:
            start,end=map(datetime.fromisoformat,(activity['start_time'],activity['end_time']))
            if start.date()!=expected or end.date()!=expected or start.utcoffset()!=timedelta(hours=7) or end.utcoffset()!=timedelta(hours=7):raise PlanningInfeasible('Activity date/timezone mismatch')
            duration=(end-start).total_seconds()/60
            if duration<=0 or abs(duration-activity['duration_minutes'])>0.01:raise PlanningInfeasible('Invalid activity duration')
            for key in ('travel_time_from_previous','distance_from_previous_km','waiting_minutes'):
                value=activity[key]
                if not math.isfinite(value) or value<0:raise PlanningInfeasible('Invalid travel/wait values')
            actual_minutes+=duration+activity['travel_time_from_previous']
            if request.max_leg_minutes is not None and activity['travel_time_from_previous']>request.max_leg_minutes:raise PlanningInfeasible('Travel cap exceeded')
            if selected is not None:
                if activity['place_id'] not in selected:raise PlanningInfeasible('Place no longer exists')
                place=selected[activity['place_id']]
            else:place=json.loads(store.place(activity['place_id'])['data'])
            if folded(place['city'])!=folded(request.city):raise PlanningInfeasible('Place belongs to another city')
            if not all(math.isfinite(activity[k]) for k in ('latitude','longitude')):raise PlanningInfeasible('Invalid coordinates')
        window=request.day_windows.get(index,request.daily_window)
        begin=minutes(window.start)
        finish=datetime.fromisoformat(day['end_time'])
        end=finish.hour*60+finish.minute
        if finish.date()!=expected or end>minutes(window.end) or end<begin:raise PlanningInfeasible('Invalid day end time')
        if day['activities'] and finish<datetime.fromisoformat(day['activities'][-1]['end_time']):raise PlanningInfeasible('Day ends before its activities')
        from .travel_pace import activity_begin
        active_begin=activity_begin(request,day['activities'],begin)
        active=end-active_begin
        if request.fill_day:
            for pause in request.breaks:
                left,right=minutes(pause.start),minutes(pause.end)
                active-=max(0,min(end,right)-max(active_begin,left))
                if is_default_lunch_break(request,(left,right)):
                    # Default lunch may replace the lunch break. Driving is still
                    # activity; eating within that pause is not counted twice.
                    for activity in day['activities']:
                        departure=datetime.fromisoformat(activity['departure_time']);arrival=datetime.fromisoformat(activity['arrival_time'])
                        active+=max(0,min(right,arrival.hour*60+arrival.minute)-max(left,departure.hour*60+departure.minute))
        if active>request.activity_limit(index) or abs(active-day.get('total_activity_minutes',active))>.01:raise PlanningInfeasible('Daily activity budget exceeded or inconsistent')
    validation=validate_stored_trip(SimpleNamespace(store=store),{'request':request.model_dump_json(),'result':json.dumps(result),'version':1},'validation')
    errors=validation['errors']
    if allow_partial and result['status']=='partial':
        selected={a['place_id'] for day in result['days'] for a in day['activities']}
        missing=set(request.required_place_ids)-selected
        if missing==set(result['unscheduled_required_place_ids']):
            errors=[error for error in errors if not error.startswith('Thiếu địa điểm bắt buộc:')]
    if errors:raise PlanningInfeasible('; '.join(errors[:3]))
