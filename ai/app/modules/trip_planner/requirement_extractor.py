"""Rule extraction plus an opt-in Gemini structured-output adapter (no place generation)."""
import json
import re
from typing import Literal
from datetime import date
from pydantic import Field,field_validator
from app.modules.semantic_search.text_utils import folded, negative_before
from app.modules.recommendation.schemas import Contract, Text, Identifier
from .schemas import TripRequest,TimeWindow,Coordinate


CLEARABLE_FIELDS=frozenset(['max_daily_activity_minutes','max_daily_distance_km','max_leg_minutes',
        'max_origin_minutes','max_leg_distance_km','min_visit_minutes','stops_per_day','free_only',
        'start_location','end_location','return_to_start','breaks','day_windows','day_stop_limits',
        'meal_windows','meal_start_times','preference_weights','required_place_names',
        'excluded_place_names','optional_place_names','excluded_preferences','avoided_preferences'])

class RequirementFields(Contract):
    resolved_constraints: list[str] = Field(default_factory=list,description='Exact entries from context.unresolved_constraints explicitly withdrawn/resolved in this turn. Remove only those entries, keep all others. For withdrawing an unsupported requirement, use this list, not an invented clear_fields name.')
    clear_fields: list[str] = Field(default_factory=list,description='Names of optional constraints explicitly withdrawn now; omitted/[] means keep. Never clear and set the same field. Required trip fields cannot be cleared. Use schema field names, e.g. max_daily_activity_minutes, max_leg_minutes, required_place_names.')

    @field_validator('clear_fields')
    @classmethod
    def allowed_clears(cls,value):
        if len(value)>len(CLEARABLE_FIELDS) or not set(value)<=CLEARABLE_FIELDS:
            raise ValueError('Unknown or unsupported constraint to clear')
        return list(dict.fromkeys(value))
    city: Text | None = None
    start_date: date | None = Field(None,description='Valid full departure date: explicit day/month/year, a relative date anchored to current_date, or resolved from previously stated dates. Never supply an unstated month/year from current_date. Otherwise null and clarify.')
    days: int | None = Field(None,ge=1,le=14)
    party_size: int | None = Field(None,ge=1,le=100,description='Total travelers including the speaker. Apply an explicit increase/decrease to the confirmed group size; do not repeat the old total. If no starting count is known, clarify rather than inventing it.')
    preferences: list[Text] | None = Field(None,max_length=30)
    duration_focus: list[Text] | None = Field(None,max_length=10,description='Experiences or named venues the user explicitly wants to spend MORE TIME on; [] means automatic similarity-based time allocation. This is separate from general preferences. Never invent visit durations.')
    visit_duration_mode: Literal['fixed','adaptive'] | None = None
    excluded_preferences: list[Text] | None = Field(None,max_length=30)
    avoided_preferences: list[Text] | None = Field(None,max_length=30,description='Soft dislikes; lower rank, never a hard exclusion.')
    preference_weights: dict[str,float] | None = Field(None,description='Explicit percentages as fractions or ordered priorities with descending positive weights; do not invent numeric limits.')
    free_only: bool | None = None
    min_visit_minutes: int | None = Field(None,ge=10,le=720)
    max_leg_distance_km: float | None = Field(None,gt=0,le=1000)
    day_windows: dict[int,TimeWindow] | None = None
    day_stop_limits: dict[int,int] | None = None
    include_types: list[Literal['Attraction','Restaurant']] | None = None
    return_to_start: bool | None = None
    unresolved_constraints: list[Text] | None = Field(None,max_length=30,description='Explicit mandatory requirements not representable by other fields: verified accessibility/capacity, road avoidance, per-day transport/themes/mandatory venue, multiple plans, restoring/moving/preserving days, breakfast times, min meals/day, minimum stop count, guaranteed astronomical event timing, airport deadline without known coordinates. Ordinary interests, quietness/crowd wishes and wanting to see sunrise are soft preferences, not verification demands. Keep genuine mandatory requirements; [] only when explicitly withdrawn/resolved.')
    max_daily_distance_km: float | None = Field(None,gt=0,le=1000)
    max_leg_minutes: int | None = Field(None,gt=0,le=600,description='Travel cap between consecutive stops, not travel from a hotel/origin.')
    max_origin_minutes: int | None = Field(None,gt=0,le=600,description='Maximum routing minutes from hotel/origin to each destination. Requires exact start_location; clarify if unknown, never substitute max_leg_minutes.')
    stops_per_day: int | None = Field(None,ge=1,le=30)
    fill_day: bool | None = None
    daily_window: TimeWindow | None = None
    max_daily_activity_minutes: int | None = Field(None,ge=30,le=1440)
    activity_budget_mode: Literal['auto','explicit'] | None = None
    travel_pace: Literal['relaxed','balanced','explore','custom'] | None = Field(None,description='Explicit trip pace: relaxed (thu tha), balanced (can bang), explore (kham pha toi da), custom (explicit activity time). Backend maps pace to activity minutes, never infer daily_window from pace. Preserve explicit time caps; custom requires a number or existing activity cap.')
    breaks: list[TimeWindow] | None = Field(None,max_length=5)
    meal_windows: dict[Literal['lunch','dinner'],TimeWindow] | None = Field(None,description='Change meal windows only if explicitly requested; default lunch 11:30-13:30, dinner 18:00-20:00. Preserve unchanged meal windows.')
    meal_start_times: dict[Literal['lunch','dinner'],str] | None = Field(None,description='Explicit exact meal start times in HH:MM; lunch at 14h becomes lunch:14:00. Never infer different meal times to fit a route.')
    start_location: Coordinate | None = None
    end_location: Coordinate | None = None
    required_place_names: list[Text] | None = Field(None,max_length=30,description='Specific named venues only, never cities, categories or search criteria.')
    optional_place_names: list[Text] | None = Field(None,max_length=30,description='Named venues desired only if time allows; never mandatory or extra dwell focus.')
    excluded_place_names: list[Text] | None = Field(None,max_length=30)
    transport: Literal["driving","walking","cycling"] | None = None
    modification_day: int | None = Field(None,ge=1,le=14)
    remove_text: str | None = Field(None,max_length=300)
    add_text: str | None = Field(None,max_length=300,description='Venue name or desired venue/experience theme explicitly requested to ADD to an existing itinerary. Themes in a proposal are resolved to real candidates before confirmation. Not required_place_names for creating a trip. Preserve the request when the day is unspecified.')
    addition_kind: Literal['experience','venue'] | None = Field(None,description='experience adds a general interest/theme to an existing trip; venue adds a specific named place. Experience may require rebuilding the plan within confirmed hours. Never use experience for a named-place insertion.')
    addition_place_id: Identifier | None = None
    addition_place_name: Text | None = Field(None,description='Exact user-specified named venue to add. Never use for a theme/category. Backend resolves this against catalog and will not substitute a different venue.')
    addition_place_type: Literal['Attraction','Restaurant'] | None = Field(None,description='Type of the new addition only: Restaurant for dining/food experiences, Attraction for sightseeing. Not a change to existing trip include_types.')
    auto_apply_addition: bool | None = Field(None,description='True for a request to add an experience/place now: compute, validate and apply without asking again. False for explicit consultation/proposal only, not yet applying. Applies only to additions, never replacement/deletion.')
    preserve_existing_places: bool | None = Field(None,description='True only when the user explicitly requires keeping every current stop while adding an experience. Then do not rebuild by replacing stops.')
    replacement_query: str | None = Field(None,max_length=2000,description='Only a replacement explicitly requested now; null for pure deletion or addition. Never carry a replacement from an earlier turn.')
    replacement_count: int | None = Field(None,ge=1,le=10,description='Exact requested number of new stops replacing the old stop; null permits a feasible 1-3 stops.')

    @field_validator('remove_text','add_text','replacement_query',mode='before')
    @classmethod
    def empty_edit_is_unspecified(cls,value):
        if isinstance(value,str):
            # Some native function responses double-escape Unicode inside args.
            # Decode BMP text only; do not run a general escape decoder on user text.
            value=re.sub(r'\\u([0-9a-fA-F]{4})',lambda m:chr(int(m[1],16)) if not 0xD800<=int(m[1],16)<=0xDFFF else m[0],value)
        return None if isinstance(value,str) and not value.strip() else value


class RequirementExtractor:
    def __init__(self, store):
        self.store=store

    def llm(self,message,context):
        from app.llm.client import GeminiClient
        return GeminiClient().extract(message,context,RequirementFields)    
# chuyển lời người dùng thành dữ liệu có cấu trúc 
    def extract(self,message,context=None,use_llm=False,fields_override=None,strict_fields_override=False):
        text=folded(message)
        warnings=[]
        fields={}
        cities=set(self.store.catalog_cities() if hasattr(self.store,'catalog_cities') else
                   (json.loads(r["data"])["city"] for r in self.store.places()))|{"Đà Nẵng","Hội An","Huế","Nha Trang","Hà Nội","Đà Lạt","Phú Quốc","Hồ Chí Minh"}
        # A resolved edit target is a venue name, not destination evidence.
        # Names can contain several cities (e.g. regional restaurant brands).
        city_text=text
        for key in ('remove_text','addition_place_name'):
            name=(fields_override or {}).get(key)
            if isinstance(name,str) and name.strip():
                city_text=city_text.replace(folded(name),' ')
        found=[city for city in cities if re.search(r"\b"+re.escape(folded(city))+r"\b",city_text)]
        if len(found)==1:
            fields["city"]=found[0]
        elif len(found)>1:
            warnings.append("Chuyến đi nhiều thành phố chưa hỗ trợ; hãy chọn một city")
        from .temporal_requirements import temporal_evidence,reconcile_temporal
        calendar_evidence=temporal_evidence(message)
        if calendar_evidence['days'] is not None:fields['days']=calendar_evidence['days']
        if match:=re.search(r"(?<!\w)(-?\d{1,3})\s+(?:người|nguoi)\b",message,re.I) or re.search(r"\b(\d{1,3})\s+nguoi\b",text):
            fields["party_size"]=int(match[1])
        if match:=re.search(r"\b(\d{4}-\d{2}-\d{2})\b",message):
            try: fields["start_date"]=date.fromisoformat(match[1]).isoformat()
            except ValueError: raise ValueError('Ngày khởi hành không hợp lệ') from None
        elif match:=re.search(r"\b(\d{1,2})/(\d{1,2})/(\d{4})\b",message):
            try: fields["start_date"]=date(int(match[3]),int(match[2]),int(match[1])).isoformat()
            except ValueError: raise ValueError('Ngày khởi hành không hợp lệ') from None
        match=re.search(r"(?:moi ngay.*?)(\d)(?:\s+(\d))?\s+(?:dia diem|diem)",text)
        match=match or re.search(r"\b(\d)(?:\s+(\d))?\s+(?:dia diem|diem)(?:\s+moi)?\s+ngay",text)
        if match:
            fields["stops_per_day"]=int(match[2] or match[1])
        preferences=[]
        for value in ("biển","bình minh","hoàng hôn","hải sản","cà phê","ẩm thực","thiên nhiên","văn hóa","bảo tàng","nghỉ dưỡng"):
            if (m:=re.search(r"\b"+re.escape(folded(value))+r"\b",text)) and not negative_before(text,m.start()):
                preferences.append(value)
        if preferences:
            if re.search(r'\bthem\b',text) and not re.search(r'\b(?:ngay|dia diem)\b',text):
                preferences=list(dict.fromkeys([*(context or {}).get('preferences',[]),*preferences]))
            fields["preferences"]=preferences
        for phrase,mode in (("di bo","walking"),("xe dap","cycling"),("o to","driving")):
            if (m:=re.search(r"\b"+phrase+r"\b",text)) and not negative_before(text,m.start()):
                fields["transport"]=mode
        explicit_transport=fields.get('transport')
        if match:=re.search(r"\bngay\s+(?:thu\s+)?(\d{1,2}|hai|ba|tu|nam|sau|bay|mot)\b",text):
            numbers={"mot":1,"hai":2,"ba":3,"tu":4,"nam":5,"sau":6,"bay":7}
            fields["modification_day"]=int(match[1]) if match[1].isdigit() else numbers[match[1]]
        if match:=re.search(r"\b(?:bo|xoa)\s+(.+?)(?:\s+di\b|\s+thay\b|$)",text):
            fields["remove_text"]=match[1].strip()
        if match:=re.search(r'\bthem\s+(.+?)(?:\s+vao\s+ngay\b.*|$)',text):fields['add_text']=match[1].strip(' .,!?')
        if match:=re.search(r"\bthay(?:\s+bang)?\s+(.+)$",text):
            fields["replacement_query"]=match[1].strip()
        if match:=re.search(r'\b(?:doi|thay)\s+(.+?)\s+(?:sang|bang|thanh)\s+(.+)$',text):
            fields['remove_text']=match[1].strip()
            fields['replacement_query']=match[2].strip()
        if fields_override is not None:
            if strict_fields_override:
                fields={};found=[];warnings=[]
            for key in ('modification_day','remove_text','add_text','replacement_query'):fields.pop(key,None)
            fields.update(fields_override)
        elif use_llm:
            understood=self.llm(message,context or {})
            for key in ('modification_day','remove_text','add_text','replacement_query'):fields.pop(key,None)
            fields.update(understood)
        fields,calendar_evidence=reconcile_temporal(message,fields,context or {},strict_fields_override)
        # Explicit relative counts have deterministic evidence, like date offsets.
        # Limit this to a standalone update so later corrections in a compound
        # request remain the model's responsibility instead of being overwritten.
        if not strict_fields_override and isinstance((context or {}).get('party_size'),int):
            from .temporal_requirements import NUMBER,number_value
            delta=re.fullmatch(r'(?:(?:toi|minh|chuyen di)\s+)?(them|tang|giam|bot)\s+('+NUMBER+r')\s+(?:nguoi|khach)(?:\s+nua)?[.!?]*',text)
            if delta:
                fields['party_size']=context['party_size']+(1 if delta[1] in ('them','tang') else -1)*number_value(delta[2])
        # Preserve an explicit time priority even if the model omits it. Match only
        # stated preference labels inside a positive, bounded more-time clause.
        focus=[]
        labels=list(dict.fromkeys([*preferences,*((context or {}).get('preferences') or []),*(fields.get('preferences') or [])]))
        for clause in re.finditer(r'\b(?:danh|de|uu tien)\s+(?:nhieu|them)\s+thoi gian(?:\s+hon)?\s+(?:cho|o)\s+([^.!?;\n]+)',text):
            if negative_before(text,clause.start()):continue
            target=clause[1]
            focus.extend(label for label in labels if re.search(r'\b'+re.escape(folded(label))+r'\b',target))
        if focus:
            fields['duration_focus']=list(dict.fromkeys(focus))
            fields['visit_duration_mode']='adaptive'
        # A schema-valid LLM date can still invent an unstated month/year.
        # Accept full years, contextual dates or genuinely relative expressions.
        relative_date=re.search(r'\b(ngay mai|ngay kia|hom nay|hom qua|tuan nay|tuan sau|thang sau|tomorrow|today|yesterday|next|this|monday|tuesday|wednesday|thursday|friday|saturday|sunday|thu hai|thu ba|thu tu|thu nam|thu sau|thu bay|chu nhat)\b',text)
        if fields.get('start_date') and not (context or {}).get('start_date') and not calendar_evidence['start_date'] and not re.search(r'\b\d{4}\b',text) and not relative_date:
            fields.pop('start_date')
            warnings.append('Cần xác định đủ ngày, tháng và năm khởi hành; không tự suy đoán phần còn thiếu.')
        if explicit_transport:
            fields['transport']=explicit_transport
        elif 'may bay' in text:
            fields.pop('transport',None)
        if 'dung mac dinh' in text:
            existing=context or {}
            if not existing.get('party_size') and not re.search(r'\b\d+\s+nguoi\b',text):fields['party_size']=1
            if not existing.get('transport') and not re.search(r'\b(o to|di bo|xe dap|may bay)\b',text):fields['transport']='driving'
            if not existing.get('daily_window') and not re.search(r'\d\s*(?:h|gio|:)',message,re.I):fields['daily_window']={'start':'09:00','end':'18:00'}
        if fields.get('preferences') is not None and re.search(r'\b(?:them trai nghiem|them so thich|thich them)\b',text):
            fields['preferences']=list(dict.fromkeys([*(context or {}).get('preferences',[]),*fields['preferences']]))
        if not strict_fields_override and not re.search(r'\b(bo|thay|doi|xoa|them)\b',text):
            for name in ('modification_day','remove_text','replacement_query','add_text'):fields.pop(name,None)
        if (match:=re.search(r'(?:moi ngay|mot ngay|ngay)\s+(?:khoang|toi da)?\s*(\d{1,2})\s*(?:tieng|gio)\s*(?:hoat dong|tham quan)',text)):
            fields['max_daily_activity_minutes']=int(match[1])*60
        if (match:=re.search(r'(?:tham quan|hoat dong)\s*(?:khoang|toi da)?\s*(\d{1,2})\s*(?:tieng|gio)',text)):
            fields['max_daily_activity_minutes']=int(match[1])*60
        if not strict_fields_override:
            pace_match=re.search(r'\b(?:nhip do(?: du lich)?|di|chuyen di)\s+(thu tha|can bang|kham pha toi da|tuy chinh)\b',text)
            if pace_match:fields['travel_pace']={'thu tha':'relaxed','can bang':'balanced','kham pha toi da':'explore','tuy chinh':'custom'}[pace_match[1]]
        from .time_parser import parse_daily_window,parse_clock_ranges,MISSING_WINDOW_CONSTRAINT
        # Exact clocks need user evidence; a vague period or "later" is not one.
        # folded() removes punctuation, including the colon in HH:MM. Inspect
        # complete ranges on the original message before judging model evidence.
        explicit_ranges=parse_clock_ranges(message)
        clock_evidence=explicit_ranges or re.search(r'\d{1,2}\s*(?:h\b|h(?=\d)|gio\b|:|tieng\b)|\b(?:mot|hai|ba|tu|bon|nam|sau|bay|tam|chin|muoi)\s+(?:gio|tieng)\b',text)
        meal_time_missing=bool(not clock_evidence and re.search(r'\b(?:doi|dieu chinh)\b.*\b(?:gio an|bua an|an trua|an toi)\b',text))
        window_change_requested=bool(re.search(r'\b(?:khung gio|gio tham quan|gio di choi|(?:bat dau|ket thuc|tham quan|di choi)(?:\s+\w+){0,2}\s+(?:som|muon|tre))\b',text))
        if meal_time_missing:
            # Asking to change a meal without supplying a clock is not a new
            # daily window. Keep all confirmed times until the user supplies it.
            for key in ('daily_window','day_windows','meal_windows','meal_start_times'):
                fields.pop(key,None)
        if fields.get('daily_window') and not clock_evidence and 'dung mac dinh' not in text:
            if fields['daily_window']!=(context or {}).get('daily_window'):
                fields.pop('daily_window',None)
                if window_change_requested:
                    fields['unresolved_constraints']=list(dict.fromkeys([*fields.get('unresolved_constraints',[]),MISSING_WINDOW_CONSTRAINT]))
        meal=re.search(r'\b(?:an|bua)\s+(trua|toi)\b',text)
        meal_only=meal and not re.search(r'\b(khung gio|tham quan|moi ngay|lap lich|lich trinh)\b',text)
        rest_only=bool(re.search(r'\bnghi\s+(?:trua|tu|luc)\b',text)) and len(parse_clock_ranges(message))==1
        if meal_only:fields.pop('daily_window',None)
        if window:=parse_daily_window(message):
            ranges=parse_clock_ranges(message)
            if rest_only:
                fields.pop('daily_window',None);fields.pop('meal_windows',None)
                fields['breaks']=[window]
            elif fields.get('day_windows'):
                fields.pop('daily_window',None)
            elif len(ranges)>1 and not meal_only:
                from .schemas import minutes
                ranges=sorted((TimeWindow.model_validate(w).model_dump() for w in ranges),key=lambda w:w['start'])
                if any(minutes(a['end'])>minutes(b['start']) for a,b in zip(ranges,ranges[1:])):raise ValueError('Overlapping daily windows need clarification')
                fields['daily_window']={'start':ranges[0]['start'],'end':ranges[-1]['end']}
                blocked=[{'start':a['end'],'end':b['start']} for a,b in zip(ranges,ranges[1:]) if a['end']<b['start']]
                blocked+=list((context or {}).get('breaks',[]))
                merged=[]
                for b in sorted(blocked,key=lambda b:b['start']):
                    if merged and b['start']<=merged[-1]['end']:merged[-1]['end']=max(merged[-1]['end'],b['end'])
                    else:merged.append(dict(b))
                fields['breaks']=merged
            elif meal_only:
                fields.setdefault('meal_windows',{})['lunch' if meal[1]=='trua' else 'dinner']=window
            else:fields['daily_window']=window
        elif meal_only:
            clock=re.search(r'\b(?:an|bua)\s+(trua|toi)\s+(?:(?:luc|vao)\s+)?(\d{1,2})(?:\s*(?:h|:|gio)\s*(\d{1,2})?)',text)
            if clock:
                hour=int(clock[2]);minute=int(clock[3] or 0)
                if clock[1]=='toi' and hour<12:hour+=12
                fields.setdefault('meal_start_times',{})['lunch' if clock[1]=='trua' else 'dinner']=f'{hour:02d}:{minute:02d}'
        if strict_fields_override and fields_override is not None:
            # In the experiment, a number in a hypothetical clause is not a confirmed update.
            # Keep backend evidence checks above, but never reintroduce regex-only fields.
            allowed_overrides=set(fields_override)
            if calendar_evidence['start_date'] and re.fullmatch(r'(?:(?:ngày khởi hành|ngay khoi hanh|khởi hành|khoi hanh|ngày|ngay)\s+)?(?:\d{1,2}/\d{1,2}(?:/\d{4})?|\d{4}-\d{2}-\d{2}|(?:(?:năm|nam)\s+)?\d{4})',message.strip(),re.I):
                allowed_overrides.add('start_date')
            if 'daily_window' in allowed_overrides:allowed_overrides.add('unresolved_constraints')
            fields={k:v for k,v in fields.items() if k in allowed_overrides}
        # Typed validation catches impossible day counts/party sizes from both parsers.
        fields=RequirementFields.model_validate(fields).model_dump(mode="json",exclude_none=True)
        cleared=set(fields.get('clear_fields',[]))
        for key in cleared:
            if key in fields and fields[key] is not None:
                raise ValueError('A requirement cannot be set and cleared together')
            fields.pop(key,None)
        if 'duration_focus' in fields and 'visit_duration_mode' not in fields:
            fields['visit_duration_mode']='adaptive'
        if 'max_daily_activity_minutes' in fields and 'activity_budget_mode' not in fields:fields['activity_budget_mode']='explicit'
        from .travel_pace import apply_pace
        apply_pace(fields,context)
        allowed=set(TripRequest.model_fields)-{"user_id"}
        draft={k:v for k,v in (context or {}).items() if k in allowed}
        resolved=fields.get('resolved_constraints',[])
        previous=(context or {}).get('unresolved_constraints',[])
        if len(resolved)>30 or not set(resolved)<=set(previous):
            raise ValueError('Cannot resolve an unknown constraint')
        for key in cleared:
            draft.pop(key,None)
            target={'required_place_names':'required_place_ids','excluded_place_names':'excluded_place_ids',
                    'optional_place_names':'optional_place_ids'}.get(key)
            if target:draft.pop(target,None)
        if 'max_daily_activity_minutes' in cleared:draft['activity_budget_mode']='auto'
        if 'stops_per_day' in cleared:draft['fill_day']=True
        if 'breaks' in cleared:draft.pop('meal_break_is_rest',None)
        draft.update({k:v for k,v in fields.items() if k in allowed})
        if fields.get('travel_pace') is not None or fields.get('max_daily_activity_minutes') is not None:
            draft.pop('day_activity_limits',None)
        if explicit_ranges and fields.get('daily_window') and not meal_only and not rest_only:
            # Recover conversations already carrying this exact parser-generated
            # blocker. Never clear unrelated user constraints or infer missing clocks.
            draft['unresolved_constraints']=[c for c in draft.get('unresolved_constraints',[]) if c!=MISSING_WINDOW_CONSTRAINT]
            if fields.get('unresolved_constraints') is not None:
                fields['unresolved_constraints']=[c for c in fields['unresolved_constraints'] if c!=MISSING_WINDOW_CONSTRAINT]
        elif not window_change_requested and (MISSING_WINDOW_CONSTRAINT not in (context or {}).get('unresolved_constraints',[]) or
                not (context or {}).get('daily_window') and (calendar_evidence['start_date'] or calendar_evidence['partial_date'])):
            # A model echo of an old assistant error cannot create a new missing-
            # window constraint during an unrelated preference/venue update.
            draft['unresolved_constraints']=[c for c in draft.get('unresolved_constraints',[]) if c!=MISSING_WINDOW_CONSTRAINT]
        if resolved:
            draft['unresolved_constraints']=[c for c in draft.get('unresolved_constraints',[]) if c not in resolved]
        if fields.get('daily_window') and 'max_daily_activity_minutes' not in fields and 'activity_budget_mode' not in (context or {}):
            draft['activity_budget_mode']='auto'
        if fields.get('breaks') is not None:draft['meal_break_is_rest']=True
        for key in ('meal_windows','meal_start_times'):
            if key in fields:draft[key]={**({} if key in cleared else (context or {}).get(key,{})),**fields[key]}
        for key in ('day_windows','day_stop_limits','preference_weights'):
            if key in fields:draft[key]={**({} if key in cleared else (context or {}).get(key,{})),**fields[key]}
        for name in fields.get('meal_windows',{}):
            if name not in fields.get('meal_start_times',{}):draft.get('meal_start_times',{}).pop(name,None)
        if fields.get('stops_per_day') is not None:draft['fill_day']=False
        if len(found)>1:
            draft['unresolved_constraints']=list(dict.fromkeys([*draft.get('unresolved_constraints',[]),'Chuyến đi qua nhiều thành phố cần xác định phạm vi và thời gian di chuyển trước khi xếp lịch.']))
        # Migrate only the exact blocker introduced by the old keyword rule when
        # the user explicitly restates this as a wish. Keep genuine hard constraints.
        legacy='Cần xác minh địa điểm và thời điểm ngắm bình minh; hiện chưa hỗ trợ bảo đảm hoạt động này.'
        if re.search(r'\b(?:thich|mong muon|neu duoc)\b',text) and re.search(r'\b(?:binh minh|sunrise)\b',text) and not re.search(r'\b(?:bat buoc|phai|dam bao|chinh xac)\b',text):
            draft['unresolved_constraints']=[c for c in draft.get('unresolved_constraints',[]) if c!=legacy]
        if 'may bay' in text and not explicit_transport and not (context or {}).get('transport'):
            draft.pop('transport',None)
        if fields.get('city') and (context or {}).get('city') and folded(fields['city'])!=folded(context['city']):
            for key in ('required_place_ids','optional_place_ids','excluded_place_ids','selected_place_ids','start_location','end_location','opening_overrides','duration_overrides','visit_windows','day_start_place_ids'):
                draft.pop(key,None)
        if fields.get('days'):
            for key in ('day_windows','day_stop_limits','day_activity_limits','day_start_place_ids'):
                if key in draft:draft[key]={k:v for k,v in draft[key].items() if int(k)<=fields['days']}
        unresolved=[]
        needs_names=any(fields.get(k) for k in ('required_place_names','excluded_place_names','optional_place_names'))
        places=(self.store.catalog_names() if needs_names else [{'city':c} for c in self.store.catalog_cities()]) if hasattr(self.store,'catalog_names') else [json.loads(r['data']) for r in self.store.places()]
        if fields.get('city'):
            matches=sorted({p['city'] for p in places if folded(p['city'])==folded(fields['city'])})
            if len(matches)==1:fields['city']=draft['city']=matches[0]
        for key,target in [('required_place_names','required_place_ids'),('excluded_place_names','excluded_place_ids'),('optional_place_names','optional_place_ids')]:
            if fields.get(key) is not None:
                ids=[]
                for name in fields[key]:
                    candidates=[p for p in places if p['active'] and (not draft.get('city') or folded(p['city'])==folded(draft['city']))
                                and folded(name)==folded(p['name'])]
                    if len(candidates)!=1:
                        candidates=[p for p in places if p['active'] and folded(name) in folded(p['name'])
                                    and (not draft.get('city') or folded(p['city'])==folded(draft['city']))]
                    if len(candidates)==1:ids.append(candidates[0]['place_id'])
                    elif key!='optional_place_names':unresolved.append(name)
                draft[target]=list(dict.fromkeys([*draft.get(target,[]),*ids]))
        # A date-only clarification must not replace the original semantic need,
        # even if the LLM echoes city/preferences from the supplied context.
        changed_preferences=fields.get('preferences') is not None and fields['preferences']!=(context or {}).get('preferences')
        if preferences or changed_preferences or (found and not draft.get('query')):
            draft["query"]=message[:2000]
        if not fields.get('excluded_preferences') and any(re.search(r"\b"+term+r"\b",text) for term in ("khong muon","khong di","khong thich","khong can")):
            warnings.append("Phủ định trong yêu cầu chưa thành ràng buộc; backend cần gửi excluded_place_ids hoặc giới hạn cụ thể")
        if "khong muon di xa" in text or "khong di xa" in text:
            warnings.append("Muốn hạn chế đi xa: hãy gửi max_daily_distance_km/max_leg_minutes; không tự đặt ngưỡng")
        if any(word in text for word in ("ngan sach","trieu","gia re","chi phi")):
            warnings.append("Chưa tối ưu ngân sách vì dữ liệu giá chưa đầy đủ")
        missing=[key for key in ("city","start_date","days") if not draft.get(key)]
        return {"extractor":"gemini_structured" if use_llm else "vietnamese_rules_v1","draft":draft,
                "fields":fields,"missing_fields":missing,"needs_clarification":bool(missing or unresolved),
                'meal_time_to_clarify':('lunch' if re.search(r'\b(?:an|bua) trua\b',text) else 'dinner' if re.search(r'\b(?:an|bua) toi\b',text) else 'unspecified') if meal_time_missing else None,
                'unresolved_place_names':unresolved,"warnings":warnings}
