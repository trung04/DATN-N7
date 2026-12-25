"""Preview-only orchestration: real tools compute schedules, explicit backend save commits business data."""
import re
from app.modules.trip_planner.schemas import TripRequest,DayEdit
from app.modules.trip_planner.requirement_extractor import RequirementExtractor
from app.modules.trip_planner.itinerary_optimizer import PlanningEngine
from app.database.repositories.trip_draft_repository import TripDraftRepository
from app.memory.conversation_store import ConversationStore
from app.core.exceptions import Conflict,EditInfeasible,PlanningInfeasible
from app.modules.semantic_search.text_utils import folded
from app.modules.trip_planner.input_gate import (check_inputs,validated_followup,
    OPTIONAL_CHAT_FIELDS, acknowledge_supplied_fields, planning_defaults_note)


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
                places_by_id[pid]=p

        by_day={item.day:item for item in body.day_plans}
        def _hm(value):
            hh,mm=map(int,value.split(':'))
            return hh*60+mm
        def _fmt_hm(total_minutes):
            clamped=max(0,min(23*60+59,total_minutes))
            return f"{clamped//60:02d}:{clamped%60:02d}"
        win_start=_hm(body.daily_window.start)
        win_end=_hm(body.daily_window.end)
        for snap_day in body.day_plans:
            for raw_act in snap_day.activities:
                if raw_act.place_id not in places_by_id:
                    continue
                s_dt=datetime.fromisoformat(raw_act.start_time)
                e_dt=datetime.fromisoformat(raw_act.end_time)
                win_start=min(win_start,s_dt.hour*60+s_dt.minute)
                win_end=max(win_end,e_dt.hour*60+e_dt.minute)
        effective_window={'start':_fmt_hm(win_start),'end':_fmt_hm(max(win_end,win_start+30))}
        days_out=[]
        max_stops=3
        max_active=480
        total_places=0
        seen_ids=set()
        for day_idx in range(1,body.days+1):
            day_date=(body.start_date+timedelta(days=day_idx-1)).isoformat()
            snap_day=by_day.get(day_idx)
            acts=[]
            total_visit_minutes=0
            last_end=f"{day_date}T{effective_window['start']}:00+07:00"
            for raw_act in (snap_day.activities if snap_day else []):
                place=places_by_id.get(raw_act.place_id)
                if not place or place['place_id'] in seen_ids:
                    continue
                seen_ids.add(place['place_id'])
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
            end_dt_day=datetime.fromisoformat(last_end)
            active_minutes=max(0,(end_dt_day.hour*60+end_dt_day.minute)-_hm(effective_window['start']))
            max_active=max(max_active,active_minutes)
            max_stops=max(max_stops,len(acts))
            total_places+=len(acts)
            days_out.append({
                'day':day_idx,
                'date':day_date,
                'window':effective_window,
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
            'daily_window':effective_window,
            'stops_per_day':min(30,max_stops),
            'max_daily_activity_minutes':min(1440,max_active),
            'routing_provider':body.routing_provider,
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
    def chat(self,body,understanding=None,strict_fields_override=False,extraction_message=None):
        from app.tools.tool_registry import ToolRegistry
        conv=self.memory.get(body.conversation_id,body.user_id)
        if body.draft_id and conv.get('draft_plan_id') and body.draft_id!=conv['draft_plan_id']:
            return {'conversation_id':conv['conversation_id'],'status':'needs_clarification','message':'Bản lịch gửi lên khác với lịch đang mở trong cuộc trò chuyện. Bạn mở lại đúng bản lịch muốn sửa nhé.','trip':None}
        draft_id=body.draft_id or conv.get('draft_plan_id')
        old=self.repo.get(draft_id,body.user_id) if draft_id else None
        from app.modules.trip_planner.edit_references import readonly_edit_request
        if old and readonly_edit_request(body.message) and not strict_fields_override:
            return {'conversation_id':conv['conversation_id'],'status':'preview_viewed','trip':old['result'],
                    'message':'Mình giữ nguyên lịch để cùng bạn tham khảo phương án; chưa áp dụng thay đổi.'}
        # Form snapshots seed missing values only. Repeated frontend defaults must
        # never overwrite requirements collected in this conversation.
        context={**body.context,**(old['request'] if old else {}),**conv.get('draft',{})}
        if old and not strict_fields_override:
            # A rejected edit never becomes the requirements of the active plan.
            context={**body.context,**conv.get('draft',{}),**old['request']}
        context.pop('user_id',None)
        calendar_context={**context,'pending_fields':conv.get('pending_fields',[]),**({'pending_start_date':conv['pending_start_date']} if conv.get('pending_start_date') else {})}
        overrides=understanding.fields.model_dump(mode='json',exclude_none=True) if understanding else None
        if old and (overrides or {}).get('travel_pace') and not any((overrides or {}).get(k) for k in ('remove_text','add_text','replacement_query')):
            # A new trip-wide pace request supersedes an unresolved venue edit.
            conv.pop('pending_edit',None)
        if conv.get('pending_fields')==['duration_focus'] and 'duration_focus' not in (overrides or {}):
            text=folded(body.message)
            matched=[p for p in context.get('preferences',[]) if folded(p) in text]
            automatic=text in ('khong','khong co') or any(s in text for s in ('tu phan bo','mac dinh','khong uu tien','bo qua','tuy ban'))
            if automatic or matched:
                overrides={**(overrides or {}),'duration_focus':[] if automatic else matched,'preferences':context.get('preferences',[])}
        extracted=RequirementExtractor(self.rec.store).extract(extraction_message or body.message,calendar_context,body.use_llm,fields_override=overrides,strict_fields_override=strict_fields_override)
        acknowledge_supplied_fields(conv, extracted['fields'])
        recovered_edit=False
        if old:
            from app.modules.trip_planner.edit_references import resolve_fields,find_targets
            pending=conv.get('pending_edit')
            if pending and pending.get('_anchor') and pending['_anchor']!={'draft_id':draft_id,'version':old['version']}:
                conv.pop('pending_edit',None)
                if not any(extracted['fields'].get(k) for k in ('remove_text','add_text','replacement_query')):
                    self.memory.save(body.user_id,conv)
                    return {'conversation_id':conv['conversation_id'],'status':'needs_clarification','trip':old['result'],
                            'message':'Lịch đã thay đổi từ lúc thao tác này được hỏi. Bạn muốn sửa điểm nào trên bản lịch hiện tại?'}
            fields,pending=resolve_fields(body.message,extracted['fields'],conv.get('pending_edit'),old['result']['days'],authoritative=strict_fields_override)
            departure_change=bool(fields.get('start_date') and re.search(r'\b(?:khoi hanh|xuat phat|bat dau)\b',folded(body.message)))
            if departure_change and not any(fields.get(k) for k in ('remove_text','add_text','replacement_query','day_windows','day_stop_limits')):
                # A new departure date is a whole-trip update, not a reference to an old day.
                fields.pop('modification_day',None);fields.pop('_reference_issue',None)
            if any(fields.get(k) for k in ('remove_text','add_text','replacement_query')) and 'preferences' not in (overrides or {}):
                # Mentioning a beach/cafe as an edit target is not a new user taste.
                fields.pop('preferences',None)
                if 'preferences' in context:extracted['draft']['preferences']=context['preferences']
                if 'query' in context:extracted['draft']['query']=context['query']
                else:extracted['draft'].pop('query',None)
            local_edit=any(fields.get(k) for k in ('remove_text','add_text','replacement_query','day_windows','day_stop_limits')) or getattr(body,'intent',None)=='replanning'
            if local_edit and fields.get('_reference_issue'):
                message='Bạn chọn một ngày trong lịch hiện tại để chỉnh nhé.' if fields['_reference_issue']=='date_outside_plan' else 'Mình sẽ chỉnh từng ngày để tránh thay đổi một phần. Bạn muốn sửa ngày nào trước?'
                return {'conversation_id':conv['conversation_id'],'status':'needs_clarification','trip':old['result'],'message':message}
            # A calendar label identifying a day is not a new departure date.
            if fields.get('modification_day') and not re.search(r'\b(?:khoi hanh|xuat phat|bat dau)\b',folded(body.message)):
                fields.pop('start_date',None)
                if context.get('start_date'):extracted['draft']['start_date']=context['start_date']
            day=fields.get('modification_day')
            if day is not None:
                if fields.get('daily_window'):
                    fields['day_windows']={**fields.get('day_windows',{}),str(day):fields.pop('daily_window')}
                    extracted['draft']['daily_window']=context['daily_window']
                    extracted['draft']['day_windows']={**context.get('day_windows',{}),**fields['day_windows']}
                if fields.get('stops_per_day') is not None:
                    fields['day_stop_limits']={**fields.get('day_stop_limits',{}),str(day):fields.pop('stops_per_day')}
                    extracted['draft']['stops_per_day']=context['stops_per_day']
                    extracted['draft']['day_stop_limits']={**context.get('day_stop_limits',{}),**fields['day_stop_limits']}
                    extracted['draft']['fill_day']=context.get('fill_day',False)
            extracted['fields']=fields
            if pending is None:conv.pop('pending_edit',None)
            if fields.get('duration_focus') is not None:
                extracted['draft']['duration_focus']=fields['duration_focus']
                extracted['draft']['visit_duration_mode']='adaptive'
            recovered_edit=len(find_targets(fields.get('remove_text'),old['result']['days'],fields.get('modification_day')))==1
        response={'conversation_id':conv['conversation_id'],'trip':None,'extraction':extracted,'preview_only':True}
        from app.modules.trip_planner.temporal_requirements import temporal_evidence
        calendar=temporal_evidence(extraction_message or body.message,context=calendar_context)
        if calendar['partial_date']:
            partial=calendar['partial_date'];conv['pending_start_date']=partial
            conv['pending_fields']=['start_date']
            conv['draft']=extracted['draft']
            if not partial.get('month'):
                message=f"Bạn muốn khởi hành ngày {partial['day']} tháng nào"+('?' if partial.get('year') else ', năm nào?')
            else:message=f"Bạn muốn khởi hành ngày {partial['day']:02d}/{partial['month']:02d} năm nào?"
            conv['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':message}])
            self.memory.save(body.user_id,conv)
            return {**response,'status':'needs_clarification','message':message}
        if calendar['start_date']:conv.pop('pending_start_date',None)
        if extracted.get('meal_time_to_clarify'):
            meal={'lunch':'ăn trưa','dinner':'ăn tối','unspecified':'ăn trưa hay ăn tối'}[extracted['meal_time_to_clarify']]
            message=f'Bạn muốn đổi giờ {meal} sang lúc mấy giờ? Mình giữ nguyên khung giờ tham quan và các thông tin đã có.'
            conv['draft']=context
            conv['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':message}])
            self.memory.save(body.user_id,conv)
            return {**response,'status':'needs_clarification','message':message,'trip':old['result'] if old else None}
        if extracted['draft'].get('unresolved_constraints'):
            message=check_inputs(body.message,extracted['draft'],conv)
            conv['draft']={k:v for k,v in old['request'].items() if k!='user_id'} if old else extracted['draft']
            conv['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':message}])
            self.memory.save(body.user_id,conv)
            return {**response,'status':'needs_clarification','message':message,'unsupported_constraints':extracted['draft']['unresolved_constraints']}
        from app.modules.trip_planner.time_parser import parse_daily_window
        recovered_window=bool(understanding and understanding.ask_fields==['daily_window'] and parse_daily_window(body.message))
        supplied_answers=bool(understanding and understanding.ask_fields and (
            all(extracted['fields'].get(key) is not None for key in understanding.ask_fields)
            or conv.get('pending_fields') and set(understanding.ask_fields).isdisjoint(conv['pending_fields'])
            and all(extracted['draft'].get(key) is not None for key in understanding.ask_fields)))
        optional_followup=bool(understanding and understanding.ask_fields and
            set(understanding.ask_fields)<=OPTIONAL_CHAT_FIELDS)
        if understanding and understanding.clarification_required and not optional_followup and not recovered_window and not supplied_answers and not recovered_edit:
            conv['draft']=extracted['draft']
            question=check_inputs(body.message,extracted['draft'],conv) if not old or getattr(body,'intent',None)=='trip_planning' else None
            if not question:conv['pending_fields']=understanding.ask_fields
            message=validated_followup(understanding,conv.get('pending_fields',[]),question or 'Bạn làm rõ yêu cầu này giúp mình nhé?')
            conv['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':message}])
            self.memory.save(body.user_id,conv)
            return {**response,'status':'needs_clarification','message':message}
        if not old or getattr(body,"intent",None)=="trip_planning":
            clarification=check_inputs(body.message,extracted['draft'],conv)
            if clarification:
                if understanding and understanding.ask_fields and 'may bay' not in folded(body.message):
                    clarification=validated_followup(understanding,conv.get('pending_fields',[]),clarification)
                response.update(status='needs_clarification',message=clarification)
                conv['draft']=extracted['draft']
                conv['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':clarification}])
                self.memory.save(body.user_id,conv)
                return response
        # The extractor reports the strict engine contract; chat may supply
        # disclosed defaults after validating destination and duration.
        extracted['missing_fields']=[k for k in extracted['missing_fields'] if not extracted['draft'].get(k)]
        extracted['needs_clarification']=bool(extracted['missing_fields'] or extracted.get('unresolved_place_names'))
        if not old:
            # Confirmed requirements survive a routing/provider failure. No plan
            # is created here and no existing itinerary is changed.
            conv['draft']=extracted['draft']
            conv['pending_fields']=[]
            self.memory.save(body.user_id,conv)
        regenerate=bool(old and getattr(body,'intent',None)=='trip_planning' and not any(extracted['fields'].get(k) for k in ('remove_text','replacement_query','add_text')))
        scoped_days=set(extracted['fields'].get('day_windows',{}))|set(extracted['fields'].get('day_stop_limits',{}))
        global_changes=[k for k,v in extracted['fields'].items() if k in TripRequest.model_fields and k not in ('day_windows','day_stop_limits') and v!=context.get(k)]
        if old and extracted['fields'].get('modification_day') and extracted['fields'].get('transport') not in (None,context.get('transport')):
            return {**response,'status':'needs_clarification','trip':old['result'],'message':'Bạn muốn đổi phương tiện cho cả chuyến hay chỉ ngày này? Hiện mình chưa hỗ trợ phương tiện khác nhau theo từng ngày; lịch được giữ nguyên.'}
        if old and global_changes and any(extracted['fields'].get(k) for k in ('remove_text','add_text','replacement_query')):
            return {**response,'status':'needs_clarification','trip':old['result'],'message':'Yêu cầu có cả thay đổi điều kiện chung và sửa địa điểm. Bạn muốn thực hiện phần nào trước? Lịch hiện tại được giữ nguyên.'}
        focus_targets=[]
        if old and extracted['fields'].get('duration_focus'):
            from app.modules.trip_planner.edit_references import find_targets
            focus_targets=find_targets(extracted['fields']['duration_focus'][0],old['result']['days'],extracted['fields'].get('modification_day'))
        if old and len(focus_targets)==1 and not any(extracted['fields'].get(k) for k in ('add_text','remove_text','replacement_query')):
            from app.tools.tool_registry import ToolRegistry
            if body.expected_version is not None and old['version']!=body.expected_version:raise Conflict('Bản xem trước đã đổi')
            target_day=focus_targets[0][0]
            edit=DayEdit(user_id=body.user_id,expected_version=old['version'],duration_focus=[focus_targets[0][2]])
            changed=ToolRegistry(self.rec,body.user_id).execute('modify_itinerary',{'draft_id':draft_id,'day':target_day,'edit':edit.model_dump(mode='json')})
            response.update(status='preview_updated',message='Mình đã phân bổ lại thời gian ngày '+str(target_day)+' theo ưu tiên mới; giữ nguyên các ngày khác.',trip=changed['result'])
        elif old and extracted['fields'].get('excluded_preferences') and not any(extracted['fields'].get(k) for k in ('add_text','remove_text','replacement_query')):
            import json
            if body.expected_version is not None and old['version']!=body.expected_version:raise Conflict('Bản xem trước đã đổi')
            request=TripRequest.model_validate(old['request'])
            request.excluded_preferences=extracted['draft']['excluded_preferences']
            result=old['result']
            places={r['id']:json.loads(r['data']) for r in self.rec.store.places()}
            for pid in request.required_place_ids:
                place=places.get(pid,{})
                content=folded(' '.join(str(place.get(k) or '') for k in ('name','description','tags','categories','travel_styles')))
                if any(re.search(r'\b'+re.escape(folded(t))+r'\b',content) for t in request.excluded_preferences):
                    return {**response,'status':'needs_clarification','trip':old['result'],
                            'message':'Điều kiện loại trừ mới mâu thuẫn với một địa điểm bắt buộc. Bạn muốn giữ điểm bắt buộc hay bỏ điều kiện đó? Lịch hiện tại được giữ nguyên.'}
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
                        keep_all=bool(re.search(r'\b(giu nguyen|giu lai|giu|khong bo|khong bot|khong loai)\b.{0,60}\b(tat ca|toan bo|moi|cac diem|cac dia diem)\b',folded(body.message)))
                        edit.allow_optional_removal=bool(window and not keep_all)
                        changed=ToolRegistry(self.rec,body.user_id).execute('modify_itinerary',{'draft_id':draft_id,'day':day,'edit':edit.model_dump(mode='json')})
                        response.update(status='preview_updated',message='Mình đã chỉnh riêng ngày '+str(day)+' và giữ nguyên các ngày còn lại.',trip=changed['result'])
                        omitted=changed['result'].get('last_edit',{}).get('omitted_optional_places',[])
                        if omitted:response['message']+=' Để vừa khung giờ mới, mình đã bỏ các điểm tùy chọn: '+', '.join(omitted)+'. Các điểm bắt buộc vẫn được giữ.'
        elif old and extracted['fields'].get('add_text'):
            import json
            from app.tools.tool_registry import ToolRegistry
            if body.expected_version is not None and old['version']!=body.expected_version:raise Conflict('Bản xem trước đã đổi')
            day=extracted['fields'].get('modification_day') or (1 if len(old['result']['days'])==1 else None)
            name=folded(extracted['fields']['add_text']).strip(' .,!?')
            candidates=[json.loads(row['data']) for row in self.rec.store.places()]
            candidates=[p for p in candidates if p['active'] and folded(p['city'])==folded(old['request']['city']) and folded(p['name'])==name]
            if day is None or not 1<=day<=len(old['result']['days']) or len(candidates)!=1:
                conv['pending_edit']={k:v for k,v in extracted['fields'].items() if k in ('modification_day','add_text','remove_text','replacement_query') and v is not None}
                conv['pending_edit']['_anchor']={'draft_id':draft_id,'version':old['version']}
                response.update(status='needs_clarification',message='Bạn nêu ngày trong chuyến đi và tên chính xác của một địa điểm để thêm nhé. Có thể tìm và chọn địa điểm ở phần lịch.')
            else:
                duplicate=next((d['day'] for d in old['result']['days'] if any(a['place_id']==candidates[0]['place_id'] for a in d['activities'])),None)
                if duplicate is not None:
                    return {**response,'status':'needs_clarification','trip':old['result'],'message':'Địa điểm này đã có trong ngày '+str(duplicate)+'. Bạn muốn giữ nguyên hay đề xuất chuyển ngày? Mình chưa thay đổi lịch.'}
                remove=[]
                if extracted['fields'].get('remove_text'):
                    from app.modules.trip_planner.edit_references import find_targets
                    targets=find_targets(extracted['fields']['remove_text'],old['result']['days'],day)
                    if len(targets)!=1:
                        return {**response,'status':'needs_clarification','trip':old['result'],'message':'Bạn xác định rõ điểm cần thay trong ngày này nhé; mình chưa thêm hoặc bỏ điểm nào.'}
                    remove=[targets[0][1]]
                count=len(old['result']['days'][day-1]['activities'])
                edit=DayEdit(user_id=body.user_id,expected_version=old['version'],remove_place_ids=remove,add_place_ids=[candidates[0]['place_id']],target_stops=min(30,count+1-len(remove)))
                changed=ToolRegistry(self.rec,body.user_id).execute('modify_itinerary',{'draft_id':draft_id,'day':day,'edit':edit.model_dump(mode='json')})
                response.update(status='preview_updated',message='Đã thêm địa điểm và kiểm tra lại thời gian ngày '+str(day)+'.',trip=changed['result'])
        elif regenerate:
            if body.expected_version is not None and old['version']!=body.expected_version:raise Conflict('Bản xem trước đã đổi')
            if extracted.get('unresolved_place_names'):
                response.update(status='needs_clarification',message='Bạn nêu rõ địa điểm bắt buộc: '+', '.join(extracted['unresolved_place_names']))
            else:
                request=TripRequest.model_validate({**extracted['draft'],'user_id':body.user_id})
                if extracted['fields'].get('travel_pace') in ('relaxed','balanced','explore'):
                    request.day_activity_limits={}
                    request.rebalance_visit_durations=True
                    request.optional_place_ids=list(dict.fromkeys([*request.optional_place_ids,*[a['place_id'] for d in old['result']['days'] for a in d['activities']]]))[:80]
                    from app.modules.trip_planner.output_validation import assert_plan_valid
                    from app.modules.trip_planner.schemas import TimeWindow,minutes
                    original_window=request.daily_window
                    alternatives=[request]
                    automatic_window=(conv.get('planning_assumptions',{}).get('daily_window')==original_window.model_dump() and not request.day_windows)
                    if automatic_window and request.required_place_ids:
                        for extra in (60,120):
                            end=min(22*60,minutes(original_window.end)+extra)
                            if end>minutes(original_window.end):
                                flexible=request.model_copy(deep=True)
                                flexible.daily_window=TimeWindow(start=original_window.start,end=f'{end//60:02d}:{end%60:02d}')
                                alternatives.append(flexible)
                    failure=None
                    for proposed_request in alternatives:
                        try:
                            result=ToolRegistry(self.rec,body.user_id).execute('optimize_trip',{'request':proposed_request.model_dump(mode='json')})
                            assert_plan_valid(self.rec.store,proposed_request,result)
                            request=proposed_request
                            break
                        except PlanningInfeasible as exc:failure=exc
                    else:raise failure
                    result['last_edit']={'pace_change':{'from':old['request'].get('travel_pace'),'to':request.travel_pace}}
                    preview=self.repo.put(request,result,draft_id,old['version'])
                    if request.daily_window!=original_window:
                        conv['planning_assumptions']['daily_window']=request.daily_window.model_dump()
                    conv.pop('edit_proposal',None)
                    label={'relaxed':'Thư thả','balanced':'Cân bằng','explore':'Khám phá tối đa'}[request.travel_pace]
                    from app.modules.trip_planner.travel_pace import PACE_STOPS
                    low,high=PACE_STOPS[request.travel_pace]
                    response.update(status='preview_updated',message=f'Mình đã đổi nhịp độ chuyến đi sang {label}, mục tiêu {low}–{high} điểm/ngày và tối đa {request.max_daily_activity_minutes//60} giờ hoạt động mỗi ngày, trong khung {request.daily_window.start}–{request.daily_window.end}. Bạn vẫn có thể thêm hoặc bớt điểm. Điểm đến, số ngày và các yêu cầu đã chốt được giữ nguyên.',trip=preview['result'])
                    if request.daily_window!=original_window:
                        response['message']+=f' Mình đã nới giờ kết thúc mặc định từ {original_window.end} đến {request.daily_window.end} để giữ điểm bắt buộc; không tăng giới hạn giờ hoạt động của nhịp độ mới.'
                else:
                    preview=ToolRegistry(self.rec,body.user_id).execute('create_itinerary',{'request':request.model_dump(mode='json')});conv['draft_plan_id']=preview['draft_id']
                    response.update(status='preview_created',message=preview['result']['summary']+' Đây là bản xem trước mới; lịch đã lưu chưa thay đổi.',trip=preview['result'])
        elif old:
            if body.expected_version is not None and old['version']!=body.expected_version:raise Conflict('Bản xem trước đã đổi')
            fields=extracted['fields'];day=fields.get('modification_day');remove=folded(fields.get('remove_text') or '').strip(' .,!?')
            from app.modules.trip_planner.edit_references import find_targets
            matches=find_targets(remove,old['result']['days'],day)
            if len(matches)!=1:
                if remove:conv['pending_edit']={k:fields[k] for k in ('modification_day','remove_text','replacement_query','replacement_count') if fields.get(k) is not None}
                if conv.get('pending_edit'):conv['pending_edit']['_anchor']={'draft_id':draft_id,'version':old['version']}
                choices=[d for d in old['result']['days'] if day is None or d['day']==day]
                names='; '.join('Ngày '+str(d['day'])+': '+', '.join(a['name'] for a in d['activities'][:8]) for d in choices[:3])
                response.update(status='needs_clarification',message='Mình chưa xác định được duy nhất điểm cần sửa. Bạn chọn tên trong lịch nhé: '+names+'. Lịch hiện tại được giữ nguyên.')
            else:
                day,pid,_=matches[0]
                conv.pop('pending_edit',None)
                import json
                replacement=fields.get('replacement_query')
                named=[]
                if replacement:
                    key=folded(replacement).strip(' .,!') or replacement.casefold().strip()
                    named=[json.loads(r['data']) for r in self.rec.store.places()]
                    named=[p for p in named if p['active'] and folded(p['city'])==folded(old['request']['city'])
                           and (folded(p['name']).strip(' .,!') or p['name'].casefold().strip())==key]
                if len(named)>1:
                    response.update(status='needs_clarification',message='Có nhiều địa điểm trùng tên thay thế. Bạn chọn ID địa điểm cụ thể trong phần chỉnh lịch nhé.')
                elif named and any(a['place_id']==named[0]['place_id'] for d in old['result']['days'] for a in d['activities']):
                    response.update(status='needs_clarification',message='Điểm thay thế đã có trong lịch. Bạn muốn chọn một điểm khác hay chỉ bỏ điểm cũ? Mình chưa thay đổi lịch.')
                else:
                    from app.tools.tool_registry import ToolRegistry
                    edit=DayEdit(user_id=body.user_id,expected_version=old['version'],remove_place_ids=[pid],
                                 replacement_count=fields.get('replacement_count'),
                                 add_place_ids=[named[0]['place_id']] if named else [],replacement_query=None if named else replacement)
                    registry=ToolRegistry(self.rec,body.user_id)
                    try:
                        changed=registry.execute('modify_itinerary',{'draft_id':draft_id,'day':day,'edit':edit.model_dump(mode='json')})
                    except EditInfeasible:
                        from app.workflows.addition_proposal import window_locked
                        from app.modules.trip_planner.schemas import TimeWindow,minutes
                        if window_locked(body.message):raise
                        old_request=TripRequest.model_validate(old['request'])
                        window=old_request.day_windows.get(day,old_request.daily_window)
                        changed=None
                        for extra in (60,120):
                            end=min(22*60,minutes(window.end)+extra)
                            if end<=minutes(window.end):continue
                            retry=edit.model_copy(update={'window':TimeWindow(start=window.start,end=f'{end//60:02d}:{end%60:02d}')})
                            try:
                                changed=registry.execute('modify_itinerary',{'draft_id':draft_id,'day':day,'edit':retry.model_dump(mode='json')})
                                break
                            except EditInfeasible:continue
                        if changed is None:raise
                    response.update(status='preview_updated',message='Đã tính lại ngày '+str(day)+'. Đây là bản xem trước; bấm Lưu khi bạn đồng ý.',trip=changed['result'])
        elif extracted['missing_fields'] or extracted.get('unresolved_place_names'):
            labels={'city':'thành phố','start_date':'ngày khởi hành','days':'số ngày'}
            message='Bạn bổ sung '+', '.join(labels[k] for k in extracted['missing_fields'])+' nhé.' if extracted['missing_fields'] else ''
            if extracted.get('unresolved_place_names'):message+=' Cần xác định rõ địa điểm: '+', '.join(extracted['unresolved_place_names'])
            response.update(status='needs_clarification',message=message)
        else:
            data={**extracted['draft'],'user_id':body.user_id}
            data.setdefault('routing_provider',body.routing_provider if body.routing_provider!='configured' else 'configured');data.setdefault('allow_estimated_routes',False)
            
            request=TripRequest.model_validate(data)
            # là nơi workflow chuyển từ giai đoạn thu thập yêu cầu sang giai đoạn thực thi thuật thự thi thuật toán lập lịch trình 
            preview=ToolRegistry(self.rec,body.user_id).execute('create_itinerary',{'request':request.model_dump(mode='json')});conv['draft_plan_id']=preview['draft_id']
            response.update(status='preview_created',message=preview['result']['summary'],trip=preview['result'])
        if old and response.get('status')=='preview_updated':
            canonical=self.repo.get(draft_id,body.user_id)
            extracted['draft']={k:v for k,v in canonical['request'].items() if k!='user_id'}
            conv.pop('pending_edit',None)
        elif old and response.get('status')=='needs_clarification':
            extracted['draft']={k:v for k,v in old['request'].items() if k!='user_id'}
        conv['draft']=extracted['draft']
        if response.get('trip'):
            trip=response['trip']
            if response['status']=='preview_created':
                from app.modules.trip_planner.plan_message import plan_message
                response['message']=plan_message(trip)
            conv['trip_summary']=[{'day':d['day'],'places':[a['name'][:70] for a in d['activities'][:4]],
                                  'total_places':len(d['activities'])} for d in trip['days'][:14]]
            response['planning_assumptions']=dict(conv.get('planning_assumptions',{}))
        conv['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':response['message']}])
        self.memory.save(body.user_id,conv)
        return response
