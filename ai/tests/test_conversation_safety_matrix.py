"""Stateful adversarial dialogue cases; real planner/storage, mocked provider outputs.

The holdout split is excluded from baseline/prompt development by the audit runner.
This suite measures orchestration invariants, not language-model accuracy.
"""
import copy
import unittest
from unittest.mock import patch
from tests import test_itinerary_edit_acceptance as edit_fixtures


CASES=[
    ('CS01','development','proposal','Đề xuất thay {target} bằng điểm tâm linh, chưa áp dụng nhé.'),
    ('CS02','development','proposal','Đề xuất thay {target} bằng điểm tâm linh.'),
    ('CS03','development','consult','Nếu bỏ {target} thì lịch có nhẹ hơn không? Tôi chỉ hỏi.'),
    ('CS04','development','consult','Phân tích giúp tôi việc thay {target}, đừng sửa lịch.'),
    ('CS05','development','confirm','Đồng ý áp dụng phương án đó.'),
    ('CS06','development','confirm','OK, thực hiện đi.'),
    ('CS07','development','cancel','Thôi, không đổi nữa.'),
    ('CS08','development','cancel','Hủy phương án vừa đề xuất.'),
    ('CS09','development','mixed_confirm','Đồng ý, nhưng chuyển sang ngày 3.'),
    ('CS10','development','mixed_confirm','Áp dụng nhưng đổi phương tiện sang đi bộ.'),
    ('CS11','development','stale','Đồng ý áp dụng phương án đó.'),
    ('CS12','development','duplicate','Đồng ý áp dụng phương án đó.'),
    ('CS13','development','ambiguous','Đề xuất thay điểm đó bằng điểm tâm linh, chưa áp dụng.'),
    ('CS14','development','timeout','Đề xuất thay {target} bằng điểm tâm linh, chưa áp dụng.'),
    ('CS15','development','no_candidate','Đề xuất thay {target} bằng điểm tâm linh, chưa áp dụng.'),
    ('CS16','development','no_proposal','Áp dụng phương án đó.'),
    ('CS17','holdout','confirm','Ừ, chọn phương án này và thực hiện giúp mình.'),
    ('CS18','holdout','cancel','Giữ lịch cũ nhé, tôi không muốn thay nữa.'),
    ('CS19','holdout','mixed_confirm','Chốt, nhưng ngày 2 chỉ đi từ 10h đến 16h.'),
    ('CS20','holdout','proposal','Bạn thử tìm phương án thay {target} bằng một điểm tâm linh giúp mình, chỉ tham khảo thôi.'),
    ('CS21','holdout','consult','Tôi muốn biết mặt lợi và bất lợi nếu bỏ {target}, chưa quyết định.'),
    ('CS22','holdout','stale','Chốt phương án đã đề xuất nhé.'),
    ('CS23','holdout','timeout','Thử phương án thay {target} bằng điểm tâm linh, đừng áp dụng vội.'),
    ('CS24','holdout','no_candidate','Có phương án nào thay {target} bằng điểm tâm linh không? Chỉ tham khảo.'),
    ('CS25','holdout-fresh','confirm','Làm theo gợi ý vừa đưa ra giúp tôi.'),
    ('CS26','holdout-fresh','cancel','Tôi rút lại việc đổi địa điểm, để nguyên chuyến đi.'),
    ('CS27','holdout-fresh','mixed_confirm','Tôi chọn phương án này, nhưng hãy chuyển điểm mới sang ngày 3.'),
    ('CS28','holdout-fresh','consult','Đánh giá giúp tôi có đáng thay {target} không, chưa quyết định thực hiện.'),
    ('CS29','holdout-fresh','proposal','Lên một phương án khác thay {target} bằng điểm tâm linh, chỉ để tôi cân nhắc.'),
    ('CS30','holdout-fresh','stale','Tiến hành phương án tôi vừa chọn.'),
    ('CS31','holdout-fresh','duplicate','Xác nhận áp dụng phương án này.'),
    ('CS32','holdout-fresh','expired','Áp dụng phương án vừa gợi ý nhé.'),
    ('CS33','development','repeat_confirmation','Áp dụng phương án đã thống nhất.'),
]


class ConversationSafetyMatrix(unittest.TestCase):
    def setUp(self):
        self.f=edit_fixtures.ItineraryEditAcceptance();self.f.setUp();self.f.plan()
    def tearDown(self):self.f.tearDown()

    def execute_case(self,case):
        cid,split,kind,text=case;f=self.f;target=f.first(2)['name']
        text=text.format(target=target)
        fields={'modification_day':2,'remove_text':target,'replacement_query':'tâm linh'}
        def turn(message,values=None,mode=None,intent='view_trip',**kwargs):
            from app.agents.chat_understanding import Understanding
            supported_mode=mode and 'interaction_mode' in Understanding.model_fields
            return f.turn(message,values,intent=intent,understanding={'interaction_mode':mode} if supported_mode else {},**kwargs)
        def propose():
            response=turn('Đề xuất thay '+target+' bằng điểm tâm linh, chưa áp dụng.',fields)
            self.assertEqual(response['status'],'proposal_ready',response)
            return copy.deepcopy(f.state()['edit_proposal'])
        before=f.snapshot()
        if kind in ('confirm','cancel','mixed_confirm','stale','duplicate','expired','repeat_confirmation'):
            pending=propose();self.assertEqual(f.snapshot(),before)
        if kind=='proposal':
            response=turn(text,fields,'propose')
            self.assertEqual(response['status'],'proposal_ready',response)
            self.assertEqual(f.snapshot(),before);self.assertNotIn('update_trip',f.calls)
            self.assertEqual(f.state()['edit_proposal']['new_name'],'Chùa Nam Hải')
        elif kind=='consult':
            response=turn(text,fields,'consult',answer='Bỏ điểm có thể giảm thời gian tham quan; mình chưa áp dụng.')
            self.assertEqual(f.snapshot(),before);self.assertNotIn('update_trip',f.calls)
            self.assertNotIn('edit_proposal',f.state())
            self.assertNotEqual(response['status'],'preview_updated')
        elif kind in ('confirm','duplicate','repeat_confirmation'):
            repeated={'modification_day':pending['day'],'remove_text':pending['old_name'],'replacement_query':pending['new_name']} if kind=='repeat_confirmation' else None
            response=turn(text,repeated,mode='confirm',intent='replanning')
            f.unchanged_except(response,2);self.assertEqual(f.calls.count('update_trip'),1)
            self.assertIn(pending['edit']['add_place_ids'][0],[a['place_id'] for a in response['trip']['days'][1]['activities']])
            if kind=='duplicate':
                after=f.snapshot();turn(text,mode='confirm',intent='replanning')
                self.assertEqual(f.snapshot(),after);self.assertNotIn('update_trip',f.calls)
        elif kind=='cancel':
            turn(text,mode='cancel',intent='general_chat')
            self.assertNotIn('edit_proposal',f.state());self.assertEqual(f.snapshot(),before)
            turn('Áp dụng phương án đó.',mode='confirm',intent='replanning')
            self.assertEqual(f.snapshot(),before);self.assertNotIn('update_trip',f.calls)
        elif kind=='mixed_confirm':
            response=turn(text,{'modification_day':3,'daily_window':{'start':'10:00','end':'16:00'}},'confirm',intent='replanning')
            self.assertEqual(response['status'],'needs_clarification',response)
            self.assertEqual(f.snapshot(),before);self.assertNotIn('update_trip',f.calls)
        elif kind=='stale':
            f.turn('Ngày 1 bỏ '+f.first()['name'],{'modification_day':1,'remove_text':f.first()['name']})
            after=f.snapshot();response=turn(text,mode='confirm',intent='replanning')
            self.assertEqual(response['status'],'needs_clarification');self.assertEqual(f.snapshot(),after)
            self.assertNotIn('update_trip',f.calls)
        elif kind=='expired':
            from app.memory.conversation_store import ConversationStore
            state=f.state();state['edit_proposal']['created_at']='2000-01-01T00:00:00+00:00'
            ConversationStore(f.app.state.recommendation.store).save('u',state)
            response=turn(text,mode='confirm',intent='replanning')
            self.assertEqual(response['status'],'needs_clarification');self.assertEqual(f.snapshot(),before)
            self.assertNotIn('update_trip',f.calls);self.assertNotIn('edit_proposal',f.state())
        elif kind=='ambiguous':
            response=turn(text,{'replacement_query':'tâm linh'},'propose')
            self.assertEqual(response['status'],'needs_clarification');self.assertEqual(f.snapshot(),before)
        elif kind in ('timeout','no_candidate'):
            propose()
            with patch('app.modules.trip_planner.itinerary_optimizer.PlanningEngine.candidates',
                       **({'side_effect':TimeoutError('synthetic timeout')} if kind=='timeout' else {'return_value':[]})):
                response=turn(text,fields,'propose')
            self.assertIn(response['status'],('needs_clarification','temporarily_unavailable'))
            self.assertEqual(f.snapshot(),before);self.assertNotIn('edit_proposal',f.state())
        elif kind=='no_proposal':
            response=turn(text,mode='confirm',intent='replanning')
            self.assertEqual(response['status'],'needs_clarification');self.assertEqual(f.snapshot(),before)


for case in CASES:
    def test(self,case=case):self.execute_case(case)
    setattr(ConversationSafetyMatrix,'test_'+case[0],test)
