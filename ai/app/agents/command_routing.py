"""Explicit commands select a business task; models extract arguments, never authority."""
import re,json
from contextvars import ContextVar
from contextlib import contextmanager

COMMAND_INTENT_MAP={
    '/search':'SEARCH_PLACES','/recommend':'RECOMMEND_PLACES',
    '/plan':'CREATE_TRIP','/edit':'MODIFY_TRIP','/add':'ADD_PLACE',
    '/remove':'REMOVE_PLACE','/replace':'REPLACE_PLACE','/optimize':'OPTIMIZE_ROUTE',
    '/compare':'COMPARE_PLACES','/detail':'PLACE_DETAIL','/summarize':'SUMMARIZE_TRIP','/help':'HELP',
}
COMMAND_TO_TOOL={'/plan':'create_itinerary','/edit':'modify_itinerary','/add':'propose_itinerary_change',
    '/remove':'modify_itinerary','/replace':'modify_itinerary','/optimize':'reoptimize_itinerary',
    '/compare':'compare_places','/detail':'get_place_details','/summarize':'get_current_plan'}
_command=ContextVar('explicit_trip_command',default=None)


def parse_command(message):
    match=re.match(r'^\s*(/[^\s]+)(?:\s+([\s\S]*))?$',message)
    if not match:return None
    command=match[1].lower()
    return ('/recommend' if command=='/recommendation' else command,(match[2] or '').strip())


def current_command():return _command.get()


@contextmanager
def command_scope(command):
    token=_command.set(command)
    try:yield
    finally:_command.reset(token)


def understand_command(command,content,conversation,has_trip,use_llm):
    from .chat_understanding import Understanding
    from app.tools.llm_selection import bind_selection
    tool=COMMAND_TO_TOOL[command]
    from app.modules.trip_planner.travel_pace import pace_change
    pace=pace_change(content) if command=='/edit' and has_trip else None
    if pace:
        bind_selection(tool,'execute')
        return Understanding(intent='trip_planning',interaction_mode='execute',fields={'travel_pace':pace})
    if command=='/remove':
        from app.modules.trip_planner.edit_references import readonly_edit_request
        # Explicit single-name removal needs no model extraction. The planner
        # still resolves it against the full owner-bound plan and rejects ambiguity.
        match=re.fullmatch(r'(?:bỏ|xóa|loại bỏ)\s+([^,;.!?\n]{1,120})[.!?]?',content.strip(),re.I)
        if match and not readonly_edit_request(content) and not re.search(r'\b(?:ngày|thêm|thay|và|nếu|không|đừng)\b|\d{1,2}/',match[1],re.I):
            bind_selection(tool,'execute')
            return Understanding(intent='replanning',interaction_mode='execute',fields={'remove_text':match[1].strip()})
    if command=='/summarize' or command=='/optimize' and not content:
        bind_selection(tool,'consult' if command=='/summarize' else 'execute')
        return Understanding(intent='view_trip' if command=='/summarize' else 'replanning',interaction_mode='consult' if command=='/summarize' else 'execute')
    if not use_llm:
        if command!='/plan':raise ValueError('Command arguments need structured interpretation')
        # The ordinary offline extraction path handles /plan; no extra model call.
        bind_selection(tool,'execute')
        return Understanding(intent='trip_planning',interaction_mode='execute')
    from app.tools.function_proposals import declarations,interpret_proposal,INSTRUCTION
    from app.llm.client import GeminiClient
    from .chat_understanding import ORCHESTRATION_SYSTEM
    available=declarations(Understanding,has_trip)
    allowed=[item for item in available if item['name'] in (tool,'continue_conversation')]
    if command=='/add':
        from app.tools.addition_contract import AdditionArguments
        from app.llm.client import generation_schema
        allowed=[{**item,'description':'Add a named venue/place query OR supplement experiences in the active itinerary. Distinguish these goals. Return only addition arguments; do not repeat dates, windows or the full trip requirements.',
                  'parametersJsonSchema':generation_schema(AdditionArguments.model_json_schema())} if item['name']==tool else item for item in allowed]
    if command=='/replace':
        from app.tools.replacement_contract import ReplacementArguments
        from app.llm.client import generation_schema
        allowed=[{**item,'parametersJsonSchema':generation_schema(ReplacementArguments.model_json_schema()),'description':'Replace exactly one existing stop using target and query; report additional requests separately. Do not add a stop independently.'} if item['name']==tool else item for item in allowed]
    if not any(item['name']==tool for item in allowed):raise ValueError('Command unavailable in this state')
    instruction=(f'Explicit command {command} fixes business intent {COMMAND_INTENT_MAP[command]}. '
        f'Extract only arguments for {tool}; do not reclassify the task or choose a different tool. '
        'If missing/ambiguous/contradictory, use continue_conversation with intent general_chat to ask a focused question, never new_trip. '
        'Preserve all user constraints, negations and read-only requests. Never invent identifiers. '
        'For /add use its dedicated schema: kind=experience plus experiences/query for new interests; kind=venue plus place_name for an explicitly named venue or query for generic venue criteria. Set place_type=Restaurant for dining interests. apply=true unless explicitly read-only. Never repeat old requirements or reinterpret adding interests as changing dates/hours. '
        'For /remove only identify the removal; never add or replace. For /replace use its target/query/day/apply schema; include additional_requests for any separate action. Generic "other places" lacks replacement criteria: clarify instead of guessing. '
        'For /optimize allow reordering only; clarify other modifications instead of ignoring them.')
    payload=json.dumps({'command':command,'content':content,'confirmed_state':conversation.get('draft',{}),
        'history':conversation.get('messages',[]),'active_plan':conversation.get('trip_summary',[])},ensure_ascii=False)
    call=GeminiClient().propose_tool(ORCHESTRATION_SYSTEM+'\n'+INSTRUCTION+'\n'+instruction,payload,allowed)
    if call['name'] not in (tool,'continue_conversation'):raise ValueError('Tool differs from explicit command')
    if call['name']=='continue_conversation' and call['args'].get('intent') not in ('general_chat','out_of_scope'):
        raise ValueError('Clarification cannot start a new task')
    if command=='/add' and call['name']==tool:
        from app.tools.addition_contract import AdditionArguments,normalize_addition
        args=dict(call['args'])
        if 'fields' in args:
            args['fields']=normalize_addition(args['fields'])
        else:
            args={'fields':AdditionArguments.model_validate(args).fields()}
        call={**call,'args':args}
    if command=='/replace' and call['name']==tool:
        from app.tools.replacement_contract import ReplacementArguments
        args=dict(call['args'])
        if 'fields' in args:
            fields=dict(args['fields'])
            if fields.get('remove_text') and fields.get('add_text'):
                fields.setdefault('replacement_query',fields.pop('add_text'))
            args={**args,'fields':fields}
        else:
            replacement=ReplacementArguments.model_validate(args)
            from app.modules.semantic_search.text_utils import folded
            generic={'dia','diem','cac','khac','mot','nhung','cho','noi','tham','quan','nao','do'}
            if not set(folded(replacement.query).split())-generic:
                bind_selection('continue_conversation','consult')
                return Understanding(intent='general_chat',answer='Bạn muốn điểm mới thuộc loại nào, chẳng hạn tâm linh, thiên nhiên hay ẩm thực? Mình giữ nguyên lịch cho đến khi xác định rõ tiêu chí thay thế.')
            if replacement.additional_requests:
                bind_selection('continue_conversation','consult')
                return Understanding(intent='general_chat',answer='Bạn đang yêu cầu thay điểm và thêm nội dung khác. Mình sẽ xử lý từng thao tác để không đổi nhầm lịch. Bạn muốn thay điểm trước nhé? Khách sạn có thể tìm qua /search; không thêm khách sạn vào lịch tham quan.')
            args={'fields':{'remove_text':replacement.target,'replacement_query':replacement.query,**({'replacement_count':replacement.count} if replacement.count else {}),**({'modification_day':replacement.day} if replacement.day else {})},'interaction_mode':'execute' if replacement.apply else 'propose'}
        call={**call,'args':args}
    decision=interpret_proposal(call,Understanding,has_trip)
    if call['name']==tool and command in ('/add','/remove','/replace'):
        fields=decision.fields
        if command=='/add' and (not fields.add_text or fields.remove_text or fields.replacement_query):raise ValueError('Invalid addition')
        if command=='/remove' and (not fields.remove_text or fields.add_text or fields.replacement_query):raise ValueError('Invalid removal')
        if command=='/replace' and (not fields.remove_text or not (fields.replacement_query or fields.add_text)):raise ValueError('Invalid replacement')
        if command=='/add':
            from app.modules.trip_planner.edit_references import readonly_edit_request
            if readonly_edit_request(content):fields.auto_apply_addition=False
            elif fields.auto_apply_addition is None:fields.auto_apply_addition=True
    return decision
