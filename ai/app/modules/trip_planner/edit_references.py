"""Resolve itinerary edit references only against places already in the plan."""
import re
import unicodedata
from datetime import date
from difflib import SequenceMatcher
from app.modules.semantic_search.text_utils import folded

PENDING_FIELDS=('modification_day','remove_text','add_text','replacement_query','replacement_count')
NUMBERS={'mot':1,'hai':2,'ba':3,'tu':4,'bon':4,'nam':5,'sau':6,'bay':7,'tam':8,'chin':9,'muoi':10}


def action_clauses(message):
    text=unicodedata.normalize('NFD',message.casefold().replace('đ','d'))
    text=''.join(c for c in text if unicodedata.category(c)!='Mn')
    clauses=[]
    for clause in re.split(r'[,;.!?\n]',text):
        # Days explicitly protected from edits are constraints, not additional edit targets.
        preserve=re.search(r'\b(?:giu nguyen|khong (?:sua|doi|thay doi|dong den)|dung (?:sua|doi|thay doi|dong den))\s+(?:cac\s+)?ngay\b',clause)
        clauses.append(clause[:preserve.start()] if preserve else clause)
    return ','.join(clauses)


def readonly_edit_request(message,include_proposals=True):
    text=folded(action_clauses(message))
    if not text:text=folded(message)
    return bool((include_proposals and re.search(r'\bde xuat\b',text)) or re.search(r'\b(?:neu|gia su|chi hoi|chi tham khao|chua sua|chua ap dung|chua thuc hien)\b',text)
                or re.search(r'\b(?:dung|khong)\s+(?:bo|xoa|sua|thay doi|thay)\b',text))


def referenced_days(message,days):
    message=action_clauses(message)
    found=[];unknown_date=False
    pattern=r'\b(?:\d{1,2}/\d{1,2}/\d{4}|\d{4}-\d{2}-\d{2})\b'
    for match in re.finditer(pattern,message):
        try:
            value=match[0]
            if '/' in value:
                d,m,y=map(int,value.split('/'));value=date(y,m,d).isoformat()
            else:value=date.fromisoformat(value).isoformat()
        except ValueError:unknown_date=True;continue
        mapped=[d['day'] for d in days if str(d['date'])[:10]==value]
        if mapped:found.extend(mapped)
        else:unknown_date=True
    text=folded(re.sub(pattern,' ',message))
    for match in re.finditer(r'\bngay\s+(?:thu\s+)?(\d+|mot|hai|ba|tu|bon|nam|sau|bay|tam|chin|muoi)\b',text):
        found.append(int(match[1]) if match[1].isdigit() else NUMBERS[match[1]])
    if re.search(r'\bngay\s+cuoi(?: cung)?\b',text) and days:found.append(days[-1]['day'])
    if re.search(r'\bngay\s+dau(?: tien)?\b',text) and days:found.append(days[0]['day'])
    return list(dict.fromkeys(found)),unknown_date


def resolve_ordinal(reference,day):
    text=folded(reference or '')
    if not day or not day['activities']:return None
    if re.search(r'\b(?:diem|cho|dia diem)\s+cuoi(?: cung)?\b',text):return day['activities'][-1]['name']
    if re.search(r'\b(?:diem|cho|dia diem)\s+dau(?: tien)?\b',text):return day['activities'][0]['name']
    number=re.search(r'\b(?:diem|cho|dia diem)\s+(?:thu\s+)?(\d+|mot|hai|ba|tu|bon|nam|sau|bay|tam|chin|muoi)\b',text)
    if number:
        value=int(number[1]) if number[1].isdigit() else NUMBERS[number[1]]
        if 1<=value<=len(day['activities']):return day['activities'][value-1]['name']
    return None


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


def resolve_fields(message, fields, pending, days, authoritative=False):
    fields=dict(fields)
    text=folded(message)
    references,unknown_date=referenced_days(message,days)
    if unknown_date:fields['_reference_issue']='date_outside_plan'
    if len(references)>1:fields['_reference_issue']='multiple_days'
    if len(references)==1 and (not authoritative or fields.get('modification_day') is None):fields['modification_day']=references[0]
    if authoritative:
        # Structured business routing already separated hypothetical and executable clauses.
        # Resolve references against the plan, without parsing another action from the raw message.
        day_number=fields.get('modification_day')
        reference=folded(fields.get('remove_text') or '')
        day=next((d for d in days if d['day']==day_number),None)
        if resolved:=resolve_ordinal(reference,day):fields['remove_text']=resolved
        if pending and not any(fields.get(k) for k in ('remove_text','add_text','replacement_query','duration_focus')):
            matches=find_targets(message,days,day_number or pending.get('modification_day'))
            if len(matches)==1:
                fields.update({k:v for k,v in pending.items() if v is not None})
                fields.update(modification_day=matches[0][0],remove_text=matches[0][2])
        return fields,pending
    focus=re.search(r'\b(?:danh|de|uu tien)\s+(?:nhieu|them)\s+thoi gian(?:\s+hon)?\s+(?:cho|o)\s+(.+)',text)
    if focus:
        for key in ('remove_text','replacement_query','add_text'):fields.pop(key,None)
        targets=find_targets(focus[1],days,fields.get('modification_day'))
        fields['duration_focus']=[targets[0][2]] if len(targets)==1 else [focus[1]]
        fields['visit_duration_mode']='adaptive'
        return fields,None
    addition=re.search(r'\bthem\s+(.+?)(?:\s+vao\s+(?:lich(?:\s+trinh)?|ngay)\b.*|[,.!?;]|$)',text)
    if addition and not fields.get('add_text'):
        target=addition[1].strip()
        named=fields.get('required_place_names') or re.match(r'^(?:chua|den|dinh|bai bien|bai tam|quan|nha hang|cafe|ca phe|bao tang|cong vien)\b',target)
        if named and not any(folded(p)==target for p in fields.get('preferences',[])):
            fields['add_text']=target
    explicit=re.search(r'\b(?:bo|xoa|loai)\s+(.+?)(?:\s*[,]?\s*thay\s+(?:bang\s+)?|$)',text)
    replacement_requested=bool(re.search(r'\b(?:thay|doi)\b',text))
    if explicit and not replacement_requested:
        fields.pop('replacement_query',None)
        if not addition:fields.pop('add_text',None)
    elif addition and not explicit and not replacement_requested:
        fields.pop('remove_text',None);fields.pop('replacement_query',None)
    if explicit and not fields.get('excluded_preferences') and not fields.get('remove_text'):fields['remove_text']=explicit[1].strip(' .,!?')
    if fields.get('excluded_preferences') and not any(fields.get(k) for k in ('replacement_query','add_text')):fields.pop('remove_text',None)
    if fields.get('remove_text') and fields.get('modification_day'):
        day=next((d for d in days if d['day']==fields['modification_day']),None)
        if resolved:=resolve_ordinal(fields['remove_text'],day):fields['remove_text']=resolved
    if pending and not any(fields.get(k) for k in ('remove_text','add_text','replacement_query')):
        # Only a reply naming an actual plan venue resumes a pending edit.
        day=fields.get('modification_day',pending.get('modification_day'))
        matches=find_targets(text,days,day)
        if len(matches)==1 or fields.get('modification_day') is not None:
            fields.update({k:v for k,v in pending.items() if k in PENDING_FIELDS and v is not None and k not in fields})
        if len(matches)==1:
            fields.update(modification_day=matches[0][0],remove_text=matches[0][2])
    return fields,pending
