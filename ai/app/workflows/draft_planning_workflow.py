"""Preview-only orchestration: real tools compute schedules, explicit backend save commits business data."""
from app.modules.trip_planner.schemas import TripRequest,DayEdit
from app.modules.trip_planner.requirement_extractor import RequirementExtractor,RequirementFields
from app.modules.trip_planner.itinerary_optimizer import PlanningEngine
from app.database.repositories.trip_draft_repository import TripDraftRepository
from app.memory.conversation_store import ConversationStore
from app.core.exceptions import Conflict
from app.modules.semantic_search.text_utils import folded
from app.modules.trip_planner.input_gate import check_inputs


class DraftPlanningWorkflow:
    def __init__(self,rec):
        self.rec=rec;self.repo=TripDraftRepository(rec.store);self.memory=ConversationStore(rec.store)
    def create(self,request):
        from app.tools.tool_registry import ToolRegistry
        result=ToolRegistry(self.rec,request.user_id).execute('optimize_trip',{'request':request.model_dump(mode='json')})
        return self.repo.put(request,result)

    def import_snapshot(self,body):
        import json
        from datetime import datetime,timedelta
        from app.core.exceptions import NotFound
        from app.modules.trip_planner.schemas import TimeWindow,minutes
        requested_ids=list(dict.fromkeys(
            raw_act.place_id
            for day in body.day_plans
            for raw_act in day.activities
        ))
        places_by_id={}
        for pid in requested_ids:
            try:
                row=self.rec.store.place(pid)
            except NotFound:
                continue
            p=json.loads(row['data'])
            if p.get('active') and folded(p.get('city',''))==folded(body.city):
                places_by_id[p['place_id']]=p

        win_start_min=minutes(body.daily_window.start)
        win_end_min=minutes(body.daily_window.end)
        for day_item in body.day_plans:
            for raw_act in day_item.activities:
                if raw_act.place_id not in places_by_id:
                    continue
                s_dt=datetime.fromisoformat(raw_act.start_time)
                e_dt=datetime.fromisoformat(raw_act.end_time)
                win_start_min=min(win_start_min,s_dt.hour*60+s_dt.minute)
                win_end_min=max(win_end_min,e_dt.hour*60+e_dt.minute)
        effective_window=TimeWindow(
            start=f"{win_start_min//60:02d}:{win_start_min%60:02d}",
            end=f"{win_end_min//60:02d}:{win_end_min%60:02d}",
        )

        by_day={item.day:item for item in body.day_plans}
        days_out=[]
        max_stops=3
        total_places=0
        seen_ids=set()
        for day_idx in range(1,body.days+1):
            day_date=(body.start_date+timedelta(days=day_idx-1)).isoformat()
            snap_day=by_day.get(day_idx)
            acts=[]
            total_visit_minutes=0
            last_end=f"{day_date}T{effective_window.start}:00+07:00"
            for raw_act in (snap_day.activities if snap_day else []):
                place=places_by_id.get(raw_act.place_id)
                if not place or raw_act.place_id in seen_ids:
                    continue
                seen_ids.add(raw_act.place_id)
                start_dt=datetime.fromisoformat(raw_act.start_time)
                end_dt=datetime.fromisoformat(raw_act.end_time)
                duration=max(15,int((end_dt-start_dt).total_seconds()//60))
                total_visit_minutes+=duration
                last_end=raw_act.end_time
                acts.append({
                    'place_id':place['place_id'],
                    'name':place['name'],
                    'place_type':place.get('place_type') or 'Attraction',
                    'latitude':float(place['latitude']),
                    'longitude':float(place['longitude']),
                    'start_time':raw_act.start_time,
                    'end_time':raw_act.end_time,
                    'duration_minutes':duration,
                    'departure_time':raw_act.start_time,
                    'arrival_time':raw_act.start_time,
                    'travel_time_from_previous':0,
                    'distance_from_previous_km':0.0,
                    'waiting_minutes':0,
                    'recommendation_score':0.5,
                    'opening_hours_checked':True,
                    'opening_hours_source':'snapshot',
                    'notes':list(raw_act.notes),
                    'order':len(acts)+1,
                })
            max_stops=max(max_stops,len(acts))
            total_places+=len(acts)
            finish_dt=datetime.fromisoformat(last_end)
            active_minutes=max(0,finish_dt.hour*60+finish_dt.minute-win_start_min)
            days_out.append({
                'day':day_idx,
                'date':day_date,
                'window':effective_window.model_dump(mode='json'),
                'activities':acts,
                'return_leg':None,
                'total_distance_km':0.0,
                'total_travel_minutes':0,
                'end_time':last_end,
                'validation':{'all_opening_hours_known':True,'no_overlap':True},
                'routing':{'source':'snapshot','estimated':True,'transport':body.transport},
                'total_visit_minutes':total_visit_minutes,
                'total_activity_minutes':active_minutes,
            })

        request=TripRequest.model_validate({
            'user_id':body.user_id,
            'city':body.city,
            'start_date':body.start_date.isoformat(),
            'days':body.days,
            'party_size':body.party_size,
            'preferences':body.preferences or [],
            'transport':body.transport,
            'daily_window':effective_window.model_dump(mode='json'),
            'breaks':[],
            'max_daily_activity_minutes':1440,
            'activity_budget_mode':'explicit',
            'stops_per_day':min(30,max_stops),
            'routing_provider':'configured',
            'allow_estimated_routes':True,
        })
        result={
            'city':request.city,
            'start_date':request.start_date.isoformat(),
            'timezone':'Asia/Ho_Chi_Minh',
            'party_size':request.party_size,
            'days':days_out,
            'routing':{'source':'snapshot','estimated':True,'transport':request.transport},
            'optimizer':request.optimizer,
            'status':'planned',
            'unscheduled_required_place_ids':[],
            'warnings':[],
            'budget_optimized':False,
            'summary':f"Đã đồng bộ bản nháp {request.days} ngày tại {request.city} gồm {total_places} địa điểm.",
        }
        preview=self.repo.put(request,result)
        if body.conversation_id:
            try:
                conv=self.memory.get(body.conversation_id,body.user_id)
                conv['draft_plan_id']=preview['draft_id']
                conv['draft']={k:v for k,v in request.model_dump(mode='json').items() if k!='user_id'}
                self.memory.save(body.user_id,conv)
            except Exception:
                pass
        return preview
    def edit(self,draft_id,user_id,day,edit):
        import json
        old=self.repo.get(draft_id,user_id)
        request,result=PlanningEngine(self.rec).edit({'request':json.dumps(old['request']),'result':json.dumps(old['result']),
                                                     'version':old['version']},day,edit)
        return self.repo.put(request,result,draft_id,edit.expected_version)
    def chat(self,body,understanding=None):
        conv=self.memory.get(body.conversation_id,body.user_id)
        if body.draft_id and conv.get('draft_plan_id') and body.draft_id!=conv['draft_plan_id']:
            return {'conversation_id':conv['conversation_id'],'status':'needs_clarification','message':'Bản lịch gửi lên khác với lịch đang mở trong cuộc trò chuyện. Bạn mở lại đúng bản lịch muốn sửa nhé.','trip':None}
        draft_id=body.draft_id or conv.get('draft_plan_id')
        old=self.repo.get(draft_id,body.user_id) if draft_id else None
        context={**(old['request'] if old else {}),**conv.get('draft',{}),**body.context}
        context.pop('user_id',None)
        overrides=understanding.fields.model_dump(mode='json',exclude_none=True) if understanding else None
        # Fields already validated by the Web contract are authoritative. The LLM
        # may extract additional natural-language constraints, but cannot rewrite
        # explicit form values such as city, date, duration or party size.
        authoritative={key:value for key,value in body.context.items()
                       if key in RequirementFields.model_fields and value is not None}
        if authoritative:overrides={**(overrides or {}),**authoritative}
        if conv.get('pending_fields')==['duration_focus'] and 'duration_focus' not in (overrides or {}):
            text=folded(body.message)
            matched=[p for p in context.get('preferences',[]) if folded(p) in text]
            automatic=any(s in text for s in ('tu phan bo','mac dinh','khong uu tien','bo qua','tuy ban'))
            if automatic or matched:
                overrides={**(overrides or {}),'duration_focus':[] if automatic else matched,'preferences':context.get('preferences',[])}
        extracted=RequirementExtractor(self.rec.store).extract(body.message,context,body.use_llm,fields_override=overrides)
        recovered_edit=False
        if old:
            from app.modules.trip_planner.edit_references import resolve_fields,find_targets
            fields,pending=resolve_fields(body.message,extracted['fields'],conv.get('pending_edit'),old['result']['days'])
            extracted['fields']=fields
            if pending is None:conv.pop('pending_edit',None)
            if fields.get('duration_focus') is not None:
                extracted['draft']['duration_focus']=fields['duration_focus']
                extracted['draft']['visit_duration_mode']='adaptive'
            recovered_edit=len(find_targets(fields.get('remove_text'),old['result']['days'],fields.get('modification_day')))==1
        response={'conversation_id':conv['conversation_id'],'trip':None,'extraction':extracted,'preview_only':True}
        if extracted['draft'].get('unresolved_constraints'):
            message=check_inputs(body.message,extracted['draft'],conv)
            conv['draft']=extracted['draft']
            conv['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':message}])
            self.memory.save(body.user_id,conv)
            return {**response,'status':'needs_clarification','message':message,'unsupported_constraints':extracted['draft']['unresolved_constraints']}
        from app.modules.trip_planner.time_parser import parse_daily_window
        recovered_window=bool(understanding and understanding.ask_fields==['daily_window'] and parse_daily_window(body.message))
        supplied_answers=bool(understanding and understanding.ask_fields and all(
            extracted['fields'].get(key) is not None for key in understanding.ask_fields))
        if understanding and understanding.clarification_required and not recovered_window and not supplied_answers and not recovered_edit:
            conv['draft']=extracted['draft']
            conv['pending_fields']=understanding.ask_fields
            message=understanding.answer or check_inputs(body.message,extracted['draft'],conv) or 'Bạn làm rõ yêu cầu này giúp mình nhé?'
            conv['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':message}])
            self.memory.save(body.user_id,conv)
            return {**response,'status':'needs_clarification','message':message}
        if not old or getattr(body,"intent",None)=="trip_planning":
            clarification=check_inputs(body.message,extracted['draft'],conv)
            if clarification:
                if understanding and understanding.answer and understanding.ask_fields and set(understanding.ask_fields)<=set(conv.get('pending_fields',[])) and 'may bay' not in folded(body.message):
                    clarification=understanding.answer
                elif understanding and understanding.answer and not understanding.ask_fields:
                    clarification=understanding.answer+' '+clarification
                response.update(status='needs_clarification',message=clarification)
                conv['draft']=extracted['draft']
                conv['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':clarification}])
                self.memory.save(body.user_id,conv)
                return response
        regenerate=bool(old and getattr(body,'intent',None)=='trip_planning' and not any(extracted['fields'].get(k) for k in ('remove_text','replacement_query','add_text')))
        scoped_days=set(extracted['fields'].get('day_windows',{}))|set(extracted['fields'].get('day_stop_limits',{}))
        global_changes=[k for k,v in extracted['fields'].items() if k in TripRequest.model_fields and k not in ('day_windows','day_stop_limits') and v!=context.get(k)]
        focus_targets=[]
        if old and extracted['fields'].get('duration_focus'):
            from app.modules.trip_planner.edit_references import find_targets
            focus_targets=find_targets(extracted['fields']['duration_focus'][0],old['result']['days'],extracted['fields'].get('modification_day'))
        if old and len(focus_targets)==1 and not any(extracted['fields'].get(k) for k in ('add_text','remove_text','replacement_query')):
            from app.tools.tool_registry import ToolRegistry
            if body.expected_version is not None and old['version']!=body.expected_version:raise Conflict('Bản xem trước đã đổi')
            target_day=focus_targets[0][0]
            edit=DayEdit(user_id=body.user_id,expected_version=old['version'],duration_focus=[focus_targets[0][2]])
            changed=ToolRegistry(self.rec,body.user_id).execute('update_trip',{'draft_id':draft_id,'day':target_day,'edit':edit.model_dump(mode='json')})
            response.update(status='preview_updated',message='Mình đã phân bổ lại thời gian ngày '+str(target_day)+' theo ưu tiên mới; giữ nguyên các ngày khác.',trip=changed['result'])
        elif old and extracted['fields'].get('excluded_preferences') and not any(extracted['fields'].get(k) for k in ('add_text','remove_text','replacement_query')):
            import json,re
            if body.expected_version is not None and old['version']!=body.expected_version:raise Conflict('Bản xem trước đã đổi')
            request=TripRequest.model_validate(old['request'])
            request.excluded_preferences=extracted['draft']['excluded_preferences']
            result=old['result']
            places={r['id']:json.loads(r['data']) for r in self.rec.store.places()}
            changed_days=[]
            for d in old['result']['days']:
                remove=[]
                for a in d['activities']:
                    p=places[a['place_id']]
                    content=folded(' '.join(str(p.get(k) or '') for k in ('name','description','tags','categories','travel_styles')))
                    if any(re.search(r'\b'+re.escape(folded(t))+r'\b',content) for t in request.excluded_preferences):remove.append(a['place_id'])
                if remove:
                    edit=DayEdit(user_id=body.user_id,expected_version=old['version'],remove_place_ids=remove)
                    request,result=PlanningEngine(self.rec).edit({'request':request.model_dump_json(),'result':json.dumps(result),'version':old['version']},d['day'],edit)
                    changed_days.append(d['day'])
            # Persist exactly once, only after every affected day has succeeded.
            if changed_days:
                preview=self.repo.put(request,result,draft_id,old['version'])
                result=preview['result']
            extracted['draft']={k:v for k,v in request.model_dump(mode='json').items() if k!='user_id'}
            response.update(status='preview_updated',message='Mình đã loại các điểm theo yêu cầu và giữ nguyên các điểm còn lại.',trip=result)
        elif old and scoped_days and not any(extracted['fields'].get(k) for k in ('add_text','remove_text','replacement_query')):
            from app.tools.tool_registry import ToolRegistry
            if body.expected_version is not None and old['version']!=body.expected_version:raise Conflict('Bản xem trước đã đổi')
            if global_changes:
                response.update(status='needs_clarification',message='Yêu cầu này thay đổi cả điều kiện chung và một ngày riêng. Bạn muốn áp dụng điều kiện mới cho toàn chuyến hay chỉ ngày đó?')
            elif len(scoped_days)!=1:
                response.update(status='needs_clarification',message='Mình hiện chỉnh từng ngày riêng để giữ nguyên phần còn lại. Bạn muốn chỉnh ngày nào trước?')
            else:
                day=int(next(iter(scoped_days)))
                if not 1<=day<=len(old['result']['days']):
                    response.update(status='needs_clarification',message='Ngày này nằm ngoài chuyến đi. Bạn chọn lại ngày cần chỉnh nhé.')
                else:
                    target=extracted['fields'].get('day_stop_limits',{}).get(str(day))
                    activities=old['result']['days'][day-1]['activities']
                    removable=sorted((a for a in activities if a['place_id'] not in old['request']['required_place_ids']),key=lambda a:(a['recommendation_score'],a['place_id']))
                    remove_count=max(0,len(activities)-target) if target is not None else 0
                    if remove_count>len(removable):
                        response.update(status='needs_clarification',message='Giới hạn này ít hơn số điểm bắt buộc trong ngày. Bạn muốn giữ giới hạn hay bỏ bớt điểm bắt buộc?')
                    else:
                        window=extracted['fields'].get('day_windows',{}).get(str(day))
                        edit=DayEdit(user_id=body.user_id,expected_version=old['version'],target_stops=target,window=window,remove_place_ids=[a['place_id'] for a in removable[:remove_count]])
                        changed=ToolRegistry(self.rec,body.user_id).execute('update_trip',{'draft_id':draft_id,'day':day,'edit':edit.model_dump(mode='json')})
                        response.update(status='preview_updated',message='Mình đã chỉnh riêng ngày '+str(day)+' và giữ nguyên các ngày còn lại.',trip=changed['result'])
        elif old and extracted['fields'].get('add_text'):
            import json
            from app.tools.tool_registry import ToolRegistry
            if body.expected_version is not None and old['version']!=body.expected_version:raise Conflict('Bản xem trước đã đổi')
            day=extracted['fields'].get('modification_day') or (1 if len(old['result']['days'])==1 else None)
            name=folded(extracted['fields']['add_text']).strip(' .,!?')
            candidates=[json.loads(row['data']) for row in self.rec.store.places()]
            candidates=[p for p in candidates if p['active'] and folded(p['city'])==folded(old['request']['city']) and folded(p['name'])==name]
            if day is None or not 1<=day<=len(old['result']['days']) or len(candidates)!=1:
                response.update(status='needs_clarification',message='Bạn nêu ngày trong chuyến đi và tên chính xác của một địa điểm để thêm nhé. Có thể tìm và chọn địa điểm ở phần lịch.')
            else:
                count=len(old['result']['days'][day-1]['activities'])
                edit=DayEdit(user_id=body.user_id,expected_version=old['version'],add_place_ids=[candidates[0]['place_id']],target_stops=min(30,count+1))
                changed=ToolRegistry(self.rec,body.user_id).execute('update_trip',{'draft_id':draft_id,'day':day,'edit':edit.model_dump(mode='json')})
                response.update(status='preview_updated',message='Đã thêm địa điểm và kiểm tra lại thời gian ngày '+str(day)+'. Chưa lưu thay đổi.',trip=changed['result'])
        elif regenerate:
            if body.expected_version is not None and old['version']!=body.expected_version:raise Conflict('Bản xem trước đã đổi')
            if extracted.get('unresolved_place_names'):
                response.update(status='needs_clarification',message='Bạn nêu rõ địa điểm bắt buộc: '+', '.join(extracted['unresolved_place_names']))
            else:
                request=TripRequest.model_validate({**extracted['draft'],'user_id':body.user_id})
                preview=self.create(request);conv['draft_plan_id']=preview['draft_id']
                response.update(status='preview_created',message=preview['result']['summary']+' Đây là bản xem trước mới; lịch đã lưu chưa thay đổi.',trip=preview['result'])
        elif old:
            if body.expected_version is not None and old['version']!=body.expected_version:raise Conflict('Bản xem trước đã đổi')
            fields=extracted['fields'];day=fields.get('modification_day');remove=folded(fields.get('remove_text') or '').strip(' .,!?')
            from app.modules.trip_planner.edit_references import find_targets
            matches=find_targets(remove,old['result']['days'],day)
            if len(matches)!=1:
                if remove:conv['pending_edit']={k:fields[k] for k in ('modification_day','remove_text','replacement_query') if fields.get(k) is not None}
                choices=[d for d in old['result']['days'] if day is None or d['day']==day]
                names='; '.join('Ngày '+str(d['day'])+': '+', '.join(a['name'] for a in d['activities'][:8]) for d in choices[:3])
                response.update(status='needs_clarification',message='Mình chưa xác định được duy nhất điểm cần sửa. Bạn chọn tên trong lịch nhé: '+names+'. Lịch hiện tại được giữ nguyên.')
            else:
                day,pid,_=matches[0]
                conv.pop('pending_edit',None)
                import json
                replacement=fields.get('replacement_query')
                named=[json.loads(r['data']) for r in self.rec.store.places()]
                named=[p for p in named if p['active'] and folded(p['city'])==folded(old['request']['city'])
                       and folded(p['name']).strip(' .,!')==folded(replacement or '').strip(' .,!')]
                if len(named)>1:
                    response.update(status='needs_clarification',message='Có nhiều địa điểm trùng tên thay thế. Bạn chọn ID địa điểm cụ thể trong phần chỉnh lịch nhé.')
                else:
                    from app.tools.tool_registry import ToolRegistry
                    edit=DayEdit(user_id=body.user_id,expected_version=old['version'],remove_place_ids=[pid],
                                 add_place_ids=[named[0]['place_id']] if named else [],replacement_query=None if named else replacement)
                    changed=ToolRegistry(self.rec,body.user_id).execute('update_trip',{'draft_id':draft_id,'day':day,'edit':edit.model_dump(mode='json')})
                    response.update(status='preview_updated',message='Đã tính lại ngày '+str(day)+'. Đây là bản xem trước; bấm Lưu khi bạn đồng ý.',trip=changed['result'])
        elif extracted['missing_fields'] or extracted.get('unresolved_place_names'):
            labels={'city':'thành phố','start_date':'ngày khởi hành','days':'số ngày'}
            message='Bạn bổ sung '+', '.join(labels[k] for k in extracted['missing_fields'])+' nhé.' if extracted['missing_fields'] else ''
            if extracted.get('unresolved_place_names'):message+=' Cần xác định rõ địa điểm: '+', '.join(extracted['unresolved_place_names'])
            response.update(status='needs_clarification',message=message)
        else:
            data={**extracted['draft'],'user_id':body.user_id}
            data.setdefault('routing_provider','configured')
            data.setdefault('allow_estimated_routes',False)
            request=TripRequest.model_validate(data)
            preview=self.create(request);conv['draft_plan_id']=preview['draft_id']
            response.update(status='preview_created',message=preview['result']['summary']+' Đây là bản xem trước, chưa lưu lịch trình.',trip=preview['result'])
        conv['draft']=extracted['draft']
        if response.get('trip'):
            trip=response['trip']
            if response['status']=='preview_created':
                response['message']=f"Mình đã xếp {len(trip['days'])} ngày ở {trip['city']}. Bạn xem lịch bên cạnh nhé; đây là bản xem trước, chưa lưu."
            conv['trip_summary']=[{'day':d['day'],'places':[a['name'][:70] for a in d['activities'][:4]],
                                  'total_places':len(d['activities'])} for d in trip['days'][:14]]
        conv['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':response['message']}])
        if understanding and understanding.answer and not understanding.ask_fields and response.get('trip'):
            response['message']=understanding.answer+' '+response['message']
            conv['messages'][-1]['text']=response['message']
        self.memory.save(body.user_id,conv)
        return response
