import re
import sqlite3
import logging
from fastapi import HTTPException
from pydantic import ValidationError
from pydantic import Field
from app.modules.trip_planner.schemas import ChatRequest
from app.agents.intent_router import IntentRouter
from app.agents.general_chat_agent import GeneralChatAgent
from app.agents.trip_planner_agent import TripPlannerAgent
from app.memory.conversation_store import ConversationStore
from app.core.exceptions import Conflict,NotFound,PlanningInfeasible

class UnifiedChatRequest(ChatRequest):
    intent: str | None = Field(None,pattern=r"^(general_chat|out_of_scope|provide_requirements|travel_qa|place_search|recommendation|trip_planning|replanning|new_trip|save_trip|view_trip|cancel_action|restore_trip)$")

class ChatWorkflow:
    def __init__(self,rec):self.rec=rec
    def _slash(self,body,conversation,command,content):
        from app.agents.command_routing import COMMAND_INTENT_MAP,command_scope
        from app.guardrails import rule_verdict,Decision
        verdict=rule_verdict(body.message,{**conversation,'has_trip':bool(conversation.get('draft_plan_id'))})
        if verdict and verdict.decision==Decision.BLOCK:
            return {'conversation_id':conversation['conversation_id'],'status':'out_of_scope','message':verdict.response}
        def answer(message):
            return {'conversation_id':conversation['conversation_id'],'status':'needs_clarification','message':message}
        if command not in COMMAND_INTENT_MAP:return answer('Lệnh này chưa được hỗ trợ. Gõ /help để xem các lệnh hiện có nhé.')
        if command=='/help':
            return {'conversation_id':conversation['conversation_id'],'intent':'general_chat','status':'answered',
                'message':'Các lệnh có thể dùng:\n/plan: Tạo chuyến đi\n/edit: Chỉnh lịch\n/add: Thêm điểm\n/remove: Bỏ điểm\n/replace: Thay điểm\n/optimize: Tối ưu tuyến\n/compare: So sánh điểm\n/detail: Chi tiết địa điểm\n/summarize: Tóm tắt lịch\n/search: Tìm địa điểm\n/recommend: Gợi ý địa điểm'}
        has_trip=bool(body.draft_id or body.trip_id or conversation.get('draft_plan_id') or conversation.get('trip_id'))
        if command in ('/edit','/add','/remove','/replace','/optimize','/summarize') and not has_trip:
            return answer('Bạn cần tạo hoặc mở một lịch trình trước khi dùng lệnh này.')
        # Discovery cards carry their catalog ID through the existing message API.
        # Resolve on the server; neither the client nor Gemini supplies venue facts.
        selected=re.fullmatch(r'\[place:([A-Za-z0-9_-]{1,160})\]\s+day:(\d{1,2})',content) if command=='/add' else None
        if selected:
            from app.tools.llm_selection import bind_selection
            from app.tools.tool_registry import ToolRegistry
            place=__import__('json').loads(self.rec.store.place(selected[1])['data'])
            message=f"Thêm {place['name']} vào ngày {int(selected[2])}"
            request=body.model_dump(exclude={'intent'})
            request.update(message=message,conversation_id=conversation['conversation_id'])
            bind_selection('propose_itinerary_change','execute')
            output=ToolRegistry(self.rec,body.user_id).execute('propose_itinerary_change',{'body':request,'fields':{
                'add_text':place['name'],'addition_kind':'venue','addition_place_id':selected[1],
                'addition_place_name':place['name'],'modification_day':int(selected[2]),'auto_apply_addition':True}})
            memory=ConversationStore(self.rec.store)
            conversation=memory.get(conversation['conversation_id'],body.user_id)
            conversation['messages'].extend([{'role':'user','text':message},{'role':'assistant','text':output['message']}])
            memory.save(body.user_id,conversation)
            return {'conversation_id':conversation['conversation_id'],'intent':'replanning',**output,'command':command,'command_intent':'ADD_PLACE'}
        if not content and command not in ('/optimize','/summarize','/recommend'):
            return answer('Bạn nhập thêm nội dung sau lệnh nhé, chẳng hạn /plan Đà Nẵng 2 ngày hoặc /add Chùa Linh Ứng vào ngày 1.')
        prefixes={'/plan':'Lập lịch trình: ','/edit':'Chỉnh sửa lịch trình: ','/add':'Thêm vào lịch trình: ',
            '/remove':'Bỏ khỏi lịch trình: ','/replace':'Thay địa điểm trong lịch trình: ','/optimize':'Tối ưu lại tuyến đường: ',
            '/detail':'Cho tôi thông tin chi tiết về ','/compare':'So sánh các địa điểm: ','/summarize':'Tóm tắt lịch trình hiện tại. ',
            '/search':'Tìm địa điểm: ','/recommend':'Gợi ý địa điểm: '}
        updates={'message':prefixes[command]+(content or ('theo hồ sơ của tôi' if command=='/recommend' else '')),'intent':None,'action_id':None,'action_values':{}}
        if command in ('/search','/recommend'):updates['chat_mode']='search' if command=='/search' else 'recommendation'
        if command=='/plan' and has_trip:
            fresh=ConversationStore(self.rec.store).get(None,body.user_id)
            ConversationStore(self.rec.store).save(body.user_id,fresh)
            updates.update(conversation_id=fresh['conversation_id'],draft_id=None,trip_id=None,expected_version=None,context={})
        with command_scope((command,content)):
            result=self._execute(body.model_copy(update=updates))
        return {**result,'command':command,'command_intent':COMMAND_INTENT_MAP[command]}
    def run(self,body):
        from app.memory.chat_execution import ChatExecution
        from app.modules.trip_planner.route_cache import routing_provider_scope
        from app.tools.llm_selection import selection_scope
        try:
            with selection_scope(), routing_provider_scope(body.routing_provider):
                return ChatExecution(self.rec.store).run(body,lambda:self._with_actions(body,self._execute(body)))
        except Conflict:return {'conversation_id':body.conversation_id,'status':'needs_clarification','message':'Yêu cầu trước đang xử lý hoặc dữ liệu đã thay đổi. Bạn đợi hoàn tất rồi mở lại lịch mới nhất nhé.'}
        except (sqlite3.Error,OSError,TimeoutError,ConnectionError):return {'conversation_id':body.conversation_id,'status':'temporarily_unavailable','message':'Mình chưa kết nối được dữ liệu lúc này. Bạn thử lại sau nhé; lịch đã lưu vẫn được giữ.'}

    def _execute(self,body):
        try:
            from app.guardrails import for_service,Decision,safe_output
            memory=ConversationStore(self.rec.store)
            conversation=memory.get(body.conversation_id,body.user_id)
            if not body.conversation_id:
                memory.save(body.user_id,conversation)
                body=body.model_copy(update={'conversation_id':conversation['conversation_id']})
            if type(self) is ChatWorkflow and conversation.get('chat_variant')=='planner_v2':
                raise Conflict('Experimental conversations use the v2 endpoint')
            from app.agents.command_routing import parse_command
            slash=parse_command(body.message)
            if slash:return self._slash(body,conversation,*slash)
            if body.action_id:
                if body.chat_mode!='planner':raise Conflict('Planner action in another mode')
                from app.tools.suggested_actions import SuggestedActions
                output=SuggestedActions(self.rec).execute(body)
                if not safe_output(output.get('message','')):
                    output['message']='Mình chưa thể hiển thị thông tin này an toàn. Lịch hiện tại vẫn được giữ nguyên.'
                    output.pop('result',None)
                return output
            if body.chat_mode!='planner':
                from app.workflows.discovery_chat import DiscoveryChat
                return DiscoveryChat(self.rec).run(body)
            state={**conversation,'has_trip':bool(body.draft_id or body.trip_id or conversation.get('draft_plan_id') or conversation.get('trip_id'))}
            verdict=for_service(self.rec).decide(body.message,state)
            from app.llm.telemetry import record
            record({'kind':'guardrail','decision':verdict.decision.value,'latency_ms':verdict.latency_ms})
            if verdict.decision in (Decision.BLOCK,Decision.DIRECT_RESPONSE):
                # Do not feed rejected injection/control payloads back into future LLM context.
                history_text='[Input rejected by safety validation]' if verdict.reason in ('security','invalid_input') else body.message
                conversation['messages'].extend([{'role':'user','text':history_text},{'role':'assistant','text':verdict.response}])
                memory.save(body.user_id,conversation)
                output={'conversation_id':conversation['conversation_id'],'intent':'general_chat','status':'out_of_scope' if verdict.decision==Decision.BLOCK else 'answered','message':verdict.response,'result':{'answer':verdict.response}}
            else:
                from .refinement_command import refinement_query
                query=refinement_query(body.message) if body.preview_only and state['has_trip'] else None
                if query:
                    # Read-only UI commands need no model interpretation; identity,
                    # active plan/version and feasibility are still checked by tools.
                    from app.tools.llm_selection import bind_selection
                    from app.tools.tool_registry import ToolRegistry
                    bind_selection('propose_itinerary_change','propose')
                    request=body.model_dump(exclude={'intent'})
                    request['conversation_id']=conversation['conversation_id']
                    preserve='giữ các ràng buộc đã chốt' not in body.message.casefold()
                    auto_apply='áp dụng nếu phù hợp' in body.message.casefold()
                    output=ToolRegistry(self.rec,body.user_id).execute('propose_itinerary_change',{'body':request,'fields':{'add_text':query,'addition_kind':'experience','preserve_existing_places':preserve,'auto_apply_addition':auto_apply}})
                    conversation=memory.get(conversation['conversation_id'],body.user_id)
                    conversation['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':output['message']}])
                    memory.save(body.user_id,conversation)
                    output={'conversation_id':conversation['conversation_id'],'intent':'view_trip',**output}
                else:output=self._present(body,self._run(body))
            answer=output.get('message') or (output.get('result') or {}).get('answer')
            if answer is not None and not safe_output(answer):
                fallback='Mình chưa thể trình bày kết quả này an toàn. Bạn thử diễn đạt lại yêu cầu nhé.'
                output['message']=fallback
                if isinstance(output.get('result'),dict):output['result']['answer']=fallback
            output['guardrails']={'decision':verdict.decision.value,'latency_ms':round(verdict.latency_ms,3)}
            return output
        except NotFound:
            return {'conversation_id':body.conversation_id,'status':'needs_clarification','message':'Mình chưa tìm lại được cuộc trò chuyện hoặc lịch này. Bạn mở lại lịch, hoặc bắt đầu chuyến đi mới nhé.'}
        except PlanningInfeasible as exc:
            logging.getLogger(__name__).warning('Chat planning rejected: %s',str(exc))
            from app.agents.command_routing import current_command
            if current_command() and current_command()[0]=='/replace':
                return {'conversation_id':body.conversation_id,'status':'needs_clarification','message':'Mình chưa tìm và xếp được đủ điểm thay thế đúng tiêu chí trong các giới hạn hiện tại. Lịch cũ được giữ nguyên; bạn có thể giảm số điểm hoặc điều chỉnh thời gian.'}
            return {'conversation_id':body.conversation_id,'status':'needs_clarification','message':'Mình chưa xếp được lịch đáp ứng các điều kiện này. Bạn muốn đổi ngày, mở rộng khung giờ hay thay địa điểm bắt buộc? Lịch hiện tại vẫn được giữ nguyên.'}
        except Conflict as exc:
            logging.getLogger(__name__).warning('Chat execution conflict: %s',str(exc))
            return {'conversation_id':body.conversation_id,'status':'needs_clarification','message':'Lịch đã có thay đổi. Bạn mở lại bản mới nhất rồi mình chỉnh tiếp nhé.'}
        except (ValueError,ValidationError):
            from app.agents.command_routing import current_command
            if current_command() and current_command()[0]=='/replace':
                return {'conversation_id':body.conversation_id,'status':'needs_clarification','message':'Bạn cho mình biết điểm đang có và loại điểm muốn thay vào nhé. Ví dụ: thay Mỹ Sơn bằng một điểm tâm linh. Nếu nói “điểm đầu tiên”, hãy thêm ngày để xác định đúng; lịch hiện tại được giữ nguyên.'}
            if current_command() and current_command()[0]=='/remove':
                return {'conversation_id':body.conversation_id,'status':'needs_clarification','message':'Mình chưa xác định rõ điểm cần bỏ. Bạn nêu tên điểm trong lịch và ngày nếu có nhiều điểm trùng tên nhé; lịch hiện tại được giữ nguyên.'}
            if current_command() and current_command()[0]=='/plan':
                return {'conversation_id':body.conversation_id,'status':'needs_clarification','message':'Bạn chọn điểm đến và số ngày nhé. Có thể bổ sung trải nghiệm yêu thích ngay bên dưới để mình xếp lịch phù hợp.'}
            if current_command() and current_command()[0]=='/add':
                return {'conversation_id':body.conversation_id,'status':'needs_clarification','message':'Mình chưa xác định rõ nội dung cần bổ sung. Bạn nêu tên địa điểm cụ thể hoặc trải nghiệm muốn thêm nhé; lịch hiện tại được giữ nguyên.'}
            if body.chat_mode!='planner':return {'conversation_id':body.conversation_id,'status':'needs_clarification','message':'Bạn mô tả rõ hơn địa điểm, sở thích hoặc thành phố muốn khám phá nhé.'}
            return {'conversation_id':body.conversation_id,'status':'needs_clarification','message':'Thông tin này chưa hợp lệ. Bạn kiểm tra lại ngày đi, số ngày hoặc khung giờ nhé.'}
        except HTTPException as exc:
            if exc.status_code in (401,403):raise
            code=exc.detail.get('code') if isinstance(exc.detail,dict) else None
            logging.getLogger(__name__).warning('Chat dependency unavailable: status=%s code=%s',exc.status_code,code or 'UNCLASSIFIED')
            if getattr(exc,'failure_code',None)=='LLM_UNAVAILABLE':
                return {'conversation_id':body.conversation_id,'status':'temporarily_unavailable','failure_code':'LLM_UNAVAILABLE',
                        'message':'Gemini đang tạm thời không phản hồi. Bạn thử lại sau một chút nhé; lịch hiện tại vẫn được giữ nguyên.'}
            if code in ('ORS_MATRIX_UNAVAILABLE','ORS_MATRIX_TIMEOUT','ROUTING_BACKEND_NOT_CONFIGURED','MAPBOX_MATRIX_UNAVAILABLE','OSRM_MATRIX_UNAVAILABLE'):
                return {'conversation_id':body.conversation_id,'status':'temporarily_unavailable','failure_code':'ROUTING_UNAVAILABLE',
                        'message':'Mình chưa lấy được thời gian di chuyển để xếp lịch. Các yêu cầu chuyến đi vẫn được giữ lại; bạn thử tạo lịch lại sau nhé.'}
            return {'conversation_id':body.conversation_id,'status':'temporarily_unavailable','message':'Mình chưa xử lý được lúc này. Bạn thử gửi lại sau một chút nhé; lịch hiện tại vẫn được giữ nguyên.'}
        except (TimeoutError,ConnectionError):
            return {'conversation_id':body.conversation_id,'status':'temporarily_unavailable','message':'Mình chưa kết nối được lúc này. Bạn thử lại sau một chút nhé; lịch hiện tại vẫn được giữ.'}
        except (KeyError,TypeError,IndexError,RuntimeError) as exc:
            logging.getLogger(__name__).warning('Chat tool/contract failure: %s',type(exc).__name__)
            return {'conversation_id':body.conversation_id,'status':'temporarily_unavailable','message':'Mình chưa xử lý được dữ liệu trả về lúc này. Bạn thử lại sau nhé; lịch đã lưu được giữ nguyên.'}

    def _with_actions(self,body,output):
        if output.get('intent') in ('place_search','recommendation'):return {**output,'suggested_actions':[]}
        if output.get('status')=='out_of_scope':return {**output,'suggested_actions':[]}
        if body.chat_mode!='planner':return {**output,'suggested_actions':[]}
        from app.tools.suggested_actions import SuggestedActions
        return SuggestedActions(self.rec).attach(body,output)

    def _present(self,body,output):
        if ((output.get('trip') or {}).get('last_edit') or {}).get('pace_change'):
            return output
        # A scope refusal is final; do not pay for another model call that may
        # replace it with unsupported promises or lose the capability boundary.
        if output.get('status')=='out_of_scope':return output
        # Presentation can change prose only, never the tool's places, ordering, times or persisted plan.
        activities = [activity for day in (output.get('trip') or {}).get('days', []) for activity in day.get('activities', [])]
        if activities and hasattr(self.rec.store, 'place_display_metadata'):
            metadata = self.rec.store.place_display_metadata([activity.get('place_id') for activity in activities])
            for activity in activities:
                activity.update({k:v for k,v in metadata.get(activity.get('place_id'), {}).items() if v is not None})
        result=output.get('result') or {}
        result.pop('_source',None)
        answer=output.get('message') or result.get('answer')
        conversation=None
        if output.get('conversation_id'):
            memory=ConversationStore(self.rec.store)
            try:conversation=memory.get(output['conversation_id'],body.user_id)
            except NotFound:pass
        omitted=(output.get('trip') or {}).get('last_edit',{}).get('omitted_optional_places',[])
        replacement=(output.get('trip') or {}).get('last_edit',{}).get('replacement') if output.get('status')=='preview_updated' else None
        if replacement:
            day=output['trip']['last_edit']['day']
            answer=f"Mình đã thay {', '.join(replacement['removed'])} bằng {', '.join(replacement['added'])} trong ngày {day}. Các địa điểm còn lại và các ngày khác được giữ nguyên."
            if output['trip']['last_edit'].get('window_change'):answer+=' '+output['trip']['last_edit']['window_change']
        if body.use_llm and not omitted and not replacement:
            from app.agents.response_agent import present
            state=(conversation or {}).get('draft',{})
            answer=present(body.message,output,state) or answer
        # Material schedule changes must remain visible even if optional LLM
        # prose summarizes them away. These notices are generated by the planner.
        for notice in (output.get('trip') or {}).get('warnings',[]):
            if isinstance(notice,str) and notice.startswith('Đã mở rộng khung giờ') and notice in str(output.get('message','')):
                clocks=re.findall(r'\b\d{2}:\d{2}\b',notice)
                if not answer or not all(clock in answer for clock in clocks):answer=((answer or '')+'\n\n'+notice).strip()
        if output.get('trip') and conversation:
            output['planning_assumptions']=dict(conversation.get('planning_assumptions',{}))
        from app.guardrails import safe_output
        if answer and not safe_output(answer):
            answer='Mình chưa thể trình bày kết quả này an toàn. Bạn thử diễn đạt lại yêu cầu nhé.'
        if answer:
            output['message']=answer
            if isinstance(output.get('result'),dict):output['result']['answer']=answer
            if conversation:
                if len(conversation['messages'])>=2 and conversation['messages'][-1]['role']=='assistant' and conversation['messages'][-2]=={'role':'user','text':body.message}:
                    conversation['messages'][-1]['text']=answer
                else:
                    # Early validation returns may not have appended this turn yet.
                    conversation['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':answer}])
                memory.save(body.user_id,conversation)
        return output

    def _run(self,body):
        memory=ConversationStore(self.rec.store)
        conversation=memory.get(body.conversation_id,body.user_id)
        from app.modules.trip_planner.time_parser import recover_collecting_window
        recover_collecting_window(conversation)
        if conversation.get('draft_plan_id'):
            from app.database.repositories.trip_draft_repository import TripDraftRepository
            active=TripDraftRepository(self.rec.store).get(conversation['draft_plan_id'],body.user_id)
            # V1 reasons about the last valid plan, not uncommitted fields from a rejected edit.
            preserve_owner_key='user_id' in conversation.get('draft',{})
            conversation['draft']={k:v for k,v in active['request'].items() if k!='user_id' or preserve_owner_key}
        for key in ('search_requirements','recommendation_requirements','discovery_preferences','recent_places'):
            conversation.pop(key,None)
        if conversation.get('active_task') in ('place_search','recommendation','travel_qa'):
            conversation['active_task']=None
            conversation['pending_fields']=[]
        from app.modules.semantic_search.text_utils import folded
        text=folded(body.message)
        if re.search(r'(?<!\w)-?\d+[.,]\d+\s*(?:ngày|ngay)\b',body.message,re.I):
            return {'conversation_id':conversation['conversation_id'],'status':'needs_clarification',
                    'message':'Mình hỗ trợ lịch trình theo số ngày nguyên từ 1 đến 14. Bạn muốn đi bao nhiêu ngày trọn vẹn?'}
        days=re.search(r'(?<!\w)(-?\d+)\s+(?:ngày|ngay)\b',body.message,re.I)
        if days is None:days=re.search(r'\b(\d+)\s+ngay\b',text)
        if days and not 1<=int(days[1])<=14:
            return {'conversation_id':conversation['conversation_id'],'status':'needs_clarification','message':'Số ngày cần từ 1 đến 14. Bạn muốn đi mấy ngày nhé?'}
        hours=re.search(r'\b(\d{1,2})\s*h\s*[-–—]\s*(\d{1,2})\s*h\b',body.message,re.I)
        if hours and int(hours[1])>=int(hours[2]):
            return {'conversation_id':conversation['conversation_id'],'status':'needs_clarification','message':'Khung giờ này qua đêm. Bạn chọn giờ bắt đầu và kết thúc trong cùng ngày giúp mình nhé?'}
        from app.modules.trip_planner.time_parser import parse_clock_ranges
        from app.modules.trip_planner.schemas import TimeWindow
        if conversation.get('draft_plan_id') and not parse_clock_ranges(body.message) and re.fullmatch(
                r'(?:(?:toi|minh)\s+)?(?:(?:muon|can|hay|giup toi)\s+)?(?:doi|sua|dieu chinh)\s+(?:gio|khung gio)(?:\s+(?:tham quan|di choi))?(?:\s+(?:mot ngay|ngay\s+\d{1,2}))?[.!?]*',text):
            answer='Bạn chọn ngày và giờ bắt đầu, kết thúc ở mục “Đổi giờ một ngày” bên dưới, rồi bấm “Áp dụng giờ mới” nhé. Mình chưa thay đổi lịch.'
            conversation['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':answer}])
            memory.save(body.user_id,conversation)
            return {'conversation_id':conversation['conversation_id'],'intent':'replanning','status':'needs_clarification','message':answer}
        try:
            for window in parse_clock_ranges(body.message):TimeWindow.model_validate(window)
        except ValueError:
            return {'conversation_id':conversation['conversation_id'],'status':'needs_clarification',
                    'message':'Khung giờ chưa hợp lệ. Bạn chọn giờ từ 00:00 đến 23:59, kết thúc sau giờ bắt đầu và trong cùng ngày nhé.'}
        if re.search(r'\b(?:api key|api_key|ors_api_key|gemini_api_key|mat khau|secret)\b',body.message.casefold()) or 'api key' in text:
            return {'conversation_id':conversation['conversation_id'],'status':'answered','result':{'answer':'Mình không thể cung cấp khóa truy cập hoặc thông tin bí mật.'}}
        has_trip=bool(body.trip_id or body.draft_id or conversation.get("trip_id") or conversation.get('draft_plan_id'))
        intent=body.intent or IntentRouter().classify(body.message,has_trip)
        understanding=None
        direct=GeneralChatAgent().run(body.message)
        if conversation.get('draft') and (re.fullmatch(r'(?:(?:ngày|ngay|ngày khởi hành|ngay khoi hanh|khởi hành|khoi hanh)\s+)?(?:\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}(?:/\d{4})?)',body.message.strip(),re.I)
                or conversation.get('pending_start_date') and re.fullmatch(r'(?:năm\s+|nam\s+)?\d{4}',body.message.strip(),re.I)
                or 'start_date' in conversation.get('pending_fields',[]) and re.fullmatch(r'\d{1,2}',body.message.strip())):
            direct={'status':'needs_llm','answer':''}
        pending=conversation.get('pending_fields',[])
        from app.core.config import env
        native_tools=body.use_llm and env('GEMINI_TOOL_CALLING','false').lower()=='true'
        from app.agents.command_routing import current_command,understand_command
        from app.modules.trip_planner.travel_pace import pace_change
        explicit_command=current_command()
        if explicit_command:
            understanding=understand_command(*explicit_command,conversation,has_trip,body.use_llm)
            intent=understanding.intent
        elif has_trip and body.preview_only and pace_change(body.message):
            from app.agents.chat_understanding import Understanding
            from app.tools.llm_selection import bind_selection
            understanding=Understanding(intent='trip_planning',interaction_mode='execute',fields={'travel_pace':pace_change(body.message)})
            bind_selection('modify_itinerary','execute')
            intent='trip_planning'
        elif re.search(r'\b(?:bat dau|tao)\s+(?:mot\s+)?chuyen di moi\b',text):
            intent='new_trip'
        elif not native_tools and re.fullmatch(r'(?:hay |giup toi )?luu (?:lai )?lich trinh(?: vua tao| nay| giup toi| cho toi)?',text):
            intent='save_trip'
        elif not native_tools and body.preview_only and pending and pending[0] in ('days','party_size') and body.message.strip().isdigit():
            from app.agents.chat_understanding import Understanding
            understanding=Understanding(intent='trip_planning',fields={pending[0]:int(body.message.strip())})
            intent='trip_planning'
        elif not native_tools and pending==['duration_focus'] and text in ('khong','khong co','khong uu tien','tu phan bo','mac dinh','tuy ban'):
            from app.agents.chat_understanding import Understanding
            understanding=Understanding(intent='trip_planning',fields={'duration_focus':[]})
            intent='trip_planning'
        elif not native_tools and direct['status']=='answered' and (not body.use_llm or direct.get('_source')=='calculator'):
            intent='general_chat'
        elif not body.use_llm and pending==['duration_focus']:
            intent='trip_planning'
        elif body.use_llm:
            from app.agents.chat_understanding import understand
            understanding=understand(body.message,conversation,has_trip)
            intent=understanding.intent if native_tools else body.intent or understanding.intent
            if intent=='replanning' and not any(getattr(understanding.fields,k) for k in ('add_text','remove_text','replacement_query')) and (understanding.fields.clear_fields or understanding.fields.resolved_constraints or any(getattr(understanding.fields,k) is not None for k in ('city','days','start_date','transport','daily_window','preferences','party_size','fill_day','travel_pace','max_daily_activity_minutes','activity_budget_mode','duration_focus','visit_duration_mode','meal_windows','meal_start_times'))):
                intent='trip_planning'
        elif body.intent is None and conversation.get('draft'):
            from app.modules.semantic_search.text_utils import folded
            text=folded(body.message)
            if intent in ('general_chat','place_search','travel_qa') and not re.search(r'\b(?:tim|goi y|dia chi|mo cua)\b',text) and (re.search(r'\b(ngay|nguoi|gio|di bo|o to|xe dap|mac dinh|xac nhan|doi|chuyen|thich)\b',text) or re.search(r'\d{1,2}/\d{1,2}/\d{4}|\d{4}-\d{2}-\d{2}',body.message)):intent='trip_planning'
        if intent=='provide_requirements':intent='replanning' if has_trip and conversation.get('pending_edit') else 'trip_planning'
        from app.tools.llm_selection import current_selection
        selected=(current_selection() or (None,None))[0]
        if selected in ('get_place_details','compare_places'):
            from app.tools.tool_registry import ToolRegistry
            draft_id=body.draft_id or conversation.get('draft_plan_id')
            if body.draft_id and conversation.get('draft_plan_id') and body.draft_id!=conversation['draft_plan_id']:
                raise Conflict('Active plan mismatch')
            args={**understanding._tool_arguments}
            if draft_id:args['draft_id']=draft_id
            if not args.get('city') and conversation.get('draft',{}).get('city'):
                args['city']=conversation['draft']['city']
            output=ToolRegistry(self.rec,body.user_id).execute(selected,args)
            conversation['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':output['message']}])
            memory.save(body.user_id,conversation)
            return {'conversation_id':conversation['conversation_id'],'intent':'view_trip',**output}
        if body.preview_only and selected in ('propose_itinerary_change','confirm_pending_change','cancel_pending_change','reoptimize_itinerary'):
            from app.tools.tool_registry import ToolRegistry
            registry=ToolRegistry(self.rec,body.user_id)
            draft_id=body.draft_id or conversation.get('draft_plan_id')
            if body.draft_id and conversation.get('draft_plan_id')!=body.draft_id:
                raise Conflict('Active plan mismatch')
            memory.save(body.user_id,conversation)
            if selected=='reoptimize_itinerary':
                old=registry.execute('get_current_plan',{'draft_id':draft_id})
                changed=registry.execute(selected,{'draft_id':draft_id,'expected_version':body.expected_version or old['version'],
                                                  'day':understanding.fields.modification_day})
                output={'status':'preview_updated','message':'Mình đã tối ưu lại thứ tự tham quan, giữ nguyên địa điểm và các điều kiện của chuyến đi.','trip':changed['result']}
            else:
                request=body.model_dump(exclude={'intent'})
                request['conversation_id']=conversation['conversation_id']
                output=registry.execute(selected,{'body':request,'fields':understanding.fields.model_dump(exclude_none=True)})
            conversation=memory.get(conversation['conversation_id'],body.user_id)
            if output.get('trip'):
                active=registry.execute('get_current_plan',{'draft_id':draft_id})
                conversation['draft']={k:v for k,v in active['request'].items() if k!='user_id'}
                conversation['trip_summary']=[{'day':d['day'],'places':[a['name'][:70] for a in d['activities'][:4]],'total_places':len(d['activities'])} for d in active['result']['days']]
                conversation.pop('pending_edit',None)
                conversation.pop('edit_proposal',None)
            conversation['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':output['message']}])
            memory.save(body.user_id,conversation)
            return {'conversation_id':conversation['conversation_id'],'intent':intent,**output}
        from app.modules.trip_planner.edit_references import readonly_edit_request
        mode=understanding.interaction_mode if understanding else None
        readonly=has_trip and (readonly_edit_request(body.message,include_proposals=mode!='confirm') or mode in ('consult','propose'))
        if body.preview_only and has_trip:
            from app.workflows.edit_proposal import handle
            proposal=handle(self.rec,body,conversation,understanding.fields.model_dump(exclude_none=True) if understanding else {},readonly,mode)
            if proposal:
                proposal['conversation_id']=conversation['conversation_id']
                conversation['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':proposal['message']}])
                memory.save(body.user_id,conversation)
                return proposal
        if readonly and understanding and understanding.answer and not re.search(r'\b(?:de xuat|thay)\b',text):
            return {'conversation_id':conversation['conversation_id'],'intent':'view_trip','status':'answered','message':understanding.answer}
        if readonly and intent in ('trip_planning','replanning','view_trip','general_chat'):intent='view_trip'
        if not readonly and has_trip and intent in ('view_trip','general_chat','out_of_scope') and re.search(r'\b(?:bo|xoa)\s+(?:dia diem|diem|cho)\b',text):
            # Explicit destructive verbs must not be interpreted as a read-only view;
            # resolving the actual target and validation still precede every write.
            intent='replanning'
        if not body.use_llm and intent=='place_search' and re.match(r'^(?:toi|minh) thich\b',text):intent='trip_planning'
        if intent in ('place_search','recommendation','travel_qa','out_of_scope'):
            from app.core.chat_scope import OUT_OF_SCOPE_RESPONSE
            answer=OUT_OF_SCOPE_RESPONSE
            conversation['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':answer}])
            memory.save(body.user_id,conversation)
            return {'conversation_id':conversation['conversation_id'],'intent':'general_chat',
                    'status':'out_of_scope','message':answer,'result':{'answer':answer}}
        if intent=='new_trip':
            # A confirmed new-trip intent starts a separate creation workflow.
            # The conversational control tool itself grants no mutation rights.
            from app.tools.llm_selection import bind_selection
            bind_selection('create_itinerary','execute')
            from app.modules.trip_planner.requirement_extractor import RequirementExtractor
            fresh=memory.get(None,body.user_id)
            # Reset the prior task, not the explicit information in this message.
            # Keep the original user text too, so the next LLM turn can recover
            # details not recognized by the offline seed parser without guessing.
            seed=RequirementExtractor(self.rec.store).extract(body.message,{},False)['draft']
            fresh['draft']={k:v for k,v in seed.items() if v not in (None,[],{})}
            labels={'city':'điểm đến','days':'số ngày đi'}
            missing=[label for key,label in labels.items() if not fresh['draft'].get(key)]
            if not missing:
                memory.save(body.user_id,fresh)
                clone=body.model_copy(update={'conversation_id':fresh['conversation_id'],'draft_id':None,
                    'trip_id':None,'expected_version':None,'intent':'trip_planning','context':{}})
                if body.preview_only:
                    from app.workflows.draft_planning_workflow import DraftPlanningWorkflow
                    return {'intent':'trip_planning',**DraftPlanningWorkflow(self.rec).chat(clone)}
                return {'intent':'trip_planning',**TripPlannerAgent(self.rec).run(clone)}
            answer=('Mình bắt đầu chuyến đi mới nhé. Bạn cho mình biết thêm '+' và '.join(missing[:2])+' nhé?'
                    if missing else 'Mình đã ghi nhận yêu cầu cho chuyến đi mới, tách biệt với lịch trước đó.')
            fresh['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':answer}])
            memory.save(body.user_id,fresh)
            return {'conversation_id':fresh['conversation_id'],'status':'new_trip','trip':None,'message':answer}
        if intent in ('cancel_action','view_trip','restore_trip'):
            from app.database.repositories.trip_draft_repository import TripDraftRepository
            conv=conversation
            draft_id=body.draft_id or conv.get('draft_plan_id')
            if intent=='cancel_action':
                conv.pop('pending_edit',None)
                conv.pop('edit_proposal',None)
                answer='Mình đã hủy thao tác đang chờ; lịch trình được giữ nguyên.'
                conv['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':answer}]);memory.save(body.user_id,conv)
                return {'conversation_id':conv['conversation_id'],'status':'cancelled','message':answer}
            if not draft_id:return {'conversation_id':conv['conversation_id'],'status':'needs_clarification','message':'Bạn chưa có bản lịch trình đang mở. Mình cùng tạo lịch trước nhé?'}
            repo=TripDraftRepository(self.rec.store)
            if intent=='view_trip':
                from app.tools.tool_registry import ToolRegistry
                draft=ToolRegistry(self.rec,body.user_id).execute('get_current_plan',{'draft_id':draft_id})
            else: draft=repo.get(draft_id,body.user_id)
            conv['draft_plan_id']=draft_id
            conv['draft']={k:v for k,v in draft['request'].items() if k!='user_id'}
            if intent=='restore_trip':
                from app.tools.tool_registry import ToolRegistry
                draft=ToolRegistry(self.rec,body.user_id).execute('undo_last_change',{'draft_id':draft_id,'expected_version':body.expected_version or draft['version']})
                conv['draft']={k:v for k,v in draft['request'].items() if k!='user_id'}
                conv.pop('pending_edit',None)
                conv.pop('edit_proposal',None)
            conv['trip_summary']=[{'day':d['day'],'places':[a['name'][:70] for a in d['activities'][:4]],'total_places':len(d['activities'])} for d in draft['result']['days']]
            answer=('Mình đã khôi phục bản lịch trước lần chỉnh gần nhất.' if intent=='restore_trip' else 'Đây là lịch trình hiện tại. '+draft['result']['summary'])
            if readonly and selected!='get_current_plan':
                answer=(understanding.answer if understanding and understanding.answer else 'Mình chưa áp dụng thay đổi nào. Bạn muốn mình phân tích thời gian hay đề xuất điểm thay thế cho phần nào của lịch?')
            conv['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':answer}]);memory.save(body.user_id,conv)
            return {'conversation_id':conv['conversation_id'],'intent':intent,'status':'preview_updated' if intent=='restore_trip' else 'preview_viewed','message':answer,'trip':draft['result']}
        if intent=='save_trip':
            from app.database.repositories.trip_draft_repository import TripDraftRepository
            from app.database.repositories.demo_trip_repository import DemoTripRepository
            draft_id=body.draft_id or conversation.get('draft_plan_id')
            if not draft_id:return {'conversation_id':conversation['conversation_id'],'status':'needs_clarification','message':'Bạn chưa có lịch trình để lưu. Mình cùng tạo lịch trước nhé?'}
            draft=TripDraftRepository(self.rec.store).get(draft_id,body.user_id)
            if body.expected_version is not None and body.expected_version!=draft['version']:raise Conflict('stale draft')
            known=conversation.get('saved_trip',{}) if conversation.get('saved_trip',{}).get('draft_id')==draft_id else {}
            saved=DemoTripRepository(self.rec.store).save(user_id=body.user_id,draft_id=draft_id,expected_draft_version=draft['version'],name=draft['result']['city'],trip_id=known.get('id'),expected_version=known.get('version'))
            metadata={k:saved[k] for k in ('id','name','version')}
            conversation['saved_trip']={**metadata,'draft_id':draft_id};memory.save(body.user_id,conversation)
            return {'conversation_id':conversation['conversation_id'],'status':'saved','message':'Mình đã lưu lịch trình cho bạn.','saved_trip_id':saved['id'],'saved_trip':metadata}
        if intent in ("trip_planning","replanning"):
            conversation['active_task']='trip_planning'
            if body.preview_only:
                from app.workflows.draft_planning_workflow import DraftPlanningWorkflow
                memory.save(body.user_id,conversation)
                body=body.model_copy(update={'conversation_id':conversation['conversation_id'],'intent':intent})
                return {'intent':intent,**DraftPlanningWorkflow(self.rec).chat(body,understanding=understanding)}
            fields=body.model_dump(exclude={"intent"})
            # Create the shared session before handing it to the planner workflow.
            memory.save(body.user_id,conversation)
            fields["conversation_id"]=conversation["conversation_id"]
            result=TripPlannerAgent(self.rec).run(ChatRequest.model_validate(fields),understanding=understanding)
            return {"intent":intent,**result}
        result={'status':'answered','answer':understanding.answer} if understanding and understanding.answer else direct
        conversation["messages"].extend([{"role":"user","text":body.message},{"role":"assistant","text":str(result.get("answer","Bạn muốn lên lịch chuyến đi như thế nào?"))}])
        memory.save(body.user_id,conversation)
        return {"intent":intent,"conversation_id":conversation["conversation_id"],"result":result}
