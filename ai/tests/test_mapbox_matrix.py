import io,json,unittest,os
from unittest.mock import patch
from urllib.error import HTTPError
from fastapi import HTTPException
from tests import test_recommendation as fixtures
from app.modules.trip_planner.mapbox_matrix import MapboxMatrix

class MapboxMatrixTests(unittest.TestCase):
    setUp=fixtures.APITests.setUp
    tearDown=fixtures.APITests.tearDown

    def adapter(self):return MapboxMatrix(self.app.state.recommendation.store)
    def points(self,n=2):return [{'place_id':str(i),'latitude':16+i*.001,'longitude':108+i*.001} for i in range(n)]

    def test_units_direction_unreachable_cache_and_server_token(self):
        body={'code':'Ok','durations':[[0,120],[None,0]],'distances':[[0,2500],[None,0]]}
        with patch.dict(os.environ,{'MAPBOX_ACCESS_TOKEN':'server-test-token'}),patch('app.modules.trip_planner.mapbox_matrix.urlopen',return_value=io.BytesIO(json.dumps(body).encode())) as http:
            first=self.adapter().build(self.points(),'driving')
            second=self.adapter().build(self.points(),'driving')
        self.assertEqual(http.call_count,1)
        self.assertEqual(first['minutes'],[[0,2],[None,0]])
        self.assertEqual(first['kilometers'],[[0,2.5],[None,0]])
        self.assertEqual(second['cached_pairs'],2)
        self.assertEqual(first['source'],'mapbox');self.assertFalse(first['estimated'])
        self.assertIn('/mapbox/driving/108.0,16.0;',http.call_args.args[0].full_url)
        self.assertIn('server-test-token',http.call_args.args[0].full_url)

    def test_large_matrix_tiles_keep_each_request_below_25_coordinates(self):
        counts=[]
        def table(coords,sources,destinations,profile,deadline):
            counts.append(len(coords))
            self.assertLessEqual(len(coords),25)
            value=lambda i:round((coords[i][0]-108)*1000)
            return {'durations':[[60*(value(i)*100+value(j)) for j in destinations] for i in sources],
                    'distances':[[1000*(value(i)*100+value(j)) for j in destinations] for i in sources]}
        with patch.object(MapboxMatrix,'table',side_effect=table):result=self.adapter().build(self.points(27),'cycling')
        self.assertGreater(len(counts),1)
        self.assertEqual(result['minutes'][26][0],2600)
        self.assertEqual(result['kilometers'][0][26],26)
        self.assertEqual(result['place_ids'],list(map(str,range(27))))

    def test_auth_error_is_sanitized_and_not_retried(self):
        with patch.dict(os.environ,{'MAPBOX_ACCESS_TOKEN':'secret-test-token'}),patch('app.modules.trip_planner.mapbox_matrix.time.sleep'),patch('app.modules.trip_planner.mapbox_matrix.urlopen',side_effect=HTTPError('url',403,'Forbidden',{},None)) as http:
            with self.assertRaises(HTTPException) as error:self.adapter().build(self.points(),'walking')
        self.assertEqual(http.call_count,1)
        self.assertEqual(error.exception.detail['code'],'MAPBOX_MATRIX_UNAVAILABLE')
        self.assertNotIn('secret-test-token',str(error.exception.detail))

    def test_invalid_matrix_is_not_cached(self):
        with patch.dict(os.environ,{'MAPBOX_ACCESS_TOKEN':'test'}),patch('app.modules.trip_planner.mapbox_matrix.time.sleep'),patch('app.modules.trip_planner.mapbox_matrix.urlopen',return_value=io.BytesIO(b'{"code":"Ok","durations":[],"distances":[]}')):
            with self.assertRaises(HTTPException):self.adapter().build(self.points(),'driving')
        with self.app.state.recommendation.store.connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM route_pairs').fetchone()[0],0)

    def test_single_point_needs_no_network_and_bad_coordinates_are_rejected(self):
        with patch('app.modules.trip_planner.mapbox_matrix.urlopen') as http:
            self.assertEqual(self.adapter().build(self.points(1),'driving')['minutes'],[[0]])
            for value in (91,float('nan'),True):
                with self.subTest(value=value),self.assertRaises(ValueError):self.adapter().build([{'latitude':value,'longitude':108}],'driving')
        http.assert_not_called()

    def test_global_provider_overrides_legacy_ors_request_without_calling_ors(self):
        from app.modules.trip_planner.itinerary_optimizer import PlanningEngine
        from app.modules.trip_planner.schemas import TripRequest
        req=TripRequest(user_id='u',city='Đà Nẵng',start_date='2099-12-15',days=1,routing_provider='ors')
        with patch.dict(os.environ,{'TRIP_ROUTING_PROVIDER':'mapbox'}),patch.object(MapboxMatrix,'build',return_value={'source':'mapbox'}) as selected,patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build') as old:
            matrix,_=PlanningEngine(self.app.state.recommendation).prepare(req,[{'place':fixtures.place('p')}])
        self.assertEqual(matrix['source'],'mapbox');selected.assert_called_once();old.assert_not_called()

    def test_full_preview_uses_mapbox_matrix_and_preserves_required_places(self):
        from app.modules.trip_planner.schemas import TripRequest
        from app.workflows.draft_planning_workflow import DraftPlanningWorkflow
        fixtures.APITests.seed(self,fixtures.place('a'),fixtures.place('b',latitude=16.06,longitude=108.21))
        req=TripRequest(user_id='u',city='Đà Nẵng',start_date='2099-12-15',days=1,
            routing_provider='ors',required_place_ids=['a','b'],selected_place_ids=['a','b'])
        body={'code':'Ok','durations':[[0,120],[180,0]],'distances':[[0,2500],[3000,0]]}
        with patch.dict(os.environ,{'TRIP_ROUTING_PROVIDER':'mapbox','MAPBOX_ACCESS_TOKEN':'test'}),patch('app.modules.trip_planner.mapbox_matrix.time.sleep'),patch('app.modules.trip_planner.mapbox_matrix.urlopen',return_value=io.BytesIO(json.dumps(body).encode())),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build') as old:
            draft=DraftPlanningWorkflow(self.app.state.recommendation).create(req)
        self.assertEqual(draft['result']['routing']['source'],'mapbox')
        self.assertFalse(draft['result']['routing']['estimated'])
        self.assertEqual({a['place_id'] for d in draft['result']['days'] for a in d['activities']},{'a','b'})
        old.assert_not_called()

if __name__=='__main__':unittest.main()
