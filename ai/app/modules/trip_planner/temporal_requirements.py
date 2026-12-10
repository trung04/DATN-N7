"""Explicit calendar evidence is authoritative over LLM slot updates."""
import re
from datetime import date,datetime,timedelta
from zoneinfo import ZoneInfo
from app.modules.semantic_search.text_utils import folded

UNITS={'khong':0,'mot':1,'hai':2,'ba':3,'bon':4,'tu':4,'nam':5,'lam':5,'sau':6,'bay':7,'tam':8,'chin':9}
NUMBER=r'(?:\d{1,3}|(?:hai|ba|bon|nam|sau|bay|tam|chin)\s+muoi(?:\s+(?:mot|hai|ba|bon|tu|nam|lam|sau|bay|tam|chin))?|muoi(?:\s+(?:mot|hai|ba|bon|tu|nam|lam|sau|bay|tam|chin))?|khong|mot|hai|ba|bon|tu|nam|sau|bay|tam|chin)'

def number_value(value):
    if value.isdigit():return int(value)
    parts=value.split()
    if len(parts)==1:return 10 if parts[0]=='muoi' else UNITS[parts[0]]
    if parts[0]=='muoi':return 10+UNITS[parts[1]]
    return UNITS[parts[0]]*10+(UNITS[parts[2]] if len(parts)==3 else 0)

def temporal_evidence(message,today=None,context=None):
    text=folded(message);relative=[];departure=None
    context=context or {};partial=None
    today=today or datetime.now(ZoneInfo('Asia/Ho_Chi_Minh')).date()
    # Departure offsets must never be interpreted as the trip length.
    for pattern in (r'\b('+NUMBER+r')\s+ngay\s+nua\b',r'\bsau\s+('+NUMBER+r')\s+ngay\b'):
        for match in re.finditer(pattern,text):
            prefix=text[max(0,match.start()-30):match.start()]
            if re.search(r'\b(?:them|keo dai)\s*$',prefix) and not re.search(r'\b(?:khoi hanh|xuat phat|bat dau)\b',prefix):continue
            relative.append(match.span())
            departure=(today+timedelta(days=number_value(match[1]))).isoformat()
    for phrase,offset in (('hom nay',0),('ngay mai',1),('ngay kia',2)):
        if re.search(r'\b'+phrase+r'\b',text):departure=(today+timedelta(days=offset)).isoformat()
    if match:=re.search(r'\b(\d{4})-(\d{2})-(\d{2})\b',message):
        departure=date(int(match[1]),int(match[2]),int(match[3])).isoformat()
    elif match:=re.search(r'\b(\d{1,2})/(\d{1,2})/(\d{4})\b',message):
        departure=date(int(match[3]),int(match[2]),int(match[1])).isoformat()
    elif match:=re.search(r'(?<![\d/])(\d{1,2})/(\d{1,2})(?![/\d])',message):
        day,month=int(match[1]),int(match[2])
        date(2000,month,day) # Validate day/month without guessing a departure year.
        if context.get('start_date'):
            departure=date(date.fromisoformat(str(context['start_date'])[:10]).year,month,day).isoformat()
        else:partial={'day':day,'month':month}
    elif not departure:
        pending=dict(context.get('pending_start_date') or {})
        collecting_date=bool(pending or 'start_date' in context.get('pending_fields',[]))
        # A day number is a calendar fragment only with departure wording or
        # while answering the departure question, never an itinerary day edit.
        day_match=re.search(r'\b(?:khoi hanh|xuat phat)(?:\s+vao)?(?:\s+ngay)?\s+(\d{1,2})(?![\d/:h])\b',text)
        if not day_match and collecting_date:
            day_match=re.search(r'\bngay\s+(\d{1,2})(?![\d/:h])\b',text) or re.fullmatch(r'(\d{1,2})',text)
        if day_match:
            day=int(day_match[1]);date(2000,1,day)
            pending['day']=day
        if pending:
            if month:=re.search(r'\bthang\s+(\d{1,2})\b',text):
                value=int(month[1]);date(2000,value,1);pending['month']=value
            if year:=re.search(r'\bnam\s+(\d{4})\b',text) or re.fullmatch(r'(\d{4})',text):
                pending['year']=int(year[1])
            if all(pending.get(k) for k in ('day','month','year')):
                departure=date(pending['year'],pending['month'],pending['day']).isoformat()
            else:partial=pending
    durations=[m for m in re.finditer(r'\b('+NUMBER+r')\s+ngay\b',text)
               if not any(a<=m.start() and m.end()<=b for a,b in relative)
               and not re.search(r'\b(?:them|keo dai)\s*$',text[max(0,m.start()-30):m.start()])]
    return {'start_date':departure,'days':number_value(durations[0][1]) if durations else None,'relative_offset':bool(relative),'partial_date':partial}


def reconcile_temporal(message,fields,context,strict=False):
    fields=dict(fields);text=folded(message);evidence=temporal_evidence(message,context=context)
    if evidence['partial_date']:fields.pop('start_date',None)
    # Literal, validated calendar evidence must survive an omitted LLM slot.
    if evidence['start_date']:fields['start_date']=evidence['start_date']
    if evidence['days'] is not None and (not strict or 'days' in fields):fields['days']=evidence['days']
    else:
        from .time_parser import parse_daily_window
        other_temporal_reply=bool(evidence['start_date'] or parse_daily_window(message))
        if evidence['relative_offset'] or (context.get('days') and other_temporal_reply):
            fields.pop('days',None)
    date_hint=re.search(r'\d{1,2}/\d{1,2}|\d{4}-\d{2}-\d{2}',message) or re.search(r'\b(?:ngay|tuan|thang|tomorrow|today|next|this|thu|chu nhat)\b',text)
    if context.get('start_date') and not evidence['start_date'] and not date_hint:fields.pop('start_date',None)
    return fields,evidence
