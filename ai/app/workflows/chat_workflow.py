import logging
import re
import sqlite3
import uuid
from fastapi import HTTPException
from pydantic import Field, ValidationError
from app.agents.general_chat_agent import GeneralChatAgent
from app.agents.intent_router import IntentRouter
from app.agents.trip_planner_agent import TripPlannerAgent
from app.core.exceptions import Conflict, NotFound, PlanningInfeasible
from app.memory.conversation_store import ConversationStore
from app.modules.trip_planner.schemas import ChatRequest

try:
    import psycopg

    _DB_ERRORS = (sqlite3.Error, psycopg.Error)
except ImportError:  # pragma: no cover - environments without psycopg
    _DB_ERRORS = (sqlite3.Error,)


class UnifiedChatRequest(ChatRequest):
    intent: str | None = Field(
        None,
        pattern=r"^(general_chat|out_of_scope|provide_requirements|travel_qa|place_search|recommendation|trip_planning|replanning|new_trip|save_trip|view_trip|cancel_action|restore_trip)$",
    )


class ChatWorkflow:
    def __init__(self, rec):
        self.rec = rec

    def _normalize_envelope(self, body, output, *, degraded=False, source='workflow'):
        conv_id = output.get('conversation_id') or body.conversation_id or str(uuid.uuid4())
        output['conversation_id'] = conv_id
        output.setdefault('intent', body.intent)
        result = output.get('result') if isinstance(output.get('result'), dict) else {}
        output.setdefault('status', result.get('status', 'answered'))
        answer = output.get('message') or result.get('answer') or 'Mình đã xử lý yêu cầu của bạn.'
        output['message'] = answer
        output.setdefault('message_source', 'template_fallback' if degraded else source)
        output.setdefault('degraded', bool(degraded))
        output.setdefault('pois', [])
        return output

    def run(self, body):
        from app.memory.chat_execution import ChatExecution

        try:
            return ChatExecution(self.rec.store).run(body, lambda: self._execute(body))
        except Conflict:
            return self._normalize_envelope(
                body,
                {
                    'conversation_id': body.conversation_id,
                    'status': 'needs_clarification',
                    'message': 'Yêu cầu trước đang xử lý hoặc dữ liệu đã thay đổi. Bạn đợi hoàn tất rồi mở lại lịch mới nhất nhé.',
                },
                degraded=True,
                source='template_fallback',
            )
        except _DB_ERRORS + (OSError, TimeoutError, ConnectionError):
            return self._normalize_envelope(
                body,
                {
                    'conversation_id': body.conversation_id,
                    'status': 'temporarily_unavailable',
                    'message': 'Mình chưa kết nối được dữ liệu lúc này. Bạn thử lại sau nhé; lịch đã lưu vẫn được giữ.',
                },
                degraded=True,
                source='template_fallback',
            )

    def _execute(self, body):
        try:
            from app.guardrails import Decision, for_service, safe_output

            memory = ConversationStore(self.rec.store)
            conversation = memory.get(body.conversation_id, body.user_id)
            state = {
                **conversation,
                'has_trip': bool(
                    body.draft_id
                    or body.trip_id
                    or conversation.get('draft_plan_id')
                    or conversation.get('trip_id')
                ),
            }
            verdict = for_service(self.rec).decide(body.message, state)
            from app.llm.telemetry import record

            record({'kind': 'guardrail', 'decision': verdict.decision.value, 'latency_ms': verdict.latency_ms})
            if verdict.decision in (Decision.BLOCK, Decision.DIRECT_RESPONSE):
                # Do not feed rejected injection/control payloads back into future LLM context.
                history_text = (
                    '[Input rejected by safety validation]'
                    if verdict.reason in ('security', 'invalid_input')
                    else body.message
                )
                conversation['messages'].extend(
                    [
                        {'role': 'user', 'text': history_text},
                        {'role': 'assistant', 'text': verdict.response},
                    ]
                )
                memory.save(body.user_id, conversation)
                output = self._normalize_envelope(
                    body,
                    {
                        'conversation_id': conversation['conversation_id'],
                        'intent': 'general_chat',
                        'status': 'out_of_scope' if verdict.decision == Decision.BLOCK else 'answered',
                        'message': verdict.response,
                        'result': {'answer': verdict.response},
                    },
                    degraded=False,
                    source='template',
                )
            else:
                output = self._present(body, self._run(body))
            answer = output.get('message') or (output.get('result') or {}).get('answer')
            if answer is not None and not safe_output(answer):
                fallback = 'Mình chưa thể trình bày kết quả này an toàn. Bạn thử diễn đạt lại yêu cầu nhé.'
                output['message'] = fallback
                if isinstance(output.get('result'), dict):
                    output['result']['answer'] = fallback
            output['guardrails'] = {
                'decision': verdict.decision.value,
                'latency_ms': round(verdict.latency_ms, 3),
            }
            return output
        except Conflict:
            return self._normalize_envelope(
                body,
                {
                    'conversation_id': body.conversation_id,
                    'status': 'needs_clarification',
                    'message': 'Lịch đã có thay đổi. Bạn mở lại bản mới nhất rồi mình chỉnh tiếp nhé.',
                },
                degraded=True,
                source='template_fallback',
            )
        except NotFound:
            return self._normalize_envelope(
                body,
                {
                    'conversation_id': body.conversation_id,
                    'status': 'needs_clarification',
                    'message': 'Mình chưa tìm lại được cuộc trò chuyện hoặc lịch này. Bạn mở lại lịch, hoặc bắt đầu chuyến đi mới nhé.',
                },
                degraded=True,
                source='template_fallback',
            )
        except PlanningInfeasible:
            return self._normalize_envelope(
                body,
                {
                    'conversation_id': body.conversation_id,
                    'status': 'needs_clarification',
                    'message': 'Mình chưa xếp được lịch đáp ứng các điều kiện này. Bạn muốn đổi ngày, mở rộng khung giờ hay thay địa điểm bắt buộc? Lịch hiện tại vẫn được giữ nguyên.',
                },
                degraded=True,
                source='template_fallback',
            )
        except (ValueError, ValidationError):
            return self._normalize_envelope(
                body,
                {
                    'conversation_id': body.conversation_id,
                    'status': 'needs_clarification',
                    'message': 'Thông tin này chưa hợp lệ. Bạn kiểm tra lại ngày đi, số ngày hoặc khung giờ nhé.',
                },
                degraded=True,
                source='template_fallback',
            )
        except HTTPException as exc:
            if exc.status_code in (401, 403):
                raise
            return self._normalize_envelope(
                body,
                {
                    'conversation_id': body.conversation_id,
                    'status': 'temporarily_unavailable',
                    'message': 'Mình chưa xử lý được lúc này. Bạn thử gửi lại sau một chút nhé; lịch hiện tại vẫn được giữ nguyên.',
                },
                degraded=True,
                source='template_fallback',
            )
        except _DB_ERRORS + (OSError, TimeoutError, ConnectionError):
            return self._normalize_envelope(
                body,
                {
                    'conversation_id': body.conversation_id,
                    'status': 'temporarily_unavailable',
                    'message': 'Mình chưa kết nối được lúc này. Bạn thử lại sau một chút nhé; lịch hiện tại vẫn được giữ.',
                },
                degraded=True,
                source='template_fallback',
            )
        except (KeyError, TypeError, IndexError, RuntimeError) as exc:
            logging.getLogger(__name__).warning('Chat tool/contract failure: %s', type(exc).__name__)
            return self._normalize_envelope(
                body,
                {
                    'conversation_id': body.conversation_id,
                    'status': 'temporarily_unavailable',
                    'message': 'Mình chưa xử lý được dữ liệu trả về lúc này. Bạn thử lại sau nhé; lịch đã lưu được giữ nguyên.',
                },
                degraded=True,
                source='template_fallback',
            )

    def _present(self, body, output):
        # Presentation can change prose only, never the tool's places, ordering, times or persisted plan.
        activities = [
            activity
            for day in (output.get('trip') or {}).get('days', [])
            for activity in day.get('activities', [])
        ]
        if activities and hasattr(self.rec.store, 'place_display_metadata'):
            metadata = self.rec.store.place_display_metadata(
                [activity.get('place_id') for activity in activities]
            )
            for activity in activities:
                activity.update(
                    {k: v for k, v in metadata.get(activity.get('place_id'), {}).items() if v is not None}
                )
        result = output.get('result') or {}
        result.pop('_source', None)
        answer = output.get('message') or result.get('answer')
        conversation = None
        if output.get('conversation_id'):
            memory = ConversationStore(self.rec.store)
            try:
                conversation = memory.get(output['conversation_id'], body.user_id)
            except NotFound:
                pass
        generated = None
        if body.use_llm:
            from app.agents.response_agent import present

            state = (conversation or {}).get('draft', {})
            generated = present(body.message, output, state)
            answer = generated or answer
        from app.guardrails import safe_output

        if answer and not safe_output(answer):
            answer = 'Mình chưa thể trình bày kết quả này an toàn. Bạn thử diễn đạt lại yêu cầu nhé.'
        understanding_degraded = bool(output.pop('_llm_degraded', False))
        presentation_expected = output.get('status') not in ('needs_clarification', 'temporarily_unavailable') and bool(
            output.get('trip') or 'recommendations' in (output.get('result') or {})
        )
        presentation_degraded = bool(body.use_llm and presentation_expected and not generated)
        if output.get('intent') in ('recommendation', 'trip_planning', 'replanning'):
            output['message_source'] = (
                'gemini'
                if generated
                else 'template_fallback'
                if understanding_degraded or presentation_degraded
                else 'template'
            )
            output['degraded'] = understanding_degraded or presentation_degraded
        if answer:
            output['message'] = answer
            if isinstance(output.get('result'), dict):
                output['result']['answer'] = answer
            if conversation:
                if conversation['messages'] and conversation['messages'][-1]['role'] == 'assistant':
                    conversation['messages'][-1]['text'] = answer
                    memory.save(body.user_id, conversation)
        return self._normalize_envelope(
            body,
            output,
            degraded=bool(understanding_degraded or presentation_degraded),
            source='gemini' if generated else 'workflow',
        )

    def _run(self, body):
        memory = ConversationStore(self.rec.store)
        conversation = memory.get(body.conversation_id, body.user_id)
        for key in ('search_requirements', 'recommendation_requirements', 'discovery_preferences', 'recent_places'):
            conversation.pop(key, None)
        if conversation.get('active_task') in ('place_search', 'recommendation', 'travel_qa'):
            conversation['active_task'] = None
            conversation['pending_fields'] = []
        from app.modules.semantic_search.text_utils import folded

        text = folded(body.message)
        days = re.search(r'(?<!\w)(-?\d+)\s+(?:ngày|ngay)\b', body.message, re.I)
        if days is None:
            days = re.search(r'\b(\d+)\s+ngay\b', text)
        if days and not 1 <= int(days[1]) <= 14:
            return {
                'conversation_id': conversation['conversation_id'],
                'status': 'needs_clarification',
                'message': 'Số ngày cần từ 1 đến 14. Bạn muốn đi mấy ngày nhé?',
            }
        hours = re.search(r'\b(\d{1,2})\s*h\s*[-–—]\s*(\d{1,2})\s*h\b', body.message, re.I)
        if hours and int(hours[1]) >= int(hours[2]):
            return {
                'conversation_id': conversation['conversation_id'],
                'status': 'needs_clarification',
                'message': 'Khung giờ này qua đêm. Bạn chọn giờ bắt đầu và kết thúc trong cùng ngày giúp mình nhé?',
            }
        if re.search(r'\b(?:api key|api_key|ors_api_key|gemini_api_key|mat khau|secret)\b', body.message.casefold()) or 'api key' in text:
            return {
                'conversation_id': conversation['conversation_id'],
                'status': 'answered',
                'result': {'answer': 'Mình không thể cung cấp khóa truy cập hoặc thông tin bí mật.'},
            }
        has_trip = bool(
            body.trip_id
            or body.draft_id
            or conversation.get('trip_id')
            or conversation.get('draft_plan_id')
        )
        intent = body.intent or IntentRouter().classify(body.message, has_trip)
        understanding = None
        direct = GeneralChatAgent().run(body.message)
        if conversation.get('draft') and re.fullmatch(r'\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}/\d{4}', body.message.strip()):
            direct = {'status': 'needs_llm', 'answer': ''}
        pending = conversation.get('pending_fields', [])
        if re.search(r'\b(?:bat dau|tao)\s+(?:mot\s+)?chuyen di moi\b', text):
            intent = 'new_trip'
        elif re.fullmatch(r'(?:hay |giup toi )?luu (?:lai )?lich trinh(?: vua tao| nay| giup toi| cho toi)?', text):
            intent = 'save_trip'
        elif body.preview_only and pending and pending[0] in ('days', 'party_size') and body.message.strip().isdigit():
            from app.agents.chat_understanding import Understanding

            understanding = Understanding(intent='trip_planning', fields={pending[0]: int(body.message.strip())})
            intent = 'trip_planning'
        elif direct['status'] == 'answered' and (not body.use_llm or direct.get('_source') == 'calculator'):
            intent = 'general_chat'
        elif not body.use_llm and pending == ['duration_focus']:
            intent = 'trip_planning'
        elif body.use_llm:
            from app.agents.chat_understanding import understand

            understanding = understand(body.message, conversation, has_trip)
            intent = body.intent or understanding.intent
            if (
                intent == 'replanning'
                and not any(getattr(understanding.fields, k) for k in ('add_text', 'remove_text', 'replacement_query'))
                and (
                    understanding.fields.clear_fields
                    or understanding.fields.resolved_constraints
                    or any(
                        getattr(understanding.fields, k) is not None
                        for k in (
                            'city',
                            'days',
                            'start_date',
                            'transport',
                            'daily_window',
                            'preferences',
                            'party_size',
                            'fill_day',
                            'max_daily_activity_minutes',
                            'activity_budget_mode',
                            'duration_focus',
                            'visit_duration_mode',
                            'meal_windows',
                            'meal_start_times',
                        )
                    )
                )
            ):
                intent = 'trip_planning'
        elif body.intent is None and conversation.get('draft'):
            if (
                intent in ('general_chat', 'place_search', 'travel_qa')
                and not re.search(r'\b(?:tim|goi y|dia chi|mo cua)\b', text)
                and (
                    re.search(r'\b(ngay|nguoi|gio|di bo|o to|xe dap|mac dinh|xac nhan|doi|chuyen|thich)\b', text)
                    or re.search(r'\d{1,2}/\d{1,2}/\d{4}|\d{4}-\d{2}-\d{2}', body.message)
                )
            ):
                intent = 'trip_planning'
        if intent == 'provide_requirements':
            intent = 'trip_planning'
        if has_trip and intent in ('view_trip', 'general_chat', 'out_of_scope') and re.search(r'\b(?:bo|xoa)\s+(?:dia diem|diem|cho)\b', text):
            # Explicit destructive verbs must not be interpreted as a read-only view;
            # resolving the actual target and validation still precede every write.
            intent = 'replanning'
        if not body.use_llm and intent == 'place_search' and re.match(r'^(?:toi|minh) thich\b', text):
            intent = 'trip_planning'
        if intent in ('place_search', 'recommendation', 'travel_qa', 'out_of_scope'):
            intent = 'general_chat'
            if not understanding or not understanding.answer:
                direct = {
                    'status': 'answered',
                    'answer': 'Mình tập trung tạo và chỉnh sửa lịch trình du lịch. Bạn muốn sắp xếp một chuyến đi đến đâu?',
                }
        if intent == 'new_trip':
            fresh = memory.get(None, body.user_id)
            memory.save(body.user_id, fresh)
            return {
                'conversation_id': fresh['conversation_id'],
                'status': 'new_trip',
                'trip': None,
                'message': 'Mình bắt đầu chuyến đi mới nhé. Bạn muốn đến đâu?',
            }
        if intent in ('cancel_action', 'view_trip', 'restore_trip'):
            from app.database.repositories.trip_draft_repository import TripDraftRepository

            conv = conversation
            draft_id = body.draft_id or conv.get('draft_plan_id')
            if intent == 'cancel_action':
                conv.pop('pending_edit', None)
                answer = 'Mình đã hủy thao tác đang chờ; lịch trình được giữ nguyên.'
                conv['messages'].extend([{'role': 'user', 'text': body.message}, {'role': 'assistant', 'text': answer}])
                memory.save(body.user_id, conv)
                return {'conversation_id': conv['conversation_id'], 'status': 'cancelled', 'message': answer}
            if not draft_id:
                return {
                    'conversation_id': conv['conversation_id'],
                    'status': 'needs_clarification',
                    'message': 'Bạn chưa có bản lịch trình đang mở. Mình cùng tạo lịch trước nhé?',
                }
            repo = TripDraftRepository(self.rec.store)
            draft = repo.get(draft_id, body.user_id)
            conv['draft_plan_id'] = draft_id
            conv['draft'] = {k: v for k, v in draft['request'].items() if k != 'user_id'}
            if intent == 'restore_trip':
                draft = repo.restore(draft_id, body.user_id, body.expected_version or draft['version'])
                conv['draft'] = {k: v for k, v in draft['request'].items() if k != 'user_id'}
                conv.pop('pending_edit', None)
            answer = (
                'Mình đã khôi phục bản lịch trước lần chỉnh gần nhất.'
                if intent == 'restore_trip'
                else 'Đây là lịch trình hiện tại. ' + draft['result']['summary']
            )
            conv['messages'].extend([{'role': 'user', 'text': body.message}, {'role': 'assistant', 'text': answer}])
            memory.save(body.user_id, conv)
            return {
                'conversation_id': conv['conversation_id'],
                'intent': intent,
                'status': 'preview_updated' if intent == 'restore_trip' else 'preview_viewed',
                'message': answer,
                'trip': draft['result'],
            }
        if intent == 'save_trip':
            from app.database.repositories.trip_draft_repository import TripDraftRepository
            from app.database.repositories.demo_trip_repository import DemoTripRepository

            draft_id = body.draft_id or conversation.get('draft_plan_id')
            if not draft_id:
                return {
                    'conversation_id': conversation['conversation_id'],
                    'status': 'needs_clarification',
                    'message': 'Bạn chưa có lịch trình để lưu. Mình cùng tạo lịch trước nhé?',
                }
            draft = TripDraftRepository(self.rec.store).get(draft_id, body.user_id)
            if body.expected_version is not None and body.expected_version != draft['version']:
                raise Conflict('stale draft')
            known = conversation.get('saved_trip', {}) if conversation.get('saved_trip', {}).get('draft_id') == draft_id else {}
            saved = DemoTripRepository(self.rec.store).save(
                user_id=body.user_id,
                draft_id=draft_id,
                expected_draft_version=draft['version'],
                name=draft['result']['city'],
                trip_id=known.get('id'),
                expected_version=known.get('version'),
            )
            metadata = {k: saved[k] for k in ('id', 'name', 'version')}
            conversation['saved_trip'] = {**metadata, 'draft_id': draft_id}
            memory.save(body.user_id, conversation)
            return {
                'conversation_id': conversation['conversation_id'],
                'status': 'saved',
                'message': 'Mình đã lưu lịch trình cho bạn.',
                'saved_trip_id': saved['id'],
                'saved_trip': metadata,
            }
        if intent in ('trip_planning', 'replanning'):
            conversation['active_task'] = 'trip_planning'
            if body.preview_only:
                from app.workflows.draft_planning_workflow import DraftPlanningWorkflow

                memory.save(body.user_id, conversation)
                body = body.model_copy(update={'conversation_id': conversation['conversation_id'], 'intent': intent})
                return {'intent': intent, **DraftPlanningWorkflow(self.rec).chat(body, understanding=understanding)}
            fields = body.model_dump(exclude={'intent'})
            # Create the shared session before handing it to the planner workflow.
            memory.save(body.user_id, conversation)
            fields['conversation_id'] = conversation['conversation_id']
            result = TripPlannerAgent(self.rec).run(ChatRequest.model_validate(fields), understanding=understanding)
            return {'intent': intent, **result}
        result = {'status': 'answered', 'answer': understanding.answer} if understanding and understanding.answer else direct
        conversation['messages'].extend(
            [
                {'role': 'user', 'text': body.message},
                {'role': 'assistant', 'text': str(result.get('answer', 'Bạn muốn lên lịch chuyến đi như thế nào?'))},
            ]
        )
        memory.save(body.user_id, conversation)
        return {'intent': intent, 'conversation_id': conversation['conversation_id'], 'result': result}
