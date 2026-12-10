"""Opt-in planner experiment. Reuse guardrails, execution locks and validated planner tools."""
import copy
import hashlib
import json
from typing import Literal
from app.workflows.chat_workflow import ChatWorkflow,UnifiedChatRequest
from app.agents.planner_v2 import Goal,Action,understand_business
from app.agents.chat_understanding import Understanding
from app.memory.conversation_store import ConversationStore
from app.database.repositories.trip_draft_repository import TripDraftRepository
from app.database.repositories.demo_trip_repository import DemoTripRepository
from app.modules.trip_planner.requirement_extractor import RequirementExtractor
from app.modules.trip_planner.input_gate import check_inputs
from app.modules.trip_planner.schemas import TripRequest,DayEdit
from app.workflows.draft_planning_workflow import DraftPlanningWorkflow
from app.core.exceptions import Conflict
from app.guardrails import COST,SCOPE


class PlannerV2Request(UnifiedChatRequest):
    intent:None=None  # Client cannot bypass business routing.
    use_llm:Literal[True]=True
    preview_only:Literal[True]=True


class PlannerV2Workflow(ChatWorkflow):
    def _execute(self,body):
        memory=ConversationStore(self.rec.store)
        conv=memory.get(body.conversation_id,body.user_id)
        if body.conversation_id and conv.get('chat_variant')!='planner_v2':
            raise Conflict('Use a separate v2 conversation')
        if body.draft_id and body.draft_id!=conv.get('draft_plan_id'):
            raise Conflict('Active preview mismatch')
        if not body.conversation_id:
            conv.update(chat_variant='planner_v2',phase='IDLE');memory.save(body.user_id,conv)
        # External context is not confirmed conversation state.
        body=body.model_copy(update={'conversation_id':conv['conversation_id'],'context':{}})
        output=super()._execute(body)
        latest=memory.get(conv['conversation_id'],body.user_id)
        latest['phase']=self.phase(latest)
        if output.get('message')==COST:
            output['message']=SCOPE
            if output.get('result'):output['result']['answer']=SCOPE
            if latest['messages'] and latest['messages'][-1]['role']=='assistant':latest['messages'][-1]['text']=SCOPE
        memory.save(body.user_id,latest)
        output.update(variant='planner_v2',state=latest['phase'],conversation_id=latest['conversation_id'])
        return output

    @staticmethod
    def phase(conv):
        if conv.get('pending_action') or conv.get('pending_edit'):return 'EDITING_PLAN' if conv.get('draft_plan_id') else 'COLLECTING_REQUIREMENTS'
        if conv.get('draft_plan_id'):return 'PLAN_READY'
        return 'COLLECTING_REQUIREMENTS' if conv.get('draft') or conv.get('planning_requested') else 'IDLE'

    @staticmethod
    def anchor(conv,active):
        anchor={'requirements_hash':hashlib.sha256(json.dumps(conv.get('draft',{}),sort_keys=True,ensure_ascii=False).encode()).hexdigest()}
        if active:anchor.update(draft_id=active['draft_id'],version=active['version'])
        return anchor

    def respond(self,body,conv,message,status='answered',active=None,**extra):
        conv['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':message}])
        ConversationStore(self.rec.store).save(body.user_id,conv)
        return {'conversation_id':conv['conversation_id'],'status':status,'message':message,
                **({'trip':active['result']} if active else {}),**extra}

    def _present(self,body,output):
        # Understanding already generates consultation prose; no redundant presentation call.
        if output.get('status') not in ('preview_created','preview_updated'):
            return output
        return super()._present(body,output)

    def _run(self,body):
        memory=ConversationStore(self.rec.store);conv=memory.get(body.conversation_id,body.user_id)
        active=TripDraftRepository(self.rec.store).get(conv['draft_plan_id'],body.user_id) if conv.get('draft_plan_id') else None
        decision=understand_business(body.message,conv,active)
        goals=[a.goal.value for a in decision.actions]
        actions=list(decision.actions)
        evidence_message=None
        if decision.confirm_pending:
            pending=conv.get('pending_action')
            if not pending or decision.clarification_required or any(a.goal!=Goal.GENERAL_CHAT for a in actions):
                return self.respond(body,conv,'Bạn xác nhận phương án nào muốn áp dụng?',status='needs_clarification',active=active,intents=goals)
            if pending['anchor']!=self.anchor(conv,active):
                return self.respond(body,conv,'Lịch hoặc yêu cầu đã thay đổi từ khi đề xuất. Bạn muốn áp dụng thay đổi nào trên bản hiện tại?',status='needs_clarification',active=active,intents=goals)
            action=Action.model_validate(pending['action']);action.mode='EXECUTE';actions=[action];goals=[action.goal.value]
            evidence_message=pending.get('source_message')
        state_changes=[a for a in actions if (a.mode=='EXECUTE' or a.mode=='COLLECT' and a.goal in (Goal.CREATE_PLAN,Goal.UPDATE_REQUIREMENTS)) and a.goal not in (
            Goal.TRIP_CONSULTATION,Goal.QUERY_PLAN,Goal.GENERAL_CHAT,Goal.OUT_OF_SCOPE)]
        proposals=[a for a in actions if a.mode=='PROPOSE']
        if len(state_changes)>1 or len(proposals)>1 or (state_changes and proposals):
            return self.respond(body,conv,'Có nhiều thay đổi cần thực hiện. Bạn muốn áp dụng thay đổi nào trước để giữ nguyên phần còn lại?',status='needs_clarification',active=active,intents=goals)
        if decision.clarification_required:
            # Confirmed slot replies may be retained while clarification is pending; never modify a plan.
            if not active and len(state_changes)==1 and state_changes[0].goal in (Goal.CREATE_PLAN,Goal.UPDATE_REQUIREMENTS):
                self.collect(body,conv,state_changes[0],planning=state_changes[0].goal==Goal.CREATE_PLAN)
            return self.respond(body,conv,decision.answer or 'Bạn làm rõ yêu cầu muốn áp dụng giúp mình nhé.',status='needs_clarification',active=active,intents=goals)
        if proposals:
            action=proposals[0]
            if action.goal in (Goal.GENERAL_CHAT,Goal.OUT_OF_SCOPE,Goal.QUERY_PLAN,Goal.TRIP_CONSULTATION):
                return self.respond(body,conv,decision.answer or 'Bạn muốn tham khảo điều gì cho chuyến đi?',active=active,intents=goals)
            conv['pending_action']={'action':action.model_dump(mode='json'),'anchor':self.anchor(conv,active),'source_message':body.message}
            return self.respond(body,conv,decision.answer or 'Đây là phương án tham khảo, chưa áp dụng. Bạn có muốn thực hiện không?',status='proposal',active=active,intents=goals)
        if state_changes:
            action=state_changes[0]
            output=self.perform(body,conv,active,action,decision,evidence_message)
            output['intents']=goals
            # Only consume a proposal after successful execution, never on failure/clarification.
            if decision.confirm_pending and output.get('status') in ('preview_created','preview_updated','saved','cancelled','new_trip','opened'):
                latest=memory.get(body.conversation_id,body.user_id);latest.pop('pending_action',None);memory.save(body.user_id,latest)
            return output
        listing=next((a for a in actions if a.goal==Goal.MANAGE_PLAN and a.management=='list'),None)
        if listing:
            output=self.manage(body,conv,active,listing);output['intents']=goals;return output
        evidence=[];requested_lookup=False
        for action in actions:
            if action.reference_query and action.goal in (Goal.TRIP_CONSULTATION,Goal.QUERY_PLAN):
                requested_lookup=True
                evidence.extend(self.candidates(body,conv,action))
        if evidence:
            from app.agents.response_agent import present
            # Ignore an answer drafted before retrieval; only actual catalog evidence can substantiate places.
            answer=present(body.message,{'status':'answered','result':{'facts':evidence}},conv.get('draft',{}))
            message=answer or 'Mình đã tìm được các địa điểm để bạn cân nhắc cho chuyến đi; chưa thay đổi lịch.'
        elif requested_lookup:
            message='Mình chưa có địa điểm đã xác minh phù hợp cho phương án này. Bạn muốn điều chỉnh tiêu chí nào?' if conv.get('draft',{}).get('city') else 'Bạn muốn tham khảo phương án cho chuyến đi đến đâu?'
        else:message=decision.answer or 'Bạn muốn chuyến đi nhẹ nhàng hay nhiều trải nghiệm hơn?'
        return self.respond(body,conv,message,active=active,intents=goals,**({'candidates':evidence} if evidence else {}))

    def collect(self,body,conv,action,planning=False,evidence_message=None):
        extracted=RequirementExtractor(self.rec.store).extract(evidence_message or body.message,conv.get('draft',{}),False,
            fields_override=action.fields.model_dump(mode='json',exclude_none=True),strict_fields_override=True)
        conv['draft']=extracted['draft']
        if planning:conv['planning_requested']=True
        # Duration focus is optional in v2; do not force another interview step.
        conv['draft'].setdefault('duration_focus',[])
        question=check_inputs(evidence_message or body.message,conv['draft'],conv)
        return extracted,question

    def perform(self,body,conv,active,action,decision,evidence_message=None):
        memory=ConversationStore(self.rec.store)
        if action.goal==Goal.MANAGE_PLAN:return self.manage(body,conv,active,action)
        if action.goal==Goal.OPTIMIZE_PLAN:
            if not active:return self.respond(body,conv,'Bạn chưa có lịch đang mở để tối ưu. Mình cùng tạo lịch trước nhé?',status='needs_clarification')
            if action.fields.model_dump(exclude_defaults=True,exclude_none=True):
                return self.respond(body,conv,'Bạn muốn thay đổi yêu cầu hay chỉ tối ưu tuyến đường và giữ nguyên các địa điểm?',status='needs_clarification',active=active)
            return self.optimize(body,conv,active)
        if action.goal==Goal.CREATE_PLAN and active:
            return self.respond(body,conv,'Bạn muốn tạo chuyến đi mới hay sắp xếp lại lịch hiện tại?',status='needs_clarification',active=active)
        if action.goal in (Goal.MODIFY_PLAN,Goal.REGENERATE_PLAN) and not active:
            return self.respond(body,conv,'Bạn chưa có lịch đang mở để chỉnh. Bạn muốn tạo lịch mới như thế nào?',status='needs_clarification')
        if action.mode=='COLLECT' or not active:
            extracted,question=self.collect(body,conv,action,planning=action.goal==Goal.CREATE_PLAN,evidence_message=evidence_message)
            if question or not conv.get('planning_requested') or active:
                message=question or 'Mình đã cập nhật yêu cầu đang chuẩn bị; lịch hiện tại chưa thay đổi.'
                return self.respond(body,conv,message,status='needs_clarification' if question else 'requirements_updated',active=active)
        # Explicit write, or continuation of an already authorized creation, after input validation.
        conv['phase']='GENERATING_PLAN' if not active else 'EDITING_PLAN';memory.save(body.user_id,conv)
        fields=action.fields
        legacy='replanning' if action.goal==Goal.MODIFY_PLAN and (fields.add_text or fields.remove_text or fields.replacement_query or fields.modification_day or fields.duration_focus) else 'trip_planning'
        understood=Understanding(intent=legacy,fields=fields,ask_fields=decision.ask_fields)
        request=body.model_copy(update={'intent':legacy,'draft_id':active['draft_id'] if active else None,
                                      'expected_version':body.expected_version or (active['version'] if active else None)})
        output=DraftPlanningWorkflow(self.rec).chat(request,understood,strict_fields_override=True,extraction_message=evidence_message)
        if output.get('trip'):
            latest=memory.get(body.conversation_id,body.user_id);latest['planning_requested']=False;memory.save(body.user_id,latest)
        return output

    def candidates(self,body,conv,action):
        city=conv.get('draft',{}).get('city') or action.fields.city
        if not city:return []
        from app.tools.tool_registry import ToolRegistry
        registry=ToolRegistry(self.rec,body.user_id)
        if action.candidate_mode=='personalize':
            result=registry.execute('recommend',{'request':{'user_id':body.user_id,'city':city,
                'preferences':conv.get('draft',{}).get('preferences',[]),'query':action.reference_query,
                'limit':5,'refresh_variety':False}})
        else:result=registry.execute('semantic_search',{'request':{'query':action.reference_query,'filters':{'city':city},'limit':5}})
        rows=result.get('results',result.get('recommendations',[]))
        return [{k:r[k] for k in ('name','city','place_type','description','address','opening_hours','reasons') if k in r} for r in rows[:5]]

    def optimize(self,body,conv,active):
        from app.modules.trip_planner.itinerary_optimizer import PlanningEngine
        if body.expected_version and body.expected_version!=active['version']:raise Conflict('Stale preview')
        request=TripRequest.model_validate(active['request']);request.optimizer='greedy_2opt'
        result=copy.deepcopy(active['result']);engine=PlanningEngine(self.rec)
        for day in active['result']['days']:
            if not day['activities']:continue
            edit=DayEdit(user_id=body.user_id,expected_version=active['version'],target_stops=len(day['activities']))
            request,result=engine.edit({'request':request.model_dump_json(),'result':json.dumps(result),'version':active['version']},day['day'],edit)
            if {a['place_id'] for a in result['days'][day['day']-1]['activities']}!={a['place_id'] for a in day['activities']}:
                raise Conflict('Optimization cannot change stop membership')
        # All days must validate before a single atomic preview write.
        changed=TripDraftRepository(self.rec.store).put(request,result,active['draft_id'],active['version'])
        conv['draft']={k:v for k,v in changed['request'].items() if k!='user_id'}
        return self.respond(body,conv,'Mình đã tính lại tuyến đường, giữ nguyên các địa điểm và kiểm tra ràng buộc. Bản đã lưu chưa thay đổi.',status='preview_updated',active=changed)

    def manage(self,body,conv,active,action):
        operation=action.management;repo=DemoTripRepository(self.rec.store)
        if operation=='list':return self.respond(body,conv,'Đây là các lịch đã lưu trong AI demo.',items=repo.list(body.user_id),active=active)
        if operation=='cancel':
            conv.pop('pending_action',None);conv.pop('pending_edit',None)
            return self.respond(body,conv,'Mình đã hủy thao tác đang chờ; lịch vẫn được giữ nguyên.',status='cancelled',active=active)
        if operation=='new':
            # Keep the old preview and saved trip in storage, detach only this conversation's active task.
            for key in ('draft_plan_id','pending_action','pending_edit','saved_trip','trip_summary','pending_fields','duration_focus_asked'):
                conv.pop(key,None)
            conv.update(draft={},trip_id=None,planning_requested=False)
            return self.respond(body,conv,'Mình bắt đầu chuyến đi mới. Bạn muốn một chuyến đi như thế nào?',status='new_trip')
        if operation=='open':
            if not body.trip_id:return self.respond(body,conv,'Bạn chọn lịch đã lưu muốn mở nhé.',status='needs_clarification',items=repo.list(body.user_id),active=active)
            saved=repo.get(body.trip_id,body.user_id)
            if body.expected_version and saved['version']!=body.expected_version:raise Conflict('Stale saved trip')
            preview=TripDraftRepository(self.rec.store).put(TripRequest.model_validate(saved['request']),saved['result'])
            conv['draft_plan_id']=preview['draft_id'];conv['draft']={k:v for k,v in saved['request'].items() if k!='user_id'}
            conv['saved_trip']={'id':saved['id'],'version':saved['version'],'draft_id':preview['draft_id']}
            conv.pop('pending_action',None)
            return self.respond(body,conv,'Mình đã mở bản nháp từ lịch đã lưu. Mọi chỉnh sửa chỉ áp dụng vào bản nháp cho đến khi bạn yêu cầu lưu.',status='opened',active=preview)
        if not active:return self.respond(body,conv,'Bạn chưa có lịch đang mở để thực hiện thao tác này.',status='needs_clarification')
        if body.expected_version and body.expected_version!=active['version']:raise Conflict('Stale preview')
        if operation=='undo':
            changed=TripDraftRepository(self.rec.store).restore(active['draft_id'],body.user_id,active['version'])
            conv['draft']={k:v for k,v in changed['request'].items() if k!='user_id'}
            return self.respond(body,conv,'Mình đã khôi phục bản trước lần chỉnh gần nhất.',status='preview_updated',active=changed)
        if operation=='save':
            previous=conv.get('saved_trip',{})
            saved=repo.save(body.user_id,active['draft_id'],active['version'],active['result']['city'],previous.get('id'),previous.get('version'))
            conv['saved_trip']={'id':saved['id'],'version':saved['version'],'draft_id':active['draft_id']}
            return self.respond(body,conv,'Mình đã lưu lịch trong AI demo.',status='saved',active=active,saved_trip={'id':saved['id'],'version':saved['version']})
        return self.respond(body,conv,'Bạn muốn lưu, mở, xem danh sách hay khôi phục lịch?',status='needs_clarification',active=active)
