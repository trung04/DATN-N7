import json,os,unittest
from unittest.mock import patch
from app.agents.chat_understanding import Understanding,understand
from app.memory.conversation_store import ConversationStore
from tests import test_recommendation as fixtures


class FullHistoryPayloadTests(unittest.TestCase):
    def test_all_messages_reach_understanding_without_truncation(self):
        messages=[{'role':'user' if i%2==0 else 'assistant','text':str(i)+' '+('x'*600)} for i in range(62)]
        with patch.dict(os.environ,{'GEMINI_TOOL_CALLING':'false'}),patch('app.agents.chat_understanding.GeminiClient.generate',return_value=Understanding(intent='general_chat')) as generate:
            understand('next',{'messages':messages,'draft':{}},False)
        payload=json.loads(generate.call_args.args[1])
        self.assertEqual(payload['conversation_history'],messages)
        self.assertEqual(payload['message'],'next')

    def test_window_recovery_uses_users_and_preserves_other_constraints(self):
        from app.modules.trip_planner.time_parser import recover_collecting_window,MISSING_WINDOW_CONSTRAINT
        conv={'draft':{'daily_window':{'start':'09:00','end':'18:00'},'unresolved_constraints':[MISSING_WINDOW_CONSTRAINT,'Keep verified access']},
              'messages':[{'role':'user','text':'Mỗi ngày từ 08:00 đến 22:00'},
                          {'role':'assistant','text':'Mỗi ngày từ 09:00 đến 18:00'},
                          {'role':'user','text':'Đổi giờ ăn tối từ 18:30 đến 19:30'}]}
        recover_collecting_window(conv)
        self.assertEqual(conv['draft']['daily_window'],{'start':'08:00','end':'22:00'})
        self.assertEqual(conv['draft']['unresolved_constraints'],['Keep verified access'])

    def test_window_recovery_does_not_apply_consultation_or_day_scope(self):
        from app.modules.trip_planner.time_parser import recover_collecting_window
        window={'start':'08:00','end':'22:00'}
        for message in ['Ngày 2 từ 09:00 đến 18:00','Nếu đổi thành 09:00–18:00 thì sao? Tôi chỉ hỏi, chưa áp dụng.']:
            conv={'draft':{'daily_window':window},'messages':[{'role':'user','text':message}]}
            recover_collecting_window(conv)
            self.assertEqual(conv['draft']['daily_window'],window)
        conv={'draft_plan_id':'d','draft':{'daily_window':window},'messages':[{'role':'user','text':'9h-18h'}]}
        recover_collecting_window(conv)
        self.assertEqual(conv['draft']['daily_window'],window)


class ConversationStateTests(unittest.TestCase):
    setUp=fixtures.APITests.setUp
    tearDown=fixtures.APITests.tearDown

    def test_store_keeps_more_than_forty_messages(self):
        memory=ConversationStore(self.app.state.recommendation.store)
        conversation=memory.get(None,'u')
        messages=[{'role':'user','text':str(i)+' '+('x'*500)} for i in range(62)]
        conversation['messages']=messages
        memory.save('u',conversation)
        self.assertEqual(memory.get(conversation['conversation_id'],'u')['messages'],messages)

    def turn(self,message,decision,cid=None,context=None):
        with patch.dict(os.environ,{'GEMINI_TOOL_CALLING':'false'}),patch('app.llm.client.GeminiClient.generate',return_value=decision),patch('app.tools.tool_registry.ToolRegistry.execute') as tools:
            response=self.client.post('/api/v1/chat',json={'user_id':'u','message':message,
                'conversation_id':cid,'context':context or {},'use_llm':True,'preview_only':True})
        self.assertEqual(response.status_code,200,response.text)
        tools.assert_not_called()
        return response.json()

    def test_repeated_form_defaults_cannot_reset_hours_or_preferences(self):
        seed={'daily_window':{'start':'09:00','end':'18:00'},'preferences':[],'party_size':1}
        first=self.turn('Lập lịch Đà Nẵng 3 ngày từ 15/12/2099, 2 người, ô tô, mỗi ngày 08:00 đến 22:00.',
            Understanding(intent='trip_planning',fields={'city':'Đà Nẵng','days':3,'start_date':'2099-12-15','party_size':2,'transport':'driving','daily_window':{'start':'08:00','end':'22:00'}}),context=seed)
        cid=first['conversation_id']
        second=self.turn('Tôi thích biển và tâm linh. Ăn tối lúc 18h30.',
            Understanding(intent='trip_planning',fields={'preferences':['biển','tâm linh'],'meal_start_times':{'dinner':'18:30'}}),cid,seed)
        self.assertNotIn('nằm ngoài khung',second['message'])
        state=ConversationStore(self.app.state.recommendation.store).get(cid,'u')
        self.assertEqual(state['draft']['daily_window'],{'start':'08:00','end':'22:00'})
        self.assertEqual(state['draft']['party_size'],2)
        self.assertEqual(state['draft']['preferences'],['biển','tâm linh'])
        third=self.turn('Đổi giờ ăn',Understanding(intent='trip_planning',fields={'daily_window':{'start':'09:00','end':'18:00'}}),cid,seed)
        self.assertIn('sang lúc mấy giờ',third['message'])
        after=ConversationStore(self.app.state.recommendation.store).get(cid,'u')['draft']
        self.assertEqual(after,state['draft'])
        self.assertFalse(after.get('unresolved_constraints'))

    def test_known_preferences_survive_a_later_window_reply(self):
        memory=ConversationStore(self.app.state.recommendation.store)
        conv=memory.get(None,'u')
        conv['draft']={'city':'Đà Nẵng','start_date':'2099-12-15','days':3,'preferences':['biển','tâm linh'],'party_size':2,'transport':'driving','daily_window':{'start':'08:00','end':'22:00'}}
        memory.save('u',conv)
        result=self.turn('8h-20h',Understanding(intent='trip_planning',fields={'daily_window':{'start':'08:00','end':'20:00'}}),conv['conversation_id'],{'preferences':[],'daily_window':{'start':'09:00','end':'18:00'}})
        self.assertNotIn('biết thêm trải nghiệm',result['message'])
        state=memory.get(conv['conversation_id'],'u')['draft']
        self.assertEqual(state['preferences'],['biển','tâm linh'])
        self.assertEqual(state['daily_window'],{'start':'08:00','end':'20:00'})


if __name__=='__main__':unittest.main()
