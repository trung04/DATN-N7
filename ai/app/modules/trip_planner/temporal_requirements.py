"""Explicit calendar evidence is authoritative over LLM slot updates."""
import re
from datetime import date,datetime,timedelta
from zoneinfo import ZoneInfo
from app.modules.semantic_search.text_utils import folded


def temporal_evidence(message,today=None):
    text=folded(message);relative=[];departure=None
    today=today or datetime.now(ZoneInfo('Asia/Ho_Chi_Minh')).date()
    # Departure offsets must never be interpreted as the trip length.
    for pattern in (r'\b(\d{1,3})\s+ngay\s+nua\b',r'\bsau\s+(\d{1,3})\s+ngay\b'):
        for match in re.finditer(pattern,text):
            prefix=text[max(0,match.start()-30):match.start()]
            if re.search(r'\b(?:them|keo dai)\s*$',prefix) and not re.search(r'\b(?:khoi hanh|xuat phat|bat dau)\b',prefix):continue
            relative.append(match.span())
            departure=(today+timedelta(days=int(match[1]))).isoformat()
    for phrase,offset in (('hom nay',0),('ngay mai',1),('ngay kia',2)):
        if re.search(r'\b'+phrase+r'\b',text):departure=(today+timedelta(days=offset)).isoformat()
    if match:=re.search(r'\b(\d{4})-(\d{2})-(\d{2})\b',message):
        departure=date(int(match[1]),int(match[2]),int(match[3])).isoformat()
    elif match:=re.search(r'\b(\d{1,2})/(\d{1,2})/(\d{4})\b',message):
        departure=date(int(match[3]),int(match[2]),int(match[1])).isoformat()
    durations=[m for m in re.finditer(r'\b(\d{1,2})\s+ngay\b',text)
               if not any(a<=m.start() and m.end()<=b for a,b in relative)
               and not re.search(r'\b(?:them|keo dai)\s*$',text[max(0,m.start()-30):m.start()])]
    return {'start_date':departure,'days':int(durations[0][1]) if durations else None,'relative_offset':bool(relative)}


def reconcile_temporal(message,fields,context,strict=False):
    fields=dict(fields);text=folded(message);evidence=temporal_evidence(message)
    if evidence['start_date'] and (not strict or 'start_date' in fields):fields['start_date']=evidence['start_date']
    if evidence['days'] is not None and (not strict or 'days' in fields):fields['days']=evidence['days']
    else:
        from .time_parser import parse_daily_window
        other_temporal_reply=bool(evidence['start_date'] or parse_daily_window(message))
        if evidence['relative_offset'] or (context.get('days') and other_temporal_reply):
            fields.pop('days',None)
    date_hint=re.search(r'\d{1,2}/\d{1,2}|\d{4}-\d{2}-\d{2}|\b(?:ngay|tuan|thang|tomorrow|today|next|this|thu|chu nhat)\b',text)
    if context.get('start_date') and not evidence['start_date'] and not date_hint:fields.pop('start_date',None)
    return fields,evidence
