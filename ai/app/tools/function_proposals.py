"""Native Gemini proposals adapted to existing validated itinerary workflows.

Arguments describe requirement changes, not trusted database IDs. The existing
resolver merges state, binds identity, resolves targets and validates before execution.
"""
from app.llm.client import generation_schema
from .llm_selection import bind_selection
from pydantic import TypeAdapter

INSTRUCTION = """Select one declared function as a proposal, never claim execution succeeded.
Changing travel pace is a trip-wide requirement update: set travel_pace and leave remove_text,
add_text and replacement_query unset. Pace labels are not venue names; do not request a venue target.
create_itinerary collects partial requirements too; backend validates completeness before planning.
For adding an interest/theme to an active trip, use propose_itinerary_change with add_text and addition_kind=experience; for a named venue use addition_kind=venue. Preserve existing interests. Backend chooses rebuilding within confirmed hours versus retaining stops when hours are provisional. Never claim changes before successful tool execution.
For a named venue set addition_place_name to the exact user-supplied name; never invent a name for an experience. For dining themes set addition_place_type=Restaurant; for sightseeing use Attraction. preferences contain new interests only. Do not echo unchanged dates, windows or other trip requirements in addition arguments.
For actual addition requests set auto_apply_addition=true so the backend validates and applies in one turn without repeated confirmation. Set false only if the user explicitly asks for advice or a proposal without applying. Report success only after the tool returns it.
For additions the backend may extend the affected day's end by up to two hours, never beyond 22:00, if the original hours cannot fit. Do not ask permission for this default; preserve explicit instructions to keep hours unchanged and report any confirmed extension from tool output.
Extract travel_pace from requested trip rhythm: relaxed, balanced, explore, custom. Pace changes the activity budget, not the daily clock window. Explicit activity minutes override preset minutes; never invent clock times or exact place counts from pace.
Destination and days suffice for an initial draft. Optional date, interests, party size, transport,
daily hours and time focus must not delay creation. Leave them absent for disclosed backend defaults.
Preserve every explicit requirement even when incomplete. Ask at most two missing fields per turn.
Invalid or contradictory itinerary requirements are still IN DOMAIN: propose create_itinerary or
modify_itinerary with clarification_required=true and explain the conflict without executing it.
Do not label a trip-validation problem out_of_scope; reserve that intent for unsupported services
or unrelated tasks. Missing information is a clarification, not a refusal.
modify_itinerary requests an actual change; propose_itinerary_change requests an alternative without applying.
For a proposed addition, use propose_itinerary_change with fields.add_text describing the desired
venue or experience and optional modification_day. Leave remove_text unset; this preserves existing
stops. The server finds candidates, checks feasibility and applies only when auto_apply_addition=true;
otherwise it retains a proposal for confirmation.
Use get_current_plan only for reading/explaining the itinerary as a whole, not individual venue details.
For accepting an unchanged pending proposal
choose confirm_pending_change with empty arguments; cancel_pending_change rejects it.
undo_last_change restores the previous draft. reoptimize_itinerary rearranges current stops only,
optionally in one day, without changing requirements or destinations. For new requirements use
create_itinerary before a plan exists, modify_itinerary after it exists. Short replies continue the
active collection/pending edit. Resolve ambiguity by clarification, never invented IDs or dates.
Per-day maps (day_windows, day_stop_limits) use numeric day-index keys serialized as strings,
never labels or calendar dates. Preserve all other days unless the user explicitly changes them.
Identity, active draft, conversation and version are server-bound, never model arguments.
Use continue_conversation for ordinary conversation/new trip. Saving uses the UI Save button.
Use get_place_details to read a venue's catalog facts for trip consultation. Use compare_places
to compare 2-5 named venues without changing the itinerary. Do not invent missing facts or IDs.
An explicit venue-details request is already authorization to read: call get_place_details now,
never ask confirmation or merely announce that you will look it up. Keep ordinal/day references
as structured day and position arguments for the server to resolve; do not guess the venue from a shortened trip summary.
Short acknowledgements after an unfinished read continue that same read, not a full-plan summary.
Never expose internal tool names in user-facing prose."""

def declarations(understanding,has_trip):
    schema=generation_schema(understanding.model_json_schema())
    schema['properties'].pop('intent',None)
    schema['required']=[key for key in schema.get('required',[]) if key!='intent']
    def function(name,description,args):
        return {'name':name,'description':description,'parametersJsonSchema':args}
    empty={'type':'object','properties':{},'additionalProperties':False}
    items=[] if has_trip else [function('create_itinerary','Collect requirements and create a validated draft when complete; does not save a booking.',schema)]
    from .place_consultation_tools import CONTRACTS as consultation_contracts
    for name,contract in consultation_contracts.items():
        arguments=generation_schema(contract.model_json_schema())
        arguments['properties'].pop('draft_id',None)
        items.append(function(name,'Read verified catalog facts for itinerary consultation; never change a plan. Resolve names/references; ask if ambiguous. No cost support.' if name=='get_place_details' else 'Compare 2-5 named venues to advise a trip; only supplied catalog criteria, no costs, no automatic replacement.',arguments))
    if has_trip:
        items.extend([
            function('modify_itinerary','Execute an explicit plan/requirement change. Clarify ambiguous targets before writing.',schema),
            function('propose_itinerary_change','Propose a feasible addition (add_text, optional modification_day) or replacement (remove_text and replacement_query). Do not change the active plan before confirmation.',schema),
            function('get_current_plan','Read or explain the itinerary as a whole. Not for venue details or comparisons; use their dedicated tools. Do not compose an answer before reading.',empty),
            function('confirm_pending_change','Apply exactly the pending proposal if owner, expiry and current version match.',empty),
            function('cancel_pending_change','Discard pending proposal/edit and keep current itinerary.',empty),
            function('undo_last_change','Restore previous preview as a new version, without changing saved trips.',empty),
            function('reoptimize_itinerary','Reorder current stops while preserving each day and all requirements. Not for new requirements.',{'type':'object','properties':{'day':{'type':'integer','minimum':1,'maximum':14}},'additionalProperties':False}),
        ])
    items.append(function('continue_conversation','Respond or clarify without business execution, or begin a new conversation. Use intent=out_of_scope for independent place-search/recommendation or unavailable services; general_chat is for greetings and ordinary conversation.',
        {'type':'object','properties':{'intent':{'type':'string','enum':['general_chat','out_of_scope','new_trip']},
           'answer':{'type':'string'}},'required':['intent'],'additionalProperties':False}))
    return items

def interpret_proposal(call,understanding,has_trip):
    name=call['name'];args=dict(call['args'])
    allowed={item['name'] for item in declarations(understanding,has_trip)}
    if name not in allowed:raise ValueError('Undeclared function')
    if name in ('get_place_details','compare_places'):
        from .place_consultation_tools import CONTRACTS as consultation_contracts
        if 'draft_id' in args:raise ValueError('Draft identity is server-bound')
        parsed=consultation_contracts[name].model_validate(args)
        decision=understanding(intent='view_trip',interaction_mode='consult')
        decision._tool_arguments=parsed.model_dump(exclude_none=True,exclude={'draft_id'})
    elif name in ('create_itinerary','modify_itinerary','propose_itinerary_change'):
        if name=='propose_itinerary_change' and args.get('fields'):
            from .addition_contract import normalize_addition
            args['fields']=normalize_addition(args['fields'])
        if 'intent' in args:raise ValueError('Tool arguments cannot override routing')
        if 'ask_fields' in args:
            # Follow-up display metadata is not an execution constraint. Validate
            # every member before bounding the question count; preserve ALL fields.
            asks=TypeAdapter(understanding.model_fields['ask_fields'].annotation).validate_python(args['ask_fields'])
            args['ask_fields']=list(dict.fromkeys(asks))[:2]
        if name=='propose_itinerary_change':args['interaction_mode']='propose'
        decision=understanding.model_validate({**args,'intent':'trip_planning' if name=='create_itinerary' else 'replanning'})
    elif name=='get_current_plan':
        if args:raise ValueError('Current-plan reads take no model-authored answer')
        decision=understanding(intent='view_trip',interaction_mode='consult')
    elif name=='continue_conversation':
        if set(args)-{'intent','answer'} or args.get('intent') not in ('general_chat','out_of_scope','new_trip'):
            raise ValueError('Unexpected conversation control')
        decision=understanding.model_validate(args)
    elif name=='reoptimize_itinerary':
        from .itinerary_tools import ReoptimizeArguments
        # Validate model arguments without allowing model-supplied identity/version.
        if set(args)-{'day'}:raise ValueError('Unexpected reoptimization arguments')
        ReoptimizeArguments(draft_id='server-bound',expected_version=1,**args)
        decision=understanding(intent='replanning',fields={'modification_day':args.get('day')},interaction_mode='execute')
    else:
        if args:raise ValueError('Control tool takes no arguments')
        intent,mode={'confirm_pending_change':('replanning','confirm'),
                     'cancel_pending_change':('cancel_action','cancel'),
                     'undo_last_change':('restore_trip','execute')}[name]
        decision=understanding(intent=intent,interaction_mode=mode)
    bind_selection(name,decision.interaction_mode)
    return decision
