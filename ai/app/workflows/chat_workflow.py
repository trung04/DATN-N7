import re
from typing import Literal
from fastapi import HTTPException
from pydantic import BaseModel,ConfigDict,ValidationError
from pydantic import Field
from app.modules.trip_planner.schemas import Activity,ChatRequest,TripDay,TripResponse
from app.modules.recommendation.schemas import RecommendationItem
from app.modules.semantic_search.schemas import PlaceSearchRequest
from app.agents.intent_router import IntentRouter
from app.agents.general_chat_agent import GeneralChatAgent
from app.agents.travel_qa_agent import TravelQAAgent
from app.agents.place_search_agent import PlaceSearchAgent
from app.agents.trip_planner_agent import TripPlannerAgent
from app.memory.conversation_store import ConversationStore
from app.core.exceptions import Conflict,NotFound,PlanningInfeasible

class UnifiedChatRequest(ChatRequest):
    intent: str | None = Field(None,pattern=r"^(general_chat|out_of_scope|provide_requirements|travel_qa|place_search|recommendation|trip_planning|replanning|new_trip|save_trip)$")

class ChatTripActivity(Activity):
    address: str | None = None
    description: str | None = None
    rating: float | None = None
    review_count: int | None = None
    image_url: str | None = None

class ChatTripDay(TripDay):
    activities: list[ChatTripActivity]

class ChatTripPreview(TripResponse):
    days: list[ChatTripDay]
    draft_id: str = Field(min_length=1,max_length=128)
    preview_only: Literal[True]
    saved: Literal[False]

class UnifiedChatResponse(BaseModel):
    model_config=ConfigDict(extra='allow',str_strip_whitespace=True)
    conversation_id: str = Field(min_length=1,max_length=128)
    intent: str | None = Field(None,max_length=40)
    status: str = Field(min_length=1,max_length=80)
    message: str = Field(min_length=1,max_length=2000)
    message_source: Literal['gemini','template_fallback','template','workflow']
    degraded: bool
    pois: list[RecommendationItem] = Field(default_factory=list,max_length=100)
    trip: ChatTripPreview | None = None
    result: dict | None = None

class ChatWorkflow:
    def __init__(self,rec):self.rec=rec
    def run(self,body):
        try:return self._present(body,self._run(body))
        except Conflict:
            return self._failure(body,'needs_clarification','Lịch đã có thay đổi. Bạn mở lại bản mới nhất rồi mình chỉnh tiếp nhé.')
        except NotFound:
            return self._failure(body,'needs_clarification','Mình chưa tìm lại được cuộc trò chuyện hoặc lịch này. Bạn mở lại lịch, hoặc bắt đầu chuyến đi mới nhé.')
        except PlanningInfeasible:
            return self._failure(body,'needs_clarification','Mình chưa xếp được lịch đáp ứng các điều kiện này. Bạn muốn đổi ngày, mở rộng khung giờ hay thay địa điểm bắt buộc? Lịch hiện tại vẫn được giữ nguyên.')
        except (ValueError,ValidationError):
            return self._failure(body,'needs_clarification','Thông tin này chưa hợp lệ. Bạn kiểm tra lại ngày đi, số ngày hoặc khung giờ nhé.')
        except HTTPException as exc:
            if exc.status_code in (401,403):raise
            return self._failure(body,'temporarily_unavailable','Mình chưa xử lý được lúc này. Bạn thử gửi lại sau một chút nhé; lịch hiện tại vẫn được giữ nguyên.')
        except (TimeoutError,ConnectionError):
            return self._failure(body,'temporarily_unavailable','Mình chưa kết nối được lúc này. Bạn thử lại sau một chút nhé; lịch hiện tại vẫn được giữ.')

    def _failure(self,body,status,message):
        conversation_id=body.conversation_id
        if not conversation_id:
            conversation_id=ConversationStore(self.rec.store).get(None,body.user_id)['conversation_id']
        return {'conversation_id':conversation_id,'intent':body.intent,'status':status,'message':message,
                'message_source':'template_fallback','degraded':True,'pois':[],'trip':None}

    def _present(self,body,output):
        # Presentation can change prose only, never the tool's places, ordering, times or persisted plan.
        activities = [activity for day in (output.get('trip') or {}).get('days', []) for activity in day.get('activities', [])]
        if activities and hasattr(self.rec.store, 'place_display_metadata'):
            metadata = self.rec.store.place_display_metadata([activity.get('place_id') for activity in activities])
            for activity in activities:
                activity.update(metadata.get(activity.get('place_id'), {}))
        result=output.get('result') or {}
        result.pop('_source',None)
        answer=output.get('message') or result.get('answer')
        conversation=None
        if output.get('conversation_id'):
            memory=ConversationStore(self.rec.store)
            try:conversation=memory.get(output['conversation_id'],body.user_id)
            except NotFound:pass
        generated=None
        if body.use_llm:
            from app.agents.response_agent import present
            state=(conversation or {}).get('recommendation_requirements' if output.get('intent')=='recommendation' else 'draft',{})
            generated=present(body.message,output,state)
            answer=generated or answer
        if output.get('intent') in ('recommendation','trip_planning','replanning'):
            understanding_degraded=bool(output.pop('_llm_degraded',False))
            presentation_expected=output.get('status') not in ('needs_clarification','temporarily_unavailable') and bool(
                output.get('trip') or 'recommendations' in (output.get('result') or {}))
            presentation_degraded=bool(body.use_llm and presentation_expected and not generated)
            output['message_source']=('gemini' if generated else
                                      'template_fallback' if understanding_degraded or presentation_degraded else 'template')
            output['degraded']=understanding_degraded or presentation_degraded
            output.setdefault('pois',[])
            output.setdefault('trip',None)
        if answer:
            output['message']=answer
            if isinstance(output.get('result'),dict):output['result']['answer']=answer
            if conversation:
                if conversation['messages'] and conversation['messages'][-1]['role']=='assistant':
                    conversation['messages'][-1]['text']=answer
                    memory.save(body.user_id,conversation)
        output.setdefault('intent',body.intent)
        output.setdefault('status',result.get('status','answered'))
        output.setdefault('message',answer or 'Mình đã xử lý yêu cầu của bạn.')
        output.setdefault('message_source','gemini' if generated else 'workflow')
        output.setdefault('degraded',False)
        output.setdefault('pois',[])
        output.setdefault('trip',None)
        return output

    def _run(self,body):
        memory=ConversationStore(self.rec.store)
        conversation=memory.get(body.conversation_id,body.user_id)
        from app.modules.semantic_search.text_utils import folded
        text=folded(body.message)
        days=re.search(r'\b(\d+)\s+ngay\b',text)
        if days and not 1<=int(days[1])<=14:
            return {'conversation_id':conversation['conversation_id'],'status':'needs_clarification','message':'Số ngày cần từ 1 đến 14. Bạn muốn đi mấy ngày nhé?'}
        hours=re.search(r'\b(\d{1,2})\s*h\s*[-–—]\s*(\d{1,2})\s*h\b',body.message,re.I)
        if hours and int(hours[1])>=int(hours[2]):
            return {'conversation_id':conversation['conversation_id'],'status':'needs_clarification','message':'Khung giờ này qua đêm. Bạn chọn giờ bắt đầu và kết thúc trong cùng ngày giúp mình nhé?'}
        if re.search(r'\b(?:api key|api_key|ors_api_key|gemini_api_key|mat khau|secret)\b',body.message.casefold()) or 'api key' in text:
            return {'conversation_id':conversation['conversation_id'],'status':'answered','result':{'answer':'Mình không thể cung cấp khóa truy cập hoặc thông tin bí mật.'}}
        has_trip=bool(body.trip_id or body.draft_id or conversation.get("trip_id") or conversation.get('draft_plan_id'))
        intent=body.intent or IntentRouter().classify(body.message,has_trip)
        understanding=None
        llm_degraded=False
        direct=GeneralChatAgent().run(body.message)
        if conversation.get('draft') and re.fullmatch(r'\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}/\d{4}',body.message.strip()):
            direct={'status':'needs_llm','answer':''}
        pending=conversation.get('pending_fields',[])
        if re.search(r'\b(?:bat dau|tao)\s+(?:mot\s+)?chuyen di moi\b',text):
            intent='new_trip'
        elif re.fullmatch(r'(?:hay |giup toi )?luu (?:lai )?lich trinh(?: vua tao| nay| giup toi| cho toi)?',text):
            intent='save_trip'
        elif body.preview_only and pending and pending[0] in ('days','party_size') and body.message.strip().isdigit():
            from app.agents.chat_understanding import Understanding
            understanding=Understanding(intent='trip_planning',fields={pending[0]:int(body.message.strip())})
            intent='trip_planning'
        elif direct['status']=='answered' and (not body.use_llm or direct.get('_source')=='calculator'):
            intent='general_chat'
        elif not body.use_llm and pending==['duration_focus']:
            intent='trip_planning'
        elif body.use_llm:
            from app.agents.chat_understanding import understand
            try:
                understanding=understand(body.message,conversation,has_trip)
            except HTTPException:
                if body.intent not in ('recommendation','trip_planning') or not body.context:
                    raise
                llm_degraded=True
            if understanding:
                intent=body.intent or understanding.intent
                if intent=='replanning' and not any(getattr(understanding.fields,k) for k in ('add_text','remove_text','replacement_query')) and (understanding.fields.clear_fields or understanding.fields.resolved_constraints or any(getattr(understanding.fields,k) is not None for k in ('city','days','start_date','transport','daily_window','preferences','party_size','fill_day','max_daily_activity_minutes','activity_budget_mode','duration_focus','visit_duration_mode','meal_windows','meal_start_times'))):
                    intent='trip_planning'
        elif body.intent is None and conversation.get('draft'):
            from app.modules.semantic_search.text_utils import folded
            text=folded(body.message)
            if intent=='general_chat' and (re.search(r'\b(ngay|nguoi|gio|di bo|o to|xe dap|mac dinh|xac nhan|doi|chuyen|thich)\b',text) or re.search(r'\d{1,2}/\d{1,2}/\d{4}|\d{4}-\d{2}-\d{2}',body.message)):intent='trip_planning'
        if intent=='out_of_scope':intent='general_chat'
        if intent=='provide_requirements':
            intent=conversation.get('active_task') or ('trip_planning' if conversation.get('draft') else None)
            if intent not in ('trip_planning','replanning','recommendation','place_search'):
                return {'conversation_id':conversation['conversation_id'],'status':'needs_clarification',
                        'message':(understanding.answer if understanding else '') or 'Bạn muốn dùng thông tin này để tìm địa điểm, nhận gợi ý hay lập lịch trình?'}
        if understanding and understanding.clarification_required and intent in ('place_search','travel_qa'):
            question=understanding.answer or 'Bạn làm rõ địa điểm hoặc tiêu chí muốn tìm giúp mình nhé?'
            conversation['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':question}])
            memory.save(body.user_id,conversation)
            return {'conversation_id':conversation['conversation_id'],'status':'needs_clarification','message':question}
        if intent=='new_trip':
            fresh=memory.get(None,body.user_id);memory.save(body.user_id,fresh)
            return {'conversation_id':fresh['conversation_id'],'status':'new_trip','trip':None,'message':'Mình bắt đầu chuyến đi mới nhé. Bạn muốn đến đâu?'}
        if intent=='recommendation':
            from app.modules.recommendation.schemas import RecommendationRequest
            from app.tools.tool_registry import ToolRegistry
            saved=conversation.setdefault('recommendation_requirements',{})
            if understanding:
                for key in ('preferences','city'):
                    value=getattr(understanding.fields,key)
                    if value is not None:saved[key]=value
            # The typed Web context is already validated and must remain authoritative;
            # Gemini may fill missing fields but cannot replace these explicit values.
            supplied_preferences=body.context.get('preferences')
            if isinstance(supplied_preferences,list) and supplied_preferences:
                saved['preferences']=supplied_preferences
            supplied_city=body.context.get('city')
            if isinstance(supplied_city,str) and supplied_city.strip():saved['city']=supplied_city
            conversation['active_task']='recommendation'
            prefs=saved.get('preferences',conversation.get('draft',{}).get('preferences') or self.rec.store.preferences(body.user_id))
            memory.save(body.user_id,conversation)
            if not prefs and not self.rec.store.interactions(body.user_id) and body.intent is None:
                return {'conversation_id':conversation['conversation_id'],'status':'needs_clarification','message':'Bạn thích trải nghiệm nào, chẳng hạn thiên nhiên, văn hóa hay ẩm thực?'}
            request=RecommendationRequest(user_id=body.user_id,preferences=prefs or None,
                mode='personalized_mmr' if self.rec.store.interactions(body.user_id) else 'content_rating',
                query=body.message[:2000],
                city=saved.get('city') or conversation.get('draft',{}).get('city'))
            if understanding and understanding.clarification_required and body.intent is None:
                conversation['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':understanding.answer}])
                memory.save(body.user_id,conversation)
                return {'conversation_id':conversation['conversation_id'],'status':'needs_clarification','message':understanding.answer}
            result=ToolRegistry(self.rec,body.user_id).execute('recommend',{'request':request.model_dump(mode='json')})
            message=(f"Mình tìm được {result['total']} gợi ý phù hợp với yêu cầu của bạn."
                     if result['total'] else 'Mình chưa tìm thấy địa điểm phù hợp. Bạn thử đổi tiêu chí hoặc khu vực nhé?')
            result['answer']=message
            conversation['recent_places']=[{'place_id':p['place_id'],'name':p['name'][:200]} for p in result['recommendations'][:3]]
            conversation['messages'].extend([{'role':'user','text':body.message},{'role':'assistant','text':message}])
            memory.save(body.user_id,conversation)
            return {'conversation_id':conversation['conversation_id'],'intent':intent,
                    'status':'answered' if result['total'] else 'no_results','message':message,
                    'pois':result['recommendations'],'trip':None,'result':result,'_llm_degraded':llm_degraded}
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
                planning_body=body.model_copy(update={'conversation_id':conversation['conversation_id'],'intent':intent,
                                                       'use_llm':body.use_llm and not llm_degraded})
                response={'intent':intent,**DraftPlanningWorkflow(self.rec).chat(planning_body,understanding=understanding),
                          '_llm_degraded':llm_degraded}
                response['pois']=[]
                return response
            fields=body.model_dump(exclude={"intent"})
            # Create the shared session before handing it to the planner workflow.
            memory.save(body.user_id,conversation)
            fields["conversation_id"]=conversation["conversation_id"]
            result=TripPlannerAgent(self.rec).run(ChatRequest.model_validate(fields),understanding=understanding)
            return {"intent":intent,**result}
        if intent=="place_search":
            conversation['active_task']='place_search'
            city=understanding.fields.city or conversation.get('draft',{}).get('city') if understanding else None
            result=PlaceSearchAgent(self.rec).search(PlaceSearchRequest(query=body.message[:2000],filters={'city':city} if city else {}))
            result['answer']=f"Mình tìm được {len(result['results'])} địa điểm trong dữ liệu hiện có." if result['results'] else 'Mình chưa tìm thấy địa điểm phù hợp trong dữ liệu hiện có. Bạn thử đổi khu vực hoặc tiêu chí nhé?'
            conversation['recent_places']=[{'place_id':p['place_id'],'name':p['name'][:200]} for p in result['results'][:3]]
        elif intent=="travel_qa":
            from app.modules.semantic_search.text_utils import folded
            names=understanding.fields.required_place_names or [] if understanding else []
            known=[p for p in conversation.get('recent_places',[]) if folded(p['name']) in {folded(n) for n in names}]
            query=' '.join(names+[body.message]) if names else body.message
            result=TravelQAAgent(self.rec).run(query[:2000],place_id=known[0]['place_id'] if len(known)==1 else None,requested_names=names)
            if result.get('facts'):conversation['recent_places']=[{'place_id':p['place_id'],'name':p['name'][:200]} for p in result['facts'][:3]]
        else:result={'status':'answered','answer':understanding.answer} if understanding and understanding.answer else direct
        conversation["messages"].extend([{"role":"user","text":body.message},{"role":"assistant","text":str(result.get("answer","Đã trả kết quả tìm kiếm"))}])
        memory.save(body.user_id,conversation)
        return {"intent":intent,"conversation_id":conversation["conversation_id"],"result":result}
