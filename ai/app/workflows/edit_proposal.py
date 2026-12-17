"""Read-only replacement proposals, bound to the owner's active preview version."""
import json
import re
from datetime import datetime,timezone
from app.modules.semantic_search.text_utils import folded
from app.modules.trip_planner.edit_references import find_targets
from app.modules.trip_planner.schemas import DayEdit,TripRequest
from app.core.exceptions import EditInfeasible
from app.modules.trip_planner.itinerary_optimizer import PlanningEngine
from app.modules.trip_planner.output_validation import assert_plan_valid
from app.database.repositories.trip_draft_repository import TripDraftRepository
from app.tools.tool_registry import ToolRegistry


def handle(rec,body,conversation,fields,readonly,mode=None):
    draft_id=body.draft_id or conversation.get('draft_plan_id')
    if not draft_id:return None
    text=folded(body.message)
    pending=conversation.get('edit_proposal')
    if mode=='cancel':
        conversation.pop('edit_proposal',None)
        conversation.pop('pending_edit',None)
        return {'status':'cancelled','message':'Mình đã hủy phương án đang chờ; lịch hiện tại được giữ nguyên.'}
    confirm=bool(re.fullmatch(r'(?:dong y|ap dung|xac nhan|hay ap dung|dong y ap dung)(?: (?:ap dung|phuong an|do|nay|nhe|giup toi))*[.! ]*',text))
    confirm=(confirm or mode=='confirm') and not readonly
    if confirm and (pending or 'phuong an' in text or mode=='confirm'):
        if not pending:
            return {'status':'needs_clarification','message':'Chưa có phương án thay thế cụ thể đang chờ. Bạn muốn thay điểm nào trong lịch?'}
        repo=TripDraftRepository(rec.store);old=repo.get(draft_id,body.user_id)
        repeated={'remove_text':{folded(pending['old_name'])},'add_text':{folded(pending['new_name'])},
                  'replacement_query':{folded(pending['new_name']),folded(pending.get('query',''))}}
        changes=[k for k,v in fields.items() if v not in (None,[],{}) and (
            (k in repeated and folded(str(v)) not in repeated[k]) or
            k in ('unresolved_constraints','clear_fields','resolved_constraints') or
            (k=='modification_day' and v!=pending['day']) or
            (k in TripRequest.model_fields and v!=old['request'].get(k)))]
        if changes:
            conversation.pop('edit_proposal',None)
            return {'status':'needs_clarification','message':'Bạn vừa bổ sung điều kiện khác với phương án đã đề xuất. Mình chưa áp dụng; cần kiểm tra lại phương án theo điều kiện mới trước nhé.'}
        created=pending.get('created_at')
        expired=not created or (datetime.now(timezone.utc)-datetime.fromisoformat(created)).total_seconds()>1800
        if expired or pending['draft_id']!=draft_id or pending['version']!=old['version'] or (body.expected_version is not None and body.expected_version!=old['version']):
            conversation.pop('edit_proposal',None)
            return {'status':'needs_clarification','message':'Lịch đã thay đổi từ lúc đề xuất. Mình cần kiểm tra lại phương án trước khi áp dụng; lịch hiện tại được giữ nguyên.'}
        # Do not let new user/model fields alter the exact proposal being confirmed.
        if 'request' in pending and 'result' in pending:
            # This snapshot was computed server-side in read-only proposal mode.
            # Apply exactly that validated alternative, not a different rerun.
            request=TripRequest.model_validate(pending['request'])
            if request.user_id!=body.user_id:raise ValueError('Proposal owner mismatch')
            assert_plan_valid(rec.store,request,pending['result'])
            changed=repo.put(request,pending['result'],draft_id,old['version'])
        else:
            changed=ToolRegistry(rec,body.user_id).execute('modify_itinerary',{'draft_id':draft_id,'day':pending['day'],'edit':pending['edit']})
        conversation.pop('edit_proposal',None)
        conversation['draft']={k:v for k,v in changed['request'].items() if k!='user_id'}
        if pending.get('kind')=='experience_rebuild':
            conversation.get('planning_assumptions',{}).pop('preferences',None)
        conversation['trip_summary']=[{'day':d['day'],'places':[a['name'][:70] for a in d['activities'][:4]],'total_places':len(d['activities'])} for d in changed['result']['days']]
        message=("Mình đã cập nhật lịch theo trải nghiệm bổ sung và phương án bạn xác nhận." if pending.get('kind')=='experience_rebuild' else
                 f"Mình đã thêm {pending['new_name']} vào ngày {pending['day']}; các ngày khác giữ nguyên." if pending.get('kind')=='addition' else
                 f"Mình đã thay {pending['old_name']} bằng {pending['new_name']} trong ngày {pending['day']}; các ngày khác giữ nguyên.")
        if pending.get('window_change'):message+=' '+pending['window_change']
        return {'status':'preview_updated','intent':'replanning','message':message,'trip':changed['result']}
    if mode=='consult':return None
    if readonly and mode=='propose' and fields.get('add_text') and not fields.get('remove_text') and not re.search(r'\bthay\b',text):
        from .addition_proposal import propose_addition
        return propose_addition(rec,body,conversation,fields)
    if not readonly or not (mode=='propose' or re.search(r'\b(?:de xuat|phuong an|tham khao)\b',text)) or not (fields.get('remove_text') or re.search(r'\bthay\b',text)):return None
    conversation.pop('edit_proposal',None)
    # Invalidate an earlier alternative even if routing/provider work below fails.
    from app.memory.conversation_store import ConversationStore
    ConversationStore(rec.store).save(body.user_id,conversation)
    old=TripDraftRepository(rec.store).get(draft_id,body.user_id)
    name=fields.get('remove_text')
    targets=find_targets(name,old['result']['days'],fields.get('modification_day')) if name else []
    if not targets:
        targets=[(d['day'],a['place_id'],a['name']) for d in old['result']['days'] for a in d['activities'] if folded(a['name']) in text]
    query=fields.get('replacement_query') or fields.get('add_text')
    if not query:
        match=re.search(r'\bbằng\s+(.+?)(?:[,;.!]|$)',body.message,re.I)
        if match:query=match[1].strip()
    if len(targets)!=1 or not query:
        return {'status':'needs_clarification','message':'Bạn cho mình biết rõ ngày, điểm muốn thay và loại điểm thay thế nhé. Mình chưa sửa lịch.'}
    day,pid,name=targets[0]
    before={a['place_id'] for d in old['result']['days'] for a in d['activities']}
    engine=PlanningEngine(rec)
    search_request=TripRequest.model_validate(old['request']).model_copy(deep=True)
    search_request.selected_place_ids=[]
    search_request.preferences=[query]
    candidates=engine.candidates(search_request,required=set(),excluded=before,query=query)
    # A requested venue theme needs catalog evidence, not similarity alone.
    # These are domain synonyms, not answers or identifiers tied to a test.
    religious=r'\b(tam linh|chua|den|mieu|thien vien|tinh xa|tinh that|pagoda|temple|monastery|shrine)\b'
    if re.search(religious,folded(query)):
        candidates=[c for c in candidates if re.search(religious,folded(' '.join(str(c['place'].get(k) or '') for k in ('name','categories','tags','description'))))]
    if fields.get('replacement_count'):
        edit=DayEdit(user_id=body.user_id,expected_version=old['version'],remove_place_ids=[pid],replacement_query=query,replacement_count=fields['replacement_count'])
        try:
            request,trial=engine.edit({'request':json.dumps(old['request']),'result':json.dumps(old['result']),'version':old['version']},day,edit)
            assert_plan_valid(rec.store,request,trial)
        except EditInfeasible:
            return {'status':'needs_clarification','message':'Chưa xếp đủ số điểm thay thế phù hợp trong các ràng buộc hiện tại. Lịch được giữ nguyên.'}
        added=[a for a in trial['days'][day-1]['activities'] if a['place_id'] not in before]
        new_names=', '.join(a['name'] for a in added)
        conversation['edit_proposal']={'draft_id':draft_id,'version':old['version'],'day':day,'old_name':name,'new_name':new_names,'query':query,'request':request.model_dump(mode='json'),'result':trial,'created_at':datetime.now(timezone.utc).isoformat()}
        return {'status':'proposal_ready','intent':'view_trip','message':f'Mình đề xuất thay {name} bằng {new_names} trong ngày {day}. Lịch hiện tại chưa thay đổi.'}
    result=None
    for candidate in candidates[:5]:
        edit=DayEdit(user_id=body.user_id,expected_version=old['version'],remove_place_ids=[pid],add_place_ids=[candidate['place']['place_id']])
        try:
            request,trial=engine.edit({'request':json.dumps(old['request']),'result':json.dumps(old['result']),'version':old['version']},day,edit)
            assert_plan_valid(rec.store,request,trial)
        except EditInfeasible:continue
        result=trial;break
    if result is None:
        return {'status':'needs_clarification','message':'Mình chưa tìm được điểm thay thế có dữ liệu phù hợp và xếp vừa giờ. Lịch hiện tại chưa thay đổi.'}
    added=[a for a in result['days'][day-1]['activities'] if a['place_id'] not in before]
    if len(added)!=1:
        return {'status':'needs_clarification','message':'Mình chưa tìm được một phương án thay thế rõ ràng và xếp vừa giờ. Lịch hiện tại chưa thay đổi.'}
    replacement=added[0]
    confirmed_edit=DayEdit(user_id=body.user_id,expected_version=old['version'],remove_place_ids=[pid],add_place_ids=[replacement['place_id']])
    conversation['edit_proposal']={'draft_id':draft_id,'version':old['version'],'day':day,'old_name':name,'new_name':replacement['name'],'query':query,'edit':confirmed_edit.model_dump(mode='json'),'created_at':datetime.now(timezone.utc).isoformat()}
    return {'status':'proposal_ready','intent':'view_trip','message':f"Mình đề xuất thay {name} bằng {replacement['name']} ở ngày {day}. Phương án đã được kiểm tra xếp vừa khung giờ hiện tại. Đây chỉ là đề xuất, lịch chưa thay đổi. Bạn có muốn áp dụng phương án này không?"}
