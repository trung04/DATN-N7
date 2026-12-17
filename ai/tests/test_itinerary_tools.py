import copy
import unittest
from types import SimpleNamespace
from unittest.mock import patch, Mock
from app.tools.tool_registry import ToolRegistry
from app.tools.function_proposals import declarations, interpret_proposal
from app.tools.llm_selection import selection_scope, check_selection
from app.agents.chat_understanding import Understanding
from app.core.exceptions import Conflict


class ItineraryToolsTests(unittest.TestCase):
    def setUp(self):
        self.registry=ToolRegistry(SimpleNamespace(store=object()),'owner')
        self.request={'user_id':'owner','city':'Da Nang','days':1,'start_date':'2026-12-15'}
        self.plan={'version':2,'request':self.request,
                   'result':{'days':[{'day':1,'activities':[{'place_id':'a'},{'place_id':'b'}]}]}}

    def test_creation_and_existing_plan_tools_are_separated(self):
        names={d['name'] for d in declarations(Understanding,True)}
        from app.tools.itinerary_tools import CONTRACTS
        self.assertEqual(set(CONTRACTS)&names,set(CONTRACTS)-{'create_itinerary'})
        self.assertNotIn('create_itinerary',names)
        self.assertEqual({d['name'] for d in declarations(Understanding,False)},
                         {'create_itinerary','continue_conversation','get_place_details','compare_places'})

    def test_owner_required_for_every_business_tool(self):
        from app.tools.itinerary_tools import CONTRACTS
        for name in CONTRACTS:
            with self.subTest(name=name),self.assertRaises(Conflict):
                ToolRegistry(SimpleNamespace(store=object())).execute(name,{})

    def test_create_uses_existing_workflow_and_binds_identity(self):
        with patch('app.workflows.draft_planning_workflow.DraftPlanningWorkflow') as workflow:
            self.registry.execute('create_itinerary',{'request':self.request})
            self.assertEqual(workflow.return_value.create.call_count,1)
            with self.assertRaises(Conflict):
                self.registry.execute('create_itinerary',{'request':{**self.request,'user_id':'other'}})
            self.assertEqual(workflow.return_value.create.call_count,1)

    def test_modify_reuses_versioned_day_edit(self):
        with patch('app.workflows.draft_planning_workflow.DraftPlanningWorkflow') as workflow:
            self.registry.execute('modify_itinerary',{'draft_id':'d','day':1,
                'edit':{'user_id':'owner','expected_version':2,'remove_place_ids':['a']}})
            self.assertEqual(workflow.return_value.edit.call_args.args[:3],('d','owner',1))
            with self.assertRaises(Conflict):
                self.registry.execute('modify_itinerary',{'draft_id':'d','day':1,
                    'edit':{'user_id':'other','expected_version':2}})

    def test_undo_checks_version_before_restore(self):
        with patch('app.database.repositories.trip_draft_repository.TripDraftRepository') as repo:
            repo.return_value.get.return_value=self.plan
            with self.assertRaises(Conflict):
                self.registry.execute('undo_last_change',{'draft_id':'d','expected_version':1})
            repo.return_value.restore.assert_not_called()
            self.registry.execute('undo_last_change',{'draft_id':'d','expected_version':2})
            repo.return_value.restore.assert_called_once_with('d','owner',2)

    def test_pending_tools_load_owned_context_and_delegate_exact_mode(self):
        for name,mode in [('propose_itinerary_change','propose'),
                          ('confirm_pending_change','confirm'),('cancel_pending_change','cancel')]:
            with self.subTest(name=name),patch('app.memory.conversation_store.ConversationStore') as memory,patch('app.database.repositories.trip_draft_repository.TripDraftRepository') as repo,patch('app.workflows.edit_proposal.handle',return_value={'status':'proposal_ready'}) as handle:
                memory.return_value.get.return_value={'draft_plan_id':'d'}
                self.registry.execute(name,{'body':{'user_id':'owner','conversation_id':'c','message':'change'}})
                memory.return_value.get.assert_called_once_with('c','owner')
                repo.return_value.get.assert_called_once_with('d','owner')
                self.assertEqual(handle.call_args.args[-2:],(mode=='propose',mode))
                repo.return_value.put.assert_not_called()

    def test_pending_rejects_different_active_plan(self):
        with patch('app.memory.conversation_store.ConversationStore') as memory,patch('app.workflows.edit_proposal.handle') as handle:
            memory.return_value.get.return_value={'draft_plan_id':'d'}
            with self.assertRaises(Conflict):
                self.registry.execute('confirm_pending_change',{'body':{'user_id':'owner','conversation_id':'c','draft_id':'other','message':'yes'}})
            handle.assert_not_called()

    def test_reoptimization_preserves_requirements_and_writes_once(self):
        with patch('app.database.repositories.trip_draft_repository.TripDraftRepository') as repo,patch('app.modules.trip_planner.itinerary_optimizer.PlanningEngine') as engine:
            repo.return_value.get.return_value=copy.deepcopy(self.plan)
            from app.modules.trip_planner.schemas import TripRequest
            engine.return_value.edit.return_value=(TripRequest.model_validate(self.request),copy.deepcopy(self.plan['result']))
            self.registry.execute('reoptimize_itinerary',{'draft_id':'d','expected_version':2})
            self.assertEqual(repo.return_value.put.call_count,1)
            self.assertEqual(repo.return_value.put.call_args.args[0],TripRequest.model_validate(self.request))

    def test_failed_reoptimization_never_writes(self):
        for failure in [TimeoutError('provider unavailable'),None]:
            with patch('app.database.repositories.trip_draft_repository.TripDraftRepository') as repo,patch('app.modules.trip_planner.itinerary_optimizer.PlanningEngine') as engine:
                repo.return_value.get.return_value=copy.deepcopy(self.plan)
                if failure:engine.return_value.edit.side_effect=failure
                else:
                    from app.modules.trip_planner.schemas import TripRequest
                    changed=copy.deepcopy(self.plan['result']);changed['days'][0]['activities']=[]
                    engine.return_value.edit.return_value=(TripRequest.model_validate(self.request),changed)
                with self.assertRaises((TimeoutError,Conflict)):
                    self.registry.execute('reoptimize_itinerary',{'draft_id':'d','expected_version':2})
                repo.return_value.put.assert_not_called()

    def test_native_controls_cannot_smuggle_fields_or_write_from_proposal(self):
        for name in ('confirm_pending_change','cancel_pending_change','undo_last_change'):
            with selection_scope(),self.assertRaises(ValueError):
                interpret_proposal({'name':name,'args':{'draft_id':'other'}},Understanding,True)
        with selection_scope():
            interpret_proposal({'name':'propose_itinerary_change','args':{}},Understanding,True)
            check_selection('propose_itinerary_change')
            with self.assertRaises(Conflict):check_selection('modify_itinerary')


if __name__=='__main__':unittest.main()
