import statistics
from app.modules.semantic_search.text_utils import folded
from .cases import LLM_CASES

FIELDS={'city','start_date','days','party_size','preferences','transport','daily_window','duration_focus',
        'meal_start_times','max_daily_activity_minutes','required_place_names','excluded_place_names'}

def atoms(value,prefix=''):
    if isinstance(value,dict):
        return set().union(*(atoms(v,prefix+'.'+k if prefix else k) for k,v in value.items())) if value else set()
    if isinstance(value,list):return set().union(*(atoms(v,prefix) for v in value)) if value else set()
    return {(prefix,folded(str(value)))} if value is not None else set()

def slot_counts(gold,predicted,context):
    # Score explicit deltas; identical context echoes are not newly extracted slots.
    expected=atoms({k:v for k,v in gold.items() if k in FIELDS})
    actual=atoms({k:v for k,v in predicted.items() if k in FIELDS})
    echoes=atoms({k:v for k,v in context.items() if k in FIELDS})-expected
    actual-=echoes
    return {'tp':len(actual&expected),'fp':len(actual-expected),'fn':len(expected-actual)}

def llm_summary(rows,total):
    valid=[r for r in rows if not r.get('error')]
    classified=[r for r in valid if r.get('usage') or r.get('llm_used')]
    tp=sum(r['slots']['tp'] for r in valid);fp=sum(r['slots']['fp'] for r in valid);fn=sum(r['slots']['fn'] for r in valid)
    precision=tp/(tp+fp) if tp+fp else None;recall=tp/(tp+fn) if tp+fn else None
    return {'intent_accuracy':sum(r['intent_correct'] for r in classified)/len(classified) if classified else None,
        'slot_precision':precision,'slot_recall':recall,'slot_f1':2*tp/(2*tp+fp+fn) if 2*tp+fp+fn else None,
        'tool_calling_accuracy':sum(r['tool_correct'] for r in valid)/len(valid) if valid else None,
        'task_success_rate':sum(r['success'] for r in rows)/total,
        'average_token_usage':statistics.mean(r['tokens'] for r in rows if r['tokens'] is not None) if any(r['tokens'] is not None for r in rows) else None,
        'tokens_measured_turns':sum(r['tokens'] is not None for r in rows),'tokens_unknown_turns':sum(r['tokens'] is None for r in rows),
        'average_latency_ms':statistics.mean(r['latency_ms'] for r in rows) if rows else None,
        'planned':total,'attempted':len(rows),'valid_responses':len(valid),'errors':len(rows)-len(valid),
        'llm_classified_turns':len(classified),'bypassed_turns':len(valid)-len(classified),
        'slot_counts':{'tp':tp,'fp':fp,'fn':fn}}

def normalize_report(data):
    if data.get('kind')=='llm' and data.get('rows'):
        for row in data['rows']:
            if row.get('error') and not row.get('usage'):row['tokens']=None
        data['summary']=llm_summary(data['rows'],len(LLM_CASES))
    return data

def at_path(value,path):
    for key in path.split('.'):
        if not isinstance(value,dict):return None
        value=value.get(key)
    return value
