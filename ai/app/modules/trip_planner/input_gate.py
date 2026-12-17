"""Ask only missing constraints; automatically plan once valid."""
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from app.modules.semantic_search.text_utils import folded
import re

REQUIRED_CHAT_FIELDS = ('city', 'days')
OPTIONAL_CHAT_FIELDS = frozenset(('start_date', 'party_size', 'transport', 'daily_window', 'preferences', 'duration_focus'))


def acknowledge_supplied_fields(conversation, fields):
    """Defaults are planning assumptions, never user-confirmed requirements."""
    assumptions = conversation.get('planning_assumptions', {})
    for key, value in fields.items():
        if value is not None:
            assumptions.pop(key, None)


def apply_preview_defaults(draft, conversation):
    if any(not draft.get(key) for key in REQUIRED_CHAT_FIELDS):
        return
    from .travel_pace import PACE_WINDOWS
    pace_window=dict(PACE_WINDOWS.get(draft.get('travel_pace') or 'balanced',PACE_WINDOWS['balanced']))
    assumptions = conversation.setdefault('planning_assumptions', {})
    # Re-select a default window with the pace, but never overwrite confirmed
    # hours or an independently changed window just because its value looks familiar.
    if 'daily_window' in assumptions and draft.get('daily_window')==assumptions['daily_window']:
        draft['daily_window']=dict(pace_window)
        assumptions['daily_window']=dict(pace_window)
    defaults = {
        # The engine needs a calendar date for opening hours. This is disclosed
        # as provisional and replaced whenever the traveler supplies a date.
        'start_date': (datetime.now(ZoneInfo('Asia/Ho_Chi_Minh')).date() + timedelta(days=1)).isoformat(),
        'party_size': 1, 'transport': 'driving',
        'daily_window': pace_window,
        'preferences': [], 'duration_focus': [],
    }
    for key, value in defaults.items():
        if draft.get(key) is None:
            draft[key] = value
            assumptions[key] = value


def planning_defaults_note(conversation):
    defaults = conversation.get('planning_assumptions', {})
    notes = []
    if 'start_date' in defaults:
        notes.append('chưa chốt ngày khởi hành (tạm tính từ ' + defaults['start_date'] + ')')
    if 'party_size' in defaults: notes.append(str(defaults['party_size']) + ' người')
    if 'transport' in defaults: notes.append('ô tô')
    if 'daily_window' in defaults:
        window = defaults['daily_window']; notes.append(window['start'] + '–' + window['end'])
    if 'preferences' in defaults: notes.append('chọn điểm tham quan và ăn uống tổng hợp, chưa cá nhân hóa sở thích')
    return ('Bản nháp đang dùng giả định: ' + '; '.join(notes) + '. Bạn có thể bổ sung ngày đi, sở thích hoặc cách di chuyển để mình điều chỉnh.') if notes else ''


def validated_followup(understanding,missing,fallback):
    """Use a natural question only for genuinely missing slots, never unvalidated recaps."""
    if not understanding or not understanding.answer:return fallback
    if understanding.ask_fields and not set(understanding.ask_fields)<=set(missing):return fallback
    questions=re.findall(r'[^.!?\n]+\?',understanding.answer)
    if len(questions)!=1:return fallback
    question=questions[0].strip()
    # Collecting a slot needs no invented numeric recap or execution claim.
    if re.search(r'\d|\b(?:da|dang)\s+(?:tao|lap|xep|tien hanh|bat dau)\b',folded(question)):return fallback
    return question


def check_inputs(message,draft,conversation):
    conversation.pop('input_confirmation',None)
    if draft.get('unresolved_constraints'):
        from .time_parser import MISSING_WINDOW_CONSTRAINT
        if MISSING_WINDOW_CONSTRAINT in draft['unresolved_constraints']:
            conversation['pending_fields']=['daily_window']
            if not draft.get('daily_window'):
                return 'Mỗi ngày bạn định đi chơi từ mấy giờ đến mấy giờ?'
            return 'Bạn cho mình giờ bắt đầu và kết thúc mới nhé; mình giữ nguyên khung giờ hiện tại cho đến khi bạn xác nhận.'
        conversation['pending_fields']=[]
        suffix=' Lịch hiện tại vẫn được giữ nguyên.' if conversation.get('draft_plan_id') or conversation.get('trip_id') else ''
        details='; '.join(c.rstrip(' .') for c in draft['unresolved_constraints'][:3])
        return 'Mình cần làm rõ thêm yêu cầu này để xếp lịch phù hợp: '+details+'. Bạn có thể nói cụ thể hơn giúp mình nhé?'+suffix
    if (draft.get('return_to_start') or draft.get('max_origin_minutes')) and not draft.get('start_location'):
        conversation['pending_fields']=[]
        return 'Bạn gửi vị trí chính xác của khách sạn để mình tính cả chặng đi và về nhé?'
    labels={'city':'điểm đến','days':'số ngày đi'}
    missing=[k for k in labels if not draft.get(k)]
    conversation['pending_fields']=missing
    if missing:return 'Bạn cho mình biết thêm '+ ' và '.join(labels[k] for k in missing[:2])+' nhé?'
    if draft.get('travel_pace')=='custom' and not draft.get('max_daily_activity_minutes'):
        conversation['pending_fields']=['max_daily_activity_minutes']
        return 'Bạn muốn dành tối đa bao nhiêu giờ hoạt động mỗi ngày? Ví dụ: 5 giờ hoạt động/ngày.'
    apply_preview_defaults(draft, conversation)
    if str(draft['start_date'])<datetime.now(ZoneInfo('Asia/Ho_Chi_Minh')).date().isoformat():
        conversation['pending_fields']=['start_date']
        return 'Ngày đi này đã qua rồi. Bạn muốn khởi hành ngày nào sắp tới?'
    from .schemas import minutes
    for meal,value in draft.get('meal_start_times',{}).items():
        if not minutes(draft['daily_window']['start'])<=minutes(value)<minutes(draft['daily_window']['end']):
            conversation['pending_fields']=['daily_window']
            label='ăn trưa' if meal=='lunch' else 'ăn tối'
            return f"Giờ {label} {value} nằm ngoài khung đi chơi {draft['daily_window']['start']}–{draft['daily_window']['end']}. Bạn muốn đổi giờ ăn hay mở rộng khung đi chơi?"
    draft.setdefault('visit_duration_mode','adaptive')
    draft.setdefault('fill_day','stops_per_day' not in draft)
    draft.setdefault('breaks',[{'start':'12:00','end':'13:00'}])
    draft.setdefault('meal_break_is_rest',False)
    if 'max_daily_activity_minutes' not in draft and 'activity_budget_mode' not in draft:
        draft.setdefault('travel_pace','balanced')
        from .travel_pace import apply_pace
        apply_pace(draft)
    draft.setdefault('activity_budget_mode','explicit' if 'max_daily_activity_minutes' in draft else 'auto')
    if draft['activity_budget_mode']=='auto':
        start,end=minutes(draft['daily_window']['start']),minutes(draft['daily_window']['end'])
        rest=sum(max(0,min(end,minutes(b['end']))-max(start,minutes(b['start']))) for b in draft['breaks'])
        draft['max_daily_activity_minutes']=max(30,end-start-rest)
    else:draft.setdefault('max_daily_activity_minutes',480)
    from .schemas import TripRequest
    TripRequest.model_validate({**draft,'user_id':'validation'})
    return None
