"""Resolve itinerary edit references only against places already in the plan."""
import re
from difflib import SequenceMatcher
from app.modules.semantic_search.text_utils import folded


def find_targets(name, days, day=None):
    query=folded(name or '').strip()
    if not query:return []
    rows=[(d['day'],a['place_id'],a['name']) for d in days for a in d['activities'] if day is None or d['day']==day]
    exact=[row for row in rows if folded(row[2])==query]
    if exact:return exact
    contained=[row for row in rows if folded(row[2]) in query or query in folded(row[2])]
    if contained:return contained
    scored=sorted(((SequenceMatcher(None,query,folded(row[2])).ratio(),row) for row in rows),key=lambda x:-x[0])
    if scored and scored[0][0]>=0.88 and (len(scored)==1 or scored[0][0]-scored[1][0]>=0.08):return [scored[0][1]]
    return []


def resolve_fields(message, fields, pending, days):
    fields=dict(fields)
    text=folded(message)
    number=re.search(r'\bngay\s+(?:thu\s+)?(\d+|mot|hai|ba|tu|bon|nam|sau|bay)\b',text)
    if number:
        value=number[1]; fields['modification_day']=int(value) if value.isdigit() else {'mot':1,'hai':2,'ba':3,'tu':4,'bon':4,'nam':5,'sau':6,'bay':7}[value]
    focus=re.search(r'\b(?:danh|de|uu tien)\s+(?:nhieu|them)\s+thoi gian(?:\s+hon)?\s+(?:cho|o)\s+(.+)',text)
    if focus:
        for key in ('remove_text','replacement_query','add_text'):fields.pop(key,None)
        targets=find_targets(focus[1],days,fields.get('modification_day'))
        fields['duration_focus']=[targets[0][2]] if len(targets)==1 else [focus[1]]
        fields['visit_duration_mode']='adaptive'
        return fields,None
    explicit=re.search(r'\b(?:bo|xoa|loai)\s+(.+?)(?:\s*[,]?\s*thay\s+(?:bang\s+)?|$)',text)
    if explicit and not fields.get('excluded_preferences'):fields['remove_text']=explicit[1].strip(' .,!?')
    if fields.get('excluded_preferences') and not any(fields.get(k) for k in ('replacement_query','add_text')):fields.pop('remove_text',None)
    if explicit and fields.get('modification_day'):
        day=next((d for d in days if d['day']==fields['modification_day']),None)
        if day and day['activities'] and re.search(r'\b(?:diem|cho|dia diem)\s+(?:cuoi(?: cung)?|dau(?: tien)?)\b',explicit[1]):
            fields['remove_text']=day['activities'][-1 if 'cuoi' in explicit[1] else 0]['name']
    if pending and not any(fields.get(k) for k in ('remove_text','add_text','replacement_query')):
        # Only a reply naming an actual plan venue resumes a pending edit.
        day=fields.get('modification_day',pending.get('modification_day'))
        matches=find_targets(text,days,day)
        if len(matches)==1:
            fields.update({k:v for k,v in pending.items() if v is not None})
            fields.update(modification_day=matches[0][0],remove_text=matches[0][2])
    return fields,pending
