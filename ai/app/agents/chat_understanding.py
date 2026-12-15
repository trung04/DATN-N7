"""One bounded LLM turn for intent, explicit requirement changes and ordinary replies."""
import json
from datetime import datetime
from zoneinfo import ZoneInfo
from typing import Literal
from pydantic import Field,PrivateAttr
from app.modules.recommendation.schemas import Contract
from app.modules.trip_planner.requirement_extractor import RequirementFields
from app.llm.client import GeminiClient
from app.llm.prompts import INTENT_SYSTEM, REQUIREMENTS_SYSTEM, GENERAL_SYSTEM, TOOL_CALLING_SYSTEM


class Understanding(Contract):
    _tool_arguments: dict = PrivateAttr(default_factory=dict)
    intent: Literal['general_chat','out_of_scope','provide_requirements','trip_planning','replanning','new_trip','save_trip','view_trip','cancel_action','restore_trip'] = Field(description='Only itinerary assistance. view_trip reads the current itinerary/details/reasons without changing it; cancel_action cancels a pending edit, never deletes the trip; restore_trip undoes the last preview edit. Independent discovery is out_of_scope.')
    fields: RequirementFields = Field(default_factory=RequirementFields)
    answer: str = Field('',max_length=2000)
    interaction_mode: Literal['execute','consult','propose','confirm','cancel'] | None = Field(None,description='consult asks advice only; propose requests a concrete alternative without applying; confirm accepts the unchanged pending alternative; cancel rejects it; execute requests an actual action. A conditional acceptance with new requirements is not unconditional confirmation.')
    clarification_required: bool = False
    ask_fields: list[Literal['city','start_date','days','preferences','party_size','transport','daily_window','duration_focus']] = Field(default_factory=list,max_length=2)


def understand(message,conversation,has_trip):
    context={k:v for k,v in conversation.get('draft',{}).items() if k in RequirementFields.model_fields}
    history=[{'role':m['role'],'text':m['text']} for m in conversation.get('messages',[])]
    system=ORCHESTRATION_SYSTEM
    message_payload=json.dumps({'message':message,'requirements':context,
        'current_date':datetime.now(ZoneInfo('Asia/Ho_Chi_Minh')).date().isoformat(),'timezone':'Asia/Ho_Chi_Minh',
        'conversation_history':history,'planning_assumptions':conversation.get('planning_assumptions',{}),
        'pending_fields':conversation.get('pending_fields',[]),'pending_start_date':conversation.get('pending_start_date'),'pending_edit':conversation.get('pending_edit'),
        'pending_proposal':{k:v for k,v in (conversation.get('edit_proposal') or {}).items() if k in ('day','old_name','new_name','version')},
        'active_task':'trip_planning' if conversation.get('draft') or has_trip else None,
        'computed_trip':conversation.get('trip_summary',[]),'has_trip':has_trip},ensure_ascii=False)
    from app.core.config import env
    if env('GEMINI_TOOL_CALLING','false').lower()=='true':
        from app.tools.function_proposals import declarations,interpret_proposal,INSTRUCTION
        native_system=system.replace('Return only the supplied JSON schema.','').replace('Return only schema JSON, omitting unchanged/unknown fields.','')
        call=GeminiClient().propose_tool(native_system+'\n'+INSTRUCTION,message_payload,declarations(Understanding,has_trip))
        decision=interpret_proposal(call,Understanding,has_trip)
    else:
        decision=GeminiClient().generate(system,message_payload,Understanding)
    from app.guardrails import safe_output
    tool_arguments=decision._tool_arguments
    decision=Understanding.model_validate(decision.model_dump())
    decision._tool_arguments=tool_arguments
    if not safe_output(decision.answer):raise ValueError('Unsafe generated reply')
    return decision


# One structured understanding call implements the logical intent/extraction branch;
# backend validation and tool execution happen afterward, outside the model.
ORCHESTRATION_SYSTEM = "\n\n".join((
    "For an initial plan, only city and days are mandatory. Missing date, interests, party size, daily hours or duration focus are optional refinements, not clarification blockers. Routing defaults to driving; do not ask for local transport or suggest changing modes. Preserve explicitly stated constraints rather than silently replacing them. Leave missing fields absent; backend supplies disclosed defaults. planning_assumptions are provisional, not user-confirmed. Preserve explicit invalid/conflicting requirements for validation.",
    "Read the full conversation_history and current message. User statements are evidence; assistant recaps may be wrong and never override the user. Requirements are the confirmed baseline: preserve unmodified values; current explicit corrections win. Recover missing requirements from explicit user history, never assistant defaults. A request to change meal time without a new time is a clarification about that meal, not permission to change the daily window. Ask which meal/time, without resetting trip requirements.",
    "When pending_proposal exists, acceptance of that unchanged alternative is interaction_mode=confirm with empty fields; backend already has its exact venue IDs. Do not reconstruct the earlier replacement as a new command. Acceptance with additional changes must extract only those new changes. Rejection is cancel. Never report an action completed before backend execution. Always return interaction_mode for an active-plan request.",
    INTENT_SYSTEM,
    "For GENERAL/OUT_OF_SCOPE answer with GENERAL_SYSTEM and leave requirement changes empty. "
    "For travel tasks use REQUIREMENTS_SYSTEM and TOOL_CALLING_SYSTEM; do not claim tools already ran.",
    GENERAL_SYSTEM, REQUIREMENTS_SYSTEM, TOOL_CALLING_SYSTEM,
    """Hard prohibitions use excluded_preferences; mild dislikes use avoided_preferences. A mandatory named venue overrides a soft dislike, not a hard prohibition. Optional venues are preferences, never required_place_names. Ordered tastes use preference_weights; explicit percentages become fractions. Food-only uses include_types=[Restaurant]. Respect per-day times/caps via day_windows/day_stop_limits, explicit rest via breaks, free-only via free_only, minimum dwell via min_visit_minutes, walking distance via max_leg_distance_km. A broad hotel area is not a coordinate: clarify its exact location. Return to hotel needs start_location. Keep unsupported mandatory requests in unresolved_constraints; do not pretend they are implemented. Clarify conflicts, ambiguous edits and unsupported requests; never regenerate unaffected days. Never turn a soft goal (relaxation, accessibility preference, photography) into invented hard numeric limits. Keep these in preferences. Multiple distinct cities require clarification, not a chosen city.
Carry experiential goals and traveler suitability into search preferences, not only party size. Separate a vague desired pace from an explicit stop cap: ask for a target rather than invent one. Missing verified accessibility, crowd, capacity or road data cannot be promised; preserve that limitation for clarification. When changing only some days, record the scope in unresolved_constraints unless an existing supported single-day edit exactly represents the request.
Optional named venues use optional_place_names and preferences, never duration_focus unless MORE TIME is explicitly requested. Vague time-of-day or wanting to start later supplies no exact clock times: clarify, do not invent numeric hours. Preserve cultural/local-experience intent in searchable topic preferences.
Travel efficiency is already a soft route-optimizer objective, not an unsupported road restriction. Preserve vague efficiency goals without inventing hard caps or rejecting them. Distinguish rest intervals (breaks) from restaurant visits (meal_windows). Multiple same-day sessions can use their outer daily_window plus breaks covering every gap; keep both sessions.
If requirements conflict or your answer says a condition cannot be met, set clarification_required=true and ask which condition to change; never append a newly generated itinerary to that warning. Never interpret comparative preference as prohibition.
Meals default to lunch 11:30-13:30 and dinner 18:00-20:00. Only explicit user meal-time changes set meal_windows or meal_start_times and use trip_planning. Never move meals just to fill free time.
days is trip duration, never an offset until departure. Relative departure dates do not change the confirmed trip duration. Vietnamese numeric dates use DD/MM/YYYY. Date/time-only replies preserve other confirmed fields. While collecting requirements, answer only with essential missing questions, without a recap or a claim that planning has started; backend validation is authoritative.
Understand informal language, groups, transport synonyms and AM/PM. Use current_date; date ranges include both endpoints. For impossible/past dates, missing month/year, uncertain durations/references: clarification_required=true, ask briefly, uncertain fields null. Airplane is not local transport.
Initial draft creation requires only city and days. Ask only for these when absent. Date, preferences, party size, daily hours and time focus are optional refinements: leave unknown fields absent and let the backend disclose provisional defaults. Routing uses the driving default; never ask to collect local transport. Never set clarification_required or ask_fields merely to collect optional fields. Explicit invalid values, conflicts and ambiguous edits still need clarification. fill_day=true unless stops capped. Keep activity budget separate from the daily window.
This chatbot serves itinerary planning only. Do not execute independent discovery/recommendations or introduce their criteria into a trip. A personal interest is a trip preference when collecting a plan. If a user asks only to find/list/recommend places, briefly state the planning scope and ask whether to arrange a trip; do not begin planning without consent. Read modifications against the existing plan and preserve unaffected days.
With an existing plan, adding a named venue uses add_text, not required_place_names alone. A pure deletion leaves add_text and replacement_query null. A requested day window while retaining current stops is a supported scheduling constraint: let backend validation decide feasibility, do not label it an unsupported feature.
For a hypothetical replacement or a proposal not yet authorized, use view_trip but still extract modification_day, remove_text and replacement_query to identify the requested alternative. Never claim an edit was applied. Backend stores a version-bound proposal and requires confirmation before any write.
Set interaction_mode from meaning and context, not trigger words. Asking consequences is consult; requesting an alternative is propose even without explicitly saying not to apply. A short acceptance can confirm the pending proposal. Rejection cancels it. Acceptance with corrections must preserve those changed fields for backend clarification; never silently execute only part of the request.
"""
))
