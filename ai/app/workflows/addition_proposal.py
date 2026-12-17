"""Find a feasible addition without writing the itinerary; confirmation uses normal edit tools."""
import json
from datetime import datetime, timezone
from app.core.exceptions import PlanningInfeasible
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
    before={a['place_id']:a for d in old['result']['days'] for a in d['activities']}
    after={a['place_id']:a for d in trial['days'] for a in d['activities']}
    removed=[a['name'] for key,a in before.items() if key not in after]
    shortened=sum(max(0,before[key]['duration_minutes']-a['duration_minutes']) for key,a in after.items() if key in before and 'duration_minutes' in before[key])
    old_request=TripRequest.model_validate(old['request'])
    old_window=old_request.day_windows.get(day,old_request.daily_window)
    new_window=request.day_windows.get(day,request.daily_window)
    extra=max(0,minutes(new_window.end)-minutes(old_window.end))
    conversation['edit_proposal']={'kind':'experience_rebuild' if rebuild else 'addition','draft_id':draft_id,
        'version':old['version'],'day':day,'old_name':'','new_name':activity['name'],'query':query,
        'request':request.model_dump(mode='json'),'result':trial,'created_at':datetime.now(timezone.utc).isoformat()}
    message=(f"Mình đề xuất sắp xếp lại lịch theo sở thích đã có và trải nghiệm mới, có {activity['name']}. " if rebuild else
             f"Mình đề xuất thêm {activity['name']} vào ngày {day}, giữ các điểm đang có. ")
    if removed:message+='Các điểm được thay trong phương án: '+', '.join(removed[:5])+('…' if len(removed)>5 else '')+'. '
    if shortened:message+=f'Thời gian ở các điểm cũ giảm tổng cộng {shortened} phút; không giảm thời lượng bạn đã chỉ định. '
    message+=(f'Khung giờ ngày {day} dự kiến mở rộng đến {new_window.end} vì bạn chưa chốt giờ. ' if extra else 'Phương án nằm trong khung giờ hiện tại. ')
    return {'status':'proposal_ready','intent':'view_trip','message':message+'Lịch hiện tại chưa thay đổi. Bạn chọn Áp dụng phương án nếu đồng ý nhé.'}


def _extend_unconfirmed(request,day):
    """One bounded alternative, disclosed before confirmation; no overnight days."""
    from app.modules.trip_planner.schemas import TimeWindow,minutes
    window=request.day_windows.get(day,request.daily_window)
    if minutes(window.end)>=22*60:return None
    updated=request.model_copy(deep=True)
    updated.day_windows[day]=TimeWindow(start=window.start,end='22:00')
    if updated.activity_budget_mode=='auto':
        rest=sum(max(0,min(22*60,minutes(b.end))-max(minutes(window.start),minutes(b.start))) for b in updated.breaks)
        updated.max_daily_activity_minutes=max(updated.max_daily_activity_minutes,22*60-minutes(window.start)-rest)
    return updated


def propose_addition(rec, body, conversation, fields):
    draft_id = body.draft_id or conversation.get('draft_plan_id')
    old = TripDraftRepository(rec.store).get(draft_id, body.user_id)
    if body.expected_version is not None and body.expected_version != old['version']:
        return {'status': 'needs_clarification', 'message': 'Lịch vừa có thay đổi. Bạn mở bản mới nhất rồi mình tìm phương án bổ sung nhé.'}
    query = fields['add_text'].strip()
    request = TripRequest.model_validate(old['request'])
    changed = [key for key in TripRequest.model_fields if key!='preferences'
               if fields.get(key) is not None and fields[key] != old['request'].get(key)]
    if changed or fields.get('unresolved_constraints') or fields.get('clear_fields') or fields.get('resolved_constraints'):
        return {'status': 'needs_clarification', 'message': 'Bạn có bổ sung điều kiện khác cho chuyến đi. Mình cần làm rõ điều kiện đó trước khi đề xuất thêm điểm; lịch hiện tại được giữ nguyên.'}
    days = old['result']['days']
    chosen_day = fields.get('modification_day')
    if chosen_day is not None and chosen_day not in {d['day'] for d in days}:
        return {'status': 'needs_clarification', 'message': 'Ngày bạn chọn chưa có trong lịch. Bạn muốn bổ sung vào ngày nào?'}
    conversation.pop('edit_proposal', None)
    ConversationStore(rec.store).save(body.user_id, conversation)
    before = {a['place_id'] for d in days for a in d['activities']}
    excluded = sorted(before | set(request.excluded_place_ids))
    search = PlaceSearchRequest(query=query, filters={'city': request.city, 'exclude_place_ids': excluded}, method='hybrid', limit=6)
    inferred, *_ = interpret(search, [{'city': request.city}])
    if inferred.place_type is None:
        contextual, *_ = interpret(PlaceSearchRequest(query=body.message, filters={'city': request.city}), [{'city': request.city}])
        if contextual.place_type is not None:
            inferred = inferred.model_copy(update={'place_type': contextual.place_type})
    search = search.model_copy(update={'filters': inferred, 'infer_filters': False})
    registry = ToolRegistry(rec, body.user_id)
    # Concrete dining needs use Search; broader experiences use personalized ranking.
    if inferred.place_type == 'Restaurant':
        result = registry.execute('search_places', {'request': search.model_dump(mode='json')})
        candidates = result['results']
    else:
        result = registry.execute('recommend_places', {'request': RecommendationRequest(
            user_id=body.user_id, query=query, preferences=[query], city=request.city,
            place_type=inferred.place_type or 'Attraction', exclude_place_ids=excluded,
            mode='auto', refresh_variety=False, limit=6).model_dump(mode='json')})
        candidates = result['recommendations']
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
        return {'status':'needs_clarification','message':'Mình chưa sắp xếp được lịch có trải nghiệm mới mà vẫn đáp ứng các điều kiện đã chốt. Bạn có thể chọn ngày bổ sung hoặc cho phép thay một điểm cụ thể; lịch hiện tại được giữ nguyên.'}
    attempts = 0
    for candidate in candidates:
        pid = candidate['place_id']
        if pid in excluded:
            continue
        for day in ordered_days:
            if len(day['activities']) >= 30:
                continue
            if attempts >= 3:
                break
            attempts += 1
            edit = DayEdit(user_id=body.user_id, expected_version=old['version'], add_place_ids=[pid], target_stops=len(day['activities']) + 1)
            alternatives=[base_request]
            if not explicit_window(conversation,request,day['day']):
                extended=_extend_unconfirmed(base_request,day['day'])
                if extended is not None:alternatives.append(extended)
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
    return {'status': 'needs_clarification', 'message': 'Mình chưa tìm được điểm phù hợp có thể thêm mà vẫn giữ các điểm và khung giờ hiện tại. Bạn muốn chọn ngày cụ thể, thay một điểm hay mở rộng giờ tham quan?'}
