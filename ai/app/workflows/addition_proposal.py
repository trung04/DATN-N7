"""Find a feasible addition without writing the itinerary; confirmation uses normal edit tools."""
import json
from datetime import datetime, timezone
from app.core.exceptions import PlanningInfeasible,NotFound
from app.database.repositories.trip_draft_repository import TripDraftRepository
from app.memory.conversation_store import ConversationStore
from app.modules.recommendation.schemas import RecommendationRequest
from app.modules.semantic_search.schemas import PlaceSearchRequest
from app.modules.semantic_search.text_search import interpret
from app.modules.trip_planner.schemas import DayEdit, TripRequest
from app.modules.trip_planner.itinerary_optimizer import PlanningEngine
from app.modules.trip_planner.output_validation import assert_plan_valid
from app.tools.tool_registry import ToolRegistry


def explicit_window(conversation,request,day=None):
    """Unknown legacy provenance is treated as confirmed, never silently relaxed."""
    return (day in request.day_windows if day is not None else bool(request.day_windows)) or 'daily_window' not in conversation.get('planning_assumptions',{})


def addition_request(request,query):
    import re
    topic=re.sub(r'^(?:một\s+)?(?:điểm tham quan|quán ăn)\s+(?:về\s+)?','',query,flags=re.I).strip() or query
    updated=request.model_copy(deep=True)
    updated.preferences=list(dict.fromkeys([*(request.preferences or []),topic]))[:30]
    return updated


def _stage(conversation,old,draft_id,query,request,trial,pid,day,rebuild=False,rec=None):
    from app.modules.trip_planner.schemas import minutes
    if rec is not None and hasattr(rec.store,'place_display_metadata'):
        activities=[a for d in trial['days'] for a in d['activities']]
        metadata=rec.store.place_display_metadata([a['place_id'] for a in activities])
        for a in activities:a.update({k:v for k,v in metadata.get(a['place_id'],{}).items() if v is not None})
    activity=next(a for d in trial['days'] for a in d['activities'] if a['place_id']==pid)
    if activity.get('place_type')=='Hotel':
        trial['warnings']=list(dict.fromkeys([*trial.get('warnings',[]),'Khách sạn được thêm theo lựa chọn người dùng làm điểm dừng đầu ngày, chưa phải xác nhận đặt phòng hoặc giờ nhận phòng. Thời gian dừng 30 phút là ước tính, có thể điều chỉnh.']))
    before={a['place_id']:a for d in old['result']['days'] for a in d['activities']}
    after={a['place_id']:a for d in trial['days'] for a in d['activities']}
    removed=[a['name'] for key,a in before.items() if key not in after]
    shortened=sum(max(0,before[key]['duration_minutes']-a['duration_minutes']) for key,a in after.items() if key in before and 'duration_minutes' in before[key])
    old_request=TripRequest.model_validate(old['request'])
    old_window=old_request.day_windows.get(day,old_request.daily_window)
    new_window=request.day_windows.get(day,request.daily_window)
    extra=max(0,minutes(new_window.end)-minutes(old_window.end))
    window_change=(f'Đã mở rộng khung giờ ngày {day} từ {old_window.start}–{old_window.end} thành {new_window.start}–{new_window.end} để thêm địa điểm.' if extra else '')
    budget_notice=(f'Đã nới nhịp độ riêng ngày {day} từ {old_request.activity_limit(day)} lên {request.activity_limit(day)} phút hoạt động để giữ các điểm cũ.' if request.activity_limit(day)>old_request.activity_limit(day) and day in request.day_activity_limits else '')
    window_change=' '.join(part for part in (window_change,budget_notice) if part)
    if window_change:trial['warnings']=list(dict.fromkeys([*trial.get('warnings',[]),window_change]))
    conversation['edit_proposal']={'kind':'experience_rebuild' if rebuild else 'addition','draft_id':draft_id,
        'version':old['version'],'day':day,'old_name':'','new_name':activity['name'],'query':query,
        'request':request.model_dump(mode='json'),'result':trial,'window_change':window_change,'removed_places':removed,'created_at':datetime.now(timezone.utc).isoformat()}
    message=(f"Mình đề xuất sắp xếp lại lịch theo sở thích đã có và trải nghiệm mới, có {activity['name']}. " if rebuild else
             f"Mình đề xuất thêm {activity['name']} vào ngày {day}, giữ các điểm đang có. ")
    if removed:message+='Các điểm được thay trong phương án: '+', '.join(removed[:5])+('…' if len(removed)>5 else '')+'. '
    if shortened:message+=f'Thời gian ở các điểm cũ giảm tổng cộng {shortened} phút; không giảm thời lượng bạn đã chỉ định. '
    if budget_notice:message+=budget_notice+' '
    message+=(f'Khung giờ ngày {day} dự kiến mở rộng từ {old_window.start}–{old_window.end} thành {new_window.start}–{new_window.end}. ' if extra else 'Phương án nằm trong khung giờ hiện tại. ')
    return {'status':'proposal_ready','intent':'view_trip','message':message+'Lịch hiện tại chưa thay đổi. Bạn chọn Áp dụng phương án nếu đồng ý nhé.'}


def _extend_window(request,day,extra_minutes=120):
    """Bounded extension for additions; preserve start, explicit activity caps and breaks."""
    from app.modules.trip_planner.schemas import TimeWindow,minutes
    window=request.day_windows.get(day,request.daily_window)
    if minutes(window.end)>=22*60:return None
    updated=request.model_copy(deep=True)
    end=min(22*60,minutes(window.end)+extra_minutes)
    updated.day_windows[day]=TimeWindow(start=window.start,end=f'{end//60:02d}:{end%60:02d}')
    if updated.activity_budget_mode=='auto':
        rest=sum(max(0,min(end,minutes(b.end))-max(minutes(window.start),minutes(b.start))) for b in updated.breaks)
        updated.max_daily_activity_minutes=max(updated.max_daily_activity_minutes,end-minutes(window.start)-rest)
    return updated


def window_locked(message):
    import re
    from app.modules.semantic_search.text_utils import folded
    return bool(re.search(r'\b(?:giu nguyen|khong (?:doi|thay doi|mo rong)|dung (?:doi|thay doi|mo rong))\s+(?:cac\s+)?(?:khung gio|gio tham quan|gio ket thuc|thoi gian di choi)\b',folded(message)))


def _relax_pace_budget(request,day,conversation,message):
    """Pace presets are soft; numeric activity limits and locked hours are not."""
    import re
    from app.modules.semantic_search.text_utils import folded
    from app.modules.trip_planner.travel_pace import PACE_MINUTES
    from app.modules.trip_planner.schemas import minutes
    if window_locked(message) or request.max_daily_activity_minutes!=PACE_MINUTES.get(request.travel_pace):return None
    history=' '.join(m.get('text','') for m in conversation.get('messages',[]) if m.get('role')=='user')+' '+message
    text=folded(history)
    if re.search(r'\b(?:toi da|khong qua|gioi han)\s+\d+\s*(?:gio|tieng|phut|h)\b|\b\d+\s*(?:gio|tieng|phut)\s+(?:hoat dong|tham quan)\b|\b(?:hoat dong|tham quan)\s+(?:khoang\s+)?\d+\s*(?:gio|tieng|phut)\b',text):return None
    window=request.day_windows.get(day,request.daily_window)
    begin,end=minutes(window.start),minutes(window.end)
    rest=sum(max(0,min(end,minutes(b.end))-max(begin,minutes(b.start))) for b in request.breaks)
    limit=end-begin-rest
    if limit<=request.activity_limit(day):return None
    updated=request.model_copy(deep=True)
    updated.day_activity_limits[day]=limit
    return updated


def propose_addition(rec, body, conversation, fields):
    from app.modules.trip_planner.requirement_extractor import RequirementFields
    from app.tools.addition_contract import normalize_addition
    fields=RequirementFields.model_validate(normalize_addition(fields)).model_dump(mode='json',exclude_none=True)
    draft_id = body.draft_id or conversation.get('draft_plan_id')
    old = TripDraftRepository(rec.store).get(draft_id, body.user_id)
    if body.expected_version is not None and body.expected_version != old['version']:
        return {'status': 'needs_clarification', 'message': 'Lịch vừa có thay đổi. Bạn mở bản mới nhất rồi mình tìm phương án bổ sung nhé.'}
    query = (fields.get('add_text') or '').strip()
    if not query:return {'status':'needs_clarification','message':'Bạn muốn thêm địa điểm nào hoặc trải nghiệm gì? Lịch hiện tại được giữ nguyên.'}
    request = TripRequest.model_validate(old['request'])
    changed = [key for key in TripRequest.model_fields if key!='preferences'
               if fields.get(key) is not None and fields[key] != request.model_dump(mode='json').get(key)]
    if changed or fields.get('unresolved_constraints') or fields.get('clear_fields') or fields.get('resolved_constraints'):
        return {'status': 'needs_clarification', 'message': 'Bạn có bổ sung điều kiện khác cho chuyến đi. Mình cần làm rõ điều kiện đó trước khi đề xuất thêm điểm; lịch hiện tại được giữ nguyên.'}
    days = old['result']['days']
    chosen_day = fields.get('modification_day')
    if chosen_day is not None and chosen_day not in {d['day'] for d in days}:
        return {'status': 'needs_clarification', 'message': 'Ngày bạn chọn chưa có trong lịch. Bạn muốn bổ sung vào ngày nào?'}
    conversation.pop('edit_proposal', None)
    ConversationStore(rec.store).save(body.user_id, conversation)
    before = {a['place_id'] for d in days for a in d['activities']}
    named=fields.get('addition_place_name')
    selected_id=fields.get('addition_place_id')
    from app.modules.semantic_search.text_utils import folded
    selected=None
    if selected_id:
        selected=json.loads(rec.store.place(selected_id)['data'])
        if (not selected.get('active') or folded(selected['city'])!=folded(request.city)
                or (selected['place_type'] not in request.include_types and selected['place_type']!='Hotel')
                or selected['latitude'] is None or selected['longitude'] is None):
            return {'status':'needs_clarification','message':'Địa điểm đã chọn không phù hợp với điểm đến hoặc thiếu dữ liệu để xếp lịch.'}
        named=selected['name']
        if selected_id in before:
            return {'status':'needs_clarification','message':f'“{named}” đã có trong lịch.'}
        if selected_id in request.excluded_place_ids:
            return {'status':'needs_clarification','message':f'“{named}” đang nằm trong danh sách bạn đã loại khỏi chuyến đi. Bạn cần bỏ điều kiện loại trừ trước khi thêm lại.'}
    if named and any(folded(a['name'])==folded(named) for d in days for a in d['activities']):
        return {'status':'needs_clarification','message':f'“{named}” đã có trong lịch. Bạn muốn chuyển ngày hoặc tăng thời gian ở điểm này không?'}
    excluded = sorted(before | set(request.excluded_place_ids))
    search = PlaceSearchRequest(query=query, filters={'city': request.city, 'exclude_place_ids': excluded}, method='hybrid', limit=6)
    inferred, *_ = interpret(search, [{'city': request.city}])
    if fields.get('addition_place_type'):
        inferred=inferred.model_copy(update={'place_type':fields['addition_place_type']})
    if inferred.place_type is None:
        contextual, *_ = interpret(PlaceSearchRequest(query=body.message, filters={'city': request.city}), [{'city': request.city}])
        if contextual.place_type is not None:
            inferred = inferred.model_copy(update={'place_type': contextual.place_type})
    search = search.model_copy(update={'filters': inferred, 'infer_filters': False})
    registry = ToolRegistry(rec, body.user_id)
    # Concrete dining needs use Search; broader experiences use personalized ranking.
    if selected is not None:
        candidates=[{'place_id':selected_id,'name':selected['name']}]
    elif named or inferred.place_type == 'Restaurant':
        result = registry.execute('search_places', {'request': search.model_dump(mode='json')})
        candidates = result['results']
    else:
        result = registry.execute('recommend_places', {'request': RecommendationRequest(
            user_id=body.user_id, query=query, preferences=[query], city=request.city,
            place_type=inferred.place_type or 'Attraction', exclude_place_ids=excluded,
            mode='auto', refresh_variety=False, limit=6).model_dump(mode='json')})
        candidates = result['recommendations']
    if named:
        # A named insertion is never substituted by semantic similarity alone.
        if selected is None and hasattr(rec.store,'catalog_names'):
            catalog=[p for p in rec.store.catalog_names() if p.get('active')
                     and folded(p['city'])==folded(request.city) and p['place_id'] not in excluded]
            exact_catalog=[p for p in catalog if folded(p['name'])==folded(named)]
            if exact_catalog:candidates=exact_catalog
        known=[]
        for candidate in candidates:
            name=candidate.get('name')
            if not name:
                try:name=json.loads(rec.store.place(candidate['place_id'])['data'])['name']
                except (NotFound,KeyError,ValueError):continue
            known.append({**candidate,'name':name})
        exact=[p for p in known if folded(p['name'])==folded(named)]
        matches=exact or [p for p in known if folded(named) in folded(p['name'])]
        if len(matches)!=1:
            options='; '.join(p['name'] for p in matches[:4])
            return {'status':'needs_clarification','message':f'Mình chưa xác định được duy nhất địa điểm “{named}” tại {request.city}. '+(f'Có các lựa chọn: {options}. Bạn chọn tên đầy đủ nhé.' if options else 'Bạn kiểm tra tên hoặc cung cấp tên đầy đủ nhé; mình không thay bằng địa điểm khác.')}
        candidates=matches
    ordered_days = sorted((d for d in days if chosen_day is None or d['day'] == chosen_day), key=lambda d: (len(d['activities']), d['day']))[:2]
    engine = PlanningEngine(rec)
    experience=fields.get('addition_kind')=='experience'
    base_request=addition_request(request,query) if experience else request.model_copy(deep=True)
    if experience:
        base_request.preferences=list(dict.fromkeys([*(base_request.preferences or []),*(fields.get('preferences') or [])]))[:30]
    base_request.rebalance_visit_durations=True
    # A broad new interest changes the selection objective. Rebuild once using
    # the combined interests, preserving every existing hard constraint.
    if experience and not fields.get('preserve_existing_places') and chosen_day is None and explicit_window(conversation,request):
        for candidate in candidates[:2]:
            pid=candidate['place_id']
            if pid in excluded:continue
            updated=base_request.model_copy(deep=True)
            updated.required_place_ids=list(dict.fromkeys([*request.required_place_ids,pid]))
            updated.optional_place_ids=list(dict.fromkeys([*request.optional_place_ids,*before]))[:80]
            if updated.selected_place_ids:updated.selected_place_ids=list(dict.fromkeys([*updated.selected_place_ids,pid]))
            try:
                trial=engine.build(updated)
                assert_plan_valid(rec.store,updated,trial)
            except PlanningInfeasible:continue
            target=next((d['day'] for d in trial['days'] if any(a['place_id']==pid for a in d['activities'])),None)
            if target is not None:return _stage(conversation,old,draft_id,query,updated,trial,pid,target,True,rec)
        # If rebuilding within the old hours fails, try adding to one day with
        # the same bounded window-extension policy as a concrete venue request.
    attempts = 0
    for candidate in candidates:
        pid = candidate['place_id']
        if pid in excluded:
            continue
        for day in ordered_days:
            if selected is not None and selected['place_type']=='Hotel' and day['day'] in request.day_start_place_ids:
                return {'status':'needs_clarification','message':'Ngày này đã có khách sạn ở đầu lịch. Bạn bỏ hoặc thay khách sạn đó trước khi chọn nơi lưu trú khác nhé.'}
            if len(day['activities']) >= 30:
                continue
            if attempts >= 3:
                break
            attempts += 1
            edit = DayEdit(user_id=body.user_id, expected_version=old['version'], add_place_ids=[pid], target_stops=len(day['activities']) + 1)
            day_request=base_request.model_copy(deep=True)
            if selected is not None and selected['place_type']=='Hotel':
                day_request.day_start_place_ids[day['day']]=pid
            alternatives=[day_request]
            if not window_locked(body.message):
                for extra_minutes in (60,120):
                    extended=_extend_window(day_request,day['day'],extra_minutes)
                    if extended is not None and all(extended.day_windows!=item.day_windows for item in alternatives):alternatives.append(extended)
                for candidate_request in list(alternatives):
                    flexible=_relax_pace_budget(candidate_request,day['day'],conversation,body.message)
                    if flexible is not None:alternatives.append(flexible)
            trial=None
            for proposed_request in alternatives:
                try:
                    changed_request, trial = engine.edit({'request': proposed_request.model_dump_json(), 'result': json.dumps(old['result']), 'version': old['version']}, day['day'], edit)
                    assert_plan_valid(rec.store, changed_request, trial)
                    break
                except PlanningInfeasible:trial=None
            if trial is None:continue
            actual = {a['place_id'] for d in trial['days'] for a in d['activities']}
            trial_day = next((d for d in trial['days'] if d['day'] == day['day']), None)
            expected_day = {a['place_id'] for a in day['activities']} | {pid}
            if actual != before | {pid} or trial_day is None or {a['place_id'] for a in trial_day['activities']} != expected_day:
                continue
            if any(next((d for d in trial['days'] if d['day'] == original['day']), None) != original for original in days if original['day'] != day['day']):
                continue
            response=_stage(conversation,old,draft_id,query,changed_request,trial,pid,day['day'],rec=rec)
            conversation['edit_proposal']['edit']=edit.model_dump(mode='json')
            return response
        if attempts >= 3:
            break
    return {'status': 'needs_clarification', 'message': 'Mình chưa tìm được điểm phù hợp để thêm an toàn, kể cả sau khi thử điều chỉnh giờ trong giới hạn cho phép. Bạn có thể chọn ngày cụ thể hoặc thay một điểm đang có.'}
