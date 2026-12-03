"""Native Gemini proposals adapted to existing validated itinerary workflows.

Arguments describe requirement changes, not trusted database IDs. The existing
resolver merges state, binds identity, resolves targets and validates before execution.
"""
from app.llm.client import generation_schema
from .llm_selection import bind_selection

INSTRUCTION='''Select exactly one declared function. This is a proposal, not successful execution.
Function-call proposals are not interaction_mode=propose: execute means the USER requests creation/change,
even when details are still missing. consult is advice only; propose is an alternative not yet to apply.
Never claim a tool completed. Do not invent IDs, dates or missing requirements.
optimize_trip proposes creation or global requirement changes; it may carry partial requirements,
which the service will merge and clarify before deciding whether execution is possible.
Any new trip requirement, including a short date/day answer, goes to optimize_trip with fields;
a short answer resolving an existing pending edit goes to update_trip. Do not discard supplied
requirements by choosing continue_conversation; that function has no requirement-update arguments.
update_trip proposes an edit to the current plan; retain consult/propose mode for read-only requests.
get_trip_details reads the current plan. continue_conversation answers, clarifies or handles existing
conversation controls. It cannot request hidden business tools. Caller identity, draft IDs and
expected versions are supplied only by the server. For saving, explain the UI Save button; do not claim saved.
When accepting a pending edit proposal, choose update_trip with interaction_mode=confirm. Do not expose internal function names in prose.'''

def declarations(understanding,has_trip):
    schema=generation_schema(understanding.model_json_schema())
    schema['properties'].pop('intent',None)
    schema['required']=[key for key in schema.get('required',[]) if key!='intent']
    def function(name,description,args):
        return {'name':name,'description':description,'parametersJsonSchema':args}
    items=[function('optimize_trip','Propose creating a trip or updating its global requirements; validation and the existing Planner run server-side.',schema)]
    if has_trip:
        items.extend([
            function('update_trip','Propose adding/removing/replacing/reordering places or editing one day. Use names/day references; service resolves IDs. consult/propose never commits.',schema),
            function('get_trip_details','Read or explain the current itinerary without modifying it.',{'type':'object','properties':{'answer':{'type':'string'}},'additionalProperties':False}),
        ])
    items.append(function('continue_conversation','Respond or ask clarification without executing a planning tool; preserve existing conversation controls.',
        {'type':'object','properties':{'intent':{'type':'string','enum':['general_chat','out_of_scope','new_trip','cancel_action','restore_trip']},
           'answer':{'type':'string'}},'required':['intent'],'additionalProperties':False}))
    return items

def interpret_proposal(call,understanding,has_trip):
    name=call['name'];args=dict(call['args'])
    if name in ('optimize_trip','update_trip'):
        if 'intent' in args:raise ValueError('Tool arguments cannot override routing')
        if name=='update_trip' and not has_trip:raise ValueError('No active itinerary')
        decision=understanding.model_validate({**args,'intent':'trip_planning' if name=='optimize_trip' else 'replanning'})
    elif name=='get_trip_details' and has_trip:
        if set(args)-{'answer'}:raise ValueError('Unexpected details arguments')
        decision=understanding(intent='view_trip',answer=args.get('answer',''),interaction_mode='consult')
    elif name=='continue_conversation':
        if set(args)-{'intent','answer'} or args.get('intent') not in ('general_chat','out_of_scope','new_trip','cancel_action','restore_trip'):
            raise ValueError('Unexpected conversation control')
        decision=understanding.model_validate(args)
    else:raise ValueError('Undeclared function')
    bind_selection(name,decision.interaction_mode)
    return decision
