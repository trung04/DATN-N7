from .candidate_generator import CandidateGenerator
from .itinerary_formatter import format_plan
"""Greedy insertion + constrained 2-opt. Heuristic, not globally optimal or real-time traffic."""
import copy
import json

from app.core.exceptions import Conflict,EditInfeasible
from .schedule_validator import schedule_route
from .schemas import TripRequest
from .route_matrix import RouteMatrix
from .route_objective import travel_cost, improve_2opt
from .ors_matrix import OrsMatrix


class PlanningEngine:
    def __init__(self, recommendation, routing=None):
        self.rec = recommendation
        self.routing = routing or RouteMatrix(recommendation.store)

    def candidates(self,req,required=None,excluded=None,query=None):
        return CandidateGenerator(self.rec).generate(req,required,excluded,query)

    def prepare(self, req, candidates):
        if not candidates:
            return {"source":"none","estimated":False,"warnings":[],"minutes":[],"kilometers":[]},None
        locations = [{"latitude":c["place"]["latitude"],"longitude":c["place"]["longitude"],"place_id":c["place"]["place_id"]} for c in candidates]
        anchor = None
        if req.start_location:
            anchor = len(locations)
            locations.append(req.start_location.model_dump())
        if not locations:
            return {"source":"none","estimated":False,"warnings":[],"minutes":[],"kilometers":[]},anchor
        end_anchor=None
        if req.end_location:
            end_anchor=len(locations)
            locations.append(req.end_location.model_dump())
        from app.core.config import env
        from .route_cache import current_routing_provider, routing_provider_scope
        scoped = current_routing_provider()
        env_provider = env('TRIP_ROUTING_PROVIDER', 'configured')
        if scoped in ('mapbox', 'osrm', 'ors'):
            chosen = scoped
        elif req.routing_provider in ('mapbox', 'osrm'):
            chosen = req.routing_provider
        elif env_provider in ('mapbox', 'osrm'):
            chosen = env_provider
        else:
            chosen = req.routing_provider

        if chosen == 'mapbox':
            from .mapbox_matrix import MapboxMatrix
            matrix = MapboxMatrix(self.rec.store).build(locations, req.transport)
        elif chosen == 'osrm':
            with routing_provider_scope('osrm'):
                matrix = self.routing.build(locations, req.transport, req.allow_estimated_routes)
        elif chosen == 'ors':
            matrix = OrsMatrix().build(locations, req.transport)
        else:
            matrix = self.routing.build(locations, req.transport, req.allow_estimated_routes)
        matrix['end_anchor']=end_anchor
        return matrix,anchor

    def schedule(self,route,day_number,req,candidates,matrix,anchor):
        from .visit_duration import fit_durations
        return fit_durations(route,day_number,req,candidates,matrix,anchor,schedule_route)[0]

    def rebalance_mornings(self,req,candidates,matrix,anchor,routes,schedules):
        if not (req.fill_day and req.activity_budget_mode=='auto'):return routes,schedules
        from .schemas import minutes
        from .time_suitability import night_market
        def prefix(day):
            return minutes(day['activities'][0]['start_time'][11:16])-minutes(day['window']['start']) if day['activities'] else 1440
        for _ in range(min(req.days,4)):
            choices=[]
            for target,current in enumerate(schedules):
                from .travel_pace import stop_range
                pace=stop_range(req)
                if prefix(current)<30 or len(routes[target])>=min(req.stop_limit(target+1),pace[1] if pace else 30):continue
                for source,route in enumerate(routes):
                    if source==target:continue
                    for i in route:
                        c=candidates[i]
                        if c['required'] or c.get('time_priority') or c['place']['place_type']=='Restaurant' or night_market(c['place']):continue
                        shorter=[j for j in route if j!=i]
                        source_day=self.schedule(shorter,source+1,req,candidates,matrix,anchor)
                        if not source_day or not source_day['activities'] or prefix(source_day)>prefix(schedules[source])+15:continue
                        for position in range(len(routes[target])+1):
                            longer=routes[target][:position]+[i]+routes[target][position:]
                            target_day=self.schedule(longer,target+1,req,candidates,matrix,anchor)
                            if not target_day or prefix(current)-prefix(target_day)<30:continue
                            cost=sum(travel_cost(d,req,matrix,len(candidates)) for d in (source_day,target_day))
                            choices.append((prefix(target_day),cost,source,target,shorter,longer,source_day,target_day))
            if not choices:break
            _,_,source,target,shorter,longer,source_day,target_day=min(choices,key=lambda x:x[:2])
            routes[source],routes[target]=shorter,longer
            schedules[source],schedules[target]=source_day,target_day
        return routes,schedules

    def plan_day(self, day_number, req, candidates, matrix, anchor, used, target=None):
        target=req.stop_limit(day_number) if target is None else target
        route=[];current=self.schedule(route,day_number,req,candidates,matrix,anchor)
        ordered=sorted(range(len(candidates)),key=lambda i:(-int(candidates[i]['place']['place_id'] in req.day_start_place_ids.values()),-int(candidates[i]['required']),-int(candidates[i].get('time_priority',False)),-candidates[i]['score'],candidates[i]['place']['place_id']))
        for i in ordered:
            if i in used or len(route)>=target:continue
            options=[]
            for position in range(len(route)+1):
                trial=route[:position]+[i]+route[position:]
                schedule=self.schedule(trial,day_number,req,candidates,matrix,anchor)
                if schedule:options.append((travel_cost(schedule,req,matrix,len(candidates)),position,trial,schedule))
            if options:
                _,_,route,current=min(options,key=lambda o:(o[0],o[1]))
        if req.optimizer=='greedy_2opt':
            route,current,_,_=improve_2opt(route,current,lambda r:self.schedule(r,day_number,req,candidates,matrix,anchor),req,matrix,len(candidates))
        used.update(route)
        from .visit_duration import distribute_spare_time
        return distribute_spare_time(route,day_number,req,candidates,matrix,anchor,schedule_route)

    def build(self, req):
        if req.unresolved_constraints:raise ValueError('Unresolved mandatory requirements; clarify before planning')
        from app.core.timing import trace_stage
        with trace_stage('candidate_selection'):candidates=self.candidates(req)
        with trace_stage('routing_matrix'):matrix,anchor=self.prepare(req,candidates)
        from .time_suitability import mark_sunset_candidates,night_market
        mark_sunset_candidates(req,candidates,matrix)
        routes=[[] for _ in range(req.days)]
        schedules=[self.schedule([],day+1,req,candidates,matrix,anchor) for day in range(req.days)]
        ordered=sorted(range(len(candidates)),key=lambda i:(-int(candidates[i]['place']['place_id'] in req.day_start_place_ids.values()),-int(candidates[i]['required']),-int(candidates[i].get('time_priority',False)),-candidates[i]['score'],candidates[i]['place']['place_id']))
        mixed={'Attraction','Restaurant'} <= {c['place']['place_type'] for c in candidates}
        from .travel_pace import stop_range
        pace=stop_range(req)
        def choice_key(option):
            # Prefer filling days below the soft lower target before extra stops.
            return (-max(0,pace[0]-len(routes[option[2]])) if pace else 0,*option[:4])
        def options(i,append_only=False,balance=True):
            values=[]
            for day,route in enumerate(routes):
                if len(route)>=req.stop_limit(day+1):continue
                if pace and len(route)>=pace[1] and not candidates[i]['required']:continue
                if not candidates[i]['required'] and night_market(candidates[i]['place']) and any(night_market(candidates[j]['place']) for j in route):continue
                # Selection policy, not part of the distance/time objective:
                # leave room for sightseeing before adding a second optional meal.
                if balance and mixed and not candidates[i]['required'] and candidates[i]['place']['place_type']=='Restaurant' and any(candidates[j]['place']['place_type']=='Restaurant' for j in route):continue
                positions=[len(route)] if append_only else range(len(route)+1)
                for position in positions:
                    trial=route[:position]+[i]+route[position:]
                    schedule=self.schedule(trial,day+1,req,candidates,matrix,anchor)
                    if schedule:
                        delta=travel_cost(schedule,req,matrix,len(candidates))-travel_cost(schedules[day],req,matrix,len(candidates))
                        if req.fill_day and req.activity_budget_mode=='auto':delta=len(route)+delta*.1
                        values.append((delta,len(route),day,position,trial,schedule))
            return values
        if req.optimizer=='nearest_neighbor':
            for required in (True,False):
                remaining=[i for i in ordered if candidates[i]['required']==required]
                while remaining:
                    choices=[(option,i) for i in remaining for option in options(i,True)]
                    if not choices:break
                    option,i=min(choices,key=lambda p:(-int(candidates[p[1]].get('time_priority',False)),-max(0,pace[0]-len(routes[p[0][2]])) if pace else 0,p[0][0],p[0][1],-candidates[p[1]]['score'],p[1]))
                    _,_,day,_,routes[day],schedules[day]=option;remaining.remove(i)
        else:
            for i in ordered:
                values=options(i)
                if values:
                    _,_,day,_,route,schedule=min(values,key=choice_key)
                    routes[day],schedules[day]=route,schedule
        # Soft preference only: if sightseeing cannot fill the remaining slots,
        # consider the other eligible places without silently relaxing time limits.
        used={i for route in routes for i in route}
        for i in ordered:
            if i in used:continue
            values=options(i,req.optimizer=='nearest_neighbor',False)
            if values:
                _,_,day,_,routes[day],schedules[day]=min(values,key=choice_key);used.add(i)
        if req.optimizer=='greedy_2opt':
            for day in range(req.days):
                routes[day],schedules[day],_,_=improve_2opt(routes[day],schedules[day],lambda r,d=day:self.schedule(r,d+1,req,candidates,matrix,anchor),req,matrix,len(candidates))
        if req.fill_day:
            # Revisit rejected points after insertions/2-opt have changed the route.
            while True:
                used={i for route in routes for i in route}
                choices=[(option,i) for i in ordered if i not in used for option in options(i,req.optimizer=='nearest_neighbor',False)]
                if not choices:break
                option,_=min(choices,key=lambda pair:choice_key(pair[0]))
                _,_,day,_,routes[day],schedules[day]=option
                if req.optimizer=='greedy_2opt':
                    routes[day],schedules[day],_,_=improve_2opt(routes[day],schedules[day],lambda r,d=day:self.schedule(r,d+1,req,candidates,matrix,anchor),req,matrix,len(candidates))
        from .visit_duration import distribute_spare_time
        routes,schedules=self.rebalance_mornings(req,candidates,matrix,anchor,routes,schedules)
        schedules=[distribute_spare_time(route,day+1,req,candidates,matrix,anchor,schedule_route) for day,route in enumerate(routes)]
        result=format_plan(req,schedules,matrix)
        if pace:
            for day in result['days']:
                count=len(day['activities'])
                if count<pace[0]:result['warnings'].append(f"Ngày {day['day']} xếp được {count} điểm, ít hơn mục tiêu nhịp độ {pace[0]}–{pace[1]}; giữ các giới hạn thời gian và dữ liệu địa điểm.")
        return result

    def edit(self, stored, day_number, edit):
        req = TripRequest.model_validate_json(stored["request"])
        result = json.loads(stored["result"])
        if stored["version"] != edit.expected_version:
            raise Conflict("Lịch trình đã đổi; tải lại trước khi sửa")
        if day_number < 1 or day_number > req.days:
            raise ValueError("Ngày chỉnh sửa ngoài chuyến đi")
        original = result["days"][day_number-1]
        original_ids = {a["place_id"] for a in original["activities"]}
        if not set(edit.remove_place_ids)<=original_ids:
            raise ValueError("Địa điểm cần bỏ không nằm trong ngày này")
        other_ids = {a["place_id"] for d in result["days"] if d["day"]!=day_number for a in d["activities"]}
        if set(edit.add_place_ids)&other_ids:
            raise ValueError("Địa điểm mới đã có trong ngày khác")
        required = (original_ids-set(edit.remove_place_ids))|set(edit.add_place_ids)
        limit=edit.target_stops or req.stop_limit(day_number)
        if len(required)>limit:
            raise ValueError("Số địa điểm vượt stops_per_day")
        req = req.model_copy(deep=True)
        req.day_start_place_ids={day:pid for day,pid in req.day_start_place_ids.items() if pid not in edit.remove_place_ids}
        if edit.duration_focus is not None:
            req.duration_focus=edit.duration_focus
            req.visit_duration_mode='adaptive'
        req.excluded_place_ids=sorted((set(req.excluded_place_ids)|set(edit.remove_place_ids))-set(edit.add_place_ids))
        if edit.target_stops is not None:req.day_stop_limits[day_number]=edit.target_stops
        if req.selected_place_ids:
            req.selected_place_ids = sorted((set(req.selected_place_ids)-set(edit.remove_place_ids))|set(edit.add_place_ids))
        req.required_place_ids = sorted((set(req.required_place_ids)-set(edit.remove_place_ids))|set(edit.add_place_ids))
        if edit.window:
            req.day_windows[day_number]=edit.window
        candidate_request=req.model_copy(deep=True)
        if edit.replacement_query:
            # Replacing explicitly authorizes one new candidate outside the old selection.
            candidate_request.selected_place_ids=[]
            req.rebalance_visit_durations=True
            candidate_request.rebalance_visit_durations=True
        if candidate_request.selected_place_ids:
            candidate_request.selected_place_ids=[pid for pid in candidate_request.selected_place_ids if pid not in other_ids]
        candidates = self.candidates(candidate_request,required=required,excluded=other_ids|set(edit.remove_place_ids),query=edit.replacement_query)
        if edit.replacement_query:
            from app.modules.semantic_search.text_utils import folded
            import re
            religious=r'\b(?:tam linh|chua|den|mieu|thien vien|tinh xa|tinh that|pagoda|temple|monastery|shrine)\b'
            if re.search(religious,folded(edit.replacement_query)):
                def matches_theme(candidate):
                    p=candidate['place']
                    primary=folded(' '.join(str(p.get(k) or '') for k in ('name','categories','tags')))
                    description=folded(str(p.get('description') or ''))
                    return re.search(religious,primary) or re.search(r'\bla\s+(?:mot\s+)?(?:ngoi\s+)?(?:chua|den|mieu|thien vien|diem tam linh)\b',description)
                candidates=[c for c in candidates if c['place']['place_id'] in required or matches_theme(c)]
            if not any(c['place']['place_id'] not in required for c in candidates):
                raise EditInfeasible('Không có địa điểm thay thế có dữ liệu phù hợp tiêu chí; giữ nguyên lịch')
        matrix,anchor=self.prepare(req,candidates)
        requested_count=edit.replacement_count
        if edit.replacement_query and requested_count is None:
            match=re.search(r'\b(\d+|mot|hai|ba|bon|nam)\s+(?:dia\s+)?diem\b',folded(edit.replacement_query))
            if match:requested_count=int(match[1]) if match[1].isdigit() else {'mot':1,'hai':2,'ba':3,'bon':4,'nam':5}[match[1]]
        replacement_total=requested_count or 3
        target=len(required)+replacement_total if edit.replacement_query else len(required)
        if edit.replacement_query:
            if target>30:raise EditInfeasible('Số điểm thay thế vượt giới hạn ngày; giữ nguyên lịch')
            # A previous edit's realized stop count is not a permanent cap.
            # The new replacement request defines this day's new target.
            req.day_stop_limits[day_number]=target
        if edit.ordered_place_ids is not None:
            if len(edit.ordered_place_ids)!=len(set(edit.ordered_place_ids)) or set(edit.ordered_place_ids)!=original_ids:
                raise ValueError('Reordered IDs must contain each original place exactly once')
            lookup={c['place']['place_id']:i for i,c in enumerate(candidates)}
            changed=self.schedule([lookup[pid] for pid in edit.ordered_place_ids],day_number,req,candidates,matrix,anchor)
            if changed is None:raise EditInfeasible('Thứ tự yêu cầu không thỏa giờ tham quan; giữ nguyên lịch cũ')
        else:
            # target already bounds replacement count. Keep the request's time
            # accounting mode: changing fill_day here counts the lunch break as
            # activity, then the persistence validator rejects the same schedule.
            changed=self.plan_day(day_number,req,candidates,matrix,anchor,set(),target=target)
        selected={a["place_id"] for a in changed["activities"]}
        new_count=len(selected-required)
        if edit.replacement_query and (new_count != requested_count if requested_count else not 1<=new_count<=3):
            raise EditInfeasible('Phương án không thay đúng số địa điểm yêu cầu; giữ nguyên lịch')
        if edit.replacement_query:req.day_stop_limits[day_number]=len(selected)
        if not required<=selected and edit.window and edit.allow_optional_removal and edit.ordered_place_ids is None:
            # Try preserving every stop first. A shorter window may then drop only
            # previously suggested stops, never an explicit must-visit or new addition.
            mandatory=(set(req.required_place_ids)&original_ids)|set(edit.add_place_ids)
            # The routing matrix indexes the original candidate list.
            for c in candidates:c['required']=c['place']['place_id'] in mandatory
            used={i for i,c in enumerate(candidates) if c['place']['place_id'] not in required}
            changed=self.plan_day(day_number,req,candidates,matrix,anchor,used,target=target)
            selected={a['place_id'] for a in changed['activities']}
            if not selected or not mandatory<=selected:
                raise EditInfeasible('Khung giờ mới không đủ cho các điểm bắt buộc; lịch cũ được giữ nguyên')
            required=mandatory
        if not required<=selected:
            raise EditInfeasible("Không xếp vừa các địa điểm giữ lại/thêm mới trong ràng buộc ngày; lịch cũ được giữ nguyên")
        if edit.replacement_query and not selected-required:
            raise EditInfeasible('Không có điểm thay thế phù hợp xếp vừa khung giờ; giữ nguyên lịch cũ')
        if req.selected_place_ids:req.selected_place_ids=sorted(set(req.selected_place_ids)|selected)
        result["days"][day_number-1]=changed
        for day in result["days"]:
            day.setdefault("routing",copy.deepcopy(result["routing"]))
        sources={day["routing"]["source"] for day in result["days"]}
        result["routing"]={"source":next(iter(sources)) if len(sources)==1 else "mixed",
            "estimated":any(day["routing"]["estimated"] for day in result["days"]),"transport":req.transport}
        req.required_place_ids=sorted((set(req.required_place_ids)-set(edit.remove_place_ids))|set(edit.add_place_ids))
        all_selected={a["place_id"] for d in result["days"] for a in d["activities"]}
        result["unscheduled_required_place_ids"]=sorted(set(req.required_place_ids)-all_selected)
        result["status"]="partial" if result["unscheduled_required_place_ids"] or any(not d['activities'] if req.fill_day else len(d['activities'])<req.stop_limit(d['day']) for d in result['days']) else "planned"
        result["summary"]=f"Đã cập nhật riêng ngày {day_number}; các ngày khác giữ nguyên. Tổng {len(all_selected)} địa điểm."
        result["warnings"]=list(dict.fromkeys(result["warnings"]+matrix["warnings"]))
        result["last_edit"]={"day":day_number,"routing_source":matrix["source"],"estimated":matrix["estimated"]}
        if edit.remove_place_ids and selected-original_ids:
            result['last_edit']['replacement']={
                'removed':[a['name'] for a in original['activities'] if a['place_id'] in edit.remove_place_ids],
                'added':[a['name'] for a in changed['activities'] if a['place_id'] not in original_ids]}
        if edit.window and result['last_edit'].get('replacement'):
            previous=TripRequest.model_validate_json(stored['request'])
            old_window=previous.day_windows.get(day_number,previous.daily_window)
            if edit.window!=old_window:
                result['last_edit']['window_change']=f'Khung giờ ngày {day_number} được đổi từ {old_window.start}–{old_window.end} sang {edit.window.start}–{edit.window.end}.'
        dropped=original_ids-selected-set(edit.remove_place_ids)
        if dropped:
            result['last_edit']['omitted_optional_places']=[a['name'] for a in original['activities'] if a['place_id'] in dropped]
        return req,result
