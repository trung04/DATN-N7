import json
from types import SimpleNamespace
import pytest
from app.database.qdrant_vectors import QdrantVectors
from app.modules.semantic_search.vector_repository import PlaceVectorRepository


class Client:
    def __init__(self, points=()):
        self.points = points
        self.request = None

    def retrieve(self, collection, **kwargs):
        self.request = kwargs
        return self.points


def storage(points=()):
    client = Client(points)
    repository = PlaceVectorRepository(client, SimpleNamespace(dimensions=2), 'test', 'dense')
    return QdrantVectors(repository, 'model-v1'), client


def row():
    return {'id':'p1','vector':'[99,99]','model':'model-v1','content_hash':'hash-v1','indexed':1}


def point(**changes):
    payload = {'place_id':'p1','model':'model-v1','active':True,'content_hash':'hash-v1'}
    payload.update(changes)
    return SimpleNamespace(id=PlaceVectorRepository.point_id('p1'), payload=payload, vector={'dense':[1.,0.]})


def test_vector_is_read_from_qdrant_without_mutating_source():
    backend, client = storage([point()])
    original = row()
    result = backend.hydrate([original])
    assert json.loads(result[0]['vector']) == [1.,0.]
    assert original['vector'] == '[99,99]'
    assert client.request['with_vectors'] == ['dense']


def test_missing_qdrant_vector_never_falls_back_to_postgres():
    backend, _ = storage()
    assert backend.hydrate([row()])[0]['vector'] is None


@pytest.mark.parametrize('changes',[{'content_hash':'stale'}, {'model':'old-model'}, {'active':False}, {'place_id':'other'}])
def test_rejects_stale_inactive_or_other_place_vectors(changes):
    backend, _ = storage([point(**changes)])
    assert backend.hydrate([row()])[0]['vector'] is None


def test_auxiliary_models_have_separate_collections():
    backend, _ = storage()
    assert backend._auxiliary('minilm') != backend._auxiliary('bge')


def test_unindexed_rows_do_not_use_previous_vector():
    backend, _ = storage([point()])
    source = {**row(), 'indexed':0}
    assert backend.hydrate([source])[0]['vector'] is None
