"""Parse explicit same-day clock ranges independently of LLM extraction."""
import re
import unicodedata

MISSING_WINDOW_CONSTRAINT = 'Cần xác định giờ bắt đầu và kết thúc cụ thể trước khi đổi khung giờ.'


def parse_clock_ranges(message):
    text=''.join(c for c in unicodedata.normalize('NFD',message.casefold().replace('đ','d')) if unicodedata.category(c)!='Mn')
    clock=r'(\d{1,2})(?:\s*(h|:|gio)\s*(\d{1,2})?)?\s*(sang|chieu|toi|trua)?'
    def clock_value(hour,minute,period):
        hour=int(hour);minute=int(minute or 0)
        if period in ('chieu','toi','trua') and hour<12:hour+=12
        if period=='sang' and hour==12:hour=0
        return f'{hour:02d}:{minute:02d}'
    ranges=[]
    for match in re.finditer(r'(?<![\d/:-])'+clock+r'\s*(?:den|toi|[-–—])\s*'+clock+r'(?!\d)',text):
        sh,su,sm,sp,eh,eu,em,ep=match.groups()
        if su or eu or sp or ep:ranges.append({'start':clock_value(sh,sm,sp),'end':clock_value(eh,em,ep)})
    return ranges


def parse_daily_window(message):
    ranges=parse_clock_ranges(message)
    return ranges[0] if ranges else None


def recover_collecting_window(conversation):
    """Repair an old form-overwritten draft from explicit user evidence only.

    An existing validated plan remains authoritative. Advice, meals, rests and
    scoped-day edits must never become the whole trip's daily window.
    """
    if conversation.get('draft_plan_id') or conversation.get('trip_id'):
        return
    from .schemas import TimeWindow
    from .edit_references import readonly_edit_request
    from app.modules.semantic_search.text_utils import folded
    for item in reversed(conversation.get('messages',[])):
        if item.get('role')!='user':continue
        message=item.get('text','');text=folded(message)
        if readonly_edit_request(message):continue
        if re.search(r'\bngay\s+\d{1,2}\b',text) and not re.search(r'\b(?:moi ngay|lap lich|lich trinh|khoi hanh)\b',text):continue
        if re.search(r'\b(?:an trua|an toi|bua trua|bua toi|nghi trua|nghi tu)\b',text) and not re.search(r'\b(?:moi ngay|khung gio|tham quan|lap lich|lich trinh)\b',text):continue
        ranges=parse_clock_ranges(message)
        if not ranges:continue
        if len(ranges)!=1:return # Multi-session windows also need their breaks.
        try:window=TimeWindow.model_validate(ranges[0]).model_dump()
        except ValueError:continue
        draft=conversation.setdefault('draft',{})
        draft['daily_window']=window
        if draft.get('unresolved_constraints'):
            draft['unresolved_constraints']=[c for c in draft['unresolved_constraints'] if c!=MISSING_WINDOW_CONSTRAINT]
        return
