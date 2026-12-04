import copy,uuid,unittest
from unittest.mock import patch
from app.memory.conversation_store import ConversationStore
from app.tools.suggested_actions import SuggestedActions
from app.modules.trip_planner.schemas import ChatRequest,TripRequest
from tests import test_recommendation as fixtures
from tests import test_itinerary_edit_acceptance as edits


class SuggestedActionTests(unittest.TestCase):
    setUp=fixtures.APITests.setUp
    tearDown=fixtures.APITests.tearDown
    seed=fixtures.APITests.seed
    plan=edits.ItineraryEditAcceptance.plan
    matrix=staticmethod(edits.ItineraryEditAcceptance.matrix)
    snapshot=edits.ItineraryEditAcceptance.snapshot

    def suggestions(self):
        body=ChatRequest(user_id='u',message='test',conversation_id=self.conv['conversation_id'],preview_only=True)
        result=SuggestedActions(self.app.state.recommendation).attach(body,{'conversation_id':self.conv['conversation_id'],'status':'preview_created'})
        return {a['label']:a for a in result['suggested_actions']}

    def click(self,action,values=None,request_id=None,user_id='u'):
        with patch('app.llm.client.GeminiClient.generate',side_effect=AssertionError('Action must not call LLM')),patch('app.llm.client.GeminiClient.propose_tool',side_effect=AssertionError('Action must not call LLM')),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            response=self.client.post('/api/v1/chat',json={'user_id':user_id,'message':action['label'],
                'conversation_id':self.conv['conversation_id'],'preview_only':True,'use_llm':True,
                'action_id':action['id'],'action_values':values or {},'request_id':request_id})
        self.assertEqual(response.status_code,200,response.text)
        return response.json()

    def test_detail_button_reads_chosen_place_without_llm_or_plan_write(self):
        self.plan();before=self.snapshot();actions=self.suggestions();action=actions['Chi tiết địa điểm']
        result=self.click(action,{'selectedIds':[action['options'][0]['id']]})
        self.assertEqual(result['status'],'answered',result)
        self.assertEqual(result['result']['facts'][0]['name'],before['result']['days'][0]['activities'][0]['name'])
        self.assertEqual(self.snapshot(),before)
        self.assertTrue(result['suggested_actions'])

    def test_compare_button_preserves_plan(self):
        self.plan();before=self.snapshot();action=self.suggestions()['So sánh địa điểm']
        result=self.click(action,{'selectedIds':[o['id'] for o in action['options'][:2]]})
        self.assertEqual(result['status'],'answered',result)
        self.assertEqual(len(result['result']['facts']),2)
        self.assertEqual(self.snapshot(),before)

    def test_foreign_owner_and_fabricated_choice_never_execute(self):
        self.plan();before=self.snapshot();action=self.suggestions()['Chi tiết địa điểm']
        result=self.click(action,{'selectedIds':[str(uuid.uuid4())]})
        self.assertEqual(result['status'],'needs_clarification')
        result=self.click(action,{'selectedIds':[action['options'][0]['id']]},user_id='other')
        self.assertEqual(result['status'],'needs_clarification')
        self.assertEqual(self.snapshot(),before)

    def test_window_edit_replay_and_undo_are_versioned(self):
        self.plan();before=self.snapshot();action=self.suggestions()['Đổi giờ một ngày']
        values={'selectedIds':[action['options'][0]['id']],'start':'09:00','end':'19:00'}
        rid=str(uuid.uuid4());changed=self.click(action,values,rid)
        self.assertEqual(changed['status'],'preview_updated',changed)
        after=self.snapshot();self.assertEqual(after['version'],before['version']+1)
        self.assertEqual(after['result']['days'][1:],before['result']['days'][1:])
        replay=self.click(action,values,rid)
        self.assertEqual(replay,changed);self.assertEqual(self.snapshot(),after)
        undo=next(a for a in changed['suggested_actions'] if a['label']=='Hoàn tác lần sửa cuối')
        restored=self.click(undo)
        self.assertEqual(restored['status'],'preview_updated',restored)
        self.assertEqual(self.snapshot()['result']['days'],before['result']['days'])

    def test_bare_window_request_asks_for_values_without_model_or_tools(self):
        self.plan();before=self.snapshot()
        with patch('app.llm.client.GeminiClient.generate') as llm,patch('app.llm.client.GeminiClient.propose_tool') as native,patch('app.tools.tool_registry.ToolRegistry.execute') as tool:
            reply=self.client.post('/api/v1/chat',json={'user_id':'u','conversation_id':self.conv['conversation_id'],
                'message':'Đổi giờ một ngày','preview_only':True,'use_llm':True}).json()
        self.assertEqual(reply['status'],'needs_clarification',reply)
        self.assertIn('giờ bắt đầu, kết thúc',reply['message'])
        self.assertEqual(next(a for a in reply['suggested_actions'] if a['label']=='Đổi giờ một ngày')['kind'],'window')
        self.assertEqual(self.snapshot(),before)
        llm.assert_not_called();native.assert_not_called();tool.assert_not_called()

    def test_tight_window_has_specific_message_and_keeps_plan(self):
        self.plan();before=self.snapshot();action=self.suggestions()['Đổi giờ một ngày']
        reply=self.click(action,{'selectedIds':[action['options'][1]['id']],'start':'09:00','end':'09:10'})
        self.assertEqual(reply['status'],'needs_clarification',reply)
        self.assertIn('ngày 2',reply['message']);self.assertIn('09:00–09:10',reply['message'])
        self.assertEqual(self.snapshot(),before)

    def test_stale_button_and_expired_button_are_rejected(self):
        self.plan();action=self.suggestions()['Tối ưu lại lịch']
        from app.database.repositories.trip_draft_repository import TripDraftRepository
        repo=TripDraftRepository(self.app.state.recommendation.store)
        current=self.snapshot();repo.put(TripRequest.model_validate(current['request']),current['result'],self.old['draft_id'],current['version'])
        before=self.snapshot();result=self.click(action,{'selectedIds':[action['options'][0]['id']]})
        self.assertEqual(result['status'],'needs_clarification')
        self.assertEqual(self.snapshot(),before)
        action=self.suggestions()['Chi tiết địa điểm']
        memory=ConversationStore(self.app.state.recommendation.store);conv=memory.get(self.conv['conversation_id'],'u')
        conv['suggested_actions'][action['id']]['expires_at']=0;memory.save('u',conv)
        result=self.click(action,{'selectedIds':[action['options'][0]['id']]})
        self.assertEqual(result['status'],'needs_clarification')

    def test_reoptimize_button_scopes_to_selected_day(self):
        self.plan();before=self.snapshot();action=self.suggestions()['Tối ưu lại lịch']
        result=self.click(action,{'selectedIds':[action['options'][2]['id']]})
        self.assertEqual(result['status'],'preview_updated',result)
        after=self.snapshot()
        self.assertEqual(after['version'],before['version']+1)
        self.assertEqual(after['result']['days'][0],before['result']['days'][0])
        self.assertEqual(after['result']['days'][2],before['result']['days'][2])
        self.assertEqual(after['request'],before['request'])

    def test_missing_date_can_be_selected_without_llm(self):
        memory=ConversationStore(self.app.state.recommendation.store);conv=memory.get(None,'u')
        conv.update(draft={'city':'Đà Nẵng','days':2},pending_fields=['start_date']);memory.save('u',conv);self.conv=conv
        action=self.suggestions()['Chọn ngày khởi hành']
        result=self.click(action,{'date':'2099-12-15'})
        self.assertEqual(result['status'],'needs_clarification',result)
        self.assertEqual(memory.get(conv['conversation_id'],'u')['draft']['start_date'],'2099-12-15')

    def test_confirm_and_cancel_buttons_use_exact_pending_edit(self):
        from datetime import datetime,timezone
        self.plan();before=self.snapshot()
        memory=ConversationStore(self.app.state.recommendation.store)
        target=before['result']['days'][0]['activities'][0]
        pending={'draft_id':self.old['draft_id'],'version':before['version'],'day':1,
                 'old_name':target['name'],'new_name':'Chùa Nam Hải','query':'Chùa Nam Hải',
                 'edit':{'user_id':'u','expected_version':before['version'],'remove_place_ids':[target['place_id']],'add_place_ids':['9']},
                 'created_at':datetime.now(timezone.utc).isoformat()}
        def set_pending():
            conv=memory.get(self.conv['conversation_id'],'u');conv['edit_proposal']=copy.deepcopy(pending);memory.save('u',conv)
        set_pending()
        cancel=self.suggestions()['Giữ lịch hiện tại'];result=self.click(cancel)
        self.assertEqual(result['status'],'cancelled',result);self.assertEqual(self.snapshot(),before)
        self.assertNotIn('edit_proposal',memory.get(self.conv['conversation_id'],'u'))
        set_pending()
        confirm=self.suggestions()['Áp dụng phương án'];result=self.click(confirm)
        self.assertEqual(result['status'],'preview_updated',result)
        after=self.snapshot();self.assertEqual(after['version'],before['version']+1)
        self.assertIn('9',[a['place_id'] for a in after['result']['days'][0]['activities']])
        self.assertEqual(after['result']['days'][1:],before['result']['days'][1:])


if __name__=='__main__':unittest.main()
