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
    return (match[1].lower(),(match[2] or '').strip()) if match else None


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
    if not any(item['name']==tool for item in allowed):raise ValueError('Command unavailable in this state')
    instruction=(f'Explicit command {command} fixes business intent {COMMAND_INTENT_MAP[command]}. '
        f'Extract only arguments for {tool}; do not reclassify the task or choose a different tool. '
        'If missing/ambiguous/contradictory, use continue_conversation with intent general_chat to ask a focused question, never new_trip. '
        'Preserve all user constraints, negations and read-only requests. Never invent identifiers. '
        'For /add set add_text and auto_apply_addition=true unless the user explicitly wants a proposal only. '
        'For /remove only identify the removal; never add or replace. For /replace identify both old and new targets. '
        'For /optimize allow reordering only; clarify other modifications instead of ignoring them.')
    payload=json.dumps({'command':command,'content':content,'confirmed_state':conversation.get('draft',{}),
        'history':conversation.get('messages',[]),'active_plan':conversation.get('trip_summary',[])},ensure_ascii=False)
    call=GeminiClient().propose_tool(ORCHESTRATION_SYSTEM+'\n'+INSTRUCTION+'\n'+instruction,payload,allowed)
    if call['name'] not in (tool,'continue_conversation'):raise ValueError('Tool differs from explicit command')
    if call['name']=='continue_conversation' and call['args'].get('intent') not in ('general_chat','out_of_scope'):
        raise ValueError('Clarification cannot start a new task')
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
