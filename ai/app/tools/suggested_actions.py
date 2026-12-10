"""Server-issued, owner/version-bound chat actions. Button clicks never call Gemini."""
import time,uuid
from datetime import date as CalendarDate
from pydantic import Field
from app.core.exceptions import Conflict,NotFound
from app.modules.recommendation.schemas import Contract,Identifier
from app.modules.trip_planner.schemas import DayEdit
from app.memory.conversation_store import ConversationStore
from app.database.repositories.trip_draft_repository import TripDraftRepository
from .tool_registry import ToolRegistry


class Values(Contract):
    selectedIds:list[Identifier]=Field(default_factory=list,max_length=5)
    start:str|None=Field(None,pattern=r'^(?:[01]\d|2[0-3]):[0-5]\d$')
    end:str|None=Field(None,pattern=r'^(?:[01]\d|2[0-3]):[0-5]\d$')
    date:CalendarDate|None=None


class SuggestedActions:
    def __init__(self,rec):
        self.rec=rec;self.memory=ConversationStore(rec.store);self.repo=TripDraftRepository(rec.store)

    def attach(self,body,output):
        if not body.preview_only or not output.get('conversation_id'):return output
        try:
            conv=self.memory.get(output['conversation_id'],body.user_id)
            plan=self.repo.get(conv['draft_plan_id'],body.user_id) if conv.get('draft_plan_id') else None
        except NotFound:return {**output,'suggested_actions':[]}
        public=[];private={}
        def add(label,tool,kind='button',args=None,options=None,minimum=1,maximum=1):
            # The deployed web contract accepts at most four suggestions.
            # Keep private executable tokens aligned with the visible actions.
            if len(public)>=4:return
            label=label[:180]
            token=str(uuid.uuid4());choices=[];mapping={}
            for text,value in options or []:
                choice=str(uuid.uuid4());choices.append({'id':choice,'label':text});mapping[choice]=value
            action={'id':token,'label':label,'kind':kind,'options':choices,'minSelections':minimum,'maxSelections':maximum}
            if kind=='window' and plan:
                action['start']=plan['request']['daily_window']['start'];action['end']=plan['request']['daily_window']['end']
            public.append(action)
            private[token]={'tool':tool,'kind':kind,'label':label,'args':args or {},'options':mapping,
                            'min':minimum,'max':maximum,'expires_at':time.time()+1800,
                            'draft_id':conv.get('draft_plan_id'),'version':plan['version'] if plan else None}
        if plan:
            stops=[(f"Ngày {d['day']} · {i+1}. {a['name']}",{'day':d['day'],'position':i+1,'name':a['name']})
                   for d in plan['result']['days'] for i,a in enumerate(d['activities'])][:80]
            days=[(f"Ngày {d['day']}",{'day':d['day']}) for d in plan['result']['days']]
            if conv.get('edit_proposal'):
                add('Áp dụng phương án','confirm_pending_change');add('Giữ lịch hiện tại','cancel_pending_change')
                add('Chi tiết địa điểm','get_place_details','select',options=stops)
            else:
                # Optional refinement follows a computed draft, never blocks it.
                add('Chi tiết địa điểm','get_place_details','select',options=stops)
                if len(stops)>=2:add('So sánh địa điểm','compare_places','compare',options=stops,minimum=2,maximum=5)
                add('Đổi giờ một ngày','modify_itinerary','window',options=days)
                # Undo is available only when a previous version exists.
                with self.rec.store.connection() as db:
                    history=db.execute('SELECT 1 FROM trip_preview_history WHERE draft_id=? AND user_id=? AND version=?',
                                       (conv['draft_plan_id'],body.user_id,plan['version']-1)).fetchone()
                if history:add('Hoàn tác lần sửa cuối','undo_last_change')
                else:add('Tối ưu lại lịch','reoptimize_itinerary','select',options=[('Toàn bộ chuyến đi',{})]+days)
        else:
            pending=conv.get('pending_fields') or [key for key in ('city','days') if not conv.get('draft',{}).get(key)]
            key=pending[0] if pending else 'continue'
            presets={
                'city':[('Đà Nẵng',{'city':'Đà Nẵng'}),('Hội An',{'city':'Hội An'})],
                'days':[(f'{n} ngày',{'days':n}) for n in (1,2,3)],
                'party_size':[(f'{n} người',{'party_size':n}) for n in (1,2,4)],
                'transport':[('Ô tô',{'transport':'driving'}),('Đi bộ',{'transport':'walking'}),('Xe đạp',{'transport':'cycling'})],
                'preferences':[(f'Thích {p}',{'preferences':[p]}) for p in ('biển','ẩm thực','tâm linh')],
                'duration_focus':[('Tự phân bổ thời gian',{'duration_focus':[]})]+[(f'Ưu tiên {p}',{'duration_focus':[p]}) for p in (conv.get('draft',{}).get('preferences') or [])[:3]],
            }
            if key=='start_date':add('Chọn ngày khởi hành','requirements','date')
            elif key=='daily_window':add('Chọn giờ tham quan','requirements','window',args={'field':'daily_window'})
            elif key in presets:
                for label,fields in presets[key][:4]:add(label,'requirements',args={'fields':fields})
            else:add('Tiếp tục lập lịch','requirements')
        conv['suggested_actions']=private
        self.memory.save(body.user_id,conv)
        return {**output,'suggested_actions':public}

    def execute(self,body):
        if not body.conversation_id:raise Conflict('Conversation required')
        conv=self.memory.get(body.conversation_id,body.user_id)
        action=conv.get('suggested_actions',{}).get(body.action_id)
        if not action or action['expires_at']<time.time():raise Conflict('Action expired')
        values=Values.model_validate(body.action_values)
        kind=action['kind'];allowed={'selectedIds'} if kind in ('select','compare') else {'selectedIds','start','end'} if kind=='window' else {'date'} if kind=='date' else set()
        if set(body.action_values)-allowed:raise ValueError('Unexpected action parameters')
        if len(values.selectedIds)!=len(set(values.selectedIds)):raise ValueError('Duplicate selection')
        options=action['options']
        needs_selection=bool(options)
        if needs_selection and not action['min']<=len(values.selectedIds)<=action['max']:raise ValueError('Selection required')
        if any(key not in options for key in values.selectedIds):raise Conflict('Choice not issued by server')
        picked=[options[key] for key in values.selectedIds]
        draft_id=conv.get('draft_plan_id')
        if action['draft_id']!=draft_id or (body.draft_id and body.draft_id!=draft_id):raise Conflict('Plan changed')
        plan=self.repo.get(draft_id,body.user_id) if draft_id else None
        if plan and (plan['version']!=action['version'] or body.expected_version is not None and body.expected_version!=plan['version']):raise Conflict('Version changed')
        tool=action['tool'];registry=ToolRegistry(self.rec,body.user_id)
        message=action['label']
        if tool=='requirements':
            from app.agents.chat_understanding import Understanding
            from app.workflows.draft_planning_workflow import DraftPlanningWorkflow
            fields=action['args'].get('fields',{})
            if kind=='date':
                if not values.date:raise ValueError('Date required')
                fields={'start_date':values.date.isoformat()};message='Khởi hành '+values.date.isoformat()
            if kind=='window':
                if not values.start or not values.end:raise ValueError('Window required')
                fields={'daily_window':{'start':values.start,'end':values.end}};message=f'Tham quan từ {values.start} đến {values.end}'
            # The message records the actual selected value as temporal evidence.
            if 'days' in fields:message=f"Đi {fields['days']} ngày"
            if 'party_size' in fields:message=f"Đi {fields['party_size']} người"
            clone=body.model_copy(update={'message':message,'intent':'trip_planning','use_llm':False,'action_id':None,'action_values':{}})
            return DraftPlanningWorkflow(self.rec).chat(clone,Understanding(intent='trip_planning',fields=fields))
        if not plan:raise Conflict('Active draft required')
        base={'draft_id':draft_id}
        if tool=='get_place_details':
            point=picked[0];output=registry.execute(tool,{**base,'day':point['day'],'position':point['position']})
            message+=': '+point['name']
        elif tool=='compare_places':
            output=registry.execute(tool,{**base,'place_names':[p['name'] for p in picked]})
            message+=': '+', '.join(p['name'] for p in picked)
        elif tool=='modify_itinerary':
            if not values.start or not values.end:raise ValueError('Window required')
            day=picked[0]['day'];edit=DayEdit(user_id=body.user_id,expected_version=plan['version'],window={'start':values.start,'end':values.end})
            from app.core.exceptions import PlanningInfeasible
            try:changed=registry.execute(tool,{**base,'day':day,'edit':edit.model_dump(mode='json')})
            except PlanningInfeasible:
                return {'conversation_id':body.conversation_id,'intent':'replanning','status':'needs_clarification',
                        'message':f'Chưa thể giữ đủ các điểm ngày {day} trong khung {values.start}–{values.end}. Bạn thử chọn khung giờ rộng hơn nhé; lịch chưa thay đổi.'}
            message=f'Đổi giờ ngày {day}: {values.start}–{values.end}'
            output={'status':'preview_updated','message':f'Mình đã đổi giờ riêng ngày {day}; các ngày khác giữ nguyên.','trip':changed['result']}
        elif tool in ('confirm_pending_change','cancel_pending_change'):
            request=body.model_dump(exclude={'intent'})
            output=registry.execute(tool,{'body':{**request,'message':message,'use_llm':False}})
            conv=self.memory.get(body.conversation_id,body.user_id)
        else:
            args={**base,'expected_version':plan['version']}
            if tool=='reoptimize_itinerary':args.update(picked[0])
            changed=registry.execute(tool,args)
            output={'status':'preview_updated','message':'Mình đã hoàn tác lần sửa cuối.' if tool=='undo_last_change' else 'Mình đã tối ưu lại tuyến, giữ nguyên địa điểm và các điều kiện.','trip':changed['result']}
        if output.get('trip'):
            updated=self.repo.get(draft_id,body.user_id)
            conv['draft']={k:v for k,v in updated['request'].items() if k!='user_id'}
            conv['trip_summary']=[{'day':d['day'],'places':[a['name'][:70] for a in d['activities'][:4]],'total_places':len(d['activities'])} for d in updated['result']['days']]
            conv.pop('pending_edit',None);conv.pop('edit_proposal',None)
            output['message']+=' Đây là bản nháp.'
        output['message']=output['message'][:4900]
        from app.guardrails import safe_output
        if not safe_output(output['message']):
            output['message']='Mình chưa thể hiển thị thông tin này an toàn. Lịch hiện tại vẫn được giữ nguyên.'
            output.pop('result',None)
        conv['messages'].extend([{'role':'user','text':message},{'role':'assistant','text':output['message']}])
        self.memory.save(body.user_id,conv)
        return {'conversation_id':body.conversation_id,'intent':'view_trip' if tool in ('get_place_details','compare_places') else 'replanning','message_source':'workflow','degraded':False,**output}
