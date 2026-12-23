"""Read-only catalog consultation. Never rank missing facts or change a plan."""
import json
from typing import Literal
from pydantic import Field,model_validator
from app.core.exceptions import Conflict
from app.modules.recommendation.schemas import Contract,Identifier,Text
from app.modules.semantic_search.text_utils import folded
from .place_details_tool import place_details

Criterion=Literal['description','opening_hours','duration_minutes','rating','amenities','address','tags','suitable_for']


class PlaceDetailsArguments(Contract):
    place_name: Text | None = Field(None,description='User-provided venue name or full natural-language reference. For an ordinal point use day and position instead; never use a bare index as a venue name.')
    city: Text | None = None
    day: int | None = Field(None,ge=1,le=14,description='Day index in the itinerary for an ordinal reference.')
    position: int | None = Field(None,ge=1,le=30,description='One-based stop position inside day: first=1, second=2. Server reads the actual place from that day; do not guess a name.')
    draft_id: Identifier | None = None

    @model_validator(mode='after')
    def target(self):
        if self.position is None and self.day is not None and self.place_name and self.place_name.isdigit():
            self.position=int(self.place_name)
            if not 1<=self.position<=30:raise ValueError('Invalid ordinal position')
        if not self.place_name and self.position is None:raise ValueError('Venue name or ordinal position required')
        return self


class ComparePlacesArguments(Contract):
    place_names: list[Text] = Field(min_length=2,max_length=5)
    city: Text | None = None
    day: int | None = Field(None,ge=1,le=14)
    draft_id: Identifier | None = None
    criteria: list[Criterion] = Field(default_factory=lambda:['description','opening_hours','duration_minutes','rating','amenities'],min_length=1,max_length=8)


CONTRACTS={'get_place_details':PlaceDetailsArguments,'compare_places':ComparePlacesArguments}
PUBLIC_FIELDS=('name','city','place_type','description','address','opening_hours','duration_minutes',
               'rating','review_count','amenities','tags','suitable_for')


def consultation_message(places,criteria=None):
    labels={'description':'Mô tả','address':'Địa chỉ','opening_hours':'Giờ mở cửa',
            'duration_minutes':'Thời gian tham quan (phút)','rating':'Đánh giá',
            'amenities':'Tiện ích','tags':'Chủ đề','suitable_for':'Phù hợp với'}
    def display(value):
        if value is None or value==[] or value=='':return 'Chưa có dữ liệu'
        if isinstance(value,str) and value.lstrip().startswith(('{','[')):
            try:return display(json.loads(value))
            except ValueError:pass
        if isinstance(value,list):return ', '.join(display(v) for v in value)
        if isinstance(value,dict):return '; '.join(f'{k}: {display(v)}' for k,v in value.items())
        return str(value)
    def opening(value):
        if isinstance(value,str):
            try:value=json.loads(value)
            except ValueError:return value
        if isinstance(value,dict):
            groups={}
            for day,hours in value.items():
                groups.setdefault(display(hours),[]).append(str(day))
            return '; '.join(f'{", ".join(days)}: {hours}' for hours,days in groups.items())
        return display(value)
    selected=criteria or list(labels)
    return '\n\n'.join('**'+p['name']+'**\n'+'\n'.join(
        f'**{labels[k]}**: {opening(p.get(k)) if k=="opening_hours" else display(p.get(k))}'
        for k in selected if criteria or p.get(k) not in (None,'',[],{})) for p in places)


def execute(rec,user_id,name,args):
    if not user_id:raise Conflict('Authenticated caller required')
    parsed=CONTRACTS[name].model_validate(args)
    plan=None
    if parsed.draft_id:
        from app.database.repositories.trip_draft_repository import TripDraftRepository
        plan=TripDraftRepository(rec.store).get(parsed.draft_id,user_id)
    city=parsed.city or (plan['request']['city'] if plan else None)
    catalog=rec.store.catalog_names() if hasattr(rec.store,'catalog_names') else [json.loads(row['data']) for row in rec.store.places()]
    catalog=[p for p in catalog if p.get('active',True) and (not city or folded(p.get('city',''))==folded(city))]
    wanted=[parsed.place_name or f'điểm thứ {parsed.position}'] if name=='get_place_details' else parsed.place_names
    resolved=[]
    for reference in wanted:
        matches=[]
        position=getattr(parsed,'position',None)
        if position is not None:
            days=plan['result']['days'] if plan else []
            scope=parsed.day or (days[0]['day'] if len(days)==1 else None)
            day=next((d for d in days if d['day']==scope),None)
            if not day or position>len(day['activities']):
                return {'status':'needs_clarification','message':'Bạn chọn ngày và vị trí địa điểm có trong lịch hiện tại nhé.'}
            if parsed.place_name and not parsed.place_name.isdigit():
                from app.modules.trip_planner.edit_references import resolve_ordinal
                target=resolve_ordinal(parsed.place_name,day) or parsed.place_name
                if folded(target)!=folded(day['activities'][position-1]['name']):
                    return {'status':'needs_clarification','message':'Tên địa điểm và vị trí trong ngày đang chỉ tới hai điểm khác nhau. Bạn muốn xem điểm nào?'}
            matches=[day['activities'][position-1]['place_id']]
        elif plan and (not parsed.city or folded(parsed.city)==folded(plan['request']['city'])):
            from app.modules.trip_planner.edit_references import find_targets,referenced_days,resolve_ordinal
            days=plan['result']['days'];scope=parsed.day
            references,unknown=referenced_days(reference,days)
            if unknown or len(references)>1:
                return {'status':'needs_clarification','message':'Bạn xác định một ngày trong lịch để mình tra cứu đúng địa điểm nhé.'}
            if references:scope=references[0]
            day=next((d for d in days if d['day']==scope),None)
            target=resolve_ordinal(reference,day) or reference
            matches=list(dict.fromkeys(m[1] for m in find_targets(target,days,scope)))
        if not matches:
            matches=list(dict.fromkeys(p['place_id'] for p in catalog if folded(p['name'])==folded(reference)))
        if len(matches)!=1:
            options=[{k:p.get(k) for k in ('name','city','address')} for p in catalog if folded(p['name'])==folded(reference)][:5]
            return {'status':'needs_clarification',
                    'message':f'Mình chưa xác định được duy nhất địa điểm “{reference}”. Bạn bổ sung tên đầy đủ, thành phố hoặc ngày trong lịch nhé.',
                    'candidates':options}
        if matches[0] in resolved:
            return {'status':'needs_clarification','message':'Các tên đang trỏ tới cùng một địa điểm. Bạn chọn ít nhất hai địa điểm khác nhau để so sánh nhé.'}
        resolved.append(matches[0])
    places=[]
    for place_id in resolved:
        source=place_details(rec,place_id)
        if not source.get('active',True):
            return {'status':'needs_clarification','message':'Địa điểm này hiện không còn hoạt động trong danh mục.'}
        fact={k:source.get(k) for k in PUBLIC_FIELDS}
        fact['missing_fields']=[k for k in PUBLIC_FIELDS if fact[k] is None or fact[k]==[] or fact[k]=='']
        places.append(fact)
    result={'facts':places,'total':len(places)}
    if name=='compare_places':result['comparison_criteria']=list(dict.fromkeys(parsed.criteria))
    return {'status':'answered','message':consultation_message(places,parsed.criteria if name=='compare_places' else None),'result':result}
