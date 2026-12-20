"""Owner-bound itinerary tools. Existing engines validate before a versioned write."""
import json
from pydantic import Field
from app.core.exceptions import Conflict
from app.modules.recommendation.schemas import Contract, Identifier
from app.modules.trip_planner.schemas import TripRequest, DayEdit, ChatRequest


class PlanArguments(Contract):
    draft_id: Identifier


class VersionedPlanArguments(PlanArguments):
    expected_version: int = Field(ge=1)


class CreateArguments(Contract):
    request: TripRequest


class ModifyArguments(PlanArguments):
    day: int = Field(ge=1, le=14)
    edit: DayEdit


class PendingArguments(Contract):
    body: ChatRequest
    fields: dict = Field(default_factory=dict)


class ReoptimizeArguments(VersionedPlanArguments):
    day: int | None = Field(None, ge=1, le=14)


CONTRACTS = {
    'get_current_plan': PlanArguments,
    'create_itinerary': CreateArguments,
    'modify_itinerary': ModifyArguments,
    'propose_itinerary_change': PendingArguments,
    'confirm_pending_change': PendingArguments,
    'cancel_pending_change': PendingArguments,
    'undo_last_change': VersionedPlanArguments,
    'reoptimize_itinerary': ReoptimizeArguments,
}


def execute(rec, user_id, name, args):
    if not user_id:
        raise Conflict('Authenticated caller required')
    parsed = CONTRACTS[name].model_validate(args)
    from app.database.repositories.trip_draft_repository import TripDraftRepository
    from app.workflows.draft_planning_workflow import DraftPlanningWorkflow
    if name == 'create_itinerary':
        if parsed.request.user_id != user_id:
            raise Conflict('Tool cannot change caller identity')
        return DraftPlanningWorkflow(rec).create(parsed.request)
    if name == 'modify_itinerary':
        if parsed.edit.user_id != user_id:
            raise Conflict('Tool cannot change caller identity')
        return DraftPlanningWorkflow(rec).edit(parsed.draft_id, user_id, parsed.day, parsed.edit)
    if name in ('propose_itinerary_change', 'confirm_pending_change', 'cancel_pending_change'):
        from app.memory.conversation_store import ConversationStore
        from app.modules.trip_planner.requirement_extractor import RequirementFields
        from app.workflows.edit_proposal import handle
        body = parsed.body
        if body.user_id != user_id or not body.conversation_id:
            raise Conflict('Owner-bound conversation required')
        memory = ConversationStore(rec.store)
        conversation = memory.get(body.conversation_id, user_id)
        active = conversation.get('draft_plan_id')
        if not active or (body.draft_id and body.draft_id != active):
            raise Conflict('Active conversation plan mismatch')
        old = TripDraftRepository(rec.store).get(active, user_id)
        if name == 'propose_itinerary_change' and body.expected_version is not None and body.expected_version != old['version']:
            raise Conflict('Plan version changed')
        fields = RequirementFields.model_validate(parsed.fields).model_dump(exclude_none=True)
        mode = {'propose_itinerary_change':'propose', 'confirm_pending_change':'confirm',
                'cancel_pending_change':'cancel'}[name]
        result = handle(rec, body, conversation, fields, mode == 'propose', mode)
        pending=conversation.get('edit_proposal') or {}
        if (name=='propose_itinerary_change' and fields.get('auto_apply_addition') is True
                and result and result.get('status')=='proposal_ready'
                and pending.get('kind') in ('addition','experience_rebuild')):
            # Reuse the owner/version/expiry/validator gate; apply only the exact
            # server-computed addition authorized by this request.
            result=handle(rec,body,conversation,{},False,'confirm')
            if result and result.get('status')=='preview_updated':
                if pending.get('kind')=='experience_rebuild':
                    result['message']='Mình đã cập nhật lịch theo trải nghiệm bạn bổ sung, giữ các ràng buộc đã chốt.'
                    if pending.get('removed_places'):result['message']+=' Các điểm được thay trong lịch mới: '+', '.join(pending['removed_places'])+'.'
                else:
                    result['message']=f"Mình đã thêm {pending['new_name']} vào ngày {pending['day']} và phân bổ lại thời gian trong khung giờ hợp lệ; các ngày khác giữ nguyên."
                    if pending.get('request',{}).get('day_start_place_ids',{}).get(str(pending['day'])) or pending.get('request',{}).get('day_start_place_ids',{}).get(pending['day']):
                        result['message']=f"Mình đã thêm {pending['new_name']} vào ngày {pending['day']} theo yêu cầu của bạn."
                if pending.get('window_change') and not (pending.get('request',{}).get('day_start_place_ids',{}).get(str(pending['day'])) or pending.get('request',{}).get('day_start_place_ids',{}).get(pending['day'])):result['message']+=' '+pending['window_change']
        if result is None:
            result = {'status':'needs_clarification',
                      'message':'Bạn nêu rõ điểm muốn thay và phương án thay thế nhé; lịch chưa thay đổi.'}
        memory.save(user_id, conversation)
        return result
    repo = TripDraftRepository(rec.store)
    old = repo.get(parsed.draft_id, user_id)
    if name == 'get_current_plan':
        return old
    if old['version'] != parsed.expected_version:
        raise Conflict('Plan version changed')
    if name == 'undo_last_change':
        return repo.restore(parsed.draft_id, user_id, parsed.expected_version)
    from app.modules.trip_planner.itinerary_optimizer import PlanningEngine
    request = TripRequest.model_validate(old['request'])
    result = old['result']
    days = [parsed.day] if parsed.day is not None else [d['day'] for d in result['days']]
    engine = PlanningEngine(rec)
    # Edit in memory, keeping the exact stops on each day. Persist only when all
    # days succeed; a failed provider/validator cannot leave a partly edited plan.
    for day in days:
        original = next((d for d in result['days'] if d['day'] == day), None)
        if original is None:
            raise ValueError('Day outside itinerary')
        before = {a['place_id'] for a in original['activities']}
        if not before:
            continue
        # fill_day may have produced more stops than the initial suggested count.
        # Reoptimization must retain that actual count, not truncate to the default.
        edit = DayEdit(user_id=user_id, expected_version=old['version'], target_stops=len(before))
        request, result = engine.edit({'request':request.model_dump_json(),
                                      'result':json.dumps(result), 'version':old['version']}, day, edit)
        after = {a['place_id'] for a in result['days'][day-1]['activities']}
        if before != after:
            raise Conflict('Reoptimization must preserve existing places')
    # Internal edit bookkeeping must not promote optional stops to hard constraints.
    request = TripRequest.model_validate(old['request'])
    return repo.put(request, result, parsed.draft_id, parsed.expected_version)
